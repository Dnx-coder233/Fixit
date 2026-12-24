'use strict';
const express = require('express');
const helmet = require('helmet');
const { rateLimit } = require('express-rate-limit');
const cookieParser = require('cookie-parser');
const bcrypt = require('bcryptjs');
const crypto = require('crypto');
const path = require('path');
const fs = require('fs');
const { DatabaseSync } = require('node:sqlite');

const PORT = process.env.PORT || 3000;
const PROD = process.env.NODE_ENV === 'production';
const BASE_URL = process.env.BASE_URL || `http://localhost:${PORT}`;
const ADMIN_IPS = (process.env.ADMIN_IPS || '').split(',').map(s => s.trim()).filter(Boolean); // optional allowlist
const DATA_DIR = process.env.DATA_DIR || path.join(__dirname, 'data'); // point at a persistent disk/volume when hosting
fs.mkdirSync(DATA_DIR, { recursive: true });
const db = new DatabaseSync(path.join(DATA_DIR, 'fixit.db'));
db.exec('PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON;');
db.exec(`
CREATE TABLE IF NOT EXISTS users(
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL, email TEXT NOT NULL UNIQUE, phone TEXT,
  password_hash TEXT NOT NULL,
  role TEXT NOT NULL CHECK(role IN ('customer','provider','admin')),
  status TEXT NOT NULL DEFAULT 'pending' CHECK(status IN ('pending','approved','rejected','suspended')),
  category TEXT, city TEXT, bio TEXT,
  failed_attempts INTEGER NOT NULL DEFAULT 0, locked_until INTEGER NOT NULL DEFAULT 0,
  created_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS sessions(
  token_hash TEXT PRIMARY KEY, user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  expires_at INTEGER NOT NULL, created_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS resets(
  token_hash TEXT PRIMARY KEY, user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  expires_at INTEGER NOT NULL, used INTEGER NOT NULL DEFAULT 0
);
CREATE TABLE IF NOT EXISTS tasks(
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  customer_id INTEGER NOT NULL REFERENCES users(id),
  provider_id INTEGER REFERENCES users(id),
  requested_provider_id INTEGER REFERENCES users(id),
  category TEXT NOT NULL, title TEXT NOT NULL, description TEXT, location TEXT,
  status TEXT NOT NULL DEFAULT 'pending_approval',
  admin_note TEXT, created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL
);
`);

// ---------- safe migrations: only ADD what is missing, never drop or rewrite existing data ----------
function addCol(table, col, def) {
  const have = db.prepare(`PRAGMA table_info(${table})`).all().map(c => c.name);
  if (!have.includes(col)) db.exec(`ALTER TABLE ${table} ADD COLUMN ${col} ${def}`);
}
addCol('users', 'avatar', 'TEXT');
addCol('users', 'area', 'TEXT');
addCol('users', 'verified', 'INTEGER NOT NULL DEFAULT 0');
addCol('users', 'available', 'INTEGER NOT NULL DEFAULT 0');
addCol('users', 'whatsapp', 'TEXT');
addCol('tasks', 'photo', 'TEXT');
db.exec(`
CREATE TABLE IF NOT EXISTS gallery(
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  provider_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  before_url TEXT, after_url TEXT, caption TEXT, created_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS reviews(
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  task_id INTEGER NOT NULL UNIQUE REFERENCES tasks(id),
  provider_id INTEGER NOT NULL REFERENCES users(id),
  customer_id INTEGER NOT NULL REFERENCES users(id),
  rating INTEGER NOT NULL CHECK(rating BETWEEN 1 AND 5),
  comment TEXT, created_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_gallery_provider ON gallery(provider_id);
CREATE INDEX IF NOT EXISTS idx_reviews_provider ON reviews(provider_id);
`);

const CATEGORIES = ['Plumber', 'Electrician', 'Cleaner', 'Carpenter', 'Painter', 'AC Technician', 'Mechanic', 'Generator Repair', 'Gardener', 'Mover', 'Other'];
const now = () => Date.now();
const sha = s => crypto.createHash('sha256').update(s).digest('hex');
const rand = (n = 32) => crypto.randomBytes(n).toString('base64url');
const DUMMY_HASH = bcrypt.hashSync('dummy-password-for-timing', 12);

// ---------- admin bootstrap ----------
// Two ways to create the admin:
//  A) First-time setup screen at /admin-portal, protected by a setup code (ADMIN_SETUP_CODE, or a random one printed in the server logs).
//  B) Optional: ADMIN_EMAIL + ADMIN_PASSWORD env vars create it at startup.
function adminExists() { return !!db.prepare("SELECT 1 FROM users WHERE role='admin'").get(); }
let SETUP_CODE = null;
(function seedAdmin() {
  if (adminExists()) return;
  if (process.env.ADMIN_EMAIL && process.env.ADMIN_PASSWORD) {
    db.prepare("INSERT INTO users(name,email,password_hash,role,status,created_at) VALUES(?,?,?,?,?,?)")
      .run('Administrator', process.env.ADMIN_EMAIL.toLowerCase(), bcrypt.hashSync(process.env.ADMIN_PASSWORD, 12), 'admin', 'approved', now());
    console.log('Admin account created from ADMIN_EMAIL / ADMIN_PASSWORD. Portal:', BASE_URL + '/admin-portal');
    return;
  }
  SETUP_CODE = process.env.ADMIN_SETUP_CODE || rand(9);
  console.log('\n==================== ADMIN SETUP NEEDED ====================');
  console.log(' Open', BASE_URL + '/admin-portal', 'and create the admin account.');
  if (!process.env.ADMIN_SETUP_CODE) console.log(' Setup code:', SETUP_CODE);
  else console.log(' Use the setup code from your ADMIN_SETUP_CODE variable.');
  console.log('============================================================\n');
})();

// ---------- email ----------
// Set GMAIL_USER + GMAIL_APP_PASSWORD (or SMTP_HOST/SMTP_USER/SMTP_PASS) to send real emails.
// Without them, emails are printed to the console and data/outbox.log (local testing only).
const nodemailer = require('nodemailer');
const mailUser = process.env.GMAIL_USER || process.env.SMTP_USER;
const mailPass = (process.env.GMAIL_APP_PASSWORD || process.env.SMTP_PASS || '').replace(/\s+/g, '');
const mailer = mailUser && mailPass ? nodemailer.createTransport(
  process.env.SMTP_HOST
    ? { host: process.env.SMTP_HOST, port: +(process.env.SMTP_PORT || 587), secure: process.env.SMTP_PORT === '465', auth: { user: mailUser, pass: mailPass } }
    : { service: 'gmail', auth: { user: mailUser, pass: mailPass } }
) : null;
const MAIL_FROM = process.env.MAIL_FROM || (mailUser ? `FixIt <${mailUser}>` : 'FixIt <no-reply@fixit.local>');
console.log(mailer ? `Email: sending via ${process.env.SMTP_HOST || 'Gmail'} as ${mailUser}` : 'Email: NOT configured - reset links will be printed here in the console.');
if (mailer) mailer.verify().then(() => console.log('Email: login accepted.'), e => console.error('Email: login FAILED -', e.message));
function sendMail(to, subject, text) {
  if (!mailer) {
    fs.appendFileSync(path.join(DATA_DIR, 'outbox.log'), `[${new Date().toISOString()}] TO:${to}\nSUBJECT:${subject}\n${text}\n\n`);
    console.log(`\n[MAIL to ${to}] ${subject}\n${text}\n`);
    return;
  }
  mailer.sendMail({ from: MAIL_FROM, to, subject, text }).catch(e => console.error('Email send failed:', e.message)); // never log the message body (contains reset token)
}

const app = express();
app.set('trust proxy', (process.env.TRUST_PROXY || PROD) ? 1 : false); // hosts put a proxy in front; needed for real client IPs and rate limiting
app.disable('x-powered-by');
app.use(helmet({
  contentSecurityPolicy: { directives: { defaultSrc: ["'self'"], scriptSrc: ["'self'"], styleSrc: ["'self'", "'unsafe-inline'"], connectSrc: ["'self'", 'https://api.cloudinary.com'], imgSrc: ["'self'", 'data:', 'blob:', 'https://res.cloudinary.com'], objectSrc: ["'none'"], frameAncestors: ["'none'"], formAction: ["'self'"] } },
  crossOriginResourcePolicy: { policy: 'same-origin' }, referrerPolicy: { policy: 'no-referrer' },
}));
app.use(express.json({ limit: '20kb' }));
app.use(cookieParser());

// CSRF defence: SameSite=Strict cookie + required custom header on state-changing calls
app.use((req, res, next) => {
  if (!['GET', 'HEAD', 'OPTIONS'].includes(req.method) && req.get('X-Requested-With') !== 'fixit') return res.status(403).json({ error: 'Forbidden' });
  next();
});
app.use('/api', (req, res, next) => { res.set('Cache-Control', 'no-store'); next(); });

const authLimiter = rateLimit({ windowMs: 15 * 60 * 1000, limit: 20, standardHeaders: true, legacyHeaders: false, message: { error: 'Too many attempts. Try again later.' } });
const resetLimiter = rateLimit({ windowMs: 60 * 60 * 1000, limit: 5, standardHeaders: true, legacyHeaders: false, message: { error: 'Too many requests. Try again later.' } });
const apiLimiter = rateLimit({ windowMs: 60 * 1000, limit: 200, standardHeaders: true, legacyHeaders: false });
app.use('/api', apiLimiter);

// ---------- helpers ----------
const clean = (s, max = 200) => String(s ?? '').replace(/[\u0000-\u001f\u007f]/g, ' ').trim().slice(0, max);
const emailOk = e => /^[^\s@]{1,64}@[^\s@]+\.[^\s@]{2,}$/.test(e) && e.length <= 120;
const pwOk = p => typeof p === 'string' && p.length >= 10 && p.length <= 128 && /[A-Za-z]/.test(p) && /\d/.test(p);
// Turns a Nigerian-style number into wa.me format (digits only, with country code), or null if it does not look valid.
const waNum = x => { const d = String(x || '').replace(/\D/g, ''); if (!d) return null; if (d.startsWith('234') && d.length >= 12 && d.length <= 15) return d; if (d.startsWith('0') && d.length === 11) return '234' + d.slice(1); if (d.length === 10) return '234' + d; return d.length >= 11 && d.length <= 15 && !d.startsWith('0') ? d : null; };
const PW_MSG = 'Password must be 10-128 characters and include letters and numbers.';

function startSession(res, user) {
  const token = rand(32);
  const ttl = user.role === 'admin' ? 2 * 3600e3 : 8 * 3600e3;
  db.prepare('INSERT INTO sessions VALUES(?,?,?,?)').run(sha(token), user.id, now() + ttl, now());
  res.cookie('sid', token, { httpOnly: true, sameSite: 'strict', secure: PROD, maxAge: ttl, path: '/' });
}
function getUser(req) {
  const t = req.cookies.sid; if (!t) return null;
  const row = db.prepare(`SELECT u.*, s.expires_at FROM sessions s JOIN users u ON u.id=s.user_id WHERE s.token_hash=?`).get(sha(t));
  if (!row) return null;
  if (row.expires_at < now()) { db.prepare('DELETE FROM sessions WHERE token_hash=?').run(sha(t)); return null; }
  if (row.status !== 'approved') return null;
  return row;
}
const pub = u => ({ id: u.id, name: u.name, email: u.email, phone: u.phone, role: u.role, status: u.status, category: u.category, city: u.city, bio: u.bio, area: u.area, avatar: u.avatar, verified: !!u.verified, available: !!u.available, whatsapp: u.whatsapp });
const need = (...roles) => (req, res, next) => {
  const u = getUser(req);
  if (!u || !roles.includes(u.role)) return res.status(401).json({ error: 'Not authorised' });
  if (u.role === 'admin' && ADMIN_IPS.length && !ADMIN_IPS.includes(req.ip)) return res.status(403).json({ error: 'Forbidden' });
  req.user = u; next();
};

// Shared login logic. `allowed` = roles that may use this endpoint.
function login(allowed) {
  return (req, res) => {
    const email = clean(req.body.email, 120).toLowerCase(), password = String(req.body.password ?? '');
    const wantRole = clean(req.body.role, 20);
    const u = db.prepare('SELECT * FROM users WHERE email=?').get(email);
    const generic = () => res.status(401).json({ error: 'Invalid email or password.' });
    if (!u || !allowed.includes(u.role)) { bcrypt.compareSync(password, DUMMY_HASH); return generic(); }
    if (u.locked_until > now()) return res.status(429).json({ error: 'Account temporarily locked. Try again in a few minutes or reset your password.' });
    if (!bcrypt.compareSync(password, u.password_hash)) {
      const f = u.failed_attempts + 1;
      db.prepare('UPDATE users SET failed_attempts=?, locked_until=? WHERE id=?').run(f >= 5 ? 0 : f, f >= 5 ? now() + 15 * 60e3 : 0, u.id);
      return generic();
    }
    if (u.role !== 'admin' && wantRole && wantRole !== u.role)
      return res.status(403).json({ error: `This is a ${u.role} account. Please use the "${u.role === 'provider' ? 'Service Provider' : 'Customer'}" tab.` });
    if (u.status === 'pending') return res.status(403).json({ error: 'Your account is awaiting admin approval. You will be able to sign in once approved.' });
    if (u.status === 'rejected') return res.status(403).json({ error: 'Your registration was not approved. Contact support.' });
    if (u.status === 'suspended') return res.status(403).json({ error: 'This account is suspended. Contact support.' });
    db.prepare('UPDATE users SET failed_attempts=0, locked_until=0 WHERE id=?').run(u.id);
    startSession(res, u);
    res.json({ user: pub(u), redirect: u.role === 'admin' ? '/admin-portal' : '/dashboard' });
  };
}

// ---------- auth ----------
app.post('/api/register', authLimiter, (req, res) => {
  const b = req.body, role = b.role;
  if (!['customer', 'provider'].includes(role)) return res.status(400).json({ error: 'Choose customer or service provider.' });
  const name = clean(b.name, 80), email = clean(b.email, 120).toLowerCase(), phone = clean(b.phone, 25);
  if (name.length < 2) return res.status(400).json({ error: 'Enter your full name.' });
  if (!emailOk(email)) return res.status(400).json({ error: 'Enter a valid email.' });
  if (!/^[0-9+\-\s()]{7,25}$/.test(phone)) return res.status(400).json({ error: 'Enter a valid phone number.' });
  if (!pwOk(b.password)) return res.status(400).json({ error: PW_MSG });
  let category = null, city = clean(b.city, 60), bio = clean(b.bio, 500), area = clean(b.area, 60) || null, whatsapp = null;
  if (role === 'provider') {
    category = clean(b.category, 40);
    if (!CATEGORIES.includes(category)) return res.status(400).json({ error: 'Choose your service category.' });
    if (!city) return res.status(400).json({ error: 'Enter the city you work in.' });
    if (b.whatsapp) { whatsapp = clean(b.whatsapp, 25); if (!/^[0-9+\-\s()]{7,25}$/.test(whatsapp) || !waNum(whatsapp)) return res.status(400).json({ error: 'Enter a valid WhatsApp number or leave it empty.' }); }
  }
  if (db.prepare('SELECT 1 FROM users WHERE email=?').get(email)) return res.status(409).json({ error: 'An account with this email already exists.' });
  db.prepare('INSERT INTO users(name,email,phone,password_hash,role,status,category,city,bio,area,whatsapp,created_at) VALUES(?,?,?,?,?,?,?,?,?,?,?,?)')
    .run(name, email, phone, bcrypt.hashSync(b.password, 12), role, 'pending', category, city, bio, area, whatsapp, now());
  res.json({ ok: true, message: 'Account created. An admin will review and approve it before you can sign in.' });
});

app.post('/api/login', authLimiter, login(['customer', 'provider']));
app.post('/api/admin/login', authLimiter, (req, res, next) => {
  if (ADMIN_IPS.length && !ADMIN_IPS.includes(req.ip)) return res.status(403).json({ error: 'Forbidden' });
  next();
}, login(['admin']));

// First-time admin setup: only works while NO admin exists, and needs the secret setup code.
app.get('/api/admin/setup-status', (req, res) => res.json({ needed: !adminExists() && !!SETUP_CODE }));
app.post('/api/admin/setup', authLimiter, (req, res) => {
  if (adminExists() || !SETUP_CODE) return res.status(403).json({ error: 'Setup has already been completed.' });
  const given = Buffer.from(String(req.body.code || '').trim()), want = Buffer.from(SETUP_CODE);
  if (given.length !== want.length || !crypto.timingSafeEqual(given, want)) return res.status(403).json({ error: 'Invalid setup code.' });
  const name = clean(req.body.name, 80) || 'Administrator', email = clean(req.body.email, 120).toLowerCase();
  if (!emailOk(email)) return res.status(400).json({ error: 'Enter a valid email. Password resets will be sent here.' });
  if (!pwOk(req.body.password)) return res.status(400).json({ error: PW_MSG });
  let id;
  try {
    id = Number(db.prepare("INSERT INTO users(name,email,password_hash,role,status,created_at) VALUES(?,?,?,?,?,?)")
      .run(name, email, bcrypt.hashSync(req.body.password, 12), 'admin', 'approved', now()).lastInsertRowid);
  } catch { return res.status(409).json({ error: 'That email is already registered. Use a different one.' }); }
  SETUP_CODE = null;
  console.log('Admin account created via setup screen for', email);
  startSession(res, { id, role: 'admin' });
  res.json({ ok: true, redirect: '/admin-portal' });
});

app.post('/api/logout', (req, res) => {
  if (req.cookies.sid) db.prepare('DELETE FROM sessions WHERE token_hash=?').run(sha(req.cookies.sid));
  res.clearCookie('sid'); res.json({ ok: true });
});
app.get('/api/me', (req, res) => { const u = getUser(req); u ? res.json({ user: pub(u) }) : res.status(401).json({ error: 'Not signed in' }); });

// Forgot / reset password (users and admin). Same response whether or not the account exists.
app.post('/api/forgot', resetLimiter, (req, res) => {
  const email = clean(req.body.email, 120).toLowerCase();
  const u = db.prepare('SELECT * FROM users WHERE email=?').get(email);
  if (u && u.status !== 'rejected') {
    const token = rand(32);
    db.prepare('DELETE FROM resets WHERE user_id=?').run(u.id);
    db.prepare('INSERT INTO resets VALUES(?,?,?,0)').run(sha(token), u.id, now() + 30 * 60e3);
    const base = u.role === 'admin' ? '/admin-portal' : '/';
    sendMail(u.email, 'Reset your FixIt password', `Hi ${u.name},\n\nUse this link within 30 minutes to set a new password:\n${BASE_URL}${base}#reset=${token}\n\nIf you did not request this, ignore this email.`);
  }
  res.json({ ok: true, message: 'If that email is registered, a reset link has been sent.' });
});
app.post('/api/reset', resetLimiter, (req, res) => {
  const token = String(req.body.token || ''), pw = req.body.password;
  if (!pwOk(pw)) return res.status(400).json({ error: PW_MSG });
  const r = db.prepare('SELECT * FROM resets WHERE token_hash=?').get(sha(token));
  if (!r || r.used || r.expires_at < now()) return res.status(400).json({ error: 'This reset link is invalid or has expired.' });
  db.prepare('UPDATE users SET password_hash=?, failed_attempts=0, locked_until=0 WHERE id=?').run(bcrypt.hashSync(pw, 12), r.user_id);
  db.prepare('UPDATE resets SET used=1 WHERE token_hash=?').run(r.token_hash);
  db.prepare('DELETE FROM sessions WHERE user_id=?').run(r.user_id); // sign out everywhere
  res.json({ ok: true, message: 'Password updated. You can sign in now.' });
});
app.post('/api/change-password', need('customer', 'provider', 'admin'), (req, res) => {
  if (!bcrypt.compareSync(String(req.body.current || ''), req.user.password_hash)) return res.status(400).json({ error: 'Current password is incorrect.' });
  if (!pwOk(req.body.password)) return res.status(400).json({ error: PW_MSG });
  db.prepare('UPDATE users SET password_hash=? WHERE id=?').run(bcrypt.hashSync(req.body.password, 12), req.user.id);
  db.prepare('DELETE FROM sessions WHERE user_id=? AND token_hash<>?').run(req.user.id, sha(req.cookies.sid));
  res.json({ ok: true });
});

// ---------- photos (Cloudinary) ----------
// CLOUDINARY_CLOUD_NAME is required. Either set CLOUDINARY_API_KEY + CLOUDINARY_API_SECRET (signed uploads, recommended)
// or create an UNSIGNED upload preset in Cloudinary (default name 'Fixit_profile', override with CLOUDINARY_UPLOAD_PRESET).
const CLD = { cloud: process.env.CLOUDINARY_CLOUD_NAME || '', key: process.env.CLOUDINARY_API_KEY || '', secret: process.env.CLOUDINARY_API_SECRET || '', preset: process.env.CLOUDINARY_UPLOAD_PRESET || 'Fixit_profile' };
const cloudRe = CLD.cloud ? new RegExp('^https://res\\.cloudinary\\.com/' + CLD.cloud.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '/image/upload/[A-Za-z0-9_./,:%\\-]+$') : null;
const cloudOk = u => typeof u === 'string' && u.length <= 400 && !!cloudRe && cloudRe.test(u);
console.log(CLD.cloud ? `Photos: Cloudinary "${CLD.cloud}" (${CLD.key && CLD.secret ? 'signed uploads' : 'unsigned preset ' + CLD.preset})` : 'Photos: CLOUDINARY_CLOUD_NAME not set - photo uploads are disabled.');
const uploadLimiter = rateLimit({ windowMs: 10 * 60 * 1000, limit: 60, standardHeaders: true, legacyHeaders: false, message: { error: 'Too many uploads. Try again later.' } });

app.post('/api/upload/sign', need('customer', 'provider', 'admin'), uploadLimiter, (req, res) => {
  if (!CLD.cloud) return res.status(503).json({ error: 'Photo uploads are not set up yet.' });
  const purpose = req.body.purpose;
  if (!['avatar', 'gallery', 'job'].includes(purpose)) return res.status(400).json({ error: 'Bad request.' });
  if (purpose === 'gallery' && req.user.role !== 'provider') return res.status(403).json({ error: 'Only providers can add work photos.' });
  if (purpose === 'job' && req.user.role !== 'customer') return res.status(403).json({ error: 'Only customers can attach job photos.' });
  if (CLD.key && CLD.secret) {
    const publicId = purpose === 'avatar' ? `fixit/avatars/u${req.user.id}` : `fixit/${purpose}/u${req.user.id}_${rand(6)}`;
    const timestamp = Math.floor(Date.now() / 1000);
    const signature = crypto.createHash('sha1').update(`overwrite=true&public_id=${publicId}&timestamp=${timestamp}${CLD.secret}`).digest('hex');
    return res.json({ mode: 'signed', cloudName: CLD.cloud, apiKey: CLD.key, timestamp, signature, publicId });
  }
  res.json({ mode: 'unsigned', cloudName: CLD.cloud, preset: CLD.preset, folder: `fixit/${purpose}` });
});
// The photo URL is only ever saved after it is checked to be on OUR Cloudinary account, and only on the caller's own row.
app.post('/api/avatar', need('customer', 'provider', 'admin'), (req, res) => {
  const a = req.body.avatar;
  if (a === null || a === '') { db.prepare('UPDATE users SET avatar=NULL WHERE id=?').run(req.user.id); return res.json({ ok: true, avatar: null }); }
  if (!cloudOk(a)) return res.status(400).json({ error: 'Invalid photo.' });
  db.prepare('UPDATE users SET avatar=? WHERE id=?').run(a, req.user.id);
  res.json({ ok: true, avatar: a });
});
app.post('/api/profile', need('provider'), (req, res) => {
  const b = req.body, u = req.user;
  const area = b.area !== undefined ? (clean(b.area, 60) || null) : u.area;
  const city = b.city !== undefined ? clean(b.city, 60) : u.city;
  const bio = b.bio !== undefined ? clean(b.bio, 500) : u.bio;
  const available = b.available !== undefined ? (b.available ? 1 : 0) : u.available;
  let whatsapp = u.whatsapp;
  if (b.whatsapp !== undefined) {
    whatsapp = clean(b.whatsapp, 25) || null;
    if (whatsapp && (!/^[0-9+\-\s()]{7,25}$/.test(whatsapp) || !waNum(whatsapp))) return res.status(400).json({ error: 'Enter a valid WhatsApp number or leave it empty.' });
  }
  if (!city) return res.status(400).json({ error: 'City cannot be empty.' });
  db.prepare('UPDATE users SET area=?, city=?, bio=?, available=?, whatsapp=? WHERE id=?').run(area, city, bio, available, whatsapp, u.id);
  res.json({ ok: true, user: pub(db.prepare('SELECT * FROM users WHERE id=?').get(u.id)) });
});
app.post('/api/gallery', need('provider'), (req, res) => {
  const before = req.body.before || null, after = req.body.after || null;
  if (!before && !after) return res.status(400).json({ error: 'Add a before or an after photo.' });
  if ((before && !cloudOk(before)) || (after && !cloudOk(after))) return res.status(400).json({ error: 'Invalid photo.' });
  if (db.prepare('SELECT COUNT(*) n FROM gallery WHERE provider_id=?').get(req.user.id).n >= 12) return res.status(400).json({ error: 'You can show up to 12 jobs. Delete one to add another.' });
  const r = db.prepare('INSERT INTO gallery(provider_id,before_url,after_url,caption,created_at) VALUES(?,?,?,?,?)').run(req.user.id, before, after, clean(req.body.caption, 120), now());
  res.json({ ok: true, id: Number(r.lastInsertRowid) });
});
app.delete('/api/gallery/:id', need('provider'), (req, res) => {
  const r = db.prepare('DELETE FROM gallery WHERE id=? AND provider_id=?').run(+req.params.id, req.user.id);
  r.changes ? res.json({ ok: true }) : res.status(404).json({ error: 'Not found.' });
});

// ---------- customers ----------
app.get('/api/categories', (_, res) => res.json(CATEGORIES));
const provOut = p => ({ id: p.id, name: p.name, category: p.category, city: p.city, area: p.area, bio: p.bio, avatar: p.avatar, verified: !!p.verified, available: !!p.available, wa: waNum(p.whatsapp), rating: p.rating, review_count: p.review_count || 0 });
app.get('/api/providers', need('customer'), (req, res) => {
  const cat = clean(req.query.category, 40), like = k => '%' + clean(req.query[k], 60).toLowerCase() + '%', area = like('area'), q = like('q'), avail = req.query.available === '1' ? 1 : 0;
  const rows = db.prepare(`SELECT u.id,u.name,u.category,u.city,u.area,u.bio,u.avatar,u.verified,u.available,u.whatsapp,
      (SELECT ROUND(AVG(rating),1) FROM reviews r WHERE r.provider_id=u.id) rating,
      (SELECT COUNT(*) FROM reviews r WHERE r.provider_id=u.id) review_count
    FROM users u WHERE u.role='provider' AND u.status='approved' AND (?='' OR u.category=?)
      AND (lower(IFNULL(u.area,'')) LIKE ? OR lower(IFNULL(u.city,'')) LIKE ?) AND (?=0 OR u.available=1)
      AND (lower(u.name) LIKE ? OR lower(IFNULL(u.bio,'')) LIKE ? OR lower(u.category) LIKE ?)
    ORDER BY u.available DESC, u.verified DESC, IFNULL(rating,0) DESC, review_count DESC, u.name LIMIT 100`)
    .all(cat, cat, area, area, avail, q, q, q);
  const preview = {};
  if (rows.length) {
    const g = db.prepare(`SELECT provider_id,before_url,after_url,caption FROM gallery WHERE provider_id IN (${rows.map(() => '?').join(',')}) ORDER BY id DESC`).all(...rows.map(r => r.id));
    for (const x of g) if (!preview[x.provider_id]) preview[x.provider_id] = { before_url: x.before_url, after_url: x.after_url, caption: x.caption };
  }
  res.json(rows.map(r => ({ ...provOut(r), preview: preview[r.id] || null })));
});
app.get('/api/providers/:id', need('customer', 'provider', 'admin'), (req, res) => {
  const id = +req.params.id;
  const p = db.prepare("SELECT id,name,category,city,area,bio,avatar,verified,available,whatsapp,status FROM users WHERE id=? AND role='provider'").get(id);
  if (!p || (p.status !== 'approved' && req.user.id !== id && req.user.role !== 'admin')) return res.status(404).json({ error: 'Not found.' });
  const st = db.prepare('SELECT ROUND(AVG(rating),1) rating, COUNT(*) review_count FROM reviews WHERE provider_id=?').get(id);
  const gallery = db.prepare('SELECT id,before_url,after_url,caption,created_at FROM gallery WHERE provider_id=? ORDER BY id DESC').all(id);
  const reviews = db.prepare('SELECT r.rating,r.comment,r.created_at,c.name reviewer FROM reviews r JOIN users c ON c.id=r.customer_id WHERE r.provider_id=? ORDER BY r.id DESC LIMIT 30').all(id)
    .map(r => ({ ...r, reviewer: String(r.reviewer).split(' ')[0] }));
  res.json({ provider: provOut({ ...p, ...st }), gallery, reviews });
});
app.post('/api/tasks', need('customer'), (req, res) => {
  const b = req.body, category = clean(b.category, 40), title = clean(b.title, 100);
  if (!CATEGORIES.includes(category) || title.length < 3) return res.status(400).json({ error: 'Choose a category and describe the job.' });
  let rp = null;
  if (b.providerId) {
    const p = db.prepare("SELECT id FROM users WHERE id=? AND role='provider' AND status='approved'").get(+b.providerId);
    if (!p) return res.status(400).json({ error: 'Provider not found.' }); rp = p.id;
  }
  let photo = null;
  if (b.photo) { if (!cloudOk(b.photo)) return res.status(400).json({ error: 'Invalid photo.' }); photo = b.photo; }
  const t = now();
  const r = db.prepare('INSERT INTO tasks(customer_id,requested_provider_id,category,title,description,location,photo,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?,?)')
    .run(req.user.id, rp, category, title, clean(b.description, 1000), clean(b.location, 150), photo, t, t);
  res.json({ ok: true, id: Number(r.lastInsertRowid) });
});
const taskSel = `SELECT t.*, c.name customer_name, c.phone customer_phone, c.avatar customer_avatar, p.name provider_name, p.phone provider_phone, p.avatar provider_avatar, rp.name requested_name,
  (SELECT rating FROM reviews rv WHERE rv.task_id=t.id) my_rating
  FROM tasks t JOIN users c ON c.id=t.customer_id LEFT JOIN users p ON p.id=t.provider_id LEFT JOIN users rp ON rp.id=t.requested_provider_id`;
app.get('/api/my/tasks', need('customer', 'provider'), (req, res) => {
  const col = req.user.role === 'customer' ? 't.customer_id' : 't.provider_id';
  const rows = db.prepare(`${taskSel} WHERE ${col}=? ORDER BY t.id DESC`).all(req.user.id).map(t => {
    // contact details only shared once the job is assigned/accepted
    const shared = ['assigned', 'accepted', 'completed'].includes(t.status);
    if (req.user.role === 'customer') { if (!shared) t.provider_phone = null; delete t.customer_phone; }
    else { if (!shared) t.customer_phone = null; delete t.provider_phone; }
    return t;
  });
  res.json(rows);
});
app.post('/api/tasks/:id/cancel', need('customer'), (req, res) => {
  const r = db.prepare("UPDATE tasks SET status='cancelled', updated_at=? WHERE id=? AND customer_id=? AND status IN ('pending_approval','approved','assigned')").run(now(), +req.params.id, req.user.id);
  r.changes ? res.json({ ok: true }) : res.status(400).json({ error: 'Cannot cancel this task.' });
});

app.post('/api/tasks/:id/review', need('customer'), (req, res) => {
  const rating = Math.round(Number(req.body.rating)), comment = clean(req.body.comment, 500);
  if (!(rating >= 1 && rating <= 5)) return res.status(400).json({ error: 'Choose 1 to 5 stars.' });
  const t = db.prepare("SELECT * FROM tasks WHERE id=? AND customer_id=? AND status='completed' AND provider_id IS NOT NULL").get(+req.params.id, req.user.id);
  if (!t) return res.status(400).json({ error: 'You can review a job after it is completed.' });
  try { db.prepare('INSERT INTO reviews(task_id,provider_id,customer_id,rating,comment,created_at) VALUES(?,?,?,?,?,?)').run(t.id, t.provider_id, req.user.id, rating, comment, now()); }
  catch { return res.status(409).json({ error: 'You already reviewed this job.' }); }
  res.json({ ok: true });
});

// ---------- providers ----------
app.post('/api/tasks/:id/respond', need('provider'), (req, res) => {
  const a = req.body.action, map = { accept: ['assigned', 'accepted'], decline: ['assigned', 'declined'], complete: ['accepted', 'completed'] };
  if (!map[a]) return res.status(400).json({ error: 'Invalid action.' });
  const r = db.prepare('UPDATE tasks SET status=?, updated_at=? WHERE id=? AND provider_id=? AND status=?').run(map[a][1], now(), +req.params.id, req.user.id, map[a][0]);
  r.changes ? res.json({ ok: true }) : res.status(400).json({ error: 'Action not allowed.' });
});

// ---------- admin ----------
const admin = need('admin');
app.get('/api/admin/stats', admin, (_, res) => {
  const c = (sql) => db.prepare(sql).get().n;
  res.json({
    pendingUsers: c("SELECT COUNT(*) n FROM users WHERE status='pending' AND role<>'admin'"),
    customers: c("SELECT COUNT(*) n FROM users WHERE role='customer' AND status='approved'"),
    providers: c("SELECT COUNT(*) n FROM users WHERE role='provider' AND status='approved'"),
    pendingTasks: c("SELECT COUNT(*) n FROM tasks WHERE status='pending_approval'"),
    activeTasks: c("SELECT COUNT(*) n FROM tasks WHERE status IN ('approved','assigned','accepted')"),
    completed: c("SELECT COUNT(*) n FROM tasks WHERE status='completed'"),
  });
});
app.get('/api/admin/users', admin, (req, res) => {
  const status = clean(req.query.status, 20), role = clean(req.query.role, 20);
  res.json(db.prepare(`SELECT id,name,email,phone,role,status,category,city,area,bio,avatar,verified,available,whatsapp,created_at FROM users WHERE role<>'admin'
    AND (?='' OR status=?) AND (?='' OR role=?) ORDER BY created_at DESC LIMIT 500`).all(status, status, role, role));
});
app.post('/api/admin/users/:id/status', admin, (req, res) => {
  const s = req.body.status; if (!['approved', 'rejected', 'suspended', 'pending'].includes(s)) return res.status(400).json({ error: 'Bad status' });
  const r = db.prepare("UPDATE users SET status=? WHERE id=? AND role<>'admin'").run(s, +req.params.id);
  if (s !== 'approved') db.prepare('DELETE FROM sessions WHERE user_id=?').run(+req.params.id);
  r.changes ? res.json({ ok: true }) : res.status(404).json({ error: 'Not found' });
});
app.post('/api/admin/users/:id/verify', admin, (req, res) => {
  const r = db.prepare("UPDATE users SET verified=? WHERE id=? AND role='provider'").run(req.body.verified ? 1 : 0, +req.params.id);
  r.changes ? res.json({ ok: true }) : res.status(404).json({ error: 'Provider not found.' });
});
app.get('/api/admin/tasks', admin, (req, res) => {
  const st = clean(req.query.status, 30);
  res.json(db.prepare(`${taskSel} WHERE (?='' OR t.status=?) ORDER BY t.id DESC LIMIT 500`).all(st, st));
});
app.get('/api/admin/providers', admin, (req, res) => {
  const cat = clean(req.query.category, 40);
  res.json(db.prepare("SELECT id,name,category,city FROM users WHERE role='provider' AND status='approved' AND (?='' OR category=?) ORDER BY name").all(cat, cat));
});
app.post('/api/admin/tasks/:id', admin, (req, res) => {
  const { action } = req.body, id = +req.params.id, note = clean(req.body.note, 300);
  const t = db.prepare('SELECT * FROM tasks WHERE id=?').get(id); if (!t) return res.status(404).json({ error: 'Not found' });
  if (action === 'approve') db.prepare("UPDATE tasks SET status='approved', admin_note=?, updated_at=? WHERE id=? AND status='pending_approval'").run(note, now(), id);
  else if (action === 'reject') db.prepare("UPDATE tasks SET status='rejected', admin_note=?, updated_at=? WHERE id=? AND status IN ('pending_approval','approved')").run(note, now(), id);
  else if (action === 'assign') {
    const p = db.prepare("SELECT id FROM users WHERE id=? AND role='provider' AND status='approved'").get(+req.body.providerId);
    if (!p) return res.status(400).json({ error: 'Choose an approved provider.' });
    db.prepare("UPDATE tasks SET provider_id=?, status='assigned', admin_note=COALESCE(NULLIF(?,''),admin_note), updated_at=? WHERE id=? AND status IN ('pending_approval','approved','declined','assigned')").run(p.id, note, now(), id);
  } else return res.status(400).json({ error: 'Bad action' });
  res.json({ ok: true });
});

// ---------- pages ----------
const send = f => (req, res) => res.sendFile(path.join(__dirname, f));
app.get('/dashboard', (req, res) => { const u = getUser(req); if (!u || u.role === 'admin') return res.redirect('/'); res.sendFile(path.join(__dirname, 'views/dashboard.html')); });
// Admin login page is public but unlinked; admin dashboard is only served to an authenticated admin.
app.get('/admin-portal', (req, res) => {
  if (ADMIN_IPS.length && !ADMIN_IPS.includes(req.ip)) return res.status(404).end();
  const u = getUser(req);
  res.sendFile(path.join(__dirname, u && u.role === 'admin' ? 'views/admin.html' : 'views/admin-login.html'));
});
app.get('/admin-assets/admin.js', (req, res) => { const u = getUser(req); if (!u || u.role !== 'admin') return res.status(404).end(); res.sendFile(path.join(__dirname, 'views/admin.js')); });
app.use(express.static(path.join(__dirname, 'public'), { index: 'index.html' }));
app.use((req, res) => res.status(404).json({ error: 'Not found' }));
app.use((err, req, res, next) => { console.error(err); res.status(500).json({ error: 'Server error' }); });

// housekeeping
setInterval(() => { db.prepare('DELETE FROM sessions WHERE expires_at<?').run(now()); db.prepare('DELETE FROM resets WHERE expires_at<?').run(now()); }, 10 * 60e3).unref();
app.listen(PORT, () => console.log(`FixIt running on ${BASE_URL}`));
