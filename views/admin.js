'use strict';
let me, cur = 'dash';
const M = $('#main'), NAV = $('#nav');
const pill = s => `<span class="tag st-${s}">${esc(label(s))}</span>`;
const TABS = [['dash', '📊 Overview'], ['users', '👥 Accounts'], ['tasks', '🧰 Tasks']];
const nav = c => { cur = c; NAV.innerHTML = TABS.map(([k, t]) => `<button data-k="${k}" class="${k === c ? 'on' : ''}">${t}</button>`).join(''); $$('button', NAV).forEach(b => b.onclick = () => V[b.dataset.k]()); };
function pwModal() {
  const d = document.createElement('div'); d.className = 'modal';
  d.innerHTML = `<form class="card"><h2>Change admin password</h2><p class="sub">Other sessions are signed out.</p><label>Current password</label><div><input type="password" id="cp" required></div><label>New password</label><div><input type="password" id="np" required></div><div class="msg hidden"></div><div class="row" style="margin-top:20px"><button type="button" class="btn ghost" id="x">Cancel</button><button class="btn">Update</button></div></form>`;
  document.body.appendChild(d); eyes(d); $('#x', d).onclick = () => d.remove();
  $('form', d).onsubmit = async e => { e.preventDefault(); try { await api('/api/change-password', 'POST', { current: $('#cp', d).value, password: $('#np', d).value }); d.remove(); toast('Password updated'); } catch (er) { showMsg($('.msg', d), er.message, false); } };
}
const who = (name, avatar, extra = '') => `<div style="display:flex;gap:10px;align-items:center">${avatarHTML({ name, avatar }, 'sm')}<div>${extra}</div></div>`;
const V = {
  async dash() {
    nav('dash'); const s = await api('/api/admin/stats');
    const items = [['pendingUsers', 'Accounts awaiting approval'], ['pendingTasks', 'Tasks awaiting approval'], ['activeTasks', 'Active tasks'], ['completed', 'Completed tasks'], ['customers', 'Approved customers'], ['providers', 'Approved providers']];
    M.innerHTML = `<div class="grid">${items.map(([k, t], i) => `<div class="tile stat" style="animation-delay:${i * 60}ms"><b>${s[k]}</b><span>${t}</span></div>`).join('')}</div>`;
  },
  async users() {
    nav('users');
    M.innerHTML = `<div class="filters"><select id="fs"><option value="pending">Pending approval</option><option value="">All statuses</option><option value="approved">Approved</option><option value="rejected">Rejected</option><option value="suspended">Suspended</option></select><select id="fr"><option value="">Customers & providers</option><option value="customer">Customers</option><option value="provider">Providers</option></select></div><div class="tablebox" id="tb"></div>`;
    const load = async () => {
      const r = await api(`/api/admin/users?status=${$('#fs').value}&role=${$('#fr').value}`);
      $('#tb').innerHTML = r.length ? `<table><tr><th>Name</th><th>Contact</th><th>Role</th><th>Details</th><th>Status</th><th>Actions</th></tr>${r.map(u => `<tr><td>${who(u.name, u.avatar, `<b>${esc(u.name)}${u.verified ? ' <span class="vbadge">✔ Verified</span>' : ''}</b><div class="hint">${ago(u.created_at)}</div>`)}</td><td>${esc(u.email)}<div class="hint">${esc(u.phone)}</div></td><td>${esc(u.role)}</td><td>${u.role === 'provider' ? `<span class="tag">${esc(u.category)}</span> ${esc(placeOf(u))}${u.available ? ' <span class="avail"><i></i>Available</span>' : ''}<div class="hint">${esc(u.bio || '')}</div>${u.whatsapp ? `<div class="hint">WhatsApp: ${esc(u.whatsapp)}</div>` : ''}` : '—'}</td><td>${pill(u.status)}</td>
      <td><div class="acts">${u.status !== 'approved' ? `<button class="btn ok sm" data-s="approved" data-id="${u.id}">Approve</button>` : ''}${u.status === 'pending' ? `<button class="btn bad sm" data-s="rejected" data-id="${u.id}">Reject</button>` : ''}${u.status === 'approved' ? `<button class="btn bad sm" data-s="suspended" data-id="${u.id}">Suspend</button>` : ''}${u.role === 'provider' && u.status === 'approved' ? `<button class="btn ghost sm" data-v="${u.verified ? 0 : 1}" data-id="${u.id}">${u.verified ? 'Remove badge' : '✔ Verify'}</button>` : ''}</div></td></tr>`).join('')}</table>` : '<div class="empty">Nothing here 🎉</div>';
      labelCells($('#tb'));
      $$('[data-s]', M).forEach(b => b.onclick = async () => { try { await api(`/api/admin/users/${b.dataset.id}/status`, 'POST', { status: b.dataset.s }); toast('Account ' + b.dataset.s); load(); } catch (e) { toast(e.message); } });
      $$('[data-v]', M).forEach(b => b.onclick = async () => { try { await api(`/api/admin/users/${b.dataset.id}/verify`, 'POST', { verified: b.dataset.v === '1' }); toast(b.dataset.v === '1' ? 'Provider verified' : 'Badge removed'); load(); } catch (e) { toast(e.message); } });
    };
    $('#fs').onchange = $('#fr').onchange = load; load();
  },
  async tasks() {
    nav('tasks');
    M.innerHTML = `<div class="filters"><select id="ft"><option value="pending_approval">Awaiting approval</option><option value="">All</option><option value="approved">Approved (unassigned)</option><option value="assigned">Assigned</option><option value="accepted">Accepted</option><option value="declined">Declined by provider</option><option value="completed">Completed</option><option value="rejected">Rejected</option><option value="cancelled">Cancelled</option></select></div><div class="tablebox" id="tb"></div>`;
    const load = async () => {
      const r = await api('/api/admin/tasks?status=' + $('#ft').value);
      $('#tb').innerHTML = r.length ? `<table><tr><th>#</th><th>Task</th><th>Customer</th><th>Provider</th><th>Status</th><th>Actions</th></tr>${r.map(t => `<tr><td>${t.id}</td><td><b>${esc(t.title)}</b><div class="hint"><span class="tag">${esc(t.category)}</span> 📍 ${esc(t.location || '—')}</div><div class="hint">${esc(t.description || '')}</div>${t.photo ? `<a href="${esc(t.photo)}" target="_blank" rel="noopener"><img class="jobimg" style="max-width:220px" src="${esc(thumb(t.photo, 440, 300))}" alt="Photo of the problem"></a>` : ''}</td><td>${who(t.customer_name, t.customer_avatar, `${esc(t.customer_name)}<div class="hint">${esc(t.customer_phone || '')}</div>`)}</td><td>${t.provider_name ? who(t.provider_name, t.provider_avatar, esc(t.provider_name)) : (t.requested_name ? 'Requested: ' + esc(t.requested_name) : '—')}${t.my_rating ? `<div class="star">${stars(t.my_rating)}</div>` : ''}</td><td>${pill(t.status)}</td>
      <td><div class="acts">${t.status === 'pending_approval' ? `<button class="btn ok sm" data-a="approve" data-id="${t.id}">Approve</button>` : ''}${['pending_approval', 'approved', 'declined', 'assigned'].includes(t.status) ? `<button class="btn sm" data-a="assign" data-id="${t.id}" data-c="${esc(t.category)}" data-rp="${t.requested_provider_id || ''}">Assign</button>` : ''}${['pending_approval', 'approved'].includes(t.status) ? `<button class="btn bad sm" data-a="reject" data-id="${t.id}">Reject</button>` : ''}</div></td></tr>`).join('')}</table>` : '<div class="empty">No tasks in this view.</div>';
      labelCells($('#tb')); $$('[data-a]', M).forEach(b => b.onclick = () => act(b, load));
    };
    $('#ft').onchange = load; load();
  },
};
async function act(b, reload) {
  const id = b.dataset.id, a = b.dataset.a;
  if (a === 'approve') { try { await api('/api/admin/tasks/' + id, 'POST', { action: a }); toast('Task approved'); reload(); } catch (e) { toast(e.message); } return; }
  const d = document.createElement('div'); d.className = 'modal';
  const provs = a === 'assign' ? await api('/api/admin/providers?category=' + encodeURIComponent(b.dataset.c)) : [];
  d.innerHTML = `<form class="card"><h2>${a === 'assign' ? 'Assign to a provider' : 'Reject task'}</h2><p class="sub">Task #${esc(id)}</p>
  ${a === 'assign' ? `<label>Approved ${esc(b.dataset.c)} providers</label><select id="pv" required>${provs.length ? provs.map(p => `<option value="${p.id}" ${String(p.id) === b.dataset.rp ? 'selected' : ''}>${esc(p.name)} – ${esc(p.city || '')}</option>`).join('') : '<option value="">No approved providers in this category</option>'}</select>` : ''}
  <label>Note ${a === 'assign' ? '(optional)' : ''}</label><textarea id="nt" maxlength="300"></textarea><div class="msg hidden"></div>
  <div class="row" style="margin-top:20px"><button type="button" class="btn ghost" id="x">Cancel</button><button class="btn ${a === 'reject' ? 'bad' : ''}">${a === 'assign' ? 'Assign' : 'Reject'}</button></div></form>`;
  document.body.appendChild(d); $('#x', d).onclick = () => d.remove();
  $('form', d).onsubmit = async e => { e.preventDefault(); try { await api('/api/admin/tasks/' + id, 'POST', { action: a, note: $('#nt', d).value, providerId: a === 'assign' ? $('#pv', d).value : undefined }); d.remove(); toast('Done'); reload(); } catch (er) { showMsg($('.msg', d), er.message, false); } };
}
let avBtn;
function header() {
  if (!avBtn) { avBtn = document.createElement('button'); avBtn.className = 'avbtn'; avBtn.title = 'Change profile photo'; $('.who').prepend(avBtn); avBtn.onclick = () => avatarModal(me, header); }
  avBtn.innerHTML = avatarHTML(me, 'sm');
}
(async () => {
  try { me = (await api('/api/me')).user; if (me.role !== 'admin') throw 0; } catch { return location.href = '/admin-portal'; }
  $('#uname').textContent = me.name; $('#out').onclick = async () => { try { await api('/api/logout', 'POST'); } catch {} location.href = '/admin-portal'; }; $('#pw').onclick = pwModal; header();
  V.dash();
})();
