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
const ROLE = { supervisor: 'Supervisor', operator: 'Operator', viewer: 'View only', none: 'No access yet' };
const start = (async () => {
  if (document.readyState === 'loading') await new Promise(r => addEventListener('DOMContentLoaded', r));
  if (!sb) { document.body.append(gate); gate.querySelector('form').innerHTML = '<h1>Setup is not finished</h1><p>Open config.js in GitHub and paste your Supabase project URL and publishable key.</p>'; return new Promise(() => {}); }
  let { data: { session } } = await sb.auth.getSession();
  if (!session) session = await signIn();
  let role = null;
  while (role === null) {
    const { data, error } = await sb.from('staff').select('role').eq('id', session.user.id).maybeSingle();
    if (!error) role = data?.role || 'none';
    else if (/PGRST205|42P01|42501/.test(error.code)) { document.body.append(gate); gate.querySelector('form').innerHTML = '<h1>Database is not ready</h1><p>Run schema.sql in the Supabase SQL Editor, then reload this page.</p>'; return new Promise(() => {}); }
    else await new Promise(r => setTimeout(r, 4000));
  }
  const a = el('<div id="acct"><span></span><button>Change password</button><button>Sign out</button></div>');
  a.firstChild.textContent = `${session.user.email}, ${ROLE[role]}`;
  a.children[1].onclick = newPassword; a.children[2].onclick = () => sb.auth.signOut({ scope: 'local' });
  document.querySelector('header .wrap').prepend(a);
  sb.auth.onAuthStateChange(ev => { if (ev === 'SIGNED_OUT') setTimeout(() => location.reload(), 0); });
  return { role };
})();

/* ---------- saved data ---------- */
const cols = new Map(); // collection -> {rows: Map(path -> row), ready, listeners}
const split = p => { const i = p.lastIndexOf('/'); return { path: p, col: p.slice(0, i), id: p.slice(i + 1) }; };
const snap = r => ({ id: split(r.path).id, exists: true, data: () => r.data, metadata: { fromCache: false, hasPendingWrites: false } });
const emit = c => { const s = { docs: [...c.rows.values()].sort((a, b) => a.path < b.path ? -1 : 1).map(snap), metadata: { fromCache: false } }; for (const f of c.listeners) f(s); };
const fail = e => ({ code: e.code === '42501' ? 'invalid_argument' : 'unavailable', message: e.message || '' });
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
    const { role } = await start;
    if (name === 'db') { if (role === 'none') return null; if (!once) { once = true; goLive(); } return db; }
    if (name === 'user') return { can: async () => role === 'supervisor' || role === 'operator', canEdit: async () => role === 'supervisor' };
    if (name === 'downloads') return { async save({ filename, data }) { const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([data], { type: 'text/csv;charset=utf-8' })); a.download = filename; document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 60000); } };
    return null;
  }
};
}
