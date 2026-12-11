// Profile inventory browser: a Roblox-style inventory (category sidebar + item grid) at the bottom of any profile.
(function () {
  const RAIO = window.RAIO;
  const { el } = RAIO;

  // Category tree. `types` are Roblox asset type names for inventory.roblox.com/v2/users/{id}/inventory?assetTypes=
  const CATS = [
    { name: 'Accessories', kids: [
      { name: 'All accessories', types: ['Hat', 'HairAccessory', 'FaceAccessory', 'NeckAccessory', 'ShoulderAccessory', 'FrontAccessory', 'BackAccessory', 'WaistAccessory'] },
      { name: 'Head', types: ['Hat'] }, { name: 'Face', types: ['FaceAccessory'] }, { name: 'Neck', types: ['NeckAccessory'] },
      { name: 'Shoulder', types: ['ShoulderAccessory'] }, { name: 'Front', types: ['FrontAccessory'] }, { name: 'Back', types: ['BackAccessory'] },
      { name: 'Waist', types: ['WaistAccessory'] }, { name: 'Gear', types: ['Gear'] }] },
    { name: 'Animations', types: ['Animation'] },
    { name: 'Audio', types: ['Audio'] },
    { name: 'Avatar Animations', kids: [
      { name: 'All', types: ['ClimbAnimation', 'FallAnimation', 'IdleAnimation', 'JumpAnimation', 'RunAnimation', 'SwimAnimation', 'WalkAnimation'] },
      { name: 'Climb', types: ['ClimbAnimation'] }, { name: 'Fall', types: ['FallAnimation'] }, { name: 'Idle', types: ['IdleAnimation'] },
      { name: 'Jump', types: ['JumpAnimation'] }, { name: 'Run', types: ['RunAnimation'] }, { name: 'Swim', types: ['SwimAnimation'] },
      { name: 'Walk', types: ['WalkAnimation'] }, { name: 'Mood', types: ['MoodAnimation'] }] },
    { name: 'Badges', special: 'badges' },
    { name: 'Bottoms', kids: [
      { name: 'All bottoms', types: ['PantsAccessory', 'ShortsAccessory', 'DressSkirtAccessory'] },
      { name: 'Pants', types: ['PantsAccessory'] }, { name: 'Shorts', types: ['ShortsAccessory'] }, { name: 'Dresses & skirts', types: ['DressSkirtAccessory'] }] },
    { name: 'Bundles', special: 'bundles' },
    { name: 'Classic Clothing', kids: [
      { name: 'All classic', types: ['TShirt', 'Shirt', 'Pants'] },
      { name: 'T-Shirts', types: ['TShirt'] }, { name: 'Shirts', types: ['Shirt'] }, { name: 'Pants', types: ['Pants'] }] },
    { name: 'Decals', types: ['Decal'] },
    { name: 'Emotes', types: ['EmoteAnimation'] },
    { name: 'Hair', types: ['HairAccessory'] },
    { name: 'Heads', types: ['DynamicHead', 'Head', 'EyebrowAccessory', 'EyelashAccessory'] },
    { name: 'Makeup', kids: [
      { name: 'All makeup', types: ['FaceMakeup', 'LipMakeup', 'EyeMakeup'] },
      { name: 'Face', types: ['FaceMakeup'] }, { name: 'Lips', types: ['LipMakeup'] }, { name: 'Eyes', types: ['EyeMakeup'] }] },
    { name: 'Meshes', types: ['MeshPart'] },
    { name: 'Models & Packages', types: ['Model', 'Package'] },
    { name: 'Passes', special: 'passes' },
    { name: 'Places', special: 'places' },
    { name: 'Plugins', types: ['Plugin'] },
    { name: 'Shoes', types: ['LeftShoeAccessory', 'RightShoeAccessory'] },
    { name: 'Tops', kids: [
      { name: 'All tops', types: ['TShirtAccessory', 'ShirtAccessory', 'JacketAccessory', 'SweaterAccessory'] },
      { name: 'T-Shirts', types: ['TShirtAccessory'] }, { name: 'Shirts', types: ['ShirtAccessory'] },
      { name: 'Jackets', types: ['JacketAccessory'] }, { name: 'Sweaters', types: ['SweaterAccessory'] }] },
    { name: 'Video', types: ['Video'] }
  ];

  const enc = encodeURIComponent;
  const getJson = async (url, tries = 0) => {
    const r = await fetch(url, { credentials: 'include' });
    if (r.status === 429 && tries < 4) { await new Promise((s) => setTimeout(s, 2000 * 2 ** tries)); return getJson(url, tries + 1); }
    if (!r.ok) { const e = new Error('HTTP ' + r.status); e.status = r.status; throw e; }
    return r.json();
  };

  // Loads one page (up to 100) for a set of asset types. If Roblox rejects a type name, retries per type and skips bad ones.
  async function assetPage(userId, types, cursor) {
    const url = (t, c) => `https://inventory.roblox.com/v2/users/${userId}/inventory?assetTypes=${t.join(',')}&limit=100&sortOrder=Desc${c ? '&cursor=' + enc(c) : ''}`;
    try {
      const j = await getJson(url(types, cursor));
      return { items: j.data.map((d) => ({ id: d.assetId, name: d.name, type: d.assetType, created: d.created, kind: 'Asset' })), cursor: j.nextPageCursor };
    } catch (e) {
      if (e.status !== 400 || types.length === 1 || cursor) throw e;
      const ok = [];
      for (const t of types) { try { await getJson(url([t]).replace('limit=100', 'limit=10')); ok.push(t); } catch {} }
      if (!ok.length) return { items: [], cursor: null };
      return assetPage(userId, ok, null);
    }
  }

  async function specialPage(userId, kind, cursor) {
    if (kind === 'bundles') {
      const j = await getJson(`https://catalog.roblox.com/v1/users/${userId}/bundles?limit=100&sortOrder=Desc${cursor ? '&cursor=' + enc(cursor) : ''}`);
      return { items: j.data.map((b) => ({ id: b.id, name: b.name, type: b.bundleType, kind: 'Bundle', creator: b.creator?.name })), cursor: j.nextPageCursor };
    }
    if (kind === 'passes') {
      const j = await getJson(`https://apis.roblox.com/game-passes/v1/users/${userId}/game-passes?count=100${cursor ? '&exclusiveStartId=' + cursor : ''}`);
      const list = j.gamePasses || [];
      return { items: list.map((p) => ({ id: p.gamePassId, name: p.name, kind: 'GamePass', creator: p.creator?.name, price: p.price })), cursor: list.length === 100 ? list[list.length - 1].gamePassId : null };
    }
    if (kind === 'places') {
      const j = await getJson(`https://games.roblox.com/v2/users/${userId}/games?accessFilter=2&limit=50&sortOrder=Desc${cursor ? '&cursor=' + enc(cursor) : ''}`);
      return { items: j.data.map((g) => ({ id: g.rootPlace?.id, universeId: g.id, name: g.name, kind: 'Place', visits: g.placeVisits })), cursor: j.nextPageCursor };
    }
    if (kind === 'badges') {
      try {
        const j = await getJson(`https://badges.roblox.com/v1/users/${userId}/badges?limit=100&sortOrder=Desc${cursor ? '&cursor=' + enc(cursor) : ''}`);
        return { items: j.data.map((b) => ({ id: b.id, name: b.displayName || b.name, kind: 'Badge', iconId: b.displayIconImageId || b.iconImageId, game: b.awarder?.name })), cursor: j.nextPageCursor };
      } catch (e) { if (e.status === 401 || e.status === 403) throw new Error('Roblox only shows badges when you are signed in.'); throw e; }
    }
  }

  async function thumbs(items) {
    const out = {};
    const groups = { Asset: [], Bundle: [], GamePass: [], Place: [], Badge: [] };
    for (const it of items) groups[it.kind]?.push(it);
    const call = async (url, ids, key = (d) => d.targetId) => {
      for (let i = 0; i < ids.length; i += 100) {
        try { const j = await getJson(url(ids.slice(i, i + 100).join(','))); j.data.forEach((d) => { out[key(d)] = d.imageUrl; }); } catch {}
      }
    };
    await call((ids) => `https://thumbnails.roblox.com/v1/assets?assetIds=${ids}&size=150x150&format=Png`, groups.Asset.map((i) => i.id), (d) => 'Asset' + d.targetId);
    await call((ids) => `https://thumbnails.roblox.com/v1/bundles/thumbnails?bundleIds=${ids}&size=150x150&format=Png`, groups.Bundle.map((i) => i.id), (d) => 'Bundle' + d.targetId);
    await call((ids) => `https://thumbnails.roblox.com/v1/game-passes?gamePassIds=${ids}&size=150x150&format=Png`, groups.GamePass.map((i) => i.id), (d) => 'GamePass' + d.targetId);
    await call((ids) => `https://thumbnails.roblox.com/v1/games/icons?universeIds=${ids}&size=150x150&format=Png`, groups.Place.map((i) => i.universeId), (d) => 'Place' + d.targetId);
    await call((ids) => `https://thumbnails.roblox.com/v1/badges/icons?badgeIds=${ids}&size=150x150&format=Png`, groups.Badge.map((i) => i.id), (d) => 'Badge' + d.targetId);
    return out;
  }

  // Creator, price and limited status for assets/bundles (Roblox's catalog details, 120 per call)
  async function details(items) {
    const out = {};
    const list = items.filter((i) => i.kind === 'Asset' || i.kind === 'Bundle');
    for (let i = 0; i < list.length; i += 120) {
      try {
        const r = await RAIO.post('https://catalog.roblox.com/v1/catalog/items/details', { items: list.slice(i, i + 120).map((x) => ({ itemType: x.kind, id: x.id })) });
        (r.data || []).forEach((d) => { out[(d.itemType || 'Asset') + d.id] = d; });
      } catch {}
    }
    return out;
  }

  const hrefFor = (it) => ({
    Asset: `https://www.roblox.com/catalog/${it.id}`, Bundle: `https://www.roblox.com/bundles/${it.id}`,
    GamePass: `https://www.roblox.com/game-pass/${it.id}`, Place: `https://www.roblox.com/games/${it.id}`, Badge: `https://www.roblox.com/badges/${it.id}`
  })[it.kind];

  function card(it, img, d) {
    const limited = d?.itemRestrictions?.some((r) => /Limited|Collectible/i.test(r));
    const unique = d?.itemRestrictions?.includes('LimitedUnique');
    const price = d ? (d.lowestPrice ?? d.price) : it.price;
    const sub = it.kind === 'Place' ? `${RAIO.fmt(it.visits || 0)} visits`
      : it.kind === 'Badge' ? (it.game || '')
      : d?.isOffSale && !limited ? 'Off Sale' : price != null ? `R$ ${RAIO.fmt(price)}` : (it.type || '');
    return el('a', { class: 'raio-inv-card', href: hrefFor(it), target: '_blank', title: it.name },
      el('div', { class: 'raio-inv-thumb' }, img ? el('img', { src: img, loading: 'lazy', alt: '' }) : null,
        limited ? el('span', { class: 'raio-inv-limited' }, 'LIMITED', unique ? el('b', {}, 'U') : null) : null),
      el('div', { class: 'raio-inv-name' }, it.name),
      el('div', { class: 'raio-small raio-muted' }, (d?.creatorName || it.creator) ? 'By ' + (d?.creatorName || it.creator) : ''),
      el('div', { class: 'raio-small' }, sub));
  }

  async function mount(userId) {
    const anchor = await RAIO.waitFor('.profile-container, .user-profile-header, .profile-header', 15000);
    if (!anchor || document.querySelector(`.raio-inv[data-id="${userId}"]`)) return;
    document.querySelectorAll('.raio-inv').forEach((n) => n.remove());
    const host = document.querySelector('.profile-container') || anchor.closest('#content') || document.querySelector('#content');
    if (!host) return;

    let canView = true;
    try { canView = (await getJson(`https://inventory.roblox.com/v1/users/${userId}/can-view-inventory`)).canView; } catch {}

    const side = el('div', { class: 'raio-inv-side' });
    const title = el('b', {}, '');
    const grid = el('div', { class: 'raio-inv-grid' });
    const more = el('button', { class: 'raio-btn raio-btn-ghost', type: 'button', style: { display: 'none' } }, 'Load more');
    const status = el('div', { class: 'raio-small raio-muted' });
    const search = el('input', { class: 'raio-input', placeholder: 'Filter by name…', style: 'max-width:220px' });
    const panel = el('div', { class: 'raio-panel raio-inv', 'data-id': userId },
      el('div', { class: 'raio-panel-head' }, el('span', { class: 'raio-logo' }, '◆'), el('b', {}, 'Inventory'),
        el('a', { href: `https://www.roblox.com/users/${userId}/inventory`, target: '_blank', class: 'raio-small', style: 'margin-left:auto' }, 'Open Roblox inventory page')),
      el('div', { class: 'raio-inv-wrap' }, side,
        el('div', { class: 'raio-inv-main' }, el('div', { class: 'raio-row', style: 'justify-content:space-between' }, title, search), status, grid,
          el('div', { style: 'text-align:center;margin-top:10px' }, more))));
    host.append(panel);

    let token = 0, cursor = null, cat = null, shown = [];

    // Full item lists per category (for counts and search). One request at a time so Roblox doesn't rate-limit.
    const full = new Map(); // key -> Promise<items[]>
    const keyOf = (c) => c.special || c.types.join(',');
    let queue = Promise.resolve();
    const fetchAll = (c) => {
      const k = keyOf(c);
      if (!full.has(k)) {
        const p = queue.then(async () => {
          if (!c.special && !canView) return [];
          const items = []; let cur = null;
          for (let i = 0; i < 100 && document.contains(panel); i++) {
            const page = c.special ? await specialPage(userId, c.special, cur) : await assetPage(userId, c.types, cur);
            items.push(...page.items);
            if (!(cur = page.cursor)) break;
            await new Promise((r) => setTimeout(r, 250));
          }
          return items;
        });
        queue = p.catch(() => {});
        full.set(k, p);
        p.catch(() => full.delete(k));
      }
      return full.get(k);
    };
    const countEls = new Map(); // key -> [badge elements]
    const showCount = (c, n) => (countEls.get(keyOf(c)) || []).forEach((b) => { b.textContent = RAIO.fmt(n); });
    const countBadge = (c) => { const b = el('em', { class: 'raio-inv-count' }); const k = keyOf(c); countEls.set(k, [...(countEls.get(k) || []), b]); return b; };

    const scope = el('select', { class: 'raio-input', style: 'max-width:150px' }, el('option', { value: 'cat' }, 'This category'), el('option', { value: 'all' }, 'All categories'));
    search.placeholder = 'Search items…';
    search.after(scope);
    let searchTimer;
    const runSearch = async () => {
      const q = search.value.trim().toLowerCase();
      if (!q) return load(cat, false);
      const my = ++token;
      more.style.display = 'none';
      status.textContent = 'Searching…';
      const cats = scope.value === 'all' ? leaves.filter((c) => !c.special || c.special !== 'badges') : [cat];
      const seen = new Set(), hits = [];
      for (const [n, c] of cats.entries()) {
        if (cats.length > 1) status.textContent = `Searching… ${n + 1}/${cats.length} categories · ${hits.length} found so far`;
        let items = [];
        try { items = await fetchAll(c); } catch {}
        if (my !== token) return;
        for (const it of items) { const k = it.kind + it.id; if (!seen.has(k) && it.name.toLowerCase().includes(q)) { seen.add(k); hits.push(it); } }
      }
      const showN = hits.slice(0, 120);
      const [im, det] = await Promise.all([thumbs(showN), details(showN)]);
      if (my !== token) return;
      title.textContent = `Search: "${search.value.trim()}"`;
      grid.replaceChildren(...showN.map((it) => card(it, im[it.kind + (it.kind === 'Place' ? it.universeId : it.id)], det[it.kind + it.id])));
      status.textContent = hits.length ? `${RAIO.fmt(hits.length)} match${hits.length === 1 ? '' : 'es'}${hits.length > 120 ? ' (showing 120)' : ''}` : 'No matches.';
    };
    search.addEventListener('input', () => { clearTimeout(searchTimer); searchTimer = setTimeout(runSearch, 350); });
    scope.addEventListener('input', () => { if (search.value.trim()) runSearch(); });

    async function load(c, append) {
      const my = ++token;
      if (!append) { cat = c; cursor = null; shown = []; grid.replaceChildren(); title.textContent = c.label; }
      more.style.display = 'none';
      status.textContent = 'Loading…';
      try {
        if (!c.special && !canView) throw new Error('This player keeps their inventory private.');
        const page = c.special ? await specialPage(userId, c.special, cursor) : await assetPage(userId, c.types, cursor);
        if (my !== token) return;
        const [im, det] = await Promise.all([thumbs(page.items), details(page.items)]);
        if (my !== token) return;
        page.items.forEach((it) => grid.append(card(it, im[it.kind + (it.kind === 'Place' ? it.universeId : it.id)], det[it.kind + it.id])));
        shown.push(...page.items);
        cursor = page.cursor;
        more.style.display = cursor ? '' : 'none';
        const total = cursor ? null : shown.length;
        status.textContent = shown.length ? `Showing ${RAIO.fmt(shown.length)}${total == null ? ' · counting…' : ''}` : 'Nothing here.';
        if (total != null) { title.textContent = `${c.label} (${RAIO.fmt(total)})`; showCount(c, total); }
        else fetchAll(c).then((all) => { showCount(c, all.length); if (cat === c && !search.value.trim()) { title.textContent = `${c.label} (${RAIO.fmt(all.length)})`; status.textContent = `Showing ${RAIO.fmt(shown.length)} of ${RAIO.fmt(all.length)}`; } }).catch(() => {});
      } catch (e) { if (my === token) status.textContent = e.message; }
    }
    more.onclick = () => load(cat, true);

    // Sidebar: parents expand to show their sub-categories, like Roblox's own inventory menu
    let active;
    const leaves = [];
    const collapse = () => {
      side.querySelectorAll('.raio-inv-sub').forEach((x) => { x.style.display = 'none'; });
      side.querySelectorAll('.raio-inv-cat > span').forEach((x) => { x.textContent = '›'; });
    };
    const select = (btnEl, c) => { active?.classList.remove('on'); btnEl.classList.add('on'); active = btnEl; search.value = ''; load(c, false); };
    for (const c of CATS) {
      if (!c.kids) {
        const leaf = { ...c, label: c.name }; leaves.push(leaf);
        const row = el('button', { class: 'raio-inv-cat', type: 'button' }, c.name, countBadge(leaf));
        side.append(row);
        row.onclick = () => { collapse(); select(row, leaf); };
        continue;
      }
      const row = el('button', { class: 'raio-inv-cat', type: 'button' }, c.name, countBadge(c.kids[0]), el('span', {}, '›'));
      side.append(row);
      const sub = el('div', { class: 'raio-inv-sub', style: { display: 'none' } });
      for (const k of c.kids) {
        const leaf = { ...k, label: `${c.name} · ${k.name}` }; leaves.push(leaf);
        const kb = el('button', { class: 'raio-inv-cat raio-inv-kid', type: 'button' }, k.name, countBadge(leaf));
        kb.onclick = () => select(kb, leaf);
        sub.append(kb);
      }
      side.append(sub);
      row.onclick = () => {
        const open = sub.style.display === 'none';
        collapse();
        sub.style.display = open ? '' : 'none';
        row.querySelector('span').textContent = open ? '⌄' : '›';
        if (open) sub.firstChild.click();
      };
    }
    side.firstChild.click(); // start on Accessories · All
    // Light background counts: one page per category (shows "100+" when there are more). Full lists load only when opened or searched.
    setTimeout(async () => {
      for (const c of leaves) {
        if (!document.contains(panel)) return;
        if (full.has(keyOf(c))) continue;
        try {
          if (!c.special && !canView) { showCount(c, 0); continue; }
          const page = c.special ? await specialPage(userId, c.special, null) : await assetPage(userId, c.types, null);
          if (!full.has(keyOf(c))) (countEls.get(keyOf(c)) || []).forEach((b) => { b.textContent = page.cursor ? RAIO.fmt(page.items.length) + '+' : RAIO.fmt(page.items.length); });
        } catch { (countEls.get(keyOf(c)) || []).forEach((b) => { b.textContent = '–'; }); }
        await new Promise((r) => setTimeout(r, 400));
      }
    }, 1500);
  }

  RAIO.onRoute((loc) => {
    const m = /^\/users\/(\d+)\/profile/.exec(loc.pathname);
    if (m && RAIO.on('profileInventory')) mount(m[1]);
  });
})();
