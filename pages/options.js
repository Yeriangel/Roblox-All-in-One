const { CATEGORIES, LIVE, PLANNED, DEFAULTS } = self.RAIO_FEATURES;
const main = document.getElementById('main');
const nav = document.getElementById('nav');
const search = document.getElementById('search');
let settings = { ...DEFAULTS };

const savedBadge = Object.assign(document.createElement('div'), { className: 'saved', textContent: 'Saved' });
document.body.append(savedBadge);
let saveTimer;
// Debounced: Chrome limits sync writes (120/minute), and every write reaches all open Roblox tabs.
let writeTimer;
function save() {
  clearTimeout(writeTimer);
  writeTimer = setTimeout(saveNow, 400);
}
async function saveNow() {
  try { await self.RAIO_FEATURES.saveSettings(settings); }
  catch (e) { savedBadge.textContent = 'Not saved: ' + e.message; savedBadge.classList.add('show'); return; }
  savedBadge.textContent = 'Saved';
  savedBadge.classList.add('show');
  clearTimeout(saveTimer);
  saveTimer = setTimeout(() => savedBadge.classList.remove('show'), 900);
}

// The card footer names the extensions an idea came from, without the RoPro name
const basedOn = (src) => String(src || '').split(',').map((x) => x.trim()).filter((x) => x && !/^ropro$/i.test(x)).join(', ') || 'Roblox All-in-One';

function h(tag, attrs = {}, ...kids) {
  const n = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (k.startsWith('on')) n.addEventListener(k.slice(2), v);
    else if (k === 'class') n.className = v;
    else if (v !== false && v != null) n.setAttribute(k, v === true ? '' : v);
  }
  n.append(...kids.flat().filter((k) => k != null));
  return n;
}

function control(f) {
  const [id, , , , def, , opts] = f;
  if (opts?.type === 'number') {
    const inp = h('input', { type: 'number', class: 'num', min: opts.min, max: opts.max, step: opts.step || 1, value: settings[id] ?? def });
    // Save when you finish typing (Enter or leaving the box), not on every keystroke: retyping 100000
    // would otherwise pass through 1, 10, 100… and each of those would be saved and acted on.
    inp.onchange = () => { const v = Number(inp.value); settings[id] = inp.value === '' || Number.isNaN(v) ? def : Math.max(opts.min, Math.min(opts.max, v)); inp.value = settings[id]; save(); };
    return inp;
  }
  if (opts?.type === 'text') {
    const inp = h(opts.multiline ? 'textarea' : 'input', { class: 'txtin', placeholder: opts.placeholder || '', maxlength: opts.max || 2000, ...(opts.secret ? { type: 'password', autocomplete: 'off' } : {}) });
    inp.value = settings[id] ?? def;
    inp.onchange = () => { settings[id] = inp.value; save(); };
    return inp;
  }
  if (opts?.type === 'color') {
    const inp = h('input', { type: 'color', value: settings[id] ?? def });
    inp.onchange = () => { settings[id] = inp.value; save(); };
    return inp;
  }
  if (opts?.type === 'select') {
    const inp = h('select', { class: 'txtin' }, ...opts.options.map(([v, label]) => h('option', { value: v }, label)));
    inp.value = settings[id] ?? def;
    inp.onchange = () => { settings[id] = inp.value; save(); };
    return inp;
  }
  const inp = h('input', { type: 'checkbox' });
  inp.checked = !!settings[id];
  inp.onchange = async () => {
    // Talking to Roblox Account Manager needs access to localhost: ask when it is switched on
    if (id === 'ramLaunch' && inp.checked) {
      const ok = await chrome.permissions.request({ origins: ['http://localhost/*'] }).catch(() => false);
      if (!ok) { inp.checked = false; return; }
    }
    settings[id] = inp.checked; save();
  };
  return h('label', { class: 'switch' }, inp, h('span'));
}

// Settings that act on real trades or open a connection: only turned on one by one
const NO_BULK = new Set(['autoDecline', 'declineProjected', 'outboundProtection', 'claudeBridge', 'ramLaunch', 'limitedDetector']);
function render() {
  const q = search.value.trim().toLowerCase();
  main.replaceChildren(); nav.replaceChildren();
  for (const cat of CATEGORIES) {
    const live = LIVE.filter((f) => f[1] === cat.id && (!q || [f[2], f[3], f[0], f[5]].join(' ').toLowerCase().includes(q)));
    const planned = (PLANNED[cat.id] || []).filter(([n]) => !q || n.toLowerCase().includes(q));
    // The extra cards in each section also show up when the search matches their words
    const card = (words) => !q || words.toLowerCase().includes(q);
    const extras = [];
    if (cat.id === 'accounts' && card('account manager switch accounts save accounts')) {
      extras.push(h('div', { class: 'card' },
        h('div', { class: 'txt' }, h('b', {}, 'Account Manager'), h('p', {}, 'Save up to 200 Roblox accounts and switch between them in one click. Also available from the extension popup.')),
        h('a', { class: 'filebtn', href: 'accounts.html' }, 'Open Account Manager')));
    }
    if (cat.id === 'general' && !self.RAIO_FEATURES.STORE && card('updates update check for updates check now version new version download release install updater helper')) extras.push(updatesCard()); // STORE-STRIP-LINE
    if (cat.id === 'games' && card('game library games played history')) extras.push(libraryCard());
    if (cat.id === 'profiles' && card('friend history friends unfriended unfriend friend stats new friends')) extras.push(friendsCard());
    if (cat.id === 'developer' && settings.diagnostics !== false && card('diagnostics run checks test connection')) extras.push(diagCard());
    if (cat.id === 'economy' && card('robux economy dashboard transactions spending pending csv')) extras.push(h('div', { class: 'card' }, h('div', { class: 'txt' }, h('b', {}, 'Robux & Economy dashboard'), h('p', {}, 'Totals, pending Robux, spending by experience and month, transactions with filters and CSV export.')), h('a', { class: 'filebtn', href: 'economy.html' }, 'Open dashboard')));
    if (cat.id === 'detector' && card('limited detector new limiteds detector')) extras.push(detectorCard());
    if (cat.id === 'general' && self.RAIO_FEATURES.STORE && card('updates update check for updates check now version new version')) extras.push(storeUpdatesCard());
    if (cat.id === 'trading' && card('claude bridge claude trades connect')) extras.push(claudeCard()); // STORE-STRIP-LINE
    if (cat.id === 'trading' && card('trade center trades decline value calculator')) extras.push(h('div', { class: 'card' }, h('div', { class: 'txt' }, h('b', {}, 'Trade Center'), h('p', {}, 'Your trades with values and win/loss, decline and bulk decline, value calculator, auto-decline log.')), h('a', { class: 'filebtn', href: 'trades.html' }, 'Open Trade Center')));
    if (q && !live.length && !planned.length && !extras.length) continue;
    nav.append(h('a', { href: '#' + cat.id }, cat.name, h('small', {}, String(live.length))));
    const bools = live.filter((f) => typeof f[4] === 'boolean');
    const sec = h('section', { id: cat.id },
      h('h2', {}, cat.name, bools.length > 1 ? h('button', { class: 'cat-toggle', title: 'Trade actions (auto-decline, outbound protection) and the Claude bridge are never switched by this button', onclick: () => {
        const safe = bools.filter((f) => !NO_BULK.has(f[0]));
        const allOn = safe.every((f) => settings[f[0]]);
        safe.forEach((f) => { settings[f[0]] = !allOn; });
        save(); render();
      } }, 'Toggle all') : null),
      h('div', { class: 'sub' }, live.length ? `${live.length} working feature${live.length > 1 ? 's' : ''}` : q ? '' : 'Coming in a later phase'));
    sec.append(...extras);
    for (const f of live) {
      sec.append(h('div', { class: 'card' },
        h('div', { class: 'txt' }, h('b', {}, f[2]), h('p', {}, f[3]), h('div', { class: 'src' }, 'Based on: ' + basedOn(f[5]) + ' · key: ' + f[0])),
        control(f)));
    }
    if (planned.length) {
      const det = h('details', { class: 'planned', open: !live.length || !!q },
        h('summary', {}, `Planned (${planned.length})`),
        h('ul', {}, planned.map(([n, p]) => h('li', {}, n, ' ', h('span', { class: 'phase' }, '· phase ' + p)))));
      sec.append(det);
    }
    main.append(sec);
  }
  if (!main.childElementCount) main.append(h('p', { class: 'empty' }, 'No settings match "' + search.value + '".'));
}

let library = { bookmarks: {}, playtime: {}, playtimeLast: {}, playtimeByUser: {}, gameNotes: {}, gameNoteNames: {}, accounts: [], friendWatch: {} };
let ptAccount = ''; // '' = this browser, all time; otherwise a user ID
// STORE-STRIP-START (left out of the Chrome Web Store build by tools/build-store.mjs)
// Setup steps + live status for the Claude Code bridge
function claudeCard() {
  const cmd = 'claude mcp add roblox-trades --scope user -- node "<extension folder>\\claude-bridge\\server.js"';
  const status = h('p', { class: 'src' }, 'Status: checking…');
  const draw = async () => {
    const { claudeBridgeStatus: st } = await chrome.storage.local.get('claudeBridgeStatus');
    status.textContent = !settings.claudeBridge ? 'Status: off' : st?.connected ? `Status: ✓ connected to Claude Code (${st.connected} window${st.connected > 1 ? 's' : ''})` : 'Status: not connected' + (st?.error ? ' (' + st.error + ')' : '');
  };
  draw(); const t = setInterval(() => (document.contains(status) ? draw() : clearInterval(t)), 3000);
  return h('div', { class: 'card' }, h('div', { class: 'txt' },
    h('b', {}, '🤖 Use Claude Code for trading'),
    h('p', {}, '1. In a terminal, run this once (replace <extension folder> with the folder you loaded the extension from; needs Node.js):'),
    h('p', {}, h('code', {}, cmd)),
    h('p', {}, '2. Start Claude Code and ask: "connect to my Roblox trades". Claude will give you a pairing code.'),
    h('p', {}, '3. Turn on "Connect Claude Code" below and paste the code. Stay signed in to roblox.com in this browser.'),
    h('p', {}, 'Then ask things like "which of my inbound trades are wins?" Claude can only read; you accept or decline on Roblox yourself.'),
    status),
    h('button', { class: 'filebtn', type: 'button', onclick: () => navigator.clipboard.writeText(cmd) }, 'Copy command'));
}
// STORE-STRIP-END

// STORE-STRIP-START (left out of the Chrome Web Store build by tools/build-store.mjs)
// Updates: current and newest version, Check now, one-click Update now (needs the updater helper), manual steps
let updHelper = null;
function updatesCard() {
  const box = h('div', { class: 'card', id: 'updates', style: 'flex-direction:column;align-items:stretch;gap:8px' });
  const cur = chrome.runtime.getManifest().version;
  const isNewer = self.RAIO_FEATURES.isNewer;
  const ago = (t) => { const m = Math.round((Date.now() - t) / 60000); return m < 1 ? 'just now' : m < 60 ? m + ' min ago' : m < 1440 ? Math.round(m / 60) + ' h ago' : new Date(t).toLocaleDateString(); };
  const msg = h('span', { class: 'phase' });
  let helper = updHelper?.done || null;
  const draw = async () => {
    const { updateInfo: u } = await chrome.storage.local.get('updateInfo');
    const avail = !!u && isNewer(u.latest, cur);
    const notes = String(u?.notes || '').trim();
    box.replaceChildren(
      h('b', {}, avail ? `⬆ Version ${u.latest} is out` : '✓ Updates'),
      h('p', {}, `You have version ${cur}. ` + (u ? `Newest version: ${u.latest}${u.published ? ' (' + new Date(u.published).toLocaleDateString() + ')' : ''}, checked ${ago(u.at)}.` : 'Not checked yet.')),
      avail && notes ? h('div', { class: 'up-notes' }, ...notes.split(/\r?\n/).map((l) => {
        const t = l.replace(/\*\*|__|`/g, '').trim();
        if (!t) return null;
        if (/^#+\s*/.test(t)) return h('b', {}, t.replace(/^#+\s*/, ''));
        return h('div', {}, /^[-*]\s+/.test(t) ? '• ' + t.replace(/^[-*]\s+/, '') : t);
      })) : null,
      h('div', { style: 'display:flex;gap:8px;align-items:center;flex-wrap:wrap' },
        h('button', { class: 'filebtn', onclick: async () => {
          msg.textContent = 'Checking…';
          const r = await chrome.runtime.sendMessage({ type: 'update:check' });
          msg.textContent = !r?.ok ? (r?.error || 'The check failed.') : isNewer(r.info.latest, cur) ? '' : `You have the newest version (${cur}).`;
          draw();
        } }, '↻ Check now'),
        avail && helper?.installed ? h('button', { class: 'filebtn primary', onclick: async (e) => {
          e.target.disabled = true; msg.textContent = 'Downloading and installing…';
          const r = await chrome.runtime.sendMessage({ type: 'update:install' });
          if (r?.ok && r.updated) msg.textContent = `Updated to ${r.to}. The extension is restarting, this page will close.`;
          else { e.target.disabled = false; msg.textContent = r?.ok ? (r.message || 'Nothing to update.') : (r?.error || 'The update failed.'); }
        } }, 'Update now') : null,
        avail && u.zip ? h('a', { class: 'filebtn', href: u.zip }, 'Download zip') : null,
        u?.page ? h('a', { class: 'filebtn', href: u.page, target: '_blank' }, 'Release page') : null,
        msg),
      h('p', {}, helper === null ? 'One-click updates: checking the helper…'
        : helper.installed ? (settings.updateAuto !== false ? 'Updater helper: set up ✓. New versions install by themselves and the extension restarts with a notification. Your settings and saved data stay.' : 'Updater helper: set up ✓. "Update now" downloads the new version and restarts the extension. Your settings and saved data stay.')
        : 'The updater helper is not set up yet, so updates can\'t install themselves. Do this once: open the extension folder (the one you picked in "Load unpacked"), open the "updater" folder and double-click "Install updater.cmd". Then reload this page.'),
      h('p', { class: 'src' }, 'By hand: download the zip, unzip it and copy its files over your extension folder (replace them). The extension notices the new files and restarts itself within a minute. Your settings and saved data stay, because they are kept by the browser, not in the folder.'));
  };
  draw();
  // Asking the helper starts a small program, so once per page load is enough
  updHelper ||= { p: chrome.runtime.sendMessage({ type: 'update:helper' }).then((r) => (updHelper.done = r || { installed: false })) };
  if (!helper) updHelper.p.then((r) => { helper = r; if (document.contains(box)) draw(); });
  if (location.hash === '#updates') setTimeout(() => document.getElementById('updates')?.scrollIntoView({ block: 'start' }), 50);
  return box;
}
// STORE-STRIP-END

// Chrome Web Store copy: Chrome installs updates from the store by itself; "Check now" asks it to look right away
function storeUpdatesCard() {
  const cur = chrome.runtime.getManifest().version;
  const msg = h('p', { class: 'src' }, '');
  const btn = h('button', { class: 'filebtn', type: 'button', onclick: async () => {
    btn.disabled = true; msg.textContent = 'Checking the Chrome Web Store…';
    const r = await chrome.runtime.sendMessage({ type: 'update:storeCheck' }).catch((e) => ({ ok: false, error: e.message }));
    btn.disabled = false;
    if (!r?.ok) { msg.textContent = r?.error || 'The check failed.'; return; }
    if (r.status === 'update_available') {
      msg.textContent = `Version ${r.version} is ready. The extension restarts to install it.`;
      chrome.runtime.sendMessage({ type: 'update:storeApply' });
    } else msg.textContent = r.status === 'throttled' ? 'Checked a moment ago. Try again in a few minutes.' : `You have the newest version (${cur}).`;
  } }, 'Check now');
  return h('div', { class: 'card', id: 'updates', style: 'flex-direction:column;align-items:stretch;gap:8px' },
    h('b', {}, '✓ Updates'),
    h('p', {}, `You have version ${cur}. New versions come from the Chrome Web Store and install by themselves; your settings and saved data stay.`),
    h('div', {}, btn), msg);
}

// Limited Detector: what it watches, the last check, recent alerts, Check now / Test alert
function detectorCard() {
  const box = h('div', { class: 'card', style: 'flex-direction:column;align-items:stretch;gap:8px' });
  const fmt = (n) => Number(n || 0).toLocaleString();
  const ago = (t) => { const s = Math.round((Date.now() - t) / 1000); return s < 60 ? s + ' s ago' : s < 3600 ? Math.round(s / 60) + ' min ago' : new Date(t).toLocaleString(); };
  const draw = async () => {
    const [{ ldStatus = {}, ldHits = [] }, prem] = await Promise.all([chrome.storage.local.get(['ldStatus', 'ldHits']),
      chrome.runtime.sendMessage({ type: 'premium:status' }).catch(() => ({ unlocked: true }))]);
    if (prem && !prem.unlocked) {
      box.replaceChildren(h('b', {}, '🔒 The Sniper (Limited deal detector) is a paid feature'),
        h('p', {}, prem.uid ? `It is locked for @${prem.name}. Unlock it once in the Trade Center's Sniper tab; everything else in the extension stays free.` : 'Sign in to roblox.com in this browser, then unlock it in the Trade Center\'s Sniper tab.'),
        h('div', {}, h('a', { class: 'filebtn', href: 'trades.html#sniper' }, '🎯 Open the Sniper tab')));
      return;
    }
    const on = settings.limitedDetector === true;
    const mins = settings.ldIntervalUnit === 'minutes';
    const every = (mins ? settings.ldInterval ?? 30 : Math.max(5, settings.ldInterval ?? 30)) + ' ' + (mins ? 'min' : 's'); // 5 s is the fastest it runs
    const msg = h('span', { class: 'phase' });
    box.replaceChildren(
      h('b', {}, on ? `💎 Detector is on · checks every ${every}` : '💎 Detector is off'),
      h('p', {}, ldStatus.at ? (ldStatus.error ? '⚠ ' + ldStatus.error + ' (' + ago(ldStatus.at) + ')' : `Last check ${ago(ldStatus.at)}: ${fmt(ldStatus.watched)} items watched, ${fmt(ldStatus.priced)} with a listing, ${fmt(ldStatus.requests)} request${ldStatus.requests === 1 ? '' : 's'}, ${fmt(ldStatus.ms)} ms. ${ldStatus.matches ? ldStatus.matches + ' deal(s) right now.' : 'No deals right now.'}`) : 'No check yet. Turn it on, or click Check now.'),
      h('div', { style: 'display:flex;gap:8px;align-items:center;flex-wrap:wrap' },
        h('button', { class: 'filebtn', onclick: async () => { msg.textContent = 'Checking…'; const r = await chrome.runtime.sendMessage({ type: 'detector:check' }); msg.textContent = r?.ok ? `Checked ${fmt(r.watched)} items in ${fmt(r.ms)} ms. ${r.matches ? r.matches + ' deal(s) found.' : 'No deals.'}` : (r?.error || 'Failed'); draw(); } }, '↻ Check now'),
        h('button', { class: 'filebtn', onclick: () => chrome.runtime.sendMessage({ type: 'detector:test' }) }, '🔔 Test alert'),
        msg),
      ldHits.length ? h('div', { class: 'lib-head' }, 'Recent alerts') : null,
      ...ldHits.slice(0, 10).map((x) => h('div', { class: 'lib-row' },
        h('a', { href: `https://www.roblox.com/catalog/${x.id}`, target: '_blank' }, x.name),
        h('span', { class: 'phase' }, ` · R$ ${fmt(x.price)} (worth ${fmt(x.worth)}) · ${ago(x.at)}`))));
  };
  draw();
  const t = setInterval(() => (document.contains(box) ? draw() : clearInterval(t)), 5000);
  return box;
}

function libraryCard() {
  const box = h('div', { class: 'card', style: 'flex-direction:column;align-items:stretch' }, h('b', {}, 'My Library'));
  const bms = Object.entries(library.bookmarks);
  const groups = {};
  for (const [pid, b] of bms) (groups[b.playlist || 'Bookmarks'] ||= []).push([pid, b]);
  if (!bms.length) box.append(h('p', {}, 'No bookmarks yet. Use the ☆ Bookmark button on any game page.'));
  for (const [g, items] of Object.entries(groups)) {
    box.append(h('div', { class: 'lib-head' }, '📁 ' + g));
    for (const [pid, b] of items) {
      box.append(h('div', { class: 'lib-row' },
        h('a', { href: `https://www.roblox.com/games/${pid}`, target: '_blank' }, b.name),
        library.playtime[b.universeId] ? h('span', { class: 'phase' }, ` · ${(library.playtime[b.universeId] / 60).toFixed(1)} h played`) : null,
        h('button', { class: 'cat-toggle', onclick: async () => { delete library.bookmarks[pid]; await chrome.storage.local.set({ bookmarks: library.bookmarks }); render(); } }, 'Remove')));
    }
  }
  // Playtime: all time in this browser, or per saved account
  const accName = (id) => { const a = library.accounts.find((x) => String(x.userId) === String(id)); return a ? (a.label || a.displayName || a.username) : 'User ' + id; };
  const byUser = Object.keys(library.playtimeByUser).filter((id) => Object.keys(library.playtimeByUser[id] || {}).length);
  const source = ptAccount && library.playtimeByUser[ptAccount] ? library.playtimeByUser[ptAccount] : library.playtime;
  const pt = Object.entries(source).sort((a, b) => b[1] - a[1]).slice(0, 15);
  if (pt.length || byUser.length) {
    const sel = h('select', { class: 'txtin', style: 'width:auto;margin-left:8px', onchange: (e) => { ptAccount = e.target.value; render(); } },
      h('option', { value: '' }, 'All play in this browser'), ...byUser.map((id) => h('option', { value: id }, accName(id))));
    sel.value = ptAccount;
    const total = Object.values(source).reduce((a, b) => a + b, 0);
    box.append(h('div', { class: 'lib-head' }, '⏱ Most played', byUser.length ? sel : null, h('span', { class: 'phase' }, ` · ${(total / 60).toFixed(1)} h total`)));
    for (const [uid, mins] of pt) {
      const last = library.playtimeLast[uid] || {};
      box.append(h('div', { class: 'lib-row' }, last.placeId ? h('a', { href: `https://www.roblox.com/games/${last.placeId}`, target: '_blank' }, last.name || 'Universe ' + uid) : 'Universe ' + uid, h('span', { class: 'phase' }, ` · ${(mins / 60).toFixed(1)} h`)));
    }
  }
  box.append(...notesSection(), ...watchSection());
  return box;
}

// 📝 Every private game note in one place (search, edit, delete)
function notesSection() {
  const notes = Object.entries(library.gameNotes).filter(([, t]) => String(t || '').trim());
  if (!notes.length) return [h('div', { class: 'lib-head' }, '📝 Game notes'), h('p', {}, 'No notes yet. Use the 📝 Note button on any game page.')];
  const missing = notes.map(([u]) => u).filter((u) => !library.gameNoteNames[u]);
  if (missing.length) fillNoteNames(missing);
  const search = h('input', { class: 'txtin', placeholder: 'Search notes…', style: 'margin:4px 0 8px' });
  const rows = notes.sort((a, b) => (library.gameNoteNames[b[0]]?.at || 0) - (library.gameNoteNames[a[0]]?.at || 0)).map(([u, text]) => {
    const meta = library.gameNoteNames[u] || {};
    const area = h('textarea', { class: 'txtin', rows: 3, style: 'width:100%;margin-top:4px' });
    area.value = text;
    area.oninput = async () => { const r = await chrome.storage.local.get('gameNotes'); const n = r.gameNotes || {}; n[u] = area.value; library.gameNotes = n; await chrome.storage.local.set({ gameNotes: n }); };
    const del = h('button', { class: 'cat-toggle', onclick: async () => { if (!confirm('Delete this note?')) return; const r = await chrome.storage.local.get('gameNotes'); const n = r.gameNotes || {}; delete n[u]; library.gameNotes = n; await chrome.storage.local.set({ gameNotes: n }); render(); } }, 'Delete');
    const row = h('div', { class: 'lib-row', style: 'flex-direction:column;align-items:stretch' },
      h('div', { style: 'display:flex;gap:8px;align-items:center' }, meta.placeId ? h('a', { href: `https://www.roblox.com/games/${meta.placeId}`, target: '_blank' }, meta.name || 'Experience') : h('span', {}, meta.name || 'Universe ' + u), h('span', { style: 'flex:1' }), del), area);
    row.dataset.find = ((meta.name || '') + ' ' + text).toLowerCase();
    return row;
  });
  search.oninput = () => { const q = search.value.trim().toLowerCase(); rows.forEach((r) => { r.style.display = !q || r.dataset.find.includes(q) ? '' : 'none'; }); };
  return [h('div', { class: 'lib-head' }, `📝 Game notes (${notes.length})`), search, ...rows];
}
async function fillNoteNames(ids) {
  try {
    const r = await fetch(`https://games.roblox.com/v1/games?universeIds=${ids.slice(0, 50).join(',')}`);
    const j = await r.json();
    for (const g of j.data || []) library.gameNoteNames[g.id] = { name: g.name, placeId: g.rootPlaceId, at: 0 };
    await chrome.storage.local.set({ gameNoteNames: library.gameNoteNames });
    if ((j.data || []).length) render();
  } catch {}
}
// 🔔 People you get game alerts for
function watchSection() {
  const list = Object.entries(library.friendWatch);
  const head = h('div', { class: 'lib-head' }, `🔔 Game alerts (${list.length})`);
  if (!list.length) return [head, h('p', {}, 'Nobody yet. Use the 🔕 Game alerts button on a profile.')];
  return [head, ...list.map(([id, f]) => h('div', { class: 'lib-row' },
    h('a', { href: `https://www.roblox.com/users/${id}/profile`, target: '_blank' }, f.displayName ? `${f.displayName} (@${f.name})` : '@' + (f.name || id)),
    h('button', { class: 'cat-toggle', onclick: async () => { const r = await chrome.storage.local.get('friendWatch'); const w = r.friendWatch || {}; delete w[id]; library.friendWatch = w; await chrome.storage.local.set({ friendWatch: w }); render(); } }, 'Remove')))];
}
let friendLog = [], userNotes = {};
function diagCard() {
  const out = h('div', { class: 'diag' });
  const box = h('div', { class: 'card', style: 'flex-direction:column;align-items:stretch' }, h('b', {}, 'Diagnostics'),
    h('p', {}, 'Checks that the extension can reach Roblox and Rolimons with your login. Nothing is sent anywhere else.'),
    h('button', { class: 'filebtn', style: 'align-self:flex-start', onclick: async () => {
      out.replaceChildren(h('div', {}, 'Running…'));
      const rows = [];
      const t = async (label, fn) => { const t0 = performance.now(); try { const r = await fn(); rows.push([label, '✅ ' + (r || 'OK'), Math.round(performance.now() - t0) + ' ms']); } catch (e) { rows.push([label, '❌ ' + e.message, '']); } };
      const get = async (u) => { const r = await fetch(u, { credentials: 'include' }); if (!r.ok) throw new Error('HTTP ' + r.status); return r.json(); };
      await t('Signed in to Roblox', async () => { const me = await get('https://users.roblox.com/v1/users/authenticated'); return '@' + me.name + ' (' + me.id + ')'; });
      await t('Catalog API', async () => (await get('https://catalog.roblox.com/v1/catalog/items/1365767/details?itemType=Asset')).name);
      await t('Games API', async () => (await get('https://games.roblox.com/v1/games?universeIds=383310974')).data[0].name);
      await t('Asset files (assetdelivery)', async () => { const j = await get('https://assetdelivery.roblox.com/v2/asset/?id=1365767'); if (!j.locations?.length) throw new Error(j.errors?.[0]?.message || 'no location'); return 'file location OK'; });
      await t('Rolimons values', () => new Promise((res, rej) => chrome.runtime.sendMessage({ type: 'rolimons:items', ids: [] }, (r) => (r?.ok ? res('cached ' + Math.round((Date.now() - r.at) / 60000) + ' min ago') : rej(new Error(r?.error || 'no reply'))))));
      await t('Storage used', async () => Math.round((await chrome.storage.local.getBytesInUse(null)) / 1024) + ' KB local');
      await t('Extension', async () => 'v' + chrome.runtime.getManifest().version + ' · ' + chrome.runtime.getManifest().permissions.join(', '));
      out.replaceChildren(...rows.map((r) => h('div', { class: 'lib-row' }, h('b', { style: 'min-width:200px' }, r[0]), h('span', {}, r[1]), h('span', { class: 'phase' }, r[2]))));
    } }, 'Run checks'), out);
  return box;
}
let friendHeads = {};
function friendsCard() {
  const box = h('div', { class: 'card', id: 'friend-history', style: 'flex-direction:column;align-items:stretch' }, h('div', { style: 'display:flex;align-items:center;justify-content:space-between;gap:12px' }, h('b', {}, 'Friend history'), h('a', { class: 'filebtn', href: 'friends.html' }, 'Open Friend stats')));
  if (!friendLog.length) box.append(h('p', {}, 'Nothing recorded yet. The first check saves your friend list; changes show up here after that.'));
  const ago = (t) => { const m = Math.round((Date.now() - t) / 60000); return m < 1 ? 'just now' : m < 60 ? `${m} min ago` : m < 1440 ? `${Math.round(m / 60)} h ago` : `${Math.round(m / 1440)} d ago`; };
  for (const e of friendLog.slice(0, 50)) {
    const gone = e.type === 'removed';
    const dn = e.displayName && e.displayName !== e.name ? e.displayName : e.name;
    box.append(h('a', { class: 'fh-row', href: `https://www.roblox.com/users/${e.userId}/profile`, target: '_blank', title: new Date(e.at).toLocaleString() },
      h('img', { src: friendHeads[e.userId] || '', alt: '' }),
      h('span', { class: 'fh-who' }, h('span', { class: 'fh-dn' }, dn), h('span', { class: 'fh-un' }, '@' + e.name)),
      h('span', { class: 'fh-tag ' + (gone ? 'gone' : 'new') }, gone ? (e.byYou ? 'You unfriended' : 'Unfriended') : 'New friend'),
      h('span', { class: 'fh-when' }, ago(e.at) + (e.account ? ' · on @' + e.account : ''))));
  }
  const notes = Object.entries(userNotes);
  if (notes.length) {
    box.append(h('div', { class: 'lib-head' }, '🏷 Users you labeled'));
    for (const [id, n] of notes) box.append(h('div', { class: 'lib-row' },
      h('span', { style: `color:${n.color}` }, '●'), h('a', { href: `https://www.roblox.com/users/${id}/profile`, target: '_blank' }, '@' + (n.name || id)),
      h('span', { class: 'phase' }, ` ${n.label || ''} ${n.text ? '· ' + n.text.slice(0, 80) : ''}`)));
  }
  return box;
}
chrome.runtime.sendMessage({ type: 'friends:log', seen: true }, async (r) => {
  friendLog = r?.log || []; render();
  if (location.hash === '#friend-history') document.getElementById('friend-history')?.scrollIntoView({ block: 'start' });
  const ids = [...new Set(friendLog.slice(0, 50).map((e) => e.userId))];
  if (!ids.length) return;
  try {
    const t = await (await fetch(`https://thumbnails.roblox.com/v1/users/avatar-headshot?userIds=${ids.join(',')}&size=48x48&format=Png`)).json();
    for (const d of t.data || []) if (d.imageUrl) friendHeads[d.targetId] = d.imageUrl;
    document.querySelectorAll('#friend-history .fh-row').forEach((a, i) => { const id = friendLog[i]?.userId; if (friendHeads[id]) a.querySelector('img').src = friendHeads[id]; });
  } catch {}
});
chrome.storage.local.get('userNotes').then((r) => { userNotes = r.userNotes || {}; render(); });

chrome.storage.local.get(['bookmarks', 'playtime', 'playtimeLast', 'playtimeByUser', 'gameNotes', 'gameNoteNames', 'accounts', 'friendWatch']).then((r) => {
  library = { bookmarks: r.bookmarks || {}, playtime: r.playtime || {}, playtimeLast: r.playtimeLast || {}, playtimeByUser: r.playtimeByUser || {}, gameNotes: r.gameNotes || {}, gameNoteNames: r.gameNoteNames || {}, accounts: r.accounts || [], friendWatch: r.friendWatch || {} };
  render();
});

search.addEventListener('input', render);
document.getElementById('export').onclick = () => {
  const { claudeToken, ramPassword, ...shareable } = settings; // never export the bridge pairing code or the RAM password
  const blob = new Blob([JSON.stringify({ app: 'roblox-all-in-one', version: 1, settings: shareable }, null, 2)], { type: 'application/json' });
  const a = h('a', { href: URL.createObjectURL(blob), download: 'roblox-all-in-one-settings.json' });
  a.click();
};
document.getElementById('import').onchange = async (e) => {
  try {
    const json = JSON.parse(await e.target.files[0].text());
    // Only known settings, with the same kind of value as the default
    const inc = json.settings || json;
    // Each value is checked against its own setting: numbers kept in range, choices from the list, colours
    // as #rrggbb. Protected features (auto-decline, detector, bridge…) are never switched on by a file.
    const OPTS = Object.fromEntries(LIVE.map((f) => [f[0], f[6] || null]));
    const clean = {}, skipped = [];
    for (const [k, v] of Object.entries(inc || {})) {
      if (!(k in DEFAULTS) || k === 'claudeToken' || k === 'ramPassword' || typeof v !== typeof DEFAULTS[k]) continue;
      if (NO_BULK.has(k)) { if (v !== settings[k]) skipped.push(k); continue; }
      const o = OPTS[k];
      if (typeof v === 'number') { if (!Number.isFinite(v)) continue; clean[k] = o ? Math.max(o.min ?? -Infinity, Math.min(o.max ?? Infinity, v)) : v; continue; }
      if (o?.type === 'select' && !o.options.some(([val]) => String(val) === String(v))) continue;
      if (o?.type === 'color' && !/^#[0-9a-f]{6}$/i.test(v)) continue;
      if (typeof v === 'string' && o?.max && v.length > o.max) continue;
      clean[k] = v;
    }
    const keep = Object.fromEntries([...NO_BULK].map((k) => [k, settings[k] ?? DEFAULTS[k]]));
    settings = { ...DEFAULTS, ...clean, ...keep, claudeToken: settings.claudeToken, ramPassword: settings.ramPassword };
    await save(); render();
    if (skipped.length) {
      const names = skipped.map((k) => (LIVE.find((f) => f[0] === k) || [])[2] || k);
      alert('Imported. These protected features were left as they were, so turn them on or off yourself if you want: ' + names.join(', ') + '.');
    }
  } catch (err) { alert('That file is not a valid settings export: ' + err.message); }
  e.target.value = '';
};
document.getElementById('reset').onclick = async () => {
  if (!confirm('Reset every setting to its default?')) return;
  settings = { ...DEFAULTS }; await save(); render();
};

self.RAIO_FEATURES.loadSettings().then((s) => { settings = s; render(); });
