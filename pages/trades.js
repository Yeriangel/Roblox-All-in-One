// Trade Center: lists your trades with Rolimons values, win/loss, warnings, decline / bulk decline,
// plus a value calculator with item & acronym search. Accepting is always left to Roblox's own page.
const $ = (id) => document.getElementById(id);
const { summarize, DEMAND, TREND } = self.RAIO_TRADE;
const send = (msg) => new Promise((res) => chrome.runtime.sendMessage(msg, (r) => res(r || { ok: false, error: chrome.runtime.lastError?.message })));
const fmt = (n) => Number(n || 0).toLocaleString();
let items = {}, me = null, tab = 'Inbound', trades = [], summaries = {}, selected = new Set();

function h(tag, attrs = {}, ...kids) {
  const n = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (k.startsWith('on')) n.addEventListener(k.slice(2), v);
    else if (k === 'class') n.className = v;
    else if (k === 'style') n.style.cssText = v;
    else if (v !== false && v != null) n.setAttribute(k, v === true ? '' : v);
  }
  n.append(...kids.flat().filter((k) => k != null && k !== false));
  return n;
}
function flash(text, err = false) {
  const m = $('msg'); m.hidden = false; m.textContent = text; m.className = 'msg' + (err ? ' err' : '');
  clearTimeout(flash.t); flash.t = setTimeout(() => { m.hidden = true; }, 7000);
}
const ago = (iso) => {
  const s = (Date.now() - new Date(iso)) / 1000;
  return s < 3600 ? Math.floor(s / 60) + ' min' : s < 86400 ? Math.floor(s / 3600) + ' h' : Math.floor(s / 86400) + ' d';
};

const until = (iso) => {
  const s = Math.max(0, (new Date(iso) - Date.now()) / 1000);
  return s < 3600 ? Math.floor(s / 60) + ' min' : s < 86400 ? Math.floor(s / 3600) + ' h' : Math.floor(s / 86400) + ' d';
};
async function rbx(url) {
  const r = await fetch(url, { credentials: 'include' });
  if (r.status === 401) throw new Error('Sign in to roblox.com in this browser first.');
  if (r.status === 429) throw new Error('Roblox is rate-limiting. Wait a minute and refresh.');
  if (!r.ok) throw new Error('HTTP ' + r.status);
  return r.json();
}
let csrf = '';
async function rbxPost(url, body = {}) {
  for (let i = 0; i < 2; i++) {
    const r = await fetch(url, { method: 'POST', credentials: 'include', headers: { 'Content-Type': 'application/json', 'X-CSRF-TOKEN': csrf }, body: JSON.stringify(body) });
    if (r.status === 403 && r.headers.get('x-csrf-token')) { csrf = r.headers.get('x-csrf-token'); continue; }
    if (!r.ok) throw new Error('HTTP ' + r.status);
    return r.json().catch(() => ({}));
  }
  throw new Error('CSRF rejected');
}
const thumbs = {};
async function loadThumbs(ids) {
  const need = [...new Set(ids)].filter((id) => !(id in thumbs));
  for (let i = 0; i < need.length; i += 100) {
    try {
      const j = await rbx(`https://thumbnails.roblox.com/v1/assets?assetIds=${need.slice(i, i + 100).join(',')}&size=110x110&format=Png`);
      for (const d of j.data) thumbs[d.targetId] = d.imageUrl;
    } catch {}
  }
}

// ---------- trade lists ----------
let tabTok = 0;
async function loadTab() {
  const tok = ++tabTok; // switching tabs stops the old tab's loading
  selected.clear();
  $('bulk').hidden = !(tab === 'Inbound' || tab === 'Outbound');
  $('title').textContent = { Inbound: 'Inbound trades', Outbound: 'Outbound trades', Completed: 'Completed trades', Inactive: 'Inactive trades', calc: 'Trade value calculator', log: 'Auto-decline log', search: 'Search trades', history: 'Inventory value history', alerts: 'Price alerts', sniper: '🎯 Limited sniper' }[tab];
  $('sub').textContent = '';
  if (tab === 'calc') return calculator();
  if (tab === 'log') return showLog();
  if (self.RAIO_TRADE_EXTRA?.[tab]) return self.RAIO_TRADE_EXTRA[tab](); // pages/trades-extra.js
  $('view').replaceChildren(h('div', { class: 'empty' }, 'Loading trades…'));
  try {
    const got = (await rbx(`https://trades.roblox.com/v1/trades/${tab}?limit=25&sortOrder=Desc`)).data;
    if (tok !== tabTok) return;
    trades = got;
  } catch (e) { if (tok === tabTok) $('view').replaceChildren(h('div', { class: 'empty' }, 'Could not load trades: ' + e.message)); return; }
  if (!trades.length) return $('view').replaceChildren(h('div', { class: 'empty' }, 'No trades here.'));
  $('sub').textContent = `${trades.length} most recent · values from Rolimons (value if the item has one, otherwise RAP)`;
  const list = h('div', { class: 'trade-list' });
  $('view').replaceChildren(list);
  for (const t of trades) {
    if (tok !== tabTok) return;
    const row = h('div', { class: 'trade' }, h('div', { class: 'trade-head' }, `${t.user.displayName} (@${t.user.name}) · ${ago(t.created)} ago · loading…`));
    list.append(row);
    detail(t, row); // sequential-ish: each call waits for the previous through the browser's connection limit
    await new Promise((r) => setTimeout(r, 250));
  }
}

async function detail(t, row) {
  try {
    const d = summaries[t.id]?.d || await rbx(`https://trades.roblox.com/v1/trades/${t.id}`);
    const s = summarize(items, d, me.id);
    summaries[t.id] = { d, s };
    await loadThumbs([...s.give.assets, ...s.get.assets].map((a) => a.assetId));
    row.replaceWith(tradeCard(t, d, s));
  } catch (e) { row.querySelector('.trade-head').textContent += ' — ' + e.message; }
}

function sideBox(label, sd) {
  const hide = $('hideSerials').checked;
  return h('div', { class: 'side' },
    h('div', { class: 'side-head' }, h('b', {}, label), h('span', {}, `Value ${fmt(sd.value)} · RAP ${fmt(sd.rap)}`)),
    h('div', { class: 'items' }, ...sd.assets.map((a) => h('a', { class: 'it' + (a.projected ? ' proj' : ''), href: `https://www.rolimons.com/item/${a.assetId}`, target: '_blank', title: a.name },
      thumbs[a.assetId] ? h('img', { src: thumbs[a.assetId], alt: '' }) : h('div', { class: 'ph' }),
      h('b', {}, a.acronym || a.name),
      h('span', {}, (a.valued ? 'V ' : 'RAP ') + fmt(a.value)),
      h('small', {}, [a.demand >= 0 ? DEMAND[a.demand] : null, a.trend >= 0 ? TREND[a.trend] : null].filter(Boolean).join(' · ')),
      a.projected ? h('em', { class: 'warn-tag' }, '⚠ Projected') : null,
      a.hyped ? h('em', { class: 'gold-tag' }, 'Hyped') : null,
      a.serialNumber && !hide ? h('small', { class: 'serial' }, '#' + a.serialNumber) : null)),
    sd.robux ? h('div', { class: 'robux' }, label === 'You give' ? `+ R$ ${fmt(sd.robux)} (you pay the full amount)` : `+ R$ ${fmt(sd.robux)} (you receive ${fmt(Math.floor(sd.robux * 0.7))} after Roblox's 30% fee)`) : null));
}

function tradeCard(t, d, s) {
  const win = s.diff >= 0;
  const active = d.isActive && (tab === 'Inbound' || tab === 'Outbound');
  const box = h('input', { type: 'checkbox', title: 'Select', onchange: (e) => { e.target.checked ? selected.add(t.id) : selected.delete(t.id); } });
  const card = h('div', { class: 'trade' + (s.give.projected || s.get.projected ? ' has-proj' : '') },
    h('div', { class: 'trade-head' },
      active ? box : null,
      h('a', { href: `https://www.roblox.com/users/${t.user.id}/profile`, target: '_blank' }, `${t.user.displayName} (@${t.user.name})`),
      h('span', { class: 'muted' }, ` · sent ${ago(t.created)} ago${d.expiration && d.isActive ? ' · expires in ' + until(d.expiration) : ''} · ${d.status}`),
      h('span', { class: 'pill ' + (win ? 'win' : 'loss') }, `${win ? 'WIN' : 'LOSS'} ${win ? '+' : ''}${fmt(s.diff)} (${s.diffPct.toFixed(1)}%)`),
      h('span', { class: 'muted' }, ` RAP ${s.rapDiff >= 0 ? '+' : ''}${fmt(s.rapDiff)}`),
      s.get.projected ? h('span', { class: 'pill loss' }, '⚠ You receive a projected item') : null),
    h('div', { class: 'sides' }, sideBox('You give', s.give), h('div', { class: 'arrow' }, '⇄'), sideBox('You get', s.get)),
    active ? h('div', { class: 'actions' },
      h('a', { class: 'filebtn', href: `https://www.roblox.com/trades`, target: '_blank' }, tab === 'Inbound' ? 'Accept / counter on Roblox' : 'Open on Roblox'),
      h('button', { class: 'danger', onclick: () => decline([t.id]) }, tab === 'Inbound' ? 'Decline' : 'Cancel trade')) : null);
  card.dataset.id = t.id; card.dataset.loss = String(!win);
  return card;
}

async function decline(ids) {
  if (!ids.length) return flash('Nothing selected.');
  if (!confirm(`${tab === 'Inbound' ? 'Decline' : 'Cancel'} ${ids.length} trade(s)? This cannot be undone.`)) return;
  let ok = 0;
  for (const id of ids) {
    try { await rbxPost(`https://trades.roblox.com/v1/trades/${id}/decline`); ok++; document.querySelector(`.trade[data-id="${id}"]`)?.remove(); } catch (e) { flash(`Trade ${id}: ${e.message}`, true); }
    await new Promise((r) => setTimeout(r, 400));
  }
  flash(`${ok} trade(s) ${tab === 'Inbound' ? 'declined' : 'cancelled'}.`);
  counts();
}

// ---------- value calculator with item & acronym search ----------
function calculator() {
  const sides = { give: [], get: [] };
  const entries = Object.entries(items);
  const results = h('div', { class: 'calc-results' });
  const q = h('input', { class: 'calc-search', placeholder: 'Search limiteds by name or acronym (e.g. "DV", "valk")…', autofocus: true });
  const total = h('div', { class: 'calc-total' });
  const cols = { give: h('div', { class: 'items' }), get: h('div', { class: 'items' }) };
  const draw = () => {
    for (const k of ['give', 'get']) {
      cols[k].replaceChildren(...sides[k].map((id, i) => {
        const r = items[id];
        return h('div', { class: 'it' }, thumbs[id] ? h('img', { src: thumbs[id], alt: '' }) : h('div', { class: 'ph' }),
          h('b', {}, r[1] || r[0]), h('span', {}, fmt(r[3] > 0 ? r[3] : r[4] || r[2])),
          h('button', { class: 'x', onclick: () => { sides[k].splice(i, 1); draw(); } }, '✕'));
      }));
    }
    const val = (k) => sides[k].reduce((s, id) => s + (items[id][3] > 0 ? items[id][3] : items[id][4] || items[id][2] || 0), 0);
    const rap = (k) => sides[k].reduce((s, id) => s + (items[id][2] || 0), 0);
    const g = val('give'), r = val('get'), diff = r - g;
    total.replaceChildren(...[
      h('span', {}, `You give: value ${fmt(g)} · RAP ${fmt(rap('give'))}`),
      h('span', {}, `You get: value ${fmt(r)} · RAP ${fmt(rap('get'))}`),
      g || r ? h('span', { class: 'pill ' + (diff >= 0 ? 'win' : 'loss') }, `${diff >= 0 ? 'WIN +' : 'LOSS '}${fmt(diff)}${g ? ` (${((diff / g) * 100).toFixed(1)}%)` : ''}`) : null,
      sides.give.concat(sides.get).some((id) => items[id][7] === 1) ? h('span', { class: 'pill loss' }, '⚠ Contains a projected item') : null].filter(Boolean));
  };
  const search = async () => {
    const s = q.value.trim().toLowerCase();
    if (!s) return results.replaceChildren();
    const hits = entries.filter(([, r]) => (r[1] || '').toLowerCase() === s).concat(entries.filter(([, r]) => r[0].toLowerCase().includes(s) && (r[1] || '').toLowerCase() !== s)).slice(0, 12);
    await loadThumbs(hits.map(([id]) => id));
    results.replaceChildren(...hits.map(([id, r]) => h('div', { class: 'res' },
      thumbs[id] ? h('img', { src: thumbs[id], alt: '' }) : null,
      h('span', { class: 'grow' }, h('b', {}, r[0]), r[1] ? ` (${r[1]})` : '', h('small', {}, ` · value ${fmt(r[3] > 0 ? r[3] : r[4] || r[2])} · RAP ${fmt(r[2])}${r[5] >= 0 ? ' · ' + DEMAND[r[5]] : ''}`)),
      h('button', { onclick: () => { sides.give.push(id); draw(); } }, '+ Give'),
      h('button', { onclick: () => { sides.get.push(id); draw(); } }, '+ Get'))));
  };
  let tmr; q.addEventListener('input', () => { clearTimeout(tmr); tmr = setTimeout(search, 200); });
  $('sub').textContent = `${entries.length.toLocaleString()} limiteds from Rolimons. Add items to each side to compare.`;
  $('view').replaceChildren(q, results, h('div', { class: 'sides' },
    h('div', { class: 'side' }, h('div', { class: 'side-head' }, h('b', {}, 'You give')), cols.give), h('div', { class: 'arrow' }, '⇄'),
    h('div', { class: 'side' }, h('div', { class: 'side-head' }, h('b', {}, 'You get')), cols.get)), total);
  draw();
}

async function showLog() {
  const { tradeLog = [] } = await chrome.storage.local.get('tradeLog');
  $('sub').textContent = 'Trades the extension declined or cancelled automatically (Trade settings → auto-decline / outbound protection).';
  $('view').replaceChildren(tradeLog.length ? h('div', { class: 'trade-list' }, ...tradeLog.map((e) => h('div', { class: 'card' },
    h('div', { class: 'txt' }, h('b', {}, `${e.action} trade with @${e.partner}`), h('p', {}, `${new Date(e.at).toLocaleString()} · you would ${e.diff >= 0 ? 'gain' : 'lose'} ${fmt(Math.abs(e.diff))} value (${e.diffPct.toFixed(1)}%) · trade ${e.id}`)))))
    : h('div', { class: 'empty' }, 'Nothing has been declined automatically.'));
}

async function counts() {
  for (const k of ['Inbound', 'Outbound']) {
    try { $('c-' + k).textContent = (await rbx(`https://trades.roblox.com/v1/trades/${k}/count`)).count; } catch {}
  }
}

document.querySelectorAll('#tabs a').forEach((a) => a.addEventListener('click', (e) => {
  e.preventDefault();
  document.querySelectorAll('#tabs a').forEach((x) => x.classList.toggle('active', x === a));
  tab = a.dataset.tab; loadTab();
}));
$('reload').onclick = () => { summaries = {}; loadTab(); counts(); };
$('bulkDecline').onclick = () => decline([...selected]);
$('selAllLoss').onclick = () => document.querySelectorAll('.trade[data-loss="true"] input[type=checkbox]').forEach((c) => { c.checked = true; selected.add(Number(c.closest('.trade').dataset.id)); });
$('hideSerials').onchange = () => { chrome.storage.local.set({ hideSerials: $('hideSerials').checked }); if (tab !== 'calc' && tab !== 'log') loadTab(); };

(async () => {
  // Wait for trades-extra.js (loaded after this file) so tabs like #sniper exist before the first tab opens
  if (document.readyState === 'loading') await new Promise((r) => document.addEventListener('DOMContentLoaded', r, { once: true }));
  $('hideSerials').checked = !!(await chrome.storage.local.get('hideSerials')).hideSerials;
  const r = await send({ type: 'rolimons:all' });
  items = r.items || {};
  if (!r.ok) flash('Could not load Rolimons values: ' + r.error, true);
  try { me = await rbx('https://users.roblox.com/v1/users/authenticated'); } catch (e) {
    $('view').replaceChildren(h('div', { class: 'empty' }, 'Sign in to roblox.com in this browser to see your trades. The value calculator works without signing in.'));
    const calcTab = document.querySelector('[data-tab="calc"]');
    if (calcTab) { tab = 'calc'; calcTab.click(); }
    return;
  }
  $('sub').textContent = 'Signed in as @' + me.name;
  const want = location.hash.slice(1);
  const link = want && document.querySelector(`#tabs a[data-tab="${CSS.escape(want)}"]`);
  counts();
  if (link) return link.click();
  loadTab();
})();

// "Trade value calculator" setting: hide the tab when it's off
chrome.storage.sync.get('settings').then(({ settings }) => {
  if (settings && settings.tradeCalculator === false) {
    document.querySelector('[data-tab="calc"]')?.remove();
    if (tab === 'calc' && me) { tab = 'Inbound'; loadTab(); }
  }
  // Tabs for features that are switched off are hidden
  document.querySelectorAll('#tabs a[data-feature]').forEach((a) => { if (settings && settings[a.dataset.feature] === false) a.remove(); });
});
