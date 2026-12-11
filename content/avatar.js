// Avatar & marketplace: market info on item pages, advanced avatar editor panel with local outfits (sandbox),
// custom hex body colors, scales, R6/R15, wear by ID, copy another user's look, unequip all.
(function () {
  const RAIO = window.RAIO;
  const { el } = RAIO;
  const btn = (label, onclick, cls = 'raio-btn-ghost raio-btn-xs') => el('button', { class: 'raio-btn ' + cls, type: 'button', onclick }, label);
  const AV = 'https://avatar.roblox.com';

  // ---------- market info on catalog / bundle pages ----------
  function countdown(iso) {
    const s = (new Date(iso) - Date.now()) / 1000;
    if (s <= 0) return 'ended';
    const d = Math.floor(s / 86400), h = Math.floor((s % 86400) / 3600), m = Math.floor((s % 3600) / 60);
    return d ? `${d}d ${h}h` : `${h}h ${m}m`;
  }
  // ---------- RAP / sales history chart (Roblox resale data) ----------
  async function priceChart(id, d, after) {
    let r;
    try { r = await RAIO.fetchJson(`https://economy.roblox.com/v1/assets/${id}/resale-data`); }
    catch {
      if (!d.collectibleItemId) return;
      try { r = await RAIO.fetchJson(`https://apis.roblox.com/marketplace-sales/v1/item/${d.collectibleItemId}/resale-data`); } catch { return; }
    }
    const pts = (r.priceDataPoints || []).map((p) => ({ t: +new Date(p.date), v: p.value })).sort((a, b) => a.t - b.t);
    const vol = (r.volumeDataPoints || []).map((p) => ({ t: +new Date(p.date), v: p.value })).sort((a, b) => a.t - b.t);
    const stat = (k, v) => el('span', { class: 'raio-stat' }, el('small', {}, k), el('b', {}, v));
    after.append(...[
      r.recentAveragePrice ? stat('RAP', 'R$ ' + RAIO.fmt(r.recentAveragePrice)) : null,
      r.sales ? stat('Sales', RAIO.fmt(r.sales)) : null,
      r.originalPrice ? stat('Original price', 'R$ ' + RAIO.fmt(r.originalPrice)) : null,
      r.numberRemaining != null ? stat('Remaining', RAIO.fmt(r.numberRemaining)) : null].filter(Boolean));
    if (pts.length < 2) return;
    const canvas = el('canvas', { class: 'raio-chart', width: 900, height: 260 });
    const tip = el('div', { class: 'raio-small raio-muted' });
    const ranges = [['30 days', 30], ['90 days', 90], ['1 year', 365], ['All', 0]];
    let days = 90;
    const rangeRow = el('div', { class: 'raio-row' }, ...ranges.map(([l, n]) => btn(l, () => { days = n; draw(); rangeRow.querySelectorAll('button').forEach((b) => b.classList.toggle('raio-btn-on', b.textContent === l)); })));
    const last = pts[pts.length - 1].t;
    const stale = Date.now() - last > 60 * 86400000;
    const panel = el('div', { class: 'raio-panel raio-price-chart', 'data-id': id },
      el('div', { class: 'raio-panel-head' }, el('span', { class: 'raio-logo' }, '◆'), el('b', {}, 'Price history (RAP) & sales volume'), rangeRow),
      el('div', { class: 'raio-panel-body' }, canvas, tip,
        stale ? el('div', { class: 'raio-small raio-muted' }, `Roblox's history for this item ends on ${new Date(last).toLocaleDateString()}; it has not published newer points.`) : null));
    document.querySelectorAll('.raio-price-chart').forEach((n) => n.remove());
    after.after(panel);
    const ctx = canvas.getContext('2d');
    let view = [];
    function draw() {
      const from = days ? last - days * 86400000 : 0;
      const p = pts.filter((x) => x.t >= from), v = vol.filter((x) => x.t >= from);
      view = p;
      const W = canvas.width, H = canvas.height, L = 64, B = 24, T = 10, VH = 50;
      ctx.clearRect(0, 0, W, H);
      if (p.length < 2) { ctx.fillStyle = '#9aa0a6'; ctx.font = '14px system-ui'; ctx.fillText('No sales in this range.', L, H / 2); return; }
      const t0 = p[0].t, t1 = p[p.length - 1].t || t0 + 1;
      const max = Math.max(...p.map((x) => x.v)), min = Math.min(...p.map((x) => x.v));
      const vmax = Math.max(1, ...v.map((x) => x.v));
      const X = (t) => L + (t - t0) / Math.max(1, t1 - t0) * (W - L - 10);
      const Y = (val) => T + (1 - (val - min) / Math.max(1, max - min)) * (H - B - T - VH);
      ctx.font = '12px system-ui'; ctx.fillStyle = '#9aa0a6'; ctx.strokeStyle = '#2d313a';
      for (let i = 0; i <= 4; i++) { const val = min + (max - min) * i / 4, y = Y(val); ctx.beginPath(); ctx.moveTo(L, y); ctx.lineTo(W - 10, y); ctx.stroke(); ctx.fillText(RAIO.fmt(Math.round(val)), 4, y + 4); }
      ctx.fillStyle = 'rgba(0,162,255,.35)';
      for (const x of v) { const h = x.v / vmax * (VH - 6); ctx.fillRect(X(x.t) - 1, H - B - h, 2, h); }
      ctx.strokeStyle = '#00a2ff'; ctx.lineWidth = 2; ctx.beginPath();
      p.forEach((x, i) => (i ? ctx.lineTo(X(x.t), Y(x.v)) : ctx.moveTo(X(x.t), Y(x.v)))); ctx.stroke(); ctx.lineWidth = 1;
      ctx.fillStyle = '#9aa0a6';
      ctx.fillText(new Date(t0).toLocaleDateString(), L, H - 6);
      const endLabel = new Date(t1).toLocaleDateString(); ctx.fillText(endLabel, W - 10 - ctx.measureText(endLabel).width, H - 6);
      canvas._map = { X, t0, t1, L, W };
    }
    canvas.addEventListener('mousemove', (e) => {
      const m = canvas._map; if (!m || !view.length) return;
      const x = (e.offsetX / canvas.clientWidth) * canvas.width;
      const t = m.t0 + (x - m.L) / (m.W - m.L - 10) * (m.t1 - m.t0);
      const near = view.reduce((a, b) => (Math.abs(b.t - t) < Math.abs(a.t - t) ? b : a));
      const vv = vol.find((q) => q.t === near.t);
      tip.textContent = `${new Date(near.t).toLocaleDateString()} · RAP R$ ${RAIO.fmt(near.v)}${vv ? ` · ${vv.v} sold` : ''}`;
    });
    rangeRow.querySelectorAll('button')[1].classList.add('raio-btn-on');
    draw();
  }

  async function onItem(type, id) {
    if (!RAIO.on('marketInfo')) return;
    // Prefer the spot under the item title; fall back to the top of the item container if the title never renders
    const h1 = (await RAIO.waitFor('.item-details-name-row h1, #item-info-container-frontend h1', 8000)) || document.querySelector('#item-info-container-frontend, #item-container');
    if (!h1 || document.querySelector(`.raio-market[data-id="${id}"]`)) return;
    document.querySelectorAll('.raio-market').forEach((n) => n.remove());
    let d;
    try { d = await RAIO.fetchJson(`https://catalog.roblox.com/v1/catalog/items/${id}/details?itemType=${type}`); } catch { return; }
    const eco = type === 'Asset' ? await RAIO.api.assetDetails(id).catch(() => null) : null;
    const stat = (k, v) => (v == null || v === '' ? null : el('span', { class: 'raio-stat' }, el('small', {}, k), el('b', {}, v)));
    const restr = d.itemRestrictions || [];
    const limited = restr.some((r) => /Limited|Collectible/i.test(r));
    // Only things Roblox's own item page doesn't show (it already shows owned, price, best price, favorites, LIMITED)
    const row = el('div', { class: 'raio-market', 'data-id': id },
      d.offSaleDeadline ? stat('Goes off sale in', countdown(d.offSaleDeadline)) : null,
      stat('Created', (d.itemCreatedUtc || eco?.Created) ? new Date(d.itemCreatedUtc || eco?.Created).toLocaleDateString() : null),
      eco?.Updated ? stat('Updated', new Date(eco.Updated).toLocaleDateString()) : null,
      d.saleLocationType && d.saleLocationType !== 'ShopAndAllExperiences' && d.saleLocationType !== 'NotApplicable' ? el('span', { class: 'raio-tag' }, 'Sold: ' + d.saleLocationType.replace(/([a-z])([A-Z])/g, '$1 $2')) : null);
    // The user may have moved on to another item while we waited: never put item A's row on item B's page
    if (!location.pathname.includes('/' + id) || document.querySelector(`.raio-market[data-id="${id}"]`)) return;
    document.querySelectorAll('.raio-market').forEach((n) => n.remove());
    if (h1.tagName === 'H1') (h1.closest('.item-details-name-row') || h1).after(row);
    else h1.prepend(row);
    if (limited && type === 'Asset' && RAIO.on('priceHistory')) priceChart(id, d, row);
  }

  // ---------- advanced avatar editor ----------
  const BODY = [['headColor3', 'Head'], ['torsoColor3', 'Torso'], ['leftArmColor3', 'Left arm'], ['rightArmColor3', 'Right arm'], ['leftLegColor3', 'Left leg'], ['rightLegColor3', 'Right leg']];
  // Asset types that "Unequip all" removes (accessories, clothing, gear); body parts, heads and animations stay
  const REMOVABLE = new Set([2, 8, 11, 12, 19, 41, 42, 43, 44, 45, 46, 47, 57, 58, 64, 65, 66, 67, 68, 69, 70, 71, 72, 76, 77, 88, 89, 90]);

  const getAvatar = () => fetch(`${AV}/v2/avatar/avatar`, { credentials: 'include' }).then((r) => { if (!r.ok) throw new Error('HTTP ' + r.status); return r.json(); });
  const wear = async (assets) => {
    const r = await RAIO.post(`${AV}/v2/avatar/set-wearing-assets`, { assets: assets.map((a) => (a.meta ? { id: a.id, meta: a.meta } : { id: a.id })) });
    return r.invalidAssetIds || [];
  };
  const redraw = () => RAIO.post(`${AV}/v1/avatar/redraw-thumbnail`, {}).catch(() => {});

  async function applyLook(look, status) {
    status.textContent = 'Applying…';
    try {
      if (look.playerAvatarType) await RAIO.post(`${AV}/v1/avatar/set-player-avatar-type`, { playerAvatarType: look.playerAvatarType });
      if (look.scales) await RAIO.post(`${AV}/v1/avatar/set-scales`, look.scales).catch(() => {});
      if (look.bodyColor3s) await RAIO.post(`${AV}/v2/avatar/set-body-colors`, look.bodyColor3s).catch(() => {});
      else if (look.bodyColors) await RAIO.post(`${AV}/v1/avatar/set-body-colors`, look.bodyColors).catch(() => {});
      const bad = await wear(look.assets || []);
      await redraw();
      status.textContent = bad.length ? `Applied. ${bad.length} item(s) were skipped because you don't own them or they break Roblox's limits: ${bad.join(', ')}` : 'Applied. Reload the page to see it in Roblox\'s editor.';
    } catch (e) { status.textContent = 'Failed: ' + e.message; }
  }

  // ---------- sidebar: outfit cost, currently wearing, body selector ----------
  // Asks Roblox to redraw the avatar picture, then swaps the new picture into Roblox's preview.
  async function redrawPreview(column, btnEl) {
    if (btnEl) { btnEl.disabled = true; btnEl.textContent = 'Redrawing…'; }
    const me = RAIO.myUserId();
    let before = null;
    try { before = (await RAIO.fetchJson(`https://thumbnails.roblox.com/v1/users/avatar?userIds=${me}&size=420x420&format=Png`, { cache: false })).data[0].imageUrl; } catch {}
    await redraw();
    for (let i = 0; i < 12; i++) {
      await new Promise((r) => setTimeout(r, 1500));
      try {
        const d = (await RAIO.fetchJson(`https://thumbnails.roblox.com/v1/users/avatar?userIds=${me}&size=420x420&format=Png`, { cache: false })).data[0];
        if (d.state === 'Completed' && d.imageUrl && d.imageUrl !== before) {
          const img = [...(column || document).querySelectorAll('img')].filter((x) => !x.closest('.raio-avatar')).sort((a, b) => b.width * b.height - a.width * a.height)[0];
          if (img) { img.src = d.imageUrl; img.removeAttribute('srcset'); }
          break;
        }
      } catch {}
    }
    if (btnEl) { btnEl.disabled = false; btnEl.textContent = '↻ Redraw avatar'; }
  }

  function sidebar(av, rules, status, column) {
    const box = el('div', { class: 'raio-avside' });
    const cost = el('div', { class: 'raio-avside-cost' }, 'Outfit cost: …');
    const grid = el('div', { class: 'raio-avside-grid' });
    const redrawBtn = btn('↻ Redraw avatar', () => redrawPreview(column, redrawBtn), 'raio-btn-xs');
    const save = (fn) => async (...a) => { try { await fn(...a); } catch (e) { status.textContent = 'Failed: ' + e.message; } };

    // Outfit cost + currently wearing grid
    async function drawWearing() {
      const assets = av.assets || [];
      const [pics, det] = await Promise.all([
        RAIO.api.thumbnails(assets.map((a) => a.id)).catch(() => ({})),
        assets.length ? RAIO.post('https://catalog.roblox.com/v1/catalog/items/details', { items: assets.map((a) => ({ itemType: 'Asset', id: a.id })) }).then((r) => Object.fromEntries((r.data || []).map((d) => [d.id, d]))).catch(() => ({})) : {}]);
      let total = 0, off = 0;
      for (const a of assets) { const d = det[a.id]; const price = d ? (d.price ?? d.lowestPrice) : null; if (price) total += price; else if (!d || d.isOffSale || price == null) off++; }
      cost.replaceChildren('Outfit cost: ', el('b', {}, 'R$ ' + RAIO.fmt(total)), off ? el('span', { class: 'raio-small raio-muted' }, ` + ${off} off sale or free`) : '');
      grid.replaceChildren(...assets.map((a) => el('div', { class: 'raio-avside-item', title: `${a.name} (${a.assetType?.name || ''})` },
        el('a', { href: `https://www.roblox.com/catalog/${a.id}`, target: '_blank' }, pics[a.id] ? el('img', { src: pics[a.id], alt: '' }) : el('span', { class: 'raio-small' }, a.name)),
        el('button', { class: 'raio-avside-x', type: 'button', title: 'Take off', onclick: save(async () => {
          // Read what's worn right now (the editor may have changed it since this page opened)
          const now = await getAvatar().catch(() => av);
          const keep = (now.assets || []).filter((x) => x.id !== a.id);
          await wear(keep); Object.assign(av, now, { assets: keep }); drawWearing(); status.textContent = `Took off ${a.name}.`; redrawPreview(column);
        }) }, '✕'))),
        el('a', { class: 'raio-avside-item raio-avside-add', href: 'https://www.roblox.com/catalog', title: 'Find more items' }, '+'));
    }

    // R6 / R15
    const typeRow = el('span', { class: 'raio-avside-type' }, ...['R6', 'R15'].map((t) => btn(t, save(async () => {
      await RAIO.post(`${AV}/v1/avatar/set-player-avatar-type`, { playerAvatarType: t }); av.playerAvatarType = t;
      typeRow.querySelectorAll('button').forEach((b) => b.classList.toggle('raio-btn-on', b.textContent === t));
      status.textContent = 'Avatar type set to ' + t; redrawPreview(column);
    }), 'raio-btn-ghost raio-btn-xs')));
    typeRow.querySelectorAll('button').forEach((b) => b.classList.toggle('raio-btn-on', b.textContent === av.playerAvatarType));

    // Body figure (click to open skin tone by body part)
    const parts = { headColor3: [20, 2, 20, 18], torsoColor3: [14, 22, 32, 30], leftArmColor3: [2, 22, 11, 30], rightArmColor3: [47, 22, 11, 30], leftLegColor3: [14, 54, 15, 32], rightLegColor3: [31, 54, 15, 32] };
    const figure = el('button', { class: 'raio-avside-figure', type: 'button', title: 'Change skin tone' });
    const drawFigure = () => figure.replaceChildren(...Object.entries(parts).map(([k, [x, y, w, h]]) =>
      el('i', { style: { left: x + 'px', top: y + 'px', width: w + 'px', height: h + 'px', background: '#' + String(av.bodyColor3s?.[k] || 'A3A2A5').replace('#', '') } })));
    figure.onclick = () => skinDialog();
    function skinDialog() {
      const pick = el('div', { class: 'raio-skin-parts' });
      let target = 'all';
      const opts = [['all', 'All'], ...BODY];
      opts.forEach(([k, label]) => pick.append(el('label', {}, el('input', { type: 'radio', name: 'raio-part', value: k, checked: k === 'all', onchange: () => { target = k; } }), ' ' + label)));
      const pending = { ...av.bodyColor3s };
      const prev = el('button', { class: 'raio-avside-figure raio-skin-preview', type: 'button' });
      const drawPrev = () => prev.replaceChildren(...Object.entries(parts).map(([k, [x, y, w, h]]) => el('i', { style: { left: x + 'px', top: y + 'px', width: w + 'px', height: h + 'px', background: '#' + String(pending[k] || 'A3A2A5').replace('#', '') } })));
      const setColor = (hex) => { hex = hex.replace('#', '').toUpperCase(); for (const [k] of BODY) if (target === 'all' || target === k) pending[k] = hex; drawPrev(); custom.value = '#' + hex; };
      const palette = el('div', { class: 'raio-skin-palette' }, ...(rules.bodyColorsPalette || []).map((c) => el('button', { type: 'button', title: c.name, style: { background: c.hexColor }, onclick: () => setColor(c.hexColor) })));
      const custom = el('input', { type: 'color', class: 'raio-skin-custom', value: '#' + String(pending.headColor3 || 'A3A2A5').replace('#', '').slice(0, 6), oninput: (e) => setColor(e.target.value) });
      drawPrev();
      const m = RAIO.modal('Skin tone by body part', el('div', { class: 'raio-skin' },
        el('div', { class: 'raio-skin-left' }, pick, prev),
        el('div', { class: 'raio-skin-right' }, palette,
          el('div', { class: 'raio-row' }, el('span', { class: 'raio-small raio-muted' }, 'or any color:'), custom),
          el('div', { class: 'raio-row' }, btn('Done', save(async () => {
            await RAIO.post(`${AV}/v2/avatar/set-body-colors`, Object.fromEntries(BODY.map(([k]) => [k, String(pending[k]).replace('#', '')])));
            av.bodyColor3s = pending; drawFigure(); m.remove(); status.textContent = 'Skin tone saved.'; redrawPreview(column);
          }), 'raio-btn-xs'), btn('Cancel', () => m.remove())))));
      m.querySelector('.raio-modal-box').classList.add('raio-skin-box');
    }

    // Scales: triangle = body type (down) x proportion (across), square = width (across) x height (up), slider = head
    const sc = rules.scales;
    const cur = { ...av.scales };
    let scaleTimer;
    const pushScales = () => {
      clearTimeout(scaleTimer);
      scaleTimer = setTimeout(save(async () => {
        await RAIO.post(`${AV}/v1/avatar/set-scales`, cur); av.scales = { ...cur };
        status.textContent = `Scales: height ${Math.round(cur.height * 100)}% · width ${Math.round(cur.width * 100)}% · head ${Math.round(cur.head * 100)}% · body type ${Math.round(cur.bodyType * 100)}% · proportion ${Math.round(cur.proportion * 100)}%`;
        redrawPreview(column);
      }), 500);
    };
    const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
    const norm = (k, v) => (v - sc[k].min) / (sc[k].max - sc[k].min);
    const denorm = (k, f) => Number((Math.round((sc[k].min + clamp(f, 0, 1) * (sc[k].max - sc[k].min)) / sc[k].increment) * sc[k].increment).toFixed(2));
    function pad(cls, place, onMove) {
      const dot = el('i', { class: 'raio-pad-dot' });
      const p = el('div', { class: 'raio-pad ' + cls }, dot);
      const move = (e) => {
        const r = p.getBoundingClientRect();
        const fx = clamp((e.clientX - r.left) / r.width, 0, 1), fy = clamp((e.clientY - r.top) / r.height, 0, 1);
        onMove(fx, fy); place(dot);
      };
      p.addEventListener('pointerdown', (e) => { p.setPointerCapture(e.pointerId); move(e); p.onpointermove = move; });
      p.addEventListener('pointerup', () => { p.onpointermove = null; pushScales(); });
      requestAnimationFrame(() => place(dot));
      return p;
    }
    // triangle: top edge is proportion 0..1 at body type 0; the bottom tip is body type 100%
    const tri = pad('raio-pad-tri', (dot) => {
      const bt = norm('bodyType', cur.bodyType), pr = norm('proportion', cur.proportion);
      const half = (1 - bt) / 2;
      dot.style.left = (50 + (pr - 0.5) * 2 * half * 100) + '%'; dot.style.top = (bt * 100) + '%';
    }, (fx, fy) => {
      cur.bodyType = denorm('bodyType', fy);
      const half = (1 - fy) / 2;
      cur.proportion = denorm('proportion', half > 0.01 ? (fx - 0.5) / (2 * half) + 0.5 : 0.5);
    });
    const sq = pad('raio-pad-sq', (dot) => { dot.style.left = norm('width', cur.width) * 100 + '%'; dot.style.top = (1 - norm('height', cur.height)) * 100 + '%'; },
      (fx, fy) => { cur.width = denorm('width', fx); cur.height = denorm('height', 1 - fy); });
    const head = el('input', { type: 'range', class: 'raio-head-range', min: sc.head.min, max: sc.head.max, step: sc.head.increment, value: cur.head, title: 'Head size',
      oninput: (e) => { cur.head = Number(e.target.value); }, onchange: pushScales });

    drawFigure(); drawWearing();
    box.append(cost,
      el('div', { class: 'raio-avside-h' }, el('b', {}, 'Currently wearing'), redrawBtn),
      el('div', { class: 'raio-small raio-muted' }, 'Hover an item and click ✕ to take it off.'), grid,
      el('div', { class: 'raio-avside-h' }, el('b', {}, 'Body'), typeRow),
      el('div', { class: 'raio-avside-body' },
        el('div', { class: 'raio-avside-col' }, figure, el('small', {}, 'Skin')),
        el('div', { class: 'raio-avside-col' }, tri, el('small', {}, 'Body type & proportion')),
        el('div', { class: 'raio-avside-col' }, sq, el('small', {}, 'Height & width'))),
      el('label', { class: 'raio-avside-head' }, el('small', {}, 'Head size'), head));
    return box;
  }

  // Finds the left column that holds Roblox's avatar preview (it contains the Redraw link)
  // Finds the left column that holds Roblox's avatar preview (it contains the Redraw link).
  // Only a visible preview on the left side counts: Roblox's new editor renders hidden placeholders
  // and outfit previews elsewhere on the page while it loads.
  function findPreviewColumn() {
    const vw = innerWidth || document.documentElement.clientWidth;
    const shown = (n) => { const r = n.getBoundingClientRect(); return r.width > 0 && r.height > 0 && r.left < vw * 0.45 ? r : null; };
    const big = [...document.querySelectorAll('#avatar-web-gl, .avatar-back, [class*="avatar-preview" i], [class*="avatarPreview"], .thumbnail-2d-container img, canvas')]
      .filter((n) => !n.closest('.raio-avatar, .raio-av-search, .raio-stackbar'))
      .map((n) => [n, shown(n)]).filter(([, r]) => r && r.width >= 150 && r.height >= 150)
      .sort((x, y) => x[1].top - y[1].top || x[1].left - y[1].left);
    const link = [...document.querySelectorAll('a, button, span')].find((n) => /^\s*Redraw\s*$/i.test(n.textContent) && shown(n));
    const start = big[0]?.[0] || link;
    if (!start) return null;
    // climb to the element that is roughly as wide as the avatar preview column
    let n = start;
    while (n.parentElement && n.parentElement !== document.body) {
      const r = n.parentElement.getBoundingClientRect();
      if (r.width >= 460 || r.left > vw * 0.45) break;
      n = n.parentElement;
    }
    return n;
  }
  async function previewColumn() {
    for (let i = 0; i < 40; i++) {
      const col = findPreviewColumn();
      if (col) return col;
      await new Promise((r) => setTimeout(r, 500));
    }
    return null;
  }
  // Roblox's editor can re-render after the panel is placed: for 30 s, put the panel back under the preview
  // if it was removed or ended up away from the left column.
  function keepPlaced(panel, host) {
    let n = 0;
    const t = setInterval(() => {
      if (++n > 20 || !/^\/my\/avatar/i.test(location.pathname)) return clearInterval(t);
      const r = panel.getBoundingClientRect();
      const wrong = !panel.isConnected || r.width === 0 || r.left > (innerWidth || 1200) * 0.45;
      if (!wrong) return;
      const col = findPreviewColumn();
      if (col && !col.contains(panel)) col.append(panel);
      else if (!panel.isConnected) host.prepend(panel);
    }, 1500);
  }

  // ---------- search bar on the avatar page ----------
  // Filters the item cards on screen as you type, and searches everything you own that can be worn.
  const WEARABLE = ['Hat', 'HairAccessory', 'FaceAccessory', 'NeckAccessory', 'ShoulderAccessory', 'FrontAccessory', 'BackAccessory', 'WaistAccessory',
    'TShirtAccessory', 'ShirtAccessory', 'PantsAccessory', 'JacketAccessory', 'SweaterAccessory', 'ShortsAccessory', 'LeftShoeAccessory', 'RightShoeAccessory',
    'DressSkirtAccessory', 'EyebrowAccessory', 'EyelashAccessory', 'Shirt', 'Pants', 'TShirt', 'Face', 'Gear', 'DynamicHead', 'Head', 'EmoteAnimation',
    'FaceMakeup', 'LipMakeup', 'EyeMakeup', 'Torso', 'RightArm', 'LeftArm', 'LeftLeg', 'RightLeg'];
  let owned = null;
  let ownedPartial = false;
  async function ownedItems(me, onProgress) {
    if (owned) return owned;
    // The inventory API takes a comma list of types: 2 paged requests instead of one per type (which drew 429s)
    const items = [];
    let failed = false;
    const half = Math.ceil(WEARABLE.length / 2);
    for (const group of [WEARABLE.slice(0, half), WEARABLE.slice(half)]) {
      let cursor = '';
      for (let i = 0; i < 200; i++) {
        let j = null;
        for (let tries = 0; tries < 3 && !j; tries++) {
          try { j = await RAIO.fetchJson(`https://inventory.roblox.com/v2/users/${me}/inventory?assetTypes=${group.join(',')}&limit=100&sortOrder=Desc${cursor ? '&cursor=' + encodeURIComponent(cursor) : ''}`, { cache: false }); }
          catch { await new Promise((r) => setTimeout(r, 1500 * (tries + 1))); }
        }
        if (!j) { failed = true; break; }
        items.push(...j.data.map((d) => ({ id: d.assetId, name: d.name, type: d.assetType, got: Date.parse(d.created) || 0 })));
        onProgress?.(items.length);
        if (!(cursor = j.nextPageCursor)) break;
      }
    }
    ownedPartial = failed;
    if (failed) return items; // not cached: the next search tries again
    return (owned = items);
  }
  // ---- what an item is made of (glow / effects) and who made it ----
  // Item types whose files can hold emissive maps, neon parts or effects
  const TRAIT_TYPES = new Set(['Hat', 'HairAccessory', 'FaceAccessory', 'NeckAccessory', 'ShoulderAccessory', 'FrontAccessory', 'BackAccessory', 'WaistAccessory',
    'TShirtAccessory', 'ShirtAccessory', 'PantsAccessory', 'JacketAccessory', 'SweaterAccessory', 'ShortsAccessory', 'LeftShoeAccessory', 'RightShoeAccessory',
    'DressSkirtAccessory', 'EyebrowAccessory', 'EyelashAccessory', 'Gear', 'DynamicHead', 'Head', 'Torso', 'RightArm', 'LeftArm', 'LeftLeg', 'RightLeg']);
  const ROBLOX_USER = 1;
  let traitCache = null; // id -> { e, n, f } (saved, so every item file is only read once)
  async function traitsFor(items, onProgress, stillWanted) {
    if (!traitCache) traitCache = await RAIO.local.get('assetTraits', {});
    const todo = items.filter((i) => !traitCache[i.id]);
    let done = items.length - todo.length, dirty = 0, skipped = 0;
    const retries = {};
    onProgress?.(done, items.length);
    for (let i = 0; i < todo.length && stillWanted(); i += 50) {
      const chunk = todo.slice(i, i + 50);
      let locs = {};
      try {
        const r = await fetch('https://assetdelivery.roblox.com/v2/assets/batch', {
          method: 'POST', credentials: 'include',
          headers: { 'Content-Type': 'application/json', Accept: 'application/json', 'Roblox-Place-Id': '0' },
          body: JSON.stringify(chunk.map((c) => ({ assetId: c.id, requestId: String(c.id) })))
        });
        if (r.status === 429) {
          retries[i] = (retries[i] || 0) + 1;
          if (retries[i] <= 3) { await new Promise((s) => setTimeout(s, 3000 * retries[i])); i -= 50; continue; }
          skipped += chunk.length; continue; // gave up on this batch for now; not remembered, so a later search retries
        }
        if (r.ok) for (const x of await r.json()) if (x.locations?.[0]?.location) locs[x.requestId] = x.locations[0].location;
      } catch {}
      await Promise.all(chunk.map(async (c) => {
        try {
          const url = locs[c.id] || (await RAIO.api.assetLocation(c.id)).url;
          const t = RAIO.modelTraits(await RAIO.fetchBytes(url));
          traitCache[c.id] = { e: t.emissive ? 1 : 0, n: t.neon ? 1 : 0, f: t.fx.join(',') };
          dirty++;
        } catch { /* unreadable this time: try again next search */ }
        onProgress?.(++done, items.length);
      }));
      if (dirty >= 50) { dirty = 0; await RAIO.local.set('assetTraits', traitCache); }
    }
    if (dirty) await RAIO.local.set('assetTraits', traitCache);
    traitsFor.skipped = skipped; // how many could not be checked this time (Roblox said slow down)
    return traitCache;
  }
  // Catalog facts per item: creator, favorites, price, release date (for the Made by filter and sorting)
  const detailCache = {}; // id -> { cName, cId, cType, fav, price, made }
  async function detailsFor(items, onProgress, stillWanted = () => true) {
    const todo = items.filter((i) => !detailCache[i.id]);
    for (let i = 0; i < todo.length && stillWanted(); i += 100) {
      onProgress?.(i, todo.length);
      try {
        const j = await RAIO.post('https://catalog.roblox.com/v1/catalog/items/details', { items: todo.slice(i, i + 100).map((x) => ({ itemType: 'Asset', id: x.id })) });
        for (const d of j.data || []) detailCache[d.id] = {
          cName: d.creatorName || '', cId: d.creatorTargetId, cType: d.creatorType, fav: d.favoriteCount || 0,
          price: d.lowestResalePrice > 0 ? d.lowestResalePrice : d.lowestPrice > 0 ? d.lowestPrice : d.price || 0,
          made: Date.parse(d.itemCreatedUtc) || 0, type: d.assetType
        };
      } catch {}
    }
    return detailCache;
  }
  let roliItems = null;
  async function rolimons() {
    if (!roliItems) { const r = await RAIO.bg({ type: 'rolimons:all' }); roliItems = r?.ok ? r.items : {}; }
    return roliItems;
  }
  const FX_LABEL = { ParticleEmitter: 'particles', Fire: 'fire', Smoke: 'smoke', Sparkles: 'sparkles', Beam: 'beam', Trail: 'trail', PointLight: 'light', SpotLight: 'light', SurfaceLight: 'light' };

  // Where to put bars above the item list. The old editor has a breadcrumb with a class name; Roblox's new
  // editor uses generated class names, so there we find the item grid itself: the element on the right of
  // the preview whose children are many item tiles (a picture and a name each).
  let gridMemo = null, gridAt = 0;
  function findItemGrid() {
    if (gridMemo?.isConnected && Date.now() - gridAt < 2000) return gridMemo;
    gridAt = Date.now();
    return (gridMemo = scanItemGrid());
  }
  function scanItemGrid() {
    const vw = innerWidth || 1200;
    let best = null, bestN = 0;
    for (const n of document.querySelectorAll('ul, ol, div')) {
      const k = n.children.length;
      if (k < 6 || k <= bestN || n.closest('.raio-avatar, .raio-av-search, .raio-stackbar, .raio-panel')) continue;
      const r = n.getBoundingClientRect();
      if (r.width < 300 || r.left < vw * 0.2) continue;
      let tiles = 0;
      for (const c of n.children) if (c.querySelector('img') && c.textContent.trim().length > 1) tiles++;
      if (tiles >= 6 && tiles >= k * 0.6) { best = n; bestN = k; }
    }
    return best;
  }
  const visible = (n) => { const r = n?.getBoundingClientRect(); return !!r && r.width > 0 && r.height > 0 && n.offsetParent !== null; };
  function editorAnchor() {
    // Old editor (its app has an id): right under the breadcrumb. The new editor: right above the item grid.
    const old = document.querySelector('#avatar-web-app') && document.querySelector('#avatar-web-app .breadcrumb-container, #avatar-web-app [class*="breadcrumb" i], .avatar-editor-header, #avatar-web-app h1');
    if (old && visible(old)) return (bar) => old.after(bar);
    const grid = findItemGrid();
    if (grid) return (bar) => grid.before(bar);
    return null;
  }
  async function placeAboveItems(bar, timeout = 20000) {
    for (let t = 0; t < timeout; t += 500) {
      const put = editorAnchor();
      if (put) { put(bar); return true; }
      await new Promise((r) => setTimeout(r, 500));
    }
    // Last resort: inside the Avatar Editor+ panel, so the tools are never missing
    const panel = document.querySelector('.raio-avatar .raio-panel-body');
    if (panel) { panel.prepend(bar); return true; }
    return false;
  }

  const FUNNEL = '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 5h18l-7 8v5l-4 2v-7z"/></svg>';
  const GROUPS = [['', 'All types'], ['Hat', 'Hats'], ['HairAccessory', 'Hair'], ['FaceAccessory', 'Face'], ['NeckAccessory', 'Neck'],
    ['ShoulderAccessory', 'Shoulder'], ['FrontAccessory', 'Front'], ['BackAccessory', 'Back'], ['WaistAccessory', 'Waist'], ['Gear', 'Gear'],
    ['TShirtAccessory,ShirtAccessory,PantsAccessory,JacketAccessory,SweaterAccessory,ShortsAccessory,LeftShoeAccessory,RightShoeAccessory,DressSkirtAccessory', 'Layered clothing'],
    ['Shirt,Pants,TShirt', 'Classic clothing'], ['DynamicHead,Head,Face,EyebrowAccessory,EyelashAccessory', 'Heads & faces'],
    ['Torso,RightArm,LeftArm,LeftLeg,RightLeg', 'Body parts'], ['EmoteAnimation', 'Emotes'], ['FaceMakeup,LipMakeup,EyeMakeup', 'Makeup']];
  const SORTS = [['', 'Best match'], ['fav', 'Most favorited'], ['recent', 'Most recent (newest in your inventory)'], ['high', 'Robux worth: high to low'], ['low', 'Robux worth: low to high']];

  async function avatarSearch() {
    if (document.querySelector('.raio-av-search') || avatarSearch.busy) return;
    avatarSearch.busy = true;
    try { await avatarSearchNow(); } finally { avatarSearch.busy = false; }
  }
  async function avatarSearchNow() {
    const me = await RAIO.myUserIdAsync();
    if (!me || document.querySelector('.raio-av-search') || !/^\/my\/avatar/i.test(location.pathname)) return;
    const input = el('input', { class: 'raio-input', placeholder: 'Search your items' });
    const info = el('span', { class: 'raio-small raio-muted' });
    const results = el('div', { class: 'raio-av-results' });
    const more = el('button', { type: 'button', class: 'raio-btn raio-btn-xs raio-av-more', hidden: true }, 'Show more');
    const f = { emissive: false, fx: false, me: false, roblox: false, who: '', kind: '', sort: '' };
    // ---- the Filter button and its panel ----
    const icon = el('span', { class: 'raio-av-funnel' }); icon.innerHTML = FUNNEL;
    const badge = el('span', { class: 'raio-av-badge', hidden: true });
    const fbtn = el('button', { type: 'button', class: 'raio-av-filterbtn', title: 'Filter and sort your items', 'aria-expanded': 'false' }, icon, 'Filter', badge);
    const toggle = (key, label, tip) => {
      const b = el('button', { type: 'button', class: 'raio-chip', title: tip, 'aria-pressed': 'false' }, label);
      b.onclick = () => {
        f[key] = !f[key];
        if (key === 'me' && f.me) f.roblox = false;
        if (key === 'roblox' && f.roblox) f.me = false;
        sync(); go();
      };
      b.dataset.key = key;
      return b;
    };
    const who = el('input', { class: 'raio-input', placeholder: 'Creator name' });
    const kind = el('select', { class: 'raio-input' }, ...GROUPS.map(([v, l]) => el('option', { value: v }, l)));
    const sort = el('select', { class: 'raio-input' }, ...SORTS.map(([v, l]) => el('option', { value: v }, l)));
    const clear = el('button', { type: 'button', class: 'raio-btn raio-btn-xs' }, 'Clear all');
    const sec = (title, ...kids) => el('div', { class: 'raio-av-fsec' }, el('div', { class: 'raio-av-fh' }, title), el('div', { class: 'raio-row' }, ...kids));
    const panel = el('div', { class: 'raio-av-filters', hidden: true },
      sec('Show only', toggle('emissive', 'Emissive', 'Items that glow: emissive maps or Neon parts. Reads each item file once, then remembers.'),
        toggle('fx', 'Particles & FX', 'Items with effects: particles, fire, smoke, sparkles, beams, trails or lights.')),
      sec('Made by', toggle('me', 'Me', 'Items you created yourself'), toggle('roblox', 'Roblox', 'Items made by the Roblox account'), who),
      sec('Type', kind),
      sec('Sort by', sort),
      el('div', { class: 'raio-row raio-av-ffoot' }, clear));
    const sync = () => {
      panel.querySelectorAll('.raio-chip').forEach((b) => { const on = !!f[b.dataset.key]; b.classList.toggle('raio-chip-on', on); b.setAttribute('aria-pressed', String(on)); });
      const n = [f.emissive, f.fx, f.me, f.roblox, !!f.who, !!f.kind, !!f.sort].filter(Boolean).length;
      badge.hidden = !n; badge.textContent = n;
      fbtn.classList.toggle('raio-av-filterbtn-on', n > 0);
    };
    const open = (v) => {
      panel.hidden = !v; fbtn.setAttribute('aria-expanded', String(v));
      if (v) { panel.classList.remove('raio-av-right'); if (panel.getBoundingClientRect().right > (innerWidth || 1200) - 8) panel.classList.add('raio-av-right'); }
    };
    fbtn.onclick = (e) => { e.stopPropagation(); open(panel.hidden); };
    document.addEventListener('click', (e) => { if (!panel.hidden && !panel.contains(e.target) && e.target !== fbtn) open(false); }, true);
    who.addEventListener('input', () => { f.who = who.value.trim().toLowerCase(); sync(); go(); });
    kind.addEventListener('change', () => { f.kind = kind.value; sync(); go(); });
    sort.addEventListener('change', () => { f.sort = sort.value; sync(); go(); });
    clear.onclick = () => { Object.assign(f, { emissive: false, fx: false, me: false, roblox: false, who: '', kind: '', sort: '' }); who.value = ''; kind.value = ''; sort.value = ''; sync(); go(); };

    const bar = el('div', { class: 'raio-av-search' },
      el('div', { class: 'raio-row raio-av-top' }, input, el('div', { class: 'raio-av-fwrap' }, fbtn, panel), info), results, more);
    if (document.querySelector('.raio-av-search') || !(await placeAboveItems(bar))) return;
    // Roblox's new editor redraws its page after loading (and when you switch tabs), which can throw our bar
    // away: put it back above the items whenever it goes missing or hidden.
    const keep = setInterval(() => {
      if (!/^\/my\/avatar/i.test(location.pathname)) { clearInterval(keep); bar.remove(); return; }
      if (bar.isConnected && visible(bar)) return;
      const put = editorAnchor();
      if (put) put(bar);
    }, 1000);
    let t, run = 0, shown = 60, lastHits = [];
    const filterCards = (q) => {
      // On-screen cards: anything in the editor grid that has the name typed
      const grid = document.querySelector('#avatar-web-app [class*="item-card"], .avatar-editor-container [class*="item-card"]') ? null : findItemGrid();
      const cards = grid ? [...grid.children] : document.querySelectorAll('#avatar-web-app [class*="item-card"], .avatar-editor-container [class*="item-card"]');
      cards.forEach((c) => {
        if (c.closest('.raio-av-search')) return;
        const card = grid ? c : c.closest('li') || c;
        card.style.display = !q || card.textContent.toLowerCase().includes(q) ? '' : 'none';
      });
    };
    const go = () => { clearTimeout(t); t = setTimeout(search, 300); };
    input.addEventListener('input', go);
    more.onclick = () => { shown += 60; draw(); };
    let ctx = {};
    async function search() {
      const q = input.value.trim().toLowerCase();
      const filtering = f.emissive || f.fx || f.me || f.roblox || !!f.who || !!f.kind || !!f.sort;
      const my = ++run;
      const live = () => my === run;
      filterCards(q);
      if (q.length < 2 && !filtering) { results.replaceChildren(); more.hidden = true; info.textContent = ''; return; }
      info.textContent = owned ? '' : 'Loading your items…';
      const all = await ownedItems(me, (n) => { if (live()) info.textContent = `Loading your items… ${n}`; });
      if (!live()) return;
      let hits = q.length >= 2 ? all.filter((i) => i.name.toLowerCase().includes(q)) : all.slice();
      if (f.kind) { const k = new Set(f.kind.split(',')); hits = hits.filter((i) => k.has(i.type)); }
      let traits = {};
      if (f.emissive || f.fx) {
        hits = hits.filter((i) => TRAIT_TYPES.has(i.type));
        traits = await traitsFor(hits, (d, n) => { if (live() && d < n) info.textContent = `Checking item files ${d} / ${n} (only the first time)…`; }, live);
        if (!live()) return;
        hits = hits.filter((i) => { const x = traits[i.id]; return x && (!f.emissive || x.e || x.n) && (!f.fx || !!x.f); });
      }
      const needDetails = f.me || f.roblox || f.who || f.sort === 'fav' || f.sort === 'high' || f.sort === 'low';
      let det = {};
      if (needDetails) {
        det = await detailsFor(hits, (d, n) => { if (live()) info.textContent = `Getting item details ${d} / ${n}…`; }, live);
        if (!live()) return;
        hits = hits.filter((i) => {
          const c = det[i.id];
          if (f.me && !(c && c.cType === 'User' && String(c.cId) === String(me))) return false;
          if (f.roblox && !(c && c.cType === 'User' && c.cId === ROBLOX_USER)) return false;
          return !f.who || (c && c.cName.toLowerCase().includes(f.who));
        });
      }
      let roli = {};
      if (f.sort === 'high' || f.sort === 'low') roli = await rolimons().catch(() => ({}));
      if (!live()) return;
      const worth = (i) => { const r = roli[i.id]; if (r) return r[3] > 0 ? r[3] : r[2]; return det[i.id]?.price || 0; };
      if (f.sort === 'fav') hits.sort((a, b) => (det[b.id]?.fav || 0) - (det[a.id]?.fav || 0));
      else if (f.sort === 'recent') hits.sort((a, b) => (b.got || 0) - (a.got || 0));
      else if (f.sort === 'high') hits.sort((a, b) => worth(b) - worth(a));
      else if (f.sort === 'low') hits.sort((a, b) => (worth(a) || Infinity) - (worth(b) || Infinity)); // no price yet: last
      ctx = { traits, det, worth, total: all.length, skipped: f.emissive || f.fx ? traitsFor.skipped || 0 : 0 };
      lastHits = hits; shown = 60;
      await draw(live);
    }
    async function draw(live = () => true) {
      const page = lastHits.slice(0, shown);
      const total = lastHits.length;
      const notes = [];
      if (ownedPartial) notes.push('some of your items could not be loaded, search again to retry');
      if (ctx.skipped) notes.push(`${RAIO.fmt(ctx.skipped)} item files could not be checked yet (Roblox asked to slow down), search again in a minute`);
      info.textContent = `${total ? RAIO.fmt(total) : 'No'} match${total === 1 ? '' : 'es'} in ${RAIO.fmt(ctx.total || 0)} items` + (notes.length ? ' · ' + notes.join(' · ') : '');
      const pics = await RAIO.api.thumbnails(page.map((h) => h.id)).catch(() => ({}));
      if (!live()) return;
      more.hidden = total <= shown;
      results.replaceChildren(...page.map((h) => {
        const x = ctx.traits[h.id] || traitCache?.[h.id];
        const c = ctx.det[h.id] || detailCache[h.id];
        const tags = [];
        if (x?.e) tags.push('glow');
        else if (x?.n) tags.push('neon');
        if (x?.f) tags.push([...new Set(x.f.split(',').map((k) => FX_LABEL[k] || k))].join(', '));
        if (c?.cType === 'User' && c.cId === ROBLOX_USER) tags.push('Roblox');
        else if (c?.cName && (f.who || f.me)) tags.push('by ' + c.cName);
        if (f.sort === 'fav' && c) tags.push(RAIO.fmt(c.fav) + ' favorites');
        if ((f.sort === 'high' || f.sort === 'low') && ctx.worth(h)) tags.push('R$ ' + RAIO.fmt(ctx.worth(h)));
        if (f.sort === 'recent' && h.got) tags.push(new Date(h.got).toLocaleDateString());
        return el('div', { class: 'raio-av-hit', title: h.name + (c?.cName ? ' · by ' + c.cName : '') },
          pics[h.id] ? el('img', { src: pics[h.id], alt: '' }) : el('div', { class: 'raio-av-noimg' }),
          el('span', {}, h.name),
          tags.length ? el('span', { class: 'raio-av-tags' }, tags.join(' · ')) : null,
          el('div', { class: 'raio-row' },
            btn('Wear', async () => {
              if (RAIO.tryon?.stackWear) { try { RAIO.toast(await RAIO.tryon.stackWear(h.id)); } catch (e) { RAIO.toast('Failed: ' + e.message); } return; }
              const av = await getAvatar(); const bad = await wear([...av.assets, { id: h.id }]);
              RAIO.toast(bad.includes(h.id) ? 'Roblox refused that item.' : 'Wearing ' + h.name);
            }, 'raio-btn-xs'),
            el('a', { class: 'raio-small', href: `https://www.roblox.com/catalog/${h.id}`, target: '_blank' }, 'Page')));
      }));
    }
  }

  async function onAvatarPage() {
    if (RAIO.on('avatarSearch')) avatarSearch(); // works with or without the Avatar Editor+ panel
    if (!RAIO.on('avatarEditorPlus') || document.querySelector('.raio-avatar')) return;
    const host = await RAIO.waitFor('#avatar-web-app, .avatar-editor-container, #content, main');
    if (!host || document.querySelector('.raio-avatar')) return;
    const status = el('div', { class: 'raio-small raio-muted' });
    const body = el('div', { class: 'raio-panel-body' }, 'Loading your avatar…');
    const panel = el('div', { class: 'raio-panel raio-avatar raio-avatar-compact' },
      el('div', { class: 'raio-panel-head' }, el('span', { class: 'raio-logo' }, '◆'), 'Avatar Editor+'), body);
    // Sit in the left column under Roblox's avatar preview (below "Avatar isn't loading correctly? Redraw")
    const column = await previewColumn();
    if (column) column.append(panel); else host.prepend(panel);
    keepPlaced(panel, host);
    let av, rules;
    try { [av, rules] = await Promise.all([getAvatar(), RAIO.fetchJson(`${AV}/v1/avatar-rules`)]); } catch (e) {
      body.textContent = 'Sign in to Roblox to use Avatar Editor+. (' + e.message + ')'; return;
    }
    const safely = (fn) => async (...a) => { try { await fn(...a); } catch (e) { status.textContent = 'Failed: ' + e.message; } };
    // Collapsible sections keep the panel small
    const sec = (title, ...kids) => el('details', { class: 'raio-av-sec' }, el('summary', {}, title), ...kids);

    // R6 / R15
    const type = el('div', { class: 'raio-row' }, ...['R6', 'R15'].map((t) => btn(t, safely(async () => {
      await RAIO.post(`${AV}/v1/avatar/set-player-avatar-type`, { playerAvatarType: t }); av.playerAvatarType = t; await redraw();
      type.querySelectorAll('button').forEach((b) => b.classList.toggle('raio-btn-on', b.textContent === t));
      status.textContent = 'Avatar type set to ' + t;
    }))));
    type.querySelectorAll('button').forEach((b) => b.classList.toggle('raio-btn-on', b.textContent === av.playerAvatarType));

    // Custom hex body colors
    const colors = {};
    const colorRow = el('div', { class: 'raio-row' }, ...BODY.map(([k, label]) => {
      const inp = el('input', { type: 'color', value: '#' + (av.bodyColor3s?.[k] || 'a3a2a5').replace('#', '').slice(0, 6) });
      colors[k] = inp;
      return el('label', { class: 'raio-small' }, inp, ' ' + label);
    }),
    btn('All same as head', () => { for (const [k] of BODY) colors[k].value = colors.headColor3.value; }),
    btn('Apply colors', async () => {
      const body3 = Object.fromEntries(BODY.map(([k]) => [k, colors[k].value.slice(1).toUpperCase()]));
      try { await RAIO.post(`${AV}/v2/avatar/set-body-colors`, body3); await redraw(); status.textContent = 'Body colors saved.'; } catch (e) { status.textContent = 'Could not set colors: ' + e.message; }
    }, 'raio-btn-xs'));

    // Scales (within Roblox's own limits from avatar-rules)
    const scaleInputs = {};
    const scaleRow = el('div', { class: 'raio-row' }, ...Object.entries(rules.scales).map(([k, r]) => {
      const out = el('span', { class: 'raio-small' });
      const inp = el('input', { type: 'range', min: r.min, max: r.max, step: r.increment, value: av.scales?.[k] ?? r.min });
      const sync = () => { out.textContent = `${k} ${Math.round(inp.value * 100)}%`; };
      inp.addEventListener('input', sync); sync();
      scaleInputs[k] = inp;
      return el('label', { class: 'raio-scale' }, out, inp);
    }), btn('Apply scales', async () => {
      const scales = { ...av.scales, ...Object.fromEntries(Object.entries(scaleInputs).map(([k, i]) => [k, Number(i.value)])) };
      try { await RAIO.post(`${AV}/v1/avatar/set-scales`, scales); av.scales = scales; await redraw(); status.textContent = 'Scales saved.'; } catch (e) { status.textContent = 'Could not set scales: ' + e.message; }
    }, 'raio-btn-xs'));

    // Wear by ID / unequip all / copy someone's look
    const idInput = el('input', { class: 'raio-input', placeholder: 'Asset ID or catalog link' });
    const userInput = el('input', { class: 'raio-input', placeholder: 'User ID or profile link' });
    const num = (s) => Number(String(s).match(/\d+/)?.[0]);
    const quick = el('div', { class: 'raio-row' },
      idInput, btn('Wear', safely(async () => {
        const id = num(idInput.value); if (!id) return;
        av = await getAvatar();
        const bad = await wear([...av.assets, { id }]);
        await redraw();
        status.textContent = bad.includes(id) ? 'Roblox refused that item (not owned, or it would go over the limit for that type).' : 'Item equipped. Reload to see it.';
      }), 'raio-btn-xs'),
      btn('Unequip all', safely(async () => {
        av = await getAvatar();
        await wear(av.assets.filter((a) => !REMOVABLE.has(a.assetType?.id)));
        await redraw(); status.textContent = 'Removed accessories, clothing and gear.';
      })),
      userInput, btn('Copy their look', async () => {
        const uid = num(userInput.value); if (!uid) return;
        try {
          const other = await RAIO.fetchJson(`${AV}/v1/users/${uid}/avatar`);
          await applyLook({ playerAvatarType: other.playerAvatarType, scales: other.scales, bodyColors: other.bodyColors, assets: other.assets.map((a) => ({ id: a.id })) }, status);
        } catch (e) { status.textContent = 'Could not copy: ' + e.message; }
      }));

    // Which items of a saved outfit do you own? (Wear skips the ones you don't)
    async function ownedCheck(o) {
      const me = RAIO.myUserId();
      const ids = [...new Set(o.look.assets.map((a) => a.id))];
      const body = el('div', { class: 'raio-col' }, el('div', { class: 'raio-muted' }, `Checking ${ids.length} items…`));
      RAIO.modal('Owned items: ' + o.name, body);
      const owned = new Set(), missing = [];
      for (const id of ids) {
        try { (await RAIO.fetchJson(`https://inventory.roblox.com/v1/users/${me}/items/Asset/${id}/is-owned`)) === true ? owned.add(id) : missing.push(id); } catch { missing.push(id); }
      }
      let names = {};
      try { names = Object.fromEntries(((await RAIO.post('https://catalog.roblox.com/v1/catalog/items/details', { items: missing.map((id) => ({ itemType: 'Asset', id })) })).data || []).map((x) => [x.id, x])); } catch {}
      body.replaceChildren(el('b', {}, `You own ${owned.size} of ${ids.length} items.`),
        missing.length ? el('div', { class: 'raio-muted' }, 'Wear puts on the ones you own. Missing:') : el('div', { class: 'raio-muted' }, 'You can wear the whole outfit.'),
        ...missing.map((id) => el('a', { href: `https://www.roblox.com/catalog/${id}`, target: '_blank' }, `${names[id]?.name || 'Item ' + id}${names[id]?.lowestPrice || names[id]?.price ? ' · R$ ' + RAIO.fmt(names[id].lowestPrice || names[id].price) : names[id] ? ' · off sale' : ''}`)));
    }

    // Local outfits (sandbox): unlimited, stored in this browser
    const outfitsBox = el('div', { class: 'raio-card-grid' });
    const drawOutfits = async () => {
      const list = await RAIO.local.get('localOutfits', []);
      outfitsBox.replaceChildren(...(list.length ? list.map((o, i) => el('div', { class: 'raio-mini-card' },
        el('b', {}, o.name), el('span', { class: 'raio-small raio-muted' }, `${o.look.assets.length} items · ${o.look.playerAvatarType} · ${new Date(o.at).toLocaleDateString()}`),
        el('div', { class: 'raio-row' },
          btn('Wear', () => applyLook(o.look, status), 'raio-btn-xs'),
          RAIO.on('outfitFiles') ? btn('Owned?', () => ownedCheck(o)) : null,
          RAIO.on('outfitFiles') ? btn('⬇', () => RAIO.saveBlob(new Blob([JSON.stringify([o], null, 2)], { type: 'application/json' }), `outfit-${String(o.name).replace(/[^\w-]+/g, '_').slice(0, 40)}.json`)) : null,
          btn('Rename', async () => { const n = prompt('Outfit name', o.name); if (!n) return; list[i].name = n; await RAIO.local.set('localOutfits', list); drawOutfits(); }),
          btn('✕', async () => { if (!confirm(`Delete outfit "${o.name}"?`)) return; list.splice(i, 1); await RAIO.local.set('localOutfits', list); drawOutfits(); }))))
        : [el('span', { class: 'raio-muted' }, 'No saved outfits yet.')]));
    };
    const outfitTools = el('div', { class: 'raio-row' },
      btn('💾 Save current look', async () => {
        const cur = await getAvatar();
        const name = prompt('Name this outfit', 'Outfit ' + new Date().toLocaleDateString());
        if (!name) return;
        const list = await RAIO.local.get('localOutfits', []);
        list.unshift({ name, at: Date.now(), look: { playerAvatarType: cur.playerAvatarType, scales: cur.scales, bodyColor3s: cur.bodyColor3s, assets: cur.assets.map((a) => ({ id: a.id, meta: a.meta })) } });
        await RAIO.local.set('localOutfits', list); drawOutfits();
      }, 'raio-btn-xs'),
      btn('Export', async () => RAIO.saveBlob(new Blob([JSON.stringify(await RAIO.local.get('localOutfits', []), null, 2)], { type: 'application/json' }), 'roblox-outfits.json')),
      el('label', { class: 'raio-btn raio-btn-ghost raio-btn-xs' }, 'Import', el('input', { type: 'file', accept: '.json', hidden: true, onchange: async (e) => {
        try {
          const add = JSON.parse(await e.target.files[0].text()).filter((o) => o.look?.assets);
          await RAIO.local.set('localOutfits', [...add, ...(await RAIO.local.get('localOutfits', []))]); drawOutfits();
        } catch { RAIO.toast('That file is not an outfit export.'); }
      } })));

    body.replaceChildren(
      RAIO.on('avatarSidebar') ? sidebar(av, rules, status, column) : sec('Avatar type', type),
      RAIO.on('avatarSidebar') ? '' : sec('Body colors (any color)', colorRow),
      RAIO.on('avatarSidebar') ? '' : sec('Scales', scaleRow),
      sec('Quick equip', quick),
      sec('Saved outfits (unlimited, this browser)', outfitTools, outfitsBox),
      status);
    drawOutfits();
  }

  // Used by stack mode (tryon.js): find an owned item by its card name, refresh Roblox's preview picture
  // ---------- Marketplace: "By FX" shows only items with particles / fire / smoke / sparkles / beams / trails / lights ----------
  // Accessories only: Hat, Hair, Face, Neck, Shoulder, Front, Back, Waist (no gear, bundles, clothing or heads)
  const FX_ACCESSORY_IDS = new Set([8, 41, 42, 43, 44, 45, 46, 47]);
  const linkOf = (c) => { const m = /\/(catalog|bundles)\/(\d+)/i.exec(c.querySelector('a[href*="/catalog/"], a[href*="/bundles/"]')?.getAttribute('href') || ''); return m ? { kind: m[1].toLowerCase(), id: Number(m[2]) } : null; };
  function findCatalogGrid() {
    let best = null, bestN = 0;
    for (const n of document.querySelectorAll('ul, ol, div')) {
      const k = n.children.length;
      if (k < 6 || k <= bestN || n.closest('.raio-mfx, .raio-panel')) continue;
      let cards = 0;
      for (const c of n.children) if (linkOf(c)) cards++;
      if (cards >= 6 && cards >= k * 0.6) { best = n; bestN = k; }
    }
    return best;
  }
  const mfx = { on: false, grid: null, obs: null, timer: null, run: 0 };
  async function marketFx() {
    if (!RAIO.on('marketFx') || !(await RAIO.myUserIdAsync()) || document.querySelector('.raio-mfx')) return;
    let grid = null;
    for (let i = 0; i < 40 && !(grid = findCatalogGrid()); i++) await new Promise((r) => setTimeout(r, 500));
    if (!grid || document.querySelector('.raio-mfx')) return;
    mfx.on = await RAIO.local.get('marketFxOn', false);
    const b = el('button', { type: 'button', class: 'raio-chip', title: 'Show only accessories with effects: particles, fire, smoke, sparkles, beams, trails or lights. Gear and bundles are hidden. Each item is checked once, then remembered.' }, 'By FX');
    const status = el('span', { class: 'raio-mfx-status' });
    const bar = el('div', { class: 'raio-mfx' }, b, status);
    grid.before(bar);
    const sync = () => { b.classList.toggle('raio-chip-on', mfx.on); b.setAttribute('aria-pressed', String(mfx.on)); };
    b.onclick = () => { mfx.on = !mfx.on; RAIO.local.set('marketFxOn', mfx.on); sync(); apply(); };
    sync();
    let deb = 0;
    const apply = () => { clearTimeout(deb); deb = setTimeout(applyNow, 400); };
    async function applyNow() {
      const my = ++mfx.run;
      const live = () => my === mfx.run && mfx.on;
      const g = findCatalogGrid() || mfx.grid;
      if (g && g !== mfx.grid) {
        mfx.obs?.disconnect(); mfx.grid = g;
        mfx.obs = new MutationObserver(() => { if (mfx.on) apply(); });
        mfx.obs.observe(g, { childList: true });
        if (bar.nextElementSibling !== g) g.before(bar);
      }
      const cards = mfx.grid ? [...mfx.grid.children].filter((c) => c !== bar) : [];
      if (!mfx.on) { cards.forEach((c) => { if (c.dataset.raioFx) { c.style.display = ''; delete c.dataset.raioFx; } }); status.textContent = ''; return; }
      const items = cards.map((c) => ({ c, l: linkOf(c) })).filter((x) => x.l);
      const assets = items.filter((x) => x.l.kind === 'catalog').map((x) => ({ id: x.l.id }));
      status.textContent = 'Checking items…';
      const det = await detailsFor(assets, null, live);
      if (!live()) return;
      const check = assets.filter((a) => FX_ACCESSORY_IDS.has(det[a.id]?.type));
      const traits = await traitsFor(check, (d, n) => { if (live() && d < n) status.textContent = `Checking item files ${d} / ${n} (only the first time)…`; }, live);
      if (!live()) return;
      const skipped = traitsFor.skipped || 0;
      let shown = 0;
      for (const { c, l } of items) {
        const fx = l.kind === 'catalog' && FX_ACCESSORY_IDS.has(det[l.id]?.type) && !!traits[l.id]?.f;
        c.dataset.raioFx = fx ? 'yes' : 'no';
        c.style.display = fx ? '' : 'none';
        if (fx) shown++;
      }
      status.textContent = (shown ? `${shown} of ${items.length} items on this page are accessories with FX. Scroll or go to the next page for more.` : `None of the ${items.length} items on this page are accessories with FX. Try the next page or another search.`)
        + (skipped ? ` ${skipped} item files could not be read yet (Roblox asked to slow down); they are checked again in a moment.` : '');
      mfx.retries = skipped ? (mfx.retries || 0) + 1 : 0;
      if (skipped && mfx.retries <= 5) setTimeout(() => { if (mfx.on) apply(); }, 8000 * mfx.retries);
    }
    if (mfx.on) apply();
    // Roblox swaps the result list on new searches: re-attach to the current one
    clearInterval(mfx.timer);
    mfx.timer = setInterval(() => {
      if (!/^\/catalog\/?$/i.test(location.pathname)) { clearInterval(mfx.timer); return; }
      const g = findCatalogGrid();
      if (g && g !== mfx.grid) { if (!bar.isConnected || bar.nextElementSibling !== g) g.before(bar); if (mfx.on) apply(); }
    }, 1500);
  }

  RAIO.assetTraits = traitsFor;
  RAIO.avatarTools = {
    owned: () => ownedItems(RAIO.myUserId()),
    placeAboveItems,
    findItemGrid,
    redrawPreview: async () => redrawPreview(await previewColumn())
  };

  RAIO.onRoute((loc) => {
    const p = loc.pathname;
    let m;
    if ((m = p.match(/^\/(?:catalog|marketplace\/asset)\/(\d+)/i))) onItem('Asset', Number(m[1]));
    else if ((m = p.match(/^\/bundles\/(\d+)/i))) onItem('Bundle', Number(m[1]));
    else if (/^\/my\/avatar/i.test(p)) onAvatarPage();
    else if (/^\/catalog\/?$/i.test(p)) marketFx();
  });
})();
