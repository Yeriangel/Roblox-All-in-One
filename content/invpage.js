// Inventory & Favorites pages (roblox.com/users/{id}/inventory, /users/{id}/favorites, /users/inventory):
// a 🔢 Count button and a search box for the open category. Both read the whole category through the same
// Roblox APIs the page itself uses, so search covers every page, not only the 30 items on screen.
(() => {
  const RAIO = self.RAIO;
  if (!RAIO) return;
  const { el } = RAIO;

  const slug = (s) => String(s || '').trim().toLowerCase().replace(/&/g, 'and').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
  const enc = encodeURIComponent;
  const getJson = async (url) => {
    const r = await fetch(url, { credentials: 'include' });
    if (r.status === 429) throw new Error('Roblox is limiting requests. Wait a minute and try again.');
    if (r.status === 401 || r.status === 403) throw new Error('Roblox did not allow this list (private, or you need to be signed in).');
    if (!r.ok) throw new Error('HTTP ' + r.status);
    return r.json();
  };
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));

  // Which page is this?
  function pageInfo() {
    const m = /^\/users\/(?:(\d+)\/)?(inventory|favorites)\/?$/i.exec(location.pathname);
    if (!m) return null;
    const userId = Number(m[1]) || RAIO.myUserId();
    return userId ? { userId, kind: m[2].toLowerCase() } : null;
  }

  // Roblox's category list for this page (same request the page makes)
  const catCache = new Map();
  function categories(p) {
    const key = p.kind + p.userId;
    if (!catCache.has(key)) {
      const url = `https://inventory.roblox.com/v1/users/${p.userId}/categories${p.kind === 'favorites' ? '/favorites' : ''}`;
      const pr = getJson(url).then((j) => j.categories || []);
      pr.catch(() => catCache.delete(key));
      catCache.set(key, pr);
    }
    return catCache.get(key);
  }

  // The open category: from the hash (#!/accessories/head), falling back to the breadcrumb text
  async function currentItem(p) {
    const cats = await categories(p);
    const [catSlug, subSlug] = location.hash.replace(/^#!?\/?/, '').split('/').map((x) => x.toLowerCase());
    const crumbs = [...document.querySelectorAll('.breadcrumb-container li span')].map((s) => s.textContent.trim()).filter(Boolean);
    let cat = catSlug && cats.find((c) => slug(c.name) === catSlug || slug(c.displayName) === catSlug || slug(c.categoryType) === catSlug || c.items.some((i) => slug(i.name) === catSlug && c.items.length === 1));
    if (!cat && crumbs[0]) cat = cats.find((c) => c.displayName === crumbs[0] || c.name === crumbs[0] || c.items.some((i) => i.displayName === crumbs[0]));
    if (!cat) return null;
    const item = (subSlug && cat.items.find((i) => slug(i.name) === subSlug || slug(i.displayName) === subSlug))
      || (crumbs[1] && cat.items.find((i) => i.displayName === crumbs[1] || i.name === crumbs[1]))
      || cat.items[0];
    return item ? { cat, item, label: cat.items.length > 1 ? `${cat.displayName} › ${item.displayName}` : item.displayName } : null;
  }

  // Load every item in a category. Returns [{ id, name, kind, url, creator, price }]
  const listCache = new Map();
  function loadAll(p, item, onProgress) {
    const key = `${p.kind}:${p.userId}:${item.type}:${item.id}`;
    if (listCache.has(key)) return listCache.get(key);
    const pr = (async () => {
      const out = [];
      const u = p.userId, t = item.id;
      let cursor = '', guard = 0;
      const push = (rows) => { out.push(...rows); onProgress?.(out.length); };
      const asset = (id, name, creator, price) => ({ id, name, kind: 'asset', url: `https://www.roblox.com/catalog/${id}`, creator, price });
      do {
        let j, next = null;
        if (item.type === 'Bundle') {
          j = await getJson(p.kind === 'favorites'
            ? `https://catalog.roblox.com/v1/favorites/users/${u}/favorites/${t}/bundles?limit=100&cursor=${enc(cursor)}`
            : `https://catalog.roblox.com/v1/users/${u}/bundles/${t}?limit=100&sortOrder=Desc&cursor=${enc(cursor)}`);
          push((j.data || []).map((b) => ({ id: b.id, name: b.name, kind: 'bundle', url: `https://www.roblox.com/bundles/${b.id}`, creator: b.creator?.name ?? b.creatorName, price: b.product?.priceInRobux ?? b.price })));
          next = j.nextPageCursor;
        } else if (p.kind === 'favorites') {
          j = await getJson(`https://catalog.roblox.com/v1/favorites/users/${u}/favorites/${t}/assets?limit=100&cursor=${enc(cursor)}`);
          push((j.data || []).map((a) => asset(a.id, a.name, a.creatorName, a.isOffSale ? null : a.lowestPrice ?? a.price)));
          next = j.nextPageCursor;
        } else if (t === 21) {
          j = await getJson(`https://badges.roblox.com/v1/users/${u}/badges?limit=100&sortOrder=Desc&cursor=${enc(cursor)}`);
          push((j.data || []).map((b) => ({ id: b.id, name: b.displayName || b.name, kind: 'badge', url: `https://www.roblox.com/badges/${b.id}`, creator: b.awarder?.name })));
          next = j.nextPageCursor;
        } else if (t === 34) {
          j = await getJson(`https://apis.roblox.com/game-passes/v1/users/${u}/game-passes?count=100&exclusiveStartId=${enc(cursor)}`);
          const rows = j.gamePasses || [];
          push(rows.map((g) => ({ id: g.gamePassId, name: g.name, kind: 'pass', url: `https://www.roblox.com/game-pass/${g.gamePassId}`, creator: g.creator?.name, price: g.isForSale ? g.price : null })));
          next = rows.length === 100 ? String(rows[rows.length - 1].gamePassId) : null;
        } else if (t === 9) {
          j = await getJson(`https://inventory.roblox.com/v1/users/${u}/places/inventory?itemsPerPage=100&cursor=${enc(cursor)}&placesTab=Created`);
          push((j.data || []).map((g) => ({ id: g.placeId, name: g.name, kind: 'place', url: `https://www.roblox.com/games/${g.placeId}`, creator: g.creator?.name, price: g.priceInRobux })));
          next = j.nextPageCursor;
        } else {
          j = await getJson(`https://inventory.roblox.com/v2/users/${u}/inventory/${t}?limit=100&sortOrder=Desc&cursor=${enc(cursor)}`);
          push((j.data || []).map((a) => ({ ...asset(a.assetId, a.assetName), serial: a.serialNumber })));
          next = j.nextPageCursor;
        }
        cursor = next || '';
        if (cursor) await wait(150);
      } while (cursor && ++guard < 500);
      return out;
    })();
    pr.catch(() => listCache.delete(key));
    listCache.set(key, pr);
    return pr;
  }

  // Thumbnails for result cards, 100 at a time
  async function thumbs(rows) {
    const out = {};
    const groups = { asset: [], place: [], bundle: [], badge: [], pass: [] };
    rows.forEach((r) => groups[r.kind]?.push(r.id));
    const urlFor = {
      asset: (ids) => `https://thumbnails.roblox.com/v1/assets?assetIds=${ids}&size=150x150&format=Webp`,
      place: (ids) => `https://thumbnails.roblox.com/v1/assets?assetIds=${ids}&size=150x150&format=Webp`,
      bundle: (ids) => `https://thumbnails.roblox.com/v1/bundles/thumbnails?bundleIds=${ids}&size=150x150&format=Webp`,
      badge: (ids) => `https://thumbnails.roblox.com/v1/badges/icons?badgeIds=${ids}&size=150x150&format=Webp`,
      pass: (ids) => `https://thumbnails.roblox.com/v1/game-passes?gamePassIds=${ids}&size=150x150&format=Png`
    };
    await Promise.all(Object.entries(groups).flatMap(([k, ids]) => {
      const chunks = [];
      for (let i = 0; i < ids.length; i += 100) chunks.push(ids.slice(i, i + 100));
      return chunks.map((c) => getJson(urlFor[k](c.join(','))).then((j) => (j.data || []).forEach((x) => { out[k + x.targetId] = x.imageUrl; })).catch(() => {}));
    }));
    return out;
  }

  // ---- toolbar ----
  let state = { key: '', query: '' };
  function card(r, img) {
    const price = r.price === 0 ? 'Free' : r.price === null && r.kind === 'asset' ? 'Off Sale' : '';
    return el('li', { class: 'list-item item-card raio-inv-card' },
      el('div', { class: 'item-card-container' },
        el('a', { href: r.url, class: 'item-card-link' },
          el('div', { class: 'item-card-thumb-container' }, el('span', { class: 'item-card-thumb' }, el('span', { class: 'thumbnail-2d-container' }, img ? el('img', { src: img, alt: '' }) : ''))),
          el('div', { class: 'item-card-name', title: r.name }, el('span', {}, r.name))),
        r.creator ? el('div', { class: 'text-overflow item-card-label' }, el('span', {}, 'By '), el('span', { class: 'text-link' }, r.creator)) : '',
        el('div', { class: 'text-overflow item-card-price' },
          r.price > 0 ? el('span', { class: 'text-robux-tile' }, 'R$ ' + RAIO.fmt(r.price)) : el('span', { class: 'text-label font-caption-body' }, price),
          r.serial ? el('span', { class: 'raio-ip-serial' }, ' #' + r.serial) : '')));
  }

  function showRoblox(on) {
    const grid = document.getElementById('assetsItems');
    const pager = document.querySelector('.current-items .pager-holder, .pager-holder');
    if (grid) grid.style.display = on ? '' : 'none';
    if (pager) pager.style.display = on ? '' : 'none';
    if (on) document.querySelector('.raio-ip-results')?.remove();
  }

  async function runSearch(bar) {
    const q = state.query.trim().toLowerCase();
    const status = bar.querySelector('.raio-ip-status');
    if (!q) { showRoblox(true); status.textContent = ''; return; }
    const p = pageInfo();
    const cur = p && await currentItem(p);
    if (!cur) { status.textContent = 'Could not tell which category is open.'; return; }
    const myQuery = state.query;
    status.textContent = 'Loading…';
    let all;
    try { all = await loadAll(p, cur.item, (n) => { if (state.query === myQuery) status.textContent = `Loading… ${RAIO.fmt(n)}`; }); }
    catch (e) { status.textContent = e.message; return; }
    if (state.query !== myQuery) return; // the user kept typing
    // Inventory rows carry no creator: fetch it for every row once (kept on the rows), so creator names match too
    const noCreator = all.filter((r) => r.kind === 'asset' && r.creator === undefined);
    let creatorsMissing = 0;
    for (let i = 0; i < noCreator.length; i += 100) {
      if (state.query !== myQuery) return;
      status.textContent = `Reading creators ${RAIO.fmt(i)} / ${RAIO.fmt(noCreator.length)} (only the first time)…`;
      const chunk = noCreator.slice(i, i + 100);
      let j = null;
      for (let tries = 0; tries < 3 && !j; tries++) {
        try { j = await RAIO.post('https://catalog.roblox.com/v1/catalog/items/details', { items: chunk.map((r) => ({ itemType: 'Asset', id: r.id })) }); }
        catch { await new Promise((res) => setTimeout(res, 1500 * (tries + 1))); }
      }
      if (!j) { creatorsMissing += chunk.length; continue; }
      const d = Object.fromEntries((j.data || []).map((x) => [x.id, x]));
      for (const r of chunk) {
        const x = d[r.id];
        r.creator = x ? x.creatorName || '' : '';
        if (x) r.price = x.isOffSale || x.priceStatus === 'Off Sale' ? null : x.lowestPrice ?? x.price;
      }
      if (i + 100 < noCreator.length) await new Promise((res) => setTimeout(res, 150));
    }
    if (state.query !== myQuery) return;
    const words = q.split(/\s+/).filter(Boolean);
    const hits = all.filter((r) => { const t = (r.name + ' ' + (r.creator || '')).toLowerCase(); return words.every((w) => t.includes(w)); });
    const shown = hits.slice(0, 240);
    status.textContent = `${RAIO.fmt(hits.length)} of ${RAIO.fmt(all.length)} match${hits.length > 240 ? ' · showing the first 240' : ''}`
      + (creatorsMissing ? ` · creators of ${RAIO.fmt(creatorsMissing)} items could not be read (Roblox asked to slow down), search again to retry` : '');
    showRoblox(false);
    const box = el('ul', { class: 'hlist item-cards item-cards-embed raio-ip-results' },
      ...(shown.length ? shown.map((r) => card(r)) : [el('li', { class: 'raio-ip-empty' }, `Nothing in ${cur.label} matches "${state.query.trim()}".`)]));
    const grid = document.getElementById('assetsItems');
    document.querySelector('.raio-ip-results')?.remove();
    (grid ? grid.after(box) : bar.after(box));
    // Fill in pictures, and creator + price for inventory items (the inventory list has neither)
    const pics = await thumbs(shown);
    if (state.query !== myQuery || !box.isConnected) return;
    const need = shown.filter((r) => r.kind === 'asset' && r.creator === undefined).slice(0, 120);
    let details = {};
    if (need.length) {
      try { details = Object.fromEntries(((await RAIO.post('https://catalog.roblox.com/v1/catalog/items/details', { items: need.map((r) => ({ itemType: 'Asset', id: r.id })) })).data || []).map((d) => [d.id, d])); } catch {}
      for (const r of need) { const d = details[r.id]; if (d) { r.creator = d.creatorName; r.price = d.isOffSale || d.priceStatus === 'Off Sale' ? null : d.lowestPrice ?? d.price; } }
    }
    if (state.query !== myQuery || !box.isConnected) return;
    box.replaceChildren(...(shown.length ? shown.map((r) => card(r, pics[r.kind + r.id])) : [...box.children]));
  }

  function toolbar() {
    if (!RAIO.on('inventoryTools')) return;
    const p = pageInfo();
    if (!p) return;
    const title = document.querySelector('.current-items .assets-explorer-title') || document.querySelector('.assets-explorer-title');
    if (!title) return;
    const header = title.parentElement;
    // A new category: clear the old count, search and results
    const key = location.hash;
    let bar = header.querySelector(':scope > .raio-ip-bar');
    if (bar && state.key !== key) {
      state = { key, query: '' };
      bar.querySelector('input').value = '';
      const c = bar.querySelector('.raio-ip-count'); c.textContent = '🔢 Count'; delete c.dataset.done;
      bar.querySelector('.raio-ip-status').textContent = '';
      showRoblox(true);
    }
    if (bar) return;
    state = { key, query: '' };
    let timer;
    const input = el('input', { type: 'search', class: 'raio-ip-search', placeholder: 'Search this category…', 'aria-label': 'Search this category',
      oninput: () => { clearTimeout(timer); state.query = input.value; timer = setTimeout(() => runSearch(bar), 300); },
      onkeydown: (e) => { if (e.key === 'Escape') { input.value = ''; state.query = ''; runSearch(bar); } } });
    const count = el('button', { type: 'button', class: 'raio-ip-count', title: 'Count every item in this category (all pages)', onclick: async () => {
      const pi = pageInfo(); const cur = pi && await currentItem(pi);
      if (!cur) return RAIO.toast('Could not tell which category is open.');
      count.disabled = true;
      const cacheKey = `${pi.kind}:${pi.userId}:${cur.item.type}:${cur.item.id}`;
      if (count.dataset.done === cacheKey) listCache.delete(cacheKey); // clicking again counts fresh
      try {
        const all = await loadAll(pi, cur.item, (n) => { count.textContent = `Counting… ${RAIO.fmt(n)}`; });
        count.textContent = `🔢 ${RAIO.fmt(all.length)} item${all.length === 1 ? '' : 's'}`;
        count.title = `${cur.label}: ${all.length} items. Click to count again.`;
        count.dataset.done = cacheKey;
      } catch (e) { count.textContent = '🔢 Count'; RAIO.toast(e.message); }
      finally { count.disabled = false; }
    } }, '🔢 Count');
    bar = el('div', { class: 'raio-ip-bar' }, count,
      el('label', { class: 'raio-ip-searchwrap' }, el('span', { class: 'raio-ip-glass' }, '🔍'), input),
      el('span', { class: 'raio-ip-status' }));
    title.after(bar);
  }

  const run = (() => { let t; return () => { clearTimeout(t); t = setTimeout(toolbar, 250); }; })();
  RAIO.ready.then(() => {
    if (!/^\/users\/(\d+\/)?(inventory|favorites)/i.test(location.pathname)) return;
    new MutationObserver(run).observe(document.body, { childList: true, subtree: true });
    addEventListener('hashchange', run);
    run();
  });
  RAIO.onRoute(run);
})();
