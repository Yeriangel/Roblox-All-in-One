// Compact account switcher shown inside Roblox's top bar (in a frame, so saved logins never touch the Roblox page).
// Only Roblox pages (our own top-bar button) may show this list in a frame
if (window.top !== window && [...(location.ancestorOrigins || [])].some((o) => o !== 'https://www.roblox.com')) throw document.documentElement.replaceChildren(), new Error('framed by another site');
const $ = (id) => document.getElementById(id);
const rawSend = (msg) => new Promise((res) => chrome.runtime.sendMessage(msg, (r) => res(r || { ok: false, error: chrome.runtime.lastError?.message })));
let accounts = [], currentId = null, pendingRetry = null, lastPlayed = {}, backups = {}, ramOn = false;

function h(tag, attrs = {}, ...kids) {
  const n = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (v == null || v === false) continue;
    if (k.startsWith('on')) n.addEventListener(k.slice(2), v); else if (k === 'style') n.style.cssText = v; else n.setAttribute(k, v === true ? '' : v);
  }
  for (const c of kids.flat()) if (c != null && c !== false) n.append(c);
  return n;
}
const say = (text, err = false) => { $('msg').textContent = text; $('msg').className = err ? 'err' : ''; };
const tell = (msg) => parent.postMessage({ raioSwitcher: msg }, 'https://www.roblox.com');

// Sends a message; if the manager is PIN-locked, shows the PIN box and retries after unlocking.
async function send(msg) {
  const r = await rawSend(msg);
  if (!r.ok && String(r.error).startsWith('LOCKED')) {
    $('pin').hidden = false; $('pin').pin.focus();
    return new Promise((resolve) => { pendingRetry = async () => resolve(await rawSend(msg)); });
  }
  return r;
}
$('pin').onsubmit = async (e) => {
  e.preventDefault();
  const r = await rawSend({ type: 'pin:unlock', pin: $('pin').pin.value });
  if (!r.ok) { $('pinErr').textContent = r.error; return; }
  $('pin').hidden = true; $('pin').reset(); $('pinErr').textContent = '';
  const f = pendingRetry; pendingRetry = null; f?.();
};

async function load() {
  const r = await send({ type: 'accounts:list' });
  if (!r.ok) { say(r.error, true); return; }
  accounts = r.accounts; currentId = r.currentId;
  ({ lastPlayed = {}, fastJoinTargets: backups = {} } = await chrome.storage.local.get(['lastPlayed', 'fastJoinTargets']));
  ramOn = !!(await chrome.storage.sync.get('settings')).settings?.ramLaunch;
  render();
}

function render() {
  const q = $('search').value.trim().toLowerCase();
  const order = (a) => (a.userId === currentId ? 0 : a.pinned ? 1 : a.favorite ? 2 : 3);
  const list = accounts
    .filter((a) => !q || [a.label, a.displayName, a.username, a.folder, String(a.userId)].some((x) => String(x || '').toLowerCase().includes(q)))
    .sort((a, b) => order(a) - order(b) || (b.lastUsed || 0) - (a.lastUsed || 0));
  $('count').textContent = `${accounts.length} / 200`;
  $('list').replaceChildren(...list.map(row));
  if (!accounts.length) $('list').append(h('div', { class: 'empty' }, 'No saved accounts yet. Click "Add / update current account" to save the one you are signed in to.'));
  else if (!list.length) $('list').append(h('div', { class: 'empty' }, 'No account matches.'));
  tell({ height: Math.min(520, 150 + Math.max(1, list.length) * 47) });
}

function row(a) {
  const isCur = a.userId === currentId;
  const noLogin = !a.hasSession || a.expired;
  const menu = h('div', { class: 'menu', hidden: true },
    h('button', { onclick: () => tell({ open: `https://www.roblox.com/users/${a.userId}/profile` }) }, 'Open profile'),
    h('button', { onclick: async () => { a.pinned = !a.pinned; await send({ type: 'accounts:update', userId: a.userId, patch: { pinned: a.pinned } }); render(); } }, a.pinned ? 'Unpin' : '📌 Pin to top'),
    h('button', { onclick: async () => { a.favorite = !a.favorite; await send({ type: 'accounts:update', userId: a.userId, patch: { favorite: a.favorite } }); render(); } }, a.favorite ? 'Remove favorite' : '★ Favorite'),
    h('button', { onclick: () => setBackup(a) }, backups[a.userId] ? '⚡ Change backup game…' : '⚡ Backup game / private server…'),
    backups[a.userId] ? h('button', { onclick: async () => { delete backups[a.userId]; await chrome.storage.local.set({ fastJoinTargets: backups }); render(); } }, 'Remove backup game') : null,
    h('button', { onclick: () => rawSend({ type: 'openPage', page: 'pages/accounts.html' }) }, 'Edit in Account Manager'));
  return h('div', { class: 'acc', style: `--c:${a.color || 'transparent'}` },
    a.avatar ? h('img', { src: a.avatar, alt: '' }) : h('div', { class: 'ph' }, (a.displayName || '?')[0].toUpperCase()),
    h('div', { class: 'who' },
      h('b', {}, (a.pinned ? '📌 ' : a.favorite ? '★ ' : '') + (a.label || a.displayName)),
      h('small', { class: noLogin && !isCur ? 'warn' : '' }, '@' + a.username + (noLogin && !isCur ? (a.hasSession ? ' · session expired' : ' · no saved login') : ''))),
    h('button', { class: 'fast', title: fastTitle(a), disabled: !ramOn && !isCur && noLogin && a.hasSession === false, onclick: () => fastJoin(a) }, '⚡'),
    h('button', { class: 'go' + (isCur ? '' : ' primary'), disabled: isCur || (noLogin && a.hasSession === false), onclick: () => switchTo(a) }, isCur ? 'Signed in' : 'Switch'),
    h('button', { class: 'more', title: 'More', onclick: (e) => { e.stopPropagation(); document.querySelectorAll('.menu').forEach((m) => { if (m !== menu) m.hidden = true; }); menu.hidden = !menu.hidden; } }, '⋮'),
    menu);
}

function fastTitle(a) {
  const l = lastPlayed[a.userId], b = backups[a.userId];
  const mins = l ? Math.round((Date.now() - l.at) / 60000) : 0;
  const when = !l ? '' : mins < 60 ? `${mins} min ago` : mins < 1440 ? `${Math.round(mins / 60)} h ago` : `${Math.round(mins / 1440)} d ago`;
  const lastTxt = l ? `Last server: ${l.name || 'place ' + l.placeId}${l.accessCode || l.linkCode ? ' (private server)' : ''}, ${when}` : 'No last server saved yet';
  return `${ramOn ? 'Start this account in Roblox Account Manager and join right away.' : 'Switch to this account and join right away.'}\n${lastTxt}${b ? `\nBackup: ${b.label || b.url}` : '\nNo backup game (set one in ⋮)'}`;
}
// Inline question box (Chrome blocks prompt/confirm inside an embedded frame)
function ask(text, { input = false, value = '', okText = 'OK' } = {}) {
  document.querySelector('.ask')?.remove();
  return new Promise((resolve) => {
    const inp = input ? h('input', { value, placeholder: 'Game link, private server link, share link or place ID' }) : null;
    const done = (v) => { box.remove(); tell({ height: Math.min(560, document.body.scrollHeight) }); resolve(v); };
    const box = h('form', { class: 'ask', onsubmit: (e) => { e.preventDefault(); done(input ? inp.value : true); } },
      h('div', {}, text), inp,
      h('div', { class: 'ask-btns' }, h('button', { type: 'submit', class: 'primary' }, okText), h('button', { type: 'button', onclick: () => done(null) }, 'Cancel')));
    $('msg').before(box);
    tell({ height: Math.min(560, document.body.scrollHeight) });
    (inp || box.querySelector('button')).focus();
  });
}
async function setBackup(a) {
  const cur = backups[a.userId]?.url || '';
  const url = await ask(`Backup for ${a.displayName}, used when the last server has ended or isn't known. Leave empty to remove.`, { input: true, value: cur, okText: 'Save' });
  if (url == null) return;
  if (!url.trim()) { delete backups[a.userId]; }
  else {
    if (!/(roblox\.com\/(games|share)|^\d+$)/i.test(url.trim())) return say('That doesn\'t look like a Roblox game or private server link.', true);
    const label = /privateServerLinkCode|share/i.test(url) ? 'Private server link' : /^\d+$/.test(url.trim()) ? 'Place ' + url.trim() : 'Game ' + (/games\/(\d+)/.exec(url)?.[1] || '');
    backups[a.userId] = { url: url.trim(), label, at: Date.now() };
  }
  await chrome.storage.local.set({ fastJoinTargets: backups });
  say(backups[a.userId] ? `Backup saved for ${a.displayName}.` : 'Backup removed.');
  render();
}
async function fastJoin(a) {
  if (ramOn) say(`Asking Roblox Account Manager to start ${a.displayName}…`);
  const r = await (ramOn ? send : rawSend)({ type: 'accounts:armJoin', userId: a.userId });
  if (!r.ok) return say(r.error, true);
  if (r.ram) { say(r.message); load(); return; } // RAM launched it: the browser stays on this account
  if (a.userId === currentId) { tell({ fastJoin: true }); return; }
  switchTo(a, true);
}
async function switchTo(a) {
  say(`Switching to ${a.displayName}…`);
  document.querySelectorAll('.go').forEach((b) => { b.disabled = true; });
  const r = await send({ type: 'accounts:switch', userId: a.userId });
  if (!r.ok) { say(r.error, true); return load(); }
  say(`Signed in as ${a.displayName}. Reloading Roblox…`); // the background reloads every Roblox tab
}

$('search').oninput = render;
document.addEventListener('click', () => document.querySelectorAll('.menu').forEach((m) => { m.hidden = true; }));
$('add').onclick = async () => {
  say('Saving current account…');
  const r = await send({ type: 'accounts:addCurrent' });
  if (!r.ok) return say(r.error, true);
  say(`Saved ${r.account.displayName}.`); load();
};
$('addNew').onclick = async () => {
  if (!(await ask('Sign out here (your current login stays saved) and open the Roblox login page to add another account?', { okText: 'Continue' }))) return;
  const r = await send({ type: 'accounts:prepareNew' });
  if (!r.ok) say(r.error, true);
};
$('manage').onclick = () => rawSend({ type: 'openPage', page: 'pages/accounts.html' });
addEventListener('keydown', (e) => { if (e.key === 'Escape') tell({ close: true }); });
load();
$('search').focus();
