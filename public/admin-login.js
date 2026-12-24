'use strict';
let tok = null;
const go = v => { ['setup', 'login', 'forgot', 'reset'].forEach(x => $('#v-' + x).classList.toggle('hidden', x !== v)); $$('.msg').forEach(m => m.classList.add('hidden')); };
$$('[data-go]').forEach(b => b.onclick = () => go(b.dataset.go)); eyes(document);
const sub = (form, fn) => form.onsubmit = async e => { e.preventDefault(); const btn = $('.btn', form), m = $('.msg', form); m.classList.add('hidden'); busy(btn, true); try { await fn(m); } catch (err) { showMsg(m, err.message, false); } busy(btn, false); };
sub($('#v-login'), async () => { const d = await api('/api/admin/login', 'POST', { email: $('#le').value, password: $('#lp').value }); location.href = d.redirect; });
sub($('#v-forgot'), async m => { const d = await api('/api/forgot', 'POST', { email: $('#fe').value }); showMsg(m, d.message, true); });
sub($('#v-reset'), async m => { const d = await api('/api/reset', 'POST', { token: tok, password: $('#rp').value }); showMsg(m, d.message, true); history.replaceState(null, '', location.pathname); setTimeout(() => go('login'), 1500); });
const h = location.hash.match(/reset=([\w-]+)/); if (h) { tok = h[1]; go('reset'); history.replaceState(null, '', location.pathname); }

sub($('#v-setup'), async () => { const d = await api('/api/admin/setup', 'POST', { code: $('#sc').value, name: $('#sn').value, email: $('#se').value, password: $('#sp').value }); location.href = d.redirect; });
if (!h) api('/api/admin/setup-status').then(r => go(r.needed ? 'setup' : 'login'), () => go('login'));
