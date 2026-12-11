// Hover try-on: hold the mouse over any catalog item to see it rendered on your current avatar.
// Stack wear: add an item to your avatar without Roblox removing your other items or resetting their adjustments.
(function () {
  const RAIO = window.RAIO;
  const { el } = RAIO;
  const AV = 'https://avatar.roblox.com';
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

  // ---- your current avatar (cached for a minute) ----
  let avCache = null, avAt = 0;
  async function myAvatar(fresh) {
    if (!fresh && avCache && Date.now() - avAt < 60000) return avCache;
    const r = await fetch(`${AV}/v2/avatar/avatar`, { credentials: 'include' });
    if (!r.ok) throw new Error(r.status === 401 ? 'Sign in to Roblox to try items on.' : 'HTTP ' + r.status);
    avCache = await r.json(); avAt = Date.now();
    return avCache;
  }
  const hex = (h) => '#' + String(h || 'F8F8F8').replace('#', '');

  // ---- render an avatar definition with Roblox's own renderer ----
  // Item types you can only wear one of: trying one on replaces the one you wear
  const ONE_SLOT = new Set([2, 11, 12, 17, 18, 27, 28, 29, 30, 31, 48, 50, 51, 52, 53, 54, 55, 56, 79]);
  const MOVES = new Set([48, 50, 51, 52, 53, 54, 55, 56, 61]); // animations and emotes: a still picture can't show them
  // Roblox's own picture of an item or bundle (public, no sign-in)
  async function ownPicture(kind, id) {
    const url = kind === 'bundle'
      ? `https://thumbnails.roblox.com/v1/bundles/thumbnails?bundleIds=${id}&size=420x420&format=Png`
      : `https://thumbnails.roblox.com/v1/assets?assetIds=${id}&size=420x420&format=Png`;
    for (let i = 0; i < 6; i++) {
      const j = await (await fetch(url)).json().catch(() => ({}));
      const t = j.data?.[0];
      if (t?.state === 'Completed' && t.imageUrl) return t.imageUrl;
      if (t?.state === 'Blocked' || t?.state === 'Error') break;
      await sleep(1200);
    }
    throw new Error('Roblox has no picture of this item.');
  }
  // What to put on your avatar: [{ id, type }] (one asset, or every asset in a bundle)
  async function partsOf(kind, id) {
    if (kind !== 'bundle') return [{ id, type: await assetType(id) }];
    const r = await fetch(`https://catalog.roblox.com/v1/bundles/${id}/details`);
    if (!r.ok) throw new Error('HTTP ' + r.status);
    const d = await r.json();
    return (d.items || []).filter((i) => i.type === 'Asset').map((i) => ({ id: i.id, type: i.assetType || 0 }));
  }
  async function renderAvatar(add) {
    const av = await myAvatar();
    const replace = new Set(add.map((p) => p.type).filter((t) => ONE_SLOT.has(t)));
    // A dynamic head replaces the classic head and face, and the other way round
    if (replace.has(79)) { replace.add(17); replace.add(18); }
    if (replace.has(17) || replace.has(18)) replace.add(79);
    const keep = av.assets.filter((a) => !replace.has(a.assetType?.id) && !add.some((p) => p.id === a.id));
    const c = av.bodyColor3s || {};
    const body = {
      thumbnailConfig: { thumbnailId: 1, thumbnailType: '2d', size: '420x420' },
      avatarDefinition: {
        assets: [...keep.map((a) => (a.meta ? { id: a.id, meta: a.meta } : { id: a.id })), ...add.map((p) => ({ id: p.id }))],
        bodyColors: { headColor: hex(c.headColor3), torsoColor: hex(c.torsoColor3), leftArmColor: hex(c.leftArmColor3), rightArmColor: hex(c.rightArmColor3), leftLegColor: hex(c.leftLegColor3), rightLegColor: hex(c.rightLegColor3) },
        scales: av.scales,
        playerAvatarType: { playerAvatarType: av.playerAvatarType }
      }
    };
    for (let i = 0; i < 12; i++) {
      let j;
      try { j = await RAIO.post(`${AV}/v1/avatar/render`, body); }
      catch (e) { if (/429/.test(e.message)) { await sleep(2500); continue; } throw Object.assign(new Error(e.message), { refused: true }); }
      if (j.state === 'Completed' && j.imageUrl) return j.imageUrl;
      if (j.state === 'Blocked' || j.state === 'Error') throw Object.assign(new Error('blocked'), { refused: true });
      await sleep(1500);
    }
    throw new Error('Roblox took too long to render. Hover again in a moment.');
  }
  // Returns { url, note }: your avatar wearing it, or Roblox's own picture with a note saying why
  const renders = new Map(); // 'asset:1' / 'bundle:2' -> { at, p }
  function renderWith(id, kind = 'asset') {
    const key = kind + ':' + id;
    const hit = renders.get(key);
    if (hit && Date.now() - hit.at < 60000) return hit.p; // re-render after a minute (your avatar may have changed)
    const p = (async () => {
      const parts = await partsOf(kind, id);
      const av = await myAvatar();
      if (kind !== 'bundle' && av.assets.some((a) => a.id === id)) return { url: await ownPicture(kind, id), note: 'You are already wearing this.' };
      const wearable = parts.filter((x) => !MOVES.has(x.type));
      if (!wearable.length) {
        const emote = parts.some((x) => x.type === 61);
        return { url: await ownPicture(kind, id), note: (emote ? 'Emotes' : 'Animations') + ' only move in experiences, so they can\'t be shown on your avatar in a picture. This is Roblox\'s own picture of it.' };
      }
      try {
        const url = await renderAvatar(wearable);
        return { url, note: wearable.length < parts.length ? 'Shown on your avatar without its animations (a picture can\'t move).' : '' };
      } catch (e) {
        if (!e.refused) throw e;
        return { url: await ownPicture(kind, id), note: 'Roblox couldn\'t put this on your avatar, so this is its own picture of it.' };
      }
    })();
    renders.set(key, { at: Date.now(), p });
    p.catch(() => renders.delete(key));
    return p;
  }

  // ---- hover card ----
  const card = el('div', { class: 'raio-tryon', style: { display: 'none' } });
  let hoverTimer, hoverId = 0, lastXY = [0, 0];
  const place = () => {
    const [x, y] = lastXY, w = 240, h = 290;
    card.style.left = Math.min(window.innerWidth - w - 12, x + 18) + 'px';
    card.style.top = Math.max(8, Math.min(window.innerHeight - h - 12, y - h / 2)) + 'px';
  };
  const hide = () => { clearTimeout(hoverTimer); hoverId = 0; card.style.display = 'none'; };

  function linkId(a) {
    const m = /\/(?:catalog|marketplace\/asset)\/(\d+)/i.exec(a?.getAttribute('href') || '');
    return m ? Number(m[1]) : 0;
  }
  function bundleId(a) {
    const m = /\/(?:bundles|marketplace\/bundle)\/(\d+)/i.exec(a?.getAttribute('href') || '');
    return m ? Number(m[1]) : 0;
  }
  // Card names: the title, else the name text without button labels like "Add"
  function cardTitle(a) {
    const t = a.getAttribute('title') || a.querySelector('[title]')?.getAttribute('title');
    if (t) return t.trim().slice(0, 80);
    const named = a.querySelector('[class*="name" i]')?.textContent || a.querySelector('img[alt]')?.getAttribute('alt');
    if (named && named.trim()) return named.trim().slice(0, 80);
    const lines = (a.innerText || a.textContent || '').split('\n').map((l) => l.trim()).filter((l) => l && !/^(add|remove|wear|try on|buy|limited|\d[\d,.]*k?\+?)$/i.test(l));
    return (lines[0] || '').replace(/^(add|remove)(?=\S)/i, '').slice(0, 80);
  }

  async function showFor(id, name, kind = 'asset') {
    const key = kind + ':' + id;
    hoverId = key;
    card.replaceChildren(el('div', { class: 'raio-tryon-img' }, el('div', { class: 'raio-muted raio-small' }, 'Trying it on…')), el('div', { class: 'raio-small raio-tryon-name' }, name || (kind === 'bundle' ? 'Bundle ' : 'Item ') + id));
    card.style.display = ''; place();
    try {
      const r = await renderWith(id, kind);
      if (hoverId !== key) return;
      card.firstChild.replaceChildren(el('img', { src: r.url, alt: '' }));
      if (r.note) card.append(el('div', { class: 'raio-small raio-muted raio-tryon-note' }, r.note));
    } catch (e) { if (hoverId === key) card.firstChild.replaceChildren(el('div', { class: 'raio-muted raio-small' }, /^HTTP|fetch/i.test(e.message) ? 'Roblox could not load this item (' + e.message + '). Hover again in a moment.' : e.message)); }
  }

  function initHover() {
    document.body.append(card);
    document.addEventListener('mouseover', (e) => {
      if (!RAIO.on('hoverTryOn') || !RAIO.myUserId()) return;
      const a = e.target.closest?.('a[href]');
      const bid = bundleId(a), id = bid || linkId(a), kind = bid ? 'bundle' : 'asset';
      if (!id || a.closest('.raio-tryon, .raio-panel-head, .raio-dl-box, .raio-avside, .raio-outfit-detail')) return;
      if (kind + ':' + id === hoverId) return;
      clearTimeout(hoverTimer);
      // only item cards (with a picture), not plain text links
      if (!a.querySelector('img') && !a.closest('.item-card, .catalog-item-container, .raio-inv-card, [class*="item-card"]')) return;
      const name = cardTitle(a);
      hoverTimer = setTimeout(() => showFor(id, name, kind), Number(RAIO.settings.hoverTryOnDelay) || 600);
    }, true);
    document.addEventListener('mouseout', (e) => {
      const a = e.target.closest?.('a[href]');
      if (a && !a.contains(e.relatedTarget)) hide();
    }, true);
    document.addEventListener('mousemove', (e) => { lastXY = [e.clientX, e.clientY]; if (card.style.display !== 'none') place(); }, { passive: true });
    document.addEventListener('scroll', hide, { passive: true, capture: true });
  }

  // ---- stack wear: add one item, keep everything else and its adjustments ----
  async function stackWear(id) {
    const av = await myAvatar(true);
    if (av.assets.some((a) => a.id === id)) return 'You are already wearing this.';
    const item = { id };
    // Layered clothing needs a layer order; put the new piece on the outside
    try {
      const d = await RAIO.post('https://catalog.roblox.com/v1/catalog/items/details', { items: [{ itemType: 'Asset', id: Number(id) }] });
      if ([64, 65, 66, 67, 68, 69, 70, 71, 72].includes(d.data?.[0]?.assetType)) item.meta = { order: Math.max(0, ...av.assets.map((a) => a.meta?.order ?? 0)) + 1, version: 1 };
    } catch {}
    const assets = [...av.assets, item];
    const r = await RAIO.post(`${AV}/v2/avatar/set-wearing-assets`, { assets: assets.map((a) => (a.meta ? { id: a.id, meta: a.meta } : { id: a.id })) });
    avCache = null; renders.clear();
    const bad = r.invalidAssetIds || [];
    if (bad.includes(id)) return 'Roblox refused it: you don\'t own it, or you are at Roblox\'s limit for that item type.';
    await RAIO.post(`${AV}/v1/avatar/redraw-thumbnail`, {}).catch(() => {});
    return bad.length ? `Added. Roblox took off ${bad.length} other item(s) that broke its limits.` : 'Added. Nothing else was removed and your adjustments were kept.';
  }

  // Button on item pages
  async function itemButton(id) {
    if (!RAIO.on('stackWear') || !(await RAIO.myUserIdAsync())) return;
    const host = await RAIO.waitFor('.raio-market, .item-details-name-row, #item-info-container-frontend h1', 10000);
    if (!host || document.querySelector(`.raio-stack[data-id="${id}"]`)) return;
    document.querySelectorAll('.raio-stack').forEach((n) => n.remove());
    const b = el('button', { class: 'raio-btn raio-stack', type: 'button', 'data-id': id, title: 'Adds this item without taking off your other items or resetting their position, rotation and scale.' }, '＋ Wear (keep my other items)');
    b.onclick = async () => { b.disabled = true; try { RAIO.toast(await stackWear(id)); } catch (e) { RAIO.toast('Failed: ' + e.message); } b.disabled = false; };
    host.after(b);
  }

  // Stack mode on the avatar editor. With the "Stack" switch on (or Alt held), clicking an accessory adds it
  // instead of Roblox swapping it with the one you wear, and clicking one you wear takes it off.
  // Clothing that only fits one at a time (shirts, faces, bodies, animations) still goes to Roblox as normal.
  // ---- Roblox's own "Advanced" accessory dialog ----
  // The editor's Advanced Options dialog takes a list of accessory IDs with no per-type limit. Filling it in and
  // pressing Save (hidden, in a blink) lets Roblox's editor make the change itself: no reload, and its own
  // list stays right, so the next normal click doesn't undo it. Returns null when the dialog isn't there.
  const ADV_TYPES = new Set([8, 41, 42, 43, 44, 45, 46, 47]); // what the dialog holds: accessories
  const ownText = (n) => [...n.childNodes].filter((c) => c.nodeType === 3).map((c) => c.textContent).join('').trim();
  const isShown = (n) => { const r = n.getBoundingClientRect(); return r.width > 0 && r.height > 0; };
  function advancedTrigger() {
    for (const n of document.querySelectorAll('button, a, [role="button"], span, div')) {
      if (n.closest('[class*="raio-"]') || !/^advanced$/i.test(ownText(n) || (n.children.length ? '' : n.textContent.trim()))) continue;
      if (isShown(n)) return n.closest('button, a, [role="button"]') || n;
    }
    return null;
  }
  function advancedDialog() {
    for (const n of document.querySelectorAll('h1, h2, h3, h4, h5, div, span, p')) {
      if (!/^advanced options$/i.test(ownText(n) || (n.children.length ? '' : n.textContent.trim())) || n.closest('[class*="raio-"]')) continue;
      let box = n.closest('[role="dialog"], [aria-modal="true"], [class*="modal" i], [class*="dialog" i]');
      if (!box) { box = n; while (box.parentElement && !box.querySelector('input') ) box = box.parentElement; }
      if (box?.querySelector('input')) return box;
    }
    return null;
  }
  const setInput = (inp, v) => {
    // React keeps its own copy of an input's value: use the native setter, then announce the change
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(inp, v);
    inp.dispatchEvent(new Event('input', { bubbles: true }));
    inp.dispatchEvent(new Event('change', { bubbles: true }));
  };
  const buttonIn = (box, re) => [...box.querySelectorAll('button, [role="button"]')].find((b) => re.test(b.textContent.trim()));
  let advQueue = Promise.resolve();
  function advanced(id, action) { // action: 'add' | 'remove' | 'toggle'
    const run = advQueue.then(() => advancedNow(id, action));
    advQueue = run.catch(() => {});
    return run;
  }
  async function advancedNow(id, action) {
    const trigger = advancedTrigger();
    if (!trigger) return null;
    const hide = el('style', { class: 'raio-adv-hide' }, '[data-raio-advbox]{opacity:0 !important;pointer-events:none !important}');
    document.head.append(hide);
    let box = null;
    const veil = new MutationObserver(() => { // hide the dialog the moment it appears, so it never flashes
      const b = advancedDialog();
      if (b) { b.setAttribute('data-raio-advbox', ''); let up = b.parentElement; for (let i = 0; up && i < 4; i++, up = up.parentElement) if (getComputedStyle(up).position === 'fixed') up.setAttribute('data-raio-advbox', ''); }
    });
    veil.observe(document.body, { childList: true, subtree: true });
    try {
      trigger.click();
      for (let t = 0; t < 3000 && !(box = advancedDialog()); t += 50) await sleep(50);
      if (!box) return null;
      const inputs = () => [...box.querySelectorAll('input')].filter((i) => i.type !== 'hidden' && i.type !== 'checkbox');
      const worn = inputs().find((i) => i.value.trim() === String(id));
      let did;
      if (worn && action !== 'add') { setInput(worn, ''); did = 'removed'; }
      else if (worn) { did = 'already'; }
      else if (action === 'remove') { did = 'notworn'; }
      else {
        let empty = inputs().find((i) => !i.value.trim());
        if (!empty) { const add = buttonIn(box, /^\+|add/i); add?.click(); await sleep(100); empty = inputs().find((i) => !i.value.trim()); }
        if (!empty) throw new Error('the Advanced dialog has no free slot');
        setInput(empty, String(id)); did = 'added';
      }
      if (did === 'already' || did === 'notworn') { buttonIn(box, /^cancel$/i)?.click() || box.querySelector('[aria-label*="close" i]')?.click(); return did; }
      await sleep(30); // let React take in the new value
      const save = buttonIn(box, /^save$/i);
      if (!save) throw new Error('no Save button in the Advanced dialog');
      save.click();
      for (let t = 0; t < 6000 && box.isConnected && isShown(box); t += 50) await sleep(50);
      if (box.isConnected && isShown(box)) {
        const why = (box.querySelector('[class*="error" i], [role="alert"], [class*="invalid" i]')?.textContent || '').trim();
        buttonIn(box, /^cancel$/i)?.click();
        throw new Error(why || 'Roblox did not accept it');
      }
      avCache = null; renders.clear();
      return did;
    } finally {
      veil.disconnect();
      document.querySelectorAll('[data-raio-advbox]').forEach((n) => n.removeAttribute('data-raio-advbox'));
      setTimeout(() => hide.remove(), 300);
    }
  }

  const STACKABLE = new Set([8, 41, 42, 43, 44, 45, 46, 47, 57, 58, 64, 65, 66, 67, 68, 69, 70, 71, 72]);
  const CARD_SEL = '.item-card, [class*="item-card" i], [class*="itemcard" i], [class*="ItemTile"], [class*="item-tile" i]';
  let stackOn = false, bypass = false, stackedSinceLoad = 0;
  const typeCache = {};
  async function assetType(id) {
    if (typeCache[id]) return typeCache[id];
    try {
      const d = await RAIO.post('https://catalog.roblox.com/v1/catalog/items/details', { items: [{ itemType: 'Asset', id: Number(id) }] });
      if (d.data?.[0]?.assetType) return (typeCache[id] = d.data[0].assetType);
    } catch {}
    try { return (typeCache[id] = (await RAIO.api.assetDetails(id)).AssetTypeId); } catch { return 0; }
  }
  const cardName = (card) => (card.getAttribute('title') || card.querySelector('[title]')?.getAttribute('title')
    || card.querySelector('[class*="name" i]')?.textContent || card.querySelector('img[alt]')?.getAttribute('alt') || '').trim();
  async function cardId(card) {
    const id = linkId(card.querySelector('a[href*="/catalog/"], a[href*="/marketplace/asset/"]'))
      || Number(card.dataset.assetId || card.dataset.itemId || card.querySelector('[data-asset-id], [data-item-id]')?.dataset.assetId || card.querySelector('[data-item-id]')?.dataset.itemId || 0);
    if (id) return id;
    // No link on the card: match its name against the items you own
    if (!RAIO.avatarTools) return 0;
    const all = await RAIO.avatarTools.owned();
    const name = cardName(card).toLowerCase();
    if (name) { const same = all.filter((i) => i.name.toLowerCase() === name); if (same.length === 1) return same[0].id; }
    // Tiles with no name element: the longest owned item name found in the tile's text (names may be cut with "…")
    const text = (card.innerText || card.textContent || '').toLowerCase().replace(/\s+/g, ' ').trim();
    if (!text) return 0;
    const cut = text.split(/\.\.\.|…/)[0].trim();
    const hits = all.filter((i) => { const n = i.name.toLowerCase(); return text.includes(n) || (cut.length >= 8 && n.startsWith(cut)); })
      .sort((a, b) => b.name.length - a.name.length);
    return hits.length && (hits.length === 1 || hits[0].name.length > hits[1].name.length) ? hits[0].id : 0;
  }
  function stackBar() {
    if (document.querySelector('.raio-stackbar')) return;
    const sw = el('button', { type: 'button', class: 'raio-chip', title: 'When on, clicking an accessory adds it to the ones you wear instead of replacing them (for example 2 hairs or 3 back items). Click a worn one to take it off. Roblox\'s own limits still apply.' });
    const note = el('span', { class: 'raio-small raio-muted' });
    const sync = () => { sw.textContent = stackOn ? '🧷 Stack accessories: ON' : '🧷 Stack accessories: off'; sw.classList.toggle('raio-chip-on', stackOn); };
    sw.onclick = () => { stackOn = !stackOn; RAIO.local.set('avStackMode', stackOn); sync(); };
    RAIO.stackSync = sync;
    sync();
    const bar = el('div', { class: 'raio-row raio-stackbar' }, sw, note);
    RAIO.stackNote = (n) => {
      note.replaceChildren(n ? `${n} change${n === 1 ? '' : 's'} saved. Roblox's own item list doesn't know yet: ` : '',
        n ? el('a', { href: '#', onclick: (e) => { e.preventDefault(); location.reload(); } }, 'reload to sync it') : '',
        n ? ' before using it normally.' : '');
    };
    // Inside the search bar when it's there, otherwise above the item list
    const put = () => { const search = document.querySelector('.raio-av-search'); if (search) search.prepend(bar); else RAIO.avatarTools?.placeAboveItems(bar, 1); };
    RAIO.waitFor('.raio-av-search', RAIO.on('avatarSearch') ? 22000 : 1).then(() => {
      put();
      // The new editor redraws its page and can throw the switch away: put it back
      const keep = setInterval(() => {
        if (!/^\/my\/avatar/i.test(location.pathname)) { clearInterval(keep); bar.remove(); return; }
        if (!bar.isConnected || !bar.getBoundingClientRect().height) put();
      }, 1000);
    });
  }
  // only: from the "No … limits" settings, the item types to stack (others go to Roblox); null = Stack mode / Alt
  async function stackClick(card, target = card, only = null) {
    const passOn = () => { bypass = true; try { target.click(); } finally { bypass = false; } }; // let Roblox do it
    const id = await cardId(card);
    if (!id) { if (!only) RAIO.toast('Could not tell which item this is, so Roblox wore it the normal way.'); return passOn(); }
    const t = await assetType(id);
    if (only ? !only.has(t) : (t && !STACKABLE.has(t))) return passOn(); // one-at-a-time item
    card.classList.add('raio-stack-busy');
    // Accessories: through Roblox's own Advanced dialog when the editor shows it (instant, no limit, no reload)
    if (ADV_TYPES.has(t)) {
      try {
        const did = await advanced(id, 'toggle');
        if (did) {
          card.classList.toggle('raio-stack-worn', did === 'added');
          RAIO.toast(did === 'added' ? 'Added. Your other items stayed on.' : did === 'removed' ? 'Taken off. Your other items stayed on.' : 'You are already wearing this.');
          card.classList.remove('raio-stack-busy');
          return;
        }
      } catch (e) { RAIO.toast('Failed: ' + e.message); card.classList.remove('raio-stack-busy'); return; }
    }
    try {
      const av = await myAvatar(true);
      let msg;
      if (av.assets.some((x) => x.id === id)) {
        const r = await RAIO.post(`${AV}/v2/avatar/set-wearing-assets`, { assets: av.assets.filter((x) => x.id !== id).map((x) => (x.meta ? { id: x.id, meta: x.meta } : { id: x.id })) });
        avCache = null; renders.clear();
        msg = (r.invalidAssetIds || []).length ? 'Taken off (Roblox also removed items that broke its limits).' : 'Taken off. Your other items stayed on.';
        card.classList.remove('raio-stack-worn');
      } else {
        msg = await stackWear(id);
        if (/^Added/.test(msg)) card.classList.add('raio-stack-worn');
      }
      const now = await myAvatar(true).catch(() => null);
      const sameType = now ? now.assets.filter((x) => x.assetType?.id === t).length : 0;
      RAIO.toast(msg + (t && sameType ? ` You now wear ${sameType} of this type.` : ''));
      RAIO.stackNote?.(++stackedSinceLoad);
      RAIO.avatarTools?.redrawPreview().catch(() => {});
    } catch (e) { RAIO.toast('Failed: ' + e.message); }
    card.classList.remove('raio-stack-busy');
  }
  // Saved outfits and characters are whole looks, not items: their tiles always go straight to Roblox
  const LOOKS = /\b(outfits?|characters?|costumes?|creations?|looks?)\b/i;
  function inLooks(card) {
    if (LOOKS.test(location.hash + ' ' + location.search)) return true;
    if (card.querySelector('a[href*="/outfits/" i], a[href*="/looks/" i], a[href*="outfitId" i]')) return true;
    // The editor tab or menu entry that is open right now
    const grid = RAIO.avatarTools?.findItemGrid();
    for (const n of document.querySelectorAll('[role="tab"][aria-selected="true"], [aria-current="page"], [aria-current="true"], [aria-selected="true"], [class*="selected" i], [class*="active" i]')) {
      if (card.contains(n) || n.contains(card) || grid?.contains(n) || n.closest(CARD_SEL) || n.closest('.raio-avatar, .raio-av-search, .raio-stackbar, .raio-panel')) continue; // a worn item's name is not a tab
      const t = (n.textContent || '').trim();
      if (t && t.length <= 30 && LOOKS.test(t) && n.getBoundingClientRect().width > 0) return true;
    }
    return false;
  }
  function initEditorStack() {
    RAIO.local.get('avStackMode', false).then((v) => { stackOn = !!v; RAIO.stackSync?.(); });
    document.addEventListener('click', (e) => {
      if (bypass || !/^\/my\/avatar/i.test(location.pathname)) return;
      const forced = (e.altKey || stackOn) && RAIO.on('stackWear');
      // The "No accessory / layered clothing limits" settings use this same path (it knows the new editor's tiles)
      const only = forced ? null : new Set([...(RAIO.on('noAccessoryLimits') ? ADV_TYPES : []), ...(RAIO.on('noLayeredLimits') ? [64, 65, 66, 67, 68, 69, 70, 71, 72] : [])]);
      if (!forced && !only.size) return;
      // The whole tile, not an inner part: class names like item-card-thumb / item-card-name also match
      let card = e.target.closest('li.item-card, .item-card-container, [data-item-id], [data-asset-id]') || e.target.closest(CARD_SEL);
      while (card && !card.querySelector('a[href*="/catalog/"]')) {
        const up = card.parentElement?.closest(CARD_SEL);
        if (!up || up.querySelectorAll('img').length > 1) break; // never climb to the whole grid
        card = up;
      }
      if (!card) { const grid = RAIO.avatarTools?.findItemGrid(); if (grid) card = [...grid.children].find((c) => c.contains(e.target)) || null; }
      if (!card || card.closest('.raio-av-search, .raio-avatar, .raio-panel, .raio-stackbar, .raio-tryon')) return;
      if (inLooks(card)) return; // wearing a saved outfit or character: Roblox does it as usual
      // Small buttons inside a card (info, settings, ⋯) keep working
      const inner = e.target.closest('button, a, [role="button"]');
      if (inner && inner !== card && card.contains(inner) && /info|setting|more|menu|option|link/i.test((inner.className || '') + ' ' + (inner.getAttribute('aria-label') || ''))) return;
      e.preventDefault(); e.stopPropagation(); e.stopImmediatePropagation();
      stackClick(card, e.target, only);
    }, true);
  }

  RAIO.ready.then(() => { initHover(); initEditorStack(); });
  RAIO.onRoute((loc) => {
    hide();
    const m = /^\/(?:catalog|marketplace\/asset)\/(\d+)/i.exec(loc.pathname);
    if (m) itemButton(Number(m[1]));
    // The new editor page has no user id tag: wait for Roblox to say who is signed in
    if (/^\/my\/avatar/i.test(loc.pathname) && RAIO.on('stackWear')) RAIO.myUserIdAsync().then((me) => { if (me && /^\/my\/avatar/i.test(location.pathname)) stackBar(); });
  });
  RAIO.tryon = { renderWith, stackWear, advanced };
})();
