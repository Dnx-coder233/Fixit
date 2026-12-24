'use strict';
let me, cats = [], cur = 'find';
const M = $('#main'), NAV = $('#nav');
const pill = s => `<span class="tag st-${s}">${esc(label(s))}</span>`;
const nav = (items, c) => { cur = c; NAV.innerHTML = items.map(([k, t]) => `<button data-k="${k}" class="${k === c ? 'on' : ''}">${t}</button>`).join(''); $$('button', NAV).forEach(b => b.onclick = () => views[b.dataset.k](b.dataset.k)); };
const CUST_NAV = [['find', '🔍 Find technicians'], ['post', '➕ Post a job'], ['tasks', '📋 My requests']];
const PROV_NAV = [['tasks', '📋 My jobs'], ['profile', '👤 My profile']];
const modal = html => { const d = document.createElement('div'); d.className = 'modal'; d.innerHTML = html; document.body.appendChild(d); return d; };

function pwModal() {
  const d = modal(`<form class="card"><h2>Change password</h2><p class="sub">You'll stay signed in on this device only.</p><label>Current password</label><div><input type="password" id="cp" required></div><label>New password</label><div><input type="password" id="np" required></div><div class="msg hidden"></div><div class="row" style="margin-top:20px"><button type="button" class="btn ghost" id="x">Cancel</button><button class="btn">Update</button></div></form>`);
  eyes(d); $('#x', d).onclick = () => d.remove();
  $('form', d).onsubmit = async e => { e.preventDefault(); try { await api('/api/change-password', 'POST', { current: $('#cp', d).value, password: $('#np', d).value }); d.remove(); toast('Password updated'); } catch (er) { showMsg($('.msg', d), er.message, false); } };
}

// ---------- shared pieces ----------
const baHTML = g => {
  if (!g) return '';
  const f = (u, t) => u ? `<figure><img src="${esc(thumb(u, 360, 270))}" alt="${t}" loading="lazy"><figcaption>${t}</figcaption></figure>` : '';
  return `<div class="ba ${g.before_url && g.after_url ? '' : 'one'}">${f(g.before_url, 'Before')}${f(g.after_url, 'After')}</div>`;
};
const ratingHTML = p => p.review_count ? `<span class="star">${stars(p.rating)}</span> <b>${p.rating}</b> <span class="mute">(${p.review_count})</span>` : '<span class="mute">No reviews yet</span>';
const availHTML = p => p.available ? '<span class="avail"><i></i>Available now</span>' : '';
const waBtn = p => p.wa ? `<a class="btn sm wa" href="${esc(waLink(p))}" target="_blank" rel="noopener">💬 WhatsApp</a>` : '';

const provCard = (p, i) => `<div class="tile pcard" style="animation-delay:${i * 40}ms">
  <div class="phead">${avatarHTML(p)}<div><h3>${provTitle(p)}</h3><div class="meta"><span class="tag">${esc(p.category)}</span><span>📍 ${esc(placeOf(p))}</span></div></div></div>
  <div class="rate">${ratingHTML(p)} ${availHTML(p)}</div>
  ${baHTML(p.preview)}
  <p style="color:var(--mute);font-size:14px;margin:6px 0 0">${esc(p.bio || 'Verified professional.')}</p>
  <div class="acts"><button class="btn sm" data-req="${p.id}">Request</button><button class="btn sm ghost" data-view="${p.id}">View profile</button>${waBtn(p)}</div></div>`;

const taskCard = (t, actions = '') => `<div class="tile"><div style="display:flex;justify-content:space-between;gap:8px;margin-bottom:8px"><span class="tag">${esc(t.category)}</span>${pill(t.status)}</div>
<h3 style="font-size:17px">${esc(t.title)}</h3><p style="color:var(--mute);margin:6px 0;font-size:14px">${esc(t.description || '')}</p>
${t.photo ? `<a href="${esc(t.photo)}" target="_blank" rel="noopener"><img class="jobimg" src="${esc(thumb(t.photo, 600, 360))}" alt="Photo of the problem"></a>` : ''}
<div style="font-size:13px;color:var(--mute)">📍 ${esc(t.location || '—')} · ${ago(t.created_at)}</div>
${me.role === 'customer' ? `<div style="font-size:13px;margin-top:8px">${t.provider_name ? '👷 ' + esc(t.provider_name) + (t.provider_phone ? ' · ' + esc(t.provider_phone) : '') : (t.requested_name ? 'Requested: ' + esc(t.requested_name) : 'Waiting for admin to assign a technician')}</div>`
  : `<div style="font-size:13px;margin-top:8px">👤 ${esc(t.customer_name)}${t.customer_phone ? ' · ' + esc(t.customer_phone) : ''}</div>`}
${t.my_rating ? `<div class="rate" style="margin-top:8px"><span class="star">${stars(t.my_rating)}</span> <span class="mute">${me.role === 'customer' ? 'Your review' : 'Customer review'}</span></div>` : ''}
${t.admin_note ? `<div class="hint">Admin note: ${esc(t.admin_note)}</div>` : ''}<div class="acts" style="margin-top:12px">${actions}</div></div>`;

// ---------- provider detail (customers; providers see their own through My profile) ----------
async function providerModal(id) {
  let r; try { r = await api('/api/providers/' + id); } catch (e) { return toast(e.message); }
  const p = r.provider;
  const d = modal(`<div class="card wide"><div class="phead">${avatarHTML(p)}<div><h3>${provTitle(p)}</h3><div class="meta"><span class="tag">${esc(p.category)}</span><span>📍 ${esc(placeOf(p))}</span></div></div></div>
  <div class="rate">${ratingHTML(p)} ${availHTML(p)}</div><p style="color:var(--mute);font-size:14px">${esc(p.bio || '')}</p>
  <div class="acts" style="margin:10px 0">${me.role === 'customer' ? `<button class="btn sm" id="rq">Request ${esc(p.name.split(' ')[0])}</button>` : ''}${waBtn(p)}</div>
  <div class="sec"><h3>Recent work</h3>${r.gallery.length ? `<div class="gal">${r.gallery.map(g => `<div>${baHTML(g)}${g.caption ? `<div class="hint">${esc(g.caption)}</div>` : ''}</div>`).join('')}</div>` : '<div class="mute" style="font-size:14px">No work photos yet.</div>'}</div>
  <div class="sec"><h3>Reviews</h3>${r.reviews.length ? r.reviews.map(v => `<div class="rev"><span class="star">${stars(v.rating)}</span> <b>${esc(v.reviewer)}</b> <span class="mute">· ${ago(v.created_at)}</span>${v.comment ? `<div>${esc(v.comment)}</div>` : ''}</div>`).join('') : '<div class="mute" style="font-size:14px">No reviews yet.</div>'}</div>
  <button class="btn ghost block" id="cl">Close</button></div>`);
  $('#cl', d).onclick = () => d.remove();
  const rq = $('#rq', d); if (rq) rq.onclick = () => { d.remove(); taskModal({ providerId: p.id, category: p.category, name: p.name }); };
}

const views = {
  async find() {
    nav(CUST_NAV, 'find');
    M.innerHTML = `<div class="filters"><select id="cat"><option value="">All skills</option>${cats.map(c => `<option>${esc(c)}</option>`).join('')}</select><input id="area" placeholder="Area (e.g. Ikeja)"><input id="q" placeholder="Search name or keyword…"></div>
    <label class="sw"><input type="checkbox" id="av"> <span class="avail"><i></i>Available now only</span></label><div id="res" class="grid"></div>`;
    const load = async () => {
      const qs = new URLSearchParams({ q: $('#q').value, category: $('#cat').value, area: $('#area').value, available: $('#av').checked ? '1' : '0' });
      let r; try { r = await api('/api/providers?' + qs); } catch (e) { return toast(e.message); }
      $('#res').innerHTML = r.length ? r.map(provCard).join('') : '<div class="empty" style="grid-column:1/-1">No technicians match yet. Try another skill or area.</div>';
      $$('#res [data-req]').forEach(b => { const p = r.find(x => x.id == b.dataset.req); b.onclick = () => taskModal({ providerId: p.id, category: p.category, name: p.name }); });
      $$('#res [data-view]').forEach(b => b.onclick = () => providerModal(b.dataset.view));
    };
    let t; ['q', 'area'].forEach(i => $('#' + i).oninput = () => { clearTimeout(t); t = setTimeout(load, 250); }); $('#cat').onchange = $('#av').onchange = load; load();
  },
  async post() { nav(CUST_NAV, 'post'); taskModal({}, true); },
  async tasks() {
    nav(me.role === 'customer' ? CUST_NAV : PROV_NAV, 'tasks');
    const r = await api('/api/my/tasks');
    M.innerHTML = r.length ? `<div class="grid">${r.map(t => taskCard(t, me.role === 'customer' ? (['pending_approval', 'approved', 'assigned'].includes(t.status) ? `<button class="btn bad sm" data-a="cancel" data-id="${t.id}">Cancel</button>` : (t.status === 'completed' && !t.my_rating ? `<button class="btn sm" data-a="review" data-id="${t.id}" data-n="${esc(t.provider_name || 'the technician')}">⭐ Leave a review</button>` : ''))
      : (t.status === 'assigned' ? `<button class="btn ok sm" data-a="accept" data-id="${t.id}">Accept</button><button class="btn bad sm" data-a="decline" data-id="${t.id}">Decline</button>` : t.status === 'accepted' ? `<button class="btn sm" data-a="complete" data-id="${t.id}">Mark complete</button>` : ''))).join('')}</div>`
      : `<div class="empty">${me.role === 'customer' ? 'No requests yet. Find a technician to get started.' : 'No jobs assigned yet. Admin will assign tasks to you here.'}</div>`;
    $$('[data-a]', M).forEach(b => b.onclick = async () => {
      if (b.dataset.a === 'review') return reviewModal(b.dataset.id, b.dataset.n);
      try { b.dataset.a === 'cancel' ? await api(`/api/tasks/${b.dataset.id}/cancel`, 'POST') : await api(`/api/tasks/${b.dataset.id}/respond`, 'POST', { action: b.dataset.a }); toast('Updated'); views.tasks(); } catch (e) { toast(e.message); }
    });
  },
  async profile() {
    nav(PROV_NAV, 'profile');
    let r; try { r = await api('/api/providers/' + me.id); me = { ...me, ...(await api('/api/me')).user }; } catch (e) { return toast(e.message); }
    const p = r.provider;
    M.innerHTML = `<div class="grid" style="grid-template-columns:repeat(auto-fit,minmax(300px,1fr))">
    <div class="tile"><div class="phead"><button class="avbtn" id="chg" title="Change photo">${avatarHTML(me, 'sm')}</button><div><h3>${provTitle(me)}</h3><div class="meta"><span class="tag">${esc(me.category)}</span><span>${ratingHTML(p)}</span></div></div></div>
      ${me.verified ? '' : '<div class="hint">Not verified yet. The admin adds the ✔ Verified badge after checking your details.</div>'}
      <label class="sw"><input type="checkbox" id="avl" ${me.available ? 'checked' : ''}> <span>Available now <span class="mute" style="font-weight:400">(shows a green dot to customers)</span></span></label>
      <form id="pf"><label>Area</label><input id="pa" maxlength="60" value="${esc(me.area || '')}" placeholder="e.g. Ikeja"><label>City</label><input id="pc" maxlength="60" required value="${esc(me.city || '')}">
      <label>WhatsApp number</label><input id="pwa" type="tel" maxlength="25" value="${esc(me.whatsapp || '')}" placeholder="0803 000 0000 (shows a WhatsApp button)"><label>About your work</label><textarea id="pb" maxlength="500">${esc(me.bio || '')}</textarea>
      <div class="msg hidden"></div><button class="btn block">Save profile</button></form></div>
    <div class="tile"><h3>Before &amp; after photos</h3><p class="hint">Show real jobs you have done. Up to 12.</p>
      <form id="gf"><label>Before photo</label><input type="file" id="gb" accept="image/*"><label>After photo</label><input type="file" id="ga" accept="image/*"><label>Short caption</label><input id="gc" maxlength="120" placeholder="e.g. Replaced kitchen sink pipes">
      <div class="msg hidden"></div><button class="btn block">Add to my work</button></form>
      <div class="gal" style="margin-top:16px">${r.gallery.map(g => `<div>${baHTML(g)}<div class="thumbdel"><span class="hint">${esc(g.caption || '')}</span><button class="btn bad sm" data-del="${g.id}">Delete</button></div></div>`).join('')}</div></div>
    <div class="tile"><h3>My reviews</h3>${r.reviews.length ? r.reviews.map(v => `<div class="rev"><span class="star">${stars(v.rating)}</span> <b>${esc(v.reviewer)}</b> <span class="mute">· ${ago(v.created_at)}</span>${v.comment ? `<div>${esc(v.comment)}</div>` : ''}</div>`).join('') : '<p class="mute" style="font-size:14px">No reviews yet. Customers can review you after a completed job.</p>'}</div></div>`;
    $('#chg').onclick = () => avatarModal(me, () => { header(); views.profile(); });
    $('#avl').onchange = async e => { try { await api('/api/profile', 'POST', { available: e.target.checked }); me.available = e.target.checked; toast(e.target.checked ? 'You are shown as available' : 'You are shown as unavailable'); } catch (er) { e.target.checked = !e.target.checked; toast(er.message); } };
    const sub = (f, fn) => f.onsubmit = async e => { e.preventDefault(); const btn = $('.btn', f), m = $('.msg', f); m.classList.add('hidden'); busy(btn, true); try { await fn(m); } catch (er) { showMsg(m, er.message, false); } busy(btn, false); };
    sub($('#pf'), async m => { await api('/api/profile', 'POST', { area: $('#pa').value, city: $('#pc').value, whatsapp: $('#pwa').value, bio: $('#pb').value }); toast('Profile saved'); views.profile(); });
    sub($('#gf'), async m => {
      const fb = $('#gb').files[0], fa = $('#ga').files[0];
      if (!fb && !fa) throw new Error('Choose a before or an after photo.');
      showMsg(m, 'Uploading photos…', true);
      const before = fb ? await uploadImage(fb, 'gallery') : null, after = fa ? await uploadImage(fa, 'gallery') : null;
      await api('/api/gallery', 'POST', { before, after, caption: $('#gc').value }); toast('Added to your work'); views.profile();
    });
    $$('[data-del]', M).forEach(b => b.onclick = async () => { if (!confirm('Delete this job from your profile?')) return; try { await api('/api/gallery/' + b.dataset.del, 'DELETE'); views.profile(); } catch (e) { toast(e.message); } });
  },
};

function reviewModal(taskId, name) {
  let rating = 0;
  const d = modal(`<form class="card"><h2>Rate ${esc(name)}</h2><p class="sub">Your honest review helps other customers.</p><div class="pick">${[1, 2, 3, 4, 5].map(n => `<button type="button" data-n="${n}" aria-label="${n} stars">★</button>`).join('')}</div>
  <label>Comment (optional)</label><textarea id="rc" maxlength="500" placeholder="How was the work and timing?"></textarea><div class="msg hidden"></div>
  <div class="row" style="margin-top:20px"><button type="button" class="btn ghost" id="x">Cancel</button><button class="btn">Submit</button></div></form>`);
  $('#x', d).onclick = () => d.remove();
  $$('.pick button', d).forEach(b => b.onclick = () => { rating = +b.dataset.n; $$('.pick button', d).forEach(x => x.classList.toggle('on', +x.dataset.n <= rating)); });
  $('form', d).onsubmit = async e => { e.preventDefault(); if (!rating) return showMsg($('.msg', d), 'Tap a star to rate.', false); try { await api(`/api/tasks/${taskId}/review`, 'POST', { rating, comment: $('#rc', d).value }); d.remove(); toast('Thank you for your review'); views.tasks(); } catch (er) { showMsg($('.msg', d), er.message, false); } };
}

function taskModal(pre, page) {
  const d = modal(`<form class="card wide"><h2>${pre.name ? 'Request ' + esc(pre.name) : 'Post a job'}</h2><p class="sub">An admin reviews every request before it goes to a technician.</p>
  <label>Service</label><select id="tc">${cats.map(c => `<option ${c === pre.category ? 'selected' : ''}>${esc(c)}</option>`).join('')}</select>
  <label>What do you need?</label><input id="tt" required maxlength="100" placeholder="e.g. Fix leaking kitchen sink"><label>Details</label><textarea id="td" maxlength="1000"></textarea>
  <label>Location</label><input id="tl" maxlength="150" placeholder="Address or area"><label>Photo of the problem (optional)</label><input type="file" id="tp" accept="image/*"><img id="pv" class="jobimg hidden" alt="">
  <div class="msg hidden"></div><div class="row" style="margin-top:20px"><button type="button" class="btn ghost" id="x">Cancel</button><button class="btn">Submit</button></div></form>`);
  $('#x', d).onclick = () => { d.remove(); if (page) views.find(); };
  $('#tp', d).onchange = e => { const f = e.target.files[0], pv = $('#pv', d); if (f) { pv.src = URL.createObjectURL(f); pv.classList.remove('hidden'); } else pv.classList.add('hidden'); };
  $('form', d).onsubmit = async e => {
    e.preventDefault(); const btn = $('.btn:not(.ghost)', d), m = $('.msg', d); m.classList.add('hidden'); busy(btn, true);
    try {
      const f = $('#tp', d).files[0]; let photo;
      if (f) { showMsg(m, 'Uploading photo…', true); photo = await uploadImage(f, 'job'); }
      await api('/api/tasks', 'POST', { category: $('#tc', d).value, title: $('#tt', d).value, description: $('#td', d).value, location: $('#tl', d).value, providerId: pre.providerId, photo });
      d.remove(); toast('Request sent for approval'); views.tasks();
    } catch (er) { showMsg(m, er.message, false); busy(btn, false); }
  };
}

let avBtn;
function header() {
  if (!avBtn) { avBtn = document.createElement('button'); avBtn.className = 'avbtn'; avBtn.title = 'Change profile photo'; $('.who').prepend(avBtn); avBtn.onclick = () => avatarModal(me, () => { header(); if (cur === 'profile') views.profile(); }); }
  avBtn.innerHTML = avatarHTML(me, 'sm');
}
(async () => {
  try { me = (await api('/api/me')).user; } catch { return location.href = '/'; }
  if (me.role === 'admin') return location.href = '/admin-portal';
  cats = await api('/api/categories');
  $('#uname').textContent = me.name; $('#urole').textContent = me.role === 'provider' ? 'Service provider' : 'Customer';
  $('#out').onclick = logout; $('#pw').onclick = pwModal; header();
  me.role === 'customer' ? views.find() : views.tasks();
})();
