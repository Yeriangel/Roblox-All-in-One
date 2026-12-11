// Phase 5 page tweaks: streamer mode, block experiences/items by keyword or creator, community info strip,
// "Your most played" row on Home, links to the Economy dashboard.
(function () {
  const RAIO = window.RAIO;
  const { el } = RAIO;
  const btn = (label, onclick, cls = 'raio-btn-ghost raio-btn-xs') => el('button', { class: 'raio-btn ' + cls, type: 'button', onclick }, label);

  // ---------- streamer mode ----------
  let streamerOn = false;
  const applyStreamer = () => {
    streamerOn = RAIO.on('streamerMode') && !!RAIO.settings.streamerActive;
    const c = document.documentElement.classList;
    c.toggle('raio-streamer', streamerOn);
    c.toggle('raio-streamer-robux', streamerOn && RAIO.on('streamerHideRobux'));
    c.toggle('raio-streamer-names', streamerOn && RAIO.on('streamerHideNames'));
  };
  RAIO.ready.then(applyStreamer);
  RAIO.onSettings(applyStreamer);
  document.addEventListener('keydown', (e) => {
    if (!RAIO.on('streamerMode') || !(e.ctrlKey && e.shiftKey && e.key.toLowerCase() === 'h')) return;
    e.preventDefault();
    const on = !RAIO.settings.streamerActive;
    RAIO.bg({ type: 'settings:patch', patch: { streamerActive: on } }).then((r) => {
      RAIO.toast(!r?.ok ? 'Could not save: ' + (r?.error || 'unknown error') : on ? 'Streamer mode on (Ctrl+Shift+H to turn off)' : 'Streamer mode off');
    });
  });

  // ---------- blocklist ----------
  const TILE = '.game-card-container, .game-tile, [data-testid="game-tile"], li.game-card, .grid-item-container, .item-card-container, .catalog-item-container, .hover-game-tile';
  const words = () => String(RAIO.settings.blockedKeywords || '').split(',').map((s) => s.trim().toLowerCase()).filter(Boolean);
  const creators = () => String(RAIO.settings.blockedCreators || '').split(',').map((s) => s.trim().toLowerCase().replace(/^@/, '')).filter(Boolean);
  let blockTimer;
  function runBlock() {
    if (!RAIO.on('blocklist')) return;
    const w = words(), c = creators();
    if (!w.length && !c.length) return;
    for (const tile of document.querySelectorAll(TILE)) {
      if (tile.dataset.raioChecked === '1') continue;
      tile.dataset.raioChecked = '1';
      const text = tile.textContent.toLowerCase();
      const creatorLink = [...tile.querySelectorAll('a[href*="/users/"], a[href*="/communities/"], a[href*="/groups/"]')].map((a) => a.textContent.toLowerCase().replace(/^@/, '').trim());
      const hit = w.some((x) => text.includes(x)) || c.some((x) => creatorLink.includes(x) || text.includes('by ' + x) || text.includes('@' + x));
      if (hit) tile.classList.add('raio-blocked');
    }
  }
  new MutationObserver(() => { clearTimeout(blockTimer); blockTimer = setTimeout(runBlock, 300); }).observe(document.documentElement, { childList: true, subtree: true });
  RAIO.onSettings(() => { document.querySelectorAll('[data-raio-checked]').forEach((t) => { delete t.dataset.raioChecked; t.classList.remove('raio-blocked'); }); runBlock(); });

  // ---------- every experience of a user or community ----------
  // Roblox's pages only show a few. For communities the "All" list also includes ones that aren't public.
  async function experiences(kind, id, name) {
    const body = el('div', {}, 'Loading experiences…');
    RAIO.modal(`${name}: all experiences`, body);
    const list = async (filter) => {
      const out = []; let cursor = '';
      for (let i = 0; i < 10; i++) {
        const url = kind === 'user'
          ? `https://games.roblox.com/v2/users/${id}/games?accessFilter=${filter}&limit=50&sortOrder=Desc${cursor ? '&cursor=' + encodeURIComponent(cursor) : ''}`
          : `https://games.roblox.com/v2/groups/${id}/gamesV2?accessFilter=${filter}&limit=50&sortOrder=Desc${cursor ? '&cursor=' + encodeURIComponent(cursor) : ''}`;
        const j = await RAIO.fetchJson(url);
        out.push(...j.data);
        if (!(cursor = j.nextPageCursor)) break;
      }
      return out;
    };
    try {
      const pub = await list(2);
      let all = pub;
      if (kind === 'group') all = await list(1).catch(() => pub);
      const pubIds = new Set(pub.map((g) => g.id));
      if (!all.length) return (body.textContent = 'No experiences.');
      const stats = {}, icons = {};
      for (let i = 0; i < all.length; i += 50) {
        const ids = all.slice(i, i + 50).map((g) => g.id).join(',');
        const [d, t] = await Promise.all([
          RAIO.fetchJson(`https://games.roblox.com/v1/games?universeIds=${ids}`).catch(() => ({ data: [] })),
          RAIO.fetchJson(`https://thumbnails.roblox.com/v1/games/icons?universeIds=${ids}&size=150x150&format=Png`).catch(() => ({ data: [] }))]);
        for (const g of d.data) stats[g.id] = g;
        for (const x of t.data) icons[x.targetId] = x.imageUrl;
      }
      const sortSel = el('select', { class: 'raio-input' }, ['Most visits', 'Playing now', 'Recently updated', 'Newest'].map((x) => el('option', {}, x)));
      const grid = el('div', { class: 'raio-card-grid' });
      const hidden = all.filter((g) => !pubIds.has(g.id)).length;
      const draw = () => {
        const by = {
          'Most visits': (g) => -(stats[g.id]?.visits ?? g.placeVisits ?? 0), 'Playing now': (g) => -(stats[g.id]?.playing || 0),
          'Recently updated': (g) => -new Date(stats[g.id]?.updated || g.updated), 'Newest': (g) => -new Date(stats[g.id]?.created || g.created) }[sortSel.value];
        grid.replaceChildren(...all.slice().sort((a, b) => by(a) - by(b)).map((g) => {
          const st = stats[g.id] || {};
          return el('a', { class: 'raio-mini-card', href: `https://www.roblox.com/games/${g.rootPlace?.id || st.rootPlaceId}` },
            icons[g.id] ? el('img', { src: icons[g.id], alt: '' }) : null, el('b', {}, g.name),
            el('span', { class: 'raio-small' }, `${RAIO.fmt(st.visits ?? g.placeVisits ?? 0)} visits${st.playing ? ' · ' + RAIO.fmt(st.playing) + ' playing' : ''}`),
            el('span', { class: 'raio-small raio-muted' }, `Updated ${new Date(st.updated || g.updated).toLocaleDateString()}`),
            pubIds.has(g.id) ? null : el('span', { class: 'raio-tag raio-tag-red' }, 'Not public'));
        }));
      };
      sortSel.addEventListener('input', draw);
      body.replaceChildren(el('div', { class: 'raio-row', style: { marginBottom: '10px' } }, sortSel,
        el('span', { class: 'raio-muted raio-small' }, `${all.length} experiences${hidden ? ` · ${hidden} not public` : ''}${kind === 'user' ? ' · only public ones are visible for users' : ''}`)), grid);
      draw();
    } catch (e) { body.textContent = 'Could not load experiences: ' + e.message; }
  }
  RAIO.experiences = { open: experiences };

  // ---------- community info strip ----------
  async function onCommunity(id) {
    if (!RAIO.on('communityInfo') || document.querySelector(`.raio-community[data-id="${id}"]`)) return;
    const title = await RAIO.waitFor('.profile-insights-container, .group-title, .profile-header-title-container');
    if (!title || document.querySelector(`.raio-community[data-id="${id}"]`)) return;
    document.querySelectorAll('.raio-community').forEach((n) => n.remove());
    let g;
    try { g = await RAIO.api.group(id); } catch { return; }
    const strip = el('div', { class: 'raio-community raio-game-strip', 'data-id': id },
      el('span', { class: 'raio-muted' }, 'Community ID'), btn(String(id), () => RAIO.copy(String(id))),
      g.owner ? null : el('span', { class: 'raio-tag raio-tag-red' }, 'No owner'),
      el('span', { class: 'raio-tag' }, g.publicEntryAllowed ? 'Anyone can join' : 'Join requests'),
      g.isLocked ? el('span', { class: 'raio-tag raio-tag-red' }, 'Locked') : null,
      g.hasVerifiedBadge ? el('span', { class: 'raio-tag raio-tag-blue' }, 'Verified') : null,
      g.shout?.updated ? el('span', { class: 'raio-muted' }, `· Shout updated ${new Date(g.shout.updated).toLocaleDateString()}`) : null,
      btn('🎮 All experiences', () => experiences('group', id, g.name)));
    const me = RAIO.myUserId();
    if (me) {
      RAIO.fetchJson(`https://groups.roblox.com/v2/users/${me}/groups/roles`).then((r) => {
        const mine = r.data.find((x) => x.group.id === id);
        if (mine) strip.append(el('span', { class: 'raio-tag raio-tag-green' }, `You: ${mine.role.name} (rank ${mine.role.rank})`));
      }).catch(() => {});
    }
    (title.classList.contains('profile-insights-container') ? title : title.closest('.group-header, .profile-header') || title).after(strip);
  }

  // ---------- "Your most played" row on Home ----------
  async function onHome() {
    if (!RAIO.on('homeMostPlayed') || document.querySelector('.raio-home')) return;
    const host = await RAIO.waitFor('#HomeContainer, .home-container, #content');
    if (!host || document.querySelector('.raio-home')) return;
    const { playtime = {}, playtimeLast = {} } = await chrome.storage.local.get(['playtime', 'playtimeLast']);
    const top = Object.entries(playtime).filter(([u]) => playtimeLast[u]?.placeId).sort((a, b) => b[1] - a[1]).slice(0, 8);
    if (!top.length) return;
    let icons = {};
    try { icons = Object.fromEntries((await RAIO.fetchJson(`https://thumbnails.roblox.com/v1/games/icons?universeIds=${top.map((t) => t[0]).join(',')}&size=150x150&format=Png`)).data.map((d) => [d.targetId, d.imageUrl])); } catch {}
    // Compact strip that sits to the right of the "Home" title (falls back to the top of the page)
    const strip = el('div', { class: 'raio-home raio-home-strip' },
      el('div', { class: 'raio-home-label', title: 'Tracked by Roblox All-in-One' }, el('span', { class: 'raio-logo' }, '◆'), ' Most played'),
      ...top.slice(0, 5).map(([u, mins]) => el('a', { class: 'raio-home-chip', href: `https://www.roblox.com/games/${playtimeLast[u].placeId}`, title: `${playtimeLast[u].name || 'Experience'} · ${(mins / 60).toFixed(1)} h played` },
        icons[u] ? el('img', { src: icons[u], alt: '' }) : el('span', { class: 'raio-home-noimg' }),
        el('span', { class: 'raio-home-txt' }, el('b', {}, playtimeLast[u].name || 'Experience'), el('span', {}, `${(mins / 60).toFixed(1)} h`)))));
    const title = [...host.querySelectorAll('h1, h2')].find((h) => h.textContent.trim() === 'Home') || host.querySelector('h1'); // h1 = page title in any language
    if (title) title.before(strip); else host.prepend(strip);
  }

  RAIO.onRoute((loc) => {
    const p = loc.pathname;
    let m;
    if ((m = p.match(/^\/(?:communities|groups)\/(\d+)/i))) onCommunity(Number(m[1]));
    else if (/^\/home\/?$/i.test(p)) onHome();
    runBlock();
  });
})();
