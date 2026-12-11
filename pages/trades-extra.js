// Trade Center extra tabs: Search trades, Value history, Price alerts, Limited sniper.
// Uses the helpers from trades.js (h, $, rbx, rbxPost, fmt, flash, items, me, tabTok, loadThumbs, thumbs).
(() => {
  const local = {
    get: async (k, d) => ((await chrome.storage.local.get(k))[k] ?? d),
    set: (k, v) => chrome.storage.local.set({ [k]: v })
  };
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const needMe = () => { if (!me) { $('view').replaceChildren(h('div', { class: 'empty' }, 'Sign in to roblox.com in this browser first.')); return false; } return true; };

  // ---------- Search trades ----------
  // Index per account: { trades: { id: { id, partner, partnerName, status, created, give, get, gr, rr } }, at }
  // give/get are [assetId, name, serial] lists; filled from trade details, which never change once a trade is done.
  const KINDS = ['Completed', 'Inactive', 'Inbound', 'Outbound'];
  let indexing = false, stopIndex = false;
  async function loadIndex() { const all = await local.get('tradeIndex', {}); return all[me.id] || { trades: {}, at: 0 }; }
  async function saveIndex(idx) { const all = await local.get('tradeIndex', {}); all[me.id] = idx; await local.set('tradeIndex', all); }
  function shrinkOffer(o) { return { items: (o?.userAssets || []).map((a) => [a.assetId, a.name, a.serialNumber || null]), robux: o?.robux || 0 }; }

  async function search() {
    if (!needMe()) return;
    const tok = tabTok;
    const idx = await loadIndex();
    const input = h('input', { class: 'calc-search', placeholder: 'Player name or item name (e.g. "Valk" or "builderman")', autofocus: true });
    const status = h('div', { class: 'muted', style: 'margin:8px 0' });
    const results = h('div', { class: 'trade-list' });
    const updateBtn = h('button', {}, '↻ Update list');
    const stopBtn = h('button', { hidden: true }, 'Stop');
    const statusFilter = h('select', { class: 'calc-search', style: 'width:auto;padding:8px' }, h('option', { value: '' }, 'All trades'), ...KINDS.map((k) => h('option', { value: k }, k)));
    $('view').replaceChildren(h('div', { class: 'calc-total', style: 'margin-top:0' }, updateBtn, stopBtn, statusFilter), input, status, results);

    const count = () => Object.keys(idx.trades).length;
    const detailed = () => Object.values(idx.trades).filter((t) => t.give).length;
    const showStatus = (extra = '') => { status.textContent = `${fmt(count())} trades saved, ${fmt(detailed())} with items${idx.at ? ' · list updated ' + new Date(idx.at).toLocaleString() : ''}${extra ? ' · ' + extra : ''}`; };

    function draw() {
      const q = input.value.trim().toLowerCase();
      const st = statusFilter.value;
      let list = Object.values(idx.trades).filter((t) => !st || t.status === st);
      if (q) list = list.filter((t) => t.partnerName.toLowerCase().includes(q) || (t.partnerDisplay || '').toLowerCase().includes(q)
        || [...(t.give?.items || []), ...(t.get?.items || [])].some((it) => String(it[1] || '').toLowerCase().includes(q) || (items[it[0]]?.[1] || '').toLowerCase() === q));
      list.sort((a, b) => new Date(b.created) - new Date(a.created));
      const shown = list.slice(0, 100);
      results.replaceChildren(...shown.map(row));
      if (!list.length) results.append(h('div', { class: 'empty' }, count() ? 'No trade matches.' : 'Click "Update list" to load your trades.'));
      else if (list.length > shown.length) results.append(h('div', { class: 'muted' }, `Showing the newest 100 of ${fmt(list.length)} matches.`));
    }
    function side(o, label) {
      if (!o) return h('div', { class: 'side' }, h('div', { class: 'side-head' }, label), h('span', { class: 'muted' }, 'Items not loaded yet'));
      const val = o.items.reduce((s, it) => { const r = items[it[0]]; return s + (r ? (r[3] > 0 ? r[3] : r[2]) : 0); }, 0);
      return h('div', { class: 'side' }, h('div', { class: 'side-head' }, h('span', {}, label), h('span', {}, `value now ${fmt(val)}`)),
        h('div', { class: 'items' }, ...o.items.map((it) => h('a', { class: 'it', href: `https://www.roblox.com/catalog/${it[0]}`, target: '_blank' },
          thumbs[it[0]] ? h('img', { src: thumbs[it[0]], alt: '' }) : h('div', { class: 'ph' }), h('b', { title: it[1] }, it[1] || 'Item ' + it[0]), it[2] ? h('small', { class: 'serial' }, '#' + it[2]) : null))),
        o.robux ? h('div', { class: 'robux' }, `+ R$ ${fmt(o.robux)}`) : null);
    }
    function row(t) {
      return h('div', { class: 'trade' },
        h('div', { class: 'trade-head' }, h('a', { href: `https://www.roblox.com/users/${t.partner}/profile`, target: '_blank' }, t.partnerDisplay ? `${t.partnerDisplay} (@${t.partnerName})` : '@' + t.partnerName),
          h('span', { class: 'muted' }, ` · ${t.status} · ${new Date(t.created).toLocaleString()} · trade ${t.id}`)),
        h('div', { class: 'sides' }, side(t.give, 'You gave'), h('div', { class: 'arrow' }, '⇄'), side(t.get, 'You got')));
    }
    input.oninput = draw; statusFilter.onchange = draw;
    stopBtn.onclick = () => { stopIndex = true; };
    updateBtn.onclick = async () => {
      if (indexing) return;
      indexing = true; stopIndex = false; updateBtn.disabled = true; stopBtn.hidden = false;
      try {
        // 1) the lists (cheap: 100 trades per request)
        for (const kind of KINDS) {
          let cursor = '';
          for (let page = 0; page < 10 && !stopIndex; page++) {
            showStatus(`loading ${kind} (page ${page + 1})…`);
            const j = await rbx(`https://trades.roblox.com/v1/trades/${kind}?limit=100&sortOrder=Desc${cursor ? '&cursor=' + encodeURIComponent(cursor) : ''}`);
            let known = 0;
            for (const t of j.data || []) {
              const old = idx.trades[t.id];
              if (old && old.status === kind) known++;
              idx.trades[t.id] = { ...(old || {}), id: t.id, partner: t.user.id, partnerName: t.user.name, partnerDisplay: t.user.displayName, status: kind, created: t.created };
              if (old && old.status !== kind && (kind === 'Completed' || kind === 'Inactive')) delete idx.trades[t.id].give; // reload items for trades that changed state
            }
            if (known === (j.data || []).length && j.data?.length) break; // reached trades we already have
            if (!(cursor = j.nextPageCursor)) break;
            await sleep(400);
          }
        }
        idx.at = Date.now(); await saveIndex(idx); draw();
        // 2) items of each trade (one request per trade, slowly, saved as it goes)
        const todo = Object.values(idx.trades).filter((t) => !t.give).sort((a, b) => new Date(b.created) - new Date(a.created));
        let n = 0;
        for (const t of todo) {
          if (stopIndex || tok !== tabTok) break;
          showStatus(`loading items ${++n}/${todo.length}…`);
          try {
            const d = await rbx(`https://trades.roblox.com/v1/trades/${t.id}`);
            const mine = d.offers.find((o) => o.user.id === me.id), theirs = d.offers.find((o) => o.user.id !== me.id);
            t.give = shrinkOffer(mine); t.get = shrinkOffer(theirs);
          } catch (e) {
            if (/rate-limiting/.test(e.message)) { showStatus('Roblox asked to slow down, waiting 30 s…'); await sleep(30000); continue; }
          }
          if (n % 10 === 0) { await saveIndex(idx); draw(); }
          await sleep(350);
        }
        await saveIndex(idx);
      } catch (e) { flash(e.message, true); }
      indexing = false; updateBtn.disabled = false; stopBtn.hidden = true;
      if (tok !== tabTok) return;
      await loadThumbs(Object.values(idx.trades).flatMap((t) => [...(t.give?.items || []), ...(t.get?.items || [])].map((it) => it[0])));
      showStatus(); draw();
    };
    showStatus();
    loadThumbs(Object.values(idx.trades).slice(0, 200).flatMap((t) => [...(t.give?.items || []), ...(t.get?.items || [])].map((it) => it[0]))).then(() => { if (tok === tabTok) draw(); });
    draw();
  }

  // ---------- Value history ----------
  function chart(list) {
    const W = 860, H = 260, P = { l: 70, r: 16, t: 14, b: 30 };
    const xs = list.map((e) => e.at), ys = list.flatMap((e) => [e.value, e.rap]);
    const x0 = Math.min(...xs), x1 = Math.max(...xs), y0 = Math.min(...ys) * 0.97, y1 = Math.max(...ys) * 1.03 || 1;
    const X = (v) => P.l + (x1 === x0 ? (W - P.l - P.r) / 2 : ((v - x0) / (x1 - x0)) * (W - P.l - P.r));
    const Y = (v) => H - P.b - ((v - y0) / (y1 - y0 || 1)) * (H - P.t - P.b);
    const ns = 'http://www.w3.org/2000/svg';
    const s = (tag, a, ...kids) => { const n = document.createElementNS(ns, tag); for (const [k, v] of Object.entries(a)) n.setAttribute(k, v); n.append(...kids); return n; };
    const svg = s('svg', { viewBox: `0 0 ${W} ${H}`, style: 'width:100%;background:#16181d;border:1px solid #2d313a;border-radius:12px' });
    for (let i = 0; i <= 4; i++) {
      const v = y0 + ((y1 - y0) * i) / 4;
      svg.append(s('line', { x1: P.l, x2: W - P.r, y1: Y(v), y2: Y(v), stroke: '#2d313a' }), s('text', { x: P.l - 8, y: Y(v) + 4, fill: '#9aa0a6', 'font-size': 11, 'text-anchor': 'end' }, fmt(Math.round(v))));
    }
    const first = list[0], last = list[list.length - 1];
    svg.append(s('text', { x: P.l, y: H - 8, fill: '#9aa0a6', 'font-size': 11 }, first.d), s('text', { x: W - P.r, y: H - 8, fill: '#9aa0a6', 'font-size': 11, 'text-anchor': 'end' }, last.d));
    for (const [key, color] of [['rap', '#7cc7ff'], ['value', '#7ee2a8']]) {
      svg.append(s('polyline', { points: list.map((e) => `${X(e.at)},${Y(e[key])}`).join(' '), fill: 'none', stroke: color, 'stroke-width': 2.5, 'stroke-linejoin': 'round' }));
      for (const e of list) svg.append(s('circle', { cx: X(e.at), cy: Y(e[key]), r: list.length > 60 ? 2 : 4, fill: color }, s('title', {}, `${e.d} · ${key === 'rap' ? 'RAP' : 'Value'} ${fmt(e[key])} · ${e.count} items`)));
    }
    return svg;
  }
  async function history() {
    if (!needMe()) return;
    const tok = tabTok;
    const all = await local.get('valueHistory', {});
    const list = all[me.id] || [];
    const rec = h('button', {}, '📸 Record now');
    rec.onclick = async () => {
      rec.disabled = true; rec.textContent = 'Counting your limiteds…';
      const r = await new Promise((res) => chrome.runtime.sendMessage({ type: 'valuehist:record' }, (x) => res(x || { ok: false, error: chrome.runtime.lastError?.message })));
      if (!r.ok) { flash('Could not record: ' + r.error, true); rec.disabled = false; rec.textContent = '📸 Record now'; return; }
      if (tok === tabTok) history();
    };
    const parts = [h('div', { class: 'calc-total', style: 'margin-top:0' }, rec, h('span', { class: 'muted' }, 'A point is saved automatically once a day while the browser is open (value = Rolimons value, or RAP for items without one).'))];
    if (!list.length) parts.push(h('div', { class: 'empty' }, 'No history yet. Click "Record now" for the first point.'));
    else {
      const last = list[list.length - 1];
      const back = (days) => { const t = Date.now() - days * 86400e3; return [...list].reverse().find((e) => e.at <= t) || null; };
      const change = (e) => { if (!e) return h('span', { class: 'muted' }, '—'); const d = last.value - e.value; return h('span', { class: 'pill ' + (d >= 0 ? 'win' : 'loss') }, `${d >= 0 ? '+' : ''}${fmt(d)} (${e.value ? ((d / e.value) * 100).toFixed(1) : 0}%)`); };
      parts.push(
        h('div', { class: 'calc-total' }, h('span', {}, `Value ${fmt(last.value)}`), h('span', { style: 'color:#7cc7ff' }, `RAP ${fmt(last.rap)}`), h('span', { class: 'muted' }, `${last.count} limiteds · ${new Date(last.at).toLocaleString()}`)),
        h('div', { class: 'calc-total' }, h('span', {}, '1 day: '), change(back(1)), h('span', {}, '7 days: '), change(back(7)), h('span', {}, '30 days: '), change(back(30))),
        list.length > 1 ? chart(list) : h('div', { class: 'muted', style: 'margin:10px 0' }, 'The graph appears once there are two days of data.'),
        h('div', { class: 'calc-total', style: 'gap:18px' }, h('span', { style: 'color:#7ee2a8' }, '● Value'), h('span', { style: 'color:#7cc7ff' }, '● RAP')),
        h('div', { class: 'calc-results' }, ...[...list].reverse().slice(0, 30).map((e) => h('div', { class: 'res' }, h('span', { class: 'grow' }, e.d), h('span', {}, `Value ${fmt(e.value)}`), h('small', {}, `RAP ${fmt(e.rap)} · ${e.count} items`)))));
    }
    $('view').replaceChildren(...parts);
  }

  // ---------- Price alerts ----------
  const METRIC = { price: 'Lowest price', rap: 'RAP', value: 'Rolimons value' };
  function parseItem(text) {
    text = String(text || '').trim();
    if (/^\d+$/.test(text)) return { id: Number(text), kind: 'asset' };
    const m = /\/(catalog|bundles|marketplace\/asset)\/(\d+)/i.exec(text);
    return m ? { id: Number(m[2]), kind: m[1].toLowerCase() === 'bundles' ? 'bundle' : 'asset' } : null;
  }
  async function alerts() {
    const tok = tabTok;
    const list = await local.get('priceAlerts', []);
    const itemIn = h('input', { class: 'calc-search', style: 'flex:2', placeholder: 'Item link or ID' });
    const metric = h('select', { class: 'calc-search', style: 'width:auto' }, ...Object.entries(METRIC).map(([k, v]) => h('option', { value: k }, v)));
    const op = h('select', { class: 'calc-search', style: 'width:auto' }, h('option', { value: 'below' }, 'goes below'), h('option', { value: 'above' }, 'goes above'));
    const target = h('input', { class: 'calc-search', style: 'width:140px', type: 'number', min: 1, placeholder: 'Robux' });
    const add = h('button', { type: 'submit' }, 'Add alert');
    const form = h('form', { class: 'calc-total', style: 'margin-top:0;flex-wrap:nowrap' }, itemIn, metric, op, target, add);
    form.onsubmit = async (e) => {
      e.preventDefault();
      const it = parseItem(itemIn.value), t = Number(target.value);
      if (!it) return flash('Paste an item link (roblox.com/catalog/…) or an item ID.', true);
      if (!(t > 0)) return flash('Type the Robux amount for the alert.', true);
      if (metric.value !== 'price' && (it.kind === 'bundle' || !items[it.id])) return flash('RAP and Rolimons value alerts only work for limited items listed on Rolimons. Use "Lowest price" for this item.', true);
      let name = items[it.id]?.[0];
      if (!name) {
        try { name = (await rbxPost('https://catalog.roblox.com/v1/catalog/items/details', { items: [{ itemType: it.kind === 'bundle' ? 'Bundle' : 'Asset', id: it.id }] })).data?.[0]?.name; } catch {}
      }
      const cur = await local.get('priceAlerts', []);
      if (cur.length >= 100) return flash('You can have up to 100 alerts.', true);
      cur.push({ id: crypto.randomUUID(), itemId: it.id, kind: it.kind, name: name || 'Item ' + it.id, metric: metric.value, op: op.value, target: t, armed: true, addedAt: Date.now() });
      await local.set('priceAlerts', cur);
      flash('Alert added. It is checked every 10 minutes.');
      alerts();
    };
    const check = h('button', {}, '↻ Check now');
    check.onclick = async () => {
      check.disabled = true; check.textContent = 'Checking…';
      const r = await new Promise((res) => chrome.runtime.sendMessage({ type: 'alerts:check' }, (x) => res(x || { ok: false, error: chrome.runtime.lastError?.message })));
      if (!r.ok) flash(r.error, true); else flash(`Checked ${r.checked} alert(s)${r.fired ? `, ${r.fired} went off` : ''}.`);
      if (tok === tabTok) alerts();
    };
    const rows = list.map((al) => {
      const status = al.armed === false ? h('span', { class: 'pill win' }, `went off ${al.firedAt ? new Date(al.firedAt).toLocaleString() : ''}`) : h('span', { class: 'muted' }, 'watching');
      const del = h('button', {}, 'Remove');
      del.onclick = async () => { await local.set('priceAlerts', (await local.get('priceAlerts', [])).filter((x) => x.id !== al.id)); alerts(); };
      return h('div', { class: 'res' },
        thumbs[al.itemId] ? h('img', { src: thumbs[al.itemId], alt: '' }) : h('img', { alt: '' }),
        h('div', { class: 'grow' }, h('a', { href: `https://www.roblox.com/${al.kind === 'bundle' ? 'bundles' : 'catalog'}/${al.itemId}`, target: '_blank', style: 'color:#7cc7ff' }, al.name), h('br'),
          h('small', {}, `${METRIC[al.metric]} ${al.op} R$ ${fmt(al.target)} · now ${al.lastValue ? 'R$ ' + fmt(al.lastValue) : 'not checked yet'}`)),
        status, del);
    });
    $('view').replaceChildren(form,
      h('div', { class: 'calc-total' }, check, h('span', { class: 'muted' }, 'Desktop notification when the condition becomes true. It goes off again only after the price moves back and crosses again. You can also add alerts with the 🔔 button on item pages.')),
      h('div', { class: 'calc-results' }, ...(rows.length ? rows : [h('div', { class: 'empty' }, 'No alerts yet.')])));
    loadThumbs(list.filter((x) => x.kind !== 'bundle').map((x) => x.itemId)).then(() => { if (tok === tabTok && list.length) document.querySelectorAll('.res img').forEach((img, i) => { const id = list[i]?.itemId; if (thumbs[id]) img.src = thumbs[id]; }); });
  }

  // ---------- Limited sniper (the Limited Detector) ----------
  // Same detector and settings as the options page. It watches prices and notifies you; it never buys.
  const send = (msg) => new Promise((res) => chrome.runtime.sendMessage(msg, (x) => res(x || { ok: false, error: chrome.runtime.lastError?.message })));
  const LD_KEYS = ['limitedDetector', 'ldInterval', 'ldIntervalUnit', 'ldMinValue', 'ldMaxPrice', 'ldExtraRules', 'ldWorth', 'ldSticky', 'ldRepeatMins'];
  const ago = (t) => { const s = Math.round((Date.now() - t) / 1000); return s < 60 ? s + ' s ago' : s < 3600 ? Math.round(s / 60) + ' min ago' : s < 86400 ? Math.round(s / 3600) + ' h ago' : new Date(t).toLocaleString(); };
  let sniperWatch = null;
  const AB_WARNING = [
    'Auto Buy spends your Robux automatically, with no confirmation and no second look.',
    'It can waste your Robux. Values can be wrong or pushed up on purpose, prices can crash right after you buy, and a purchase cannot be undone or refunded.',
    'Roblox may treat automated buying as against its rules and act on your account.',
    'You use it entirely at your own risk. Roblox All-in-One and its makers take no responsibility for any purchase, any Robux lost, or anything that happens to your account because of this feature.'
  ];
  async function autoBuySection(tok) {
    const box = h('div', { class: 'ab-box' });
    const draw = async () => {
      if (tok !== tabTok) return;
      const { ldAutoBuy: ab = {}, ldBuys = [] } = await chrome.storage.local.get(['ldAutoBuy', 'ldBuys']);
      const on = ab.on === true && !!ab.acceptedAt;
      const DAY = 24 * 3600e3;
      const spent = ldBuys.filter((b) => Date.now() - b.at < DAY && (b.ok || b.unknown)).reduce((n, b) => n + b.price, 0);
      const limit = (k, label) => {
        const i = h('input', { class: 'calc-search', type: 'number', min: 1, value: ab[k] || '', style: 'width:150px' });
        i.onchange = async () => {
          const v = Math.floor(Number(i.value));
          if (!(v > 0)) { i.value = ab[k] || ''; return flash('Type an amount above 0.', true); }
          const cur = (await chrome.storage.local.get('ldAutoBuy')).ldAutoBuy || {};
          await chrome.storage.local.set({ ldAutoBuy: { ...cur, [k]: v } });
          flash(label + ' saved.');
        };
        return h('label', { class: 'sn-field' }, h('span', {}, label), i);
      };
      const offBtn = h('button', { class: 'sn-power on' }, '■ Turn off Auto Buy');
      offBtn.onclick = async () => { const cur = (await chrome.storage.local.get('ldAutoBuy')).ldAutoBuy || {}; await chrome.storage.local.set({ ldAutoBuy: { ...cur, on: false } }); flash('Auto Buy is off. Nothing will be bought.'); };
      const onBtn = h('button', { class: 'ab-arm' }, '🛒 Turn on Auto Buy…');
      onBtn.onclick = () => autoBuyDialog(ab);
      const rows = ldBuys.slice(0, 30).map((b) => h('div', { class: 'res' },
        h('span', { class: 'pill ' + (b.ok ? 'win' : 'loss') }, b.ok ? 'Bought' : b.unknown ? 'Unknown' : 'Not bought'),
        h('div', { class: 'grow' }, h('a', { href: `https://www.roblox.com/catalog/${b.id}`, target: '_blank', style: 'color:#7cc7ff' }, b.name), h('br'),
          h('small', {}, `R$ ${fmt(b.price)} · worth R$ ${fmt(b.worth)}${b.serial ? ' · #' + b.serial : ''} · ${ago(b.at)}${b.error ? ' · ' + b.error : ''}`))));
      box.replaceChildren(...[
        h('div', { class: 'ab-head' }, h('b', {}, '🛒 Auto Buy'), h('span', { class: on ? 'ab-state on' : 'ab-state' }, on ? `ON · buys as @${ab.userName}` : 'OFF')),
        h('div', { class: 'ab-warn' }, h('b', {}, '⚠ Warning: this can waste your Robux.'), ' ', AB_WARNING.slice(1).join(' ').replace(/^It can waste your Robux\. /, '')),
        on ? h('div', { class: 'sn-grid', style: 'margin-top:10px' },
          limit('maxPrice', 'Most it may pay for one item (R$)'),
          limit('daily', 'Most it may spend in 24 hours (R$)'),
          h('div', { class: 'sn-field' }, h('span', {}, 'Spent in the last 24 hours'), h('b', { style: 'color:#e8eaed;font-size:15px' }, `R$ ${fmt(spent)} of R$ ${fmt(ab.daily)}`))) : null,
        h('div', { class: 'muted', style: 'margin:10px 0' }, on
          ? 'While the sniper runs, it buys the cheapest listing of a deal that matches your rules above and these limits. One copy per item per 24 hours, at most 3 tries per check, and only on the account shown. You get a notification for every purchase.'
          : 'Off. The sniper only notifies you. Turning Auto Buy on asks you to accept the risk and set spending limits first.'),
        h('div', { class: 'calc-total', style: 'margin-top:0' }, on ? offBtn : onBtn),
        ldBuys.length ? h('div', { class: 'calc-total' }, h('b', {}, 'Auto Buy log'), (() => { const c = h('button', {}, 'Clear log'); c.onclick = async () => { if (confirm('Clear the Auto Buy log? Purchases in the last 24 hours still count toward the daily limit.')) { const keep = ldBuys.filter((b) => Date.now() - b.at < DAY && (b.ok || b.unknown)); await chrome.storage.local.set({ ldBuys: keep }); } }; return c; })()) : null,
        ldBuys.length ? h('div', { class: 'calc-results' }, ...rows) : null].filter(Boolean));
    };
    await draw();
    return { box, draw };
  }
  async function autoBuyDialog(ab) {
    let me;
    try { me = await rbx('https://users.roblox.com/v1/users/authenticated'); } catch { return flash('Sign in to roblox.com in this browser first. Auto Buy buys only on the account signed in now.', true); }
    const agree = h('input', { type: 'checkbox' });
    const maxIn = h('input', { class: 'calc-search', type: 'number', min: 1, value: ab.maxPrice || '', placeholder: 'e.g. 500', style: 'width:160px' });
    const dayIn = h('input', { class: 'calc-search', type: 'number', min: 1, value: ab.daily || '', placeholder: 'e.g. 1000', style: 'width:160px' });
    const ok = h('button', { class: 'ab-arm', disabled: true }, 'I accept the risk, turn on Auto Buy');
    const cancel = h('button', {}, 'Cancel');
    const check = () => { ok.disabled = !(agree.checked && Number(maxIn.value) > 0 && Number(dayIn.value) > 0); };
    agree.onchange = maxIn.oninput = dayIn.oninput = check;
    const dlg = h('dialog', { class: 'ab-dialog' },
      h('h3', {}, '⚠ Turn on Auto Buy?'),
      ...AB_WARNING.map((t) => h('p', {}, t)),
      h('p', {}, h('b', {}, `It will buy as @${me.name}`), ' and stops if you switch to another account.'),
      h('div', { class: 'sn-grid' },
        h('label', { class: 'sn-field' }, h('span', {}, 'Most it may pay for one item (R$)'), maxIn),
        h('label', { class: 'sn-field' }, h('span', {}, 'Most it may spend in 24 hours (R$)'), dayIn)),
      h('label', { class: 'ab-agree' }, agree, ' I understand that Robux spent by Auto Buy can be wasted and cannot be refunded, and that the extension takes no responsibility for it.'),
      h('div', { class: 'calc-total' }, ok, cancel));
    document.body.append(dlg);
    cancel.onclick = () => { dlg.close(); dlg.remove(); };
    dlg.addEventListener('cancel', () => dlg.remove());
    ok.onclick = async () => {
      if (ok.disabled) return;
      await chrome.storage.local.set({ ldAutoBuy: { on: true, acceptedAt: Date.now(), userId: me.id, userName: me.name, maxPrice: Math.floor(Number(maxIn.value)), daily: Math.floor(Number(dayIn.value)) } });
      dlg.close(); dlg.remove();
      flash('Auto Buy is on. It buys only while the sniper is running.');
    };
    dlg.showModal();
  }
  // ---------- Premium lock: the Sniper is paid, per Roblox account ----------
  // Shown instead of the Sniper until the account signed in has paid. Checks again every few seconds after Unlock
  // is clicked and whenever this window gets focus, so it opens by itself once the payment goes through.
  // Ask the background first; if it can't answer (an old background after an update, or any error),
  // this page asks Roblox who is signed in and the Premium server itself.
  async function premStatus(force) {
    const r = await send({ type: 'premium:status', force: !!force });
    if (r.ok && r.uid) return r;
    const server = self.RAIO_FEATURES?.PREMIUM?.server;
    if (!server) return r.ok ? r : { ok: true, unlocked: true, free: true };
    try {
      const meR = await fetch('https://users.roblox.com/v1/users/authenticated', { credentials: 'include' });
      if (meR.status === 401) return { ok: true, unlocked: false, uid: null, error: 'signed-out' };
      const me = await meR.json();
      if (!me?.id) throw new Error('Roblox did not say who is signed in');
      const st = await (await fetch(`${server}/api/status?uid=${me.id}`)).json();
      return { ok: true, unlocked: !!st.premium, uid: me.id, name: me.name, reason: st.reason, price: st.price, currency: st.currency };
    } catch (e) {
      return r.ok ? r : { ok: false, unlocked: false, uid: null, error: 'Could not check the Premium server: ' + e.message };
    }
  }
  async function sniperLock(tok, st) {
    const money = st.price ? new Intl.NumberFormat('en-US', { style: 'currency', currency: st.currency || 'USD' }).format(Number(st.price)) : '';
    const note = h('p', { class: 'muted' });
    const unlock = h('button', { class: 'ab-arm' }, `🔓 Unlock the Sniper${money ? ' · ' + money : ''}`);
    const again = h('button', {}, '↻ I paid, check again');
    let waitUntil = 0;
    const recheck = async (quiet) => {
      if (tok !== tabTok) return;
      again.disabled = true;
      const r = await premStatus(true);
      again.disabled = false;
      if (tok !== tabTok) return;
      if (r.unlocked) { cleanup(); flash('✓ The Sniper is unlocked. Thank you!'); return sniper(); }
      if (!quiet) flash(r.error ? r.error : r.uid ? `No payment found yet for @${r.name}.` : 'Sign in to roblox.com in this browser first.', true);
    };
    const onFocus = () => recheck(true);
    const poll = setInterval(() => { if (tok !== tabTok) return cleanup(); if (Date.now() < waitUntil) recheck(true); }, 5000);
    const cleanup = () => { clearInterval(poll); window.removeEventListener('focus', onFocus); };
    window.addEventListener('focus', onFocus);
    // Opens the payment page in a new tab straight from here, for the account signed in
    unlock.onclick = async () => {
      const server = self.RAIO_FEATURES?.PREMIUM?.server;
      if (!server) return flash('Payments are not set up.', true);
      await chrome.tabs.create({ url: `${server}/buy${st.uid ? '?uid=' + st.uid : ''}` });
      waitUntil = Date.now() + 20 * 60e3;
      note.textContent = 'Finish the payment in the new tab. This page unlocks by itself when it goes through.';
    };
    again.onclick = () => recheck(false);
    const signedOut = !st.uid;
    $('view').replaceChildren(h('div', { class: 'ab-box', style: 'max-width:620px' },
      h('div', { class: 'ab-head' }, h('b', {}, '🎯 Sniper · Premium'), h('span', { class: 'ab-state' }, '🔒 LOCKED')),
      h('p', {}, 'The Sniper watches expensive limiteds and alerts you the moment one is listed far below its worth, with optional Auto Buy. It is the one paid feature of Roblox All-in-One: everything else stays free.'),
      signedOut
        ? h('p', {}, h('b', {}, 'Sign in to roblox.com in this browser first.'), ' The Sniper unlocks for the Roblox account you are signed in to.')
        : h('p', {}, money ? `One payment of ${money}, ` : 'One payment, ', 'for good, for ', h('b', {}, '@' + st.name), '. Pay with PayPal, a debit or credit card, Google Pay or Apple Pay. Switching to another Roblox account locks it again until that account is unlocked too.'),
      st.error && st.error !== 'signed-out' ? h('p', { class: 'muted' }, '⚠ ' + st.error) : null,
      h('div', { class: 'calc-total', style: 'margin-top:0' }, signedOut ? null : unlock, again),
      note));
  }
  async function sniper() {
    const tok = tabTok;
    const prem = await premStatus();
    if (tok !== tabTok) return;
    if (!prem.unlocked) return sniperLock(tok, prem);
    const F = self.RAIO_FEATURES;
    const row = (k) => F.LIVE.find((f) => f[0] === k);
    let cfg = await F.loadSettings();
    const patch = async (p) => {
      const r = await send({ type: 'settings:patch', patch: p });
      if (!r.ok) return flash('Not saved: ' + (r.error || 'unknown error'), true);
      cfg = { ...cfg, ...p };
    };
    // ---- settings ----
    const num = (k, w = 130) => {
      const o = row(k)[6] || {};
      const i = h('input', { class: 'calc-search', type: 'number', min: o.min, max: o.max, value: cfg[k], style: `width:${w}px` });
      i.onchange = () => {
        let v = Number(i.value); if (!(v > 0)) { i.value = cfg[k]; return; }
        v = Math.min(o.max ?? v, Math.max(o.min ?? v, v));
        if (k === 'ldInterval' && cfg.ldIntervalUnit !== 'minutes') v = Math.max(5, v); // 5 seconds is the fastest it runs
        i.value = v; patch({ [k]: v });
      };
      return i;
    };
    const sel = (k) => {
      const o = row(k)[6] || {};
      const s2 = h('select', { class: 'calc-search', style: 'width:auto' }, ...o.options.map(([v, l]) => h('option', { value: v, selected: cfg[k] === v ? '' : null }, l)));
      s2.onchange = () => patch({ [k]: s2.value });
      return s2;
    };
    const rules = h('input', { class: 'calc-search', value: cfg.ldExtraRules || '', maxlength: 500, placeholder: 'Optional, e.g. 1M:5000, 250K:1000' });
    rules.onchange = () => patch({ ldExtraRules: rules.value.trim() });
    const sticky = h('input', { type: 'checkbox', checked: cfg.ldSticky !== false ? '' : null });
    sticky.onchange = () => patch({ ldSticky: sticky.checked });
    const field = (label, ...kids) => h('label', { class: 'sn-field' }, h('span', {}, label), h('div', { class: 'sn-in' }, ...kids));
    const power = h('button', { class: 'sn-power' });
    const drawPower = () => { const on = cfg.limitedDetector === true; power.textContent = on ? '■ Stop sniper' : '▶ Start sniper'; power.classList.toggle('on', on); };
    power.onclick = async () => { await patch({ limitedDetector: cfg.limitedDetector !== true }); drawPower(); flash(cfg.limitedDetector ? 'Sniper started. You get a desktop notification when a deal shows up.' : 'Sniper stopped.'); drawStatus(); };
    drawPower();
    const checkBtn = h('button', {}, '↻ Check now');
    const testBtn = h('button', {}, '🔔 Test alert');
    const clearBtn = h('button', {}, 'Clear list');
    const status = h('div', { class: 'sn-status' });
    const list = h('div', { class: 'calc-results' });
    checkBtn.onclick = async () => {
      checkBtn.disabled = true; checkBtn.textContent = 'Checking…';
      const r = await send({ type: 'detector:check' });
      checkBtn.disabled = false; checkBtn.textContent = '↻ Check now';
      if (tok !== tabTok) return;
      r.ok ? flash(`Checked ${fmt(r.watched)} items in ${fmt(r.ms)} ms. ${r.matches ? r.matches + ' deal(s) found.' : 'No deals right now.'}`) : flash(r.error || 'Check failed', true);
      drawStatus(); drawList();
    };
    testBtn.onclick = () => send({ type: 'detector:test' });
    clearBtn.onclick = async () => { if (!confirm('Clear the list of deals found?')) return; await chrome.storage.local.set({ ldHits: [] }); drawList(); };

    async function drawStatus() {
      const { ldStatus: st = {} } = await chrome.storage.local.get('ldStatus');
      if (tok !== tabTok) return;
      const on = cfg.limitedDetector === true, mins = cfg.ldIntervalUnit === 'minutes';
      const every = (mins ? cfg.ldInterval ?? 30 : Math.max(5, cfg.ldInterval ?? 30)) + (mins ? ' min' : ' s');
      status.replaceChildren(
        h('b', { class: on ? 'sn-on' : 'sn-off' }, on ? `● Running · checks every ${every}` : '○ Stopped'),
        h('span', { class: 'muted' }, st.at ? (st.error ? `⚠ ${st.error} (${ago(st.at)})` : `Last check ${ago(st.at)}: ${fmt(st.watched)} items watched, ${fmt(st.priced)} with a listing, ${fmt(st.ms)} ms. ${st.matches ? st.matches + ' deal(s) right now.' : 'No deals right now.'}`) : 'No check yet. Start it, or click Check now.'));
    }
    async function drawList() {
      const { ldHits = [] } = await chrome.storage.local.get('ldHits');
      if (tok !== tabTok) return;
      const rowsOut = ldHits.map((x) => {
        const off = x.worth > 0 ? Math.floor((1 - x.price / x.worth) * 100) : 0; // floor: 99.8% shows as 99%, never 100%
        return h('div', { class: 'res', 'data-id': x.id },
          h('img', { src: thumbs[x.id] || null, alt: '' }),
          h('div', { class: 'grow' }, h('a', { href: `https://www.roblox.com/catalog/${x.id}`, target: '_blank', style: 'color:#7cc7ff' }, x.name), h('br'),
            h('small', {}, `Listed for R$ ${fmt(x.price)} · worth R$ ${fmt(x.worth)} · found ${ago(x.at)}`)),
          off > 0 ? h('span', { class: 'pill win' }, off + '% under worth') : null,
          h('a', { class: 'filebtn', href: `https://www.roblox.com/catalog/${x.id}`, target: '_blank' }, 'Open item'));
      });
      list.replaceChildren(...(rowsOut.length ? rowsOut : [h('div', { class: 'empty' }, 'No deals found yet. Deals show up here and as desktop notifications.')]));
      const need = ldHits.map((x) => x.id).filter((id) => !thumbs[id]);
      if (need.length) loadThumbs(need).then(() => { if (tok === tabTok) list.querySelectorAll('.res[data-id]').forEach((r) => { const src = thumbs[r.dataset.id]; if (src) r.querySelector('img').src = src; }); });
    }

    const ab = await autoBuySection(tok);
    if (tok !== tabTok) return;
    $('view').replaceChildren(
      h('div', { class: 'sn-top' }, power, checkBtn, testBtn, status),
      h('div', { class: 'sn-grid' },
        field('Check every', num('ldInterval', 90), sel('ldIntervalUnit')),
        field('Item worth at least (R$)', num('ldMinValue', 160)),
        field('Selling for at most (R$)', num('ldMaxPrice', 160)),
        field('Worth is measured by', sel('ldWorth')),
        field('Repeat the same alert after (min)', num('ldRepeatMins', 90)),
        field('Keep alerts on screen', sticky),
        h('label', { class: 'sn-field sn-wide' }, h('span', {}, 'More rules (worth:price, comma separated)'), rules)),
      h('div', { class: 'muted', style: 'margin:10px 0' }, 'It watches limiteds worth at least the amount above and notifies you the moment one is listed at or below your price. It only notifies you, unless you turn on Auto Buy below. Fastest check: every 5 seconds. It runs while the browser is open.'),
      h('div', { class: 'calc-total' }, h('b', {}, 'Deals found'), clearBtn),
      list,
      ab.box);
    drawStatus(); drawList();
    // Live: refresh when the detector writes a new check or deal
    if (sniperWatch) chrome.storage.onChanged.removeListener(sniperWatch);
    sniperWatch = (ch, area) => {
      if (tok !== tabTok) { chrome.storage.onChanged.removeListener(sniperWatch); sniperWatch = null; return; }
      if (area === 'local' && ch.ldStatus) drawStatus();
      if (area === 'local' && ch.ldHits) drawList();
      if (area === 'local' && (ch.ldAutoBuy || ch.ldBuys)) ab.draw();
      if ((area === 'sync' && ch.settings) || (area === 'local' && ch.settingsLocal)) F.loadSettings().then((c) => { cfg = c; drawPower(); drawStatus(); });
    };
    chrome.storage.onChanged.addListener(sniperWatch);
    const tick = setInterval(() => (tok === tabTok ? drawStatus() : clearInterval(tick)), 5000); // keeps "x s ago" fresh
  }

  self.RAIO_TRADE_EXTRA = { search, history, alerts, sniper };
})();
