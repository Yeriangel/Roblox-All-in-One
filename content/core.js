// Core helpers shared by every content module.
(function () {
  const RAIO = (window.RAIO = window.RAIO || {});
  const { DEFAULTS } = window.RAIO_FEATURES;

  RAIO.settings = { ...DEFAULTS };
  RAIO.ready = window.RAIO_FEATURES.loadSettings().then((settings) => {
    RAIO.settings = settings;
    return RAIO.settings;
  });
  RAIO.on = (id) => !!RAIO.settings[id];

  const listeners = [];
  RAIO.onSettings = (fn) => listeners.push(fn);
  chrome.storage.onChanged.addListener((c, area) => {
    const next = window.RAIO_FEATURES.changedSettings(c, area, RAIO.settings);
    if (!next) return;
    RAIO.settings = next;
    listeners.forEach((fn) => { try { fn(RAIO.settings); } catch (e) { console.error('[RAIO]', e); } });
  });

  // ---- DOM helpers ----
  RAIO.el = (tag, attrs = {}, ...kids) => {
    const n = document.createElement(tag);
    for (const [k, v] of Object.entries(attrs || {})) {
      if (v == null || v === false) continue;
      if (k === 'class') n.className = v;
      else if (k === 'style' && typeof v === 'object') Object.assign(n.style, v);
      else if (k.startsWith('on') && typeof v === 'function') n.addEventListener(k.slice(2), v);
      else n.setAttribute(k, v === true ? '' : v);
    }
    for (const k of kids.flat()) if (k != null && k !== false) n.append(k.nodeType ? k : String(k));
    return n;
  };

  RAIO.waitFor = (selector, timeout = 15000) => new Promise((resolve) => {
    const found = document.querySelector(selector);
    if (found) return resolve(found);
    const obs = new MutationObserver(() => {
      const f = document.querySelector(selector);
      if (f) { obs.disconnect(); resolve(f); }
    });
    obs.observe(document.documentElement, { childList: true, subtree: true });
    setTimeout(() => { obs.disconnect(); resolve(null); }, timeout);
  });

  RAIO.toast = (text) => {
    const t = RAIO.el('div', { class: 'raio-toast' }, text);
    document.body.append(t);
    setTimeout(() => t.classList.add('raio-toast-out'), 1600);
    setTimeout(() => t.remove(), 2000);
  };

  RAIO.copy = async (text) => {
    try { await navigator.clipboard.writeText(String(text)); }
    catch {
      const ta = RAIO.el('textarea', { style: { position: 'fixed', opacity: '0' } }, String(text));
      document.body.append(ta); ta.select(); document.execCommand('copy'); ta.remove();
    }
    const t = String(text); RAIO.toast('Copied ' + (t.length > 40 ? t.slice(0, 40) + '…' : t));
  };

  RAIO.saveBlob = (blob, filename) => {
    const url = URL.createObjectURL(blob);
    const a = RAIO.el('a', { href: url, download: filename });
    document.body.append(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 30000);
  };

  // Roblox's page CSP allows data: images but not blob:, so images are shown as data URLs.
  RAIO.dataUrl = (bytes, mime) => new Promise((res) => {
    const r = new FileReader();
    r.onload = () => res(r.result);
    r.readAsDataURL(new Blob([bytes], { type: mime }));
  });

  RAIO.fmt = (n) => (n == null || n < 0 ? '—' : Number(n).toLocaleString());
  RAIO.date = (s) => (s ? new Date(s).toLocaleString() : '—');

  // ---- Network helpers (request queue with cache) ----
  const cache = new Map();
  let active = 0;
  const queue = [];
  const MAX_CONCURRENT = 4;
  const pump = () => {
    while (active < MAX_CONCURRENT && queue.length) {
      const job = queue.shift();
      active++;
      job().finally(() => { active--; pump(); });
    }
  };
  const enqueue = (fn) => new Promise((res, rej) => { queue.push(() => fn().then(res, rej)); pump(); });

  RAIO.fetchJson = (url, { cacheKey = url, retries = 2, cache: useCache = true } = {}) => {
    if (useCache && cache.has(cacheKey)) return cache.get(cacheKey);
    const p = enqueue(async () => {
      for (let i = 0; ; i++) {
        const r = await fetch(url, { credentials: 'include' });
        if (r.status === 429 && i < retries) { await new Promise((s) => setTimeout(s, 1500 * (i + 1))); continue; }
        if (!r.ok) {
          let msg = r.status + '';
          try { msg += ' ' + ((await r.json()).errors?.[0]?.message || ''); } catch {}
          throw new Error(msg.trim());
        }
        return r.json();
      }
    });
    if (!useCache) return p;
    cache.set(cacheKey, p);
    p.catch(() => cache.delete(cacheKey));
    return p;
  };

  RAIO.fetchBytes = (url) => enqueue(async () => {
    const r = await fetch(url, { credentials: url.includes('roblox.com') ? 'include' : 'omit' });
    if (!r.ok) throw new Error('HTTP ' + r.status);
    return new Uint8Array(await r.arrayBuffer());
  });

  // POST with Roblox's CSRF token dance (first 403 hands back the token).
  let csrf = document.querySelector('meta[name="csrf-token"]')?.dataset.token || '';
  RAIO.post = async (url, body) => {
    for (let i = 0; i < 2; i++) {
      const r = await fetch(url, {
        method: 'POST', credentials: 'include',
        headers: { 'Content-Type': 'application/json', 'X-CSRF-TOKEN': csrf },
        body: JSON.stringify(body)
      });
      if (r.status === 403 && r.headers.get('x-csrf-token')) { csrf = r.headers.get('x-csrf-token'); continue; }
      if (!r.ok) throw new Error('HTTP ' + r.status);
      return r.json();
    }
    throw new Error('CSRF token rejected');
  };
  // Signed-in user id. Older Roblox pages carry it in a meta tag; the new pages (like the avatar editor) may not,
  // so it is also asked from Roblox once and remembered for this page.
  let cachedUid = null, uidAsk = null;
  RAIO.myUserId = () => Number(document.querySelector('meta[name="user-data"]')?.dataset.userid) || cachedUid;
  RAIO.myUserIdAsync = async () => {
    const id = RAIO.myUserId();
    if (id) return id;
    uidAsk = uidAsk || fetch('https://users.roblox.com/v1/users/authenticated', { credentials: 'include' })
      .then((r) => (r.ok ? r.json() : null)).then((j) => { cachedUid = Number(j?.id) || null; if (!cachedUid) uidAsk = null; return cachedUid; })
      .catch(() => { uidAsk = null; return null; });
    return uidAsk;
  };
  if (!RAIO.myUserId() && /(^|\.)roblox\.com$/.test(location.hostname)) RAIO.myUserIdAsync();

  RAIO.local = {
    get: async (k, d) => ((await chrome.storage.local.get(k))[k] ?? d),
    set: (k, v) => chrome.storage.local.set({ [k]: v })
  };

  RAIO.bg = (msg) => new Promise((res) => chrome.runtime.sendMessage(msg, (r) => res(r || { ok: false, error: chrome.runtime.lastError?.message })));

  // ---- Roblox API wrappers ----
  RAIO.api = {
    assetDetails: (id) => RAIO.fetchJson(`https://economy.roblox.com/v2/assets/${id}/details`),
    group: (id) => RAIO.fetchJson(`https://groups.roblox.com/v1/groups/${id}`),
    user: (id) => RAIO.fetchJson(`https://users.roblox.com/v1/users/${id}`),
    bundle: (id) => RAIO.fetchJson(`https://catalog.roblox.com/v1/bundles/${id}/details`),
    // Signed CDN location of an asset file (works for any asset the signed-in user may load)
    assetLocation: async (id) => {
      const j = await RAIO.fetchJson(`https://assetdelivery.roblox.com/v2/asset/?id=${id}`);
      if (!j.locations?.length) throw new Error(j.errors?.[0]?.message || 'No file location');
      return { url: j.locations[0].location, assetTypeId: j.assetTypeId };
    },
    assetBytes: async (id) => RAIO.fetchBytes((await RAIO.api.assetLocation(id)).url),
    thumbnails: async (ids, size = '150x150') => {
      const out = {};
      for (let i = 0; i < ids.length; i += 100) {
        const chunk = ids.slice(i, i + 100);
        try {
          const j = await RAIO.fetchJson(`https://thumbnails.roblox.com/v1/assets?assetIds=${chunk.join(',')}&returnPolicy=PlaceHolder&size=${size}&format=Png&isCircular=false`);
          for (const d of j.data || []) out[d.targetId] = d.imageUrl;
        } catch {}
      }
      return out;
    },
    // 3D thumbnail metadata (obj/mtl/textures hashes). Retries while Roblox renders it.
    thumb3d: async (kind, id) => {
      const url = kind === 'bundle'
        ? `https://thumbnails.roblox.com/v1/bundles/thumbnails-3d?bundleId=${id}` // not all bundles support this
        : kind === 'avatar' ? `https://thumbnails.roblox.com/v1/users/avatar-3d?userId=${id}`
        : kind === 'outfit' ? `https://thumbnails.roblox.com/v1/users/outfit-3d?outfitId=${id}`
        : `https://thumbnails.roblox.com/v1/assets-thumbnail-3d?assetId=${id}`;
      for (let i = 0; i < 8; i++) {
        const r = await fetch(url, { credentials: 'include' });
        const j = await r.json();
        if (j.state === 'Completed' && j.imageUrl) return j.imageUrl;
        if (j.state === 'Blocked' || j.state === 'Error' || !r.ok) throw new Error('3D render ' + (j.state || r.status));
        await new Promise((s) => setTimeout(s, 1500));
      }
      throw new Error('3D render timed out');
    }
  };

  RAIO.ASSET_TYPES = {
    1: 'Image', 2: 'T-Shirt', 3: 'Audio', 4: 'Mesh', 5: 'Lua', 8: 'Hat', 9: 'Place', 10: 'Model', 11: 'Shirt', 12: 'Pants',
    13: 'Decal', 17: 'Head', 18: 'Face', 19: 'Gear', 21: 'Badge', 24: 'Animation', 27: 'Torso', 28: 'Right Arm', 29: 'Left Arm',
    30: 'Left Leg', 31: 'Right Leg', 32: 'Package', 34: 'Game Pass', 38: 'Plugin', 40: 'MeshPart', 41: 'Hair Accessory',
    42: 'Face Accessory', 43: 'Neck Accessory', 44: 'Shoulder Accessory', 45: 'Front Accessory', 46: 'Back Accessory',
    47: 'Waist Accessory', 48: 'Climb Animation', 49: 'Death Animation', 50: 'Fall Animation', 51: 'Idle Animation',
    52: 'Jump Animation', 53: 'Run Animation', 54: 'Swim Animation', 55: 'Walk Animation', 56: 'Pose Animation',
    57: 'Ear Accessory', 58: 'Eye Accessory', 61: 'Emote', 62: 'Video', 64: 'T-Shirt Accessory', 65: 'Shirt Accessory',
    66: 'Pants Accessory', 67: 'Jacket Accessory', 68: 'Sweater Accessory', 69: 'Shorts Accessory', 70: 'Left Shoe Accessory',
    71: 'Right Shoe Accessory', 72: 'Dress Skirt Accessory', 73: 'Font Family', 76: 'Eyebrow Accessory', 77: 'Eyelash Accessory',
    78: 'Mood Animation', 79: 'Dynamic Head', 88: 'Face Makeup', 89: 'Lip Makeup', 90: 'Eye Makeup'
  };

  // Esc closes the top extension dialog
  // Simple dialog: title + body, closes on backdrop click, ✕ or Esc
  RAIO.modal = (title, body) => {
    const close = () => wrap.remove();
    const wrap = RAIO.el('div', { class: 'raio-modal' },
      RAIO.el('div', { class: 'raio-modal-box raio-dl-box' },
        RAIO.el('div', { class: 'raio-modal-head' }, RAIO.el('b', {}, title), RAIO.el('button', { class: 'raio-btn raio-btn-ghost raio-btn-xs', type: 'button', onclick: close }, '✕')),
        RAIO.el('div', { class: 'raio-modal-body' }, body)));
    wrap.addEventListener('click', (e) => { if (e.target === wrap) close(); });
    document.body.append(wrap);
    return wrap;
  };
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape') { const m = [...document.querySelectorAll('.raio-modal')].pop(); if (m) { m.click(); m.remove(); } } });

  // ---- SPA route watcher ----
  const routeFns = [];
  RAIO.onRoute = (fn) => { routeFns.push(fn); RAIO.ready.then(() => fn(location)); };
  // Hash-only changes (Roblox tabs like #!/about) are not new pages
  const routeKey = () => location.origin + location.pathname + location.search;
  let last = routeKey();
  setInterval(() => {
    if (routeKey() === last) return;
    last = routeKey();
    routeFns.forEach((fn) => { try { fn(location); } catch (e) { console.error('[RAIO]', e); } });
  }, 500);

  chrome.runtime.onMessage.addListener((msg) => { if (msg.type === 'copy') RAIO.copy(msg.text); });
})();

// ---- Launch a game with the account signed in to this browser (like Roblox's Play button) ----
// t: { placeId, gameId?, accessCode?, linkCode?, name? }. roblox:// links would use whatever account the
// Roblox app remembers, so this asks Roblox for a one-time launch ticket for the browser's account instead.
(function () {
  const RAIO = window.RAIO;
  let csrf = document.querySelector('meta[name="csrf-token"]')?.dataset.token || '';
  async function ticket() {
    for (let i = 0; i < 2; i++) {
      const r = await fetch('https://auth.roblox.com/v1/authentication-ticket', { method: 'POST', credentials: 'include', headers: { 'Content-Type': 'application/json', 'X-CSRF-TOKEN': csrf, RBXAuthenticationNegotiation: '1' }, body: '{}' });
      if (r.status === 403 && r.headers.get('x-csrf-token')) { csrf = r.headers.get('x-csrf-token'); continue; }
      return r.headers.get('rbx-authentication-ticket');
    }
    return null;
  }
  const trackerId = () => /browserid=(\d+)/.exec(document.cookie)?.[1] || String(Math.floor(Math.random() * 1e12));
  // Builds the URL that starts Roblox (no side effects), so it can be checked
  RAIO.launchUrl = async (t) => {
    const placeId = Number(t.placeId);
    let req;
    if (t.accessCode) req = `request=RequestPrivateGame&placeId=${placeId}&accessCode=${encodeURIComponent(t.accessCode)}`;
    else if (t.linkCode) req = `request=RequestPrivateGame&placeId=${placeId}&linkCode=${encodeURIComponent(t.linkCode)}`;
    else if (t.gameId) req = `request=RequestGameJob&placeId=${placeId}&gameId=${encodeURIComponent(t.gameId)}`;
    else req = `request=RequestGame&placeId=${placeId}`;
    let tk = null;
    try { tk = await ticket(); } catch {}
    if (!tk) { // not signed in, or Roblox refused: fall back to the app's own login
      const extra = t.accessCode ? `&accessCode=${t.accessCode}` : t.linkCode ? `&linkCode=${t.linkCode}` : t.gameId ? `&gameInstanceId=${t.gameId}` : '';
      return `roblox://experiences/start?placeId=${placeId}${extra}`;
    }
    const bt = trackerId();
    const launcher = `https://www.roblox.com/Game/PlaceLauncher.ashx?${req}&browserTrackerId=${bt}&isPlayTogetherGame=false&joinAttemptId=${crypto.randomUUID()}&joinAttemptOrigin=PlayButton`;
    return `roblox-player:1+launchmode:play+gameinfo:${tk}+launchtime:${Date.now()}+placelauncherurl:${encodeURIComponent(launcher)}+browsertrackerid:${bt}+robloxLocale:en_us+gameLocale:en_us+channel:+LaunchExp:InApp`;
  };
  RAIO.launch = async (t) => {
    RAIO.bg({ type: 'fastjoin:joined', placeId: Number(t.placeId), gameId: t.gameId || null, accessCode: t.accessCode, linkCode: t.linkCode, name: t.name });
    RAIO.local?.set?.('lastServer', { placeId: Number(t.placeId), gameId: t.gameId || null, at: Date.now() });
    location.href = await RAIO.launchUrl(t);
  };
})();
