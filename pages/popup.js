const { LIVE, DEFAULTS } = self.RAIO_FEATURES;
const QUICK = ['assetInspector', 'modelExplorer', 'serverBrowser', 'liveCounters', 'rolimonsValues', 'hideAds'];
const list = document.getElementById('list');
const send = (msg) => new Promise((res) => chrome.runtime.sendMessage(msg, (r) => res(r || { ok: false })));

self.RAIO_FEATURES.loadSettings().then((settings) => {
  document.getElementById('tradecenter').hidden = !settings.tradeCenter;
  document.getElementById('economy').hidden = !settings.economyDashboard;
  for (const id of QUICK) {
    const f = LIVE.find((x) => x[0] === id);
    if (!f) continue;
    const row = document.createElement('label');
    row.className = 'row';
    const sw = document.createElement('span'); sw.className = 'switch';
    const inp = document.createElement('input'); inp.type = 'checkbox'; inp.checked = !!settings[id];
    inp.onchange = () => send({ type: 'settings:patch', patch: { [id]: inp.checked } });
    sw.append(inp, document.createElement('span'));
    row.append(f[2], sw);
    list.append(row);
  }
});

// Quick account switcher: pinned first, then most recently used. ⚡ = switch + fast join, 🔗 = backup link
(async () => {
  const r = await send({ type: 'accounts:list' });
  const box = document.getElementById('accounts');
  if (!r.ok || !r.accounts.length) { box.innerHTML = '<div class="hint">No saved accounts yet.</div>'; return; }
  const { settings: s } = await chrome.storage.sync.get('settings');
  const fastOn = { ...DEFAULTS, ...(s || {}) }.fastJoin !== false;
  const ramOn = !!(s || {}).ramLaunch; // Roblox Account Manager launches accounts itself
  let { lastPlayed = {}, fastJoinTargets: backups = {} } = await chrome.storage.local.get(['lastPlayed', 'fastJoinTargets']);
  const sorted = r.accounts.slice().sort((a, b) => ((b.pinned ? 1 : 0) - (a.pinned ? 1 : 0)) || ((b.lastUsed || 0) - (a.lastUsed || 0))).slice(0, 6);
  const msg = document.getElementById('fjmsg');
  const say = (t) => { msg.hidden = !t; msg.textContent = t || ''; };
  // Runs a background action, asking for the PIN once if saved logins are locked
  async function withPin(m, label) {
    let res = await send(m);
    if (!res.ok && String(res.error).startsWith('LOCKED')) {
      const pin = await askPin();
      if (pin == null) { label.textContent = 'Locked'; return null; }
      const u = await send({ type: 'pin:unlock', pin });
      res = u.ok ? await send(m) : u;
    }
    return res;
  }
  const ago = (t) => { const m = Math.round((Date.now() - t) / 60000); return m < 60 ? `${m} min ago` : m < 1440 ? `${Math.round(m / 60)} h ago` : `${Math.round(m / 1440)} d ago`; };
  const fjTitle = (a) => {
    const l = lastPlayed[a.userId], b = backups[a.userId];
    return (ramOn ? 'Start this account in Roblox Account Manager and join right away.\n' : 'Switch to this account and join right away.\n') +
      (l ? `Last server: ${l.name || 'place ' + l.placeId}${l.accessCode || l.linkCode ? ' (private server)' : ''}, ${ago(l.at)}` : 'No last server saved yet') +
      (b ? `\nBackup link: ${b.url}` : '\nNo backup link (click 🔗 to add one)');
  };
  for (const a of sorted) {
    const isCur = a.userId === r.currentId;
    const row = document.createElement('div'); row.className = 'accrow';
    const b = document.createElement('button');
    b.className = 'acc' + (isCur ? ' cur' : '');
    const img = document.createElement('img');
    if (a.avatar) img.src = a.avatar;
    const label = document.createElement('span');
    const name = (a.label || a.displayName) + (isCur ? ' ✓' : '');
    label.textContent = name;
    b.append(img, label);
    b.style.borderLeftColor = a.color || '#00a2ff';
    b.onclick = async () => {
      if (isCur) return;
      label.textContent = 'Switching…';
      const res = await withPin({ type: 'accounts:switch', userId: a.userId }, label);
      if (!res) return;
      label.textContent = res.ok ? 'Switched ✓' : (res.error || 'Failed');
      if (res.ok) setTimeout(() => window.close(), 700);
    };
    row.append(b);
    if (fastOn) {
      const fj = document.createElement('button'); fj.className = 'mini fj'; fj.textContent = '⚡'; fj.title = fjTitle(a);
      fj.onclick = async () => {
        if (!lastPlayed[a.userId] && !backups[a.userId]) { say(`No last server for ${a.displayName} yet. Add a backup game or private server link with 🔗.`); openLink(); return; }
        label.textContent = ramOn ? 'Starting in RAM…' : isCur ? 'Joining…' : 'Switching & joining…';
        const res = await withPin({ type: 'accounts:fastJoin', userId: a.userId }, label);
        if (!res) return;
        if (res.ok && res.ram) { label.textContent = 'Started in RAM ✓'; say(res.message); return; }
        label.textContent = res.ok ? 'Joining ✓' : (res.error || 'Failed');
        if (res.ok) setTimeout(() => window.close(), 700); else { label.title = res.error || ''; say(res.error || 'Failed'); }
      };
      const ln = document.createElement('button'); ln.className = 'mini' + (backups[a.userId] ? ' set' : ''); ln.textContent = '🔗';
      ln.title = backups[a.userId] ? `Backup link: ${backups[a.userId].url}` : 'Set a backup game or private server link';
      // Inline editor for the backup link (used when the last server has ended or isn't known)
      let form = null;
      const openLink = () => {
        if (form) { form.remove(); form = null; return; }
        form = document.createElement('form'); form.className = 'link';
        form.innerHTML = `<div></div><input placeholder="Game link, private server link, share link or place ID"><div class="btns"><button type="submit">Save</button><button type="button" class="rm" style="background:#23262e">Remove</button><button type="button" class="x" style="background:#23262e">✕</button></div>`;
        form.firstChild.textContent = `Backup for ${a.displayName} (used if the last server ended or isn't known):`;
        const inp = form.querySelector('input'); inp.value = backups[a.userId]?.url || '';
        const save = async (val) => {
          ({ fastJoinTargets: backups = {} } = await chrome.storage.local.get('fastJoinTargets'));
          if (val) backups[a.userId] = { url: val, label: /privateServerLinkCode|share/i.test(val) ? 'Private server link' : /^\d+$/.test(val) ? 'Place ' + val : 'Game link', at: Date.now() };
          else delete backups[a.userId];
          await chrome.storage.local.set({ fastJoinTargets: backups });
          ln.className = 'mini' + (val ? ' set' : ''); ln.title = val ? `Backup link: ${val}` : 'Set a backup game or private server link';
          fj.title = fjTitle(a);
          say(val ? `Backup saved for ${a.displayName}. ⚡ is ready.` : 'Backup removed.');
          form.remove(); form = null;
        };
        form.onsubmit = (e) => {
          e.preventDefault();
          const v = inp.value.trim();
          if (v && !/(roblox\.com\/(games|share)|^\d+$)/i.test(v)) { say("That doesn't look like a Roblox game or private server link."); return; }
          save(v);
        };
        form.querySelector('.rm').onclick = () => save('');
        form.querySelector('.x').onclick = () => { form.remove(); form = null; };
        row.after(form); inp.focus();
      };
      ln.onclick = openLink;
      row.append(fj, ln);
    }
    box.append(row);
  }
})();

// Small inline PIN prompt (the popup cannot use window.prompt reliably)
function askPin() {
  return new Promise((resolve) => {
    const box = document.getElementById('pinbox');
    box.hidden = false;
    const inp = box.querySelector('input'); inp.value = ''; inp.focus();
    box.onsubmit = (e) => { e.preventDefault(); box.hidden = true; resolve(inp.value); };
    box.querySelector('.cancel').onclick = () => { box.hidden = true; resolve(null); };
  });
}

// Unfriend alert: who unfriended you since you last looked, with avatar, display name and @username
(async () => {
  const [settings, r] = await Promise.all([self.RAIO_FEATURES.loadSettings(), send({ type: 'friends:log' })]);
  if (!settings.unfriendDetection || !settings.unfriendAlert) return;
  const fresh = (r.log || []).filter((e) => e.type === 'removed' && !e.byYou && e.at > (r.seenAt || 0));
  if (!fresh.length) return;
  const box = document.getElementById('unfriends');
  const el = (tag, cls, text) => { const n = document.createElement(tag); if (cls) n.className = cls; if (text != null) n.textContent = text; return n; };
  const ago = (t) => { const m = Math.round((Date.now() - t) / 60000); return m < 1 ? 'just now' : m < 60 ? `${m} min ago` : m < 1440 ? `${Math.round(m / 60)} h ago` : `${Math.round(m / 1440)} d ago`; };
  box.querySelector('.uf-title').textContent = fresh.length === 1 ? '💔 Someone unfriended you' : `💔 ${fresh.length} people unfriended you`;
  const shown = fresh.slice(0, 4), imgs = {};
  const list = box.querySelector('.uf-list');
  for (const e of shown) {
    const row = el('a', 'uf-row');
    row.href = `https://www.roblox.com/users/${e.userId}/profile`; row.target = '_blank';
    row.title = 'Open their profile';
    const img = el('img'); img.alt = ''; imgs[e.userId] = img;
    const who = el('div', 'uf-who');
    const dn = e.displayName && e.displayName !== e.name ? e.displayName : e.name;
    who.append(el('span', 'uf-dn', dn), el('span', 'uf-un', `@${e.name} · ${ago(e.at)}`));
    row.append(img, who);
    list.append(row);
  }
  if (fresh.length > shown.length) list.append(el('div', 'uf-more', `and ${fresh.length - shown.length} more`));
  box.hidden = false;
  const seen = () => { send({ type: 'friends:log', seen: true }); box.hidden = true; };
  box.querySelector('.uf-x').onclick = seen;
  box.querySelector('.uf-hist').onclick = (ev) => { ev.preventDefault(); send({ type: 'friends:log', seen: true }); chrome.tabs.create({ url: chrome.runtime.getURL('pages/friends.html#unfriended') }); };
  box.querySelector('.uf-off').onclick = async (ev) => {
    ev.preventDefault();
    await send({ type: 'settings:patch', patch: { unfriendAlert: false } });
    box.replaceChildren(el('div', 'uf-head', 'Unfriend alerts are off. The history still keeps track; turn them back on in Settings \u2192 Profiles & Friends.'));
    box.firstChild.style.cssText = 'font-size:12px;color:#9aa0a6;padding:10px 12px';
  };
  // Avatars: one request for all shown users
  try {
    const t = await (await fetch(`https://thumbnails.roblox.com/v1/users/avatar-headshot?userIds=${shown.map((e) => e.userId).join(',')}&size=48x48&format=Png`)).json();
    for (const d of t.data || []) if (d.imageUrl && imgs[d.targetId]) imgs[d.targetId].src = d.imageUrl;
  } catch {}
})();

document.getElementById('open').onclick = () => chrome.runtime.openOptionsPage();
document.getElementById('manage').onclick = () => chrome.tabs.create({ url: chrome.runtime.getURL('pages/accounts.html') });
document.getElementById('tradecenter').onclick = () => chrome.tabs.create({ url: chrome.runtime.getURL('pages/trades.html') });
document.getElementById('friendstats').onclick = () => chrome.tabs.create({ url: chrome.runtime.getURL('pages/friends.html') });
document.getElementById('economy').onclick = () => chrome.tabs.create({ url: chrome.runtime.getURL('pages/economy.html') });

// STORE-STRIP-START (left out of the Chrome Web Store build by tools/build-store.mjs)
// Update card: shown when a newer version is on GitHub (found by the background check every 6 hours)
(async () => {
  if (self.RAIO_FEATURES.STORE) return; // the Chrome Web Store updates store copies
  send({ type: 'update:disk' }); // files replaced by hand? the background restarts the extension
  const { updateInfo: u, updateDismissed } = await chrome.storage.local.get(['updateInfo', 'updateDismissed']);
  const cur = chrome.runtime.getManifest().version;
  if (!u || !self.RAIO_FEATURES.isNewer(u.latest, cur) || updateDismissed === u.latest) return;
  const box = document.getElementById('update');
  const q = (s) => box.querySelector(s);
  const msg = q('.up-msg');
  const say = (t) => { msg.hidden = !t; msg.textContent = t || ''; };
  const settingsPage = () => chrome.tabs.create({ url: chrome.runtime.getURL('pages/options.html#updates') });
  q('.up-title').textContent = `Version ${u.latest} is out (you have ${cur})`;
  // First lines of the release notes, without Markdown symbols
  q('.up-notes').textContent = String(u.notes || '').split(/\r?\n/).filter((l) => !/^\s*#/.test(l)).map((l) => l.replace(/^[#>*\-\s]+/, '').replace(/[*_`]/g, '').trim()).filter(Boolean).slice(0, 3).join('\n');
  q('.up-more').onclick = (e) => { e.preventDefault(); settingsPage(); };
  q('.up-x').onclick = async () => { await chrome.storage.local.set({ updateDismissed: u.latest }); box.hidden = true; };
  const go = q('.up-go');
  box.hidden = false;
  const helper = await send({ type: 'update:helper' });
  if (!helper.installed) {
    go.textContent = 'How to update';
    go.onclick = settingsPage;
    return;
  }
  go.onclick = async () => {
    go.disabled = true; go.textContent = 'Updating…'; say('');
    const r = await send({ type: 'update:install' });
    if (r.ok && r.updated) { go.textContent = 'Updated'; say(`Updated to ${r.to}. The extension is restarting…`); return; }
    go.disabled = false; go.textContent = 'Update now';
    say(r.ok ? (r.message || 'Nothing to update.') : (r.error || 'The update failed.'));
  };
})();

// One-time hint until the updater helper is set up (without it, updates can't install themselves)
(async () => {
  if (self.RAIO_FEATURES.STORE) return;
  const { settings } = await chrome.storage.sync.get('settings');
  if ({ ...self.RAIO_FEATURES.DEFAULTS, ...(settings || {}) }.updateAuto === false) return;
  let { updaterStatus: st, updHintHidden } = await chrome.storage.local.get(['updaterStatus', 'updHintHidden']);
  if (updHintHidden) return;
  if (!st || (!st.installed && Date.now() - st.at > 60000)) { const r = await send({ type: 'update:helper' }); st = { installed: !!r.installed }; }
  if (st.installed) return;
  const box = document.getElementById('updhint');
  box.hidden = false;
  box.querySelector('button').onclick = async () => { box.hidden = true; await chrome.storage.local.set({ updHintHidden: true }); };
})();
// STORE-STRIP-END
