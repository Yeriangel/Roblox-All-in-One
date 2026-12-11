const $ = (id) => document.getElementById(id);
const rawSend = (msg) => new Promise((res) => chrome.runtime.sendMessage(msg, (r) => res(r || { ok: false, error: chrome.runtime.lastError?.message })));
// If the Account Manager is PIN-locked, ask for the PIN once and retry the action.
const send = async (msg) => {
  let r = await rawSend(msg);
  if (!r.ok && String(r.error).startsWith('LOCKED') && (await pinDialog('unlock'))) r = await rawSend(msg);
  return r;
};

// mode: 'unlock' | 'manage'. Resolves true when the action succeeded.
async function pinDialog(mode) {
  const st = await rawSend({ type: 'pin:status' });
  const f = $('pinForm'), dlg = $('pinDlg');
  f.reset(); $('pinErr').hidden = true;
  const show = (id, on) => { $(id).style.display = on ? '' : 'none'; };
  const unlock = mode === 'unlock';
  $('pinTitle').textContent = unlock ? 'Enter your PIN' : st.hasPin ? 'Change or remove PIN' : 'Set a PIN';
  $('pinInfo').textContent = unlock ? 'Saved logins are encrypted. Enter your PIN to use them.'
    : st.hasPin ? 'Enter your current PIN, then a new PIN to change it. Leave the new PIN empty and click Remove PIN to turn the lock off.'
    : 'With a PIN, saved logins are encrypted and switching accounts needs the PIN once per browser session. If you forget the PIN, you will have to remove the accounts and add them again.';
  show('pinOldRow', !unlock && st.hasPin); show('pinNewRow', true);
  $('pinNewRow').firstChild.textContent = unlock ? 'PIN ' : st.hasPin ? 'New PIN ' : 'PIN (at least 6 characters) ';
  show('pinRemove', !unlock && st.hasPin); show('pinLock', !unlock && st.hasPin && st.unlocked);
  return new Promise((resolve) => {
    f.onsubmit = async (e) => {
      const action = e.submitter?.value;
      if (action === 'cancel') return resolve(false);
      e.preventDefault();
      let r;
      if (action === 'lock') r = await rawSend({ type: 'pin:lock' });
      else if (action === 'remove') r = await rawSend({ type: 'pin:remove', pin: f.old.value });
      else if (unlock) r = await rawSend({ type: 'pin:unlock', pin: f.pin.value });
      else r = await rawSend({ type: 'pin:set', pin: f.pin.value, oldPin: f.old.value });
      if (!r.ok) { $('pinErr').hidden = false; $('pinErr').textContent = r.error; return; }
      dlg.close();
      flash(action === 'lock' ? 'Locked.' : action === 'remove' ? 'PIN removed. Saved logins are no longer encrypted.' : unlock ? 'Unlocked.' : 'PIN saved. Saved logins are now encrypted.');
      pinLabel();
      resolve(true);
    };
    dlg.onclose = () => resolve(false);
    dlg.showModal();
  });
}
async function pinLabel() {
  const st = await rawSend({ type: 'pin:status' });
  $('pinBtn').textContent = !st.hasPin ? '🔓 Set a PIN lock' : st.unlocked ? '🔓 PIN lock (unlocked)' : '🔒 PIN lock (locked)';
}
let accounts = [], currentId = null, folder = '__all';

function h(tag, attrs = {}, ...kids) {
  const n = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (k.startsWith('on')) n.addEventListener(k.slice(2), v);
    else if (k === 'class') n.className = v;
    else if (k === 'style') n.style.cssText = v;
    else if (v !== false && v != null) n.setAttribute(k, v === true ? '' : v);
  }
  n.append(...kids.flat().filter((k) => k != null && k !== false));
  return n;
}

function flash(text, err = false) {
  const m = $('msg');
  m.hidden = false; m.textContent = text; m.className = 'msg' + (err ? ' err' : '');
  clearTimeout(flash.t); flash.t = setTimeout(() => { m.hidden = true; }, 6000);
}

async function load() {
  const r = await send({ type: 'accounts:list' });
  if (!r.ok) return flash(r.error, true);
  accounts = r.accounts; currentId = r.currentId;
  render();
}

const ago = (t) => {
  if (!t) return 'never';
  const s = (Date.now() - t) / 1000;
  return s < 60 ? 'just now' : s < 3600 ? Math.floor(s / 60) + ' min ago' : s < 86400 ? Math.floor(s / 3600) + ' h ago' : Math.floor(s / 86400) + ' d ago';
};

function render() {
  const folders = [...new Set(accounts.map((a) => a.folder).filter(Boolean))].sort();
  const nav = $('folders');
  const link = (id, name, n) => h('a', { href: '#', class: folder === id ? 'active' : '', onclick: (e) => { e.preventDefault(); folder = id; render(); } }, name, h('small', {}, String(n)));
  nav.replaceChildren(
    link('__all', 'All accounts', accounts.length),
    link('__pinned', '📌 Pinned', accounts.filter((a) => a.pinned).length),
    link('__fav', '★ Favorites', accounts.filter((a) => a.favorite).length),
    link('__recent', '🕘 Recently used', Math.min(10, accounts.length)),
    ...folders.map((f) => link(f, '📁 ' + f, accounts.filter((a) => a.folder === f).length)));
  $('folderList').replaceChildren(...folders.map((f) => h('option', { value: f })));

  const q = $('search').value.trim().toLowerCase();
  let list = accounts.slice();
  if (folder === '__pinned') list = list.filter((a) => a.pinned);
  else if (folder === '__fav') list = list.filter((a) => a.favorite);
  else if (folder === '__recent') list = list.sort((a, b) => (b.lastUsed || 0) - (a.lastUsed || 0)).slice(0, 10);
  else if (folder !== '__all') list = list.filter((a) => a.folder === folder);
  if (q) list = list.filter((a) => [a.username, a.displayName, a.label, a.folder, a.notes, a.userId].join(' ').toLowerCase().includes(q));
  const sorts = {
    recent: (a, b) => (b.lastUsed || 0) - (a.lastUsed || 0),
    name: (a, b) => (a.label || a.displayName || '').localeCompare(b.label || b.displayName || ''),
    added: (a, b) => (b.addedAt || 0) - (a.addedAt || 0),
    folder: (a, b) => (a.folder || '~').localeCompare(b.folder || '~')
  };
  if (folder !== '__recent') list.sort(sorts[$('sort').value]);
  list.sort((a, b) => (b.pinned ? 1 : 0) - (a.pinned ? 1 : 0));

  $('title').textContent = nav.querySelector('.active')?.firstChild.textContent || 'Accounts';
  $('count').textContent = `${accounts.length} / 200 accounts saved · showing ${list.length}`;
  const grid = $('grid');
  grid.replaceChildren(...list.map(card));
  if (!list.length) grid.append(h('div', { class: 'empty-state' }, accounts.length ? 'No accounts match.' : 'No accounts yet. Sign in to roblox.com and click "+ Add current account".'));
}

function card(a) {
  const isCur = a.userId === currentId;
  const toggle = (key, icon, title) => h('button', { class: a[key] ? 'on' : '', title, onclick: async () => { a[key] = !a[key]; await send({ type: 'accounts:update', userId: a.userId, patch: { [key]: a[key] } }); render(); } }, icon);
  return h('div', { class: 'acc' + (isCur ? ' current' : ''), style: `--c:${a.color || '#00a2ff'}` },
    h('div', { class: 'icons' }, toggle('pinned', '📌', 'Pin'), toggle('favorite', '★', 'Favorite')),
    a.avatar ? h('img', { src: a.avatar, alt: '' }) : h('div', { class: 'ph' }, (a.displayName || '?')[0].toUpperCase()),
    h('div', { class: 'name' }, a.label || a.displayName),
    h('div', { class: 'user' }, '@' + a.username + ' · ' + a.userId),
    a.folder ? h('span', { class: 'label' }, '📁 ' + a.folder) : null,
    isCur ? h('span', { class: 'tag cur' }, 'Signed in now') : null,
    a.expired || !a.hasSession ? h('span', { class: 'tag exp' }, a.hasSession ? 'Session expired' : 'No saved login') : null,
    a.notes ? h('div', { class: 'meta', title: a.notes }, a.notes.slice(0, 60) + (a.notes.length > 60 ? '…' : '')) : null,
    h('div', { class: 'meta' }, 'Last used ' + ago(a.lastUsed)),
    h('div', { class: 'actions' },
      h('button', { class: isCur ? '' : 'primary', disabled: isCur, onclick: () => switchTo(a) }, isCur ? 'Current' : 'Switch'),
      h('button', { onclick: () => edit(a) }, 'Edit'),
      h('button', { title: 'Open profile', onclick: () => chrome.tabs.create({ url: `https://www.roblox.com/users/${a.userId}/profile` }) }, '↗')));
}

async function switchTo(a) {
  flash(`Switching to ${a.displayName}…`);
  const r = await send({ type: 'accounts:switch', userId: a.userId });
  if (!r.ok) { flash(r.error, true); return load(); }
  flash(`Now signed in as ${a.displayName} (@${a.username}). Roblox tabs were reloaded.`);
  load();
}

function edit(a) {
  const f = $('editForm');
  $('editTitle').textContent = 'Edit ' + (a.label || a.displayName);
  f.label.value = a.label || ''; f.folder.value = a.folder || ''; f.color.value = a.color || '#00a2ff'; f.notes.value = a.notes || '';
  const dlg = $('edit');
  dlg.returnValue = ''; // a previous Save must not carry over to this opening
  // Read the form now, for this account (a later Edit may refill the form before the close event runs)
  dlg.onclose = null;
  dlg.addEventListener('close', async () => {
    const patch = { label: f.label.value.trim(), folder: f.folder.value.trim(), color: f.color.value, notes: f.notes.value };
    if (dlg.returnValue === 'save') {
      await send({ type: 'accounts:update', userId: a.userId, patch });
    } else if (dlg.returnValue === 'remove') {
      if (!confirm(`Remove ${a.displayName} and its saved login from this extension?`)) return;
      await send({ type: 'accounts:remove', userId: a.userId });
    }
    load();
  }, { once: true });
  dlg.showModal();
}

$('add').onclick = async () => {
  const r = await send({ type: 'accounts:addCurrent' });
  if (!r.ok) return flash(r.error, true);
  flash(`Saved ${r.account.displayName} (@${r.account.username}).`);
  load();
};
$('addNew').onclick = async () => {
  if (!confirm('This saves your current login, signs this browser out of Roblox (without ending the saved session) and opens the Roblox login page. After signing in to the other account, come back and click "+ Add current account".')) return;
  const r = await send({ type: 'accounts:prepareNew' });
  if (!r.ok) flash(r.error, true);
};
$('pinBtn').onclick = () => pinDialog('manage');
pinLabel();
$('refresh').onclick = async () => { flash('Refreshing avatars…'); await send({ type: 'accounts:refresh' }); load(); };
$('export').onclick = () => {
  const data = accounts.map(({ hasSession, expired, ...rest }) => rest);
  const a = h('a', { href: URL.createObjectURL(new Blob([JSON.stringify({ app: 'roblox-all-in-one-accounts', version: 1, accounts: data }, null, 2)], { type: 'application/json' })), download: 'roblox-accounts.json' });
  a.click();
};
$('import').onchange = async (e) => {
  try {
    const json = JSON.parse(await e.target.files[0].text());
    const r = await send({ type: 'accounts:import', list: json.accounts || json });
    if (!r.ok) throw new Error(r.error);
    flash(`Imported. ${r.count} accounts in the list. Imported accounts have no saved login until you sign in to each one and add it.`);
    load();
  } catch (err) { flash('Import failed: ' + err.message, true); }
  e.target.value = '';
};
// ---- Encrypted backup (accounts + saved logins + backup links, locked with a password) ----
// The background encrypts and decrypts; saved logins never pass through this page unencrypted.
function bkDialog(mode) {
  const f = $('bkForm'), dlg = $('bkDlg');
  f.reset(); $('bkErr').hidden = true;
  const exp = mode === 'export';
  $('bkTitle').textContent = exp ? 'Create an encrypted backup' : 'Restore an encrypted backup';
  $('bkInfo').textContent = exp
    ? 'Saves all accounts, their saved logins and backup links into one file locked with this password (at least 8 characters). Without the password nobody can read the file, and it cannot be recovered if you forget it. Keep the file private: with the password it signs in to your accounts.'
    : 'Type the password the backup was made with. Accounts you already have here are kept; their saved logins are not replaced.';
  $('bkPw2Row').style.display = exp ? '' : 'none';
  return new Promise((done) => {
    let finished = false;
    const onClose = () => { if (!dlg.open) resolve(null); }; // a late close event from an earlier dialog is ignored while this one is open
    const resolve = (v) => { if (finished) return; finished = true; dlg.removeEventListener('close', onClose); done(v); };
    f.onsubmit = (e) => {
      if (e.submitter?.value !== 'ok') return;
      const pw = f.pw.value;
      const bad = exp && pw.length < 8 ? 'Use at least 8 characters.' : exp && pw !== f.pw2.value ? 'The two passwords are different.' : !pw ? 'Type the password.' : '';
      if (bad) { e.preventDefault(); $('bkErr').textContent = bad; $('bkErr').hidden = false; }
      else resolve(pw); // answer right away; the dialog's close event can arrive late
    };
    dlg.addEventListener('close', onClose); // Esc / Cancel
    dlg.returnValue = '';
    dlg.showModal(); f.pw.focus();
  });
}
$('bkExport').onclick = async () => {
  const pw = await bkDialog('export');
  if (!pw) return;
  flash('Encrypting…');
  const r = await send({ type: 'accounts:backupExport', password: pw });
  if (!r.ok) return flash('Backup failed: ' + r.error, true);
  const a = h('a', { href: URL.createObjectURL(new Blob([r.file], { type: 'application/json' })), download: `roblox-accounts-${new Date().toISOString().slice(0, 10)}.raiobackup` });
  a.click();
  flash(`Backup saved: ${r.count} accounts, ${r.logins} saved logins.`);
};
$('bkImport').onchange = async (e) => {
  const file = e.target.files[0];
  e.target.value = '';
  if (!file) return;
  const text = await file.text();
  const pw = await bkDialog('import');
  if (!pw) return;
  flash('Decrypting…');
  const r = await send({ type: 'accounts:backupImport', file: text, password: pw });
  if (!r.ok) return flash('Restore failed: ' + r.error, true);
  flash(`Restored: ${r.added} new account(s), ${r.logins} saved login(s). ${r.total} accounts in the list.`);
  load();
};
chrome.storage.sync.get('settings').then(({ settings }) => {
  if (settings && settings.accountBackup === false) document.querySelectorAll('[data-feature="accountBackup"]').forEach((n) => n.remove());
});

$('search').addEventListener('input', render);
$('sort').addEventListener('input', render);
document.addEventListener('keydown', (e) => {
  if (e.key === '/' && document.activeElement !== $('search') && !$('edit').open) { e.preventDefault(); $('search').focus(); }
  if (e.key === 'Enter' && document.activeElement === $('search')) $('grid').querySelector('.acc .primary')?.click();
});
load();
