/* Connects the app to Supabase: sign-in, saved data and live updates.
   The app in index.html asks for "db", "user" and "downloads" through window.claude.use(). */
{
const cfg = window.APP_CONFIG || {};
const configured = /^https?:\/\//.test(cfg.supabaseUrl || '') && !/PASTE/.test(cfg.supabaseKey || 'PASTE');
const sb = configured ? supabase.createClient(cfg.supabaseUrl.trim().replace(/\/(rest\/v1\/?)?$/, ''), cfg.supabaseKey.trim()) : null;

/* ---------- sign-in screen ---------- */
document.head.insertAdjacentHTML('beforeend', `<style>
#gate{position:fixed;inset:0;z-index:20;background:var(--top);color:#fff;display:grid;place-items:center;padding:20px;overflow:auto}
#gate form{width:min(400px,100%);display:grid;gap:14px}#gate h1{font-size:44px}#gate input{color:var(--ink)}
#gate button{background:#fff;color:#0b4650;border-color:#fff}#gate .err{color:#ffd9d4;margin:0;min-height:1.5em}
#acct{display:flex;flex-wrap:wrap;gap:4px 14px;align-items:center;font-size:14px;margin-bottom:10px}
#acct button{min-height:36px;padding:4px 0;border:0;background:none;color:#fff;text-decoration:underline;text-underline-offset:3px;font-weight:500}</style>`);
const el = html => { const t = document.createElement('template'); t.innerHTML = html.trim(); return t.content.firstChild; };
const gate = el(`<div id="gate"><form><div><h1>Production monitor</h1><p>Naturub Accessories Egypt (Pvt) Ltd</p></div>
<label>Email<input type="email" id="gEmail" autocomplete="username" required></label>
<label>Password<input type="password" id="gPass" autocomplete="current-password" required></label>
<button id="gGo">Sign in</button><p class="err" role="alert"></p></form></div>`);
const gateErr = t => { gate.querySelector('.err').textContent = t; };
const signIn = () => new Promise(done => {
  document.body.append(gate);
  gate.querySelector('form').onsubmit = async e => {
    e.preventDefault();
    const b = gate.querySelector('button'); b.disabled = true; gateErr('');
    try {
      const { data, error } = await sb.auth.signInWithPassword({ email: gate.querySelector('#gEmail').value.trim(), password: gate.querySelector('#gPass').value });
      if (error) gateErr(error.code === 'invalid_credentials' ? 'The email or password is wrong.' : error.status === 429 ? 'Too many tries. Wait a few minutes.' : 'Could not sign in. ' + error.message);
      else { gate.remove(); done(data.session); }
    } catch { gateErr('Could not reach the server. Check the internet connection.'); }
    b.disabled = false;
  };
});
const newPassword = () => {
  const d = el(`<dialog><form><h2>Change password</h2><label>New password, at least 8 characters<input type="password" id="npw" autocomplete="new-password" minlength="8" required></label><p class="err" role="alert"></p><div class="end"><button type="button">Cancel</button><button class="main">Save</button></div></form></dialog>`);
  document.body.append(d); d.onclose = () => d.remove(); d.querySelector('[type=button]').onclick = () => d.close();
  d.querySelector('form').onsubmit = async e => { e.preventDefault(); const { error } = await sb.auth.updateUser({ password: d.querySelector('#npw').value }); if (error) d.querySelector('.err').textContent = error.message; else d.close(); };
  d.showModal();
};
const ROLE = { administrator: 'Administrator', manager: 'Manager', department_head: 'Department Head', leader: 'Leader', supervisor: 'Supervisor', operator: 'Operator', viewer: 'View only' };
const RIGHT = { record: 'Start and stop machines', hours: 'Enter machine running time', attendance: 'Mark attendance', allocate: 'Allocate operators to machines', operators: 'Add operators', reports: 'Reports and Excel downloads' };
/* Rights ticked first for each role. They can be changed for every user. */
const USUAL = { manager: ['reports'], department_head: ['reports'], leader: ['record', 'hours', 'attendance'], supervisor: ['record', 'hours', 'attendance', 'allocate', 'operators', 'reports'], operator: ['record', 'attendance'], viewer: [] };
/* ---------- Users tab: administrator and managers only ---------- */
const esc = v => String(v ?? '').replace(/[&<>"']/g, c => '&#' + c.charCodeAt(0) + ';');
const usersTab = (admin, myId) => {
  const nav = document.getElementById('nav'), pick = Object.keys(ROLE).filter(r => admin || !['administrator', 'manager'].includes(r));
  nav.append(el('<button role="tab" data-tab="users" aria-selected="false">Users</button>'));
  document.querySelector('main').append(el(`<section id="users" hidden><div class="row" style="justify-content:space-between;margin-bottom:6px"><h2>Users</h2><button class="main" id="uAdd">Create user</button></div>
<p class="soft" style="max-width:75ch;margin-bottom:16px">Rights let a person add new records. Only the administrator can change or remove records that are saved.${admin ? '' : ' Only the administrator can create managers.'}</p><p class="err" id="uListErr"></p><div class="scroll"><table id="tUsers"></table></div></section>`));
  const d = el(`<dialog id="dUser"><form><h2 id="uTitle"></h2><div class="f">
<label class="w">Name<input id="uName" maxlength="80" autocomplete="off"></label>
<label>Email<input id="uEmail" type="email" autocomplete="off"></label>
<label>Role<select id="uRole">${pick.map(r => `<option value="${r}">${ROLE[r]}</option>`).join('')}</select></label>
<label class="w"><span id="uPassL"></span><input id="uPass" type="text" autocomplete="off" spellcheck="false" minlength="8"><small id="uPassH"></small></label>
<fieldset class="w" id="uRights"><legend>Rights</legend><div class="chips">${Object.entries(RIGHT).map(([k, v]) => `<label><input type="checkbox" value="${k}"><span>${v}</span></label>`).join('')}</div></fieldset>
<p class="calc w" id="uInfo"></p></div><p class="err" id="uErr" role="alert"></p>
<div class="end"><button type="button" id="uStop" style="margin-inline-end:auto"></button><button type="button" id="uNo">Cancel</button><button class="main">Save</button></div></form></dialog>`);
  document.body.append(d);
  const $ = i => document.getElementById(i), boxes = () => [...d.querySelectorAll('#uRights input')];
  let list = [], who = null, busy = false;
  const call = async body => {
    const { data, error } = await sb.functions.invoke('manage-users', { body });
    if (error) throw Error(error.name === 'FunctionsHttpError' && error.context?.status === 401 ? 'Turn off "Verify JWT" for the manage-users function in Supabase, then try again.' : 'The manage-users function did not answer. Check that it is deployed in Supabase under Edge Functions.');
    if (data?.error) throw Error(data.error);
  };
  const load = async () => {
    const { data, error } = await sb.from('staff').select('id,email,name,role,rights,active').order('email');
    $('uListErr').textContent = error ? 'The list could not be loaded. Check the connection.' : ''; if (error) return;
    list = data;
    $('tUsers').innerHTML = `<thead><tr><th>Name</th><th style="text-align:start">Role</th><th style="text-align:start">Rights</th><th></th></tr></thead><tbody>${list.map((u, i) => `<tr><td>${esc(u.name || u.email)}<small>${esc(u.email)}</small></td><td style="text-align:start">${ROLE[u.role] || 'No access yet'}${u.active ? '' : '<small>Access stopped</small>'}</td><td style="text-align:start;white-space:normal;min-width:220px">${u.role === 'administrator' ? 'Everything, and can change saved records' : esc((u.role === 'manager' ? ['Create users'] : []).concat((u.rights || []).map(k => RIGHT[k])).join(', ') || (u.role === 'none' ? 'Press Edit to give a role' : 'View only'))}</td><td>${admin || !['administrator', 'manager'].includes(u.role) ? `<button data-u="${i}">Edit</button>` : ''}</td></tr>`).join('')}</tbody>`;
  };
  const ui = () => { const r = $('uRole').value; $('uRights').hidden = r === 'administrator'; $('uInfo').textContent = r === 'administrator' ? 'Can do everything, including changing and removing saved records.' : r === 'manager' ? 'Can create users and assign rights, plus the rights ticked here. Cannot change saved records.' : 'Can see all screens' + (boxes().some(b => b.checked) ? ' and use the rights ticked here.' : ' but not record anything.') + ' Cannot change saved records.'; };
  const show = u => {
    who = u; const self = u?.id === myId;
    $('uTitle').textContent = u ? 'Edit user' : 'Create user'; $('uName').value = u?.name || ''; $('uEmail').value = u?.email || ''; $('uEmail').disabled = !!u; $('uPass').value = '';
    $('uRole').value = u && u.role !== 'none' ? u.role : 'supervisor'; $('uRole').disabled = self;
    const have = u && u.role !== 'none' ? u.rights || [] : USUAL.supervisor; for (const b of boxes()) b.checked = have.includes(b.value);
    $('uPassL').textContent = u ? 'New password' : 'First password'; $('uPassH').textContent = u ? 'Leave empty to keep the present one.' : 'At least 8 characters. Give it to the person; they can change it after signing in.';
    $('uStop').hidden = !u || self; $('uStop').textContent = u?.active ? 'Stop access' : 'Give access again'; $('uErr').textContent = ''; ui(); d.showModal();
  };
  const save = async active => {
    if (busy) return; busy = true; $('uErr').textContent = '';
    try {
      const pw = $('uPass').value.trim(), f = { name: $('uName').value.trim(), role: $('uRole').value, rights: boxes().filter(b => b.checked).map(b => b.value), active };
      if (!f.name) throw Error('Enter the name.');
      if ((!who || pw) && pw.length < 8) throw Error('The password needs at least 8 characters.');
      if (!who) await call({ action: 'create', email: $('uEmail').value.trim(), password: pw, ...f });
      else { await call({ action: 'update', id: who.id, ...f }); if (pw) await call({ action: 'password', id: who.id, password: pw }); }
      d.close(); await load();
    } catch (e) { $('uErr').textContent = e.message; }
    busy = false;
  };
  $('uRole').onchange = () => { for (const b of boxes()) b.checked = (USUAL[$('uRole').value] || []).includes(b.value); ui(); };
  $('uRights').onchange = ui; $('uNo').onclick = () => d.close(); $('uAdd').onclick = () => show(null);
  d.querySelector('form').onsubmit = e => { e.preventDefault(); save(who ? who.active : true); };
  $('uStop').onclick = () => save(!who.active);
  $('tUsers').onclick = e => { const i = e.target.dataset.u; if (i) show(list[i]); };
  nav.addEventListener('click', e => { if (e.target.dataset.tab === 'users') load(); });
};
const start = (async () => {
  if (document.readyState === 'loading') await new Promise(r => addEventListener('DOMContentLoaded', r));
  if (!sb) { document.body.append(gate); gate.querySelector('form').innerHTML = '<h1>Setup is not finished</h1><p>Open config.js in GitHub and paste your Supabase project URL and publishable key.</p>'; return new Promise(() => {}); }
  let { data: { session } } = await sb.auth.getSession();
  if (!session) session = await signIn();
  let me = null;
  while (!me) {
    const { data, error } = await sb.from('staff').select('role,rights,active,name').eq('id', session.user.id).maybeSingle();
    if (!error) me = data && data.active ? data : { role: 'none', rights: [] };
    else if (/PGRST205|42P01|42501|42703/.test(error.code)) { document.body.append(gate); gate.querySelector('form').innerHTML = '<h1>Database is not ready</h1><p>Run the newest schema.sql in the Supabase SQL Editor, then reload this page.</p>'; return new Promise(() => {}); }
    else await new Promise(r => setTimeout(r, 4000));
  }
  const role = me.role;
  const a = el('<div id="acct"><span></span><button>Change password</button><button>Sign out</button></div>');
  a.firstChild.textContent = `${me.name || session.user.email}, ${ROLE[role] || 'No access yet'}`;
  a.children[1].onclick = newPassword; a.children[2].onclick = () => sb.auth.signOut({ scope: 'local' });
  document.querySelector('header .wrap').prepend(a);
  sb.auth.onAuthStateChange(ev => { if (ev === 'SIGNED_OUT') setTimeout(() => location.reload(), 0); });
  if (role === 'administrator' || role === 'manager') usersTab(role === 'administrator', session.user.id);
  return { role, rights: me.rights };
})();

/* ---------- saved data ---------- */
const cols = new Map(); // collection -> {rows: Map(path -> row), ready, listeners}
const split = p => { const i = p.lastIndexOf('/'); return { path: p, col: p.slice(0, i), id: p.slice(i + 1) }; };
const snap = r => ({ id: split(r.path).id, exists: true, data: () => r.data, metadata: { fromCache: false, hasPendingWrites: false } });
const emit = c => { const s = { docs: [...c.rows.values()].sort((a, b) => a.path < b.path ? -1 : 1).map(snap), metadata: { fromCache: false } }; for (const f of c.listeners) f(s); };
const fail = e => /^PM/.test(e.code) ? Error(e.message) : ({ code: e.code === '42501' ? 'invalid_argument' : 'unavailable', message: e.message || '' });
let newest = '';
const take = rows => { // keep the newest copy of each row, then redraw once
  const hit = new Set();
  for (const r of rows) {
    if (r.updated_at > newest) newest = r.updated_at;
    const c = cols.get(split(r.path).col), old = c?.rows.get(r.path);
    if (c && (!old || old.rev < r.rev)) { c.rows.set(r.path, r); hit.add(c); }
  }
  for (const c of hit) if (c.ready) emit(c);
};
const F = 'path,data,rev,updated_at';
const load = async name => {
  const c = cols.get(name), before = new Map(c.rows);
  try {
    const { data, error } = await sb.from('docs').select(F).eq('col', name);
    if (error) throw error;
    const got = new Set(data.map(r => r.path));
    for (const p of before.keys()) if (!got.has(p)) c.rows.delete(p);
    c.ready = false; take(data); c.ready = true; emit(c);
  } catch { setTimeout(() => load(name), 5000); }
};
/* Ask only for rows changed since the last look. Fills any gap in the live connection. */
let asking = false;
const catchUp = async () => {
  if (asking || !cols.size) return; asking = true;
  try {
    const since = newest ? new Date(Date.parse(newest) - 10000).toISOString() : '1970-01-01T00:00:00Z';
    const { data } = await sb.from('docs').select(F).in('col', [...cols.keys()]).gte('updated_at', since);
    if (data) take(data);
  } catch {} asking = false;
};
let live = false, tick = 0;
const goLive = () => {
  sb.channel('docs').on('postgres_changes', { event: '*', schema: 'public', table: 'docs' }, p => {
    if (p.eventType === 'DELETE') { for (const [n, c] of cols) if (c.rows.has(p.old.path)) load(n); }
    else if (p.new?.data) take([p.new]); else catchUp();
  }).subscribe(s => { live = s === 'SUBSCRIBED'; if (live) catchUp(); });
  setInterval(() => { if (++tick % (live ? 8 : 1) === 0 && !document.hidden) catchUp(); }, 15000);
  document.addEventListener('visibilitychange', () => { if (!document.hidden) catchUp(); });
};
const doc = path => ({
  id: split(path).id, path,
  async get() { const { data, error } = await sb.from('docs').select(F).eq('path', path).maybeSingle(); if (error) throw fail(error); if (!data) return { id: split(path).id, exists: false, data: () => undefined, metadata: { fromCache: false } }; take([data]); return snap(data); },
  async set(v) { const { data, error } = await sb.from('docs').upsert({ ...split(path), data: v }).select(F).single(); if (error) throw fail(error); take([data]); },
  async update(v) { const { data, error } = await sb.rpc('doc_merge', { p_path: path, p_patch: v }); if (error) throw fail(error); if (!data?.length) throw { code: 'invalid_argument', message: 'Not found' }; take(data); }
});
const db = {
  doc,
  collection: name => ({
    doc: id => doc(name + '/' + (id || crypto.randomUUID())),
    onSnapshot(f) {
      let c = cols.get(name);
      if (!c) { cols.set(name, c = { rows: new Map(), ready: false, listeners: new Set() }); c.listeners.add(f); load(name); }
      else { c.listeners.add(f); if (c.ready) queueMicrotask(() => c.listeners.has(f) && emit(c)); }
      return () => c.listeners.delete(f);
    }
  })
};

/* ---------- what the app asks for ---------- */
let once = false;
window.claude = {
  async use(name) {
    const { role, rights } = await start;
    if (name === 'db') { if (role === 'none') return null; if (!once) { once = true; goLive(); } return db; }
    if (name === 'user') return { access: async () => role === 'administrator' ? { admin: true } : Object.fromEntries((rights || []).map(k => [k, true])) };
    if (name === 'downloads') return { async save({ filename, data }) { const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([data])); a.download = filename; document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 60000); } };
    return null;
  }
};
}
