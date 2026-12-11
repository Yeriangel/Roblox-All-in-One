// Asset Inspector: original creator, dependency explorer, texture/template viewer, 3D explorer, downloads.
(function () {
  const RAIO = window.RAIO;
  const { el, api, ASSET_TYPES } = RAIO;
  const MAX_ASSETS = 120;
  const CONTAINER_TYPES = new Set([8, 10, 19, 32, 40, 41, 42, 43, 44, 45, 46, 47, 57, 58, 64, 65, 66, 67, 68, 69, 70, 71, 72, 76, 77, 79, 17, 27, 28, 29, 30, 31, 61]);

  const safe = (s) => String(s || 'asset').replace(/[\\/:*?"<>|]+/g, '_').slice(0, 60);
  const typeName = (t) => ASSET_TYPES[t] || (t ? 'Type ' + t : 'Unknown');
  const creatorLink = (c) => c.CreatorType === 'Group'
    ? `https://www.roblox.com/communities/${c.CreatorTargetId}`
    : `https://www.roblox.com/users/${c.CreatorTargetId}/profile`;

  function btn(label, onclick, extra = '') {
    return el('button', { class: 'raio-btn ' + extra, type: 'button', onclick }, label);
  }

  // Opens the format picker (OBJ / FBX / .mesh, PNG / WebP / JPEG, clothing templates, original file)
  function downloadAsset(id, name) {
    RAIO.exporters.pick(id, name || 'Asset ' + id);
  }

  // ---------- 3D explorer ----------
  async function open3D(id, name, kind = 'asset') {
    if (!RAIO.on('modelExplorer')) return;
    const modal = el('div', { class: 'raio-modal' });
    const box = el('div', { class: 'raio-modal-box' },
      el('div', { class: 'raio-modal-head' }, el('b', {}, '3D Explorer — ' + name), btn('✕', () => modal.remove(), 'raio-btn-ghost')),
      el('div', { class: 'raio-modal-body raio-center' }, 'Asking Roblox to render the 3D model…'));
    modal.append(box);
    modal.addEventListener('click', (e) => { if (e.target === modal) modal.remove(); });
    document.body.append(modal);
    try {
      const src = await api.thumb3d(kind, id);
      const url = chrome.runtime.getURL('pages/viewer.html') + `?src=${encodeURIComponent(src)}&name=${encodeURIComponent(name)}&id=${id}`;
      box.querySelector('.raio-modal-body').replaceWith(el('iframe', { class: 'raio-viewer-frame', src: url, allow: 'fullscreen' }));
    } catch (e) {
      box.querySelector('.raio-modal-body').textContent = 'Could not load the 3D model: ' + e.message + '. Make sure you are signed in to Roblox.';
    }
  }

  // ---------- per-mesh 3D preview ----------
  let currentImages = []; // image dependencies of the item being inspected (texture candidates)
  async function openMesh(id, name) {
    if (!RAIO.on('meshPreview')) return open3D(id, name);
    const viewerUrl = chrome.runtime.getURL('pages/viewer.html');
    const frame = el('iframe', { class: 'raio-viewer-frame', src: `${viewerUrl}?mode=mesh&name=${encodeURIComponent(name)}&id=${id}` });
    const modal = el('div', { class: 'raio-modal' }, el('div', { class: 'raio-modal-box' },
      el('div', { class: 'raio-modal-head' }, el('b', {}, 'Mesh Preview — ' + name), btn('✕', () => { modal.remove(); removeEventListener('message', onMsg); }, 'raio-btn-ghost')), frame));
    modal.addEventListener('click', (e) => { if (e.target === modal) { modal.remove(); removeEventListener('message', onMsg); } });
    const onMsg = async (e) => {
      if (e.source !== frame.contentWindow || !e.data?.raioViewerReady) return;
      removeEventListener('message', onMsg);
      try {
        const bytes = await api.assetBytes(id);
        const textures = [];
        for (const imgId of currentImages.slice(0, 6)) {
          try { textures.push({ id: imgId, bytes: (await api.assetBytes(imgId)).buffer }); } catch {}
        }
        frame.contentWindow.postMessage({ raioMesh: bytes.buffer, textures }, new URL(viewerUrl).origin);
      } catch (err) { RAIO.toast('Could not load mesh: ' + err.message); }
    };
    addEventListener('message', onMsg);
    document.body.append(modal);
  }

  // ---------- dependency loading ----------
  async function loadTree(rootId, maxDepth, onProgress) {
    const seen = new Map(); // id -> node
    let count = 0;
    async function visit(id, depth) {
      let bytes, info, refs = [], error = null;
      try {
        bytes = await api.assetBytes(id);
        info = RAIO.sniffFile(bytes);
        if (info.kind === 'model') refs = RAIO.parseModel(bytes).refs;
      } catch (e) { error = e.message; }
      const children = [];
      for (const r of refs) {
        if (r.id === String(id)) continue;
        if (seen.has(r.id)) { seen.get(r.id).props.push(...r.props.filter((p) => !seen.get(r.id).props.includes(p))); continue; }
        if (count >= MAX_ASSETS) break;
        count++;
        const node = { id: r.id, props: r.props, depth, children: [], details: null };
        seen.set(r.id, node);
        children.push(node);
      }
      await Promise.all(children.map(async (n) => {
        try { n.details = await api.assetDetails(n.id); } catch (e) { n.error = e.message; }
        onProgress?.(count);
        if (depth < maxDepth && n.details && CONTAINER_TYPES.has(n.details.AssetTypeId)) {
          const sub = await visit(n.id, depth + 1);
          n.children = sub.children;
          n.fileInfo = sub.info;
        }
      }));
      return { children, info, bytes, error };
    }
    const root = await visit(rootId, 1);
    return { root, all: [...seen.values()], truncated: count >= MAX_ASSETS };
  }

  // ---------- rendering ----------
  function infoGrid(rows) {
    return el('div', { class: 'raio-grid' }, rows.filter(Boolean).flatMap(([k, v]) => [el('div', { class: 'raio-k' }, k), el('div', { class: 'raio-v' }, v)]));
  }

  function creatorCell(c) {
    if (!c) return '—';
    return el('span', {},
      el('a', { href: creatorLink(c), target: '_blank' }, c.Name || '?'),
      ` (${c.CreatorType} · ID ${c.CreatorTargetId}) `,
      c.HasVerifiedBadge ? el('span', { class: 'raio-tag raio-tag-blue' }, 'Verified') : null);
  }

  async function renderCreatorSection(section, details, all) {
    const c = details.Creator;
    const rows = [['Catalog creator', creatorCell(c)]];
    if (c.CreatorType === 'Group') {
      try {
        const g = await api.group(c.CreatorTargetId);
        rows.push(['Group owner', g.owner
          ? el('span', {}, el('a', { href: `https://www.roblox.com/users/${g.owner.userId}/profile`, target: '_blank' }, g.owner.displayName + ' (@' + g.owner.username + ')'), ` · ID ${g.owner.userId}`)
          : 'No owner (abandoned group)']);
        rows.push(['Group members', RAIO.fmt(g.memberCount)]);
      } catch {}
    }
    section.append(infoGrid(rows));

    if (!RAIO.on('originalCreator')) return;
    // Who uploaded the files inside the item
    const byCreator = new Map();
    for (const n of all) {
      const d = n.details;
      if (!d?.Creator) continue;
      const key = d.Creator.CreatorType + ':' + d.Creator.CreatorTargetId;
      if (!byCreator.has(key)) byCreator.set(key, { creator: d.Creator, types: {} });
      const t = typeName(d.AssetTypeId);
      byCreator.get(key).types[t] = (byCreator.get(key).types[t] || 0) + 1;
    }
    const list = el('div', { class: 'raio-creators' });
    if (!byCreator.size) list.append(el('div', { class: 'raio-muted' }, 'No file uploader information available (sign in to Roblox to load the item\'s files).'));
    for (const { creator, types } of byCreator.values()) {
      const same = creator.CreatorTargetId === c.CreatorTargetId && creator.CreatorType === c.CreatorType;
      list.append(el('div', { class: 'raio-creator-row' },
        creatorCell(creator),
        el('span', { class: 'raio-muted' }, ' uploaded ' + Object.entries(types).map(([t, n]) => `${n} ${t}`).join(', ')),
        same ? el('span', { class: 'raio-tag' }, 'Same as catalog creator') : el('span', { class: 'raio-tag raio-tag-gold' }, 'Different from catalog creator')));
    }
    section.append(el('div', { class: 'raio-subhead' }, 'File uploaders (original creators)'),
      el('div', { class: 'raio-muted raio-small' }, 'From Roblox\'s own asset records for each mesh, texture and file. If a group uploaded a file, Roblox does not reveal which member did.'),
      list);
  }

  async function renderTexture(section, details, all) {
    const imgRefs = all.filter((n) => n.details?.AssetTypeId === 1 && n.depth === 1);
    const clothing = [2, 11, 12, 13, 18].includes(details.AssetTypeId);
    if (!imgRefs.length) return;
    section.append(el('div', { class: 'raio-subhead' }, clothing ? 'Original template / texture' : 'Textures'));
    const wrap = el('div', { class: 'raio-textures' });
    section.append(wrap);
    for (const n of imgRefs.slice(0, clothing ? 4 : 8)) {
      const card = el('div', { class: 'raio-texture-card' }, el('div', { class: 'raio-muted' }, 'Loading…'));
      wrap.append(card);
      try {
        const loc = await api.assetLocation(n.id);
        const bytes = await RAIO.fetchBytes(loc.url);
        const info = RAIO.sniffFile(bytes);
        const url = loc.url;
        const img = el('img', { src: await RAIO.dataUrl(bytes, info.mime), class: 'raio-texture-img', alt: n.details.Name });
        img.onload = () => meta.prepend(`${img.naturalWidth}×${img.naturalHeight} · `);
        const meta = el('div', { class: 'raio-small raio-muted' }, `${(bytes.length / 1024).toFixed(1)} KB · ${info.ext.toUpperCase()} · ID ${n.id} · ${n.props.join(', ')}`);
        card.replaceChildren(
          el('a', { href: url, target: '_blank', class: 'raio-checker' }, img), meta,
          el('div', { class: 'raio-row' },
            btn('⬇ Download', () => RAIO.exporters.pick(n.id, `${details.Name} ${clothing ? 'template' : 'texture'}`, { id: n.id, bytes, info, meshId: null, imageId: null })),
            btn('Copy ID', () => RAIO.copy(n.id), 'raio-btn-ghost')));
      } catch (e) { card.replaceChildren(el('div', { class: 'raio-muted' }, `Image ${n.id}: ${e.message}`)); }
    }
  }

  function renderDeps(section, tree, thumbs) {
    const { all, truncated } = tree;
    const types = [...new Set(all.map((n) => typeName(n.details?.AssetTypeId)))].sort();
    const search = el('input', { class: 'raio-input', placeholder: 'Search name, ID, creator…' });
    const filter = el('select', { class: 'raio-input' }, el('option', { value: '' }, 'All types (' + all.length + ')'), types.map((t) => el('option', { value: t }, `${t} (${all.filter((n) => typeName(n.details?.AssetTypeId) === t).length})`)));
    const sort = el('select', { class: 'raio-input' }, ['Tree order', 'Type', 'Name', 'Creator'].map((s) => el('option', {}, s)));
    const listEl = el('div', { class: 'raio-deps' });

    function row(n) {
      const d = n.details;
      const t = typeName(d?.AssetTypeId);
      const extra = el('div', { class: 'raio-dep-extra' });
      const r = el('div', { class: 'raio-dep', 'data-depth': n.depth, style: { marginLeft: (n.depth - 1) * 18 + 'px' } },
        el('img', { class: 'raio-dep-thumb', src: thumbs[n.id] || '', loading: 'lazy' }),
        el('div', { class: 'raio-dep-main' },
          el('div', {}, el('a', { href: `https://create.roblox.com/store/asset/${n.id}`, target: '_blank', class: 'raio-dep-name' }, d?.Name || 'Asset ' + n.id), ' ', el('span', { class: 'raio-tag' }, t)),
          el('div', { class: 'raio-small raio-muted' }, 'ID ' + n.id, ' · by ', d?.Creator ? creatorCell(d.Creator) : (n.error || 'unknown'), ' · ', n.props.join(', ')),
          extra),
        el('div', { class: 'raio-dep-actions' },
          btn('Preview', () => preview(n, extra), 'raio-btn-ghost'),
          d?.AssetTypeId === 4 && RAIO.on('meshPreview') ? btn('🧊', () => openMesh(n.id, d.Name), 'raio-btn-ghost') : null,
          RAIO.on('assetDownload') ? btn('⬇', () => downloadAsset(n.id, d?.Name), 'raio-btn-ghost') : null,
          btn('ID', () => RAIO.copy(n.id), 'raio-btn-ghost')));
      r._node = n;
      return r;
    }

    function flatten(nodes, out = []) { for (const n of nodes) { out.push(n); flatten(n.children, out); } return out; }
    function draw() {
      const q = search.value.trim().toLowerCase();
      let nodes = flatten(tree.root.children);
      if (filter.value) nodes = nodes.filter((n) => typeName(n.details?.AssetTypeId) === filter.value);
      if (q) nodes = nodes.filter((n) => [n.id, n.details?.Name, n.details?.Creator?.Name, ...n.props].join(' ').toLowerCase().includes(q));
      const key = { Type: (n) => typeName(n.details?.AssetTypeId), Name: (n) => n.details?.Name || '', Creator: (n) => n.details?.Creator?.Name || '' }[sort.value];
      if (key) nodes = [...nodes].sort((a, b) => key(a).localeCompare(key(b)));
      listEl.replaceChildren(...nodes.map((n) => { const r = row(n); if (key || q || filter.value) r.style.marginLeft = '0'; return r; }));
      if (!nodes.length) listEl.append(el('div', { class: 'raio-muted' }, 'No dependencies match.'));
    }
    [search, filter, sort].forEach((x) => x.addEventListener('input', draw));
    section.append(el('div', { class: 'raio-subhead' }, `Dependencies (${all.length}${truncated ? '+, capped' : ''})`),
      el('div', { class: 'raio-row' }, search, filter, sort), listEl);
    draw();
  }

  async function preview(n, box) {
    if (box.childElementCount) { box.replaceChildren(); return; }
    box.append(el('div', { class: 'raio-muted raio-small' }, 'Loading file…'));
    try {
      const loc = await api.assetLocation(n.id);
      const bytes = await RAIO.fetchBytes(loc.url);
      const info = RAIO.sniffFile(bytes);
      const blob = new Blob([bytes], { type: info.mime });
      const url = info.kind === 'image' ? loc.url : URL.createObjectURL(blob);
      const size = (bytes.length / 1024).toFixed(1) + ' KB';
      if (info.kind === 'image') {
        const img = el('img', { src: await RAIO.dataUrl(bytes, info.mime), class: 'raio-preview-img' });
        const meta = el('div', { class: 'raio-small raio-muted' }, `${info.ext.toUpperCase()} · ${size}`);
        img.onload = () => meta.prepend(`${img.naturalWidth}×${img.naturalHeight} · `);
        box.replaceChildren(el('a', { href: url, target: '_blank', class: 'raio-checker' }, img), meta);
      } else if (info.kind === 'audio') {
        box.replaceChildren(el('audio', { src: url, controls: true }), el('div', { class: 'raio-small raio-muted' }, `${info.ext.toUpperCase()} · ${size}`));
      } else if (info.kind === 'mesh') {
        box.replaceChildren(el('div', { class: 'raio-small' }, `Roblox mesh, format version ${info.version} · ${size}. `),
          btn('Open in 3D', () => openMesh(n.id, n.details?.Name || 'Mesh ' + n.id), 'raio-btn-ghost'));
      } else if (info.kind === 'model') {
        const refs = RAIO.parseModel(bytes).refs;
        box.replaceChildren(el('div', { class: 'raio-small' }, `Model file (${info.ext}) · ${size} · references ${refs.length} asset(s): ${refs.map((r) => r.id).join(', ') || 'none'}`));
      } else {
        box.replaceChildren(el('div', { class: 'raio-small' }, `Binary file · ${size}`));
      }
    } catch (e) {
      box.replaceChildren(el('div', { class: 'raio-small raio-muted' }, 'Could not load: ' + e.message));
    }
  }

  async function buildPanel(assetId, mount, { compact = false } = {}) {
    const panel = el('div', { class: 'raio-panel' + (compact ? ' raio-panel-compact' : '') });
    const head = el('div', { class: 'raio-panel-head' }, el('span', { class: 'raio-logo' }, '◆'), el('b', {}, 'Asset Inspector'));
    const actions = el('div', { class: 'raio-row raio-actions' });
    const body = el('div', { class: 'raio-panel-body' }, el('div', { class: 'raio-muted' }, 'Loading asset details…'));
    panel.append(head, actions, body);
    mount(panel);

    let details;
    try { details = await api.assetDetails(assetId); }
    catch (e) { body.replaceChildren(el('div', { class: 'raio-muted' }, 'Could not load asset details: ' + e.message)); return panel; }

    actions.append(...[
      RAIO.on('modelExplorer') && details.AssetTypeId !== 1 && details.AssetTypeId !== 3 ? btn('🧊 3D Explorer', () => open3D(assetId, details.Name)) : null,
      RAIO.on('assetDownload') ? btn('⬇ Download file', () => downloadAsset(assetId, details.Name)) : null,
      btn('Copy ID', () => RAIO.copy(assetId), 'raio-btn-ghost'),
      details.ProductId ? btn('Copy product ID', () => RAIO.copy(details.ProductId), 'raio-btn-ghost') : null,
      btn('Open in Creator Store', () => window.open(`https://create.roblox.com/store/asset/${assetId}`, '_blank'), 'raio-btn-ghost')].filter(Boolean));
    if (RAIO.on('rolimonsButton') && (details.IsLimited || details.IsLimitedUnique)) {
      actions.append(btn('Open on Rolimons', () => window.open(`https://www.rolimons.com/item/${assetId}`, '_blank'), 'raio-btn-roli'));
    }

    const infoSec = el('div', { class: 'raio-section' });
    infoSec.append(infoGrid([
      ['Name', details.Name], ['Asset ID', String(assetId)], ['Type', `${typeName(details.AssetTypeId)} (${details.AssetTypeId})`],
      ['Product', details.ProductType || '—'], ['Created', RAIO.date(details.Created)], ['Updated', RAIO.date(details.Updated)],
      details.Remaining != null ? ['Remaining', RAIO.fmt(details.Remaining)] : null,
      details.CollectibleItemId ? ['Collectible ID', details.CollectibleItemId] : null
    ]));
    const creatorSec = el('div', { class: 'raio-section' });
    const texSec = el('div', { class: 'raio-section' });
    const depSec = el('div', { class: 'raio-section' }, el('div', { class: 'raio-muted' }, 'Reading the item file…'));
    body.replaceChildren(infoSec, creatorSec, texSec, depSec);

    const showDeps = RAIO.on('dependencyExplorer') || RAIO.on('originalCreator') || RAIO.on('textureViewer');
    if (!showDeps) { depSec.remove(); await renderCreatorSection(creatorSec, details, []); return panel; }

    let tree;
    try {
      tree = await loadTree(assetId, Math.max(1, Math.min(3, Number(RAIO.settings.dependencyDepth) || 2)), (c) => {
        depSec.firstChild && (depSec.firstChild.textContent = `Reading the item file… ${c} dependencies found`);
      });
    } catch (e) { tree = { root: { children: [], error: e.message }, all: [] }; }

    currentImages = tree.all.filter((n) => n.details?.AssetTypeId === 1).map((n) => n.id);
    await renderCreatorSection(creatorSec, details, tree.all);
    if (tree.root.error) {
      depSec.replaceChildren(el('div', { class: 'raio-muted' }, `Could not open the item file (${tree.root.error}). Sign in to Roblox to inspect files.`));
      return panel;
    }
    if (RAIO.on('textureViewer')) renderTexture(texSec, details, tree.all);
    if (RAIO.on('dependencyExplorer')) {
      const thumbs = await api.thumbnails(tree.all.map((n) => n.id));
      depSec.replaceChildren();
      renderDeps(depSec, tree, thumbs);
    } else depSec.remove();
    return panel;
  }

  // ---------- page wiring ----------
  async function onCatalog(assetId) {
    const anchor = await RAIO.waitFor('#item-info-container-frontend');
    if (!anchor || document.querySelector('.raio-panel[data-asset="' + assetId + '"]')) return;
    document.querySelectorAll('.raio-panel[data-asset]').forEach((p) => p.remove()); // only old inspector panels
    const host = anchor.closest('.clearfix') || anchor;
    await buildPanel(assetId, (p) => { p.dataset.asset = assetId; host.after(p); });
  }

  async function onBundle(bundleId) {
    const anchor = await RAIO.waitFor('#item-info-container-frontend');
    if (!anchor || document.querySelector('.raio-bundle[data-bundle="' + bundleId + '"]')) return;
    document.querySelectorAll('.raio-bundle, .raio-panel').forEach((p) => p.remove());
    const wrap = el('div', { class: 'raio-panel raio-bundle', 'data-bundle': bundleId },
      el('div', { class: 'raio-panel-head' }, el('span', { class: 'raio-logo' }, '◆'), el('b', {}, 'Bundle Inspector')));
    (anchor.closest('.clearfix') || anchor).after(wrap);
    try {
      const b = await api.bundle(bundleId);
      const sub = el('div', { class: 'raio-panel-body' });
      wrap.append(el('div', { class: 'raio-panel-body' }, infoGrid([
        ['Bundle ID', String(bundleId)], ['Type', b.bundleType], ['Creator', `${b.creator?.name} (${b.creator?.type} · ID ${b.creator?.id})`], ['Items', String(b.items.length)]
      ])), sub);
      for (const it of b.items.filter((i) => i.type === 'Asset')) {
        const line = el('div', { class: 'raio-dep' },
          el('div', { class: 'raio-dep-main' }, el('b', {}, it.name), el('span', { class: 'raio-small raio-muted' }, ' · ID ' + it.id)),
          el('div', { class: 'raio-dep-actions' },
            btn('Inspect', async () => {
              if (line.nextSibling?.classList?.contains('raio-panel-compact')) { line.nextSibling.remove(); return; }
              await buildPanel(it.id, (p) => line.after(p), { compact: true });
            }, 'raio-btn-ghost'),
            btn('🧊 3D', () => open3D(it.id, it.name), 'raio-btn-ghost')));
        sub.append(line);
      }
    } catch (e) { wrap.append(el('div', { class: 'raio-panel-body raio-muted' }, 'Could not load bundle: ' + e.message)); }
  }

  RAIO.onRoute((loc) => {
    if (!RAIO.on('assetInspector')) return;
    let m = /^\/(?:catalog|marketplace\/asset)\/(\d+)/.exec(loc.pathname);
    if (m) return onCatalog(m[1]);
    m = /^\/bundles\/(\d+)/.exec(loc.pathname);
    if (m) return onBundle(m[1]);
  });
  RAIO.inspector = { buildPanel, open3D };
})();
