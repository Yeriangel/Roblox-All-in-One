// Download format picker + converters: Roblox mesh → OBJ / FBX (ASCII 7.4), images → PNG / WebP / JPEG,
// accessories and clothing → their mesh and texture/template in the chosen formats, or the original Roblox file.
(function () {
  const RAIO = window.RAIO;
  const { el } = RAIO;
  const safe = (s) => String(s || 'asset').replace(/[\\/:*?"<>|]+/g, '_').slice(0, 60);
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  let meshMod;
  const parseMesh = async (bytes) => {
    meshMod ||= await import(chrome.runtime.getURL('pages/meshparse.js'));
    return meshMod.parseRobloxMesh(bytes);
  };

  // ---------- writers ----------
  const num = (x) => (Math.abs(x) < 1e-7 ? '0' : +x.toFixed(6));
  function toObj(m, name, mtlName) {
    const out = [`# ${name} — exported by Roblox All-in-One`];
    if (mtlName) out.push(`mtllib ${mtlName}.mtl`);
    out.push(`o ${safe(name).replace(/\s+/g, '_')}`);
    const p = m.positions, t = m.uvs, n = m.normals, idx = m.indices;
    for (let i = 0; i < p.length; i += 3) out.push(`v ${num(p[i])} ${num(p[i + 1])} ${num(p[i + 2])}`);
    for (let i = 0; i < t.length; i += 2) out.push(`vt ${num(t[i])} ${num(t[i + 1])}`);
    for (let i = 0; i < n.length; i += 3) out.push(`vn ${num(n[i])} ${num(n[i + 1])} ${num(n[i + 2])}`);
    if (mtlName) out.push('usemtl material0');
    for (let i = 0; i < idx.length; i += 3) {
      const a = idx[i] + 1, b = idx[i + 1] + 1, c = idx[i + 2] + 1;
      out.push(`f ${a}/${a}/${a} ${b}/${b}/${b} ${c}/${c}/${c}`);
    }
    return out.join('\n') + '\n';
  }
  const toMtl = (texFile) => `newmtl material0\nKa 1 1 1\nKd 1 1 1\nKs 0 0 0\nd 1\nillum 1\n${texFile ? `map_Kd ${texFile}\n` : ''}`;

  // Binary FBX 7.4 (Blender only imports binary FBX; Maya, 3ds Max and Unity read it too).
  // Each node: endOffset u32, propCount u32, propBytes u32, nameLen u8, name, props, children, 13-byte null record.
  function fbxBinary(nodes) {
    let buf = new Uint8Array(1 << 16), len = 0;
    const grow = (n) => { if (len + n <= buf.length) return; let size = buf.length * 2; while (size < len + n) size *= 2; const b = new Uint8Array(size); b.set(buf.subarray(0, len)); buf = b; };
    const bytes = (u8) => { grow(u8.length); buf.set(u8, len); len += u8.length; };
    const dv = (n, fn) => { grow(n); fn(new DataView(buf.buffer, len, n)); len += n; };
    const u32 = (v) => dv(4, (d) => d.setUint32(0, v, true));
    const enc = new TextEncoder();
    const prop = ([t, v]) => {
      bytes(enc.encode(t));
      if (t === 'I') dv(4, (d) => d.setInt32(0, v, true));
      else if (t === 'L') dv(8, (d) => d.setBigInt64(0, BigInt(v), true));
      else if (t === 'D') dv(8, (d) => d.setFloat64(0, v, true));
      else if (t === 'C') bytes(new Uint8Array([v ? 1 : 0]));
      else if (t === 'S' || t === 'R') { const b = typeof v === 'string' ? enc.encode(v) : v; u32(b.length); bytes(b); }
      else { // arrays: d (float64), i (int32)
        const size = t === 'd' ? 8 : 4;
        u32(v.length); u32(0); u32(v.length * size);
        dv(v.length * size, (d) => { for (let k = 0; k < v.length; k++) t === 'd' ? d.setFloat64(k * 8, v[k], true) : d.setInt32(k * 4, v[k], true); });
      }
    };
    const node = (n) => {
      const start = len;
      u32(0); u32(n.props.length); u32(0);
      const name = enc.encode(n.name); bytes(new Uint8Array([name.length])); bytes(name);
      const p0 = len; n.props.forEach(prop); const plen = len - p0;
      if (n.children?.length) { n.children.forEach(node); bytes(new Uint8Array(13)); }
      const d = new DataView(buf.buffer); d.setUint32(start, len, true); d.setUint32(start + 8, plen, true);
    };
    bytes(enc.encode('Kaydara FBX Binary  ')); bytes(new Uint8Array([0, 0x1a, 0])); u32(7400);
    nodes.forEach(node);
    bytes(new Uint8Array(13));
    bytes(new Uint8Array([0xfa, 0xbc, 0xab, 0x09, 0xd0, 0xc8, 0xd4, 0x66, 0xb1, 0x76, 0xfb, 0x83, 0x1c, 0xf7, 0x26, 0x7e]));
    const pad = ((len + 15) & ~15) - len; bytes(new Uint8Array(pad || 16));
    u32(7400); bytes(new Uint8Array(120));
    bytes(new Uint8Array([0xf8, 0x5a, 0x8c, 0x6a, 0xde, 0xf5, 0xd9, 0x7e, 0xec, 0xe9, 0x0c, 0xe3, 0x75, 0x8f, 0x29, 0x0b]));
    return buf.slice(0, len);
  }
  const N = (name, props = [], children = []) => ({ name, props, children });
  const P70 = (...ps) => N('Properties70', [], ps.map((p) => N('P', p)));
  function toFbx(m, name, texFile) {
    const label = safe(name).replace(/\s+/g, '_');
    const nm = (n, cls) => `${n}\x00\x01${cls}`;
    const poly = Array.from(m.indices, (v, i) => (i % 3 === 2 ? -v - 1 : v));
    const objects = [
      N('Geometry', [['L', 1000], ['S', nm(label, 'Geometry')], ['S', 'Mesh']], [
        N('Vertices', [['d', Array.from(m.positions)]]),
        N('PolygonVertexIndex', [['i', poly]]),
        N('GeometryVersion', [['I', 124]]),
        N('LayerElementNormal', [['I', 0]], [N('Version', [['I', 102]]), N('Name', [['S', '']]), N('MappingInformationType', [['S', 'ByVertice']]), N('ReferenceInformationType', [['S', 'Direct']]), N('Normals', [['d', Array.from(m.normals)]])]),
        N('LayerElementUV', [['I', 0]], [N('Version', [['I', 101]]), N('Name', [['S', 'UVMap']]), N('MappingInformationType', [['S', 'ByPolygonVertex']]), N('ReferenceInformationType', [['S', 'IndexToDirect']]), N('UV', [['d', Array.from(m.uvs)]]), N('UVIndex', [['i', Array.from(m.indices)]])]),
        N('LayerElementMaterial', [['I', 0]], [N('Version', [['I', 101]]), N('Name', [['S', '']]), N('MappingInformationType', [['S', 'AllSame']]), N('ReferenceInformationType', [['S', 'IndexToDirect']]), N('Materials', [['i', [0]]])]),
        N('Layer', [['I', 0]], [N('Version', [['I', 100]]),
          N('LayerElement', [], [N('Type', [['S', 'LayerElementNormal']]), N('TypedIndex', [['I', 0]])]),
          N('LayerElement', [], [N('Type', [['S', 'LayerElementUV']]), N('TypedIndex', [['I', 0]])]),
          N('LayerElement', [], [N('Type', [['S', 'LayerElementMaterial']]), N('TypedIndex', [['I', 0]])])])]),
      N('Model', [['L', 2000], ['S', nm(label, 'Model')], ['S', 'Mesh']], [N('Version', [['I', 232]]), P70(), N('Culling', [['S', 'CullingOff']])]),
      N('Material', [['L', 3000], ['S', nm(label + '_mat', 'Material')], ['S', '']], [N('Version', [['I', 102]]), N('ShadingModel', [['S', 'phong']]),
        P70([['S', 'DiffuseColor'], ['S', 'Color'], ['S', ''], ['S', 'A'], ['D', 1], ['D', 1], ['D', 1]])])
    ];
    const conns = [N('C', [['S', 'OO'], ['L', 2000], ['L', 0]]), N('C', [['S', 'OO'], ['L', 1000], ['L', 2000]]), N('C', [['S', 'OO'], ['L', 3000], ['L', 2000]])];
    if (texFile) {
      objects.push(N('Texture', [['L', 4000], ['S', nm(label + '_tex', 'Texture')], ['S', '']], [N('Type', [['S', 'TextureVideoClip']]), N('Version', [['I', 202]]),
        N('TextureName', [['S', nm(label + '_tex', 'Texture')]]), N('FileName', [['S', texFile]]), N('RelativeFilename', [['S', texFile]])]));
      conns.push(N('C', [['S', 'OP'], ['L', 4000], ['L', 3000], ['S', 'DiffuseColor']]));
    }
    return fbxBinary([
      N('FBXHeaderExtension', [], [N('FBXHeaderVersion', [['I', 1003]]), N('FBXVersion', [['I', 7400]]), N('Creator', [['S', 'Roblox All-in-One']])]),
      N('GlobalSettings', [], [N('Version', [['I', 1000]]), P70(
        [['S', 'UpAxis'], ['S', 'int'], ['S', 'Integer'], ['S', ''], ['I', 1]], [['S', 'UpAxisSign'], ['S', 'int'], ['S', 'Integer'], ['S', ''], ['I', 1]],
        [['S', 'FrontAxis'], ['S', 'int'], ['S', 'Integer'], ['S', ''], ['I', 2]], [['S', 'FrontAxisSign'], ['S', 'int'], ['S', 'Integer'], ['S', ''], ['I', 1]],
        [['S', 'CoordAxis'], ['S', 'int'], ['S', 'Integer'], ['S', ''], ['I', 0]], [['S', 'CoordAxisSign'], ['S', 'int'], ['S', 'Integer'], ['S', ''], ['I', 1]],
        [['S', 'UnitScaleFactor'], ['S', 'double'], ['S', 'Number'], ['S', ''], ['D', 100]], [['S', 'OriginalUnitScaleFactor'], ['S', 'double'], ['S', 'Number'], ['S', ''], ['D', 100]])]),
      N('Objects', [], objects),
      N('Connections', [], conns)
    ]);
  }

  async function convertImage(bytes, mime) {
    const bmp = await createImageBitmap(new Blob([bytes]));
    const c = new OffscreenCanvas(bmp.width, bmp.height);
    const ctx = c.getContext('2d');
    if (mime === 'image/jpeg') { ctx.fillStyle = '#ffffff'; ctx.fillRect(0, 0, c.width, c.height); } // JPEG has no transparency
    ctx.drawImage(bmp, 0, 0);
    return c.convertToBlob({ type: mime, quality: 0.92 });
  }
  const IMG = { png: 'image/png', webp: 'image/webp', jpg: 'image/jpeg' };

  // ---------- figure out what a downloaded file contains ----------
  const MESH_PROPS = /^(MeshId|MeshID)$/i;
  const IMAGE_PROPS = /^(TextureId|TextureID|Texture|ShirtTemplate|PantsTemplate|Graphic|ColorMap)$/i;
  async function inspect(id) {
    const bytes = await RAIO.api.assetBytes(id);
    const info = RAIO.sniffFile(bytes);
    const res = { id, bytes, info, meshId: null, imageId: null, imageLabel: 'Texture' };
    if (info.kind === 'model') {
      try {
        // props look like "SpecialMesh.MeshId" / "Shirt.ShirtTemplate"; match on the property part
        const prop = (p) => String(p).split('.').pop();
        const refs = RAIO.parseModel(bytes).refs;
        res.meshId = refs.find((r) => r.props.some((p) => MESH_PROPS.test(prop(p))))?.id || null;
        const isTpl = (p) => /Template$|^Graphic$/i.test(prop(p));
        const img = refs.find((r) => r.props.some(isTpl)) || refs.find((r) => r.props.some((p) => IMAGE_PROPS.test(prop(p))));
        if (img) { res.imageId = img.id; res.imageLabel = img.props.some(isTpl) ? 'Clothing template' : 'Texture'; }
      } catch {}
    }
    return res;
  }

  // ---------- the picker ----------
  async function pick(id, name, preset) {
    const body = el('div', { class: 'raio-modal-body' }, el('div', { class: 'raio-muted' }, 'Reading the file…'));
    const modal = el('div', { class: 'raio-modal' }, el('div', { class: 'raio-modal-box raio-dl-box' },
      el('div', { class: 'raio-modal-head' }, el('b', {}, 'Download — ' + name), el('button', { class: 'raio-btn raio-btn-ghost', type: 'button', onclick: () => modal.remove() }, '✕')), body));
    modal.addEventListener('click', (e) => { if (e.target === modal) modal.remove(); });
    document.body.append(modal);
    let f;
    try { f = preset || await inspect(id); } catch (e) { body.replaceChildren(el('div', { class: 'raio-muted' }, 'Could not read the file: ' + e.message)); return; }
    const base = `${safe(name)}_${id}`;
    const status = el('div', { class: 'raio-small raio-muted' });
    const run = (fn) => async () => { status.textContent = 'Preparing…'; try { await fn(); status.textContent = 'Done ✓'; } catch (e) { status.textContent = 'Failed: ' + e.message; } };
    const choice = (label, sub, fn) => el('button', { class: 'raio-dl-choice', type: 'button', onclick: run(fn) }, el('b', {}, label), el('small', {}, sub));
    const group = (title, ...btns) => el('div', { class: 'raio-dl-group' }, el('div', { class: 'raio-subhead' }, title), el('div', { class: 'raio-dl-row' }, ...btns));

    // texture bytes for meshes/accessories (fetched once, on demand)
    let texCache;
    const texBytes = async () => (texCache ||= f.imageId ? await RAIO.api.assetBytes(f.imageId) : null);
    const saveTexture = async (fmt, fileBase) => {
      const tb = await texBytes(); if (!tb) return null;
      const file = `${fileBase}_texture.${fmt}`;
      RAIO.saveBlob(await convertImage(tb, IMG[fmt]), file);
      await sleep(300);
      return file;
    };
    const meshSource = async () => (f.info.kind === 'mesh' ? f.bytes : await RAIO.api.assetBytes(f.meshId));
    const imageFormats = (label, getBytes, fileBase) => group(label,
      choice('PNG', 'lossless, keeps transparency', async () => RAIO.saveBlob(await convertImage(await getBytes(), 'image/png'), fileBase + '.png')),
      choice('WebP', 'small, keeps transparency', async () => RAIO.saveBlob(await convertImage(await getBytes(), 'image/webp'), fileBase + '.webp')),
      choice('JPEG', 'smallest, white background', async () => RAIO.saveBlob(await convertImage(await getBytes(), 'image/jpeg'), fileBase + '.jpg')));

    const groups = [];
    const hasMesh = f.info.kind === 'mesh' || f.meshId;
    const withTex = el('input', { type: 'checkbox', checked: true });
    const texFmt = el('select', { class: 'raio-input', style: 'width:auto' }, el('option', { value: 'png' }, 'PNG'), el('option', { value: 'webp' }, 'WebP'), el('option', { value: 'jpg' }, 'JPEG'));
    if (hasMesh) {
      groups.push(group('3D model',
        choice('OBJ', f.imageId ? '+ .mtl + texture' : 'Blender, any 3D app', async () => {
          const m = await parseMesh(await meshSource());
          const tex = f.imageId && withTex.checked ? await saveTexture(texFmt.value, base) : null;
          if (tex) { RAIO.saveBlob(new Blob([toMtl(tex)], { type: 'text/plain' }), base + '.mtl'); await sleep(300); }
          RAIO.saveBlob(new Blob([toObj(m, name, tex ? base : null)], { type: 'text/plain' }), base + '.obj');
        }),
        choice('FBX', f.imageId ? '+ texture file next to it' : 'Blender, Maya, Unity', async () => {
          const m = await parseMesh(await meshSource());
          const tex = f.imageId && withTex.checked ? await saveTexture(texFmt.value, base) : null;
          RAIO.saveBlob(new Blob([toFbx(m, name, tex)], { type: 'application/octet-stream' }), base + '.fbx');
        }),
        choice(f.info.kind === 'mesh' ? 'Roblox .mesh' : 'Roblox .mesh', 'original mesh file', async () => RAIO.saveBlob(new Blob([await meshSource()], { type: 'application/octet-stream' }), base + '.mesh'))));
      if (f.imageId) groups.push(el('label', { class: 'raio-small raio-dl-opt' }, withTex, ' Include the texture as ', texFmt));
    }
    if (f.info.kind === 'image') groups.push(imageFormats('Image', async () => f.bytes, base));
    if (f.imageId) groups.push(imageFormats(f.imageLabel + (f.imageLabel === 'Clothing template' ? ' (the image you upload to Roblox)' : ''), texBytes, `${base}_${f.imageLabel === 'Clothing template' ? 'template' : 'texture'}`));
    groups.push(group('Original file',
      choice(`Roblox file (.${f.info.ext})`, f.info.kind === 'model' ? 'opens in Roblox Studio' : 'exactly as stored by Roblox', async () => RAIO.saveBlob(new Blob([f.bytes], { type: f.info.mime }), `${base}.${f.info.ext}`))));
    body.replaceChildren(...groups, status);
  }

  RAIO.exporters = { pick, toObj, toFbx, convertImage, inspect };
})();
