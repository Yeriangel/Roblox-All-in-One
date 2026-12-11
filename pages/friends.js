// Friend stats: who became your friend, who unfriended you, and since when you are friends.
// Everything comes from the friend-list checks saved by the background (friendSnap / friendLog);
// the "friends since" dates you type yourself are kept in friendDates, only on this computer.
const $ = (id) => document.getElementById(id);
const send = (msg) => new Promise((res) => chrome.runtime.sendMessage(msg, (r) => res(r || { ok: false, error: chrome.runtime.lastError?.message })));
function h(tag, attrs = {}, ...kids) {
  const n = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs || {})) {
    if (k.startsWith('on')) n.addEventListener(k.slice(2), v);
    else if (k === 'class') n.className = v;
    else if (k === 'value') n.value = v;
    else if (v !== false && v != null) n.setAttribute(k, v === true ? '' : v);
  }
  n.append(...kids.flat().filter((x) => x != null && x !== false));
  return n;
}
const DAY = 86400e3;
const fmtDate = (t) => new Date(t).toLocaleDateString(undefined, { year: 'numeric', month: 'short', day: 'numeric' });
const fmtTime = (t) => new Date(t).toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' });
const fmtN = (n) => Number(n || 0).toLocaleString();
const isoDay = (t) => { const d = new Date(t); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
const dayTs = (iso) => { const [y, m, d] = String(iso).split('-').map(Number); return new Date(y, m - 1, d).getTime(); };
const validIso = (iso) => /^\d{4}-\d{2}-\d{2}$/.test(iso || '') && dayTs(iso) >= dayTs('2006-01-01') && dayTs(iso) <= Date.now();
// "2 years 3 months", "5 months", "12 days"
function dur(ms) {
  if (!(ms >= 0)) return '';
  const days = Math.floor(ms / DAY);
  if (days < 1) return 'less than a day';
  if (days < 31) return days === 1 ? '1 day' : `${days} days`;
  const months = Math.floor(days / 30.44), y = Math.floor(months / 12), m = months % 12;
  const ys = y ? `${y} year${y > 1 ? 's' : ''}` : '', ms2 = m ? `${m} month${m > 1 ? 's' : ''}` : '';
  return [ys, ms2].filter(Boolean).join(' ');
}
// Short form for the tiles: "7 yr 7 mo"
const durShort = (ms) => dur(ms).replace(/ years?/, ' yr').replace(/ months?/, ' mo').replace(/ days?/, ' d');

let snap = {}, log = [], dates = {}, dateSrc = {}, scanning = false, scanText = '', acct = '', info = { users: {}, heads: {} }, settings = {};
let tab = (location.hash || '#overview').slice(1), q = '', sort = 'longest', filter = 'all', editing = null;

function say(text, err) { const m = $('msg'); m.hidden = !text; m.textContent = text || ''; m.classList.toggle('err', !!err); }

// Log entries of the chosen account (older entries only carry the account's username)
const logFor = () => log.filter((e) => (e.accountId != null ? String(e.accountId) === acct : e.account === snap[acct]?.name || Object.keys(snap).length === 1));
// When tracking started for this account (older saves did not record it: use the earliest record or the last check)
const trackStart = () => snap[acct]?.since || logFor().reduce((m, e) => Math.min(m, e.at), snap[acct]?.at || Date.now());
const acctName = (id) => snap[id]?.name || info.users[id]?.name || id;
const current = () => new Set((snap[acct]?.ids || []).map(Number));
const nameOf = (id, e) => {
  const u = info.users[id] || {};
  const name = u.name || e?.name || String(id), dn = u.displayName || e?.displayName || '';
  return { name, dn: dn && dn !== name ? dn : name };
};

// Since when you are friends: your own date first, then the day it was detected, else unknown
function since(id, entries) {
  const own = dates[acct]?.[id];
  if (own && validIso(own)) return { t: dayTs(own), src: dateSrc[acct]?.[id] === 'chat' ? 'chat' : 'manual' };
  const last = entries.find((e) => e.userId === id);
  if (last && last.type === 'added') return { t: last.at, src: 'auto' };
  return null;
}
// For an unfriend: how long you had been friends before it
function lengthBefore(ev, entries) {
  const older = entries.filter((e) => e.userId === ev.userId && e.at < ev.at);
  const added = older.find((e) => e.type === 'added');
  const own = dates[acct]?.[ev.userId];
  const start = added ? added.at : own && validIso(own) && dayTs(own) < ev.at ? dayTs(own) : null;
  return start ? ev.at - start : null;
}

function who(id, e) {
  const n = nameOf(id, e);
  return [info.heads[id] ? h('img', { src: info.heads[id], alt: '', loading: 'lazy' }) : h('span', { class: 'ph' }, (n.dn[0] || '?').toUpperCase()),
    h('a', { class: 'who', href: `https://www.roblox.com/users/${id}/profile`, target: '_blank', title: 'Open profile' },
      h('span', { class: 'dn' }, n.dn), h('span', { class: 'un' }, '@' + n.name))];
}

async function saveDates() { await chrome.storage.local.set({ friendDates: dates, friendDateSrc: dateSrc }); }
// A date you type or reset is yours: it stops being a "from chat" date
async function setDate(id, iso) {
  dates[acct] ||= {};
  if (iso) dates[acct][id] = iso; else delete dates[acct][id];
  if (dateSrc[acct]) delete dateSrc[acct][id];
  await saveDates();
}

// AutoSet: for friends without a date (or with an earlier AutoSet date), use the first chat message with them
async function autoSet() {
  if (scanning) { send({ type: 'friends:chatstop' }); return; }
  const entries = logFor(), cur = current();
  const ids = [...cur].filter((id) => { const s = since(id, entries); return !s || s.src === 'chat'; });
  if (!ids.length) { say('Every friend already has a date. AutoSet only fills friends without one.'); return; }
  scanning = true; scanText = 'Reading your chats…'; say(''); render();
  const r = await send({ type: 'friends:chatdates', ids, account: acct });
  scanning = false; scanText = '';
  if (!r.ok) { say(r.error || 'AutoSet failed.', true); render(); return; }
  const start = trackStart();
  let set = 0, after = 0, partial = 0;
  dates[acct] ||= {}; dateSrc[acct] ||= {};
  for (const id of ids) {
    const t = r.dates?.[id];
    if (!t) continue;
    // Friends from before tracking started cannot have become friends after it: a later first chat does not help
    const detected = entries.find((e) => e.userId === id)?.type === 'added';
    if (!detected && t > start) { after++; continue; }
    dates[acct][id] = isoDay(t); dateSrc[acct][id] = 'chat'; set++;
    if (r.partial?.[id]) partial++;
  }
  await saveDates();
  const none = ids.length - Object.keys(r.dates || {}).length;
  say([`AutoSet dated ${fmtN(set)} friend${set === 1 ? '' : 's'} from your first chat message.`,
    none ? `${fmtN(none)} ha${none === 1 ? 's' : 've'} no chat with you, so ${none === 1 ? 'its' : 'their'} date stays unknown.` : '',
    after ? `${fmtN(after)} chat${after === 1 ? '' : 's'} started after tracking began, so ${after === 1 ? 'it was' : 'they were'} skipped.` : '',
    partial ? `${fmtN(partial)} very long chat${partial === 1 ? ' was' : 's were'} not read to the very start, so ${partial === 1 ? 'that date' : 'those dates'} may be a bit late.` : '',
    r.stopped ? 'Stopped before the end.' : ''].filter(Boolean).join(' '));
  render();
}
const autoBtn = () => h('button', { class: 'auto', title: 'Looks up the first message of your chat with each friend that has no date, and uses that day. Only reads dates, never messages.', onclick: autoSet }, scanning ? (scanText || 'Reading your chats…') + ' · Stop' : '✨ AutoSet from chat');

// ---------- Tabs ----------
function overview(entries, cur) {
  const now = Date.now(), d30 = now - 30 * DAY;
  const added = entries.filter((e) => e.type === 'added'), removed = entries.filter((e) => e.type === 'removed');
  const a30 = added.filter((e) => e.at > d30).length, r30 = removed.filter((e) => e.at > d30).length, net = a30 - r30;
  const known = [...cur].map((id) => [id, since(id, entries)]).filter(([, s]) => s);
  const longest = known.slice().sort((a, b) => a[1].t - b[1].t)[0];
  const avg = known.length ? known.reduce((s, [, x]) => s + (now - x.t), 0) / known.length : null;
  const tile = (k, v, s, cls) => h('div', { class: 'tile' }, h('div', { class: 'k' }, k), h('div', { class: 'v ' + (cls || '') }, v), s ? h('div', { class: 's' }, s) : null);
  const tiles1 = h('div', { class: 'tiles' },
    tile('Friends now', fmtN(cur.size), `of Roblox’s ${fmtN(1000)} limit`),
    tile('New friends (30 days)', fmtN(a30), `${fmtN(added.length)} since tracking started`, a30 ? 'up' : ''),
    tile('Unfriended (30 days)', fmtN(r30), `${fmtN(removed.length)} since tracking started`, r30 ? 'down' : ''),
    tile('Change (30 days)', (net > 0 ? '+' : '') + fmtN(net), net > 0 ? 'More than a month ago' : net < 0 ? 'Fewer than a month ago' : 'Same as a month ago', net > 0 ? 'up' : net < 0 ? 'down' : ''));
  const lTile = h('div', { class: 'tile' }, h('div', { class: 'k' }, 'Longest friendship'));
  if (longest) { const n = nameOf(longest[0]); lTile.append(h('div', { class: 'v' }, durShort(now - longest[1].t) || '—'), h('div', { class: 's' }, h('a', { href: `https://www.roblox.com/users/${longest[0]}/profile`, target: '_blank' }, n.dn), ` · since ${fmtDate(longest[1].t)}`)); }
  else lTile.append(h('div', { class: 'v' }, '—'), h('div', { class: 's' }, 'Needs a friends-since date'));
  const missing = cur.size - known.length;
  const dTile = h('div', { class: 'tile' }, h('div', { class: 'k' }, 'Friends with a date'), h('div', { class: 'v' }, `${fmtN(known.length)} / ${fmtN(cur.size)}`),
    missing ? h('div', { class: 'tile-btns' }, h('button', { onclick: () => { filter = 'nodate'; go('friends'); } }, `Set up ${fmtN(missing)} missing`), autoBtn()) : h('div', { class: 's' }, 'Every friend has a date'));
  const tiles2 = h('div', { class: 'tiles' }, lTile,
    tile('Average friendship', avg != null ? durShort(avg) || '—' : '—', avg != null ? `From ${fmtN(known.length)} friends with a date` : 'Needs friends-since dates'),
    dTile,
    tile('Tracking since', snap[acct] ? fmtDate(trackStart()) : '—', snap[acct]?.at ? `Last check ${fmtTime(snap[acct].at)}, ${fmtDate(snap[acct].at)}` : '', 'small'));

  // 12 months, new friends (green) next to unfriends (red)
  const months = [];
  const d = new Date(); d.setDate(1); d.setHours(0, 0, 0, 0);
  for (let i = 11; i >= 0; i--) { const s = new Date(d.getFullYear(), d.getMonth() - i, 1).getTime(), e = new Date(d.getFullYear(), d.getMonth() - i + 1, 1).getTime(); months.push({ s, e, a: added.filter((x) => x.at >= s && x.at < e).length, r: removed.filter((x) => x.at >= s && x.at < e).length }); }
  const max = Math.max(1, ...months.map((m) => Math.max(m.a, m.r)));
  const start = trackStart();
  const bar = (n, cls) => h('div', { class: 'bar ' + cls, style: `height:${(n / max) * 100}%`, title: `${n} ${cls === 'add' ? 'new friends' : 'unfriended'}` }, n ? h('b', {}, String(n)) : null);
  const chart = h('div', { class: 'panel' },
    h('div', { class: 'panel-head' }, 'By month', h('div', { class: 'legend' }, h('span', {}, h('i', { style: 'background:#46a758' }), 'New friends'), h('span', {}, h('i', { style: 'background:#e5484d' }), 'Unfriended'))),
    h('div', { class: 'chart' }, months.map((m) => h('div', { class: 'mon' + (m.e <= start ? ' off' : ''), title: m.e <= start ? 'Before tracking started' : '' },
      h('div', { class: 'bars' }, bar(m.a, 'add'), bar(m.r, 'rem')),
      h('small', {}, new Date(m.s).toLocaleDateString(undefined, { month: 'short' }))))),
    h('div', { class: 'note' }, 'Faded months are before tracking started. “Unfriended” also counts people you removed yourself (marked “You unfriended” when you used the Fast Unfriend button): Roblox does not say who removed whom.'));

  const recent = entries.slice(0, 8);
  const act = h('div', { class: 'panel' }, h('div', { class: 'panel-head' }, 'Latest changes'),
    recent.length ? h('div', { class: 'rows' }, recent.map((e) => h('div', { class: 'row' }, who(e.userId, e),
      h('div', { class: 'when' }, h('span', { class: 'd' }, `${fmtDate(e.at)}, ${fmtTime(e.at)}`)),
      h('span', { class: 'tag ' + (e.type === 'removed' ? 'gone' : 'new') }, e.type === 'removed' ? (e.byYou ? 'You unfriended' : 'Unfriended') : 'New friend'))))
      : h('div', { class: 'empty' }, 'No changes yet. New friends and unfriends show up here after the next checks.'));
  return [tiles1, tiles2, chart, act];
}

function dateEditor(id, s, done) {
  const inp = h('input', { type: 'date', class: 'fs-in', max: isoDay(Date.now()), min: '2006-01-01', value: dates[acct]?.[id] || (s ? isoDay(s.t) : '') });
  const save = async () => {
    if (!validIso(inp.value)) { say('Pick a date between 2006 and today.', true); return; }
    say(''); await setDate(id, inp.value); done();
  };
  inp.addEventListener('keydown', (e) => { if (e.key === 'Enter') save(); if (e.key === 'Escape') done(); });
  setTimeout(() => inp.focus(), 0);
  return h('div', { class: 'edit' }, inp, h('button', { onclick: save }, 'Save'), h('button', { onclick: done }, 'Cancel'));
}

function friendsTab(entries, cur) {
  const now = Date.now();
  const sinceStart = trackStart();
  let rows = [...cur].map((id) => { const e = entries.find((x) => x.userId === id); return { id, e, s: since(id, entries), n: nameOf(id, e) }; });
  if (q) rows = rows.filter((r) => (r.n.name + ' ' + r.n.dn).toLowerCase().includes(q));
  if (filter === 'nodate') rows = rows.filter((r) => !r.s);
  if (filter === 'date') rows = rows.filter((r) => r.s);
  const T = (r) => r.s ? r.s.t : null;
  const cmp = { longest: (a, b) => (T(a) ?? Infinity) - (T(b) ?? Infinity), newest: (a, b) => (T(b) ?? -Infinity) - (T(a) ?? -Infinity), name: (a, b) => a.n.dn.localeCompare(b.n.dn) }[sort];
  rows.sort((a, b) => cmp(a, b) || a.n.dn.localeCompare(b.n.dn));

  const search = h('input', { type: 'search', class: 'fs-in', placeholder: 'Search friends', value: q, oninput: (e) => { q = e.target.value.trim().toLowerCase(); render(true); } });
  const sel = (val, opts, on) => h('select', { class: 'fs-in', onchange: (e) => on(e.target.value) }, opts.map(([v, t]) => { const o = h('option', { value: v }, t); o.selected = v === val; return o; }));
  const bar = h('div', { class: 'toolbar' }, search,
    sel(sort, [['longest', 'Friends the longest'], ['newest', 'Newest friends'], ['name', 'Name A–Z']], (v) => { sort = v; render(); }),
    sel(filter, [['all', 'All friends'], ['nodate', 'Without a date'], ['date', 'With a date']], (v) => { filter = v; render(); }));
  const missing = [...cur].filter((id) => !since(id, entries)).length;
  const bulkIn = h('input', { type: 'date', class: 'fs-in', max: isoDay(now), min: '2006-01-01', value: sinceStart ? isoDay(sinceStart) : '' });
  const bulk = missing || scanning ? h('div', { class: 'bulkbar' }, h('div', { class: 'bulk-auto' }, autoBtn(), h('span', {}, `${fmtN(missing)} friend${missing === 1 ? ' has' : 's have'} no date. AutoSet uses the day of your first chat message with each of them.`)),
    h('div', { class: 'bulk-one' }, 'Or set one date for all of them:'), bulkIn,
    h('button', { onclick: async () => {
      if (!validIso(bulkIn.value)) { say('Pick a date between 2006 and today.', true); return; }
      if (!confirm(`Set “friends since ${fmtDate(dayTs(bulkIn.value))}” for ${missing} friends without a date? You can still change each one afterwards.`)) return;
      dates[acct] ||= {};
      for (const id of cur) if (!since(id, entries)) dates[acct][id] = bulkIn.value;
      await saveDates(); say(`Set a date for ${missing} friends.`); render();
    } }, 'Apply to all without a date')) : null;

  const LIMIT = 400;
  const list = h('div', { class: 'rows' }, rows.slice(0, LIMIT).map((r) => {
    const own = !!dates[acct]?.[r.id];
    const when = editing === r.id ? dateEditor(r.id, r.s, () => { editing = null; render(); })
      : r.s ? h('div', { class: 'when' }, h('span', { class: 'd' }, 'Friends since ' + fmtDate(r.s.t)), h('span', { class: 'src ' + (r.s.src === 'chat' ? 'chat' : own ? 'manual' : '') }, r.s.src === 'chat' ? 'From your first chat message' : own ? 'Date you set' : 'Detected by the extension'))
        : h('div', { class: 'when' }, h('span', { class: 'unknown' }, 'Date unknown'), h('span', { class: 'src' }, sinceStart ? `Friends before ${fmtDate(sinceStart)}` : 'Friends before tracking started'));
    return h('div', { class: 'row' }, who(r.id, r.e), when,
      h('span', { class: 'len' }, r.s && editing !== r.id ? dur(now - r.s.t) : ''),
      h('div', { class: 'acts' }, editing === r.id ? null : [
        h('button', { title: 'Set the date you became friends', onclick: () => { editing = r.id; render(); } }, r.s ? 'Change date' : 'Set date'),
        own ? h('button', { title: r.e?.type === 'added' ? 'Go back to the detected date' : 'Remove your date', onclick: async () => { await setDate(r.id, null); render(); } }, 'Reset') : null]));
  }), rows.length > LIMIT ? h('div', { class: 'more' }, `Showing ${LIMIT} of ${fmtN(rows.length)}. Search to find the others.`) : null);
  return [bar, bulk, rows.length ? list : h('div', { class: 'empty' }, q || filter !== 'all' ? 'No friends match.' : 'No friends saved yet. Click Check now.')];
}

function eventsTab(entries, cur, type) {
  let evs = entries.filter((e) => e.type === type);
  if (q) evs = evs.filter((e) => { const n = nameOf(e.userId, e); return (n.name + ' ' + n.dn).toLowerCase().includes(q); });
  const search = h('div', { class: 'toolbar' }, h('input', { type: 'search', class: 'fs-in', placeholder: 'Search', value: q, oninput: (e) => { q = e.target.value.trim().toLowerCase(); render(true); } }));
  const rows = evs.map((e) => {
    const len = type === 'removed' ? lengthBefore(e, entries) : null;
    const nowFriend = cur.has(e.userId);
    return h('div', { class: 'row' }, who(e.userId, e),
      h('div', { class: 'when' }, h('span', { class: 'd' }, (type === 'removed' ? (e.byYou ? 'You unfriended them ' : 'Unfriended ') : 'Became friends ') + fmtDate(e.at)),
        h('span', { class: 'src' }, `at ${fmtTime(e.at)}` + (type === 'removed' ? (len != null ? ` · friends for ${dur(len)}` : ' · how long you were friends is unknown') : ''))),
      type === 'removed' && nowFriend ? h('span', { class: 'tag again' }, 'Friends again')
        : type === 'added' && !nowFriend ? h('span', { class: 'tag gone' }, 'No longer friends') : null);
  });
  const none = type === 'removed' ? 'Nobody has unfriended you since tracking started.' : 'No new friends since tracking started.';
  return [search, rows.length ? h('div', { class: 'rows' }, rows) : h('div', { class: 'empty' }, q ? 'Nothing matches.' : none),
    type === 'removed' ? h('div', { class: 'note' }, 'People you removed with the Fast Unfriend button say “You unfriended them”. Others may also be people you removed another way: Roblox does not say who removed whom.') : null];
}

const TITLES = { overview: 'Overview', friends: 'Friends', new: 'New friends', unfriended: 'Unfriended' };
function render(keepFocus) {
  const active = document.activeElement, pos = active?.selectionStart;
  const entries = logFor(), cur = current();
  $('c-friends').textContent = cur.size ? fmtN(cur.size) : '';
  const nA = entries.filter((e) => e.type === 'added').length, nR = entries.filter((e) => e.type === 'removed').length;
  $('c-new').textContent = nA ? fmtN(nA) : '';
  $('c-unfriended').textContent = nR ? fmtN(nR) : '';
  document.querySelectorAll('#tabs a').forEach((a) => a.classList.toggle('active', a.dataset.tab === tab));
  $('title').textContent = TITLES[tab] || 'Overview';
  const s = snap[acct];
  $('checked').textContent = s ? `Friend list saved ${fmtDate(s.at)}, ${fmtTime(s.at)}` : '';
  $('sub').textContent = s ? `@${acctName(acct)} · checked every 30 minutes${settings.unfriendDetection === false ? ' (off in Settings: only when you click Check now)' : ''}` : '';
  const view = $('view');
  if (!s) {
    view.replaceChildren(h('div', { class: 'panel' }, h('div', { class: 'panel-head' }, 'No friend list saved yet'),
      h('p', { class: 'muted' }, 'Click Check now while signed in to Roblox. The extension saves your friend list, and from then on it notices new friends and unfriends with the date. For friends you already have, you can type the date you became friends yourself.'),
      h('button', { onclick: check }, '↻ Check now')));
    return;
  }
  view.replaceChildren(...(tab === 'friends' ? friendsTab(entries, cur) : tab === 'new' ? eventsTab(entries, cur, 'added') : tab === 'unfriended' ? eventsTab(entries, cur, 'removed') : overview(entries, cur)).filter(Boolean));
  if (keepFocus) { const i = view.querySelector('input[type=search]'); if (i) { i.focus(); i.setSelectionRange(pos ?? i.value.length, pos ?? i.value.length); } }
}
function go(t) { tab = TITLES[t] ? t : 'overview'; q = ''; editing = null; history.replaceState(null, '', '#' + tab); render(); window.scrollTo(0, 0); }

// Names and avatars, straight from Roblox's public APIs (no sign-in needed), 100 users per request.
// If that fails, the background asks instead.
async function fetchInfo(ids) {
  const users = {}, heads = {};
  const get = (url, opts) => fetch(url, { credentials: 'omit', ...opts }).then((r) => (r.ok ? r.json() : null)).catch(() => null);
  for (let i = 0; i < ids.length; i += 100) {
    const part = ids.slice(i, i + 100);
    const [u, t] = await Promise.all([
      get('https://users.roblox.com/v1/users', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ userIds: part, excludeBannedUsers: false }) }),
      get(`https://thumbnails.roblox.com/v1/users/avatar-headshot?userIds=${part.join(',')}&size=48x48&format=Png`)]);
    for (const x of u?.data || []) users[x.id] = { name: x.name, displayName: x.displayName };
    for (const x of t?.data || []) if (x.imageUrl) heads[x.targetId] = x.imageUrl;
  }
  return { users, heads };
}
async function loadInfo() {
  const ids = [...new Set([...(snap[acct]?.ids || []), ...logFor().map((e) => e.userId), ...Object.keys(snap)].map(Number))].filter((id) => id > 0 && !info.users[id]);
  if (!ids.length) return;
  let r = await fetchInfo(ids);
  if (!Object.keys(r.users).length) { const b = await send({ type: 'friends:users', ids }); if (b.ok) r = b; }
  if (!Object.keys(r.users).length) { say('Could not load usernames from Roblox right now. Try again in a minute; if it keeps happening, reload the extension on chrome://extensions.', true); return; }
  Object.assign(info.users, r.users); Object.assign(info.heads, r.heads);
  chrome.storage.session.set({ friendInfo: info }).catch(() => {});
  await load(); render();
}

async function load() {
  const r = await chrome.storage.local.get(['friendSnap', 'friendLog', 'friendDates', 'friendDateSrc']);
  snap = r.friendSnap || {}; log = r.friendLog || []; dates = r.friendDates || {}; dateSrc = r.friendDateSrc || {};
  const ids = Object.keys(snap).sort((a, b) => (snap[b].at || 0) - (snap[a].at || 0));
  if (!snap[acct]) acct = ids[0] || '';
  const sel = $('acct');
  sel.replaceChildren(...ids.map((id) => { const o = h('option', { value: id }, '@' + acctName(id)); o.selected = id === acct; return o; }));
  $('acctWrap').hidden = ids.length < 2;
}

async function check() {
  const b = $('check'); b.disabled = true; b.textContent = 'Checking…'; say('');
  const r = await send({ type: 'friends:check' });
  b.disabled = false; b.textContent = '↻ Check now';
  if (!r.ok) { say(r.error || 'The check failed.', true); return; }
  acct = '';
  await load();
  say(r.first ? `Saved your friend list (${fmtN(r.count)} friends). New friends and unfriends will be dated from now on.` : `Checked: ${fmtN(r.count)} friends.`);
  render(); loadInfo();
}

$('check').onclick = check;
$('acct').onchange = (e) => { acct = e.target.value; editing = null; render(); loadInfo(); };
$('tabs').addEventListener('click', (e) => { const a = e.target.closest('a[data-tab]'); if (!a) return; e.preventDefault(); go(a.dataset.tab); });
chrome.storage.onChanged.addListener((ch, area) => {
  if (area === 'session' && ch.chatScan?.newValue && scanning) {
    const p = ch.chatScan.newValue;
    scanText = p.phase === 'messages' ? `Reading chats ${p.done} / ${p.total}…` : `Finding chats (${fmtN(p.chats)})…`;
    document.querySelectorAll('button.auto').forEach((b) => { b.textContent = scanText + ' · Stop'; });
    return;
  }
  if (area === 'local' && (ch.friendSnap || ch.friendLog) && editing == null) load().then(() => { render(); loadInfo(); });
});

(async () => {
  settings = await self.RAIO_FEATURES.loadSettings();
  const { friendInfo } = await chrome.storage.session.get('friendInfo').catch(() => ({}));
  if (friendInfo?.users) info = friendInfo;
  await load();
  if (!TITLES[tab]) tab = 'overview';
  render();
  loadInfo();
  send({ type: 'friends:log', seen: true }); // opening this page counts as having seen the unfriends
})();
