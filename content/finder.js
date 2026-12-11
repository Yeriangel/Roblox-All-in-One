// Player server finder: type a player, find the server they are in, join it.
// 1) Friends whose privacy allows it: Roblox's presence tells us the exact server -> instant join.
// 2) Anyone else in a public server: scan the game's server list and match each player's headshot
//    (from the server's player tokens) against the target's headshot.
(function () {
  const RAIO = window.RAIO;
  const { el } = RAIO;
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const MAX_PAGES = 100; // 100 servers per page

  async function getJson(url, tries = 0) {
    const r = await fetch(url, { credentials: 'include' });
    if (r.status === 429 && tries < 6) { await sleep(2500 * (tries + 1)); return getJson(url, tries + 1); }
    if (!r.ok) throw new Error('HTTP ' + r.status);
    return r.json();
  }
  async function postJson(url, body, tries = 0) {
    const r = await fetch(url, { method: 'POST', credentials: 'include', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
    if (r.status === 429 && tries < 6) { await sleep(2500 * (tries + 1)); return postJson(url, body, tries + 1); }
    if (!r.ok) throw new Error('HTTP ' + r.status);
    return r.json();
  }

  async function findUser(q) {
    q = String(q).trim().replace(/^@/, '');
    const id = /^\d+$/.test(q) ? q : /users\/(\d+)/.exec(q)?.[1];
    if (id) { const u = await RAIO.api.user(id); return { id: u.id, name: u.name, displayName: u.displayName }; }
    const r = await RAIO.post('https://users.roblox.com/v1/usernames/users', { usernames: [q], excludeBannedUsers: true });
    const u = r.data?.[0]; if (!u) throw new Error(`No player called "${q}".`);
    return { id: u.id, name: u.name, displayName: u.displayName };
  }
  const placeFromUrl = (s) => Number(/games\/(\d+)/.exec(String(s))?.[1] || (/^\d+$/.test(String(s).trim()) ? s : 0));

  let dialog = null;
  function open(prefill = '') {
    dialog?.remove();
    const who = el('input', { class: 'raio-input', placeholder: 'Player: username, ID or profile link', value: prefill });
    const game = el('input', { class: 'raio-input', placeholder: 'Game (optional): place ID or game link', value: /^\/games\/(\d+)/.exec(location.pathname)?.[1] || '' });
    const status = el('div', { class: 'raio-small raio-muted raio-finder-status' }, 'Friends who share their status are found instantly. Anyone else is found by scanning the game\'s public servers.');
    const bar = el('div', { class: 'raio-finder-bar' }, el('i'));
    const result = el('div', { class: 'raio-finder-result' });
    const go = el('button', { class: 'raio-btn', type: 'button' }, '🔎 Find & join');
    const stop = el('button', { class: 'raio-btn raio-btn-ghost', type: 'button', style: { display: 'none' } }, 'Cancel');
    const box = el('div', { class: 'raio-search-box raio-finder' },
      el('b', {}, 'Find a player\'s server'), who, game, el('div', { class: 'raio-row' }, go, stop), bar, status, result);
    dialog = el('div', { class: 'raio-modal raio-search' }, box);
    dialog.addEventListener('click', (e) => { if (e.target === dialog) close(); });
    document.body.append(dialog);
    who.focus();
    let run = 0;
    const close = () => { run++; dialog?.remove(); dialog = null; };
    const progress = (f) => { bar.firstChild.style.width = Math.round(f * 100) + '%'; };
    stop.onclick = () => { run++; status.textContent = 'Cancelled.'; stop.style.display = 'none'; go.disabled = false; };
    const start = async () => {
      const my = ++run;
      go.disabled = true; stop.style.display = ''; result.replaceChildren(); progress(0);
      try { await find(who.value, game.value, my); }
      catch (e) { if (my === run) status.textContent = e.message; }
      if (my === run) { go.disabled = false; stop.style.display = 'none'; }
    };
    go.onclick = start;
    [who, game].forEach((i) => i.addEventListener('keydown', (e) => { if (e.key === 'Enter') start(); }));

    const found = (user, placeId, gameId, how) => {
      progress(1);
      status.textContent = `Found @${user.name} ${how}.`;
      result.replaceChildren(el('div', { class: 'raio-row' },
        el('button', { class: 'raio-btn', type: 'button', onclick: () => RAIO.games.join(placeId, gameId) }, '▶ Join their server'),
        el('button', { class: 'raio-btn raio-btn-ghost', type: 'button', onclick: () => RAIO.copy(`https://www.roblox.com/games/start?placeId=${placeId}&gameInstanceId=${gameId}`) }, 'Copy invite link')));
      if (RAIO.settings.finderAutoJoin) RAIO.games.join(placeId, gameId);
    };

    async function find(q, gameText, my) {
      if (!String(q).trim()) throw new Error('Type a player first.');
      status.textContent = 'Looking up the player…';
      const user = await findUser(q);
      if (my !== run) return;

      // Step 1: presence (exact server for friends who allow it)
      let pres = null;
      try { pres = (await RAIO.post('https://presence.roblox.com/v1/presence/users', { userIds: [user.id] })).userPresences?.[0]; } catch {}
      if (pres?.userPresenceType === 2 && pres.gameId && pres.placeId) return found(user, pres.placeId, pres.gameId, `in ${pres.lastLocation || 'a game'} (from their online status)`);
      let placeId = placeFromUrl(gameText) || (pres?.userPresenceType === 2 ? pres.rootPlaceId || pres.placeId : 0);
      if (pres && pres.userPresenceType !== 2 && pres.userPresenceType != null && !placeFromUrl(gameText)) {
        const where = ['offline', 'online on the website', 'in a game', 'in Roblox Studio'][pres.userPresenceType] || 'not in a game';
        if (pres.userPresenceType !== 0) throw new Error(`@${user.name} is ${where}, not in a game. (If they hide their status, enter the game to scan it anyway.)`);
      }
      if (!placeId) throw new Error(`Roblox doesn't show which game @${user.name} is in. Enter the game (or open its page) and try again.`);
      if (!RAIO.myUserId()) throw new Error('Sign in to Roblox first: Roblox only shares who is in each server with signed-in users.');

      // Step 2: target headshot
      status.textContent = 'Getting their avatar…';
      const head = (await getJson(`https://thumbnails.roblox.com/v1/users/avatar-headshot?userIds=${user.id}&size=150x150&format=Png`)).data?.[0]?.imageUrl;
      if (!head) throw new Error('Roblox did not return their avatar picture. Try again in a moment.');

      // Step 3: scan servers
      let cursor = '', scanned = 0, players = 0, tokensSeen = 0, page = 0;
      while (page < MAX_PAGES && my === run) {
        const j = await getJson(`https://games.roblox.com/v1/games/${placeId}/servers/Public?limit=100&sortOrder=Desc&excludeFullGames=false${cursor ? '&cursor=' + encodeURIComponent(cursor) : ''}`);
        if (my !== run) return;
        page++;
        const reqs = [];
        for (const s of j.data) {
          players += s.playing || 0;
          for (const t of s.playerTokens || []) reqs.push({ requestId: `${s.id}:${reqs.length}`, token: t, type: 'AvatarHeadShot', size: '150x150', format: 'png' });
        }
        tokensSeen += reqs.length;
        for (let i = 0; i < reqs.length && my === run; i += 100) {
          const r = await postJson('https://thumbnails.roblox.com/v1/batch', reqs.slice(i, i + 100));
          const hit = (r.data || []).find((d) => d.imageUrl === head);
          if (hit) return found(user, placeId, hit.requestId.split(':')[0], `after checking ${scanned + j.data.length} servers`);
        }
        scanned += j.data.length;
        cursor = j.nextPageCursor;
        progress(cursor ? Math.min(0.95, page / (page + 3)) : 1);
        status.textContent = `Checked ${scanned} servers (${players.toLocaleString()} players)…`;
        if (page === 2 && players > 0 && tokensSeen === 0) throw new Error('Roblox is not sharing who is in each server right now (it only does for signed-in users), so the player can\'t be matched.');
        if (!cursor) break;
        await sleep(350);
      }
      if (my !== run) return;
      throw new Error(`@${user.name} was not found in ${scanned} public servers. They may be in a private server, hide joins, or changed their avatar in the last few minutes (their picture no longer matches).`);
    }
    if (prefill) start();
  }

  // Entry points: Ctrl+Shift+F anywhere, a button on profiles and on game pages
  document.addEventListener('keydown', (e) => {
    if (RAIO.on('serverFinder') && (e.ctrlKey || e.metaKey) && e.shiftKey && e.key.toLowerCase() === 'f') { e.preventDefault(); open(); }
  });
  RAIO.onRoute(async (loc) => {
    if (!RAIO.on('serverFinder')) return;
    let m;
    if ((m = /^\/users\/(\d+)\/profile/.exec(loc.pathname))) {
      const strip = await RAIO.waitFor(`.raio-profile[data-id="${m[1]}"]`, 15000);
      if (!strip || strip.querySelector('.raio-finder-btn')) return;
      strip.append(el('button', { class: 'raio-btn raio-btn-xs raio-finder-btn', type: 'button', onclick: () => open(m[1]) }, '🔎 Find their server'));
    } else if ((m = /^\/games\/(\d+)/.exec(loc.pathname))) {
      const strip = await RAIO.waitFor(`.raio-game-strip[data-place="${m[1]}"]`, 15000);
      if (!strip || strip.querySelector('.raio-finder-btn')) return;
      strip.append(el('button', { class: 'raio-btn raio-btn-xs raio-finder-btn', type: 'button', onclick: () => open() }, '🔎 Find a player in this game'));
    }
  });
  RAIO.finder = { open };
})();
