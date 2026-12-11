// General website tweaks: hide ads, hide chat, exact Robux, Robux to cash, fast user search.
(function () {
  const RAIO = window.RAIO;
  const { el } = RAIO;

  const applyClasses = () => {
    document.documentElement.classList.toggle('raio-hide-ads', RAIO.on('hideAds'));
    document.documentElement.classList.toggle('raio-hide-chat', RAIO.on('hideChat'));
  };
  RAIO.ready.then(applyClasses);
  RAIO.onSettings(applyClasses);

  // ---- exact Robux + cash estimate in the top bar ----
  let robux = null;
  async function robuxTick() {
    if (document.hidden) return; // no work in background tabs
    const node = document.querySelector('#nav-robux-amount');
    if (!RAIO.on('exactRobux') && !RAIO.on('robuxToCash')) {
      // Options turned off: put Roblox's own text back
      if (node?.dataset.raio && node.dataset.raioOrig) { node.textContent = node.dataset.raioOrig; delete node.dataset.raio; node.removeAttribute('title'); }
      return;
    }
    const me = RAIO.myUserId();
    if (!me || !node) return;
    if (robux == null) {
      try { robux = (await RAIO.fetchJson(`https://economy.roblox.com/v1/users/${me}/currency`, { cache: false })).robux; } catch { return; }
    }
    const rate = Number(RAIO.settings.robuxRate) || 0.0038;
    // remember Roblox's own text so the cash suffix is added once, not on every tick
    if (!node.dataset.raioOrig || !node.textContent.startsWith(node.dataset.raioOrig)) node.dataset.raioOrig = node.textContent.replace(/ \(~\$.*\)$/, '');
    const want = (RAIO.on('exactRobux') ? robux.toLocaleString() : node.dataset.raioOrig) + (RAIO.on('robuxToCash') ? ` (~$${(robux * rate).toFixed(2)})` : '');
    if (RAIO.on('exactRobux') || RAIO.on('robuxToCash')) {
      if (!node.dataset.raio || node.textContent !== want) { node.textContent = want; node.dataset.raio = '1'; }
      node.title = `${robux.toLocaleString()} Robux ≈ $${(robux * rate).toFixed(2)} at $${rate} per Robux`;
    }
  }
  RAIO.ready.then(() => { robuxTick(); setInterval(robuxTick, 2000); setInterval(() => { robux = null; }, 60000); });

  // ---- Live Rolimons values on Roblox's own trades page ----
  // Reads the open trade's two sides from the page, values every item with fresh Rolimons data
  // (at most a minute old) and recalculates whenever another trade is opened.
  function tradeStats() {
    if (!RAIO.on('tradePageValues') || window.__raioTradeObs) return;
    let busy = false, lastKey = '';
    const offers = () => {
      let boxes = [...document.querySelectorAll('.trade-list-detail-offer, .trades-list-detail-offer, [class*="trade-detail-offer"]')];
      if (boxes.length < 2) {
        boxes = [...document.querySelectorAll('h3, h4, .text-label, [class*="offer-header"]')]
          .filter((h) => /you will (give|receive)|you gave|you received|your offer|their offer/i.test(h.textContent))
          .map((h) => h.closest('[class*="offer"]') || h.parentElement);
      }
      return boxes.slice(0, 2).map((b) => {
        const head = (b.querySelector('h3, h4, [class*="header"], .text-label') || b).textContent;
        const ids = [...b.querySelectorAll('a[href*="/catalog/"], a[href*="/bundles/"]')].map((a) => Number(/\/(?:catalog|bundles)\/(\d+)/.exec(a.href)?.[1])).filter(Boolean);
        const rbx = /Robux(?: Offered)?[^\d]{0,20}([\d,]+)/i.exec(b.innerText)?.[1] || b.querySelector('.robux-line-value, [class*="robux"]')?.textContent.replace(/[^\d]/g, '') || '0';
        return { box: b, give: /give|gave|your offer/i.test(head), ids, robux: Number(String(rbx).replace(/,/g, '')) || 0 };
      });
    };
    const run = async (force) => {
      const os = offers();
      if (os.length < 2 || !os.some((o) => o.ids.length)) return;
      const key = JSON.stringify(os.map((o) => [o.ids, o.robux]));
      if (busy || (!force && key === lastKey && document.querySelector('.raio-trade-live'))) return;
      busy = true; lastKey = key;
      try {
        const res = await RAIO.bg({ type: 'rolimons:items', ids: [...new Set(os.flatMap((o) => o.ids))], fresh: true });
        const roli = res.items || {};
        const val = (id) => { const r = roli[id]; return r ? (r[3] > 0 ? r[3] : r[2]) : 0; };
        const side = (o) => ({
          value: o.ids.reduce((a, id) => a + val(id), 0) + Math.round(o.robux * (o.give ? 1 : 0.7)),
          rap: o.ids.reduce((a, id) => a + (roli[id]?.[2] || 0), 0),
          projected: o.ids.some((id) => roli[id]?.[7] === 1),
          unknown: o.ids.filter((id) => !roli[id]).length
        });
        const give = os.find((o) => o.give) || os[0], get = os.find((o) => o !== give);
        const g = side(give), r = side(get);
        const diff = r.value - g.value, pct = g.value ? (diff / g.value) * 100 : 0;
        // value tag on every item card
        for (const o of os) for (const a of o.box.querySelectorAll('a[href*="/catalog/"]')) {
          const id = Number(/\/catalog\/(\d+)/.exec(a.href)?.[1]);
          const card = a.closest('.item-card-container, .item-card, li') || a;
          card.querySelector('.raio-trade-tag')?.remove();
          if (roli[id]) card.append(el('div', { class: 'raio-trade-tag' }, `${roli[id][3] > 0 ? 'Value ' + RAIO.fmt(roli[id][3]) : 'RAP ' + RAIO.fmt(roli[id][2])}${roli[id][7] === 1 ? ' · ⚠ projected' : ''}`));
        }
        document.querySelectorAll('.raio-trade-live').forEach((n) => n.remove());
        const cls = diff > 0 ? 'raio-tag-green' : diff < 0 ? 'raio-tag-red' : '';
        const stat = (k, v) => el('span', { class: 'raio-stat' }, el('small', {}, k), el('b', {}, v));
        const bar = el('div', { class: 'raio-trade-live raio-game-strip' },
          el('span', { class: 'raio-tag ' + cls }, diff === 0 ? 'Even trade' : `${diff > 0 ? 'WIN' : 'LOSS'} ${diff > 0 ? '+' : ''}${RAIO.fmt(diff)} (${pct > 0 ? '+' : ''}${pct.toFixed(1)}%)`),
          stat('You give (value)', RAIO.fmt(g.value)), stat('You get (value)', RAIO.fmt(r.value)),
          stat('RAP give / get', `${RAIO.fmt(g.rap)} / ${RAIO.fmt(r.rap)}`),
          r.projected ? el('span', { class: 'raio-tag raio-tag-red' }, '⚠ You receive a projected item') : null,
          g.unknown + r.unknown ? el('span', { class: 'raio-small raio-muted' }, `${g.unknown + r.unknown} item(s) not on Rolimons`) : null,
          el('span', { class: 'raio-small raio-muted' }, `Rolimons values from ${new Date(res.at).toLocaleTimeString()} · received Robux counted at 70%`),
          el('button', { class: 'raio-btn raio-btn-ghost raio-btn-xs', type: 'button', onclick: () => run(true) }, '↻'));
        give.box.parentElement.prepend(bar);
      } catch {} finally { busy = false; }
    };
    let t;
    window.__raioTradeObs = new MutationObserver(() => { if (!/^\/trades/i.test(location.pathname)) return; clearTimeout(t); t = setTimeout(() => run(false), 400); });
    window.__raioTradeObs.observe(document.body, { childList: true, subtree: true });
    setInterval(() => { if (/^\/trades/i.test(location.pathname) && document.visibilityState === 'visible') run(true); }, 60000);
    run(false);
  }
  RAIO.tradeStats = tradeStats;
  RAIO.onRoute((loc) => { if (/^\/trades/i.test(loc.pathname)) tradeStats(); });

  // ---- Trade Center button on roblox.com/trades ----
  RAIO.onRoute(async (loc) => {
    if (!/^\/trades/i.test(loc.pathname) || !RAIO.on('tradePageLink') || !RAIO.on('tradeCenter') || document.querySelector('.raio-tradecenter')) return;
    const host = await RAIO.waitFor('.trades-container, #trades-container, h1, #content');
    if (!host || document.querySelector('.raio-tradecenter')) return;
    const b = el('button', { class: 'raio-btn raio-tradecenter', type: 'button', style: 'margin:10px 0', onclick: () => RAIO.bg({ type: 'openPage', page: 'pages/trades.html' }) }, '◆ Open Trade Center (values, win/loss, bulk decline)');
    host.tagName === 'H1' ? host.after(b) : host.prepend(b);
  });

  // ---- fast user search (Ctrl+K) ----
  // Ctrl+K: users, limiteds (by name or Rolimons acronym, e.g. "DC") and experiences in one box
  let roliItems = null;
  const loadRoli = () => (roliItems ||= RAIO.bg({ type: 'rolimons:all' }).then((r) => {
    if (!r?.ok || !r.items) { roliItems = null; return {}; } // try again next time
    return r.items;
  }).catch(() => { roliItems = null; return {}; }));
  function openSearch() {
    if (document.querySelector('.raio-search')) return;
    const input = el('input', { class: 'raio-input raio-search-input', placeholder: 'Search players, limiteds (name or acronym like "DC") and experiences…', autocomplete: 'off' });
    const results = el('div', { class: 'raio-search-results' });
    const wrap = el('div', { class: 'raio-modal raio-search' }, el('div', { class: 'raio-search-box' }, input, results,
      el('div', { class: 'raio-small raio-muted' }, 'Enter opens the selected result (or the exact username) · ↑↓ to pick · 🔎 finds a player\'s server · Esc closes')));
    wrap.addEventListener('click', (e) => { if (e.target === wrap) wrap.remove(); });
    document.body.append(wrap);
    input.focus();
    loadRoli();
    let timer, sel = -1, token = 0;
    const open = (id) => { location.href = `https://www.roblox.com/users/${id}/profile`; };
    const head = (t) => el('div', { class: 'raio-search-head' }, t);
    const userRow = (u) => el('a', { class: 'raio-search-row', href: `https://www.roblox.com/users/${u.id}/profile` },
      el('b', {}, u.displayName), el('span', { class: 'raio-muted' }, ' @' + u.name), u.hasVerifiedBadge ? el('span', { class: 'raio-tag raio-tag-blue' }, 'Verified') : null,
      RAIO.finder && RAIO.on('serverFinder') ? el('span', { class: 'raio-search-act', title: 'Find their server', onclick: (e) => { e.preventDefault(); e.stopPropagation(); wrap.remove(); RAIO.finder.open(String(u.id)); } }, '🔎') : null);
    const itemRow = ([id, r]) => el('a', { class: 'raio-search-row', href: `https://www.roblox.com/catalog/${id}` },
      el('b', {}, r[0]), r[1] ? el('span', { class: 'raio-tag raio-tag-gold' }, r[1]) : null,
      el('span', { class: 'raio-muted' }, ` · ${r[3] > 0 ? 'Value ' + RAIO.fmt(r[3]) : 'RAP ' + RAIO.fmt(r[2])}`));
    const gameRow = (g) => el('a', { class: 'raio-search-row', href: `https://www.roblox.com${g.canonicalUrlPath || '/games/' + g.rootPlaceId}` },
      el('b', {}, g.name), el('span', { class: 'raio-muted' }, ` · ${RAIO.fmt(g.playerCount || 0)} playing${g.creatorName ? ' · by ' + g.creatorName : ''}`));
    input.addEventListener('input', () => {
      clearTimeout(timer);
      const q = input.value.trim();
      if (q.length < 2) return results.replaceChildren();
      const my = ++token;
      timer = setTimeout(async () => {
        const ql = q.toLowerCase();
        const [exact, search, items, games] = await Promise.all([
          q.length >= 3 ? RAIO.post('https://users.roblox.com/v1/usernames/users', { usernames: [q], excludeBannedUsers: false }).catch(() => ({ data: [] })) : { data: [] },
          q.length >= 3 ? RAIO.fetchJson(`https://users.roblox.com/v1/users/search?keyword=${encodeURIComponent(q)}&limit=10`).catch(() => ({ data: [] })) : { data: [] },
          loadRoli(),
          q.length >= 3 ? RAIO.fetchJson(`https://apis.roblox.com/search-api/omni-search?searchQuery=${encodeURIComponent(q)}&pageType=all&sessionId=${crypto.randomUUID()}`).catch(() => ({ searchResults: [] })) : { searchResults: [] }
        ]);
        if (my !== token) return; // a newer search started
        const seen = new Set();
        const users = [...exact.data, ...search.data].filter((u) => !seen.has(u.id) && seen.add(u.id)).slice(0, 6);
        const lim = Object.entries(items || {})
          .map(([id, r]) => [id, r, (r[1] || '').toLowerCase() === ql ? 3 : r[0].toLowerCase() === ql ? 3 : r[0].toLowerCase().startsWith(ql) ? 2 : r[0].toLowerCase().includes(ql) ? 1 : 0])
          .filter((x) => x[2]).sort((a, b) => b[2] - a[2] || Math.max(b[1][3], b[1][2]) - Math.max(a[1][3], a[1][2])).slice(0, 5);
        const gs = (games.searchResults || []).filter((g) => g.contentGroupType === 'Game').flatMap((g) => g.contents).filter((g) => !g.isSponsored).slice(0, 4);
        sel = -1;
        results.replaceChildren(...[
          users.length ? head('Players') : null, ...users.map(userRow),
          lim.length ? head('Limiteds') : null, ...lim.map(itemRow),
          gs.length ? head('Experiences') : null, ...gs.map(gameRow)].filter(Boolean));
        if (!results.childElementCount) results.append(el('div', { class: 'raio-muted raio-small' }, 'No results.'));
      }, 300);
    });
    input.addEventListener('keydown', async (e) => {
      const rows = [...results.querySelectorAll('.raio-search-row')];
      if (e.key === 'Escape') wrap.remove();
      else if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
        e.preventDefault();
        sel = Math.max(0, Math.min(rows.length - 1, sel + (e.key === 'ArrowDown' ? 1 : -1)));
        rows.forEach((r, i) => r.classList.toggle('raio-sel', i === sel));
        rows[sel]?.scrollIntoView({ block: 'nearest' });
      } else if (e.key === 'Enter') {
        if (sel >= 0 && rows[sel]) return rows[sel].click();
        const r = await RAIO.post('https://users.roblox.com/v1/usernames/users', { usernames: [input.value.trim()], excludeBannedUsers: false }).catch(() => null);
        if (r?.data?.[0]) open(r.data[0].id); else if (rows[0]) rows[0].click(); else RAIO.toast('Nothing found');
      }
    });
  }
  document.addEventListener('keydown', (e) => {
    if (RAIO.on('fastUserSearch') && (e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') { e.preventDefault(); openSearch(); }
  });
})();
