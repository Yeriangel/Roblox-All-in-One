// Roblox All-in-One Premium server (Cloudflare Worker, no dependencies).
// Sells the Sniper as a one-time purchase per Roblox account, paid through YOUR PayPal account
// (PayPal, debit/credit card, Google Pay, Apple Pay). The extension asks /api/status which Roblox accounts paid.
//
// Settings (Cloudflare dashboard -> the worker -> Settings -> Variables and Secrets):
//   PAYPAL_CLIENT_ID   your PayPal app's Client ID                       (text)
//   PAYPAL_SECRET      your PayPal app's Secret                          (secret)
//   PAYPAL_ENV         "sandbox" to test with fake money, "live" for real (text, default sandbox)
//   PRICE              price, e.g. "4.99"                                (text, default 4.99)
//   CURRENCY           e.g. "USD"                                        (text, default USD)
//   OWNER_IDS          Roblox user IDs that always have Premium, "1,2"   (text, optional)
//   ADMIN_KEY          a long password for the admin panel at /admin   (secret, optional)
//   WEBHOOK_ID         PayPal webhook ID, removes Premium on refunds      (text, optional)
//   APPLE_PAY_FILE     contents of PayPal's Apple Pay domain file         (secret, optional)
//   GITHUB_TOKEN       read-only GitHub token for the private repo's releases (secret; needed once the repo is private)
// KV namespace binding: PREMIUM  (stores "premium:<robloxUserId>" -> purchase, "wl:<robloxUserId>" -> whitelisted tester)
// Whitelisted testers get every paid feature for free. Manage them at https://<your worker>/admin

const FEATURE = 'sniper';
const json = (data, status = 200) => new Response(JSON.stringify(data), {
  status, headers: { 'content-type': 'application/json', 'access-control-allow-origin': '*', 'cache-control': 'no-store' }
});
const cfg = (env) => ({
  api: env.PAYPAL_ENV === 'live' ? 'https://api-m.paypal.com' : 'https://api-m.sandbox.paypal.com',
  live: env.PAYPAL_ENV === 'live',
  price: /^\d+(\.\d{1,2})?$/.test(String(env.PRICE || '').trim()) ? Number(env.PRICE).toFixed(2) : '4.99',
  currency: /^[A-Z]{3}$/.test(String(env.CURRENCY || '').trim()) ? String(env.CURRENCY).trim() : 'USD',
  owners: String(env.OWNER_IDS || '').split(/[\s,]+/).filter((x) => /^\d+$/.test(x))
});
const validUid = (u) => /^\d{1,15}$/.test(String(u || '')) && Number(u) > 0;
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

// Why an account has the paid features: 'owner', 'whitelist', 'paid', or null
async function premiumReason(env, uid) {
  if (cfg(env).owners.includes(String(uid))) return 'owner';
  if (await env.PREMIUM.get('wl:' + uid)) return 'whitelist';
  const rec = await env.PREMIUM.get('premium:' + uid, 'json');
  return rec && !rec.revoked ? 'paid' : null;
}
const isPremium = async (env, uid) => !!(await premiumReason(env, uid));

// Roblox limits how often Cloudflare's shared servers may ask (429), so names are kept in KV for a week
// and a busy answer is retried a few times.
async function robloxUser(uid, env) {
  const ck = 'user:' + uid;
  if (env) { const c = await env.PREMIUM.get(ck, 'json').catch(() => null); if (c) return c; }
  let r;
  for (let i = 0; i < 3; i++) {
    r = await fetch('https://users.roblox.com/v1/users/' + uid);
    if (r.status !== 429 && r.status < 500) break;
    await new Promise((res) => setTimeout(res, 400 + i * 600));
  }
  if (r.status === 404) return null;
  if (!r.ok) throw Object.assign(new Error('Roblox is busy (' + r.status + '). Try again in a minute.'), { busy: true });
  const u = await r.json();
  const out = { id: u.id, name: u.name, displayName: u.displayName };
  if (env) await env.PREMIUM.put(ck, JSON.stringify(out), { expirationTtl: 7 * 86400 }).catch(() => {});
  return out;
}

// ---- PayPal REST API ----
async function paypalToken(env) {
  const r = await fetch(cfg(env).api + '/v1/oauth2/token', {
    method: 'POST',
    headers: { authorization: 'Basic ' + btoa(env.PAYPAL_CLIENT_ID + ':' + env.PAYPAL_SECRET), 'content-type': 'application/x-www-form-urlencoded' },
    body: 'grant_type=client_credentials'
  });
  if (!r.ok) throw new Error('PayPal sign-in failed (' + r.status + '). Check PAYPAL_CLIENT_ID, PAYPAL_SECRET and PAYPAL_ENV.');
  return (await r.json()).access_token;
}
async function paypal(env, path, method = 'GET', body) {
  const token = await paypalToken(env);
  const r = await fetch(cfg(env).api + path, {
    method,
    headers: { authorization: 'Bearer ' + token, 'content-type': 'application/json', prefer: 'return=representation' },
    body: body ? JSON.stringify(body) : undefined
  });
  let data = null; try { data = await r.json(); } catch {}
  return { status: r.status, data };
}

// Gives Premium for a captured payment after checking amount, currency and the Roblox user ID in custom_id
async function grantFromCapture(env, capture, orderId) {
  const c = cfg(env);
  const uid = String(capture.custom_id || '');
  if (!validUid(uid)) return { ok: false, error: 'The payment has no Roblox account attached.' };
  if (capture.status !== 'COMPLETED') return { ok: false, error: 'The payment is ' + String(capture.status || 'not finished').toLowerCase() + '. Premium turns on when PayPal completes it.', pending: capture.status === 'PENDING' };
  if (capture.amount?.value !== c.price || capture.amount?.currency_code !== c.currency) return { ok: false, error: 'The amount paid does not match the price.' };
  const key = 'premium:' + uid;
  const old = await env.PREMIUM.get(key, 'json');
  if (!old || old.revoked) {
    const name = (await robloxUser(uid, env).catch(() => null))?.name || '';
    await env.PREMIUM.put(key, JSON.stringify({ feature: FEATURE, orderId, captureId: capture.id, amount: c.price, currency: c.currency, at: Date.now(), live: c.live, name }),
      { metadata: { name, at: Date.now(), amount: c.price + ' ' + c.currency } });
  }
  return { ok: true, uid };
}

async function createOrder(env, req) {
  const { uid } = await req.json().catch(() => ({}));
  if (!validUid(uid)) return json({ error: 'Missing Roblox account.' }, 400);
  if (await isPremium(env, uid)) return json({ error: 'This Roblox account already has the Sniper.' }, 409);
  // If Roblox is busy, the payment still goes ahead: the user ID was already checked on the checkout page
  let user;
  try { user = await robloxUser(uid, env); } catch (e) { if (!e.busy) throw e; user = { name: 'user ' + uid }; }
  if (!user) return json({ error: 'That Roblox account does not exist.' }, 404);
  const c = cfg(env);
  const r = await paypal(env, '/v2/checkout/orders', 'POST', {
    intent: 'CAPTURE',
    purchase_units: [{
      amount: { currency_code: c.currency, value: c.price },
      description: `Roblox All-in-One Sniper for @${user.name}`.slice(0, 127),
      custom_id: String(uid),
      soft_descriptor: 'RAIO SNIPER'
    }],
    application_context: { brand_name: 'Roblox All-in-One', shipping_preference: 'NO_SHIPPING', user_action: 'PAY_NOW' }
  });
  if (!r.data?.id) return json({ error: 'PayPal could not start the payment (' + r.status + ').' }, 502);
  return json({ id: r.data.id });
}

async function captureOrder(env, req) {
  const { orderId } = await req.json().catch(() => ({}));
  if (!/^[A-Z0-9]{5,40}$/.test(String(orderId || ''))) return json({ error: 'Missing order.' }, 400);
  let r = await paypal(env, `/v2/checkout/orders/${orderId}/capture`, 'POST', {});
  // Already captured (a retry, or the webhook got there first): read the order instead
  if (r.status === 422 && JSON.stringify(r.data || {}).includes('ORDER_ALREADY_CAPTURED')) r = await paypal(env, `/v2/checkout/orders/${orderId}`);
  const capture = r.data?.purchase_units?.[0]?.payments?.captures?.[0];
  if (!capture) {
    const issue = r.data?.details?.[0]?.issue;
    if (issue === 'INSTRUMENT_DECLINED') return json({ error: 'The payment method was declined. Try another one.', retry: true }, 402);
    return json({ error: 'PayPal did not take the payment' + (issue ? ' (' + issue + ')' : '') + '.' }, 402);
  }
  const g = await grantFromCapture(env, capture, orderId);
  return json(g, g.ok ? 200 : 402);
}

// PayPal webhook: completes Premium for payments that finish later, and removes it on refunds and chargebacks
async function webhook(env, req) {
  const raw = await req.text();
  let event; try { event = JSON.parse(raw); } catch { return json({ error: 'bad body' }, 400); }
  if (!env.WEBHOOK_ID) return json({ ignored: 'WEBHOOK_ID is not set' });
  const h = (n) => req.headers.get(n);
  const v = await paypal(env, '/v1/notifications/verify-webhook-signature', 'POST', {
    auth_algo: h('paypal-auth-algo'), cert_url: h('paypal-cert-url'), transmission_id: h('paypal-transmission-id'),
    transmission_sig: h('paypal-transmission-sig'), transmission_time: h('paypal-transmission-time'),
    webhook_id: env.WEBHOOK_ID, webhook_event: event
  });
  if (v.data?.verification_status !== 'SUCCESS') return json({ error: 'not verified' }, 401);
  const res = event.resource || {};
  if (event.event_type === 'PAYMENT.CAPTURE.COMPLETED') {
    await grantFromCapture(env, res, res.supplementary_data?.related_ids?.order_id || '');
  } else if (['PAYMENT.CAPTURE.REFUNDED', 'PAYMENT.CAPTURE.REVERSED'].includes(event.event_type)) {
    // A refund's custom_id is copied from the capture; fall back to finding the capture by its ID
    let uid = res.custom_id;
    if (!validUid(uid)) {
      const capId = (res.links || []).find((l) => l.rel === 'up')?.href?.split('/').pop();
      if (capId) uid = (await paypal(env, '/v2/payments/captures/' + capId)).data?.custom_id;
    }
    if (validUid(uid)) {
      const rec = await env.PREMIUM.get('premium:' + uid, 'json');
      if (rec) await env.PREMIUM.put('premium:' + uid, JSON.stringify({ ...rec, revoked: event.event_type, revokedAt: Date.now() }), { metadata: { name: rec.name || '', at: rec.at, revoked: event.event_type } });
    }
  }
  return json({ ok: true });
}

// ---- Admin panel (/admin) and its API (/admin/api/*), protected by ADMIN_KEY ----
const adminOk = (env, req) => !!env.ADMIN_KEY && String(env.ADMIN_KEY).length >= 12 && req.headers.get('authorization') === 'Bearer ' + env.ADMIN_KEY;

async function headshots(ids) {
  if (!ids.length) return {};
  try {
    const t = await (await fetch(`https://thumbnails.roblox.com/v1/users/avatar-headshot?userIds=${ids.join(',')}&size=150x150&format=Png`)).json();
    return Object.fromEntries((t.data || []).map((x) => [String(x.targetId), x.imageUrl || '']));
  } catch { return {}; }
}
// Finds Roblox users by ID, exact username, or a part of a name
async function searchRoblox(q, env) {
  q = String(q || '').trim().replace(/^@/, '');
  const found = new Map();
  const add = (u) => { if (u && u.id && !found.has(String(u.id))) found.set(String(u.id), { id: String(u.id), name: u.name, displayName: u.displayName || u.name }); };
  if (/^\d{1,15}$/.test(q)) add(await robloxUser(q, env).catch(() => null));
  if (/^[A-Za-z0-9_]{3,20}$/.test(q)) {
    const r = await fetch('https://users.roblox.com/v1/usernames/users', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ usernames: [q], excludeBannedUsers: false }) }).catch(() => null);
    if (r?.ok) ((await r.json()).data || []).forEach(add);
  }
  if (q.length >= 3) {
    const r = await fetch('https://users.roblox.com/v1/users/search?limit=10&keyword=' + encodeURIComponent(q)).catch(() => null);
    if (r?.ok) ((await r.json()).data || []).forEach(add);
  }
  return [...found.values()].slice(0, 12);
}
async function listPrefix(env, prefix) {
  const out = []; let cursor;
  do {
    const page = await env.PREMIUM.list({ prefix, cursor });
    for (const k of page.keys) out.push({ id: k.name.slice(prefix.length), ...(k.metadata || {}) });
    cursor = page.list_complete ? null : page.cursor;
  } while (cursor && out.length < 5000);
  return out;
}

async function adminApi(env, req, url) {
  if (!adminOk(env, req)) return json({ error: 'Wrong admin key.' }, 401);
  const path = url.pathname.replace('/admin/api/', '');
  const body = req.method === 'POST' ? await req.json().catch(() => ({})) : {};
  const uid = String(body.uid || url.searchParams.get('uid') || '');
  if (path === 'search') {
    const users = await searchRoblox(url.searchParams.get('q'), env);
    const pics = await headshots(users.map((u) => u.id));
    const out = [];
    for (const u of users) out.push({ ...u, avatar: pics[u.id] || '', reason: await premiumReason(env, u.id) });
    return json({ users: out });
  }
  if (path === 'list') {
    const c = cfg(env);
    const [wl, paid] = await Promise.all([listPrefix(env, 'wl:'), listPrefix(env, 'premium:')]);
    const pics = await headshots([...new Set([...wl, ...paid].map((x) => x.id).concat(c.owners))].slice(0, 100));
    const pic = (x) => ({ ...x, avatar: pics[x.id] || '' });
    const owners = await Promise.all(c.owners.slice(0, 20).map(async (id) => ({ id, ...((await robloxUser(id, env).catch(() => null)) || {}) , ...{ id } })));
    return json({ whitelist: wl.map(pic), paid: paid.map(pic), owners: owners.map(pic), price: c.price, currency: c.currency, live: c.live });
  }
  if (!validUid(uid)) return json({ error: 'Missing Roblox user ID.' }, 400);
  if (path === 'whitelist/add') {
    const u = await robloxUser(uid, env);
    if (!u) return json({ error: 'That Roblox account does not exist.' }, 404);
    const note = String(body.note || '').slice(0, 100);
    await env.PREMIUM.put('wl:' + uid, JSON.stringify({ name: u.name, displayName: u.displayName, note, at: Date.now() }), { metadata: { name: u.name, displayName: u.displayName, note, at: Date.now() } });
    return json({ ok: true, uid, name: u.name });
  }
  if (path === 'whitelist/remove') { await env.PREMIUM.delete('wl:' + uid); return json({ ok: true, uid }); }
  if (path === 'paid/revoke') { await env.PREMIUM.delete('premium:' + uid); return json({ ok: true, uid }); }
  return json({ error: 'not found' }, 404);
}

function adminPage() {
  return new Response(`<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="robots" content="noindex"><title>Admin · Roblox All-in-One Premium</title><style>${CSS}${ADMIN_CSS}</style></head>
<body><main class="wide">
<div id="login"><h1>🔐 Premium admin</h1><p class="small">Type your ADMIN_KEY (from Cloudflare). It stays in this browser tab only.</p>
<form id="lf"><input id="key" type="password" placeholder="Admin key" autocomplete="current-password"><button>Sign in</button></form><p id="lerr" class="small err"></p></div>
<div id="app" hidden>
  <div class="bar"><h1>🎯 Premium admin</h1><span id="mode" class="tag"></span><button id="out" class="ghost">Sign out</button></div>
  <h2>Add a tester</h2>
  <p class="small">Testers on the whitelist get every paid feature for free. Search by username, display name or user ID.</p>
  <form id="sf"><input id="q" placeholder="Roblox username or ID" autocomplete="off"><button>Search</button></form>
  <div id="results"></div>
  <h2>Whitelist <span id="wlc" class="count"></span></h2><input id="filter" placeholder="Filter the lists…"><div id="wl"></div>
  <h2>Paid <span id="pc" class="count"></span></h2><div id="paid"></div>
  <h2>Owners</h2><p class="small">Set by OWNER_IDS in Cloudflare.</p><div id="owners"></div>
</div>
</main><script>${ADMIN_JS}</script></body></html>`, { headers: { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store', 'x-frame-options': 'DENY' } });
}
const ADMIN_CSS = `
main.wide{max-width:720px}h2{font-size:16px;margin:24px 0 6px}.count{color:#9aa0a6;font-weight:400}
form{display:flex;gap:8px;margin:8px 0}input{flex:1;background:#111214;border:1px solid #2c2d31;color:#e8eaed;border-radius:8px;padding:9px 11px;font:inherit}
#filter{width:100%;box-sizing:border-box;margin-bottom:8px}
button{background:#3b82f6;color:#fff;border:0;border-radius:8px;padding:8px 14px;font:inherit;font-weight:600;cursor:pointer}button:disabled{opacity:.5;cursor:default}
button.ghost{background:#2c2d31}button.red{background:#5c2626;color:#ffb4ab}button.green{background:#1f6b3a}
.bar{display:flex;align-items:center;gap:10px}.bar h1{margin:0;flex:1}.tag{font-size:12px;padding:3px 8px;border-radius:99px;background:#2c2d31}.tag.live{background:#1f6b3a}.tag.test{background:#5a4610}
.row{display:flex;align-items:center;gap:12px;padding:8px 10px;background:#232428;border-radius:10px;margin-bottom:6px}
.row img{width:40px;height:40px;border-radius:50%;background:#2c2d31}.row .who2{flex:1;min-width:0}.row b{display:block}.row span{color:#9aa0a6;font-size:13px}
.pill{font-size:12px;padding:2px 8px;border-radius:99px;background:#2c2d31;color:#cfd3d7}.pill.wl{background:#1d3b66}.pill.paid{background:#1f6b3a}.pill.owner{background:#5a4610}
.empty{color:#9aa0a6;font-size:13px;padding:6px 2px}a{color:#7cc7ff}`;
const ADMIN_JS = `
(function(){
  var $ = function(id){ return document.getElementById(id); };
  var key = sessionStorage.getItem('raioAdminKey') || '';
  var data = { whitelist: [], paid: [], owners: [] };
  var api = function(path, body){ return fetch('/admin/api/' + path, { method: body ? 'POST' : 'GET', headers: { authorization: 'Bearer ' + key, 'content-type': 'application/json' }, body: body ? JSON.stringify(body) : undefined })
    .then(function(r){ return r.json().then(function(d){ if (r.status === 401) { signOut('Wrong admin key.'); throw new Error(d.error); } if (!r.ok) throw new Error(d.error || ('Error ' + r.status)); return d; }); }); };
  var el = function(tag, attrs, kids){ var n = document.createElement(tag); for (var k in (attrs||{})) { if (k === 'text') n.textContent = attrs[k]; else if (k.slice(0,2) === 'on') n.addEventListener(k.slice(2), attrs[k]); else n.setAttribute(k, attrs[k]); } (kids||[]).forEach(function(c){ if (c) n.append(c); }); return n; };
  var when = function(t){ return t ? new Date(t).toLocaleDateString() : ''; };
  var LABEL = { whitelist: ['wl', 'Tester'], paid: ['paid', 'Paid'], owner: ['owner', 'Owner'] };
  function row(u, extra, action){
    var lab = LABEL[u.reason];
    return el('div', { class: 'row' }, [
      el('img', { src: u.avatar || 'data:,', alt: '' }),
      el('div', { class: 'who2' }, [ el('b', { text: (u.displayName || u.name || ('User ' + u.id)) }),
        el('span', {}, [ el('a', { href: 'https://www.roblox.com/users/' + u.id + '/profile', target: '_blank', rel: 'noopener', text: '@' + (u.name || '?') }), document.createTextNode(' · ID ' + u.id + (extra ? ' · ' + extra : '')) ]) ]),
      lab ? el('span', { class: 'pill ' + lab[0], text: lab[1] }) : null,
      action ]);
  }
  function signOut(msg){ key = ''; sessionStorage.removeItem('raioAdminKey'); $('app').hidden = true; $('login').hidden = false; $('lerr').textContent = msg || ''; }
  function draw(){
    var f = $('filter').value.trim().toLowerCase();
    var match = function(x){ return !f || [x.name, x.displayName, x.id, x.note].join(' ').toLowerCase().indexOf(f) >= 0; };
    var wl = data.whitelist.filter(match), paid = data.paid.filter(match);
    $('wlc').textContent = '(' + data.whitelist.length + ')'; $('pc').textContent = '(' + data.paid.length + ')';
    $('wl').replaceChildren.apply($('wl'), wl.length ? wl.map(function(x){ return row(Object.assign({ reason: 'whitelist' }, x), (x.note ? '“' + x.note + '” · ' : '') + 'added ' + when(x.at),
      el('button', { class: 'red', text: 'Remove', onclick: function(e){ if (!confirm('Remove @' + x.name + ' from the whitelist? They lose the paid features unless they paid.')) return; e.target.disabled = true;
        api('whitelist/remove', { uid: x.id }).then(load).catch(function(err){ alert(err.message); e.target.disabled = false; }); } })); }) : [el('div', { class: 'empty', text: f ? 'No match.' : 'No testers yet. Search above to add one.' })]);
    $('paid').replaceChildren.apply($('paid'), paid.length ? paid.map(function(x){ return row(Object.assign({ reason: x.revoked ? null : 'paid' }, x), (x.revoked ? 'REFUNDED · ' : '') + (x.amount || '') + ' · ' + when(x.at),
      el('button', { class: 'ghost', text: 'Revoke', onclick: function(e){ if (!confirm('Take the paid features away from @' + (x.name || x.id) + '? Do this only after refunding them in PayPal.')) return; e.target.disabled = true;
        api('paid/revoke', { uid: x.id }).then(load).catch(function(err){ alert(err.message); e.target.disabled = false; }); } })); }) : [el('div', { class: 'empty', text: f ? 'No match.' : 'No purchases yet.' })]);
    $('owners').replaceChildren.apply($('owners'), data.owners.length ? data.owners.map(function(x){ return row(Object.assign({ reason: 'owner' }, x)); }) : [el('div', { class: 'empty', text: 'None.' })]);
    $('mode').textContent = data.live ? 'LIVE · ' + data.price + ' ' + data.currency : 'TEST MODE · ' + data.price + ' ' + data.currency; $('mode').className = 'tag ' + (data.live ? 'live' : 'test');
  }
  function load(){ return api('list').then(function(d){ data = d; $('login').hidden = true; $('app').hidden = false; draw(); }); }
  $('lf').onsubmit = function(e){ e.preventDefault(); key = $('key').value.trim(); sessionStorage.setItem('raioAdminKey', key); load().catch(function(err){ $('lerr').textContent = err.message; }); };
  $('out').onclick = function(){ signOut(); };
  $('filter').oninput = draw;
  $('sf').onsubmit = function(e){
    e.preventDefault(); var q = $('q').value.trim(); if (!q) return;
    $('results').replaceChildren(el('div', { class: 'empty', text: 'Searching…' }));
    api('search?q=' + encodeURIComponent(q)).then(function(d){
      $('results').replaceChildren.apply($('results'), d.users.length ? d.users.map(function(u){
        var btn = u.reason === 'whitelist' ? el('button', { class: 'ghost', text: 'On whitelist', disabled: '' })
          : el('button', { class: 'green', text: '+ Add tester', onclick: function(){ var note = prompt('Note (optional), e.g. "beta tester":', '') ; if (note === null) return; btn.disabled = true;
            api('whitelist/add', { uid: u.id, note: note }).then(function(){ btn.textContent = '✓ Added'; return load(); }).catch(function(err){ alert(err.message); btn.disabled = false; }); } });
        return row(u, '', btn); }) : [el('div', { class: 'empty', text: 'No Roblox users found for “' + q + '”. Try the exact username or the user ID.' })]);
    }).catch(function(err){ $('results').replaceChildren(el('div', { class: 'empty', text: err.message })); });
  };
  if (key) load().catch(function(){});
})();`;

// ---- checkout page ----
async function buyPage(env, url) {
  const c = cfg(env);
  const uid = url.searchParams.get('uid');
  const page = (body) => new Response(`<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Unlock the Sniper · Roblox All-in-One</title><style>${CSS}</style></head><body><main>${body}</main></body></html>`,
  { headers: { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store' } });
  if (!validUid(uid)) return page('<h1>Open this page from the extension</h1><p>Open the Trade Center → 🎯 Sniper tab and click “Unlock”, so the page knows which Roblox account to unlock.</p>');
  let user;
  try { user = await robloxUser(uid, env); } catch (e) { return page('<h1>Try again in a minute</h1><p>' + esc(e.message) + '</p>'); }
  if (!user) return page('<h1>Roblox account not found</h1>');
  let avatar = '';
  try {
    const t = await (await fetch(`https://thumbnails.roblox.com/v1/users/avatar-headshot?userIds=${uid}&size=150x150&format=Png`)).json();
    avatar = t.data?.[0]?.imageUrl || '';
  } catch {}
  const head = `<div class="who">${avatar ? `<img src="${esc(avatar)}" alt="">` : ''}<div><b>${esc(user.displayName)}</b><span>@${esc(user.name)} · ID ${esc(uid)}</span></div></div>`;
  if (await isPremium(env, uid)) return page(`<h1>✓ The Sniper is already unlocked</h1>${head}<p>Go back to the extension and click “Check again”.</p>`);
  const money = new Intl.NumberFormat('en-US', { style: 'currency', currency: c.currency }).format(Number(c.price));
  const sdk = `https://www.paypal.com/sdk/js?client-id=${encodeURIComponent(env.PAYPAL_CLIENT_ID || '')}&currency=${c.currency}&intent=capture&components=buttons,applepay,googlepay&enable-funding=card`;
  return page(`
<h1>🎯 Unlock the Sniper</h1>
<p class="lead">One payment of <b>${esc(money)}</b>, yours for good on this Roblox account:</p>
${head}
<p class="small">Wrong account? Sign in to that account on roblox.com, then click “Unlock” in the extension again.</p>
${c.live ? '' : '<p class="test">TEST MODE: no real money is taken. Use a PayPal sandbox account.</p>'}
<div id="pay">
  <div id="applepay"></div>
  <div id="googlepay"></div>
  <div id="paypal-buttons"></div>
</div>
<p id="msg" class="small"></p>
<p class="small">Payments go through PayPal. Card, Google Pay and Apple Pay show up when PayPal supports them in your country and browser.
The Sniper only works while the extension runs, and Roblox may change its site at any time.</p>
<script>window.RAIO = ${JSON.stringify({ uid: String(uid), price: c.price, currency: c.currency, live: c.live, label: 'Roblox All-in-One Sniper' })};</script>
<script src="${esc(sdk)}" data-page-type="checkout"></script>
<script src="https://applepay.cdn-apple.com/jsapi/1.latest/apple-pay-sdk.js"></script>
<script src="https://pay.google.com/gp/p/js/pay.js"></script>
<script>${CLIENT_JS}</script>`);
}

// ---- Extension updates ----
// The extension and its updater helper ask here instead of GitHub, so the GitHub repo can be private.
// This passes the newest GitHub release through, using GITHUB_TOKEN (read-only) once the repo is private.
const RELEASE_REPO = 'Yeriangel/Roblox-All-in-One';
let releaseCache = null; // { at, rel }, kept 5 minutes per server instance
function githubHeaders(env, accept) {
  const h = { 'user-agent': 'raio-premium', accept };
  if (env.GITHUB_TOKEN) h.authorization = 'Bearer ' + env.GITHUB_TOKEN;
  return h;
}
// GitHub limits how often it answers, so the newest release is also kept in KV ("release:latest") for 10 minutes,
// and the last good copy is used when GitHub says no (rate limit, outage).
async function latestRelease(env) {
  if (releaseCache && Date.now() - releaseCache.at < 5 * 60000) return releaseCache.rel;
  const kept = await env.PREMIUM.get('release:latest', 'json').catch(() => null);
  if (kept && Date.now() - kept.at < 10 * 60000) { releaseCache = kept; return kept.rel; }
  let r;
  try { r = await fetch(`https://api.github.com/repos/${RELEASE_REPO}/releases/latest`, { headers: githubHeaders(env, 'application/vnd.github+json') }); }
  catch (e) { if (kept) return kept.rel; throw e; }
  if (r.status === 404) return null; // no release yet, or the repo is private and GITHUB_TOKEN is missing or wrong
  if (!r.ok) { if (kept) return kept.rel; throw new Error('GitHub answered ' + r.status); }
  const j = await r.json();
  const rel = { tag_name: j.tag_name, name: j.name, body: j.body, published_at: j.published_at,
    assets: (j.assets || []).map((a) => ({ name: a.name, size: a.size, url: a.url, browser_download_url: a.browser_download_url })) };
  releaseCache = { at: Date.now(), rel };
  await env.PREMIUM.put('release:latest', JSON.stringify(releaseCache)).catch(() => {});
  return rel;
}
async function updateInfo(env, url) {
  const rel = await latestRelease(env);
  if (!rel) return json({ error: 'No version has been published yet.' }, 404);
  const tag = String(rel.tag_name || '');
  return json({
    tag_name: tag, name: rel.name || tag, body: rel.body || '', published_at: rel.published_at || null,
    html_url: `${url.origin}/update`,
    assets: (rel.assets || []).filter((a) => /\.zip$/i.test(a.name)).map((a) => ({
      name: a.name, size: a.size,
      browser_download_url: `${url.origin}/update/download/${encodeURIComponent(tag)}/${encodeURIComponent(a.name)}`
    }))
  });
}
async function updateDownload(env, url) {
  const [, , , tag, name] = url.pathname.split('/').map(decodeURIComponent); // /update/download/<tag>/<file>
  const rel = await latestRelease(env);
  const asset = rel && rel.tag_name === tag ? (rel.assets || []).find((a) => a.name === name) : null;
  if (!asset) return json({ error: 'That download is not the newest version.' }, 404);
  // GitHub answers with a short-lived download link; send the updater there
  const r = await fetch(asset.url, { headers: githubHeaders(env, 'application/octet-stream'), redirect: 'manual' }).catch(() => null);
  const loc = r && r.headers.get('location');
  if (r && r.status >= 300 && r.status < 400 && loc) return Response.redirect(loc, 302);
  if (r && r.ok) return new Response(r.body, { headers: { 'content-type': 'application/zip', 'content-disposition': `attachment; filename="${name}"` } });
  // GitHub said no (busy, or no key yet): while the repo is public its plain download link still works
  if (!env.GITHUB_TOKEN && asset.browser_download_url) return Response.redirect(asset.browser_download_url, 302);
  throw new Error('GitHub answered ' + (r ? r.status : 'nothing') + ' for the download');
}
async function updatePage(env) {
  const rel = await latestRelease(env);
  const e = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
  const body = rel
    ? `<h1>What's new in ${e(rel.tag_name)}</h1><p class="muted">Published ${e(String(rel.published_at || '').slice(0, 10))}. Updates install from the extension's settings (General → Updates).</p><pre style="white-space:pre-wrap;font:14px/1.5 system-ui">${e(rel.body)}</pre>`
    : '<h1>No version has been published yet.</h1>';
  return new Response(`<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Updates · Roblox All-in-One</title><style>${CSS}.muted{opacity:.7}</style></head><body><main>${body}</main></body></html>`,
    { headers: { 'content-type': 'text/html; charset=utf-8' } });
}

// Privacy policy for the Chrome Web Store listing (the store asks for a public link)
function privacyPage() {
  const body = `<h1>Privacy policy</h1>
<p class="muted">Roblox All-in-One browser extension · last updated 12 December 2026</p>
<p>Roblox All-in-One is an unofficial extension. It is not made by, endorsed by or connected to Roblox Corporation.</p>
<h2>The short version</h2>
<p>The extension has no accounts of its own, no ads and no tracking or analytics. What it saves stays in your browser. Nothing is sold or shared for advertising.</p>
<h2>What stays on your computer</h2>
<ul>
<li><b>Settings</b>, such as which features are on. They are saved in your browser and may sync to your other computers through your browser's own sync.</li>
<li><b>Saved accounts</b> (the account switcher, only if you use it). To switch accounts, the extension saves the Roblox sign-in cookie of each account you add, in your browser's extension storage on this computer. You can lock them with a PIN, which encrypts them. They are never sent to us or anyone else; they are only used to sign you in to roblox.com when you click Switch. While accounts are saved, the extension asks Roblox every minute or so whether each one is online, to show it in the list.</li>
<li><b>Lists and history you create</b>: favorites, notes, friend history, trade logs and similar data. These stay in your browser.</li>
<li><b>Friend stats</b>: if you use "find first chat dates", the extension reads your Roblox chats with your friends through Roblox, only to find the date of the first message. It keeps the dates, not the messages, in your browser.</li>
</ul>
<p>Removing the extension deletes all of this. An <b>encrypted backup</b> you export contains your saved accounts, including their sign-in cookies, locked with the password you choose. It is a file on your computer that only you control; keep it private.</p>
<h2>Who the extension talks to</h2>
<ul>
<li><b>Roblox</b> (roblox.com, rbxcdn.com): to show and change things on the Roblox website for you, using your own Roblox sign-in, the same way the website does.</li>
<li><b>Rolimons</b> (rolimons.com): to read public item values. No personal data is sent.</li>
<li><b>ipwho.is</b>: to look up which city a Roblox game server is in, and your own approximate location (city level, from your IP address) to measure how far each server is. The location is used on the spot and not saved or sent anywhere else.</li>
<li><b>Our Premium server</b> (raio-premium.mosherendi.workers.dev): only for the paid Sniper. It receives your Roblox user ID to check whether that account has unlocked it, and stores the user ID, Roblox name and payment record after a purchase.</li>
<li><b>PayPal</b>: if you buy the Sniper, you pay on PayPal's own checkout (PayPal, card, or Google Pay and Apple Pay where offered), under PayPal's privacy policy. We never see your card or PayPal login.</li>
<li><b>Roblox Account Manager</b>, a program on your own computer, only if you turn that option on. It is reached at localhost.</li>
</ul>
<h2>Your choices</h2>
<p>Every feature can be turned off in the extension's settings. To have your Premium record deleted, contact us with your Roblox user ID.</p>
<h2>Children</h2>
<p>The extension does not knowingly collect personal information from children. The Premium server only keeps a Roblox user ID, name and payment record.</p>
<h2>Contact</h2>
<p>Use the contact email shown on the extension's Chrome Web Store page.</p>`;
  return new Response(`<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Privacy policy · Roblox All-in-One</title><style>${CSS}h2{font-size:17px;margin:22px 0 6px}ul{padding-left:20px}li{margin:6px 0}.muted{opacity:.7}</style></head><body><main>${body}</main></body></html>`,
    { headers: { 'content-type': 'text/html; charset=utf-8' } });
}

const CSS = `
body{margin:0;background:#111214;color:#e8eaed;font:15px/1.5 system-ui,-apple-system,"Segoe UI",sans-serif}
main{max-width:440px;margin:40px auto;padding:28px;background:#1b1c1f;border:1px solid #2c2d31;border-radius:14px}
h1{font-size:22px;margin:0 0 8px}.lead{margin:0 0 14px}.small{color:#9aa0a6;font-size:13px}
.who{display:flex;gap:12px;align-items:center;padding:10px;background:#232428;border-radius:10px;margin-bottom:8px}
.who img{width:52px;height:52px;border-radius:50%;background:#2c2d31}.who b{display:block}.who span{color:#9aa0a6;font-size:13px}
.test{background:#3a2f12;color:#ffd479;padding:8px 10px;border-radius:8px;font-size:13px}
#pay{margin:16px 0}#applepay,#googlepay{margin-bottom:10px}apple-pay-button{--apple-pay-button-width:100%;--apple-pay-button-height:45px;--apple-pay-button-border-radius:6px;display:block}
.done{color:#6fdc8c}.err{color:#ff8a80}`;

// Runs in the buyer's browser. The server creates and captures every order, so the price can't be changed here.
const CLIENT_JS = `
(function(){
  var R = window.RAIO, msg = document.getElementById('msg');
  var say = function(t, cls){ msg.textContent = t; msg.className = 'small ' + (cls || ''); };
  var post = function(path, body){ return fetch(path, {method:'POST', headers:{'content-type':'application/json'}, body: JSON.stringify(body)}).then(function(r){ return r.json().then(function(d){ if(!r.ok && !d.ok) throw Object.assign(new Error(d.error || ('Error ' + r.status)), d); return d; }); }); };
  var createOrder = function(){ return post('/api/order', {uid: R.uid}).then(function(d){ return d.id; }); };
  var finish = function(orderId){ say('Finishing the payment…'); return post('/api/capture', {orderId: orderId}).then(function(){
    document.getElementById('pay').remove();
    say('✓ Paid! The Sniper is unlocked. Go back to the extension and click “Check again” (or just wait a few seconds).', 'done');
  }); };
  var fail = function(e){ say((e && e.message) || 'The payment did not go through.', 'err'); };
  if (!window.paypal) { say('PayPal did not load. Turn off ad blockers for this page and reload it.', 'err'); return; }

  // PayPal, Pay Later, Venmo and Debit/Credit Card buttons
  paypal.Buttons({
    style: { layout: 'vertical', shape: 'rect', label: 'pay' },
    createOrder: createOrder,
    onApprove: function(data, actions){ return finish(data.orderID).catch(function(e){ if (e.retry) return actions.restart(); fail(e); }); },
    onError: fail
  }).render('#paypal-buttons').catch(fail);

  // Google Pay
  (async function(){
    try {
      if (!window.google || !google.payments || !paypal.Googlepay) return;
      var gp = paypal.Googlepay(), conf = await gp.config();
      if (!conf.isEligible) return;
      var client = new google.payments.api.PaymentsClient({ environment: R.live ? 'PRODUCTION' : 'TEST', paymentDataCallbacks: { onPaymentAuthorized: async function(pd){
        try {
          var orderId = await createOrder();
          var res = await gp.confirmOrder({ orderId: orderId, paymentMethodData: pd.paymentMethodData });
          if (res.status === 'PAYER_ACTION_REQUIRED') await gp.initiatePayerAction({ orderId: orderId });
          await finish(orderId);
          return { transactionState: 'SUCCESS' };
        } catch (e) { fail(e); return { transactionState: 'ERROR', error: { intent: 'PAYMENT_AUTHORIZATION', message: (e && e.message) || 'Payment failed' } }; }
      } } });
      var base = { apiVersion: conf.apiVersion, apiVersionMinor: conf.apiVersionMinor };
      var ready = await client.isReadyToPay(Object.assign({ allowedPaymentMethods: conf.allowedPaymentMethods }, base));
      if (!ready.result) return;
      document.getElementById('googlepay').append(client.createButton({ buttonSizeMode: 'fill', buttonType: 'pay', onClick: function(){
        client.loadPaymentData(Object.assign({}, base, { allowedPaymentMethods: conf.allowedPaymentMethods, merchantInfo: conf.merchantInfo, callbackIntents: ['PAYMENT_AUTHORIZATION'],
          transactionInfo: { countryCode: conf.countryCode, currencyCode: R.currency, totalPriceStatus: 'FINAL', totalPrice: R.price, totalPriceLabel: 'Total' } })).catch(function(e){ if (e && e.statusCode !== 'CANCELED') fail(e); });
      } }));
    } catch (e) { console.warn('Google Pay unavailable', e); }
  })();

  // Apple Pay (Safari on Apple devices)
  (async function(){
    try {
      if (!window.ApplePaySession || !ApplePaySession.canMakePayments() || !paypal.Applepay) return;
      var ap = paypal.Applepay(), conf = await ap.config();
      if (!conf.isEligible) return;
      var btn = document.createElement('apple-pay-button');
      btn.setAttribute('buttonstyle', 'black'); btn.setAttribute('type', 'buy'); btn.setAttribute('locale', 'en');
      btn.addEventListener('click', function(){
        var session = new ApplePaySession(4, { countryCode: conf.countryCode, currencyCode: R.currency, merchantCapabilities: conf.merchantCapabilities,
          supportedNetworks: conf.supportedNetworks, requiredBillingContactFields: ['postalAddress'], total: { label: R.label, amount: R.price, type: 'final' } });
        session.onvalidatemerchant = function(ev){ ap.validateMerchant({ validationUrl: ev.validationURL }).then(function(p){ session.completeMerchantValidation(p.merchantSession); }).catch(function(e){ fail(e); session.abort(); }); };
        session.onpaymentauthorized = async function(ev){
          try {
            var orderId = await createOrder();
            await ap.confirmOrder({ orderId: orderId, token: ev.payment.token, billingContact: ev.payment.billingContact });
            await finish(orderId);
            session.completePayment(ApplePaySession.STATUS_SUCCESS);
          } catch (e) { fail(e); session.completePayment(ApplePaySession.STATUS_FAILURE); }
        };
        session.begin();
      });
      document.getElementById('applepay').append(btn);
    } catch (e) { console.warn('Apple Pay unavailable', e); }
  })();
})();`;

export default {
  async fetch(req, env) {
    const url = new URL(req.url);
    try {
      if (req.method === 'OPTIONS') return new Response(null, { headers: { 'access-control-allow-origin': '*', 'access-control-allow-methods': 'GET, POST', 'access-control-allow-headers': 'content-type' } });
      if (url.pathname === '/api/status' && req.method === 'GET') {
        const uid = url.searchParams.get('uid');
        if (!validUid(uid)) return json({ error: 'add ?uid=<Roblox user ID>' }, 400);
        const c = cfg(env);
        const reason = await premiumReason(env, uid);
        return json({ uid: String(uid), premium: !!reason, reason, features: [FEATURE], price: c.price, currency: c.currency });
      }
      if (url.pathname === '/buy' && req.method === 'GET') return await buyPage(env, url);
      if (url.pathname === '/api/order' && req.method === 'POST') return await createOrder(env, req);
      if (url.pathname === '/api/capture' && req.method === 'POST') return await captureOrder(env, req);
      if (url.pathname === '/paypal/webhook' && req.method === 'POST') return await webhook(env, req);
      if (url.pathname === '/privacy' || url.pathname === '/privacy/') return privacyPage();
      if (url.pathname === '/update/latest' && req.method === 'GET') return await updateInfo(env, url);
      if (url.pathname.startsWith('/update/download/') && req.method === 'GET') return await updateDownload(env, url);
      if ((url.pathname === '/update' || url.pathname === '/update/') && req.method === 'GET') return await updatePage(env);
      if (url.pathname === '/admin' || url.pathname === '/admin/') return adminPage();
      if (url.pathname.startsWith('/admin/api/')) return await adminApi(env, req, url);
      if (url.pathname === '/.well-known/apple-developer-merchantid-domain-association' && env.APPLE_PAY_FILE) return new Response(env.APPLE_PAY_FILE, { headers: { 'content-type': 'text/plain' } });
      if (url.pathname === '/') return new Response('Roblox All-in-One Premium server is running.', { headers: { 'content-type': 'text/plain' } });
      return json({ error: 'not found' }, 404);
    } catch (e) {
      return json({ error: e.message || 'Server error' }, 500);
    }
  }
};
