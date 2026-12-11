// Profiles & friends: info strip, presence + instant join, previous usernames, mutual friends and communities,
// private notes/labels, avatar download + 3D, limiteds inventory with account value, banned profile viewer.
(function () {
  const RAIO = window.RAIO;
  const { el, api } = RAIO;
  const btn = (label, onclick, cls = 'raio-btn-ghost raio-btn-xs') => el('button', { class: 'raio-btn ' + cls, type: 'button', onclick }, label);
  const PRESENCE = ['Offline', 'Online', 'In game', 'In Studio', 'Invisible'];

  const age = (iso) => {
    const d = (Date.now() - new Date(iso)) / 86400000;
    return d >= 365 ? `${(d / 365).toFixed(1)} years` : `${Math.floor(d)} days`;
  };

  async function pages(urlFn, max = 10) {
    const out = [];
    let cursor = '';
    for (let i = 0; i < max; i++) {
      const j = await RAIO.fetchJson(urlFn(cursor), { cacheKey: urlFn(cursor) });
      out.push(...(j.data || j.PageItems || []));
      cursor = j.nextPageCursor ?? j.NextCursor;
      if (!cursor) break;
    }
    return out;
  }

  async function headshots(ids) {
    const out = {};
    for (let i = 0; i < ids.length; i += 100) {
      try {
        const j = await RAIO.fetchJson(`https://thumbnails.roblox.com/v1/users/avatar-headshot?userIds=${ids.slice(i, i + 100).join(',')}&size=48x48&format=Png`);
        for (const d of j.data) out[d.targetId] = d.imageUrl;
      } catch {}
    }
    return out;
  }

  function joinGame(placeId, gameId) {
    if (RAIO.launch) RAIO.launch({ placeId, gameId }); else location.href = `roblox://experiences/start?placeId=${placeId}${gameId ? '&gameInstanceId=' + gameId : ''}`;
  }

  // ---------- main profile strip ----------
  async function onProfile(userId) {
    // The header is drawn by React after load; banned accounts land on an error page instead
    const header = await RAIO.waitFor('.user-profile-header, .profile-header, .request-error-page-content', 15000);
    if (!header || document.querySelector(`.raio-profile[data-id="${userId}"]`)) return;
    document.querySelectorAll('.raio-profile').forEach((n) => n.remove());
    let user;
    try { user = await RAIO.api.user(userId); } catch { return; }

    const realProfile = document.querySelector('.user-profile-header, .profile-header');
    if (!realProfile) return bannedViewer(user);

    const me = RAIO.myUserId();
    const strip = el('div', { class: 'raio-profile raio-game-strip', 'data-id': userId });
    realProfile.after(strip);

    // IDs, join date, account age, banned
    if (RAIO.on('profileInfo')) {
      strip.append(el('div', { class: 'raio-row' },
        el('span', { class: 'raio-muted' }, 'User ID'), btn(String(userId), () => RAIO.copy(String(userId))),
        el('span', { class: 'raio-muted' }, `· Joined ${new Date(user.created).toLocaleDateString()} (${age(user.created)} ago)`),
        user.isBanned ? el('span', { class: 'raio-tag raio-tag-red' }, 'Banned') : null,
        user.hasVerifiedBadge ? el('span', { class: 'raio-tag raio-tag-blue' }, 'Verified') : null));
    }

    // Presence + instant join (the Join button works with either option on)
    if (RAIO.on('profilePresence') || RAIO.on('instantJoin')) {
      const row = el('div', { class: 'raio-row' });
      strip.append(row);
      const draw = async () => {
        try {
          const p = (await RAIO.post('https://presence.roblox.com/v1/presence/users', { userIds: [userId] })).userPresences[0];
          const where = p.userPresenceType === 2 && p.lastLocation ? ': ' + p.lastLocation : '';
          const full = RAIO.on('profilePresence');
          row.replaceChildren(...[
            full ? el('span', { class: 'raio-dot raio-dot-' + p.userPresenceType }) : null,
            full ? el('b', {}, (PRESENCE[p.userPresenceType] || 'Unknown') + where) : null,
            p.userPresenceType === 2 && p.placeId && RAIO.on('instantJoin') ? btn('▶ Join', () => joinGame(p.rootPlaceId || p.placeId, p.gameId), 'raio-btn-xs') : null,
            full && p.userPresenceType === 2 && p.rootPlaceId ? el('a', { class: 'raio-small', href: `https://www.roblox.com/games/${p.rootPlaceId}` }, 'Open game') : null,
            full && p.userPresenceType === 2 && !p.placeId ? el('span', { class: 'raio-small raio-muted' }, '(game hidden by their privacy settings)') : null].filter(Boolean));
        } catch { row.replaceChildren(RAIO.on('profilePresence') ? el('span', { class: 'raio-muted' }, 'Status unavailable') : ''); }
      };
      draw();
      const t = setInterval(() => (document.contains(row) ? draw() : clearInterval(t)), 30000);
    }

    // 🔔 Friend game alert: desktop notification when this person starts playing (checked by the background)
    if (RAIO.on('friendGameAlerts') && me && Number(me) !== Number(userId)) {
      const watch = await RAIO.local.get('friendWatch', {});
      const b = btn(watch[userId] ? '🔔 Game alerts on' : '🔕 Game alerts', async () => {
        const w = await RAIO.local.get('friendWatch', {});
        if (w[userId]) { delete w[userId]; b.textContent = '🔕 Game alerts'; RAIO.toast('Game alerts off for ' + user.displayName + '.'); }
        else {
          if (Object.keys(w).length >= 100) return RAIO.toast('You can watch up to 100 people.');
          w[userId] = { name: user.name, displayName: user.displayName, at: Date.now() };
          b.textContent = '🔔 Game alerts on';
          RAIO.toast(`You'll get a notification when ${user.displayName} starts playing. Roblox only shares this when their privacy allows it (usually friends).`);
        }
        RAIO.local.set('friendWatch', w);
      }, 'raio-btn-ghost raio-btn-xs');
      b.title = 'Desktop notification when this person starts playing a game, with a Join button when Roblox shares their server with you.';
      strip.append(el('div', { class: 'raio-row' }, b));
    }

    // Header extras: follows you, account value, outfits, every experience
    if (RAIO.on('profileHeaderExtras')) {
      const hx = el('div', { class: 'raio-row raio-header-extras' });
      strip.append(hx);
      if (me && me !== userId) followsMe(userId).then((f) => { if (f) hx.prepend(el('span', { class: 'raio-tag raio-tag-green' }, f === 'yes' ? '✓ Follows you' : f)); }).catch(() => {});
      accountValue(userId).then((v) => {
        if (v) hx.prepend(el('span', { class: 'raio-stat', title: `${v.count} limiteds · RAP ${RAIO.fmt(v.rap)}` }, el('small', {}, 'Value'), el('b', {}, RAIO.fmt(v.value))));
      }).catch(() => {});
      hx.append(...[btn('👕 Outfits', () => outfits(userId, user)),
        RAIO.experiences ? btn('🎮 All experiences', () => RAIO.experiences.open('user', userId, user.displayName)) : null].filter(Boolean));
    }

    const extras = el('div', { class: 'raio-row', style: 'flex-direction:column;align-items:stretch' });
    strip.append(extras);

    // Previous usernames
    if (RAIO.on('previousUsernames')) {
      pages((c) => `https://users.roblox.com/v1/users/${userId}/username-history?limit=100&sortOrder=Desc${c ? '&cursor=' + encodeURIComponent(c) : ''}`, 3)
        .then((names) => {
          if (!names.length) return;
          extras.append(el('div', {}, el('span', { class: 'raio-muted' }, `Previous usernames (${names.length}): `),
            ...names.map((n) => btn(n.name, () => RAIO.copy(n.name)))));
        }).catch(() => {});
    }

    // Mutual friends & communities (only when viewing someone else while signed in)
    if (RAIO.on('mutuals') && me && me !== userId) {
      (async () => {
        try {
          const [theirs, mine] = await Promise.all([
            RAIO.fetchJson(`https://friends.roblox.com/v1/users/${userId}/friends`),
            RAIO.fetchJson(`https://friends.roblox.com/v1/users/${me}/friends`)
          ]);
          const mineIds = new Set(mine.data.map((f) => f.id));
          const mutual = theirs.data.filter((f) => mineIds.has(f.id));
          if (mutual.length) {
            const users = await RAIO.post('https://users.roblox.com/v1/users', { userIds: mutual.map((f) => f.id).slice(0, 100), excludeBannedUsers: false }).catch(() => ({ data: [] }));
            const pics = await headshots(users.data.slice(0, 24).map((u) => u.id)); // same 24 people as the rows below
            extras.append(el('div', { class: 'raio-mutuals' }, el('span', { class: 'raio-muted' }, `Mutual friends (${mutual.length}): `),
              ...users.data.slice(0, 24).map((u) => el('a', { class: 'raio-mutual', href: `https://www.roblox.com/users/${u.id}/profile`, title: `${u.displayName} (@${u.name})` },
                pics[u.id] ? el('img', { src: pics[u.id], alt: '' }) : null, el('span', {}, u.displayName)))));
          } else extras.append(el('div', { class: 'raio-muted' }, 'No mutual friends.'));
        } catch {}
        try {
          const [g1, g2] = await Promise.all([
            RAIO.fetchJson(`https://groups.roblox.com/v2/users/${userId}/groups/roles`),
            RAIO.fetchJson(`https://groups.roblox.com/v2/users/${me}/groups/roles`)
          ]);
          const mineG = new Set(g2.data.map((g) => g.group.id));
          const both = g1.data.filter((g) => mineG.has(g.group.id));
          if (both.length) {
            extras.append(el('div', {}, el('span', { class: 'raio-muted' }, `Mutual communities (${both.length}): `),
              ...both.slice(0, 30).map((g) => el('a', { class: 'raio-tag', href: `https://www.roblox.com/communities/${g.group.id}` }, `${g.group.name} · ${g.role.name}`))));
          }
        } catch {}
      })();
    }

    // Avatar tools
    if (RAIO.on('avatarDownload')) {
      strip.append(el('div', { class: 'raio-row' },
        btn('⬇ Avatar PNG', async () => {
          try {
            const j = await RAIO.fetchJson(`https://thumbnails.roblox.com/v1/users/avatar?userIds=${userId}&size=720x720&format=Png&isCircular=false`);
            RAIO.saveBlob(new Blob([await RAIO.fetchBytes(j.data[0].imageUrl)], { type: 'image/png' }), `${user.name}_avatar.png`);
          } catch (e) { RAIO.toast('Could not download: ' + e.message); }
        }),
        btn('📋 Copy outfit item IDs', async () => {
          try { RAIO.copy((await RAIO.fetchJson(`https://avatar.roblox.com/v1/users/${userId}/currently-wearing`)).assetIds.join(', ')); } catch {}
        }),
        RAIO.on('limitedsInventory') ? btn('💎 Limiteds & account value', () => limiteds(userId, user, strip)) : null));
    }

    // Private note / label / color for this user
    if (RAIO.on('userNotes')) {
      const notes = await RAIO.local.get('userNotes', {});
      const n = notes[userId] || {};
      const label = el('input', { class: 'raio-input', placeholder: 'Label (e.g. "school friend")', value: n.label || '', maxlength: 40, style: 'max-width:220px' });
      const color = el('input', { type: 'color', value: n.color || '#00a2ff', title: 'Label color' });
      const text = el('textarea', { class: 'raio-input raio-note', placeholder: 'Private note about this user (only stored in this browser)…' }, n.text || '');
      const save = async () => {
        const all = await RAIO.local.get('userNotes', {});
        if (!label.value.trim() && !text.value.trim()) delete all[userId];
        else all[userId] = { label: label.value.trim(), color: color.value, text: text.value, name: user.name, at: Date.now() };
        await RAIO.local.set('userNotes', all);
        RAIO.toast('Note saved');
      };
      label.addEventListener('change', save); color.addEventListener('change', save); text.addEventListener('change', save);
      const wrap = el('div', { class: 'raio-row', style: 'width:100%' }, label, color, text);
      wrap.style.display = n.label || n.text ? '' : 'none';
      const noteBtn = btn(n.label ? `🏷 ${n.label}` : '📝 Note', () => { wrap.style.display = wrap.style.display ? '' : 'none'; });
      strip.append(noteBtn, wrap);
      if (n.label) noteBtn.style.borderColor = n.color;
    }
  }

  // Does this user follow me? Pages through my followers (works up to 5,000 followers).
  // My follower list is fetched once per page session and reused for every profile.
  let myFollowers = null; // Promise<Set|null>
  async function followsMe(userId) {
    const me = RAIO.myUserId();
    if (!myFollowers || myFollowers.me !== me) {
      myFollowers = (async () => {
        const { count } = await RAIO.fetchJson(`https://friends.roblox.com/v1/users/${me}/followers/count`);
        if (!count || count > 5000) return null;
        const ids = new Set(); let cursor = '';
        for (let i = 0; i < 50; i++) {
          const j = await RAIO.fetchJson(`https://friends.roblox.com/v1/users/${me}/followers?limit=100&sortOrder=Desc${cursor ? '&cursor=' + encodeURIComponent(cursor) : ''}`);
          j.data.forEach((f) => ids.add(f.id));
          if (!(cursor = j.nextPageCursor)) break;
        }
        return ids;
      })().catch(() => { myFollowers = null; return null; });
      myFollowers.me = me;
    }
    const ids = await myFollowers;
    return ids && ids.has(Number(userId)) ? 'yes' : null;
  }
  // Account value from their public limiteds and Rolimons values (cached 10 minutes)
  const valueCache = new Map();
  async function accountValue(userId) {
    const hit = valueCache.get(userId);
    if (hit && Date.now() - hit.at < 600000) return hit.v;
    const can = await RAIO.fetchJson(`https://inventory.roblox.com/v1/users/${userId}/can-view-inventory`);
    if (!can.canView) return null;
    const items = await pages((c) => `https://inventory.roblox.com/v1/users/${userId}/assets/collectibles?limit=100&sortOrder=Desc${c ? '&cursor=' + encodeURIComponent(c) : ''}`, 20);
    if (!items.length) return null;
    const roli = (await RAIO.bg({ type: 'rolimons:items', ids: [...new Set(items.map((i) => i.assetId))] })).items || {};
    const v = {
      count: items.length,
      rap: items.reduce((a, i) => a + (i.recentAveragePrice || 0), 0),
      value: items.reduce((a, i) => { const r = roli[i.assetId]; return a + (r ? (r[3] > 0 ? r[3] : r[2]) : i.recentAveragePrice || 0); }, 0)
    };
    valueCache.set(userId, { at: Date.now(), v });
    return v;
  }

  // Saved outfits (public on Roblox)
  async function outfits(userId, user) {
    const list = el('div', { class: 'raio-card-grid' }, 'Loading outfits…');
    RAIO.modal(`${user.displayName}'s outfits`, list);
    let grid = [];
    // What they wear right now: opens the same view as a saved outfit (3D, items, prices)
    const now = { current: true, userId, id: 'now', name: `${user.displayName} (wearing now)` };
    const nowPic = el('img', { alt: '' });
    const nowCard = el('div', { class: 'raio-mini-card raio-outfit-card raio-outfit-now', title: 'What they are wearing right now: 3D view and every item',
      onclick: (e) => { if (!e.target.closest('button')) outfitDetail(now, nowPic.src, list, grid); } },
    nowPic, el('b', {}, 'Wearing now'),
    btn('Copy item IDs', async () => {
      try { RAIO.copy((await RAIO.fetchJson(`https://avatar.roblox.com/v1/users/${userId}/avatar`)).assets.map((a) => a.id).join(', ')); } catch (e) { RAIO.toast('Could not read avatar: ' + e.message); }
    }));
    RAIO.fetchJson(`https://thumbnails.roblox.com/v1/users/avatar?userIds=${userId}&size=150x150&format=Png`)
      .then((t) => { const u = t.data?.[0]?.imageUrl; if (u) nowPic.src = u; else nowPic.remove(); }).catch(() => nowPic.remove());
    try {
      const all = [];
      let token = '';
      for (let i = 0; i < 5; i++) {
        const j = await RAIO.fetchJson(`https://avatar.roblox.com/v2/avatar/users/${userId}/outfits?itemsPerPage=50&isEditable=true${token ? '&paginationToken=' + encodeURIComponent(token) : ''}`);
        all.push(...j.data);
        if (!(token = j.paginationToken)) break;
      }
      const pics = {};
      for (let i = 0; i < all.length; i += 50) {
        const t = await RAIO.fetchJson(`https://thumbnails.roblox.com/v1/users/outfits?userOutfitIds=${all.slice(i, i + 50).map((o) => o.id).join(',')}&size=150x150&format=Png`).catch(() => ({ data: [] }));
        for (const d of t.data) pics[d.targetId] = d.imageUrl;
      }
      grid = [nowCard, ...all.map((o) => el('div', { class: 'raio-mini-card raio-outfit-card', title: 'Click to see the items in this outfit', onclick: (e) => { if (!e.target.closest('button')) outfitDetail(o, pics[o.id], list, grid); } },
        pics[o.id] ? el('img', { src: pics[o.id], alt: '' }) : null, el('b', {}, o.name),
        btn('Copy item IDs', async () => {
          try { RAIO.copy((await RAIO.fetchJson(`https://avatar.roblox.com/v1/outfits/${o.id}/details`)).assets.map((a) => a.id).join(', ')); } catch (e) { RAIO.toast('Could not read outfit: ' + e.message); }
        })))];
      if (!all.length) grid.push(el('div', { class: 'raio-muted raio-outfit-none' }, 'No saved outfits.'));
      list.replaceChildren(...grid);
    } catch (e) { grid = [nowCard, el('div', { class: 'raio-muted raio-outfit-none' }, 'Could not load saved outfits: ' + e.message)]; list.replaceChildren(...grid); }
  }

  // One outfit: avatar (3D with auto-rotate, or 2D) on the left, its items grouped on the right
  const OUTFIT_GROUPS = [
    ['Accessories', (t) => [8, 41, 42, 43, 44, 45, 46, 47, 57, 58, 19].includes(t)],
    ['Layered clothing', (t) => t >= 64 && t <= 72],
    ['Classic clothing', (t) => [2, 11, 12].includes(t)],
    ['Body & head', (t) => [17, 18, 27, 28, 29, 30, 31, 79, 76, 77, 88, 89, 90].includes(t)],
    ['Animations & emotes', (t) => (t >= 48 && t <= 56) || [24, 61, 78].includes(t)],
    ['Other', () => true]
  ];
  // Save someone's outfit into your saved outfits (avatar page → Avatar Editor+) or as a file
  function outfitSaveButtons(o, d) {
    const entry = () => ({ name: o.name || 'Outfit', at: Date.now(), from: d.userId || null,
      look: { playerAvatarType: d.playerAvatarType, scales: d.scale || d.scales, bodyColors: d.bodyColors, bodyColor3s: d.bodyColor3s, assets: (d.assets || []).map((a) => (a.meta ? { id: a.id, meta: a.meta } : { id: a.id })) } });
    return [
      btn('💾 Save to my outfits', async () => {
        const list = await RAIO.local.get('localOutfits', []);
        list.unshift(entry()); await RAIO.local.set('localOutfits', list);
        RAIO.toast(`Saved "${o.name}". Wear it from your avatar page (Avatar Editor+ → Saved outfits); items you don't own are skipped.`);
      }, 'raio-btn-xs raio-btn-ghost'),
      btn('⬇ Outfit file', () => RAIO.saveBlob(new Blob([JSON.stringify([entry()], null, 2)], { type: 'application/json' }), `outfit-${String(o.name || o.id).replace(/[^\w-]+/g, '_').slice(0, 40)}.json`), 'raio-btn-xs raio-btn-ghost')];
  }
  async function outfitDetail(o, pic, list, grid) {
    const back = btn('← All outfits', () => list.replaceChildren(...grid));
    list.replaceChildren(el('div', { class: 'raio-outfit-detail' }, el('div', { class: 'raio-muted' }, 'Loading outfit…')));
    list.classList.add('raio-outfit-open');
    const box = list.closest('.raio-modal-box');
    box?.classList.add('raio-outfit-wide');
    back.addEventListener('click', () => { list.classList.remove('raio-outfit-open'); box?.classList.remove('raio-outfit-wide'); });
    let d;
    try {
      d = o.current
        ? { ...(await RAIO.fetchJson(`https://avatar.roblox.com/v1/users/${o.userId}/avatar`, { cache: false })), userId: o.userId }
        : await RAIO.fetchJson(`https://avatar.roblox.com/v1/outfits/${o.id}/details`);
    }
    catch (e) { return list.replaceChildren(back, el('div', { class: 'raio-muted' }, (o.current ? 'Could not read their avatar: ' : 'Could not read this outfit: ') + e.message)); }
    const assets = d.assets || [];
    const ids = assets.map((a) => a.id);
    const url = (id) => `https://www.roblox.com/catalog/${id}`;
    const [thumbs, prices] = await Promise.all([
      api.thumbnails(ids),
      RAIO.post('https://catalog.roblox.com/v1/catalog/items/details', { items: ids.map((id) => ({ itemType: 'Asset', id })) }).then((j) => Object.fromEntries((j.data || []).map((x) => [x.id, x]))).catch(() => ({}))
    ]);

    // ---- avatar view ----
    const stage = el('div', { class: 'raio-outfit-stage' });
    let big = null;
    const show2D = async () => {
      b2.classList.add('on'); b3.classList.remove('on');
      const img = el('img', { src: big || pic || '', alt: '' });
      stage.replaceChildren(img);
      if (!big) {
        const u = o.current ? `https://thumbnails.roblox.com/v1/users/avatar?userIds=${o.userId}&size=420x420&format=Png` : `https://thumbnails.roblox.com/v1/users/outfits?userOutfitIds=${o.id}&size=420x420&format=Png`;
        try { big = (await RAIO.fetchJson(u)).data?.[0]?.imageUrl || null; } catch {}
        if (big) img.src = big;
      }
    };
    const show3D = async () => {
      b3.classList.add('on'); b2.classList.remove('on');
      stage.replaceChildren(el('div', { class: 'raio-muted' }, o.current ? 'Asking Roblox to render the avatar in 3D…' : 'Asking Roblox to render the outfit in 3D…'));
      try {
        const src = o.current ? await api.thumb3d('avatar', o.userId) : await api.thumb3d('outfit', o.id);
        const tag = o.current ? 'avatar' + o.userId : 'outfit' + o.id;
        stage.replaceChildren(el('iframe', { class: 'raio-viewer-frame', allow: 'fullscreen', src: chrome.runtime.getURL('pages/viewer.html') + `?src=${encodeURIComponent(src)}&name=${encodeURIComponent(o.name)}&id=${tag}&spin=1` }));
      } catch (e) { stage.replaceChildren(el('div', { class: 'raio-muted' }, 'Could not load 3D (' + e.message + '). Showing 2D.')); setTimeout(show2D, 1200); }
    };
    const b3 = btn('3D', show3D, 'raio-btn-xs raio-btn-ghost'), b2 = btn('2D', show2D, 'raio-btn-xs raio-btn-ghost');
    // Redraw: loads the view again from scratch. On your own current avatar it also asks Roblox to re-render it.
    const bR = btn('↻ Redraw', async () => {
      bR.disabled = true;
      try {
        if (o.current && String(o.userId) === String(RAIO.myUserId())) {
          await RAIO.post('https://avatar.roblox.com/v1/avatar/redraw-thumbnail', {}).catch(() => {});
          await new Promise((r) => setTimeout(r, 1500));
        }
        big = null;
        if (b2.classList.contains('on')) await show2D(); else await show3D();
      } finally { bR.disabled = false; }
    }, 'raio-btn-xs raio-btn-ghost');
    bR.title = 'Load the avatar view again (use it if parts are missing or it looks wrong)';
    const total = assets.reduce((a, x) => a + (prices[x.id]?.price || 0), 0);
    const left = el('div', { class: 'raio-outfit-left' },
      el('div', { class: 'raio-row' }, back, el('span', { style: 'flex:1' }), bR, b3, b2),
      stage,
      el('div', { class: 'raio-muted' }, `${assets.length} items · ${d.playerAvatarType || ''}${total ? ' · R$ ' + RAIO.fmt(total) + ' on sale now' : ''}`),
      el('div', { class: 'raio-row' },
        btn('Copy all item links', () => RAIO.copy(ids.map(url).join('\n')), 'raio-btn-xs raio-btn-ghost'),
        btn('Copy item IDs', () => RAIO.copy(ids.join(', ')), 'raio-btn-xs raio-btn-ghost'),
        ...(RAIO.on('outfitFiles') ? outfitSaveButtons(o, d) : [])));

    // ---- items ----
    const right = el('div', { class: 'raio-outfit-items' });
    const used = new Set();
    for (const [title, test] of OUTFIT_GROUPS) {
      const group = assets.filter((a) => !used.has(a.id) && test(a.assetType?.id));
      if (!group.length) continue;
      group.forEach((a) => used.add(a.id));
      right.append(el('div', { class: 'raio-outfit-group' }, `${title} (${group.length})`),
        el('div', { class: 'raio-outfit-grid' }, ...group.map((a) => {
          const p = prices[a.id];
          const priceTxt = p ? (p.price != null ? 'R$ ' + RAIO.fmt(p.price) : p.lowestPrice ? 'R$ ' + RAIO.fmt(p.lowestPrice) + ' resale' : p.priceStatus || 'Off sale') : '';
          return el('div', { class: 'raio-outfit-item' },
            el('a', { href: url(a.id), target: '_blank', title: 'Open item page' }, thumbs[a.id] ? el('img', { src: thumbs[a.id], alt: '' }) : el('div', { class: 'raio-outfit-noimg' }, '?')),
            el('a', { href: url(a.id), target: '_blank', class: 'raio-outfit-name' }, a.name),
            el('div', { class: 'raio-muted' }, (a.assetType?.name || RAIO.ASSET_TYPES[a.assetType?.id] || '') + (priceTxt ? ' · ' + priceTxt : '')),
            el('div', { class: 'raio-row raio-outfit-acts' },
              btn('🔗', () => RAIO.copy(url(a.id)), 'raio-btn-xs raio-btn-ghost'),
              btn('ℹ Stats', () => itemInspect(a), 'raio-btn-xs raio-btn-ghost'),
              btn('⬇', () => RAIO.exporters.pick(a.id, a.name), 'raio-btn-xs raio-btn-ghost')));
        })));
    }
    list.replaceChildren(el('div', { class: 'raio-outfit-detail' }, left, right));
    right.querySelectorAll('.raio-outfit-acts button').forEach((b, i) => { b.title = ['Copy item link', 'Item stats, textures, 3D and downloads', 'Download (OBJ / FBX / mesh / texture / template)'][i % 3]; });
    if (RAIO.on('modelExplorer')) show3D(); else show2D();
  }
  // Full Asset Inspector (stats, creator, textures, 3D, downloads) for one item, in its own dialog
  function itemInspect(a) {
    const holder = el('div', {});
    RAIO.modal(a.name, holder);
    if (RAIO.inspector?.buildPanel) RAIO.inspector.buildPanel(a.id, (panel) => holder.append(panel));
    else holder.textContent = 'Asset Inspector is not available.';
  }

  // ---------- limiteds inventory + account value ----------
  async function limiteds(userId, user, strip) {
    if (strip.querySelector('.raio-limiteds')) return strip.querySelector('.raio-limiteds').remove();
    const box = el('div', { class: 'raio-limiteds raio-panel' }, el('div', { class: 'raio-panel-body' }, 'Loading limiteds…'));
    strip.append(box);
    const body = box.firstChild;
    try {
      const can = await RAIO.fetchJson(`https://inventory.roblox.com/v1/users/${userId}/can-view-inventory`);
      if (!can.canView) return (body.textContent = `${user.name}'s inventory is private.`);
      const items = await pages((c) => `https://inventory.roblox.com/v1/users/${userId}/assets/collectibles?limit=100&sortOrder=Desc${c ? '&cursor=' + encodeURIComponent(c) : ''}`, 20);
      if (!items.length) return (body.textContent = 'No limited items.');
      const roli = (await RAIO.bg({ type: 'rolimons:items', ids: [...new Set(items.map((i) => i.assetId))] })).items || {};
      const value = (i) => { const r = roli[i.assetId]; return r ? (r[3] > 0 ? r[3] : r[2]) : i.recentAveragePrice || 0; };
      const rap = items.reduce((a, i) => a + (i.recentAveragePrice || 0), 0);
      const val = items.reduce((a, i) => a + value(i), 0);
      items.sort((a, b) => value(b) - value(a));
      const thumbs = await RAIO.api.thumbnails(items.slice(0, 60).map((i) => i.assetId));
      body.replaceChildren(...[
        el('div', { class: 'raio-row' },
          el('span', { class: 'raio-stat' }, el('small', {}, 'Limiteds'), el('b', {}, RAIO.fmt(items.length))),
          el('span', { class: 'raio-stat' }, el('small', {}, 'Total RAP'), el('b', {}, RAIO.fmt(rap))),
          el('span', { class: 'raio-stat' }, el('small', {}, 'Value (Rolimons)'), el('b', {}, RAIO.fmt(val))),
          el('a', { class: 'raio-btn raio-btn-roli raio-btn-xs', href: `https://www.rolimons.com/player/${userId}`, target: '_blank' }, 'Rolimons profile')),
        el('div', { class: 'raio-card-grid', style: 'margin-top:10px' }, ...items.slice(0, 60).map((i) => el('a', { class: 'raio-mini-card', href: `https://www.roblox.com/catalog/${i.assetId}` },
          thumbs[i.assetId] ? el('img', { src: thumbs[i.assetId], alt: '' }) : null,
          el('b', {}, i.name),
          el('span', { class: 'raio-small' }, `RAP ${RAIO.fmt(i.recentAveragePrice)}${roli[i.assetId]?.[3] > 0 ? ' · Value ' + RAIO.fmt(roli[i.assetId][3]) : ''}`),
          i.serialNumber ? el('span', { class: 'raio-small raio-muted' }, '#' + i.serialNumber) : null))),
        items.length > 60 ? el('div', { class: 'raio-small raio-muted' }, `Showing the 60 most valuable of ${items.length}.`) : null].filter(Boolean));
    } catch (e) { body.textContent = 'Could not load limiteds: ' + e.message; }
  }

  // ---------- banned / deleted profile viewer ----------
  async function bannedViewer(user) {
    if (!RAIO.on('bannedProfiles') || !user.isBanned) return;
    const main = document.querySelector('.request-error-page-content, #content, main') || document.body;
    const box = el('div', { class: 'raio-profile raio-panel', 'data-id': user.id, style: 'margin:20px auto;max-width:900px' },
      el('div', { class: 'raio-panel-head' }, el('span', { class: 'raio-logo' }, '◆'), 'Banned account viewer'),
      el('div', { class: 'raio-panel-body' }, 'Loading…'));
    main.prepend(box);
    const body = box.lastChild;
    const [names, groups, pic] = await Promise.all([
      pages((c) => `https://users.roblox.com/v1/users/${user.id}/username-history?limit=100&sortOrder=Desc${c ? '&cursor=' + encodeURIComponent(c) : ''}`, 3).catch(() => []),
      RAIO.fetchJson(`https://groups.roblox.com/v2/users/${user.id}/groups/roles`).catch(() => ({ data: [] })),
      RAIO.fetchJson(`https://thumbnails.roblox.com/v1/users/avatar?userIds=${user.id}&size=420x420&format=Png`).catch(() => null)
    ]);
    const img = pic?.data?.[0]?.state === 'Completed' ? pic.data[0].imageUrl : null;
    body.replaceChildren(el('div', { class: 'raio-row', style: 'align-items:flex-start;gap:16px' },
      img ? el('img', { src: img, alt: '', style: 'width:180px;border-radius:12px;background:#2a2c31' }) : el('div', { class: 'raio-muted' }, '(avatar image not available)'),
      el('div', {},
        el('h2', { style: 'margin:0' }, user.displayName), el('div', { class: 'raio-muted' }, '@' + user.name + ' · ID ' + user.id),
        el('p', {}, el('span', { class: 'raio-tag raio-tag-red' }, 'Banned'), ` Joined ${new Date(user.created).toLocaleDateString()} (${age(user.created)} ago)`),
        user.description ? el('p', { style: 'white-space:pre-wrap' }, user.description) : null,
        names.length ? el('p', {}, el('span', { class: 'raio-muted' }, 'Previous usernames: '), names.map((n) => n.name).join(', ')) : null,
        groups.data.length ? el('p', {}, el('span', { class: 'raio-muted' }, `Communities (${groups.data.length}): `), groups.data.map((g) => g.group.name).join(', ')) : null,
        el('a', { class: 'raio-btn raio-btn-roli raio-btn-xs', href: `https://www.rolimons.com/player/${user.id}`, target: '_blank' }, 'Open on Rolimons'))));
  }

  // ---- Fast Unfriend: a button on every card of your own My Friends page ----
  let ufObserver = null;
  async function myFriendIds(me) {
    const ids = new Set();
    let cursor = '';
    for (let i = 0; i < 20; i++) {
      const r = await fetch(`https://friends.roblox.com/v1/users/${me}/friends/find?limit=50${cursor ? '&cursor=' + encodeURIComponent(cursor) : ''}`, { credentials: 'include' });
      if (!r.ok) break;
      const j = await r.json();
      for (const f of j.PageItems || j.data || []) ids.add(Number(f.id));
      cursor = j.NextCursor ?? j.nextPageCursor;
      if (!cursor) break;
    }
    return ids;
  }
  const profileIdOf = (a) => Number((/\/users\/(\d+)\/profile/i.exec(a.getAttribute('href') || '') || [])[1] || 0);
  // The card around a profile link: the biggest box that still only links to that one person
  function cardFor(a, id) {
    let card = null;
    for (let n = a.parentElement, i = 0; n && i < 8 && n !== document.body; n = n.parentElement, i++) {
      const links = [...n.querySelectorAll('a[href*="/users/"]')].map(profileIdOf).filter(Boolean);
      if (links.some((x) => x !== id)) break;
      const r = n.getBoundingClientRect();
      if (r.width > 700 || r.height > 260) break;
      card = n;
    }
    return card;
  }
  function decorateFriendCards(friends) {
    for (const a of document.querySelectorAll('a[href*="/users/"][href*="/profile"]')) {
      const id = profileIdOf(a);
      if (!id || !friends.has(id) || a.closest('[class*="raio-"]')) continue;
      const card = cardFor(a, id);
      if (!card || card.dataset.raioUf || card.querySelector('.raio-uf-btn')) continue;
      card.dataset.raioUf = String(id);
      if (getComputedStyle(card).position === 'static') card.style.position = 'relative';
      card.classList.add('raio-uf-card');
      const handle = ((card.innerText || '').match(/@([A-Za-z0-9_]{3,20})/) || [])[1] || String(id);
      const b = RAIO.el('button', { class: 'raio-uf-btn', type: 'button', title: `Unfriend @${handle}` }, 'Unfriend');
      let armed = 0, busy = false;
      b.onclick = async (e) => {
        e.preventDefault(); e.stopPropagation();
        if (busy || b.disabled) return;
        if (RAIO.settings.fastUnfriendConfirm !== false && Date.now() - armed > 3000) {
          armed = Date.now(); b.textContent = 'Sure? Click again'; b.classList.add('raio-uf-armed');
          setTimeout(() => { if (!busy && !b.disabled) { b.textContent = 'Unfriend'; b.classList.remove('raio-uf-armed'); } }, 3000);
          return;
        }
        busy = true; b.textContent = 'Unfriending…';
        try {
          await RAIO.post(`https://friends.roblox.com/v1/users/${id}/unfriend`, {});
          friends.delete(id);
          RAIO.bg({ type: 'friends:byMe', userId: id });
          b.textContent = 'Unfriended'; b.disabled = true; b.classList.remove('raio-uf-armed');
          card.classList.add('raio-uf-gone');
          RAIO.toast(`Unfriended @${handle}. To be friends again you'd need to send a new friend request.`);
        } catch (err) {
          b.textContent = 'Unfriend'; b.classList.remove('raio-uf-armed');
          RAIO.toast('Could not unfriend: ' + err.message);
        }
        busy = false;
      };
      // Keep clicks on the button from opening the profile
      for (const ev of ['mousedown', 'mouseup', 'pointerdown', 'pointerup']) b.addEventListener(ev, (e) => e.stopPropagation());
      card.append(b);
    }
  }
  async function fastUnfriend(loc) {
    ufObserver?.disconnect(); ufObserver = null;
    const m = /^\/users\/(?:(\d+)\/)?friends/i.exec(loc.pathname);
    if (!m || !RAIO.on('fastUnfriend')) return;
    const me = await RAIO.myUserIdAsync();
    if (!me || (m[1] && Number(m[1]) !== Number(me))) return; // only your own list can be changed
    const friends = await myFriendIds(me).catch(() => new Set());
    if (!friends.size) return;
    let t = 0;
    const run = () => { clearTimeout(t); t = setTimeout(() => decorateFriendCards(friends), 150); };
    ufObserver = new MutationObserver(run);
    ufObserver.observe(document.body, { childList: true, subtree: true });
    run();
  }

  RAIO.onRoute((loc) => {
    fastUnfriend(loc).catch(() => {});
    const m = loc.pathname.match(/^\/users\/(\d+)\/profile/i);
    if (m) onProfile(Number(m[1]));
    else if (/^\/request-error/i.test(loc.pathname) && RAIO.on('bannedProfiles')) {
      RAIO.bg({ type: 'bannedLookup' }).then(async (r) => {
        if (!r?.userId || document.querySelector('.raio-profile')) return;
        try { bannedViewer(await RAIO.api.user(r.userId)); } catch {}
      });
    }
  });
})();
