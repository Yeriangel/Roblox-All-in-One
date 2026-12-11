importScripts('features.js', 'tradecalc.js');
let settingsQueue = Promise.resolve();
// Once: text settings (passwords, pairing code, block lists…) move out of synced storage into this computer only
settingsQueue = settingsQueue.then(async () => {
  const { settings } = await chrome.storage.sync.get('settings');
  if (settings && RAIO_FEATURES.LOCAL_KEYS.some((k) => k in settings)) await RAIO_FEATURES.saveSettings(await RAIO_FEATURES.loadSettings());
}).catch(() => {});

const ROLI_URL = 'https://api.rolimons.com/items/v2/itemdetails';
const ROLI_TTL = 10 * 60 * 1000;
let roliMem = null;

async function getRolimons(maxAge = ROLI_TTL) {
  if (roliMem && Date.now() - roliMem.at < maxAge) return roliMem;
  const { roliCache } = await chrome.storage.local.get('roliCache');
  if (roliCache && Date.now() - roliCache.at < maxAge) return (roliMem = roliCache);
  try {
    const res = await fetch(ROLI_URL);
    const json = await res.json();
    if (!json.success) throw new Error('Rolimons returned an error');
    roliMem = { at: Date.now(), items: json.items };
    await chrome.storage.local.set({ roliCache: roliMem });
    return roliMem;
  } catch (e) {
    if (roliCache) return roliCache; // stale data beats nothing
    throw e;
  }
}

// Re-creating an alarm resets its timer, and the worker restarts often, so only create missing ones.
async function ensureAlarm(name, info) { if (!(await chrome.alarms.get(name))) chrome.alarms.create(name, info); }

// Messages that touch saved logins or the PIN are only accepted from the extension's own pages.
const PRIVATE_MSG = /^(accounts:|pin:)/;
chrome.runtime.onMessage.addListener((msg, sender, reply) => {
  if (PRIVATE_MSG.test(msg?.type || '') && !String(sender.url || '').startsWith(chrome.runtime.getURL(''))) { reply({ ok: false, error: 'Not allowed from web pages.' }); return; }
  (async () => {
    try {
      if (msg.type === 'settings:patch') {
        // One writer for small changes (popup switches, streamer hotkey, preferred region), in order
        const fromExt = String(sender.url || '').startsWith(chrome.runtime.getURL(''));
        const PAGE_KEYS = ['streamerActive', 'preferredRegion']; // all a Roblox tab may change
        const patch = Object.fromEntries(Object.entries(msg.patch || {}).filter(([k, v]) =>
          k in RAIO_FEATURES.DEFAULTS && typeof v === typeof RAIO_FEATURES.DEFAULTS[k] && (fromExt || PAGE_KEYS.includes(k))));
        settingsQueue = settingsQueue.then(async () => {
          const cur = await RAIO_FEATURES.loadSettings();
          await RAIO_FEATURES.saveSettings({ ...cur, ...patch });
        });
        await settingsQueue;
        reply({ ok: true, applied: Object.keys(patch) });
      } else if (msg.type === 'rolimons:item') {
        const data = await getRolimons();
        reply({ ok: true, item: data.items[msg.id] || null, at: data.at });
      } else if (msg.type === 'openPage' && /^pages\/[a-z]+\.html$/.test(msg.page)) {
        await chrome.tabs.create({ url: chrome.runtime.getURL(msg.page) });
        reply({ ok: true });
      } else if (msg.type === 'rolimons:all') {
        const data = await getRolimons();
        reply({ ok: true, items: data.items, at: data.at });
      } else if (msg.type === 'rolimons:items') {
        const data = await getRolimons(msg.fresh ? 60 * 1000 : ROLI_TTL); // trade page asks for values at most a minute old
        const items = {};
        for (const id of msg.ids || []) if (data.items[id]) items[id] = data.items[id];
        reply({ ok: true, items, at: data.at });
      } else if (msg.type === 'geoip') {
        reply({ ok: true, region: await geoip(msg.ip) });
      } else if (msg.type.startsWith('pin:')) {
        reply({ ok: true, ...(await pinAction(msg)) });
      } else if (msg.type === 'bannedLookup') {
        const { bannedRedirects = {} } = await chrome.storage.session.get('bannedRedirects');
        const userId = bannedRedirects[sender.tab?.id] || null;
        if (userId) { delete bannedRedirects[sender.tab.id]; await chrome.storage.session.set({ bannedRedirects }); }
        reply({ ok: true, userId });
      } else if (msg.type === 'friends:check' && String(sender.url || '').startsWith(chrome.runtime.getURL(''))) {
        // "Check now" on the Friend stats page
        const cfg = await RAIO_FEATURES.loadSettings();
        reply(await checkFriends(cfg));
      } else if (msg.type === 'friends:users' && String(sender.url || '').startsWith(chrome.runtime.getURL(''))) {
        // Names and avatars for the Friend stats page, 100 at a time
        const ids = [...new Set((msg.ids || []).map(Number).filter((x) => x > 0))].slice(0, 2000);
        const users = {}, heads = {};
        for (let i = 0; i < ids.length; i += 100) {
          const part = ids.slice(i, i + 100);
          const [u, t] = await Promise.all([
            rbx('https://users.roblox.com/v1/users', { userIds: part, excludeBannedUsers: false }).catch(() => ({ data: [] })),
            rbx(`https://thumbnails.roblox.com/v1/users/avatar-headshot?userIds=${part.join(',')}&size=48x48&format=Png`).catch(() => ({ data: [] }))]);
          for (const x of u.data || []) users[x.id] = { name: x.name, displayName: x.displayName };
          for (const x of t.data || []) if (x.imageUrl) heads[x.targetId] = x.imageUrl;
        }
        reply({ ok: true, users, heads });
      } else if (msg.type === 'update:storeCheck' && RAIO_FEATURES.STORE) {
        // Chrome Web Store copy: ask Chrome to look for a new version in the store now
        const r = await chrome.runtime.requestUpdateCheck();
        reply({ ok: true, status: r?.status || r, version: r?.version || '' });
      } else if (msg.type === 'update:storeApply' && RAIO_FEATURES.STORE && String(sender.url || '').startsWith(chrome.runtime.getURL(''))) {
        reply({ ok: true }); setTimeout(() => chrome.runtime.reload(), 300);
      // STORE-STRIP-START (left out of the Chrome Web Store build by tools/build-store.mjs)
      } else if (msg.type === 'update:check') {
        reply({ ok: true, info: await checkUpdate(true) });
      } else if (msg.type === 'update:disk') {
        reply({ ok: true, reloading: await diskVersionCheck() });
      } else if (msg.type === 'update:helper' && String(sender.url || '').startsWith(chrome.runtime.getURL(''))) {
        const r = await updaterCall({ cmd: 'ping' });
        await chrome.storage.local.set({ updaterStatus: { installed: !!r.installed, at: Date.now() } });
        reply(r);
      } else if (msg.type === 'update:install' && String(sender.url || '').startsWith(chrome.runtime.getURL(''))) {
        // The helper downloads the newest release (through the update server) and copies it over this folder, then we reload
        const r = await updaterCall({ cmd: 'update' });
        reply(r);
        if (r.ok && r.updated) setTimeout(() => chrome.runtime.reload(), 400);
      // STORE-STRIP-END
      } else if (msg.type === 'friends:byMe' && Number(msg.userId) > 0) {
        // Fast Unfriend: remember who you removed yourself, so the next check logs it as yours, not as theirs
        const { friendByMe = {} } = await chrome.storage.local.get('friendByMe');
        for (const k of Object.keys(friendByMe)) if (Date.now() - friendByMe[k] > 30 * 86400000) delete friendByMe[k];
        friendByMe[Number(msg.userId)] = Date.now();
        await chrome.storage.local.set({ friendByMe });
        reply({ ok: true });
      } else if (msg.type === 'friends:chatstop') {
        chatScanStop = true; reply({ ok: true });
      } else if (msg.type === 'friends:chatdates' && String(sender.url || '').startsWith(chrome.runtime.getURL(''))) {
        // AutoSet on the Friend stats page: date of the first chat message with each friend
        reply(await chatFirstDates((msg.ids || []).map(Number).filter((x) => x > 0), Number(msg.account) || 0));
      } else if (msg.type === 'friends:log') {
        const { friendLog = [] } = await chrome.storage.local.get('friendLog');
        const { friendLogSeen = 0 } = await chrome.storage.local.get('friendLogSeen');
        if (msg.seen) { await chrome.storage.local.set({ friendLogSeen: Date.now() }); chrome.action.setBadgeText({ text: '' }); }
        reply({ ok: true, log: friendLog, seenAt: friendLogSeen });
      } else if ((msg.type === 'accounts:armJoin' || msg.type === 'accounts:fastJoin') && (await ramWanted())) {
        // Roblox Account Manager is on: it launches the account itself, the browser stays signed in as it is
        reply({ ok: true, ram: true, ...(await ramFastJoin(Number(msg.userId))) });
      } else if (msg.type === 'accounts:armJoin') {
        // From the switcher (extension page only): the tab it sits in should fast-join after switching
        await chrome.storage.session.set({ pendingJoin: { userId: Number(msg.userId), tabId: sender.tab?.id ?? null, at: Date.now() } });
        reply({ ok: true });
      } else if (msg.type === 'accounts:fastJoin') {
        // From the popup: pick a Roblox tab (or open one), switch if needed, and let that tab start the join
        const userId = Number(msg.userId);
        const arm = (tabId) => chrome.storage.session.set({ pendingJoin: { userId, tabId, at: Date.now() } });
        const tabs = await chrome.tabs.query({ url: 'https://www.roblox.com/*' });
        const [active] = await chrome.tabs.query({ active: true, lastFocusedWindow: true });
        let tab = tabs.find((t) => t.id === active?.id) || tabs[0];
        if (tab) await arm(tab.id);
        const cur = await whoAmI();
        if (!cur || cur.id !== userId) await accounts({ type: 'accounts:switch', userId }); // reloads Roblox tabs
        else if (tab) chrome.tabs.reload(tab.id);
        if (tab) chrome.tabs.update(tab.id, { active: true });
        else { tab = await chrome.tabs.create({ url: 'https://www.roblox.com/home' }); await arm(tab.id); }
        reply({ ok: true });
      } else if (msg.type.startsWith('fastjoin:')) {
        reply({ ok: true, ...(await fastJoinMessage(msg, sender)) });
      } else if (msg.type.startsWith('accounts:')) {
        reply({ ok: true, ...(await accounts(msg)) });
      } else if (msg.type === 'premium:status') {
        reply({ ok: true, ...(await premiumStatus(!!msg.force)) });
      } else if (msg.type === 'premium:buy') {
        const st = await premiumStatus(true);
        if (!st.uid) reply({ ok: false, error: 'Sign in to roblox.com in this browser first. The Sniper unlocks for the account signed in.' });
        else { await chrome.tabs.create({ url: `${RAIO_FEATURES.PREMIUM.server}/buy?uid=${st.uid}` }); reply({ ok: true }); }
      } else if (msg.type === 'detector:check') {
        if (!(await premiumStatus()).unlocked) return reply({ ok: false, error: '🔒 The Sniper is locked. Unlock it in the Sniper tab.' });
        reply(await ldCheck(true));
      } else if (msg.type === 'detector:test') {
        chrome.notifications.create('raio-ldtest-' + Date.now(), { type: 'basic', iconUrl: 'icons/icon128.png', priority: 2, title: '💎 Test: Valkyrie Helm for R$ 90', message: 'This is what a Limited Detector alert looks like. (Test only, not a real listing.)' });
        reply({ ok: true });
      } else if (msg.type === 'valuehist:record') {
        reply({ ok: true, entry: await recordValueHistory(true) });
      } else if (msg.type === 'alerts:check') {
        reply({ ok: true, ...(await checkPriceAlerts()) });
      } else if (msg.type === 'openOptions') {
        chrome.runtime.openOptionsPage();
        reply({ ok: true });
      } else {
        reply({ ok: false, error: 'unknown message' });
      }
    } catch (e) {
      reply({ ok: false, error: String(e.message || e) });
    }
  })();
  return true;
});

// ---- Copy ID context menu ----
const LINK_PATTERNS = [
  'https://www.roblox.com/catalog/*', 'https://www.roblox.com/bundles/*', 'https://www.roblox.com/games/*',
  'https://www.roblox.com/users/*', 'https://www.roblox.com/groups/*', 'https://www.roblox.com/communities/*',
  'https://www.roblox.com/badges/*', 'https://www.roblox.com/game-pass/*', 'https://www.roblox.com/library/*'
];

function idFromUrl(url) {
  const m = /roblox\.com\/(catalog|bundles|games|users|groups|communities|badges|game-pass|library)\/(\d+)/.exec(url || '');
  return m ? { kind: m[1], id: m[2] } : null;
}

let menuChain = Promise.resolve();
function buildMenus() { return (menuChain = menuChain.then(buildMenusNow, buildMenusNow)); }
async function buildMenusNow() {
  await chrome.contextMenus.removeAll();
  const settings = await RAIO_FEATURES.loadSettings();
  const on = { ...RAIO_FEATURES.DEFAULTS, ...(settings || {}) }.copyIdContext;
  if (!on) return;
  chrome.contextMenus.create({ id: 'raio-copy-id', title: 'Copy ID', contexts: ['link'], targetUrlPatterns: LINK_PATTERNS, documentUrlPatterns: ['https://www.roblox.com/*'] });
  chrome.contextMenus.create({ id: 'raio-copy-link', title: 'Copy clean link', contexts: ['link'], targetUrlPatterns: LINK_PATTERNS, documentUrlPatterns: ['https://www.roblox.com/*'] });
  chrome.contextMenus.create({ id: 'raio-rolimons', title: 'Open on Rolimons', contexts: ['link'], targetUrlPatterns: ['https://www.roblox.com/catalog/*', 'https://www.roblox.com/users/*'] });
}

chrome.runtime.onInstalled.addListener(buildMenus);
chrome.runtime.onStartup.addListener(buildMenus);

// STORE-STRIP-START (left out of the Chrome Web Store build by tools/build-store.mjs)
// ---- Updates: new versions are published as GitHub releases ----
// The GitHub repo is private, so the check asks the Premium server, which passes the newest release through
// (premium-server/worker.js, /update/latest). Installing needs the small updater helper
// (updater/Install updater.cmd), because an extension can't write to its own folder.
const UPDATE_SERVER = RAIO_FEATURES.PREMIUM.server || 'https://raio-premium.mosherendi.workers.dev';
const UPDATE_API = `${UPDATE_SERVER}/update/latest`;
const UPDATE_HOST = 'com.raio.updater';
const isNewer = RAIO_FEATURES.isNewer;
const STORE = RAIO_FEATURES.STORE; // Chrome Web Store copy: the store updates it
async function checkUpdate(manual) {
  if (STORE) throw new Error('Updates come from the Chrome Web Store.');
  const current = chrome.runtime.getManifest().version;
  const prev = (await chrome.storage.local.get('updateInfo')).updateInfo || {};
  let r;
  try { r = await fetch(UPDATE_API, { headers: { Accept: 'application/vnd.github+json' }, cache: 'no-store' }); }
  catch { throw new Error('Could not reach the update server. Check your internet connection.'); }
  if (r.status === 404) throw new Error('No version has been published yet.');
  if (r.status === 403 || r.status === 429) throw new Error('The update server is busy. Try again in an hour.');
  if (!r.ok) throw new Error(`The update server answered ${r.status}`);
  const j = await r.json();
  const latest = String(j.tag_name || '').replace(/^v/i, '');
  if (!/^\d+(\.\d+)*$/.test(latest)) throw new Error('The latest release has no version number.');
  const zip = (j.assets || []).find((a) => /\.zip$/i.test(a.name));
  const info = {
    at: Date.now(), current, latest, available: isNewer(latest, current),
    notes: String(j.body || '').slice(0, 6000), page: String(j.html_url || `${UPDATE_SERVER}/update`),
    zip: zip ? String(zip.browser_download_url) : '', published: j.published_at || null, notified: prev.notified || '',
    autoFailed: prev.latest === latest ? prev.autoFailed || '' : ''
  };
  await chrome.storage.local.set({ updateInfo: info });
  if (!info.available || manual) return info;
  // Automatic install: needs the updater helper and "Install updates automatically" on
  const cfg = await RAIO_FEATURES.loadSettings();
  const helper = await updaterCall({ cmd: 'ping' });
  await chrome.storage.local.set({ updaterStatus: { installed: !!helper.installed, at: Date.now() } });
  if (cfg.updateAuto && helper.installed && helper.ok && prev.autoFailed !== latest) {
    const r = await updaterCall({ cmd: 'update' });
    if (r.ok && r.updated) {
      // Say so after the restart (a notification made now would vanish with the reload)
      await chrome.storage.local.set({ updateJustInstalled: { from: r.from, to: r.to, at: Date.now() } });
      setTimeout(() => chrome.runtime.reload(), 400);
      return { ...info, installed: r.to };
    }
    if (!r.ok) { info.autoFailed = latest; info.autoError = r.error || 'failed'; }
  }
  if (info.notified !== latest) {
    info.notified = latest;
    const why = info.autoError ? ` It could not install by itself (${info.autoError}).` : '';
    chrome.notifications.create('raio-update', { type: 'basic', iconUrl: 'icons/icon128.png', title: 'Roblox All-in-One update', message: `Version ${latest} is out (you have ${current}).${why} Click to see what's new and update.` });
  }
  await chrome.storage.local.set({ updateInfo: info });
  return info;
}
// Files replaced by hand (or by the helper) while the browser runs: the old code keeps running until a reload.
// The folder's manifest is read from disk, so a newer version there means "reload now".
async function diskVersionCheck() {
  if (STORE) return false;
  try {
    const disk = await (await fetch(chrome.runtime.getURL('manifest.json'), { cache: 'no-store' })).json();
    if (disk?.name === chrome.runtime.getManifest().name && isNewer(disk.version, chrome.runtime.getManifest().version)) {
      setTimeout(() => chrome.runtime.reload(), 300);
      return true;
    }
  } catch {}
  return false;
}
async function updaterCall(message) {
  if (STORE) return { ok: false, installed: false, error: 'Updates come from the Chrome Web Store.' };
  try {
    const r = await chrome.runtime.sendNativeMessage(UPDATE_HOST, message);
    return r && typeof r === 'object' ? { installed: true, ...r } : { ok: false, installed: true, error: 'The updater helper gave no answer.' };
  } catch (e) {
    const m = String(e?.message || e);
    if (/not found|not allowed|forbidden/i.test(m)) return { ok: false, installed: false, error: 'The updater helper is not set up yet.' };
    return { ok: false, installed: true, error: 'Updater helper: ' + m };
  }
}
chrome.alarms.clear('raio-update'); // was every 6 hours; now every 2 hours
if (STORE) { chrome.alarms.clear('raio-updates'); chrome.alarms.clear('raio-diskver'); }
else {
  ensureAlarm('raio-updates', { periodInMinutes: 120, delayInMinutes: 2 });
  ensureAlarm('raio-diskver', { periodInMinutes: 1 });
}
chrome.alarms.onAlarm.addListener(async (a) => {
  if (a.name === 'raio-diskver') return diskVersionCheck();
  if (a.name !== 'raio-updates') return;
  const cfg = await RAIO_FEATURES.loadSettings();
  if (cfg.updateCheck) checkUpdate(false).catch(() => {});
});
chrome.runtime.onStartup.addListener(() => { if (!STORE) chrome.alarms.create('raio-updates', { periodInMinutes: 120, delayInMinutes: 1 }); });
chrome.runtime.onInstalled.addListener(async (d) => {
  // After an update, forget the old "update available" note
  if (d.reason !== 'update') return;
  const { updateInfo, updateJustInstalled: j } = await chrome.storage.local.get(['updateInfo', 'updateJustInstalled']);
  if (j && Date.now() - j.at < 10 * 60000 && j.to === chrome.runtime.getManifest().version) {
    chrome.notifications.create('raio-update', { type: 'basic', iconUrl: 'icons/icon128.png', title: 'Roblox All-in-One updated', message: `Updated by itself from ${j.from} to ${j.to}. Click to see what's new.` });
  }
  if (j) await chrome.storage.local.remove('updateJustInstalled');
  if (updateInfo) await chrome.storage.local.set({ updateInfo: { ...updateInfo, current: chrome.runtime.getManifest().version, available: isNewer(updateInfo.latest, chrome.runtime.getManifest().version) } });
});
// STORE-STRIP-END
// Chrome Web Store copies: the store delivers new versions. Install one as soon as Chrome has it, instead of
// waiting for the browser to restart.
if (RAIO_FEATURES.STORE) chrome.runtime.onUpdateAvailable.addListener(async (d) => {
  await chrome.storage.local.set({ storeUpdate: { version: d?.version || '', at: Date.now() } });
  chrome.runtime.reload();
});
chrome.storage.onChanged.addListener((c, area) => { if (area === 'sync' && c.settings) buildMenus(); });

chrome.contextMenus.onClicked.addListener((info, tab) => {
  const p = idFromUrl(info.linkUrl);
  if (!p) return;
  if (info.menuItemId === 'raio-rolimons') {
    const url = p.kind === 'users' ? `https://www.rolimons.com/player/${p.id}` : `https://www.rolimons.com/item/${p.id}`;
    chrome.tabs.create({ url, index: tab.index + 1 });
    return;
  }
  const text = info.menuItemId === 'raio-copy-id' ? p.id : `https://www.roblox.com/${p.kind}/${p.id}${p.kind === 'users' ? '/profile' : ''}`;
  chrome.tabs.sendMessage(tab.id, { type: 'copy', text }).catch(() => {}); // the tab may not have our script (e.g. still loading)
});

// ---- Server region lookup (Roblox server IP -> city), cached per /24 ----
// Roblox data centers use fixed /24 address blocks, so each block is looked up once and cached for good.
// Kept in memory and written once after a burst, so parallel lookups don't overwrite each other.
let geoMem = null; const geoPending = new Map(); let geoSaveT = null;
async function geoip(ip) {
  const key = ip ? ip.split('.').slice(0, 3).join('.') : 'me';
  if (!geoMem) geoMem = (await chrome.storage.local.get('geoCache2')).geoCache2 || {};
  const hit = geoMem[key];
  if (hit && (key !== 'me' || Date.now() - hit.at < 86400000)) return hit;
  if (geoPending.has(key)) return geoPending.get(key);
  const p = (async () => {
    const r = await fetch(`https://ipwho.is/${ip || ''}?fields=success,message,city,region,country_code,latitude,longitude`);
    const j = await r.json();
    if (!j.success) throw new Error(j.message || 'lookup failed');
    const out = { label: [j.city, j.region && j.region !== j.city ? j.region : null, j.country_code].filter(Boolean).join(', '), city: j.city, country: j.country_code, lat: j.latitude, lon: j.longitude, at: Date.now() };
    geoMem[key] = out;
    clearTimeout(geoSaveT); geoSaveT = setTimeout(() => chrome.storage.local.set({ geoCache2: geoMem }), 1000);
    return out;
  })();
  geoPending.set(key, p);
  try { return await p; } finally { geoPending.delete(key); }
}

// ---- Roblox API helper for the service worker (uses the browser's Roblox login) ----
let bgCsrf = '';
async function rbx(url, body) {
  for (let i = 0; i < 2; i++) {
    const r = await fetch(url, body === undefined ? { credentials: 'include' } : {
      method: 'POST', credentials: 'include',
      headers: { 'Content-Type': 'application/json', 'X-CSRF-TOKEN': bgCsrf }, body: JSON.stringify(body)
    });
    if (r.status === 403 && r.headers.get('x-csrf-token')) { bgCsrf = r.headers.get('x-csrf-token'); continue; }
    if (!r.ok) throw new Error('HTTP ' + r.status);
    return r.json();
  }
  throw new Error('CSRF rejected');
}
const whoAmI = () => rbx('https://users.roblox.com/v1/users/authenticated').catch(() => null);

// ---- Premium (paid Sniper) ----
// Asks the Premium server whether the Roblox account signed in now has paid. Paid per Roblox account, so switching
// accounts re-checks. Answers are kept 6 hours; when the server can't be reached, the last answer counts for 3 days.
const PREMIUM_FRESH = 6 * 3600e3, PREMIUM_GRACE = 3 * 24 * 3600e3;
async function premiumStatus(force = false) {
  const P = RAIO_FEATURES.PREMIUM;
  if (!P.server) return { unlocked: true, free: true };
  const me = await whoAmI();
  if (!me?.id) return { unlocked: false, uid: null, error: 'signed-out' };
  const { premium: cache = {} } = await chrome.storage.local.get('premium');
  const old = cache[me.id];
  if (!force && old && Date.now() - old.checkedAt < PREMIUM_FRESH) return { ...old, unlocked: old.premium, uid: me.id, name: me.name };
  try {
    const r = await fetch(`${P.server}/api/status?uid=${me.id}`, { cache: 'no-store' });
    const d = await r.json();
    if (!r.ok) throw new Error(d.error || 'HTTP ' + r.status);
    const rec = { premium: d.premium === true, price: d.price, currency: d.currency, checkedAt: Date.now() };
    const { premium: now = {} } = await chrome.storage.local.get('premium');
    await chrome.storage.local.set({ premium: { ...now, [me.id]: rec } });
    if (rec.premium && !old?.premium) ldSchedule();
    return { ...rec, unlocked: rec.premium, uid: me.id, name: me.name };
  } catch (e) {
    const ok = !!(old?.premium && Date.now() - old.checkedAt < PREMIUM_GRACE);
    return { ...(old || {}), unlocked: ok, uid: me.id, name: me.name, error: 'Could not reach the Premium server: ' + e.message };
  }
}

// ---- Playtime tracking: checks your own presence once a minute ----
ensureAlarm('raio-playtime', { periodInMinutes: 1 });
// One check feeds both playtime (total and per account) and fast join's "last server".
async function playtimeSelf() {
  const settings = await RAIO_FEATURES.loadSettings();
  const cfg = { ...RAIO_FEATURES.DEFAULTS, ...(settings || {}) };
  if (!cfg.playtimeTracking && !cfg.fastJoin) return;
  const me = await whoAmI();
  if (!me) return;
  try {
    const p = (await rbx('https://presence.roblox.com/v1/presence/users', { userIds: [me.id] })).userPresences[0];
    if (p?.userPresenceType !== 2) return;
    if (cfg.playtimeTracking && p.universeId) {
      const { playtime = {}, playtimeLast = {}, playtimeByUser = {} } = await chrome.storage.local.get(['playtime', 'playtimeLast', 'playtimeByUser']);
      playtime[p.universeId] = (playtime[p.universeId] || 0) + 1;
      playtimeLast[p.universeId] = { at: Date.now(), name: p.lastLocation, placeId: p.rootPlaceId || p.placeId };
      const mine = (playtimeByUser[me.id] ||= {});
      mine[p.universeId] = (mine[p.universeId] || 0) + 1;
      await chrome.storage.local.set({ playtime, playtimeLast, playtimeByUser });
    }
    if (cfg.fastJoin && p.placeId) await saveLastPlayed(me.id, { placeId: p.placeId, rootPlaceId: p.rootPlaceId || p.placeId, gameId: p.gameId || null, universeId: p.universeId || null, name: p.lastLocation || '' });
  } catch {}
}
// Accounts playing outside the browser (e.g. started by Roblox Account Manager): check your other saved
// accounts too, so ⚡ knows their last server. Roblox only shares the place and server with you when that
// account's privacy allows it (for example, it is friends with the signed-in account).
async function playtimeOthers() {
  const settings = await RAIO_FEATURES.loadSettings();
  const cfg = { ...RAIO_FEATURES.DEFAULTS, ...(settings || {}) };
  if (!cfg.fastJoin && !cfg.playtimeTracking) return;
  const { accounts = [] } = await chrome.storage.local.get('accounts');
  const me = await whoAmI();
  const ids = accounts.map((x) => Number(x.userId)).filter((id) => id && id !== me?.id);
  if (!me || !ids.length) return;
  for (let i = 0; i < ids.length; i += 50) {
    try {
      const { userPresences = [] } = await rbx('https://presence.roblox.com/v1/presence/users', { userIds: ids.slice(i, i + 50) });
      for (const p of userPresences) {
        if (p.userPresenceType !== 2) continue;
        if (cfg.fastJoin && p.placeId) await saveLastPlayed(p.userId, { placeId: p.placeId, rootPlaceId: p.rootPlaceId || p.placeId, gameId: p.gameId || null, universeId: p.universeId || null, name: p.lastLocation || '' });
        if (cfg.playtimeTracking && p.universeId) {
          const { playtimeByUser = {}, playtimeLast = {} } = await chrome.storage.local.get(['playtimeByUser', 'playtimeLast']);
          const m = (playtimeByUser[p.userId] ||= {});
          m[p.universeId] = (m[p.universeId] || 0) + 1;
          playtimeLast[p.universeId] ||= { at: Date.now(), name: p.lastLocation, placeId: p.rootPlaceId || p.placeId };
          await chrome.storage.local.set({ playtimeByUser, playtimeLast });
        }
      }
    } catch {}
  }
}
// One listener, steps in order: both write playtimeByUser / playtimeLast / lastPlayed, so they must not overlap
let playtimeBusy = false;
chrome.alarms.onAlarm.addListener(async (a) => {
  if (a.name !== 'raio-playtime' || playtimeBusy) return;
  playtimeBusy = true;
  try { await playtimeSelf(); } catch {}
  try { await playtimeOthers(); } catch {}
  playtimeBusy = false;
});

// ---- Account manager (up to 200 accounts, one-click switching) ----
// Metadata lives in "accounts"; session cookies live separately in "accountSessions" so exports never include them.
const MAX_ACCOUNTS = 200;
const COOKIE = { url: 'https://www.roblox.com', name: '.ROBLOSECURITY' };

async function accState() {
  const { accounts = [], accountSessions = {} } = await chrome.storage.local.get(['accounts', 'accountSessions']);
  return { accounts, accountSessions };
}
const accSave = (accounts, accountSessions) => chrome.storage.local.set(accountSessions ? { accounts, accountSessions } : { accounts });

// ---- Optional PIN lock: saved logins are encrypted with AES-GCM using a key derived from the PIN ----
// The derived key is kept only in chrome.storage.session (memory, cleared when the browser closes).
const b64 = (u8) => { let s = ''; for (let i = 0; i < u8.length; i += 0x8000) s += String.fromCharCode(...u8.subarray(i, i + 0x8000)); return btoa(s); };
const unb64 = (s) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));
const LOCKED = 'LOCKED: The Account Manager is locked. Enter your PIN first.';
async function deriveKey(pin, salt) {
  const base = await crypto.subtle.importKey('raw', new TextEncoder().encode(pin), 'PBKDF2', false, ['deriveKey']);
  return crypto.subtle.deriveKey({ name: 'PBKDF2', salt, iterations: 250000, hash: 'SHA-256' }, base, { name: 'AES-GCM', length: 256 }, true, ['encrypt', 'decrypt']);
}
async function seal(obj, key) {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const ct = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, new TextEncoder().encode(JSON.stringify(obj))));
  return { enc: b64(ct), iv: b64(iv) };
}
async function unseal(box, key) {
  return JSON.parse(new TextDecoder().decode(await crypto.subtle.decrypt({ name: 'AES-GCM', iv: unb64(box.iv) }, key, unb64(box.enc))));
}
async function sessionKey() {
  const { pinKeyRaw } = await chrome.storage.session.get('pinKeyRaw');
  return pinKeyRaw ? crypto.subtle.importKey('raw', unb64(pinKeyRaw), 'AES-GCM', true, ['encrypt', 'decrypt']) : null;
}
async function hasPin() { return !!(await chrome.storage.local.get('accountPin')).accountPin; }
async function readSess(st, id) {
  const s = st.accountSessions[id];
  if (!s || !s.enc) return s;
  const key = await sessionKey();
  if (!key) throw new Error(LOCKED);
  return unseal(s, key);
}
async function writeSess(st, id, val) {
  if (!(await hasPin())) { st.accountSessions[id] = val; return; }
  const key = await sessionKey();
  if (!key) throw new Error(LOCKED);
  st.accountSessions[id] = await seal(val, key);
}
async function checkPin(pin) {
  const { accountPin } = await chrome.storage.local.get('accountPin');
  const { pinFails = 0, pinWaitUntil = 0 } = await chrome.storage.session.get(['pinFails', 'pinWaitUntil']);
  if (Date.now() < pinWaitUntil) throw new Error(`Too many wrong PINs. Try again in ${Math.ceil((pinWaitUntil - Date.now()) / 1000)} s.`);
  const key = await deriveKey(String(pin), unb64(accountPin.salt));
  try { await unseal(accountPin.check, key); } catch {
    const fails = pinFails + 1;
    await chrome.storage.session.set({ pinFails: fails, pinWaitUntil: fails >= 5 ? Date.now() + 30000 * (fails - 4) : 0 });
    throw new Error('Wrong PIN.');
  }
  await chrome.storage.session.set({ pinFails: 0, pinWaitUntil: 0 });
  return key;
}
async function rekeyAll(st, fromKey, toKey) {
  for (const [id, s] of Object.entries(st.accountSessions)) {
    const plain = s.enc ? await unseal(s, fromKey) : s;
    st.accountSessions[id] = toKey ? await seal(plain, toKey) : plain;
  }
}
async function pinAction(msg) {
  const st = await accState();
  const { accountPin } = await chrome.storage.local.get('accountPin');
  switch (msg.type) {
    case 'pin:status': return { hasPin: !!accountPin, unlocked: !accountPin || !!(await sessionKey()) };
    case 'pin:unlock': {
      const key = await checkPin(msg.pin);
      await chrome.storage.session.set({ pinKeyRaw: b64(new Uint8Array(await crypto.subtle.exportKey('raw', key))), unlockedAt: Date.now() });
      return {};
    }
    case 'pin:lock': await chrome.storage.session.remove(['pinKeyRaw', 'unlockedAt']); return {};
    case 'pin:set': {
      if (!/^.{6,64}$/.test(String(msg.pin))) throw new Error('Use at least 6 characters (digits or letters) for the PIN.');
      const oldKey = accountPin ? await checkPin(msg.oldPin) : null;
      const salt = crypto.getRandomValues(new Uint8Array(16));
      const key = await deriveKey(String(msg.pin), salt);
      await rekeyAll(st, oldKey, key);
      await chrome.storage.local.set({ accountPin: { salt: b64(salt), check: await seal('raio', key) }, accountSessions: st.accountSessions });
      await chrome.storage.session.set({ pinKeyRaw: b64(new Uint8Array(await crypto.subtle.exportKey('raw', key))), unlockedAt: Date.now() });
      return {};
    }
    case 'pin:remove': {
      if (!accountPin) return {};
      const key = await checkPin(msg.pin);
      await rekeyAll(st, key, null);
      await chrome.storage.local.set({ accountSessions: st.accountSessions });
      await chrome.storage.local.remove('accountPin');
      await chrome.storage.session.remove(['pinKeyRaw', 'unlockedAt']);
      return {};
    }
  }
  throw new Error('unknown pin action');
}

async function headshot(id) {
  try { return (await rbx(`https://thumbnails.roblox.com/v1/users/avatar-headshot?userIds=${id}&size=150x150&format=Png`)).data[0].imageUrl; } catch { return ''; }
}

// Stores the live cookie under whichever saved account is signed in right now (cookies rotate).
async function captureCurrent(st) {
  const ck = await chrome.cookies.get(COOKIE);
  if (!ck) return null;
  const me = await whoAmI();
  if (!me) return null;
  const acc = st.accounts.find((a) => a.userId === me.id);
  if (acc) { try { await writeSess(st, me.id, { value: ck.value, expirationDate: ck.expirationDate, sameSite: ck.sameSite }); } catch {} }
  return { me, ck, acc };
}

async function reloadRobloxTabs() {
  for (const t of await chrome.tabs.query({ url: 'https://*.roblox.com/*' })) chrome.tabs.reload(t.id);
}

async function accounts(msg) {
  const st = await accState();
  const strip = () => st.accounts.map((a) => ({ ...a, hasSession: !!st.accountSessions[a.userId] }));
  switch (msg.type) {
    case 'accounts:list': {
      const me = await whoAmI();
      return { accounts: strip(), currentId: me?.id || null };
    }
    case 'accounts:addCurrent': {
      const ck = await chrome.cookies.get(COOKIE);
      const me = await whoAmI();
      if (!ck || !me) throw new Error('Sign in to roblox.com first, then add the account.');
      let acc = st.accounts.find((a) => a.userId === me.id);
      if (!acc) {
        if (st.accounts.length >= MAX_ACCOUNTS) throw new Error('You already have 200 accounts saved.');
        acc = { userId: me.id, label: '', color: '#00a2ff', folder: '', notes: '', favorite: false, pinned: false, addedAt: Date.now() };
        st.accounts.push(acc);
      }
      Object.assign(acc, { username: me.name, displayName: me.displayName, avatar: await headshot(me.id), lastUsed: Date.now(), expired: false });
      await writeSess(st, me.id, { value: ck.value, expirationDate: ck.expirationDate, sameSite: ck.sameSite });
      await accSave(st.accounts, st.accountSessions);
      return { account: acc };
    }
    case 'accounts:switch': {
      const target = st.accounts.find((a) => a.userId === msg.userId);
      const sess = await readSess(st, msg.userId);
      if (!target || !sess) throw new Error('No saved session for this account. Sign in to it and click "Add current account".');
      const prev = await chrome.cookies.get(COOKIE);
      const cur = await captureCurrent(st);
      // The signed-in account isn't saved yet: save it first so switching away never loses its login
      if (cur?.me && !cur.acc && st.accounts.length < MAX_ACCOUNTS) {
        st.accounts.push({ userId: cur.me.id, username: cur.me.name, displayName: cur.me.displayName, label: '', color: '#00a2ff', folder: '', notes: '', favorite: false, pinned: false, addedAt: Date.now(), lastUsed: Date.now(), expired: false, avatar: await headshot(cur.me.id).catch(() => null) });
        await writeSess(st, cur.me.id, { value: prev.value, expirationDate: prev.expirationDate, sameSite: prev.sameSite });
      }
      const restore = async () => {
        if (prev) await chrome.cookies.set({ ...COOKIE, domain: '.roblox.com', path: '/', value: prev.value, secure: true, httpOnly: true, sameSite: prev.sameSite || 'lax', expirationDate: prev.expirationDate || Math.floor(Date.now() / 1000) + 3600 * 24 * 365 });
        else await chrome.cookies.remove(COOKIE);
      };
      await chrome.cookies.set({
        ...COOKIE, domain: '.roblox.com', path: '/', value: sess.value, secure: true, httpOnly: true,
        sameSite: sess.sameSite || 'lax', expirationDate: sess.expirationDate || Math.floor(Date.now() / 1000) + 3600 * 24 * 365
      });
      // Check the new login; tell a dead session (401) apart from a network problem
      let me = null, status = 0;
      try {
        const r = await fetch('https://users.roblox.com/v1/users/authenticated', { credentials: 'include' });
        status = r.status;
        if (r.ok) me = await r.json();
      } catch {}
      if (!me || me.id !== msg.userId) {
        await restore();
        if (status === 401 || (me && me.id !== msg.userId)) {
          target.expired = true;
          await accSave(st.accounts, st.accountSessions);
          throw new Error('That account\'s saved session has expired. Sign in to it again and click "Add current account". You are still signed in as before.');
        }
        await accSave(st.accounts, st.accountSessions);
        throw new Error('Could not reach Roblox to check the switch' + (status ? ` (HTTP ${status})` : '') + '. You are still signed in as before. Try again.');
      }
      Object.assign(target, { lastUsed: Date.now(), expired: false, username: me.name, displayName: me.displayName });
      await accSave(st.accounts, st.accountSessions);
      await reloadRobloxTabs();
      return { account: target, savedCurrent: !!(cur?.me && !cur.acc) };
    }
    case 'accounts:prepareNew': {
      await captureCurrent(st);
      await accSave(st.accounts, st.accountSessions);
      // Remove the cookie locally instead of logging out, so the saved session stays valid.
      await chrome.cookies.remove(COOKIE);
      await chrome.tabs.create({ url: 'https://www.roblox.com/login' });
      return {};
    }
    case 'accounts:update': {
      const acc = st.accounts.find((a) => a.userId === msg.userId);
      if (acc) Object.assign(acc, msg.patch);
      await accSave(st.accounts);
      return {};
    }
    case 'accounts:remove': {
      st.accounts = st.accounts.filter((a) => a.userId !== msg.userId);
      delete st.accountSessions[msg.userId];
      await accSave(st.accounts, st.accountSessions);
      return {};
    }
    case 'accounts:import': {
      for (const a of msg.list || []) {
        if (!Number(a.userId) || st.accounts.some((x) => x.userId === Number(a.userId)) || st.accounts.length >= MAX_ACCOUNTS) continue;
        const meta = {};
        for (const k of ['userId', 'username', 'displayName', 'label', 'color', 'folder', 'notes', 'favorite', 'pinned', 'addedAt', 'lastUsed']) if (a[k] != null) meta[k] = a[k];
        meta.userId = Number(meta.userId); if (!meta.userId) continue;
        meta.favorite = !!meta.favorite; meta.pinned = !!meta.pinned;
        for (const k of ['username', 'displayName', 'label', 'color', 'folder', 'notes']) if (meta[k] != null) meta[k] = String(meta[k]).slice(0, 500);
        for (const k of ['addedAt', 'lastUsed']) if (meta[k] != null) meta[k] = Number(meta[k]) || 0;
        if (typeof a.avatar === 'string' && a.avatar.startsWith('https://tr.rbxcdn.com/')) meta.avatar = a.avatar;
        st.accounts.push({ ...meta, expired: false });
      }
      await accSave(st.accounts);
      return { count: st.accounts.length };
    }
    case 'accounts:backupExport': {
      // Encrypted backup: account list + saved logins + backup links, locked with a password (PBKDF2 + AES-GCM)
      const pw = String(msg.password || '');
      if (pw.length < 8) throw new Error('Use a backup password of at least 8 characters.');
      const sessions = {};
      for (const a of st.accounts) { const v = await readSess(st, a.userId); if (v) sessions[a.userId] = v; } // throws LOCKED if the PIN is locked
      const { fastJoinTargets = {} } = await chrome.storage.local.get('fastJoinTargets');
      const plain = new TextEncoder().encode(JSON.stringify({ v: 1, at: Date.now(), accounts: st.accounts, sessions, fastJoinTargets }));
      const salt = crypto.getRandomValues(new Uint8Array(16)), iv = crypto.getRandomValues(new Uint8Array(12));
      const key = await backupKey(pw, salt);
      const data = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, plain));
      return { file: JSON.stringify({ format: 'roblox-all-in-one-account-backup', v: 1, kdf: 'PBKDF2-SHA256', iter: BACKUP_ITER, salt: b64(salt), iv: b64(iv), data: b64(data) }), count: st.accounts.length, logins: Object.keys(sessions).length };
    }
    case 'accounts:backupImport': {
      let f; try { f = JSON.parse(String(msg.file || '')); } catch { throw new Error('This is not a backup file.'); }
      if (f?.format !== 'roblox-all-in-one-account-backup') throw new Error('This is not a Roblox All-in-One account backup.');
      let plain;
      try {
        const key = await backupKey(String(msg.password || ''), unb64(f.salt), Number(f.iter) || BACKUP_ITER);
        plain = JSON.parse(new TextDecoder().decode(await crypto.subtle.decrypt({ name: 'AES-GCM', iv: unb64(f.iv) }, key, unb64(f.data))));
      } catch { throw new Error('Wrong password, or the file is damaged.'); }
      let added = 0, logins = 0;
      for (const a of plain.accounts || []) {
        const id = Number(a.userId);
        if (!id) continue;
        let acc = st.accounts.find((x) => x.userId === id);
        if (!acc) {
          if (st.accounts.length >= MAX_ACCOUNTS) continue;
          acc = { userId: id, favorite: false, pinned: false };
          for (const k of ['username', 'displayName', 'label', 'color', 'folder', 'notes']) if (a[k] != null) acc[k] = String(a[k]).slice(0, 500);
          for (const k of ['addedAt', 'lastUsed']) acc[k] = Number(a[k]) || 0;
          acc.favorite = !!a.favorite; acc.pinned = !!a.pinned;
          if (typeof a.avatar === 'string' && a.avatar.startsWith('https://tr.rbxcdn.com/')) acc.avatar = a.avatar;
          st.accounts.push(acc); added++;
        }
        const sess = plain.sessions?.[id];
        if (sess && typeof sess.value === 'string' && !st.accountSessions[id]) {
          await writeSess(st, id, { value: sess.value, expirationDate: Number(sess.expirationDate) || undefined, sameSite: sess.sameSite });
          acc.expired = false; logins++;
        }
      }
      await accSave(st.accounts, st.accountSessions);
      if (plain.fastJoinTargets && typeof plain.fastJoinTargets === 'object') {
        const { fastJoinTargets = {} } = await chrome.storage.local.get('fastJoinTargets');
        for (const [id, t] of Object.entries(plain.fastJoinTargets)) if (!fastJoinTargets[id] && typeof t?.url === 'string') fastJoinTargets[id] = { url: t.url.slice(0, 500), label: String(t.label || 'Backup').slice(0, 60), at: Number(t.at) || Date.now() };
        await chrome.storage.local.set({ fastJoinTargets });
      }
      return { added, logins, total: st.accounts.length };
    }
    case 'accounts:refresh': {
      for (const a of st.accounts) a.avatar = await headshot(a.userId);
      await accSave(st.accounts);
      return {};
    }
  }
  throw new Error('unknown accounts action');
}

// ---- Auto-lock the Account Manager after the chosen number of minutes ----
ensureAlarm('raio-pinlock', { periodInMinutes: 1 });
// ---- Unfriend detection: compares your friend list every 30 minutes ----
ensureAlarm('raio-friends', { periodInMinutes: 30, delayInMinutes: 1 });
chrome.alarms.onAlarm.addListener(async (a) => {
  const settings = await RAIO_FEATURES.loadSettings();
  const cfg = { ...RAIO_FEATURES.DEFAULTS, ...(settings || {}) };
  if (a.name === 'raio-pinlock') {
    const { unlockedAt } = await chrome.storage.session.get('unlockedAt');
    const mins = Number(cfg.pinAutoLock) || 0;
    if (unlockedAt && mins > 0 && Date.now() - unlockedAt > mins * 60000) await chrome.storage.session.remove(['pinKeyRaw', 'unlockedAt']);
  }
  if (a.name === 'raio-friends' && cfg.unfriendDetection) checkFriends(cfg).catch(() => {});
});

async function checkFriends(cfg) {
  const me = await whoAmI();
  if (!me) return { ok: false, error: 'Sign in to Roblox in this browser first.' };
  const ids = [];
  let cursor = '';
  for (let i = 0; i < 20; i++) {
    const r = await rbx(`https://friends.roblox.com/v1/users/${me.id}/friends/find?limit=50${cursor ? '&cursor=' + encodeURIComponent(cursor) : ''}`);
    ids.push(...(r.PageItems || r.data || []).map((f) => f.id));
    cursor = r.NextCursor ?? r.nextPageCursor;
    if (!cursor) break;
  }
  const { friendSnap = {}, friendLog = [], friendLogSeen = 0, friendByMe = {} } = await chrome.storage.local.get(['friendSnap', 'friendLog', 'friendLogSeen', 'friendByMe']);
  const prev = friendSnap[me.id];
  // A glitchy reply (empty, or suddenly half the list) would log everyone as "removed": skip it, keep the old list
  if (prev && prev.ids.length >= 10 && ids.length < prev.ids.length * 0.5) return { ok: false, error: 'Roblox sent back a much shorter friend list than before, so it was skipped. Try again later.' };
  // since = when tracking started for this account (older saves did not have it: use their earliest record)
  const firstLog = friendLog.filter((e) => e.accountId === me.id || e.account === me.name).reduce((m, e) => Math.min(m, e.at), Infinity);
  const since = prev ? (prev.since || Math.min(prev.at, firstLog)) : Date.now();
  friendSnap[me.id] = { ids, at: Date.now(), since, name: me.name, displayName: me.displayName || '' };
  if (prev) {
    const now = new Set(ids), before = new Set(prev.ids);
    const removed = prev.ids.filter((id) => !now.has(id)), added = ids.filter((id) => !before.has(id));
    const changed = [...removed.map((id) => [id, 'removed']), ...added.map((id) => [id, 'added'])];
    if (changed.length) {
      const users = await rbx('https://users.roblox.com/v1/users', { userIds: changed.map((c) => c[0]), excludeBannedUsers: false }).catch(() => ({ data: [] }));
      const name = (id) => users.data.find((u) => u.id === id);
      for (const [id, type] of changed) {
        const byYou = type === 'removed' && friendByMe[id] && Date.now() - friendByMe[id] < 30 * 86400000;
        friendLog.unshift({ userId: id, name: name(id)?.name || String(id), displayName: name(id)?.displayName || '', type, at: Date.now(), account: me.name, accountId: me.id, ...(byYou ? { byYou: true } : {}) });
      }
      friendLog.splice(3000); // enough history for the Friend stats page
    }
  }
  await chrome.storage.local.set({ friendSnap, friendLog });
  await friendBadge(cfg);
  return { ok: true, count: ids.length, first: !prev };
}

// Red number on the extension icon = people who unfriended you since you last looked (only with the alert on)
async function friendBadge(cfg) {
  if (!cfg.unfriendDetection || !cfg.unfriendAlert) return chrome.action.setBadgeText({ text: '' });
  const { friendLog = [], friendLogSeen = 0 } = await chrome.storage.local.get(['friendLog', 'friendLogSeen']);
  const unseen = friendLog.filter((e) => e.type === 'removed' && !e.byYou && e.at > friendLogSeen).length;
  chrome.action.setBadgeBackgroundColor({ color: '#e5484d' });
  chrome.action.setBadgeText({ text: unseen ? String(unseen) : '' });
}
chrome.storage.onChanged.addListener(async (ch, area) => {
  if (area !== 'sync' || !ch.settings) return;
  const o = { ...RAIO_FEATURES.DEFAULTS, ...(ch.settings.oldValue || {}) }, n = { ...RAIO_FEATURES.DEFAULTS, ...(ch.settings.newValue || {}) };
  if (o.unfriendAlert !== n.unfriendAlert || o.unfriendDetection !== n.unfriendDetection) friendBadge(n).catch(() => {});
});

// ---- AutoSet friend dates from chat: finds the first message of your one-to-one chat with each friend ----
// Uses the chat service the Roblox website uses (apis.roblox.com/platform-chat-api/v1). Its replies are not
// documented, so fields are read in both snake_case and camelCase. Only dates are read, never message text.
const CHAT_API = 'https://apis.roblox.com/platform-chat-api/v1/';
const pick = (o, ...keys) => { for (const k of keys) if (o && o[k] != null) return o[k]; return undefined; };
const chatTime = (o) => { const v = pick(o, 'created_at', 'createdAt', 'sent', 'sent_at'); const t = typeof v === 'number' ? (v < 1e12 ? v * 1000 : v) : Date.parse(v); return t > 1e12 ? t : null; };
const shapeOf = (j) => (j && typeof j === 'object' ? Object.keys(j).slice(0, 12).join(', ') : typeof j);
let chatScanStop = false;
async function chatGet(url) {
  for (let i = 0; i < 4; i++) {
    const r = await fetch(url, { credentials: 'include', headers: { Accept: 'application/json' } });
    if (r.status === 429) { await new Promise((res) => setTimeout(res, 2000 * (i + 1))); continue; }
    if (r.status === 401) throw new Error('Sign in to Roblox in this browser first.');
    if (!r.ok) throw new Error(`Roblox chat answered ${r.status}`);
    return r.json();
  }
  throw new Error('Roblox chat is limiting requests right now. Try again in a few minutes.');
}
async function chatFirstDates(wanted, account) {
  const me = await whoAmI();
  if (!me) return { ok: false, error: 'Sign in to Roblox in this browser first.' };
  if (account && me.id !== account) return { ok: false, error: `This browser is signed in as @${me.name}. Switch to the account you are viewing to read its chats.` };
  const want = new Set(wanted), convs = {}; // friend id -> { id, created }
  const progress = (o) => chrome.storage.session.set({ chatScan: { at: Date.now(), ...o } }).catch(() => {});
  chatScanStop = false;
  // 1) Your conversations (newest first), keep one-to-one chats with the friends asked about
  let cursor = '', pages = 0, seen = 0;
  do {
    const j = await chatGet(`${CHAT_API}get-user-conversations?include_user_data=false&pageSize=30${cursor ? '&cursor=' + encodeURIComponent(cursor) : ''}`);
    const list = pick(j, 'conversations', 'data');
    if (!Array.isArray(list)) { if (pages === 0) return { ok: false, error: 'Roblox chat sent something unexpected (fields: ' + shapeOf(j) + '). Nothing was changed.' }; break; }
    for (const c of list) {
      seen++;
      const ids = (pick(c, 'participant_user_ids', 'participantUserIds') || []).map(Number).filter((x) => x && x !== me.id);
      const type = String(pick(c, 'type', 'conversation_type', 'conversationType') || '');
      if (ids.length !== 1 || /group/i.test(type) || !want.has(ids[0])) continue;
      const id = pick(c, 'id', 'conversation_id', 'conversationId');
      if (id != null && !convs[ids[0]]) convs[ids[0]] = { id: String(id), created: chatTime(c) };
    }
    cursor = pick(j, 'next_cursor', 'nextCursor', 'nextPageCursor') || '';
    pages++;
    await progress({ phase: 'chats', chats: seen, found: Object.keys(convs).length });
  } while (cursor && pages < 100 && !chatScanStop);
  // 2) For each chat, the oldest message (pages go from newest to oldest)
  const dates = {}, partial = {};
  const todo = Object.entries(convs);
  let n = 0;
  for (const [friend, c] of todo) {
    if (chatScanStop) break;
    let oldest = null, cur = '', p = 0;
    try {
      do {
        const j = await chatGet(`${CHAT_API}get-conversation-messages?conversation_id=${encodeURIComponent(c.id)}&pageSize=50${cur ? '&cursor=' + encodeURIComponent(cur) : ''}`);
        for (const m of pick(j, 'messages', 'data') || []) { const t = chatTime(m); if (t && (!oldest || t < oldest)) oldest = t; }
        cur = pick(j, 'next_cursor', 'nextCursor', 'nextPageCursor') || '';
        p++;
      } while (cur && p < 60 && !chatScanStop);
    } catch (e) { if (/Sign in|limiting/.test(e.message)) throw e; }
    const t = [oldest, c.created].filter(Boolean).reduce((a, b) => Math.min(a, b), Infinity);
    if (t < Infinity) { dates[friend] = t; if (cur) partial[friend] = true; }
    await progress({ phase: 'messages', done: ++n, total: todo.length });
  }
  await chrome.storage.session.remove('chatScan').catch(() => {});
  return { ok: true, dates, partial, chats: seen, withChat: todo.length, stopped: chatScanStop };
}

// ---- Banned profile viewer: Roblox redirects banned profiles to /request-error, so remember which profile it was ----
chrome.webRequest.onBeforeRedirect.addListener(async (d) => {
  const m = d.url.match(/\/users\/(\d+)\/profile/i);
  if (!m || !/request-error/i.test(d.redirectUrl)) return;
  const { bannedRedirects = {} } = await chrome.storage.session.get('bannedRedirects');
  bannedRedirects[d.tabId] = Number(m[1]);
  await chrome.storage.session.set({ bannedRedirects });
}, { urls: ['https://www.roblox.com/users/*'], types: ['main_frame'] });

// ---- Trade notifier, auto-decline and outbound protection (checks every 2 minutes) ----
// Never accepts anything. Auto-decline and outbound protection are off by default.
ensureAlarm('raio-trades', { periodInMinutes: 2, delayInMinutes: 1 });
chrome.alarms.onAlarm.addListener(async (a) => {
  if (a.name !== 'raio-trades') return;
  const settings = await RAIO_FEATURES.loadSettings();
  const cfg = { ...RAIO_FEATURES.DEFAULTS, ...(settings || {}) };
  if (cfg.tradeNotifier || cfg.autoDecline || cfg.outboundProtection) checkTrades(cfg).catch(() => {});
});

async function tradeLogAdd(entry) {
  const { tradeLog = [] } = await chrome.storage.local.get('tradeLog');
  tradeLog.unshift(entry); tradeLog.splice(200);
  await chrome.storage.local.set({ tradeLog });
}

async function checkTrades(cfg) {
  const me = await whoAmI();
  if (!me) return;
  const { items } = await getRolimons();
  const { seenTrades = {}, checkedOutbound = {} } = await chrome.storage.local.get(['seenTrades', 'checkedOutbound']);
  const firstRun = !seenTrades[me.id];
  const seen = new Set(seenTrades[me.id] || []);
  const markSeen = async (id) => { seen.add(id); seenTrades[me.id] = [...seen].slice(-300); await chrome.storage.local.set({ seenTrades }); };
  const inbound = (await rbx('https://trades.roblox.com/v1/trades/Inbound?limit=25&sortOrder=Desc')).data;
  for (const t of inbound) {
    if (seen.has(t.id)) continue;
    if (firstRun) { seen.add(t.id); continue; } // don't notify about trades that were already waiting when the extension started watching
    const d = await rbx(`https://trades.roblox.com/v1/trades/${t.id}`);
    const s = RAIO_TRADE.summarize(items, d, me.id);
    const loss = -s.diffPct;
    const badProj = cfg.declineProjected && s.get.projected;
    if (cfg.autoDecline && d.isActive && (loss >= Number(cfg.autoDeclineThreshold) || badProj)) {
      try {
        await rbx(`https://trades.roblox.com/v1/trades/${t.id}/decline`, {});
        await tradeLogAdd({ id: t.id, action: 'Declined', partner: t.user.name, diff: s.diff, diffPct: s.diffPct, at: Date.now(), reason: badProj ? 'projected item' : 'value loss' });
        await markSeen(t.id);
        continue;
      } catch { continue; } // decline failed: leave it unseen so the next check retries
    }
    if (cfg.tradeNotifier) {
      chrome.notifications.create('raio-trade-' + t.id, {
        type: 'basic', iconUrl: 'icons/icon128.png',
        title: `New trade from @${t.user.name}`,
        message: `You give ${s.give.value.toLocaleString()} · you get ${s.get.value.toLocaleString()} → ${s.diff >= 0 ? 'WIN +' : 'LOSS '}${s.diff.toLocaleString()} (${s.diffPct.toFixed(1)}%)${s.get.projected ? ' · ⚠ projected item' : ''}`
      });
    }
    await markSeen(t.id);
  }
  seenTrades[me.id] = [...seen].slice(-300);
  await chrome.storage.local.set({ seenTrades });

  // Trades that finished since the last check (yours accepted, or ones you accepted on another device)
  if (cfg.tradeNotifyCompleted) {
    const { seenCompleted = {} } = await chrome.storage.local.get('seenCompleted');
    const first = !seenCompleted[me.id];
    const done = new Set(seenCompleted[me.id] || []);
    try {
      const completed = (await rbx('https://trades.roblox.com/v1/trades/Completed?limit=10&sortOrder=Desc')).data;
      for (const t of completed) {
        if (done.has(t.id)) continue;
        done.add(t.id);
        if (first) continue;
        chrome.notifications.create('raio-done-' + t.id, { type: 'basic', iconUrl: 'icons/icon128.png', title: `Trade completed with @${t.user.name}`, message: 'Click to see it in the Trade Center.' });
      }
      seenCompleted[me.id] = [...done].slice(-200);
      await chrome.storage.local.set({ seenCompleted });
    } catch {}
  }

  if (cfg.outboundProtection) {
    const outbound = (await rbx('https://trades.roblox.com/v1/trades/Outbound?limit=25&sortOrder=Desc')).data;
    const done = checkedOutbound[me.id] || {};
    for (const t of outbound) {
      // Values move, so each outbound trade is re-checked at most every 30 minutes
      if (done[t.id] && Date.now() - done[t.id] < 30 * 60000) continue;
      done[t.id] = Date.now();
      const d = await rbx(`https://trades.roblox.com/v1/trades/${t.id}`);
      if (!d.isActive) continue;
      const s = RAIO_TRADE.summarize(items, d, me.id);
      if (-s.diffPct >= Number(cfg.outboundThreshold)) {
        try {
          await rbx(`https://trades.roblox.com/v1/trades/${t.id}/decline`, {});
          await tradeLogAdd({ id: t.id, action: 'Cancelled outbound', partner: t.user.name, diff: s.diff, diffPct: s.diffPct, at: Date.now(), reason: 'value loss' });
          if (cfg.tradeNotifier) chrome.notifications.create('raio-out-' + t.id, { type: 'basic', iconUrl: 'icons/icon128.png', title: 'Outbound trade cancelled', message: `Your trade with @${t.user.name} would now lose ${Math.abs(s.diffPct).toFixed(1)}% value, so it was cancelled.` });
        } catch {}
      }
    }
    for (const id of Object.keys(done)) if (Date.now() - done[id] > 7 * 86400000) delete done[id];
    checkedOutbound[me.id] = done;
  }
  await chrome.storage.local.set({ seenTrades, checkedOutbound });
}
chrome.notifications.onClicked.addListener(async (id) => {
  if (id === 'raio-update') return chrome.tabs.create({ url: chrome.runtime.getURL('pages/options.html#updates') });
  const page = (h) => chrome.tabs.create({ url: chrome.runtime.getURL('pages/trades.html') + h });
  if (id.startsWith('raio-trade-')) return page('#Inbound');
  if (id.startsWith('raio-out-')) return page('#log');
  if (id.startsWith('raio-done-')) return page('#Completed');
  if (id.startsWith('raio-alert-')) return page('#alerts');
  const { notifLinks = {} } = await chrome.storage.session.get('notifLinks');
  if (notifLinks[id]?.open) chrome.tabs.create({ url: notifLinks[id].open });
});
chrome.notifications.onButtonClicked.addListener(async (id) => {
  const { notifLinks = {} } = await chrome.storage.session.get('notifLinks');
  if (notifLinks[id]?.join) chrome.tabs.create({ url: notifLinks[id].join }); // Roblox's own "start game" page launches the game
});

// STORE-STRIP-START (left out of the Chrome Web Store build by tools/build-store.mjs)
// ---- Claude Code bridge (read-only) ----
// When "Connect Claude Code" is on, connect to the local bridge (claude-bridge/server.js, started by
// Claude Code) on 127.0.0.1 and answer its questions about the user's trades and item values.
// It can only read: no accept, decline, counter or send.
const BRIDGE_PORTS = [47811, 47812, 47813, 47814, 47815];
const bridgeSockets = new Map(); // port -> WebSocket
let bridgeLastError = '';

async function bridgeCfg() {
  const settings = await RAIO_FEATURES.loadSettings();
  return { ...RAIO_FEATURES.DEFAULTS, ...(settings || {}) };
}
let bridgeLastWritten = '', bridgeFails = 0, bridgeSkip = 0;
async function bridgeStatus() {
  const open = [...bridgeSockets.entries()].filter(([, s]) => s.raioPaired).map(([p]) => p);
  const st = { connected: open.length, ports: open, error: open.length ? '' : bridgeLastError };
  const key = JSON.stringify(st);
  if (key === bridgeLastWritten) return; // only write when something changed
  bridgeLastWritten = key;
  await chrome.storage.local.set({ claudeBridgeStatus: { ...st, at: Date.now() } });
}
async function bridgeTick(force) {
  if (!force && bridgeSkip > 0) { bridgeSkip--; return; } // backing off while no bridge answers
  const cfg = await bridgeCfg();
  const code = String(cfg.claudeToken || '').trim().toUpperCase();
  if (!cfg.claudeBridge || !code) {
    for (const s of bridgeSockets.values()) try { s.close(); } catch {}
    bridgeSockets.clear(); bridgeLastError = cfg.claudeBridge ? 'Paste the pairing code first.' : '';
    return bridgeStatus();
  }
  let me = null;
  try { me = await rbx('https://users.roblox.com/v1/users/authenticated'); } catch {}
  for (const port of BRIDGE_PORTS) {
    const old = bridgeSockets.get(port);
    if (old && old.readyState <= 1) { if (old.raioPaired) old.send(JSON.stringify({ type: 'ping' })); continue; }
    let ws;
    try { ws = new WebSocket(`ws://127.0.0.1:${port}`); } catch { continue; }
    bridgeSockets.set(port, ws);
    ws.onopen = () => ws.send(JSON.stringify({ type: 'hello', token: code, version: chrome.runtime.getManifest().version, user: me ? { id: me.id, name: me.name } : null }));
    ws.onclose = () => {
      if (bridgeSockets.get(port) === ws) bridgeSockets.delete(port);
      if (![...bridgeSockets.values()].some((x) => x.raioPaired || x.readyState === 0)) {
        if (!ws.raioPaired) {
          bridgeLastError = 'Claude Code is not running the roblox-trades bridge.';
          bridgeFails++; bridgeSkip = Math.min(10, bridgeFails); // wait up to 5 minutes between tries
        }
      }
      bridgeStatus();
    };
    ws.onerror = () => {};
    ws.onmessage = async (ev) => {
      let msg; try { msg = JSON.parse(ev.data); } catch { return; }
      if (msg.type === 'welcome') { ws.raioPaired = true; bridgeLastError = ''; bridgeFails = 0; bridgeSkip = 0; bridgeStatus(); return; }
      if (msg.type === 'reject') { bridgeLastError = 'Claude Code rejected the pairing code. Copy the code Claude shows you again.'; bridgeStatus(); return; }
      if (msg.type === 'pong' || !msg.id) return;
      try { ws.send(JSON.stringify({ id: msg.id, result: await bridgeHandle(msg.method, msg.params || {}) })); }
      catch (e) { ws.send(JSON.stringify({ id: msg.id, error: e.message })); }
    };
  }
  bridgeStatus();
}
// Keep the worker alive while connected (Chrome keeps it running while WebSocket messages flow)
setInterval(() => { for (const s of bridgeSockets.values()) if (s.raioPaired && s.readyState === 1) s.send(JSON.stringify({ type: 'ping' })); }, 20000);
// The 30-second retry alarm only exists while the Claude bridge is switched on
async function bridgeAlarm() {
  const on = !!(await RAIO_FEATURES.loadSettings()).claudeBridge;
  if (on) ensureAlarm('raio-bridge', { periodInMinutes: 0.5 }); else chrome.alarms.clear('raio-bridge');
}
bridgeAlarm().catch(() => {});
chrome.storage.onChanged.addListener((ch, area) => { if (area === 'sync' && ch.settings) bridgeAlarm().catch(() => {}); });
chrome.alarms.onAlarm.addListener((a) => { if (a.name === 'raio-bridge') bridgeTick().catch(() => {}); });
chrome.storage.onChanged.addListener((ch, area) => { if ((area === 'sync' && ch.settings) || (area === 'local' && ch.settingsLocal)) { bridgeFails = 0; bridgeSkip = 0; bridgeTick(true).catch(() => {}); } });
bridgeTick(true).catch(() => {});

const bridgeSleep = (ms) => new Promise((r) => setTimeout(r, ms));
function bridgeItem(r, id) {
  if (!r) return { id: Number(id), name: null, onRolimons: false };
  return { id: Number(id), name: r[0], acronym: r[1] || undefined, value: r[3] > 0 ? r[3] : null, rap: r[2], valueUsed: r[3] > 0 ? r[3] : r[4] > 0 ? r[4] : r[2],
    demand: RAIO_TRADE.DEMAND[r[5]] || 'Unknown', trend: RAIO_TRADE.TREND[r[6]] || 'Unknown', projected: r[7] === 1, hyped: r[8] === 1, rare: r[9] === 1 };
}
function bridgeSide(s) {
  return {
    user: s.user ? { id: s.user.id, name: s.user.name, displayName: s.user.displayName } : null,
    items: s.assets.map((a) => ({ assetId: a.assetId, name: a.name, acronym: a.acronym || undefined, serial: a.serialNumber || undefined, value: a.value, valued: a.valued, rap: a.rap,
      demand: RAIO_TRADE.DEMAND[a.demand] || 'Unknown', trend: RAIO_TRADE.TREND[a.trend] || 'Unknown', projected: a.projected || undefined, hyped: a.hyped || undefined, rare: a.rare || undefined })),
    robux: s.robux, totalValue: s.value, totalRap: s.rap, hasProjected: s.projected
  };
}
async function bridgeTrade(id, roli, myId) {
  const d = await rbx(`https://trades.roblox.com/v1/trades/${id}`);
  const s = RAIO_TRADE.summarize(roli, d, myId);
  const pct = Math.round(s.diffPct * 10) / 10;
  return {
    id: d.id, status: d.status, created: d.created, expiration: d.expiration || undefined,
    partner: (d.offers.find((o) => o.user?.id !== myId) || {}).user?.name,
    give: bridgeSide(s.give), get: bridgeSide(s.get),
    valueDiff: s.diff, valueDiffPct: pct, rapDiff: s.rapDiff,
    verdict: Math.abs(pct) < 1 ? 'EVEN' : s.diff > 0 ? 'WIN' : 'LOSS',
    warnings: [s.get.projected ? 'You would receive a projected item (inflated RAP)' : null, s.get.assets.some((a) => !a.valued) ? 'Some received items have no Rolimons value (RAP used)' : null].filter(Boolean)
  };
}
async function bridgeHandle(method, p) {
  const roliData = await getRolimons(60 * 1000); // values at most a minute old
  const roli = roliData.items;
  const me = await rbx('https://users.roblox.com/v1/users/authenticated').catch(() => null);
  if (method === 'item_values') {
    const out = [];
    for (const q of (p.queries || []).slice(0, 30)) {
      const ql = String(q).trim().toLowerCase();
      let hits = /^\d+$/.test(ql) && roli[ql] ? [[ql, roli[ql]]] : Object.entries(roli).filter(([, r]) => (r[1] || '').toLowerCase() === ql || r[0].toLowerCase() === ql);
      if (!hits.length) hits = Object.entries(roli).filter(([, r]) => r[0].toLowerCase().includes(ql)).sort((a, b) => b[1][2] - a[1][2]).slice(0, 5);
      out.push({ query: q, matches: hits.map(([id, r]) => bridgeItem(r, id)) });
    }
    return out;
  }
  if (!me) throw new Error('Not signed in to roblox.com in this browser. Sign in, then try again.');
  if (method === 'list_trades') {
    const type = { inbound: 'Inbound', outbound: 'Outbound', completed: 'Completed', inactive: 'Inactive' }[p.type];
    if (!type) throw new Error('type must be inbound, outbound, completed or inactive');
    const limit = Math.min(25, Math.max(1, Number(p.limit) || 10));
    const list = (await rbx(`https://trades.roblox.com/v1/trades/${type}?limit=25&sortOrder=Desc`)).data.slice(0, limit);
    const trades = [];
    for (const t of list) {
      try { trades.push(await bridgeTrade(t.id, roli, me.id)); }
      catch (e) { trades.push({ id: t.id, partner: t.user?.name, error: e.message }); }
      await bridgeSleep(250); // stay under Roblox's trade API rate limit
    }
    return { signedInAs: me.name, type: p.type, count: trades.length, valuesFrom: new Date(roliData.at).toISOString(), trades };
  }
  if (method === 'get_trade') return bridgeTrade(Number(p.id), roli, me.id);
  if (method === 'my_limiteds') {
    const items = []; let cursor = '';
    for (let i = 0; i < 20; i++) {
      const j = await rbx(`https://inventory.roblox.com/v1/users/${me.id}/assets/collectibles?limit=100&sortOrder=Desc${cursor ? '&cursor=' + encodeURIComponent(cursor) : ''}`);
      items.push(...j.data);
      if (!(cursor = j.nextPageCursor)) break;
    }
    const list = items.map((a) => ({ ...bridgeItem(roli[a.assetId], a.assetId), name: a.name, serial: a.serialNumber || undefined, userAssetId: a.userAssetId, robloxRap: a.recentAveragePrice }))
      .sort((a, b) => (b.valueUsed || 0) - (a.valueUsed || 0));
    return { signedInAs: me.name, count: list.length, totalValue: list.reduce((s, a) => s + (a.valueUsed || a.robloxRap || 0), 0), totalRap: list.reduce((s, a) => s + (a.robloxRap || 0), 0), items: list };
  }
  throw new Error('Unknown request ' + method);
}
// STORE-STRIP-END

// ---- Fast join: remember each account's last server (public or private) ----
async function saveLastPlayed(userId, rec) {
  const { lastPlayed = {}, privateHints = {} } = await chrome.storage.local.get(['lastPlayed', 'privateHints']);
  const prev = lastPlayed[userId];
  const root = rec.rootPlaceId || rec.placeId;
  if (prev && rec.gameId && prev.gameId === rec.gameId) {
    // Same server as before: keep any private-server code we already found
    for (const k of ['accessCode', 'linkCode', 'privateName']) if (prev[k] && !rec[k]) rec[k] = prev[k];
  } else if (!rec.accessCode && !rec.linkCode) {
    // A private server link opened in the last 15 minutes for this game?
    const hint = privateHints[userId];
    if (hint && (hint.placeId === root || hint.placeId === rec.placeId) && Date.now() - hint.at < 15 * 60e3) rec.linkCode = hint.linkCode;
    // Or one of the private servers you can see for this game, running this exact server
    if (!rec.linkCode && rec.gameId) {
      try {
        const j = await rbx(`https://games.roblox.com/v1/games/${root}/private-servers?limit=100`);
        const s = (j.data || []).find((x) => x.id === rec.gameId);
        if (s?.accessCode) Object.assign(rec, { accessCode: s.accessCode, privateName: s.name || 'Private server' });
      } catch {}
    }
  }
  lastPlayed[userId] = { ...rec, at: Date.now() };
  await chrome.storage.local.set({ lastPlayed });
}

// ---- Roblox Account Manager (ic3w0lf22) bridge for ⚡ fast join ----
// RAM runs a small web server on this PC (default http://localhost:7963). Its LaunchAccount call starts
// Roblox for one of ITS saved accounts, with its own session and multi-instance support, so the
// browser's own login is not touched. Needs in RAM's settings: Enable Web Server, Allow LaunchAccount,
// and a password (6+ letters/numbers) that is also typed into the extension's options.
async function ramSettings() {
  const settings = await RAIO_FEATURES.loadSettings();
  const cfg = { ...RAIO_FEATURES.DEFAULTS, ...(settings || {}) };
  return { on: !!cfg.ramLaunch, port: Math.max(1, Math.min(65535, Number(cfg.ramPort) || 7963)), password: String(cfg.ramPassword || '') };
}
async function ramWanted() {
  const c = await ramSettings();
  return c.on;
}
async function ramCall(path, params, timeout = 4000) {
  const c = await ramSettings();
  if (!(await chrome.permissions.contains({ origins: ['http://localhost/*'] })))
    throw new Error('The extension may not talk to Roblox Account Manager yet. Open Options → Accounts and switch "Use Roblox Account Manager" off and on again to allow it.');
  const q = new URLSearchParams({ ...params, ...(c.password ? { Password: c.password } : {}) });
  const ctl = new AbortController(); const t = setTimeout(() => ctl.abort(), timeout);
  try {
    // RAM only answers on "localhost" (not 127.0.0.1)
    const r = await fetch(`http://localhost:${c.port}/${path}${q.size ? '?' + q : ''}`, { signal: ctl.signal, cache: 'no-store' });
    return { status: r.status, text: (await r.text()).slice(0, 300) };
  } finally { clearTimeout(t); }
}
async function ramRunning() {
  try { const r = await ramCall('Running', {}, 1500); return r.status === 200; } catch (e) { if (/may not talk/.test(e.message)) throw e; return false; }
}
// Same rules as the in-page fast join: private server → last server if still running → backup → last game.
async function fastJoinTarget(userId) {
  const { lastPlayed = {}, fastJoinTargets = {} } = await chrome.storage.local.get(['lastPlayed', 'fastJoinTargets']);
  const last = lastPlayed[userId], backup = fastJoinTargets[userId];
  if (last && (last.accessCode || last.linkCode))
    return { placeId: last.rootPlaceId || last.placeId, accessCode: last.accessCode, linkCode: last.linkCode, name: last.name, why: `the private server${last.privateName ? ' "' + last.privateName + '"' : ''} in ${last.name || 'your last game'}` };
  if (last?.gameId) {
    let alive = false;
    try { alive = (await rbx('https://gamejoin.roblox.com/v1/join-game-instance', { placeId: Number(last.placeId), gameId: last.gameId, gameJoinAttemptId: crypto.randomUUID(), isTeleport: false })).status === 2; } catch {}
    if (alive) return { placeId: last.placeId, gameId: last.gameId, name: last.name, why: `your last server in ${last.name || 'your last game'}` };
  }
  if (backup) {
    const t = await resolveJoinLink(backup.url).catch(() => null);
    if (t) return { ...t, name: backup.label, why: last ? 'your backup choice (the last server has ended)' : 'your backup choice' };
  }
  if (last) return { placeId: last.rootPlaceId || last.placeId, name: last.name, why: `a new server in ${last.name || 'your last game'} (the last one has ended)` };
  return null;
}
async function resolveJoinLink(text) {
  text = String(text || '').trim();
  if (/^\d+$/.test(text)) return { placeId: Number(text) };
  const u = new URL(text.startsWith('http') ? text : 'https://' + text);
  const share = u.searchParams.get('code');
  if (/\/share/i.test(u.pathname) && share) {
    const r = await rbx('https://apis.roblox.com/sharelinks/v1/resolve-link', { linkId: share, linkType: u.searchParams.get('type') || 'Server' });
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
async function ramFastJoin(userId) {
  if ((await hasPin()) && !(await sessionKey())) throw new Error(LOCKED); // the PIN lock covers launching accounts too
  if (!(await ramRunning())) {
    const { port } = await ramSettings();
    throw new Error(`Roblox Account Manager is not answering on port ${port}. Open it, and in its Settings turn on "Enable Web Server" (then restart RAM).`);
  }
  const { accounts = [] } = await chrome.storage.local.get('accounts');
  const acc = accounts.find((a) => Number(a.userId) === userId);
  const t = await fastJoinTarget(userId);
  if (!t) throw new Error('No last server saved for this account yet, and no backup game set. Set one with 🔗 (popup) or ⋮ → "Backup game" (Accounts menu).');
  // RAM's JobId: a server ID, a private server access code (with JoinVIP), or "privateServerLinkCode=…" (RAM looks up the code itself)
  const params = { Account: String(userId), PlaceId: String(t.placeId) };
  if (t.accessCode) Object.assign(params, { JobId: t.accessCode, JoinVIP: 'true' });
  else if (t.linkCode) params.JobId = 'privateServerLinkCode=' + t.linkCode;
  else if (t.gameId) params.JobId = t.gameId;
  const r = await ramCall('LaunchAccount', params, 8000);
  if (r.status === 200) {
    await saveLastPlayed(userId, { placeId: Number(t.placeId), rootPlaceId: Number(t.placeId), gameId: t.gameId || null, accessCode: t.accessCode, linkCode: t.linkCode, name: t.name || '' });
    return { message: `Roblox Account Manager is starting ${acc?.displayName || 'the account'} in ${t.why}.` };
  }
  if (/not allowed/i.test(r.text)) throw new Error('Roblox Account Manager refused: turn on "Allow LaunchAccount" in its Settings (Web Server section).');
  if (/password/i.test(r.text)) throw new Error('Roblox Account Manager refused the password. Set a password in RAM (6+ letters or numbers, then restart RAM) and type the same one in Options → Accounts.');
  if (r.status === 400 && !/PlaceId/i.test(r.text)) throw new Error(`${acc?.displayName || 'This account'} is not in Roblox Account Manager. Add it there first (or turn off "Use Roblox Account Manager").`);
  throw new Error('Roblox Account Manager said: ' + (r.text || 'HTTP ' + r.status));
}

async function fastJoinMessage(msg, sender) {
  if (msg.type === 'fastjoin:hint') { // a private server link was opened on roblox.com
    const me = await whoAmI();
    if (!me || !msg.placeId || !msg.linkCode) return {};
    const { privateHints = {} } = await chrome.storage.local.get('privateHints');
    privateHints[me.id] = { placeId: Number(msg.placeId), linkCode: String(msg.linkCode), at: Date.now() };
    await chrome.storage.local.set({ privateHints });
    return {};
  }
  if (msg.type === 'fastjoin:joined') { // the extension just launched a server: we know exactly where
    const me = await whoAmI();
    if (me && msg.placeId) await saveLastPlayed(me.id, { placeId: Number(msg.placeId), rootPlaceId: Number(msg.placeId), gameId: msg.gameId || null, accessCode: msg.accessCode || undefined, linkCode: msg.linkCode || undefined, name: msg.name || '' });
    return {};
  }
  if (msg.type === 'fastjoin:take') { // a Roblox tab asks whether it should start a fast join
    const { pendingJoin } = await chrome.storage.session.get('pendingJoin');
    if (!pendingJoin || pendingJoin.tabId !== sender.tab?.id || Date.now() - pendingJoin.at > 90e3) return { job: null };
    await chrome.storage.session.remove('pendingJoin');
    const { lastPlayed = {}, fastJoinTargets = {} } = await chrome.storage.local.get(['lastPlayed', 'fastJoinTargets']);
    return { job: { userId: pendingJoin.userId, last: lastPlayed[pendingJoin.userId] || null, backup: fastJoinTargets[pendingJoin.userId] || null } };
  }
  return null;
}


// ---- Encrypted account backup key ----
const BACKUP_ITER = 310000;
async function backupKey(password, salt, iter = BACKUP_ITER) {
  const base = await crypto.subtle.importKey('raw', new TextEncoder().encode(password), 'PBKDF2', false, ['deriveKey']);
  return crypto.subtle.deriveKey({ name: 'PBKDF2', hash: 'SHA-256', salt, iterations: iter }, base, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
}

// ---- Inventory value history: your limiteds' RAP and Rolimons value, one point per day ----
ensureAlarm('raio-valuehist', { periodInMinutes: 60, delayInMinutes: 2 });
chrome.alarms.onAlarm.addListener(async (a) => {
  if (a.name !== 'raio-valuehist') return;
  const settings = await RAIO_FEATURES.loadSettings();
  if ({ ...RAIO_FEATURES.DEFAULTS, ...(settings || {}) }.valueHistory) recordValueHistory(false).catch(() => {});
});
async function recordValueHistory(force) {
  const me = await whoAmI();
  if (!me) throw new Error('Sign in to roblox.com first.');
  const { valueHistory = {} } = await chrome.storage.local.get('valueHistory');
  const list = valueHistory[me.id] || [];
  const day = new Date().toISOString().slice(0, 10);
  const last = list[list.length - 1];
  if (!force && last && last.d === day && Date.now() - last.at < 6 * 3600e3) return last; // refreshed at most every 6 hours
  const { items } = await getRolimons();
  let rap = 0, value = 0, count = 0, cursor = '';
  for (let i = 0; i < 50; i++) {
    const j = await rbx(`https://inventory.roblox.com/v1/users/${me.id}/assets/collectibles?sortOrder=Asc&limit=100${cursor ? '&cursor=' + encodeURIComponent(cursor) : ''}`);
    for (const it of j.data || []) {
      count++;
      const r = items[it.assetId];
      const itemRap = Number(it.recentAveragePrice) || (r ? r[2] : 0) || 0;
      rap += itemRap;
      value += r && r[3] > 0 ? r[3] : itemRap;
    }
    if (!(cursor = j.nextPageCursor)) break;
  }
  const entry = { d: day, at: Date.now(), rap, value, count };
  if (last && last.d === day) list[list.length - 1] = entry; else list.push(entry);
  valueHistory[me.id] = list.slice(-730); // two years
  await chrome.storage.local.set({ valueHistory });
  return entry;
}

// ---- Price alerts: watch an item's lowest price, RAP or Rolimons value (every 10 minutes) ----
ensureAlarm('raio-pricealerts', { periodInMinutes: 10, delayInMinutes: 1 });
chrome.alarms.onAlarm.addListener(async (a) => {
  if (a.name !== 'raio-pricealerts') return;
  const settings = await RAIO_FEATURES.loadSettings();
  if ({ ...RAIO_FEATURES.DEFAULTS, ...(settings || {}) }.priceAlerts) checkPriceAlerts().catch(() => {});
});
async function checkPriceAlerts() {
  const { priceAlerts = [] } = await chrome.storage.local.get('priceAlerts');
  if (!priceAlerts.length) return { checked: 0, fired: 0 };
  const needPrice = priceAlerts.filter((x) => x.metric === 'price');
  const prices = {};
  for (let i = 0; i < needPrice.length; i += 100) {
    try {
      const j = await rbx('https://catalog.roblox.com/v1/catalog/items/details', { items: needPrice.slice(i, i + 100).map((x) => ({ itemType: x.kind === 'bundle' ? 'Bundle' : 'Asset', id: Number(x.itemId) })) });
      for (const d of j.data || []) {
        const p = d.lowestResalePrice || d.lowestPrice || d.price;
        if (p > 0) prices[(d.itemType === 'Bundle' ? 'b' : 'a') + d.id] = p;
      }
    } catch {}
  }
  let roli = null;
  if (priceAlerts.some((x) => x.metric !== 'price')) roli = (await getRolimons().catch(() => ({ items: {} }))).items;
  let fired = 0;
  for (const al of priceAlerts) {
    const cur = al.metric === 'price' ? prices[(al.kind === 'bundle' ? 'b' : 'a') + al.itemId]
      : al.metric === 'rap' ? roli?.[al.itemId]?.[2] : (roli?.[al.itemId]?.[3] > 0 ? roli[al.itemId][3] : null);
    if (!(cur > 0)) continue;
    al.lastValue = cur; al.checkedAt = Date.now();
    const hit = al.op === 'below' ? cur <= al.target : cur >= al.target;
    if (hit && al.armed !== false) {
      al.armed = false; al.firedAt = Date.now(); fired++;
      const what = { price: 'Lowest price', rap: 'RAP', value: 'Rolimons value' }[al.metric];
      chrome.notifications.create('raio-alert-' + al.id + '-' + Date.now(), { type: 'basic', iconUrl: 'icons/icon128.png', title: `Price alert: ${al.name}`, message: `${what} is now ${cur.toLocaleString()} (your alert: ${al.op} ${Number(al.target).toLocaleString()}).` });
    } else if (!hit) al.armed = true; // fires again the next time it crosses
  }
  // Re-read so edits made while checking are kept; only copy the check results over
  const { priceAlerts: latest = [] } = await chrome.storage.local.get('priceAlerts');
  for (const x of latest) { const y = priceAlerts.find((p) => p.id === x.id); if (y) Object.assign(x, { lastValue: y.lastValue, checkedAt: y.checkedAt, armed: y.armed, firedAt: y.firedAt }); }
  await chrome.storage.local.set({ priceAlerts: latest });
  return { checked: priceAlerts.length, fired };
}

// ---- Friend game alerts: a notification when a friend you picked starts playing ----
chrome.alarms.onAlarm.addListener(async (a) => {
  if (a.name !== 'raio-playtime') return;
  const settings = await RAIO_FEATURES.loadSettings();
  if (!{ ...RAIO_FEATURES.DEFAULTS, ...(settings || {}) }.friendGameAlerts) return;
  const { friendWatch = {}, friendWatchState = {} } = await chrome.storage.local.get(['friendWatch', 'friendWatchState']);
  const ids = Object.keys(friendWatch).map(Number).filter(Boolean).slice(0, 100);
  if (!ids.length) return;
  for (let i = 0; i < ids.length; i += 50) {
    let pres; try { pres = (await rbx('https://presence.roblox.com/v1/presence/users', { userIds: ids.slice(i, i + 50) })).userPresences || []; } catch { continue; }
    for (const p of pres) {
      const prev = friendWatchState[p.userId];
      const inGame = p.userPresenceType === 2;
      const key = inGame ? String(p.universeId || p.placeId || 'game') : '';
      if (inGame && prev && prev.key !== key) { // first check only records the state, so turning it on doesn't fire for everyone already playing
        const f = friendWatch[p.userId] || {};
        const id = 'raio-friend-' + p.userId + '-' + Date.now();
        const join = p.placeId ? `https://www.roblox.com/games/start?placeId=${p.rootPlaceId || p.placeId}${p.gameId ? '&gameInstanceId=' + p.gameId : ''}` : null;
        chrome.notifications.create(id, {
          type: 'basic', iconUrl: 'icons/icon128.png',
          title: `${f.displayName || f.name || 'A friend'} started playing`,
          message: p.lastLocation ? p.lastLocation : 'Roblox doesn’t share which game.',
          buttons: join ? [{ title: p.gameId ? 'Join their server' : 'Open the game' }] : []
        });
        const { notifLinks = {} } = await chrome.storage.session.get('notifLinks');
        notifLinks[id] = { join, open: `https://www.roblox.com/users/${p.userId}/profile` };
        for (const k of Object.keys(notifLinks).slice(0, -50)) delete notifLinks[k];
        await chrome.storage.session.set({ notifLinks });
      }
      friendWatchState[p.userId] = { key, at: Date.now() };
    }
  }
  await chrome.storage.local.set({ friendWatchState });
});

// ---------- Limited Detector ----------
// Watches limiteds worth at least X (Rolimons value, or RAP) and notifies the moment the lowest resale price
// drops to Y or less. It only notifies, unless the user turned on Auto Buy in the Sniper tab (see abRun). Short intervals run on a timer (the extension API calls on
// every tick keep the service worker awake); an alarm every 30 s restarts the timer if Chrome stopped it.
const LD = { timer: null, running: false, lastRun: 0, backoffUntil: 0 };
const ldParseAmount = (s) => {
  const m = /^\s*([\d.,]+)\s*([kmb])?\s*$/i.exec(String(s ?? ''));
  if (!m) return NaN;
  const n = Number(m[1].replace(/,/g, ''));
  return Math.round(n * ({ k: 1e3, m: 1e6, b: 1e9 }[(m[2] || '').toLowerCase()] || 1));
};
// Rules: the main "worth at least / selling for at most" pair plus extra "1M:5000, 250K:1000" pairs
function ldRules(cfg) {
  const rules = [];
  const main = { minValue: Number(cfg.ldMinValue) || 0, maxPrice: Number(cfg.ldMaxPrice) || 0 };
  if (main.minValue > 0 && main.maxPrice > 0) rules.push(main);
  for (const part of String(cfg.ldExtraRules || '').split(/[,;\n]+/)) {
    const [w, p] = part.split(/[:=>]+|\s+under\s+/i);
    const minValue = ldParseAmount(w), maxPrice = ldParseAmount(p);
    if (minValue > 0 && maxPrice > 0) rules.push({ minValue, maxPrice });
  }
  return rules;
}
const ldIntervalMs = (cfg) => Math.max(5000, (Number(cfg.ldInterval) || 30) * (cfg.ldIntervalUnit === 'minutes' ? 60000 : 1000));
async function ldConfig() {
  const settings = await RAIO_FEATURES.loadSettings();
  return { ...RAIO_FEATURES.DEFAULTS, ...(settings || {}) };
}
async function ldSetStatus(patch) {
  const { ldStatus = {} } = await chrome.storage.local.get('ldStatus');
  await chrome.storage.local.set({ ldStatus: { ...ldStatus, ...patch } });
}

async function ldCheck(force = false) {
  if (LD.running) return { ok: false, error: 'A check is already running.' };
  const cfg = await ldConfig();
  if (!cfg.limitedDetector && !force) return { ok: false, error: 'The detector is off.' };
  if (!(await premiumStatus()).unlocked) {
    await ldSetStatus({ at: Date.now(), error: '🔒 The Sniper is a paid feature for this Roblox account. Unlock it in the Trade Center → Sniper tab.' });
    return { ok: false, error: 'The Sniper is locked.' };
  }
  if (!force && Date.now() < LD.backoffUntil) return { ok: false, error: 'Waiting: Roblox asked to slow down.' };
  const rules = ldRules(cfg);
  if (!rules.length) { await ldSetStatus({ at: Date.now(), error: 'Set "Item worth at least" and "Selling for at most" (both above 0).' }); return { ok: false, error: 'No rules set.' }; }
  LD.running = true; LD.lastRun = Date.now();
  chrome.storage.session.set({ ldRun: { lastRun: LD.lastRun, backoffUntil: LD.backoffUntil } }).catch(() => {});
  const t0 = Date.now();
  try {
    const roli = (await getRolimons()).items;
    const minWorth = Math.min(...rules.map((r) => r.minValue));
    const worthOf = (r) => (cfg.ldWorth === 'rap' ? r[2] : r[3] > 0 ? r[3] : r[2]);
    // r[7] === 1: Rolimons marks the item projected (its RAP is pushed up), so it would raise false deals
    const watch = Object.entries(roli).filter(([, r]) => worthOf(r) >= minWorth && r[7] !== 1).map(([id, r]) => ({ id: Number(id), name: r[0], worth: worthOf(r), rap: r[2], value: r[3] }));
    const prices = {}, cids = {}; // cids: collectible item id per asset, needed only by Auto Buy
    for (let i = 0; i < watch.length; i += 100) {
      try {
        const j = await rbx('https://catalog.roblox.com/v1/catalog/items/details', { items: watch.slice(i, i + 100).map((w) => ({ itemType: 'Asset', id: w.id })) });
        for (const d of j.data || []) {
          // Only real resale listings count (never the item's original shop price)
          const p = d.lowestResalePrice > 0 ? d.lowestResalePrice : d.hasResellers && d.lowestPrice > 0 ? d.lowestPrice : null;
          if (p) { prices[d.id] = p; if (d.collectibleItemId) cids[d.id] = d.collectibleItemId; }
        }
      } catch (e) {
        if (/429/.test(e.message)) {
          LD.backoffUntil = Date.now() + 60000;
          chrome.storage.session.set({ ldRun: { lastRun: LD.lastRun, backoffUntil: LD.backoffUntil } }).catch(() => {});
          await ldSetStatus({ at: Date.now(), error: 'Roblox asked to slow down (too many requests). Paused for 1 minute. A longer interval avoids this.' });
          return { ok: false, error: 'Rate limited by Roblox.' };
        }
        throw e;
      }
      if (i + 100 < watch.length) await new Promise((r) => setTimeout(r, 120));
    }
    // Deals: any rule this item meets
    const { ldSeen = {}, ldHits = [] } = await chrome.storage.local.get(['ldSeen', 'ldHits']);
    const repeatMs = Math.max(1, Number(cfg.ldRepeatMins) || 10) * 60000;
    const found = [];
    let told = 0, extra = 0;
    for (const w of watch) {
      const price = prices[w.id];
      if (!price) continue;
      const rule = rules.find((r) => w.worth >= r.minValue && price <= r.maxPrice);
      if (!rule) continue;
      found.push({ ...w, price });
      const prev = ldSeen[w.id];
      if (prev && prev.price <= price && Date.now() - prev.at < repeatMs) continue; // already told you about this listing
      ldSeen[w.id] = { price, at: Date.now() };
      const hit = { id: w.id, name: w.name, price, worth: w.worth, at: Date.now() };
      ldHits.unshift(hit);
      if (++told > 5) { extra++; continue; } // at most 5 pop-ups per check, then one summary
      const nid = `raio-ld-${w.id}-${Date.now()}`;
      const url = `https://www.roblox.com/catalog/${w.id}`;
      chrome.notifications.create(nid, {
        type: 'basic', iconUrl: 'icons/icon128.png', priority: 2, requireInteraction: cfg.ldSticky !== false,
        title: `💎 ${w.name} for R$ ${price.toLocaleString()}`,
        message: `Worth about R$ ${w.worth.toLocaleString()} (${cfg.ldWorth === 'rap' ? 'RAP' : w.value > 0 ? 'Rolimons value' : 'RAP'}). Lowest price is now R$ ${price.toLocaleString()}. Deals like this go fast.`,
        buttons: [{ title: 'Open item page' }]
      });
      const { notifLinks = {} } = await chrome.storage.session.get('notifLinks');
      notifLinks[nid] = { open: url, join: url };
      const keys = Object.keys(notifLinks);
      for (const k of keys.slice(0, Math.max(0, keys.length - 50))) delete notifLinks[k];
      await chrome.storage.session.set({ notifLinks });
    }
    if (extra) chrome.notifications.create(`raio-ld-more-${Date.now()}`, {
      type: 'basic', iconUrl: 'icons/icon128.png', priority: 1,
      title: `${extra} more deal${extra === 1 ? '' : 's'} found`,
      message: 'See them all under Recent alerts in the extension options (Limited Detector).'
    });
    try { await abRun(found, rules, cids); } catch (e) { console.warn('Auto Buy', e); }
    for (const [id, s] of Object.entries(ldSeen)) if (Date.now() - s.at > 24 * 3600e3) delete ldSeen[id];
    await chrome.storage.local.set({ ldSeen, ldHits: ldHits.slice(0, 50) });
    await ldSetStatus({ at: Date.now(), ms: Date.now() - t0, watched: watch.length, priced: Object.keys(prices).length, requests: Math.ceil(watch.length / 100), matches: found.length, error: '' });
    return { ok: true, watched: watch.length, priced: Object.keys(prices).length, matches: found.length, ms: Date.now() - t0 };
  } catch (e) {
    await ldSetStatus({ at: Date.now(), error: 'Check failed: ' + e.message });
    return { ok: false, error: e.message };
  } finally { LD.running = false; }
}

// ---- Auto Buy (opt-in, off by default) ----
// Only runs when the user turned it on in the Sniper tab and accepted the risk warning there.
// Settings live in chrome.storage.local 'ldAutoBuy' (never synced, never exported, never set by a file or a Roblox page):
// { on, acceptedAt, userId, userName, maxPrice, daily }. It buys only on the account that turned it on, never more than
// maxPrice for one item, never more than `daily` Robux in 24 hours, and one copy of an item per 24 hours.
const AB_TRIED = new Map(); // listing id -> time, so a listing that failed is not retried every check
async function rbxRaw(url, body) {
  for (let i = 0; i < 2; i++) {
    const r = await fetch(url, { method: 'POST', credentials: 'include', headers: { 'Content-Type': 'application/json', 'X-CSRF-TOKEN': bgCsrf }, body: JSON.stringify(body) });
    if (r.status === 403 && r.headers.get('x-csrf-token') && i === 0) { bgCsrf = r.headers.get('x-csrf-token'); continue; }
    let json = null; try { json = await r.json(); } catch {}
    return { status: r.status, json };
  }
  return { status: 403, json: null };
}
async function abRun(found, rules, cids) {
  const { ldAutoBuy: ab } = await chrome.storage.local.get('ldAutoBuy');
  if (!ab || ab.on !== true || !ab.acceptedAt || !ab.userId || !(ab.maxPrice > 0) || !(ab.daily > 0)) return;
  const { ldBuys = [] } = await chrome.storage.local.get('ldBuys');
  const now = Date.now(), DAY = 24 * 3600e3;
  // Purchases that went through, or whose result is unknown, count toward the 24-hour limit
  const counted = ldBuys.filter((b) => now - b.at < DAY && (b.ok || b.unknown));
  let spent = counted.reduce((n, b) => n + b.price, 0);
  const boughtIds = new Set(counted.map((b) => b.id));
  const cands = found.filter((w) => cids[w.id] && w.price <= ab.maxPrice && !boughtIds.has(w.id))
    .sort((a, b) => b.worth / b.price - a.worth / a.price); // best deal first
  if (!cands.length) return;
  const me = await whoAmI();
  const log = async (rec) => {
    ldBuys.unshift({ ...rec, at: Date.now() });
    await chrome.storage.local.set({ ldBuys: ldBuys.slice(0, 100) });
  };
  if (!me || String(me.id) !== String(ab.userId)) {
    // Signed in to another account (or signed out): never buy with it
    if (!AB_TRIED.has('acct') || now - AB_TRIED.get('acct') > 30 * 60e3) {
      AB_TRIED.set('acct', now);
      await log({ id: cands[0].id, name: cands[0].name, price: cands[0].price, worth: cands[0].worth, ok: false, error: me ? `Skipped: signed in as @${me.name}, but Auto Buy is set for @${ab.userName}.` : 'Skipped: not signed in to Roblox.' });
    }
    return;
  }
  let tries = 0;
  for (const w of cands) {
    if (tries >= 3) break; // at most 3 purchase attempts per check
    const rule = rules.find((r) => w.worth >= r.minValue && w.price <= r.maxPrice);
    if (!rule) continue;
    const cap = Math.min(ab.maxPrice, rule.maxPrice, ab.daily - spent);
    if (cap <= 0) break;
    let listings;
    try { listings = (await rbx(`https://apis.roblox.com/marketplace-sales/v1/item/${cids[w.id]}/resellers?limit=10`)).data || []; }
    catch (e) { await log({ id: w.id, name: w.name, price: w.price, worth: w.worth, ok: false, error: 'Could not read the listings: ' + e.message }); continue; }
    const pick = listings
      .filter((l) => l.price > 0 && l.price <= cap && String(l.seller?.sellerId) !== String(me.id) && !AB_TRIED.has(l.collectibleItemInstanceId))
      .sort((a, b) => a.price - b.price)[0];
    if (!pick) continue; // already sold, or now above your limits
    tries++;
    AB_TRIED.set(pick.collectibleItemInstanceId, now);
    for (const [k, t] of AB_TRIED) if (now - t > 10 * 60e3) AB_TRIED.delete(k);
    const body = {
      collectibleItemId: cids[w.id], collectibleItemInstanceId: pick.collectibleItemInstanceId, collectibleProductId: pick.collectibleProductId,
      expectedCurrency: 1, expectedPrice: pick.price, // Roblox refuses the purchase if the price changed
      expectedPurchaserId: String(me.id), expectedPurchaserType: 'User',
      expectedSellerId: pick.seller?.sellerId, expectedSellerType: pick.seller?.sellerType || 'User',
      idempotencyKey: crypto.randomUUID()
    };
    let res;
    try { res = await rbxRaw(`https://apis.roblox.com/marketplace-sales/v1/item/${cids[w.id]}/purchase-resale`, body); }
    catch (e) { res = { status: 0, json: null, netError: e.message }; }
    const ok = res.status === 200 && res.json?.purchased === true;
    const unknown = !ok && (res.status === 0 || res.status >= 500); // can't tell if it went through: count it to stay safe
    const error = ok ? '' : res.netError ? 'Network error: ' + res.netError : (res.json?.errorMessage || res.json?.purchaseResult || res.json?.errors?.[0]?.message || 'HTTP ' + res.status);
    await log({ id: w.id, name: w.name, price: pick.price, worth: w.worth, serial: pick.serialNumber || null, ok, unknown, error });
    if (ok || unknown) { spent += pick.price; boughtIds.add(w.id); }
    chrome.notifications.create(`raio-ab-${w.id}-${Date.now()}`, {
      type: 'basic', iconUrl: 'icons/icon128.png', priority: 2, requireInteraction: true,
      title: ok ? `🛒 Bought ${w.name} for R$ ${pick.price.toLocaleString()}` : `Auto Buy failed: ${w.name}`,
      message: ok ? `Auto Buy spent R$ ${pick.price.toLocaleString()} (worth about R$ ${w.worth.toLocaleString()}). Spent in the last 24 hours: R$ ${spent.toLocaleString()} of R$ ${ab.daily.toLocaleString()}.` : `${error}. ${unknown ? 'It may still have gone through: check your inventory.' : 'No Robux were spent.'}`
    });
  }
}

let ldRestored = null, ldGen = 0;
async function ldSchedule() {
  const gen = ++ldGen; // only the newest call may set the timer (calls overlap while they wait on storage)
  clearTimeout(LD.timer);
  // The worker restarts often: pick up the last run and any 429 pause before deciding when to check
  ldRestored ||= chrome.storage.session.get('ldRun').then(({ ldRun }) => {
    if (ldRun) { LD.lastRun = Math.max(LD.lastRun, ldRun.lastRun || 0); LD.backoffUntil = Math.max(LD.backoffUntil, ldRun.backoffUntil || 0); }
  }).catch(() => {});
  await ldRestored;
  const cfg = await ldConfig();
  if (gen !== ldGen) return;
  clearTimeout(LD.timer);
  if (!cfg.limitedDetector) { chrome.alarms.clear('raio-ld'); return; }
  ensureAlarm('raio-ld', { periodInMinutes: 0.5 });
  const ms = ldIntervalMs(cfg);
  const delay = Math.max(0, LD.lastRun + ms - Date.now(), LD.backoffUntil - Date.now());
  LD.timer = setTimeout(async () => { await ldCheck(); ldSchedule(); }, delay);
}
chrome.alarms.onAlarm.addListener((a) => { if (a.name === 'raio-ld') ldSchedule(); });
chrome.storage.onChanged.addListener((ch, area) => {
  const c = area === 'sync' ? ch.settings : area === 'local' ? ch.settingsLocal : null;
  if (!c) return;
  // Only detector settings restart it (not the streamer hotkey or any other toggle)
  const a = c.oldValue || {}, b = c.newValue || {};
  const keys = [...new Set([...Object.keys(a), ...Object.keys(b)])].filter((k) => k === 'limitedDetector' || /^ld[A-Z]/.test(k));
  if (!keys.some((k) => JSON.stringify(a[k]) !== JSON.stringify(b[k]))) return;
  if (!a.limitedDetector && b.limitedDetector) LD.lastRun = 0; // just switched on: check now
  ldSchedule();
});
ldSchedule();
