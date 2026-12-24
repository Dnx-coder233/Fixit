'use strict';
let role = 'customer', resetToken = null;
const views = ['login', 'signup', 'forgot', 'reset'];
const go = v => { views.forEach(x => $('#v-' + x).classList.toggle('hidden', x !== v)); $$('.msg').forEach(m => m.classList.add('hidden')); const el = $('#v-' + v); el.style.animation = 'none'; void el.offsetWidth; el.style.animation = ''; $('#roleTabs').classList.toggle('hidden', v === 'reset' || v === 'forgot'); };
$$('[data-go]').forEach(b => b.onclick = () => go(b.dataset.go));
$$('#roleTabs button').forEach((b, i) => b.onclick = () => {
  role = b.dataset.r; $('#roleTabs').dataset.i = i; $$('#roleTabs button').forEach(x => x.classList.toggle('on', x === b));
  $('#provFields').classList.toggle('hidden', role !== 'provider');
  $('#loginSub').textContent = role === 'provider' ? 'Sign in to manage your jobs and requests.' : 'Sign in to find and book trusted technicians.';
  $('#signupSub').textContent = role === 'provider' ? 'Offer your skills to customers. Admin verifies every provider.' : 'Join as a customer. An admin approves new accounts.';
});
eyes(document);
api('/api/categories').then(c => $('#sc').innerHTML = c.map(x => `<option>${esc(x)}</option>`).join(''));
const sub = (form, fn) => form.onsubmit = async e => { e.preventDefault(); const btn = $('.btn', form), m = $('.msg', form); m.classList.add('hidden'); busy(btn, true); try { await fn(m); } catch (err) { showMsg(m, err.message, false); } busy(btn, false); };

sub($('#v-login'), async () => { const d = await api('/api/login', 'POST', { email: $('#le').value, password: $('#lp').value, role }); location.href = d.redirect; });
sub($('#v-signup'), async m => {
  const d = await api('/api/register', 'POST', { role, name: $('#sn').value, email: $('#se').value, phone: $('#sph').value, password: $('#sp').value, category: $('#sc').value, city: $('#sci').value, area: $('#sa').value, whatsapp: $('#sw').value, bio: $('#sb').value });
  showMsg(m, d.message, true); $('#v-signup').reset();
});
sub($('#v-forgot'), async m => { const d = await api('/api/forgot', 'POST', { email: $('#fe').value }); showMsg(m, d.message, true); });
sub($('#v-reset'), async m => {
  const d = await api('/api/reset', 'POST', { token: resetToken, password: $('#rp').value });
  showMsg(m, d.message, true); history.replaceState(null, '', '/'); setTimeout(() => { go('login'); $('#roleTabs').classList.remove('hidden'); }, 1600);
});
const h = location.hash.match(/reset=([\w-]+)/);
if (h) { resetToken = h[1]; go('reset'); history.replaceState(null, '', location.pathname); }
