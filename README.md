# FixIt – technician marketplace with admin portal

Requires Node 22.5+ (uses built-in SQLite, no database to install).

## Run
    npm install
    ADMIN_EMAIL=you@yourmail.com ADMIN_PASSWORD='a-long-unique-password' npm start
Open http://localhost:3000 (users) and http://localhost:3000/admin-portal (admin, not linked anywhere).
First visit to /admin-portal shows a one-time setup screen: enter your ADMIN_SETUP_CODE (or the random code printed in the server logs if you did not set one), then your admin email and password. That email becomes the admin email and receives password resets. The setup screen disappears once an admin exists.
(Optional alternative: set ADMIN_EMAIL and ADMIN_PASSWORD to create the admin at startup.)

## Roles
- Customer: search approved providers, post/request jobs, track and cancel requests.
- Service provider: sees only jobs the admin assigns; accept / decline / mark complete.
- Admin: approve/reject/suspend every account, approve/reject tasks, assign tasks to providers.
New customer and provider accounts cannot sign in until the admin approves them.

## Security built in
- Passwords hashed with bcrypt (cost 12); 10+ chars with letters and numbers
- Separate admin login endpoint and page; admin cannot sign in via the user form and vice versa
- Admin pages/APIs return 401/404 to anyone who is not a signed-in admin; admin JS is not served publicly
- httpOnly, SameSite=Strict session cookies (Secure in production), server-side sessions, 2h admin / 8h user expiry
- CSRF header check, strict CSP and security headers (helmet), rate limiting, account lockout (5 fails = 15 min)
- Password reset: single-use token, 30 min expiry, stored hashed, signs out all sessions; same reply whether or not the email exists
- Optional `ADMIN_IPS=1.2.3.4,5.6.7.8` restricts the admin portal to those IPs

## Before going live
1. Run behind HTTPS and set `NODE_ENV=production BASE_URL=https://yourdomain` (set `TRUST_PROXY=1` behind a proxy).
2. Email (Gmail): turn on 2-Step Verification on the Gmail account, create an App Password at https://myaccount.google.com/apppasswords, then start with:
       GMAIL_USER=yourname@gmail.com GMAIL_APP_PASSWORD='abcd efgh ijkl mnop' ADMIN_EMAIL=yourname@gmail.com npm start
   The console prints "Email: login accepted." when it works. Without these, reset links are printed in the console instead.
   Other providers: set SMTP_HOST, SMTP_PORT, SMTP_USER, SMTP_PASS and MAIL_FROM instead.
3. Back up the data/ folder.

## Hosting on Render
Create a **Web Service** from the GitHub repo (Build command: `npm install`, Start command: `npm start`) and attach a **Disk** (mount path e.g. `/var/data`).
Environment variables:
    NODE_ENV=production
    DATA_DIR=/var/data                       (must equal the Disk mount path, otherwise data is lost on restart)
    BASE_URL=https://your-app.onrender.com   (used in password-reset emails)
    ADMIN_SETUP_CODE=a-secret-code-only-you-know   (only needed until the admin account exists)
    GMAIL_USER=...   GMAIL_APP_PASSWORD=...
Photos (profile photos, work gallery, job photos) use Cloudinary:
    CLOUDINARY_CLOUD_NAME=your-cloud-name            (REQUIRED for photos)
    CLOUDINARY_UPLOAD_PRESET=Fixit_profile            (optional, this is the default; must be an UNSIGNED preset)
  Recommended instead of an unsigned preset (more secure): also set
    CLOUDINARY_API_KEY=...   CLOUDINARY_API_SECRET=...   (then uploads are signed and the preset is not needed)

## Updating a live site
All database changes are safe migrations (ALTER TABLE ... ADD COLUMN / CREATE TABLE IF NOT EXISTS). Existing users, jobs and passwords are kept.
Deploying the new code is enough; the first start adds the missing columns and tables automatically.
