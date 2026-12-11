// Small BTRoblox-style tweaks: owned checkmarks in the Marketplace, friends shown by username, and
// clicking accessories / layered clothing in the avatar editor adds them on top instead of swapping.
(function () {
  const RAIO = window.RAIO;
  const { el } = RAIO;
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const throttle = (fn, ms) => { let t = null; return () => { if (t) return; t = setTimeout(() => { t = null; fn(); }, ms); }; };

  // ---------- 1. Owned checkmark on Marketplace cards ----------
  // Roblox has no bulk "do I own these" call, so each item is asked once (4 at a time) and remembered for an hour.
  const owned = new Map(); // "Asset:123" -> true/false/Promise (for the signed-in user)
  const ownedAt = new Map(); // key -> time it was checked
  let ownedLoaded = false;
  const queue = [];
  let running = 0;
  const cacheKey = () => 'ownedCache:' + RAIO.myUserId(); // per account, so switching accounts never shows wrong checks
  async function loadOwnedCache() {
    if (ownedLoaded) return; ownedLoaded = true;
    const c = await RAIO.local.get(cacheKey(), {});
    const fresh = Date.now() - 3600e3;
    for (const [k, v] of Object.entries(c)) if (v.at > fresh) { owned.set(k, v.own); ownedAt.set(k, v.at); }
  }
  let saveT;
  const saveOwned = () => { clearTimeout(saveT); saveT = setTimeout(async () => {
    const out = {}; const fresh = Date.now() - 3600e3;
    for (const [k, v] of owned) { const at = ownedAt.get(k); if (typeof v === 'boolean' && at > fresh) out[k] = { own: v, at }; }
    await RAIO.local.set(cacheKey(), out);
  }, 1500); };
  function isOwned(type, id) {
    const k = type + ':' + id;
    if (owned.has(k)) return Promise.resolve(owned.get(k));
    const p = new Promise((resolve) => queue.push({ type, id, k, resolve }));
    owned.set(k, p);
    pump();
    return p;
  }
  async function pump() {
    while (running < 4 && queue.length) {
      const job = queue.shift(); running++;
      (async () => {
        let v = false, ok = false;
        try { v = (await RAIO.fetchJson(`https://inventory.roblox.com/v1/users/${RAIO.myUserId()}/items/${job.type}/${job.id}/is-owned`, { cache: false })) === true; ok = true; } catch {}
        if (ok) { owned.set(job.k, v); ownedAt.set(job.k, Date.now()); saveOwned(); }
        else owned.delete(job.k); // failed: ask again next time instead of remembering "not owned"
        job.resolve(v);
        running--; await sleep(80); pump();
      })();
    }
  }
  const CARD = '.catalog-item-container, .item-card-container, [class*="item-card-container"], .shopping-cart-item';
  async function markOwned() {
    if (!RAIO.on('marketOwned') || !RAIO.myUserId()) return;
    if (!/^\/(catalog|marketplace|bundles|users\/\d+\/favorites|discover)/i.test(location.pathname) && !document.querySelector('.catalog-container, #catalog')) return;
    await loadOwnedCache();
    for (const card of document.querySelectorAll(CARD)) {
      if (card.dataset.raioOwn || card.parentElement?.closest(CARD)) continue; // outermost card only
      const a = card.querySelector('a[href*="/catalog/"], a[href*="/bundles/"], a[href*="/marketplace/asset/"], a[href*="/marketplace/bundle/"]') || card.closest('a');
      const m = a && /\/(catalog|bundles|marketplace\/asset|marketplace\/bundle)\/(\d+)/i.exec(a.getAttribute('href') || '');
      if (!m) continue;
      card.dataset.raioOwn = '…';
      const type = /bundle/i.test(m[1]) ? 'Bundle' : 'Asset';
      isOwned(type, m[2]).then((v) => {
        card.dataset.raioOwn = v ? 'yes' : 'no';
        if (!v || card.querySelector('.raio-owned-check')) return;
        const thumb = card.querySelector('.item-card-thumb-container, [class*="thumb-container"], [class*="thumbnail"], img')?.closest('div, span') || card;
        if (getComputedStyle(thumb).position === 'static') thumb.style.position = 'relative';
        thumb.append(el('span', { class: 'raio-owned-check', title: 'You own this' }, '✓'));
      });
    }
  }

  // ---------- 2. Friends by username ----------
  const names = new Map(); // id -> {name, displayName}
  async function lookup(ids) {
    const need = ids.filter((id) => !names.has(id));
    for (let i = 0; i < need.length; i += 100) {
      const chunk = need.slice(i, i + 100);
      chunk.forEach((id) => names.set(id, null));
      try {
        const r = await RAIO.post('https://users.roblox.com/v1/users', { userIds: chunk.map(Number), excludeBannedUsers: false });
        (r.data || []).forEach((u) => names.set(String(u.id), { name: u.name, displayName: u.displayName }));
      } catch {}
    }
  }
  const FRIEND_AREA = '.friends-carousel-container, .friend-carousel-container, [class*="friends-carousel"], .people-list-container, .friends-content, #friends-list, .avatar-cards, [class*="friends-list"], [class*="FriendsCarousel"], [class*="friends-section"]';
  async function friendUsernames() {
    if (!RAIO.on('friendUsernames')) return;
    // Every pass re-checks (Roblox redraws tiles and puts display names back); lookups are cached
    const links = [...document.querySelectorAll(`${FRIEND_AREA.split(',').map((s) => s.trim() + ' a[href*="/users/"]').join(',')}`)];
    if (!links.length) return;
    const ids = [...new Set(links.map((a) => /\/users\/(\d+)/.exec(a.href)?.[1]).filter(Boolean))];
    await lookup(ids);
    for (const a of links) {
      const id = /\/users\/(\d+)/.exec(a.href)?.[1];
      const u = names.get(id);
      if (!u) continue;
      a.dataset.raioUn = '1';
      if (u.displayName === u.name) continue;
      // The tile's name may sit inside the link or next to it; swap any text that is exactly the display name
      const scope = a.closest('li, [class*="tile"], [class*="card"]') || a;
      for (const n of scope.querySelectorAll('*')) {
        if (n.children.length) continue;
        if (n.textContent.trim() === u.displayName) { n.textContent = u.name; n.title = 'Display name: ' + u.displayName; }
      }
    }
  }

  // ---------- 3. Avatar editor: add accessories & layered clothing on top ----------
  // Asset types: accessories (8 hat, 41 hair, 42 face, 43 neck, 44 shoulder, 45 front, 46 back, 47 waist) and
  // layered clothing (64 t-shirt, 65 shirt, 66 pants, 67 jacket, 68 sweater, 69 shorts, 70/71 shoes, 72 dress/skirt)
  const ACCESSORY = new Set([8, 41, 42, 43, 44, 45, 46, 47]);
  const LAYERED = new Set([64, 65, 66, 67, 68, 69, 70, 71, 72]);
  const AV = 'https://avatar.roblox.com';
  const typeCache = new Map();
  async function assetType(id) {
    if (typeCache.has(id)) return typeCache.get(id);
    const r = await RAIO.post('https://catalog.roblox.com/v1/catalog/items/details', { items: [{ itemType: 'Asset', id: Number(id) }] });
    const t = r.data?.[0]?.assetType;
    if (t) typeCache.set(id, t);
    return t;
  }
  // Adds one item; layered clothing goes on the outside (highest layer order). Returns a message.
  async function addOnTop(id, type) {
    const av = await fetch(`${AV}/v2/avatar/avatar`, { credentials: 'include' }).then((r) => r.json());
    if (av.assets.some((a) => a.id === id)) return null;
    const item = { id };
    if (LAYERED.has(type)) {
      const top = Math.max(0, ...av.assets.map((a) => a.meta?.order ?? 0));
      item.meta = { order: top + 1, version: 1 };
    }
    const assets = [...av.assets, item].map((a) => (a.meta ? { id: a.id, meta: a.meta } : { id: a.id }));
    const r = await RAIO.post(`${AV}/v2/avatar/set-wearing-assets`, { assets });
    const bad = r.invalidAssetIds || [];
    if (bad.includes(id)) return 'Roblox\'s server refused it: you may not own it, or you\'ve reached the most it allows for this item type.';
    RAIO.post(`${AV}/v1/avatar/redraw-thumbnail`, {}).catch(() => {});
    const kind = LAYERED.has(type) ? 'layered item' : 'accessory';
    return `Added the ${kind} on top${bad.length ? `; Roblox took off ${bad.length} other item(s)` : ''}.`;
  }
  function initEditorNoLimits() {
    document.addEventListener('click', async (e) => {
      if (RAIO.tryon || e.raioReplay || !/^\/my\/avatar/i.test(location.pathname)) return; // tryon.js handles these clicks now
      const acc = RAIO.on('noAccessoryLimits'), lay = RAIO.on('noLayeredLimits');
      if ((!acc && !lay) || e.altKey) return; // Alt+click is handled by stack wear
      // The whole card, not an inner part whose class merely contains "item-card" (like item-card-thumb)
      const cardEl = e.target.closest('li.item-card, .item-card-container, [data-item-id], [data-asset-id]') || e.target.closest('.item-card, [class*="item-card"]');
      if (!cardEl || e.target.closest('a[href*="/catalog/"]:not(.item-card-link), .item-card-menu, [class*="menu"], button[class*="info"]')) return;
      const a = cardEl.querySelector('a[href*="/catalog/"], a[href*="/marketplace/asset/"]');
      const id = Number(/\/(?:catalog|marketplace\/asset)\/(\d+)/.exec(a?.getAttribute('href') || '')?.[1] || cardEl.dataset.assetId || cardEl.dataset.itemId || 0);
      if (!id) return;
      // Worn items: let Roblox take them off as usual
      if (cardEl.matches('[class*="selected"], [class*="active"], [class*="equipped"]') || cardEl.querySelector('[class*="selected"], [class*="checkmark"], .icon-check')) return;
      e.preventDefault(); e.stopPropagation();
      let type = null;
      try { type = await assetType(id); } catch {}
      const ours = (acc && ACCESSORY.has(type)) || (lay && LAYERED.has(type));
      const handBack = () => { // let Roblox handle the click as usual
        const ev = new MouseEvent('click', { bubbles: true, cancelable: true, view: window });
        ev.raioReplay = true; e.target.dispatchEvent(ev);
      };
      if (!ours) return handBack();
      // Accessories: Roblox's own Advanced dialog when the editor shows it (instant, no reload)
      if (ACCESSORY.has(type) && RAIO.tryon?.advanced) {
        try {
          const did = await RAIO.tryon.advanced(id, 'add');
          if (did === 'already') return handBack();
          if (did) return RAIO.toast('Added on top. Your other items stayed on.');
        } catch (err) { return RAIO.toast('Failed: ' + err.message); }
      }
      try {
        const msg = await addOnTop(id, type);
        if (!msg) return handBack(); // already worn (e.g. the worn-state mark wasn't detected): Roblox takes it off
        RAIO.toast(msg + ' Refreshing the editor so it shows your real outfit…');
        // Roblox's editor saves its own (now out of date) list on the next click, which would undo this, so reload it.
        setTimeout(() => location.reload(), 1200);
      } catch (err) { RAIO.toast('Failed: ' + err.message); }
    }, true);
  }

  // ---------- 4. Accounts menu in Roblox's top bar ----------
  // The list is an extension page in a frame: saved logins stay inside the extension and never reach the Roblox page.
  const SWITCHER = chrome.runtime.getURL('pages/switcher.html');
  let frame = null;
  function closeSwitcher() { frame?.parentElement?.remove(); frame = null; document.querySelector('.raio-accbtn')?.classList.remove('on'); }
  function openSwitcher(btnEl) {
    if (frame) return closeSwitcher();
    frame = el('iframe', { src: SWITCHER, class: 'raio-accframe', title: 'Accounts', allow: '' });
    const box = el('div', { class: 'raio-accpop' }, frame);
    const r = btnEl.getBoundingClientRect();
    box.style.top = Math.round(r.bottom + 6) + 'px';
    box.style.left = Math.round(Math.max(8, Math.min(innerWidth - 348, r.left))) + 'px';
    document.body.append(box);
    btnEl.classList.add('on');
  }
  addEventListener('message', (e) => {
    if (e.origin !== new URL(SWITCHER).origin || !frame || e.source !== frame.contentWindow) return;
    const m = e.data?.raioSwitcher || {};
    if (m.height) frame.style.height = m.height + 'px';
    if (m.close) closeSwitcher();
    if (m.open && /^https:\/\/www\.roblox\.com\//.test(m.open)) location.href = m.open;
    if (m.fastJoin) { closeSwitcher(); takeFastJoin(); }
  });
  document.addEventListener('mousedown', (e) => { if (frame && !e.target.closest('.raio-accpop, .raio-accbtn')) closeSwitcher(); });
  addEventListener('keydown', (e) => { if (e.key === 'Escape' && frame) closeSwitcher(); });
  function navButton() {
    if (!RAIO.on('navAccounts') || document.querySelector('.raio-accbtn')) return;
    const nav = document.querySelector('#right-navigation-header ul.rbx-navbar-right-nav, ul.rbx-navbar-right-nav');
    if (!nav) return;
    const b = el('button', { type: 'button', class: 'raio-accbtn', title: 'Switch Roblox account', onclick: (e) => { e.stopPropagation(); openSwitcher(b); } }, el('span', { class: 'raio-accbtn-ico' }, '⇄'), 'Accounts');
    nav.prepend(el('li', { class: 'navbar-icon-item raio-accli' }, b));
  }

  // ---------- 5. Fast join: switch account, then join its last server (or its backup game) ----------
  // Turns a game / private server / share link (or a bare place ID) into something RAIO.launch understands.
  async function resolveTarget(text) {
    text = String(text || '').trim();
    if (/^\d+$/.test(text)) return { placeId: Number(text) };
    let u; try { u = new URL(text.startsWith('http') ? text : 'https://' + text); } catch { return null; }
    const share = u.searchParams.get('code');
    if (/\/share/i.test(u.pathname) && share) {
      const r = await RAIO.post('https://apis.roblox.com/sharelinks/v1/resolve-link', { linkId: share, linkType: u.searchParams.get('type') || 'Server' });
      const d = r.privateServerInviteData;
      if (d?.placeId && d.linkCode) return { placeId: d.placeId, linkCode: d.linkCode };
      if (r.experienceInviteData?.placeId) return { placeId: r.experienceInviteData.placeId };
      return null;
    }
    const place = /\/games\/(\d+)/i.exec(u.pathname)?.[1] || u.searchParams.get('placeId');
    if (!place) return null;
    const link = u.searchParams.get('privateServerLinkCode') || u.searchParams.get('linkCode');
    const gameId = u.searchParams.get('gameInstanceId') || u.searchParams.get('gameId');
    return { placeId: Number(place), ...(link ? { linkCode: link } : {}), ...(gameId ? { gameId } : {}) };
  }
  // Is a public server still running and joinable?
  async function serverAlive(placeId, gameId) {
    try {
      const j = await RAIO.post('https://gamejoin.roblox.com/v1/join-game-instance', { placeId: Number(placeId), gameId, gameJoinAttemptId: crypto.randomUUID(), isTeleport: false });
      return j.status === 2;
    } catch { return false; }
  }
  async function runFastJoin(job) {
    if (!job) return;
    if (Number(RAIO.myUserId()) !== Number(job.userId)) return RAIO.toast('Fast join stopped: this tab is signed in to a different account.');
    const last = job.last;
    const ago = last ? Math.round((Date.now() - last.at) / 60000) : 0;
    if (last && (last.accessCode || last.linkCode)) {
      RAIO.toast(`Joining ${last.privateName || 'the private server'} in ${last.name || 'your last game'}…`);
      return RAIO.launch({ placeId: last.rootPlaceId || last.placeId, accessCode: last.accessCode, linkCode: last.linkCode, name: last.name });
    }
    if (last?.gameId) {
      RAIO.toast(`Checking your last server in ${last.name || 'your last game'} (${ago} min ago)…`);
      if (await serverAlive(last.placeId, last.gameId)) return RAIO.launch({ placeId: last.placeId, gameId: last.gameId, name: last.name });
    }
    if (job.backup) {
      const t = await resolveTarget(job.backup.url).catch(() => null);
      if (t) { RAIO.toast(last ? 'Last server has ended, joining your backup choice…' : 'Joining your backup choice…'); return RAIO.launch({ ...t, name: job.backup.label }); }
      RAIO.toast('Your backup link could not be read. Edit it in the Accounts menu (⋮).');
    }
    if (last) { RAIO.toast(`Last server has ended, joining a new server in ${last.name || 'your last game'}…`); return RAIO.launch({ placeId: last.rootPlaceId || last.placeId, name: last.name }); }
    RAIO.toast('No last server saved for this account yet, and no backup game set. Use ⋮ → "Backup game / private server" in the Accounts menu.');
  }
  async function takeFastJoin() {
    const r = await RAIO.bg({ type: 'fastjoin:take' });
    if (r.ok && r.job) runFastJoin(r.job);
  }
  // Remember private server links you open, so the next minute's check can tell it was a private server
  function privateHint() {
    const m = /^\/games\/(\d+)/.exec(location.pathname);
    const code = new URLSearchParams(location.search).get('privateServerLinkCode');
    if (m && code) RAIO.bg({ type: 'fastjoin:hint', placeId: Number(m[1]), linkCode: code });
  }

  // ---------- 6. Left menu: Favorites entry + sort / hide ----------
  // Finds Roblox's left menu by its links (works with old and new designs) and adds ⭐ Favorites.
  // Roblox's newer menu wraps some entries together (e.g. Profile + Plus + Messages + Friends), so every
  // link is traced to its own row, wrappers are flattened with `display: contents`, and the order lives in
  // a stylesheet keyed by data attributes (re-applied when Roblox redraws the menu). Editing happens in
  // our own panel next to the menu, so Roblox's redraws can't wipe the controls.
  let navLayout = null; // { order: [key], hidden: [key] }
  let navEditing = false;
  const linkKey = (a) => {
    try { return new URL(a.href, location.href).pathname.replace(/\/\d+(?=\/|$)/g, '/me').replace(/\/$/, '').toLowerCase() || '/'; } catch { return 'text:' + a.textContent.trim().slice(0, 30); }
  };
  const isOurs = (n) => n.closest('.raio-nav-edit, .raio-nav-panel');
  function navList() {
    const root = document.querySelector('#left-navigation-container, #navigation');
    if (!root) return null;
    const links = [...root.querySelectorAll('a[href]')].filter((a) => !isOurs(a));
    const home = links.find((a) => /\/home\/?$/i.test(new URL(a.href, location.href).pathname));
    const avatar = links.find((a) => /\/(my\/avatar|avatar)\b/i.test(a.getAttribute('href') || ''));
    if (!home || !avatar) return null;
    let list = home.parentElement;
    while (list && list !== root && !list.contains(avatar)) list = list.parentElement;
    if (!list) return null;
    // Each link's row = its highest ancestor (below the list) whose links all go to the same place
    const rows = [], groups = new Set(), seen = new Set();
    for (const a of list.querySelectorAll('a[href]')) {
      if (isOurs(a) || rows.some((r) => r.contains(a))) continue;
      const k = linkKey(a);
      let node = a;
      while (node.parentElement && node.parentElement !== list && [...node.parentElement.querySelectorAll('a[href]')].every((x) => linkKey(x) === k)) node = node.parentElement;
      rows.push(node);
      for (let g = node.parentElement; g && g !== list; g = g.parentElement) groups.add(g);
    }
    // Entries that are buttons, not links (like "Official Store", which opens a menu): their own rows too
    const btnKey = new Map();
    for (const b of list.querySelectorAll('button, [role="button"], [role="link"], [role="menuitem"]')) {
      if (isOurs(b) || b.closest('[class*="raio-"]') || rows.some((r) => r.contains(b) || b.contains(r))) continue;
      const text = (b.textContent || '').replace(/\s+/g, ' ').trim();
      if (!/[\p{L}]{2}/u.test(text)) continue; // icon-only buttons (menus, arrows) are part of their row
      let node = b;
      while (node.parentElement && node.parentElement !== list && !node.parentElement.querySelector('a[href]') && !rows.some((r) => node.parentElement.contains(r))) node = node.parentElement;
      rows.push(node);
      btnKey.set(node, 'text:' + text.slice(0, 40).toLowerCase());
      for (let g = node.parentElement; g && g !== list; g = g.parentElement) groups.add(g);
    }
    // Anything else in the menu with a visible label (Roblox may draw an entry as a plain clickable block,
    // with no link or button): the highest element around that label that holds no other row
    const walker = document.createTreeWalker(list, NodeFilter.SHOW_TEXT);
    for (let tn = walker.nextNode(); tn; tn = walker.nextNode()) {
      const text = tn.textContent.replace(/\s+/g, ' ').trim();
      const host = tn.parentElement;
      if (!/[\p{L}]{2}/u.test(text) || !host || host === list || isOurs(host) || host.closest('[class*="raio-"], style, script, .sr-only, [class*="visually-hidden" i]')) continue;
      if (rows.some((r) => r.contains(host))) continue;
      let node = host;
      while (node.parentElement && node.parentElement !== list && !rows.some((r) => node.parentElement.contains(r))) node = node.parentElement;
      const box = node.getBoundingClientRect();
      if (!box.height || !box.width) continue; // hidden helper text
      const label = node.textContent.replace(/\s+/g, ' ').trim();
      rows.push(node);
      btnKey.set(node, 'text:' + label.slice(0, 40).toLowerCase());
      for (let g = node.parentElement; g && g !== list; g = g.parentElement) groups.add(g);
    }
    // Keep Roblox's on-screen order (link rows and button rows were collected separately)
    rows.sort((x, y) => (x.compareDocumentPosition(y) & Node.DOCUMENT_POSITION_FOLLOWING ? -1 : 1));
    // Keys: where the row links to, plus #2, #3… when two rows go to the same page (profile box + Profile)
    const keys = new Map(), count = {};
    for (const r of rows) {
      const a = r.matches('a[href]') ? r : r.querySelector('a[href]');
      let k = r.classList.contains('raio-nav-fav') ? 'raio:favorites' : btnKey.get(r) || linkKey(a);
      count[k] = (count[k] || 0) + 1;
      if (count[k] > 1) k += '#' + count[k];
      keys.set(r, k);
    }
    return { list, rows, groups: [...groups], keys, home: rows.find((r) => r.contains(home)) };
  }
  const navLabel = (row) => {
    if (row.classList.contains('raio-nav-fav')) return 'Favorites';
    // Read the row without our own additions (Read button, badges) and without screen-reader-only text
    const c = row.cloneNode(true);
    c.querySelectorAll('[class*="raio-"], .sr-only, [class*="visually-hidden" i], [class*="notification" i]').forEach((n) => n.remove());
    const raw = (c.textContent || '').replace(/\s+/g, ' ').trim();
    if (!row.querySelector('a[href]') && /subscribe|roblox plus|premium/i.test(raw)) return 'Roblox Plus ad';
    const t = (row.innerText || '').split('\n').map((x) => x.trim()).filter((x) => /[\p{L}\p{N}]/u.test(x) && raw.includes(x) && !/^\d[\d,+]*$/.test(x)); // skip icon-only and badge lines
    return t[0] || raw.split(' ').slice(0, 3).join(' ') || row.querySelector('img')?.alt || 'Entry';
  };
  function addFavorites(nav) {
    if (nav.list.querySelector('.raio-nav-fav')) return;
    const me = RAIO.myUserId();
    if (!me) return;
    // Copy the look of an existing row (Trade if there is one, otherwise Home)
    const model = nav.rows.find((r) => /\/trade/i.test(nav.keys.get(r))) || nav.home;
    const fav = model.cloneNode(true);
    fav.classList.add('raio-nav-fav');
    fav.querySelectorAll('[id]').forEach((n) => n.removeAttribute('id'));
    fav.removeAttribute('id');
    fav.removeAttribute('data-raio-navkey');
    const a = fav.matches('a') ? fav : fav.querySelector('a');
    a.href = `https://www.roblox.com/users/${me}/favorites`;
    a.classList.remove('active', 'selected');
    a.removeAttribute('aria-current');
    // Replace the label (the deepest element holding the visible text) and the icon
    const label = [...a.querySelectorAll('*')].reverse().find((n) => !n.children.length && n.textContent.trim()) || a;
    label.textContent = 'Favorites';
    const icon = a.querySelector('svg, [class*="icon"]');
    if (icon) icon.replaceWith(el('span', { class: 'raio-nav-star' }, '⭐'));
    else a.prepend(el('span', { class: 'raio-nav-star' }, '⭐'));
    fav.querySelectorAll('[class*="badge"], [class*="notification"]').forEach((n) => n.remove());
    model.after(fav);
  }
  // Current full order: saved keys first (in saved order), new entries at their natural place
  function navOrder(nav) {
    const natural = nav.rows.map((r) => nav.keys.get(r));
    const saved = (navLayout.order || []).filter((k) => natural.includes(k));
    const out = saved.slice();
    natural.forEach((k, i) => {
      if (out.includes(k)) return;
      const prev = natural.slice(0, i).reverse().find((x) => out.includes(x)); // keep it right after its natural neighbour
      out.splice(prev ? out.indexOf(prev) + 1 : 0, 0, k);
    });
    return out;
  }
  function applyNav(nav) {
    if (!navLayout) return;
    const active = navEditing || (navLayout.order || []).length || (navLayout.hidden || []).length;
    let css = '';
    if (active) {
      nav.list.setAttribute('data-raio-navlist', '');
      nav.list.toggleAttribute('data-raio-navediting', navEditing);
      nav.groups.forEach((g) => g.setAttribute('data-raio-navgroup', ''));
      nav.rows.forEach((r) => r.setAttribute('data-raio-navkey', nav.keys.get(r)));
      const esc = (k) => k.replace(/["\\]/g, '\\$&');
      navOrder(nav).forEach((k, i) => { css += `[data-raio-navlist] [data-raio-navkey="${esc(k)}"]{order:${i} !important}\n`; });
      for (const k of navLayout.hidden || []) css += `[data-raio-navlist]:not([data-raio-navediting]) [data-raio-navkey="${esc(k)}"]{display:none !important}\n[data-raio-navlist][data-raio-navediting] [data-raio-navkey="${esc(k)}"]{opacity:.35}\n`;
    } else {
      nav.list.removeAttribute('data-raio-navlist');
      nav.groups.forEach((g) => g.removeAttribute('data-raio-navgroup'));
    }
    let st = document.getElementById('raio-nav-style');
    if (!st) { st = el('style', { id: 'raio-nav-style' }); document.head.append(st); }
    if (st.textContent !== css) st.textContent = css;
  }
  async function leftNav() {
    if (!RAIO.on('navSort')) return;
    let nav = navList();
    if (!nav) return;
    if (!navLayout) navLayout = await RAIO.local.get('navLayout', { order: [], hidden: [] });
    addFavorites(nav);
    nav = navList();
    if (!nav) return; // the menu was redrawn while we waited
    applyNav(nav);
    if (!nav.list.parentElement.querySelector(':scope > .raio-nav-edit')) {
      nav.list.after(el('button', { class: 'raio-nav-edit', type: 'button', onclick: () => toggleNavEdit() }, navEditing ? '✓ Done' : '⇅ Sort menu'));
    }
    if (navEditing) drawNavPanel();
  }
  const saveNav = async () => { await RAIO.local.set('navLayout', navLayout); const n = navList(); if (n) applyNav(n); drawNavPanel(); };
  // Edit panel: drag rows (or ▲ ▼), 👁 hide/show, Reset, Done
  function drawNavPanel() {
    const nav = navList();
    let panel = document.querySelector('.raio-nav-panel');
    if (!navEditing || !nav) { panel?.remove(); return; }
    const order = navOrder(nav);
    const byKey = new Map(nav.rows.map((r) => [nav.keys.get(r), r]));
    const sig = order.join('|') + '/' + (navLayout.hidden || []).join('|') + '/' + order.map((k) => navLabel(byKey.get(k))).join('|');
    if (panel && panel.dataset.sig === sig) return place(panel, nav);
    const hidden = new Set(navLayout.hidden || []);
    const move = (i, d) => { const o = order.slice(); const j = i + d; if (j < 0 || j >= o.length) return; [o[i], o[j]] = [o[j], o[i]]; navLayout.order = o; saveNav(); };
    let dragged = null;
    const items = order.map((k, i) => {
      const row = el('div', { class: 'raio-nav-item' + (hidden.has(k) ? ' off' : ''), draggable: 'true', title: 'Drag to move' },
        el('span', { class: 'raio-nav-grip' }, '⋮⋮'),
        el('span', { class: 'raio-nav-name' }, navLabel(byKey.get(k))),
        el('button', { type: 'button', title: 'Move up', onclick: () => move(i, -1) }, '▲'),
        el('button', { type: 'button', title: 'Move down', onclick: () => move(i, 1) }, '▼'),
        el('button', { type: 'button', title: hidden.has(k) ? 'Show' : 'Hide', onclick: () => { hidden.has(k) ? hidden.delete(k) : hidden.add(k); navLayout.hidden = [...hidden]; if (!(navLayout.order || []).length) navLayout.order = order; saveNav(); } }, hidden.has(k) ? '🚫' : '👁'));
      row.ondragstart = (e) => { dragged = k; e.dataTransfer.effectAllowed = 'move'; row.classList.add('drag'); };
      row.ondragend = () => row.classList.remove('drag');
      row.ondragover = (e) => { if (dragged) e.preventDefault(); };
      row.ondrop = (e) => {
        if (!dragged || dragged === k) return;
        e.preventDefault();
        const o = order.filter((x) => x !== dragged);
        const below = e.clientY > row.getBoundingClientRect().top + row.offsetHeight / 2;
        o.splice(o.indexOf(k) + (below ? 1 : 0), 0, dragged);
        dragged = null; navLayout.order = o; saveNav();
      };
      return row;
    });
    const fresh = el('div', { class: 'raio-nav-panel' },
      el('div', { class: 'raio-nav-head' }, el('b', {}, 'Sort menu'), el('small', {}, 'Drag, or use ▲ ▼. 👁 hides an entry.')),
      el('div', { class: 'raio-nav-items' }, ...items),
      el('div', { class: 'raio-nav-foot' },
        el('button', { type: 'button', onclick: async () => { if (!confirm('Put the menu back the way Roblox has it?')) return; navLayout = { order: [], hidden: [] }; await saveNav(); } }, '↺ Reset'),
        el('button', { type: 'button', class: 'primary', onclick: () => toggleNavEdit() }, '✓ Done')));
    fresh.dataset.sig = sig;
    const scroll = panel?.querySelector('.raio-nav-items')?.scrollTop || 0;
    panel ? panel.replaceWith(fresh) : document.body.append(fresh);
    fresh.querySelector('.raio-nav-items').scrollTop = scroll;
    place(fresh, nav);
  }
  function place(panel, nav) {
    const r = nav.list.getBoundingClientRect();
    panel.style.left = Math.min(Math.max(8, r.right + 10), innerWidth - panel.offsetWidth - 8) + 'px';
  }
  function toggleNavEdit() {
    const nav = navList();
    if (!nav) return;
    navEditing = !navEditing;
    const btn = nav.list.parentElement.querySelector(':scope > .raio-nav-edit');
    if (btn) btn.textContent = navEditing ? '✓ Done' : '⇅ Sort menu';
    applyNav(nav);
    drawNavPanel();
  }
  addEventListener('resize', () => { const p = document.querySelector('.raio-nav-panel'); const n = navList(); if (p && n) place(p, n); });

  // ---------- "Read" button on the left menu's Messages row: marks every unread message as read ----------
  const PM = 'https://privatemessages.roblox.com/v1';
  let unread = { n: null, at: 0 };
  async function unreadCount(fresh) {
    if (!fresh && Date.now() - unread.at < 60000) return unread.n;
    try { unread = { n: (await RAIO.fetchJson(`${PM}/messages/unread/count`, { cache: false })).count || 0, at: Date.now() }; } catch { unread = { n: null, at: Date.now() }; }
    return unread.n;
  }
  const isBadge = (n) => /^\s*\d[\d,+]*\s*$/.test(n.textContent) && !n.closest('.raio-msgread') && n.children.length === 0;
  async function markAllRead(b) {
    b.disabled = true; b.textContent = '…';
    let ids = [], marked = 0, failed = 0;
    try {
      const want = (await RAIO.fetchJson(`${PM}/messages/unread/count`, { cache: false }).catch(() => ({}))).count;
      for (let page = 0; page < 500; page++) { // until every unread one is found or the inbox ends
        const j = await RAIO.fetchJson(`${PM}/messages?messageTab=inbox&pageNumber=${page}&pageSize=20`, { cache: false });
        ids.push(...(j.collection || []).filter((m) => !m.isRead).map((m) => m.id));
        if ((want && ids.length >= want) || page + 1 >= (j.totalPages || 0) || !(j.collection || []).length) break;
      }
      for (let i = 0; i < ids.length; i += 20) {
        const r = await RAIO.post(`${PM}/messages/mark-read`, { messageIds: ids.slice(i, i + 20) });
        const bad = (r?.failedMessages || []).length;
        failed += bad; marked += Math.min(20, ids.length - i) - bad;
      }
      const left = (await RAIO.fetchJson(`${PM}/messages/unread/count`, { cache: false }).catch(() => ({ count: 0 }))).count || 0;
      RAIO.toast(marked ? `Marked ${marked} message${marked === 1 ? '' : 's'} as read.${left ? ` ${left} still unread (Roblox refused them).` : ''}` : 'No unread messages.');
      // Roblox keeps its own badge node: change its number, never hide the node itself
      b.closest('a')?.querySelectorAll('span, div, b').forEach((n) => {
        if (!isBadge(n)) return;
        n.textContent = left ? String(left) : '';
        n.style.display = left ? '' : 'none';
        // Show it again as soon as Roblox writes a new count into it
        if (!left) new MutationObserver((_, o) => { if (/\d/.test(n.textContent)) { n.style.display = ''; o.disconnect(); } }).observe(n, { childList: true, characterData: true, subtree: true });
      });
      unread = { n: left, at: Date.now() };
    } catch (e) { RAIO.toast(`Could not mark messages as read${marked ? ` (did ${marked} of ${ids.length})` : ''}: ${e.message}`); }
    b.disabled = false; b.textContent = 'Read'; b.classList.toggle('raio-msgread-none', !unread.n);
  }
  async function messagesReadButton() {
    if (!RAIO.on('messagesReadAll') || !RAIO.myUserId()) return;
    const link = [...document.querySelectorAll('a[href*="/my/messages"]')].find((a) => a.closest('#left-navigation-container, #navigation, [data-raio-navlist], .left-col-list, nav') && !a.closest('.raio-nav-panel'));
    if (!link) return;
    let b = link.querySelector('.raio-msgread');
    if (!b) {
      b = el('button', { type: 'button', class: 'raio-msgread', title: 'Mark all messages as read' }, 'Read');
      b.addEventListener('click', (e) => { e.preventDefault(); e.stopPropagation(); markAllRead(b); });
      if (getComputedStyle(link).position === 'static') link.style.position = 'relative';
      link.append(b);
    }
    const n = await unreadCount();
    b.classList.toggle('raio-msgread-none', n === 0);
    b.title = n ? `Mark all ${RAIO.fmt(n)} unread message${n === 1 ? '' : 's'} as read` : n === 0 ? 'No unread messages' : 'Mark all messages as read';
  }

  // ---------- start ----------
  const run = throttle(() => { markOwned(); friendUsernames(); navButton(); leftNav(); messagesReadButton(); }, 600);
  RAIO.ready.then(() => {
    initEditorNoLimits();
    if (RAIO.on('fastJoin')) { takeFastJoin(); privateHint(); }
    new MutationObserver(run).observe(document.body, { childList: true, subtree: true });
    run();
  });
  RAIO.onRoute(() => { run(); if (RAIO.on('fastJoin')) privateHint(); });
  RAIO.tweaks = { leftNav, toggleNavEdit, markOwned, friendUsernames, addOnTop, navButton, openSwitcher, runFastJoin, resolveTarget };
})();
