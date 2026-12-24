'use strict';
window.$ = (s, r = document) => r.querySelector(s);
window.$$ = (s, r = document) => [...r.querySelectorAll(s)];
window.esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
window.api = async (url, method = 'GET', body) => {
  const r = await fetch(url, { method, headers: { 'Content-Type': 'application/json', 'X-Requested-With': 'fixit' }, body: body ? JSON.stringify(body) : undefined, credentials: 'same-origin' });
  let d = {}; try { d = await r.json(); } catch {}
  if (!r.ok) { const e = new Error(d.error || 'Something went wrong'); e.status = r.status; throw e; }
  return d;
};
window.toast = m => { const t = document.createElement('div'); t.className = 'toast'; t.textContent = m; document.body.appendChild(t); setTimeout(() => t.remove(), 2600); };
window.busy = (btn, on) => { if (on) { btn.dataset.t = btn.innerHTML; btn.innerHTML = '<span class="spin"></span>'; btn.disabled = true; } else { btn.innerHTML = btn.dataset.t; btn.disabled = false; } };
window.showMsg = (el, text, ok) => { el.className = 'msg ' + (ok ? 'good' : 'err'); el.textContent = text; el.classList.remove('hidden'); if (!ok) { const c = el.closest('.card'); c.classList.remove('shake'); void c.offsetWidth; c.classList.add('shake'); } };
window.eyes = root => $$('input[type=password]', root).forEach(i => { if (i.dataset.e) return; i.dataset.e = 1; const w = i.parentElement; w.classList.add('f'); const b = document.createElement('button'); b.type = 'button'; b.className = 'eye'; b.textContent = 'Show'; b.onclick = () => { const s = i.type === 'password'; i.type = s ? 'text' : 'password'; b.textContent = s ? 'Hide' : 'Show'; }; w.appendChild(b); });
window.ago = t => new Date(t).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' });
window.label = s => String(s).replace(/_/g, ' ');
window.logout = async () => { try { await api('/api/logout', 'POST'); } catch {} location.href = '/'; };
window.labelCells = root => $$('table', root).forEach(t => { const h = $$('th', t).map(x => x.textContent); $$('tr', t).forEach(r => $$('td', r).forEach((c, i) => c.dataset.l = h[i] || '')); });
// ---------- photos, avatars, stars (Cloudinary) ----------
window.thumb = (u, w, h) => u ? String(u).replace('/upload/', `/upload/c_fill,w_${w},h_${h},q_auto,f_auto/`) : '';
window.avatarHTML = (u, cls = '') => `<div class="avatar ${cls}"><span>${esc(String(u.name || '?')[0].toUpperCase())}</span>${u.avatar ? `<img src="${esc(thumb(u.avatar, 200, 200))}" alt="">` : ''}</div>`;
window.stars = n => { const r = Math.round(n || 0); return '★'.repeat(r) + '☆'.repeat(5 - r); };
window.waLink = (p, text) => p.wa ? `https://wa.me/${p.wa}?text=${encodeURIComponent(text || `Hello ${p.name}, I found you on FixIt and need a ${p.category}.`)}` : '';
window.provTitle = p => `${esc(p.name)}${p.verified ? ' <span class="vbadge">✔ Verified</span>' : ''}`;
window.placeOf = p => [p.area, p.city].filter(Boolean).join(', ');
// a photo that fails to load is removed, so the letter avatar (or empty frame) shows instead of a broken icon
document.addEventListener('error', e => { const t = e.target; if (t && t.tagName === 'IMG' && t.closest && t.closest('.avatar,.ba')) t.remove(); }, true);
async function shrink(file, max = 1280) {
  try {
    const bmp = await createImageBitmap(file), s = Math.min(1, max / Math.max(bmp.width, bmp.height));
    const c = document.createElement('canvas'); c.width = Math.round(bmp.width * s); c.height = Math.round(bmp.height * s);
    c.getContext('2d').drawImage(bmp, 0, 0, c.width, c.height);
    const b = await new Promise(r => c.toBlob(r, 'image/jpeg', 0.85));
    return b && b.size < file.size ? b : file;
  } catch { return file; }
}
// Uploads one photo straight to Cloudinary and returns its https URL. purpose: 'avatar' | 'gallery' | 'job'
window.uploadImage = async (file, purpose) => {
  if (!['image/jpeg', 'image/png', 'image/webp'].includes(file.type)) throw new Error('Please choose a JPG, PNG or WebP photo.');
  if (file.size > 15 * 1024 * 1024) throw new Error('That photo is too big (max 15 MB).');
  const cfg = await api('/api/upload/sign', 'POST', { purpose });
  const fd = new FormData(); fd.append('file', await shrink(file), 'photo.jpg');
  if (cfg.mode === 'signed') { fd.append('api_key', cfg.apiKey); fd.append('timestamp', cfg.timestamp); fd.append('signature', cfg.signature); fd.append('public_id', cfg.publicId); fd.append('overwrite', 'true'); }
  else { fd.append('upload_preset', cfg.preset); fd.append('folder', cfg.folder); }
  let r; try { r = await fetch(`https://api.cloudinary.com/v1_1/${cfg.cloudName}/image/upload`, { method: 'POST', body: fd }); } catch { throw new Error('Could not reach the photo service. Check your internet and try again.'); }
  const j = await r.json().catch(() => ({}));
  if (!r.ok || !j.secure_url) throw new Error((j.error && j.error.message) || 'Photo upload failed.');
  return j.secure_url;
};
window.pickImage = () => new Promise(res => { const i = document.createElement('input'); i.type = 'file'; i.accept = 'image/*'; i.onchange = () => res(i.files[0] || null); i.click(); });
// Profile photo dialog, shared by customer, provider and admin.
window.avatarModal = (me, done) => {
  const d = document.createElement('div'); d.className = 'modal';
  d.innerHTML = `<div class="card" style="text-align:center"><h2>Profile photo</h2><p class="sub">Visible to admins${me.role === 'provider' ? ' and to customers' : ''}.</p><div style="display:grid;place-items:center;margin:6px 0 18px">${avatarHTML(me, 'xl')}</div><div class="msg hidden"></div>
  <div class="row"><button class="btn" id="ch">${me.avatar ? 'Change photo' : 'Choose photo'}</button><button class="btn ghost" id="rm" ${me.avatar ? '' : 'disabled'}>Remove</button></div><button class="btn ghost block" id="cl" style="margin-top:12px">Close</button></div>`;
  document.body.appendChild(d);
  const m = $('.msg', d); $('#cl', d).onclick = () => d.remove();
  const run = async fn => { try { await fn(); toast('Photo updated'); d.remove(); done && done(); } catch (e) { showMsg(m, e.message, false); $('#ch', d).disabled = false; } };
  $('#ch', d).onclick = async () => { const f = await pickImage(); if (!f) return; $('#ch', d).disabled = true; showMsg(m, 'Uploading…', true); run(async () => { const url = await uploadImage(f, 'avatar'); await api('/api/avatar', 'POST', { avatar: url }); me.avatar = url; }); };
  $('#rm', d).onclick = () => run(async () => { await api('/api/avatar', 'POST', { avatar: null }); me.avatar = null; });
};
