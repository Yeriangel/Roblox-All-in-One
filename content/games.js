// Games & Servers: IDs, live counters, server browser (filters, sorting, regions, quick join), extras, bookmarks, notes.
(function () {
  const RAIO = window.RAIO;
  const { el } = RAIO;
  let timers = [];
  const clearTimers = () => { timers.forEach(clearInterval); timers = []; };

  const btn = (label, onclick, extra = '') => el('button', { class: 'raio-btn ' + extra, type: 'button', onclick }, label);
  const short = (n) => n >= 1e9 ? (n / 1e9).toFixed(2) + 'B' : n >= 1e6 ? (n / 1e6).toFixed(2) + 'M' : n >= 1e4 ? (n / 1e3).toFixed(1) + 'K' : RAIO.fmt(n);

  // ---- joining ----
  function join(placeId, gameId) {
    const url = gameId
      ? `roblox://experiences/start?placeId=${placeId}&gameInstanceId=${gameId}`
      : `roblox://experiences/start?placeId=${placeId}`;
    RAIO.local.set('lastServer', { placeId, gameId, at: Date.now() });
    if (RAIO.launch) RAIO.launch({ placeId, gameId }); else location.href = url;
    RAIO.toast(gameId ? 'Joining server…' : 'Launching Roblox…');
  }
  const inviteLink = (placeId, gameId) => `https://www.roblox.com/games/start?placeId=${placeId}&gameInstanceId=${gameId}`;

  async function fetchServers(placeId, { pages = 3, order = 'Desc' } = {}) {
    const out = [];
    let cursor = '';
    for (let i = 0; i < pages; i++) {
      const j = await RAIO.fetchJson(`https://games.roblox.com/v1/games/${placeId}/servers/Public?limit=100&sortOrder=${order}&excludeFullGames=false${cursor ? '&cursor=' + encodeURIComponent(cursor) : ''}`, { cacheKey: `srv:${placeId}:${order}:${i}:${Math.floor(Date.now() / 30000)}` });
      out.push(...j.data);
      if (!j.nextPageCursor) break;
      cursor = j.nextPageCursor;
    }
    return out;
  }

  // ---- server region (join ticket -> server IP -> location) ----
  const regionCache = new Map();
  async function serverRegion(placeId, gameId) {
    if (regionCache.has(gameId)) return regionCache.get(gameId);
    const p = (async () => {
      const j = await RAIO.post('https://gamejoin.roblox.com/v1/join-game-instance', { placeId: Number(placeId), gameId, gameJoinAttemptId: crypto.randomUUID(), isTeleport: false });
      const js = j.joinScript;
      const ip = js?.UdmuxEndpoints?.[0]?.Address || js?.MachineAddress;
      if (!ip) throw new Error(j.message || 'No address (status ' + j.status + ')');
      const res = await RAIO.bg({ type: 'geoip', ip });
      if (!res.ok) throw new Error(res.error);
      return res.region; // { label, city, country, lat, lon }
    })();
    regionCache.set(gameId, p);
    p.catch(() => regionCache.delete(gameId));
    return p;
  }

  // distance in km between two points
  const km = (a, b) => {
    const r = (d) => d * Math.PI / 180, R = 6371;
    const x = Math.sin(r(b.lat - a.lat) / 2) ** 2 + Math.cos(r(a.lat)) * Math.cos(r(b.lat)) * Math.sin(r(b.lon - a.lon) / 2) ** 2;
    return Math.round(2 * R * Math.asin(Math.sqrt(x)));
  };
  let myLoc = null;
  const whereAmI = async () => (myLoc ||= RAIO.bg({ type: 'geoip', ip: '' }).then((r) => (r.ok ? r.region : null)).catch(() => null));

  // ---- nearest server: locate open servers (a few at a time) and pick the closest, or one in the preferred region ----
  async function nearestServer(placeId, say) {
    const pref = String(RAIO.settings.preferredRegion || '').trim().toLowerCase();
    const cand = (await fetchServers(placeId, { pages: 2 })).filter((s) => s.playing < s.maxPlayers).slice(0, 24);
    if (!cand.length) return null;
    const me = await whereAmI();
    let best = null;
    for (let i = 0; i < cand.length; i += 3) {
      say?.(`🎯 Checking servers ${Math.min(i + 3, cand.length)}/${cand.length}…`);
      const got = await Promise.all(cand.slice(i, i + 3).map((s) => serverRegion(placeId, s.id).then((r) => [s, r]).catch(() => null)));
      for (const x of got) {
        if (!x) continue;
        const [s, r] = x;
        const d = me && r.lat != null ? km(me, r) : null;
        if (pref && (r.label.toLowerCase().includes(pref) || r.country?.toLowerCase() === pref)) return { s, r, km: d };
        if (d != null && (!best || d < best.km || (d === best.km && (s.ping || 999) < (best.s.ping || 999)))) best = { s, r, km: d };
      }
    }
    return best;
  }
  async function joinNearest(placeId, b) {
    const old = b ? b.textContent : '';
    const say = (t) => { if (b) b.textContent = t; };
    try {
      const best = await nearestServer(placeId, say);
      if (!best) { RAIO.toast('Could not locate any open server (you need to be signed in). Joining normally.'); return join(placeId); }
      RAIO.toast(`Joining a server in ${best.r.label}${best.km != null ? ` (~${RAIO.fmt(best.km)} km away)` : ''}…`);
      join(placeId, best.s.id);
    } catch (e) {
      RAIO.toast(/429/.test(e.message) ? 'Roblox is limiting server lookups right now. Joining normally; try 🎯 again in a minute.' : 'Could not find the nearest server (' + e.message + '). Joining normally.');
      join(placeId);
    }
    finally { if (b) b.textContent = old; }
  }

  // ---- info strip ----
  async function infoStrip(placeId, universeId, game) {
    const title = await RAIO.waitFor('.game-title-container');
    if (!title) return;
    document.querySelectorAll('.raio-game-strip[data-place]').forEach((n) => n.remove()); // only game strips, not the profile or trade bars that share the style
    const strip = el('div', { class: 'raio-game-strip', 'data-place': placeId });
    title.after(strip);
    const stat = (k) => { const b = el('b', {}, '…'); strip.append(el('span', { class: 'raio-stat' }, el('small', {}, k), b)); return b; };
    let playing, visits, favs, likes;
    if (RAIO.on('liveCounters')) { playing = stat('Playing'); visits = stat('Visits'); favs = stat('Favorites'); likes = stat('Likes'); }
    const idsRow = el('div', { class: 'raio-row raio-small' });
    if (RAIO.on('gameIds')) {
      idsRow.append(
        el('span', { class: 'raio-muted' }, 'Place '), btn(String(placeId), () => RAIO.copy(placeId), 'raio-btn-ghost raio-btn-xs'),
        el('span', { class: 'raio-muted' }, ' Universe '), btn(String(universeId), () => RAIO.copy(universeId), 'raio-btn-ghost raio-btn-xs'),
        el('span', { class: 'raio-muted' }, ` · Avatar: ${String(game.universeAvatarType || '').replace('MorphTo', '')}`),
        ...(game.copyingAllowed ? [el('span', { class: 'raio-tag raio-tag-green' }, 'Uncopylocked')] : []));
    }
    const pt = (await RAIO.local.get('playtime', {}))[universeId];
    if (pt && RAIO.on('playtimeTracking')) idsRow.append(el('span', { class: 'raio-tag raio-tag-blue' }, `Your playtime: ${(pt / 60).toFixed(1)} h`));
    strip.append(idsRow);

    const actions = el('div', { class: 'raio-row' });
    if (RAIO.on('quickJoin')) {
      actions.append(
        btn('⚡ Quick Play', async (e) => {
          const button = e.currentTarget; // currentTarget is cleared after the first await
          if (RAIO.on('nearestJoin') && (await RAIO.local.get('nearestGames', {}))[placeId]) return joinNearest(placeId, button); // "Always nearest" for this game
          const s = pickBest(await fetchServers(placeId, { pages: 1 })); s ? join(placeId, s.id) : join(placeId);
        }),
        btn('🎲 Random server', async () => { const list = (await fetchServers(placeId, { pages: 2 })).filter((s) => s.playing < s.maxPlayers); list.length ? join(placeId, list[Math.floor(Math.random() * list.length)].id) : RAIO.toast('No open servers'); }, 'raio-btn-ghost'),
        btn('🔽 Smallest server', async () => { const list = (await fetchServers(placeId, { pages: 1, order: 'Asc' })).filter((s) => s.playing > 0 && s.playing < s.maxPlayers); list.length ? join(placeId, list[0].id) : RAIO.toast('No open servers'); }, 'raio-btn-ghost'));
      if (RAIO.on('nearestJoin')) {
        const near = btn('🎯 Nearest server', (e) => joinNearest(placeId, e.currentTarget), 'raio-btn-ghost');
        near.title = 'Checks where up to 24 open servers are and joins the closest one (or one in your preferred region). Roblox does not tell your ping before you join, so distance is used.';
        const always = el('input', { type: 'checkbox' });
        always.checked = !!(await RAIO.local.get('nearestGames', {}))[placeId];
        always.onchange = async () => { const g = await RAIO.local.get('nearestGames', {}); if (always.checked) g[placeId] = true; else delete g[placeId]; RAIO.local.set('nearestGames', g); };
        actions.append(near, el('label', { class: 'raio-small raio-muted', title: 'Make ⚡ Quick Play always pick the nearest server in this game' }, always, ' Always'));
      }
      const last = await RAIO.local.get('lastServer');
      if (last && String(last.placeId) === String(placeId) && last.gameId) actions.append(btn('↩ Rejoin last server', () => join(placeId, last.gameId), 'raio-btn-ghost'));
    }
    if (RAIO.on('gameBookmarks')) {
      const bm = await RAIO.local.get('bookmarks', {});
      const b = btn(bm[placeId] ? '★ Bookmarked' : '☆ Bookmark', async () => {
        const cur = await RAIO.local.get('bookmarks', {});
        if (cur[placeId]) { delete cur[placeId]; b.textContent = '☆ Bookmark'; }
        else {
          const playlist = prompt('Add to playlist (leave empty for none):', '') ?? '';
          cur[placeId] = { name: game.name, universeId, playlist: playlist.trim(), added: Date.now() };
          b.textContent = '★ Bookmarked';
        }
        RAIO.local.set('bookmarks', cur);
      }, 'raio-btn-ghost');
      actions.append(b);
    }
    if (RAIO.on('gameNotes')) {
      const notes = await RAIO.local.get('gameNotes', {});
      const area = el('textarea', { class: 'raio-input raio-note', placeholder: 'Private note for this experience (saved only in this browser)…' }, notes[universeId] || '');
      area.style.display = notes[universeId] ? '' : 'none';
      area.addEventListener('input', async () => {
        const n = await RAIO.local.get('gameNotes', {}); n[universeId] = area.value; RAIO.local.set('gameNotes', n);
        // names for the notes list in Settings → Library
        const names = await RAIO.local.get('gameNoteNames', {}); names[universeId] = { name: game.name, placeId: Number(placeId), at: Date.now() }; RAIO.local.set('gameNoteNames', names);
      });
      actions.append(btn('📝 Note', () => { area.style.display = area.style.display ? '' : 'none'; area.focus(); }, 'raio-btn-ghost'));
      strip.append(actions, area);
    } else strip.append(actions);

    if (RAIO.on('liveCounters')) {
      const tick = async () => {
        try {
          const [g, v] = await Promise.all([
            RAIO.fetchJson(`https://games.roblox.com/v1/games?universeIds=${universeId}`, { cache: false }),
            RAIO.fetchJson(`https://games.roblox.com/v1/games/votes?universeIds=${universeId}`, { cache: false })
          ]);
          const d = g.data[0], vv = v.data[0];
          const set = (n, val) => { if (n.textContent !== val) { n.textContent = val; n.classList.remove('raio-pulse'); void n.offsetWidth; n.classList.add('raio-pulse'); } };
          set(playing, RAIO.fmt(d.playing)); set(visits, RAIO.fmt(d.visits)); set(favs, RAIO.fmt(d.favoritedCount));
          const tot = vv.upVotes + vv.downVotes;
          set(likes, `${RAIO.fmt(vv.upVotes)} / ${RAIO.fmt(vv.downVotes)} (${tot ? ((vv.upVotes / tot) * 100).toFixed(1) : 0}%)`);
        } catch {}
      };
      tick();
      timers.push(setInterval(() => { if (!document.hidden) tick(); }, 15000)); // paused in background tabs
    }
  }

  function pickBest(list) {
    const open = list.filter((s) => s.playing < s.maxPlayers - 1);
    open.sort((a, b) => (b.playing - a.playing) || ((a.ping || 999) - (b.ping || 999)));
    return open[0] || list.find((s) => s.playing < s.maxPlayers);
  }

  // ---- server browser ----
  async function serverBrowser(placeId) {
    const host = await RAIO.waitFor('#game-instances');
    if (!host) return;
    document.querySelectorAll('.raio-servers').forEach((n) => n.remove());
    const state = { list: [], page: 0, per: 10 };
    const sort = el('select', { class: 'raio-input' }, ['Most players', 'Fewest players', 'Best ping', 'Best FPS', 'Closest (located)'].map((s) => el('option', {}, s)));
    const minP = el('input', { class: 'raio-input raio-num', type: 'number', min: 0, placeholder: 'Min players' });
    const maxP = el('input', { class: 'raio-input raio-num', type: 'number', min: 0, placeholder: 'Max players' });
    const maxPing = el('input', { class: 'raio-input raio-num', type: 'number', min: 0, placeholder: 'Max ping' });
    const hideFull = el('label', { class: 'raio-small' }, el('input', { type: 'checkbox', checked: true }), ' Hide full');
    const regionSel = el('select', { class: 'raio-input', title: 'Only show servers in this region (locate servers first)' }, el('option', { value: '' }, 'Any region'));
    const regions = new Map(); // server id -> region
    let pref = String(RAIO.settings.preferredRegion || '').trim().toLowerCase();
    const refreshRegionSel = () => {
      const cur = regionSel.value;
      const labels = [...new Set([...regions.values()].map((r) => r.label))].sort();
      regionSel.replaceChildren(el('option', { value: '' }, 'Any region'), ...labels.map((l) => el('option', { value: l }, l)));
      regionSel.value = labels.includes(cur) ? cur : '';
    };
    async function locate(s) {
      if (regions.has(s.id)) return regions.get(s.id);
      const reg = await serverRegion(placeId, s.id);
      const me = await whereAmI();
      reg.km = me && reg.lat != null ? km(me, reg) : null;
      regions.set(s.id, reg);
      return reg;
    }
    // Locates servers one by one until it finds one in the preferred region (or checks 30), then joins the best one.
    async function joinBest() {
      const cand = filtered().filter((s) => s.playing < s.maxPlayers);
      if (!cand.length) return RAIO.toast('No open servers loaded yet.');
      let best = null, checked = 0;
      for (const s of cand.slice(0, 30)) {
        statusEl.textContent = `Checking server regions… ${++checked}/${Math.min(30, cand.length)}`;
        let reg; try { reg = await locate(s); } catch { continue; }
        refreshRegionSel();
        if (pref && (reg.label.toLowerCase().includes(pref) || reg.country?.toLowerCase() === pref)) { best = s; break; }
        if (!pref && reg.km != null && (!best || reg.km < regions.get(best.id).km)) best = s;
        await sleep(250);
      }
      draw();
      if (!best) { statusEl.textContent = pref ? `No server in "${RAIO.settings.preferredRegion}" among the first ${checked}. Try Load more.` : 'Could not locate any server (you need to be signed in).'; return; }
      const r = regions.get(best.id);
      statusEl.textContent = `Joining ${r.label}${r.km != null ? ` (~${RAIO.fmt(r.km)} km away)` : ''}…`;
      join(placeId, best.id);
    }
    // ---- interactive region map ----
    function regionMap() {
      document.querySelector('.raio-map-modal')?.remove();
      const NS = 'http://www.w3.org/2000/svg';
      const svgEl = (tag, attrs = {}) => { const n = document.createElementNS(NS, tag); for (const [k, v] of Object.entries(attrs)) n.setAttribute(k, v); return n; };
      const svg = svgEl('svg', { class: 'raio-map-svg', viewBox: '0 5 360 150' });
      svg.append(svgEl('rect', { x: -360, y: -180, width: 1080, height: 540, class: 'raio-map-sea' }), svgEl('path', { d: window.RAIO_WORLD || '', class: 'raio-map-land' }));
      const dots = svgEl('g'); svg.append(dots);
      let vb = { x: 0, y: 5, w: 360, h: 150 };
      const setVB = () => { svg.setAttribute('viewBox', `${vb.x} ${vb.y} ${vb.w} ${vb.h}`); drawDots(); };
      const side = el('div', { class: 'raio-map-side' });
      const info = el('div', { class: 'raio-small raio-muted' });
      const tip = el('div', { class: 'raio-map-tip' });
      let selected = regionSel.value || '';
      const groups = () => {
        const g = new Map();
        for (const s of state.list) {
          const r = regions.get(s.id); if (!r || r.lat == null) continue;
          const k = r.label; if (!g.has(k)) g.set(k, { label: k, lat: r.lat, lon: r.lon, km: r.km, servers: [], players: 0, ping: 0 });
          const o = g.get(k); o.servers.push(s); o.players += s.playing; o.ping += s.ping || 0;
        }
        return [...g.values()].map((o) => ({ ...o, ping: Math.round(o.ping / o.servers.length) })).sort((a, b) => (a.km ?? 1e9) - (b.km ?? 1e9));
      };
      let me = null;
      whereAmI().then((m) => { me = m; drawDots(); });
      function pick(label) {
        selected = label;
        regionSel.value = label; if (regionSel.value !== label) { refreshRegionSel(); regionSel.value = label; }
        state.page = 0; draw(); drawDots();
      }
      function drawDots() {
        const z = vb.w / 360;
        const gs = groups();
        dots.replaceChildren();
        if (me?.lat != null) {
          const c = svgEl('circle', { cx: me.lon + 180, cy: 90 - me.lat, r: 2.2 * z, class: 'raio-map-me' });
          c.append(svgEl('title')); c.firstChild.textContent = 'You (' + (me.label || 'your location') + ')';
          dots.append(c);
        }
        for (const g of gs) {
          const r = (1.6 + Math.sqrt(g.servers.length) * 0.9) * z;
          const c = svgEl('circle', { cx: g.lon + 180, cy: 90 - g.lat, r, class: 'raio-map-dot' + (g.label === selected ? ' on' : '') + (pref && g.label.toLowerCase().includes(pref) ? ' pref' : '') });
          c.addEventListener('mouseenter', (e) => { tip.textContent = `${g.label} · ${g.servers.length} server${g.servers.length === 1 ? '' : 's'} · ${g.players} players · ~${g.ping} ms${g.km != null ? ` · ${RAIO.fmt(g.km)} km` : ''}`; tip.style.display = 'block'; });
          c.addEventListener('mousemove', (e) => { const b = mapBox.getBoundingClientRect(); tip.style.left = (e.clientX - b.left + 12) + 'px'; tip.style.top = (e.clientY - b.top + 12) + 'px'; });
          c.addEventListener('mouseleave', () => { tip.style.display = 'none'; });
          c.addEventListener('click', (e) => { e.stopPropagation(); pick(g.label); });
          dots.append(c);
        }
        const located = state.list.filter((s) => regions.has(s.id)).length;
        info.textContent = `${located} of ${state.list.length} loaded servers located · ${gs.length} region${gs.length === 1 ? '' : 's'}. Scroll to zoom, drag to move, click a dot to show only that region.`;
        side.replaceChildren(
          el('div', { class: 'raio-map-row' + (selected ? '' : ' on'), onclick: () => pick('') }, el('b', {}, 'All regions'), el('span', { class: 'raio-muted' }, `${state.list.length} servers`)),
          ...gs.map((g) => el('div', { class: 'raio-map-row' + (g.label === selected ? ' on' : ''), onclick: () => pick(g.label) },
            el('b', {}, (pref && g.label.toLowerCase().includes(pref) ? '★ ' : '') + g.label),
            el('span', { class: 'raio-muted' }, `${g.servers.length} srv · ~${g.ping} ms${g.km != null ? ` · ${RAIO.fmt(g.km)} km` : ''}`))));
      }
      // zoom & pan
      svg.addEventListener('wheel', (e) => {
        e.preventDefault();
        const b = svg.getBoundingClientRect();
        const fx = (e.clientX - b.left) / b.width, fy = (e.clientY - b.top) / b.height;
        const k = e.deltaY < 0 ? 0.8 : 1.25;
        const w = Math.min(360, Math.max(20, vb.w * k)), h = w * 150 / 360;
        vb = { x: vb.x + (vb.w - w) * fx, y: vb.y + (vb.h - h) * fy, w, h };
        setVB();
      }, { passive: false });
      let drag = null;
      svg.addEventListener('pointerdown', (e) => { drag = { x: e.clientX, y: e.clientY, vb: { ...vb } }; svg.setPointerCapture?.(e.pointerId); });
      svg.addEventListener('pointermove', (e) => {
        if (!drag) return;
        const b = svg.getBoundingClientRect();
        vb.x = drag.vb.x - (e.clientX - drag.x) / b.width * vb.w; vb.y = drag.vb.y - (e.clientY - drag.y) / b.height * vb.h; setVB();
      });
      svg.addEventListener('pointerup', () => { drag = null; });
      const mapBox = el('div', { class: 'raio-map-box' }, svg, tip);
      // locate more servers
      const locBtn = btn('📍 Locate 20 more servers', async () => {
        if (!RAIO.myUserId()) return RAIO.toast('Sign in to Roblox first: finding a server\'s location needs a join ticket.');
        locBtn.disabled = true;
        const todo = state.list.filter((s) => !regions.has(s.id) && s.playing < s.maxPlayers).slice(0, 20);
        let n = 0;
        for (const s of todo) {
          locBtn.textContent = `Locating… ${++n}/${todo.length}`;
          try { await locate(s); } catch {}
          drawDots(); await sleep(300);
        }
        refreshRegionSel(); draw();
        locBtn.disabled = false; locBtn.textContent = '📍 Locate 20 more servers';
        if (!todo.length) RAIO.toast('All open loaded servers are located. Use "Load more servers" for more.');
      }, '');
      const prefBtn = btn('★ Set selected as preferred', async () => {
        if (!selected) return RAIO.toast('Click a region first.');
        const region = selected.split(',')[0].trim().slice(0, 60);
        const r = await RAIO.bg({ type: 'settings:patch', patch: { preferredRegion: region } });
        if (!r?.ok) return RAIO.toast('Could not save: ' + (r?.error || 'unknown error'));
        pref = region.toLowerCase();
        RAIO.toast(`Preferred region: ${region}. "Join" buttons will aim for it.`);
        drawDots();
      }, 'raio-btn-ghost');
      const m = RAIO.modal('Server regions', el('div', { class: 'raio-map' },
        el('div', { class: 'raio-map-main' }, mapBox, info,
          el('div', { class: 'raio-row' }, locBtn, prefBtn, btn('▶ Join best in selected', () => {
            const l = filtered().filter((s) => s.playing < s.maxPlayers);
            if (!l.length) return RAIO.toast('No open server in this region.');
            l.sort((a, b) => (a.ping ?? 999) - (b.ping ?? 999)); join(placeId, l[0].id);
          }, 'raio-btn-ghost'), btn('Reset zoom', () => { vb = { x: 0, y: 5, w: 360, h: 150 }; setVB(); }, 'raio-btn-ghost'))),
        side));
      m.classList.add('raio-map-modal');
      m.querySelector('.raio-modal-box').classList.add('raio-map-boxwrap');
      drawDots();
    }

    const list = el('div', { class: 'raio-server-list' });
    const pager = el('div', { class: 'raio-row raio-pager' });
    const statusEl = el('span', { class: 'raio-muted raio-small' }, 'Loading servers…');
    const panel = el('div', { class: 'raio-panel raio-servers' },
      el('div', { class: 'raio-panel-head' }, el('span', { class: 'raio-logo' }, '◆'), el('b', {}, 'Server Browser+'), statusEl),
      el('div', { class: 'raio-panel-body' },
        el('div', { class: 'raio-row', style: { margin: '10px 0' } }, sort, minP, maxP, maxPing, hideFull, btn('↻ Refresh', () => load(), 'raio-btn-ghost'),
          RAIO.on('serverRegions') ? regionSel : null,
          RAIO.on('serverRegions') ? btn('📍 Locate this page', () => list.querySelectorAll('.raio-loc-btn').forEach((b) => b.click()), 'raio-btn-ghost') : null,
          RAIO.on('serverRegions') ? btn('🗺 Region map', () => regionMap(), 'raio-btn-ghost') : null,
          RAIO.on('serverRegions') ? btn(pref ? `▶ Join ${RAIO.settings.preferredRegion}` : '▶ Join nearest', () => joinBest(), '', ) : null),
        list, pager));
    host.prepend(panel);

    function filtered() {
      let l = state.list.slice();
      if (hideFull.querySelector('input').checked) l = l.filter((s) => s.playing < s.maxPlayers);
      if (minP.value) l = l.filter((s) => s.playing >= Number(minP.value));
      if (maxP.value) l = l.filter((s) => s.playing <= Number(maxP.value));
      if (maxPing.value) l = l.filter((s) => (s.ping ?? 9999) <= Number(maxPing.value));
      if (regionSel.value) l = l.filter((s) => regions.get(s.id)?.label === regionSel.value);
      const by = {
        'Most players': (a, b) => b.playing - a.playing, 'Fewest players': (a, b) => a.playing - b.playing,
        'Best ping': (a, b) => (a.ping ?? 9999) - (b.ping ?? 9999), 'Best FPS': (a, b) => (b.fps ?? 0) - (a.fps ?? 0),
        'Closest (located)': (a, b) => (regions.get(a.id)?.km ?? 1e9) - (regions.get(b.id)?.km ?? 1e9)
      }[sort.value];
      return l.sort(by);
    }

    function row(s) {
      const pct = Math.round((s.playing / s.maxPlayers) * 100);
      const loc = el('span', { class: 'raio-small raio-muted' });
      const showReg = (r) => { loc.textContent = r.label + (r.km != null ? ` · ~${RAIO.fmt(r.km)} km` : ''); };
      const locBtn = btn('📍', async () => {
        locBtn.remove(); loc.textContent = 'locating…';
        try { showReg(await locate(s)); refreshRegionSel(); } catch (e) { loc.textContent = 'region unavailable (' + e.message + ')'; }
      }, 'raio-btn-ghost raio-btn-xs raio-loc-btn');
      const located = regions.has(s.id);
      if (located) showReg(regions.get(s.id));
      return el('div', { class: 'raio-server' },
        el('div', { class: 'raio-server-main' },
          el('div', {}, el('b', {}, `${s.playing}/${s.maxPlayers}`), el('span', { class: 'raio-muted raio-small' }, ` players · ${s.ping ?? '?'} ms · ${s.fps ? s.fps.toFixed(0) : '?'} fps `),
            RAIO.on('serverRegions') && !located ? locBtn : null, loc),
          el('div', { class: 'raio-bar' }, el('div', { style: { width: pct + '%' } }))),
        el('div', { class: 'raio-row' },
          btn('Join', () => join(placeId, s.id)),
          RAIO.on('serverInviteLinks') ? btn('🔗 Invite link', () => RAIO.copy(inviteLink(placeId, s.id)), 'raio-btn-ghost') : null,
          btn('ID', () => RAIO.copy(s.id), 'raio-btn-ghost')));
    }

    function draw() {
      const l = filtered();
      const pages = Math.max(1, Math.ceil(l.length / state.per));
      state.page = Math.min(state.page, pages - 1);
      list.replaceChildren(...l.slice(state.page * state.per, (state.page + 1) * state.per).map(row));
      if (!l.length) list.append(el('div', { class: 'raio-muted' }, 'No servers match the filters.'));
      pager.replaceChildren(
        btn('‹ Prev', () => { state.page = Math.max(0, state.page - 1); draw(); }, 'raio-btn-ghost'),
        el('span', { class: 'raio-small' }, `Page ${state.page + 1} / ${pages} · ${l.length} servers`),
        btn('Next ›', () => { state.page = Math.min(pages - 1, state.page + 1); draw(); }, 'raio-btn-ghost'));
    }
    [sort, minP, maxP, maxPing, hideFull, regionSel].forEach((x) => x.addEventListener('input', () => { state.page = 0; draw(); }));

    // Pages load one at a time with a pause in between, because Roblox rate-limits the server list hard.
    const more = btn('Load more servers', () => loadPage(), 'raio-btn-ghost');
    pager.after(el('div', { class: 'raio-row raio-pager' }, more));
    let busy = false, gen = 0; // gen changes on Refresh so a page still loading from before is dropped
    const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
    async function loadPage() {
      if (busy || state.cursor === null) return;
      const my = gen;
      busy = true; more.disabled = true;
      statusEl.textContent = 'Loading servers…';
      for (let attempt = 0; attempt < 4; attempt++) {
        const r = await fetch(`https://games.roblox.com/v1/games/${placeId}/servers/Public?limit=100&sortOrder=Desc&excludeFullGames=false${state.cursor ? '&cursor=' + encodeURIComponent(state.cursor) : ''}`, { credentials: 'include' });
        if (r.status === 429) { statusEl.textContent = `Roblox is rate-limiting, retrying in ${3 * (attempt + 1)} s…`; await sleep(3000 * (attempt + 1)); continue; }
        if (!r.ok) { statusEl.textContent = 'Could not load servers: HTTP ' + r.status; break; }
        const j = await r.json();
        if (my !== gen) return; // Refresh happened meanwhile; load() already reset busy
        state.list.push(...j.data);
        state.cursor = j.nextPageCursor || null;
        break;
      }
      const players = state.list.reduce((a, s) => a + s.playing, 0);
      if (state.list.length) statusEl.textContent = `${state.list.length} servers loaded · ${RAIO.fmt(players)} players${state.cursor ? '' : ' · all loaded'}`;
      more.style.display = state.cursor === null ? 'none' : '';
      busy = false; more.disabled = false;
      draw();
    }
    async function load() {
      const my = ++gen; busy = false;
      state.list = []; state.cursor = ''; state.page = 0; more.style.display = '';
      await loadPage();
      for (let i = 0; i < 2 && state.cursor && my === gen; i++) { await sleep(1500); if (my === gen) await loadPage(); }
    }
    load();
  }

  // ---- extras: passes, developer products, subplaces, badges ----
  async function extras(placeId, universeId, visits) {
    const host = await RAIO.waitFor('#game-details-about-tab-container');
    if (!host) return;
    document.querySelectorAll('.raio-extras').forEach((n) => n.remove());
    const tabs = [];
    if (RAIO.on('gamePassesViewer')) tabs.push(['Game Passes', loadPasses]);
    if (RAIO.on('devProductsViewer')) tabs.push(['Developer Products', loadProducts]);
    if (RAIO.on('subplacesViewer')) tabs.push(['Subplaces', loadPlaces]);
    if (RAIO.on('badgesPlus')) tabs.push(['Badges', loadBadges]);
    if (!tabs.length) return;
    const body = el('div', { class: 'raio-panel-body' });
    const tabRow = el('div', { class: 'raio-row raio-tabs' });
    // "Check a player": shows which passes and badges another player owns
    let target = null, current = 0;
    const who = el('input', { class: 'raio-input', placeholder: 'View as player: type a username…', style: 'width:280px', autocomplete: 'off' });
    const whoInfo = el('div', { class: 'raio-row raio-small raio-muted' });
    const checkRow = el('div', { class: 'raio-row raio-check-player' }, el('span', { class: 'raio-who-wrap' }, who),
      btn('Check', () => setTarget(who.value)),
      btn('Me', () => { who.value = ''; setTarget(''); }, 'raio-btn-ghost'), whoInfo);
    who.addEventListener('keydown', (e) => { if (e.key === 'Enter') { sugg.replaceChildren(); setTarget(who.value); } });
    // Suggestions while typing (Roblox user search needs 3+ letters)
    const sugg = el('div', { class: 'raio-who-sugg' });
    who.after(sugg);
    let suggT;
    who.addEventListener('input', () => {
      clearTimeout(suggT);
      const q = who.value.trim().replace(/^@/, '');
      if (q.length < 3 || /^\d+$/.test(q)) return sugg.replaceChildren();
      suggT = setTimeout(async () => {
        const j = await RAIO.fetchJson(`https://users.roblox.com/v1/users/search?keyword=${encodeURIComponent(q)}&limit=10`).catch(() => ({ data: [] }));
        const us = (j.data || []).slice(0, 6);
        const th = us.length ? await RAIO.fetchJson(`https://thumbnails.roblox.com/v1/users/avatar-headshot?userIds=${us.map((u) => u.id).join(',')}&size=48x48&format=Png`).catch(() => ({ data: [] })) : { data: [] };
        const im = Object.fromEntries(th.data.map((d) => [d.targetId, d.imageUrl]));
        if (who.value.trim().replace(/^@/, '') !== q) return;
        sugg.replaceChildren(...us.map((u) => el('button', { type: 'button', class: 'raio-who-opt', onclick: () => { who.value = u.name; sugg.replaceChildren(); setTarget(String(u.id)); } },
          im[u.id] ? el('img', { src: im[u.id] }) : '', el('b', {}, u.displayName), u.hasVerifiedBadge ? el('span', { class: 'raio-verified' }, '✔') : '', el('span', { class: 'raio-muted' }, ' @' + u.name))));
      }, 300);
    });
    who.addEventListener('blur', () => setTimeout(() => sugg.replaceChildren(), 200));
    async function setTarget(q) {
      q = String(q).trim();
      if (!q) { target = null; whoInfo.replaceChildren(); return show(current); }
      whoInfo.textContent = 'Looking up…';
      try {
        target = await findUser(q);
        const th = await RAIO.fetchJson(`https://thumbnails.roblox.com/v1/users/avatar-headshot?userIds=${target.id}&size=48x48&format=Png`).catch(() => ({ data: [] }));
        whoInfo.replaceChildren(...[th.data[0]?.imageUrl ? el('img', { src: th.data[0].imageUrl, class: 'raio-check-head' }) : null,
          el('span', {}, 'Showing what '), el('a', { href: `https://www.roblox.com/users/${target.id}/profile`, target: '_blank' }, `@${target.name}`), el('span', {}, ' owns')].filter(Boolean));
        show(current);
      } catch (e) { target = null; whoInfo.textContent = e.message; }
    }
    async function findUser(q) {
      const id = /^\d+$/.test(q) ? q : /users\/(\d+)/.exec(q)?.[1];
      if (id) { const u = await RAIO.api.user(id); return { id: u.id, name: u.name }; }
      const r = await RAIO.post('https://users.roblox.com/v1/usernames/users', { usernames: [q.replace(/^@/, '')], excludeBannedUsers: false });
      const u = r.data?.[0]; if (!u) throw new Error('No player called "' + q + '".');
      return { id: u.id, name: u.name };
    }
    const panel = el('div', { class: 'raio-panel raio-extras' }, el('div', { class: 'raio-panel-head' }, el('span', { class: 'raio-logo' }, '◆'), el('b', {}, 'Experience Extras')), tabRow, checkRow, body);
    host.append(panel);
    let showTok = 0;
    const show = async (i) => {
      current = i;
      const tok = ++showTok; // a slower, older tab must not overwrite the one now selected
      checkRow.style.display = /Passes|Badges/.test(tabs[i][0]) ? '' : 'none';
      tabRow.querySelectorAll('button').forEach((b, k) => b.classList.toggle('raio-btn-ghost', k !== i));
      body.replaceChildren(el('div', { class: 'raio-muted' }, 'Loading…'));
      try { const out = await tabs[i][1](); if (tok === showTok) body.replaceChildren(out); } catch (e) { if (tok === showTok) body.replaceChildren(el('div', { class: 'raio-muted' }, 'Could not load: ' + e.message)); }
    };
    tabs.forEach(([name], i) => tabRow.append(btn(name, () => show(i), 'raio-btn-ghost')));
    show(0);

    const grid = (items) => items.length ? el('div', { class: 'raio-card-grid' }, items) : el('div', { class: 'raio-muted' }, 'None.');
    const card = (img, title, lines, href) => el('a', { class: 'raio-mini-card', href: href || null, target: href ? '_blank' : null },
      el('img', { src: img || '', loading: 'lazy' }), el('b', {}, title), ...lines.map((l) => el('div', { class: 'raio-small raio-muted' }, l)));

    async function icons(ids) {
      if (!ids.length) return {};
      const out = {};
      for (let i = 0; i < ids.length; i += 100) {
        const j = await RAIO.fetchJson(`https://thumbnails.roblox.com/v1/assets?assetIds=${ids.slice(i, i + 100).join(',')}&size=150x150&format=Png`);
        j.data.forEach((d) => { out[d.targetId] = d.imageUrl; });
      }
      return out;
    }
    // Runs fn over items, n at a time
    async function pool(items, n, fn) { let i = 0; await Promise.all(Array.from({ length: n }, async () => { while (i < items.length) { const k = i++; await fn(items[k], k); } })); }
    const passView = { sale: 'all', own: 'all', sort: 'default' };
    async function loadPasses() {
      const all = []; let token = '';
      for (let i = 0; i < 5; i++) {
        const j = await RAIO.fetchJson(`https://apis.roblox.com/game-passes/v1/universes/${universeId}/game-passes?pageSize=100&passView=Full${token ? '&pageToken=' + token : ''}`);
        all.push(...j.gamePasses); token = j.nextPageToken; if (!token) break;
      }
      const im = {};
      for (let i = 0; i < all.length; i += 100) { // the thumbnails API takes 100 IDs at most
        const th = await RAIO.fetchJson(`https://thumbnails.roblox.com/v1/game-passes?gamePassIds=${all.slice(i, i + 100).map((p) => p.id).join(',')}&size=150x150&format=Png`).catch(() => ({ data: [] }));
        for (const d of th.data || []) im[d.targetId] = d.imageUrl;
      }
      // Ownership: yours comes with the list; another player's is checked pass by pass (needs their inventory to be public)
      let owns = null, hidden = false;
      if (target) {
        owns = new Set();
        await pool(all, 6, async (p) => {
          if (hidden) return;
          try { if (await RAIO.fetchJson(`https://inventory.roblox.com/v1/users/${target.id}/items/GamePass/${p.id}/is-owned`, { cache: false }) === true) owns.add(p.id); }
          catch (e) { if (/permission|403|401/i.test(e.message)) hidden = true; }
        });
      }
      const has = (p) => (owns ? owns.has(p.id) : !!p.isOwned);
      const out = el('div', {});
      const sel = (k, opts) => el('select', { class: 'raio-input', onchange: (e) => { passView[k] = e.target.value; draw(); } }, ...opts.map(([v, t]) => el('option', { value: v, selected: passView[k] === v }, t)));
      const who = owns ? '@' + target.name : 'You';
      const bar = el('div', { class: 'raio-row raio-pass-filters' },
        sel('sale', [['all', 'On sale & off sale'], ['on', 'On sale'], ['off', 'Off sale']]),
        sel('own', [['all', 'Owned & not owned'], ['yes', `Owned by ${who}`], ['no', `Not owned by ${who}`]]),
        sel('sort', [['default', 'Roblox order'], ['cheap', 'Price: low to high'], ['dear', 'Price: high to low'], ['new', 'Newest first'], ['name', 'Name A–Z']]));
      const list = el('div', {});
      function draw() {
        let l = all.filter((p) => (passView.sale === 'all' || (passView.sale === 'on') === !!p.isForSale) && (passView.own === 'all' || (passView.own === 'yes') === has(p)));
        const sorts = { cheap: (a, b) => (a.price ?? 1e12) - (b.price ?? 1e12), dear: (a, b) => (b.price ?? -1) - (a.price ?? -1), new: (a, b) => new Date(b.created) - new Date(a.created), name: (a, b) => (a.displayName || a.name).localeCompare(b.displayName || b.name) };
        if (sorts[passView.sort]) l = l.slice().sort(sorts[passView.sort]);
        list.replaceChildren(grid(l.map((p) => {
          const c = card(im[p.id], p.displayName || p.name, [p.isForSale ? `R$ ${RAIO.fmt(p.price)}` : 'Off sale', has(p) ? (owns ? `✓ @${target.name} owns this` : '✓ Owned') : (owns && !hidden ? '✗ Not owned' : '')], `https://www.roblox.com/game-pass/${p.id}`);
          if (has(p)) c.classList.add('raio-owned');
          return c;
        })));
      }
      const mine = all.filter(has), spent = mine.reduce((t, p) => t + (p.price || 0), 0);
      const summary = hidden ? `@${target.name}'s inventory is private, so Roblox won't say which passes they own.`
        : `${who} ${owns ? 'owns' : 'own'} ${mine.length} of ${all.length} game passes${spent ? ` · R$ ${RAIO.fmt(spent)} at current prices` : ''} · ${all.filter((p) => p.isForSale).length} on sale`;
      draw();
      out.append(el('div', { class: 'raio-small raio-muted', style: { marginBottom: '8px' } }, summary), bar, list);
      return out;
    }
    async function loadProducts() {
      const all = [];
      for (let page = 1; page <= 10; page++) {
        const j = await RAIO.fetchJson(`https://apis.roblox.com/developer-products/v2/universes/${universeId}/developerproducts?limit=100&page=${page}`);
        all.push(...(j.developerProducts || []));
        if (j.FinalPage !== false || !(j.developerProducts || []).length) break;
      }
      const im = await icons([...new Set(all.map((p) => p.displayIcon || p.IconImageAssetId).filter(Boolean))]);
      return grid(all.map((p) => card(im[p.displayIcon || p.IconImageAssetId], p.displayName || p.Name, [p.PriceInRobux != null ? `R$ ${RAIO.fmt(p.PriceInRobux)}` : 'Price hidden', `Product ID ${p.ProductId}`, p.IsForSale === false ? 'Not for sale' : ''])));
    }
    async function loadPlaces() {
      const j = await RAIO.fetchJson(`https://develop.roblox.com/v1/universes/${universeId}/places?limit=100`);
      return el('div', { class: 'raio-deps' }, j.data.map((p) => el('div', { class: 'raio-dep' },
        el('div', { class: 'raio-dep-main' }, el('a', { href: `https://www.roblox.com/games/${p.id}`, target: '_blank', class: 'raio-dep-name' }, p.name), el('div', { class: 'raio-small raio-muted' }, `Place ID ${p.id}${p.id === Number(placeId) ? ' · start place' : ''}`)),
        el('div', { class: 'raio-dep-actions' }, btn('Join', () => join(p.id), 'raio-btn-ghost'), btn('ID', () => RAIO.copy(p.id), 'raio-btn-ghost')))));
    }
    const badgeView = { show: 'all', sort: 'rank', dir: 'asc' };
    async function awarded(userId, ids) {
      const m = new Map();
      for (let i = 0; i < ids.length; i += 100) {
        const j = await RAIO.fetchJson(`https://badges.roblox.com/v1/users/${userId}/badges/awarded-dates?badgeIds=${ids.slice(i, i + 100).join(',')}`, { cache: false });
        j.data.forEach((d) => m.set(d.badgeId, d.awardedDate));
      }
      return m;
    }
    async function loadBadges() {
      const all = []; let cursor = '';
      for (let i = 0; i < 5; i++) {
        const j = await RAIO.fetchJson(`https://badges.roblox.com/v1/universes/${universeId}/badges?limit=100&sortOrder=Asc${cursor ? '&cursor=' + encodeURIComponent(cursor) : ''}`);
        all.push(...j.data); cursor = j.nextPageCursor; if (!cursor) break;
      }
      const ids = all.map((b) => b.id);
      const me = RAIO.myUserId();
      let mine = null, theirs = null, err = '';
      // Roblox only answers badge-ownership questions when you're signed in
      if (!me) err = 'Sign in to Roblox to see which badges you and other players have.';
      else {
        try { mine = await awarded(me, ids); } catch (e) { err = 'Could not check badges: ' + e.message; }
        if (target && !err) { try { theirs = await awarded(target.id, ids); } catch (e) { err = `Could not check @${target.name}'s badges: ` + e.message; } }
      }
      const im = await icons([...new Set(all.map((b) => b.iconImageId).filter(Boolean))]);
      const rarity = (b) => (visits ? (b.statistics?.awardedCount || 0) / visits * 100 : 0);
      const ring = (label, map, img) => {
        const n = map ? map.size : 0, pct = all.length ? Math.round(n / all.length * 100) : 0;
        return el('div', { class: 'raio-ring-box' },
          el('div', { class: 'raio-ring', style: { '--p': pct } }, el('b', {}, map ? pct + '%' : '–'), el('small', {}, map ? `${n}/${all.length}` : '')),
          el('div', { class: 'raio-small' }, img ? el('img', { src: img, class: 'raio-check-head' }) : '', label));
      };
      const head = target ? (await RAIO.fetchJson(`https://thumbnails.roblox.com/v1/users/avatar-headshot?userIds=${target.id}&size=48x48&format=Png`).catch(() => ({ data: [] }))).data[0]?.imageUrl : null;
      const out = el('div', {});
      const sel = (k, opts) => el('select', { class: 'raio-input', onchange: (e) => { badgeView[k] = e.target.value; draw(); } }, ...opts.map(([v, t]) => el('option', { value: v, selected: badgeView[k] === v }, t)));
      const showOpts = [['all', 'All badges'], ['mine', 'I have'], ['notmine', "I don't have"]];
      if (theirs) showOpts.push(['theirs', `@${target.name} has`], ['nottheirs', `@${target.name} doesn't have`], ['onlyme', 'Only I have'], ['onlythem', `Only @${target.name} has`], ['both', 'We both have']);
      const sortOpts = [['rank', 'Game order'], ['rare', 'Rarest first'], ['common', 'Most common first'], ['mydate', 'Date I got it'], ...(theirs ? [['theirdate', `Date @${target.name} got it`]] : []), ['today', 'Most awarded today']];
      const bar = el('div', { class: 'raio-row raio-pass-filters' }, sel('show', showOpts), sel('sort', sortOpts));
      const list = el('div', { class: 'raio-badge-list' });
      const date = (d) => new Date(d).toLocaleDateString();
      function draw() {
        const M = mine || new Map(), T = theirs || new Map();
        const keep = { all: () => true, mine: (b) => M.has(b.id), notmine: (b) => !M.has(b.id), theirs: (b) => T.has(b.id), nottheirs: (b) => !T.has(b.id),
          onlyme: (b) => M.has(b.id) && !T.has(b.id), onlythem: (b) => T.has(b.id) && !M.has(b.id), both: (b) => M.has(b.id) && T.has(b.id) }[badgeView.show] || (() => true);
        const by = { rank: () => 0, rare: (a, b) => (a.statistics?.awardedCount ?? 0) - (b.statistics?.awardedCount ?? 0), common: (a, b) => (b.statistics?.awardedCount ?? 0) - (a.statistics?.awardedCount ?? 0),
          mydate: (a, b) => (M.has(b.id) - M.has(a.id)) || (new Date(M.get(a.id) || 0) - new Date(M.get(b.id) || 0)),
          theirdate: (a, b) => (T.has(b.id) - T.has(a.id)) || (new Date(T.get(a.id) || 0) - new Date(T.get(b.id) || 0)),
          today: (a, b) => (b.statistics?.pastDayAwardedCount ?? 0) - (a.statistics?.pastDayAwardedCount ?? 0) }[badgeView.sort];
        const l = all.filter(keep).sort(by);
        list.replaceChildren(...l.map((b) => el('a', { class: 'raio-badge-row' + (mine && !M.has(b.id) ? ' raio-badge-missing' : ''), href: `https://www.roblox.com/badges/${b.id}`, target: '_blank' },
          el('img', { src: im[b.iconImageId] || '', loading: 'lazy' }),
          el('div', { class: 'raio-badge-main' }, el('b', {}, b.displayName || b.name), el('div', { class: 'raio-small raio-muted' }, b.displayDescription || b.description || ''),
            el('div', { class: 'raio-small' }, mine ? (M.has(b.id) ? `✓ You: ${date(M.get(b.id))}` : '✗ You: not yet') : '', theirs ? (T.has(b.id) ? ` · ✓ @${target.name}: ${date(T.get(b.id))}` : ` · ✗ @${target.name}: not yet`) : '')),
          el('div', { class: 'raio-badge-stats raio-small raio-muted' }, `${RAIO.fmt(b.statistics?.pastDayAwardedCount)} today`, el('br'), `${RAIO.fmt(b.statistics?.awardedCount)} all time`, el('br'),
            `${rarity(b) < 0.01 ? rarity(b).toFixed(4) : rarity(b).toFixed(2)}% of visits`),
          theirs ? el('img', { class: 'raio-badge-them' + (T.has(b.id) ? '' : ' raio-badge-missing'), src: im[b.iconImageId] || '', title: T.has(b.id) ? `@${target.name} has this` : `@${target.name} doesn't have this` }) : '')));
        if (!l.length) list.append(el('div', { class: 'raio-muted' }, 'No badges match.'));
      }
      draw();
      out.append(
        el('div', { class: 'raio-ring-row' }, ring('You', mine), el('div', { class: 'raio-small raio-muted', style: { alignSelf: 'center', textAlign: 'center' } }, `${all.length} badges in this experience`, el('br'), target ? '' : 'Type a player above to compare'), target ? ring('@' + target.name, theirs, head) : ''),
        err ? el('div', { class: 'raio-small raio-muted' }, err) : '', bar, list);
      return out;
    }
  }

  async function onGame(placeId) {
    clearTimers();
    let universeId, game;
    try {
      universeId = (await RAIO.fetchJson(`https://apis.roblox.com/universes/v1/places/${placeId}/universe`)).universeId;
      game = (await RAIO.fetchJson(`https://games.roblox.com/v1/games?universeIds=${universeId}`)).data[0];
    } catch (e) { console.warn('[RAIO] game info', e); return; }
    if (!game) return;
    infoStrip(placeId, universeId, game);
    if (RAIO.on('serverBrowser')) serverBrowser(placeId);
    extras(placeId, universeId, game.visits);
  }

  RAIO.onRoute((loc) => {
    const m = /^\/games\/(\d+)/.exec(loc.pathname);
    if (m && document.querySelector(`.raio-game-strip[data-place="${m[1]}"]`)) return; // already built for this game
    if (m) onGame(m[1]); else clearTimers();
  });
  RAIO.games = { join };
})();
