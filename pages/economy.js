// Robux & Economy dashboard: totals per time frame, spending by experience and by month, transaction list with filters + CSV.
const $ = (id) => document.getElementById(id);
const fmt = (n) => Number(n || 0).toLocaleString();
let me = null, rate = 0.0038, txCache = {};

async function rbx(url) {
  const r = await fetch(url, { credentials: 'include' });
  if (r.status === 401) throw new Error('Sign in to roblox.com in this browser first.');
  if (r.status === 429) throw new Error('Roblox is rate-limiting. Try again in a minute.');
  if (!r.ok) throw new Error('HTTP ' + r.status);
  return r.json();
}
function h(tag, attrs = {}, ...kids) {
  const n = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) if (k === 'class') n.className = v; else if (k === 'style') n.style.cssText = v; else n.setAttribute(k, v);
  n.append(...kids.flat().filter((k) => k != null && k !== false));
  return n;
}

async function totals(tf) {
  $('stats').replaceChildren(h('div', { class: 'sub' }, 'Loading…'));
  const [t, cur] = await Promise.all([
    rbx(`https://economy.roblox.com/v2/users/${me.id}/transaction-totals?timeFrame=${tf}&transactionType=summary`),
    rbx(`https://economy.roblox.com/v1/users/${me.id}/currency`).catch(() => ({ robux: null }))
  ]);
  const earned = (t.salesTotal || 0) + (t.affiliateSalesTotal || 0) + (t.groupPayoutsTotal || 0) + (t.premiumPayoutsTotal || 0) + (t.tradeSystemEarningsTotal || 0) + (t.premiumStipendsTotal || 0);
  const spent = Math.abs(t.purchasesTotal || 0) + Math.abs(t.tradeSystemCostsTotal || 0) + Math.abs(t.adSpendTotal || 0);
  const card = (k, v, money = true) => h('div', { class: 'stat' }, h('small', {}, k), h('b', {}, v == null ? '—' : 'R$ ' + fmt(v)), money && v ? h('i', {}, `≈ $${(Math.abs(v) * rate).toFixed(2)}`) : null);
  $('stats').replaceChildren(
    card('Current balance', cur.robux),
    card('Pending Robux', t.pendingRobuxTotal),
    card('Total earned', earned), card('Total spent', spent),
    card('Purchases', Math.abs(t.purchasesTotal || 0)), card('Sales', t.salesTotal),
    card('Robux bought', t.currencyPurchasesTotal), card('Premium stipends', t.premiumStipendsTotal),
    card('Community payouts', t.groupPayoutsTotal), card('Commissions (affiliate)', t.affiliateSalesTotal),
    card('Trade Robux earned', t.tradeSystemEarningsTotal), card('Trade Robux spent', Math.abs(t.tradeSystemCostsTotal || 0)),
    card('Ad spend', Math.abs(t.adSpendTotal || 0)), card('DevEx', Math.abs(t.developerExchangeTotal || 0)));
  $('sub').textContent = `Signed in as @${me.name} · cash estimates use $${rate} per Robux (change it in settings → General)`;
}

// Caches the request itself, so two parts of the page asking at once share one download.
function transactions(type) {
  return (txCache[type] ||= loadTransactions(type, 1000).catch((e) => { delete txCache[type]; throw e; }));
}
async function loadTransactions(type, max) {
  const out = [];
  let cursor = '';
  while (out.length < max) {
    const j = await rbx(`https://economy.roblox.com/v2/users/${me.id}/transactions?limit=100&transactionType=${type}${cursor ? '&cursor=' + encodeURIComponent(cursor) : ''}`);
    out.push(...j.data);
    cursor = j.nextPageCursor;
    if (!cursor) break;
    await new Promise((r) => setTimeout(r, 400));
  }
  return out;
}

function bars(box, entries) {
  const max = Math.max(1, ...entries.map((e) => e[1]));
  box.replaceChildren(...(entries.length ? entries.map(([k, v]) => h('div', { class: 'bar' }, h('span', { title: k }, k), h('div', { class: 'track' }, h('div', { class: 'fill', style: `width:${(v / max) * 100}%` })), h('span', {}, 'R$ ' + fmt(v))))
    : [h('div', { class: 'sub' }, 'No purchases found.')]));
}

async function spending() {
  try {
    const p = await transactions('Purchase');
    const byGame = {}, byMonth = {};
    for (const t of p) {
      const amt = Math.abs(t.currency?.amount || 0);
      const key = t.details?.place?.name ? '🎮 ' + t.details.place.name : t.agent?.name ? '👤 ' + t.agent.name : 'Other';
      byGame[key] = (byGame[key] || 0) + amt;
      const m = t.created.slice(0, 7);
      byMonth[m] = (byMonth[m] || 0) + amt;
    }
    bars($('byGame'), Object.entries(byGame).sort((a, b) => b[1] - a[1]).slice(0, 15));
    bars($('byMonth'), Object.entries(byMonth).sort((a, b) => b[0].localeCompare(a[0])).slice(0, 18));
  } catch (e) { $('byGame').textContent = 'Could not load purchases: ' + e.message; }
}

let shown = [];
async function table() {
  $('rows').replaceChildren(h('tr', {}, h('td', { colspan: 5 }, 'Loading…')));
  try {
    const list = await transactions($('type').value, 500);
    const q = $('filter').value.trim().toLowerCase(), min = Number($('minAmt').value) || 0;
    shown = list.filter((t) => Math.abs(t.currency?.amount || 0) >= min && (!q || [t.details?.name, t.agent?.name, t.details?.place?.name].join(' ').toLowerCase().includes(q)));
    $('rows').replaceChildren(...shown.slice(0, 300).map((t) => h('tr', {},
      h('td', {}, new Date(t.created).toLocaleString()),
      h('td', {}, t.details?.name || t.details?.type || '—'),
      h('td', {}, t.agent?.name || '—'),
      h('td', {}, t.details?.place?.name || ''),
      h('td', { class: t.isPending ? 'pend' : '' }, (t.currency?.amount > 0 ? '+' : '') + fmt(t.currency?.amount) + (t.isPending ? ' (pending)' : '')))));
    if (!shown.length) $('rows').replaceChildren(h('tr', {}, h('td', { colspan: 5 }, 'No transactions match.')));
  } catch (e) { $('rows').replaceChildren(h('tr', {}, h('td', { colspan: 5 }, 'Could not load: ' + e.message))); }
}

document.querySelectorAll('#tabs a').forEach((a) => a.addEventListener('click', (e) => {
  e.preventDefault();
  document.querySelectorAll('#tabs a').forEach((x) => x.classList.toggle('active', x === a));
  totals(a.dataset.tf).catch((err) => { $('stats').textContent = err.message; });
}));
$('type').onchange = table;
let tm; $('filter').oninput = () => { clearTimeout(tm); tm = setTimeout(table, 250); };
$('minAmt').oninput = $('filter').oninput;
$('csv').onclick = () => {
  const esc = (s) => { let v = String(s ?? ''); if (/^[=+\-@\t\r]/.test(v)) v = "'" + v; return `"${v.replace(/"/g, '""')}"`; }; // ' stops spreadsheet formulas
  const csv = ['date,item,agent,experience,robux,pending', ...shown.map((t) => [t.created, t.details?.name, t.agent?.name, t.details?.place?.name, t.currency?.amount, t.isPending].map(esc).join(','))].join('\n');
  const a = h('a', { href: URL.createObjectURL(new Blob([csv], { type: 'text/csv' })), download: `roblox-${$('type').value.toLowerCase()}.csv` });
  a.click();
};

(async () => {
  const { settings } = await chrome.storage.sync.get('settings');
  rate = Number({ ...self.RAIO_FEATURES.DEFAULTS, ...(settings || {}) }.robuxRate) || 0.0038;
  try { me = await rbx('https://users.roblox.com/v1/users/authenticated'); } catch (e) { $('sub').textContent = e.message; return; }
  totals('Month').catch((e) => { $('stats').textContent = e.message; });
  spending();
  table();
})();
