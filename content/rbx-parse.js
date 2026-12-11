// Reads Roblox model files (binary .rbxm and XML .rbxmx) and pulls out every asset they reference.
(function () {
  const RAIO = window.RAIO;
  const ID_RE = /(?:rbxassetid:\/\/|[?&]id=|assetid=|\/asset\/)(\d{3,})/gi;
  const latin1 = new TextDecoder('latin1');

  function lz4Block(src, outLen) {
    const out = new Uint8Array(outLen);
    let i = 0, o = 0;
    while (i < src.length) {
      const token = src[i++];
      let lit = token >> 4;
      if (lit === 15) { let b; do { b = src[i++]; lit += b; } while (b === 255); }
      out.set(src.subarray(i, i + lit), o); i += lit; o += lit;
      if (i >= src.length) break;
      const off = src[i] | (src[i + 1] << 8); i += 2;
      let len = token & 15;
      if (len === 15) { let b; do { b = src[i++]; len += b; } while (b === 255); }
      len += 4;
      for (let k = 0; k < len; k++) { out[o] = out[o - off]; o++; }
    }
    return out;
  }

  function idsIn(text) {
    const ids = [];
    let m;
    ID_RE.lastIndex = 0;
    while ((m = ID_RE.exec(text))) ids.push(m[1]);
    return ids;
  }

  function parseBinary(buf) {
    const dv = new DataView(buf.buffer, buf.byteOffset, buf.byteLength);
    let p = 32;
    const classes = {}; // classId -> { name, count }
    const refs = [];
    const add = (id, prop, cls) => refs.push({ id, prop, className: cls });
    while (p + 16 <= buf.length) {
      const name = latin1.decode(buf.subarray(p, p + 4));
      const comp = dv.getUint32(p + 4, true);
      const raw = dv.getUint32(p + 8, true);
      p += 16;
      let data = buf.subarray(p, p + (comp || raw));
      p += comp || raw;
      if (comp) {
        if (data[0] === 0x28 && data[1] === 0xb5 && data[2] === 0x2f && data[3] === 0xfd) data = window.fzstd.decompress(data);
        else data = lz4Block(data, raw);
      }
      const ddv = new DataView(data.buffer, data.byteOffset, data.byteLength);
      if (name === 'INST') {
        const classId = ddv.getUint32(0, true);
        const nlen = ddv.getUint32(4, true);
        const cname = latin1.decode(data.subarray(8, 8 + nlen));
        const count = ddv.getUint32(8 + nlen + 1, true);
        classes[classId] = { name: cname, count };
      } else if (name === 'PROP') {
        const classId = ddv.getUint32(0, true);
        const nlen = ddv.getUint32(4, true);
        const prop = latin1.decode(data.subarray(8, 8 + nlen));
        const type = data[8 + nlen];
        const cls = classes[classId]?.name || '?';
        let q = 9 + nlen;
        if (type === 0x01 && classes[classId]) {
          for (let k = 0; k < classes[classId].count && q + 4 <= data.length; k++) {
            const sl = ddv.getUint32(q, true); q += 4;
            const s = latin1.decode(data.subarray(q, q + sl)); q += sl;
            for (const id of idsIn(s)) add(id, prop, cls);
          }
        } else {
          for (const id of idsIn(latin1.decode(data.subarray(q)))) add(id, prop, cls);
        }
      } else if (name === 'END\0') break;
    }
    return refs;
  }

  function parseXml(text) {
    const refs = [];
    const doc = new DOMParser().parseFromString(text, 'text/xml');
    for (const item of doc.querySelectorAll('Item')) {
      const cls = item.getAttribute('class');
      const props = item.querySelector(':scope > Properties');
      if (!props) continue;
      for (const pr of props.children) {
        const name = pr.getAttribute('name');
        for (const id of idsIn(pr.textContent || '')) refs.push({ id, prop: name, className: cls });
      }
    }
    return refs;
  }

  // Returns { format, refs: [{ id, props: ['Shirt.ShirtTemplate', ...] }] }
  RAIO.parseModel = function (bytes) {
    const head = latin1.decode(bytes.subarray(0, 8));
    let format, raw;
    if (head === '<roblox!') { format = 'binary'; raw = parseBinary(bytes); }
    else if (head.startsWith('<roblox')) { format = 'xml'; raw = parseXml(new TextDecoder().decode(bytes)); }
    else return { format: 'other', refs: [] };
    const map = new Map();
    for (const r of raw) {
      const key = r.className + '.' + r.prop;
      if (!map.has(r.id)) map.set(r.id, { id: r.id, props: [] });
      const e = map.get(r.id);
      if (!e.props.includes(key)) e.props.push(key);
    }
    return { format, refs: [...map.values()] };
  };

  // What an item file contains that matters for the avatar filters:
  //  emissive - a SurfaceAppearance with an emissive mask (the new glow maps) and strength above 0
  //  neon     - a part with Neon material (the classic glow)
  //  fx       - effect objects: particles, fire, smoke, sparkles, beams, trails, lights
  const FX_CLASSES = ['ParticleEmitter', 'Fire', 'Smoke', 'Sparkles', 'Beam', 'Trail', 'PointLight', 'SpotLight', 'SurfaceLight'];
  const NEON = 288;
  // Interleaved big-endian 32-bit values (how the binary format stores int/float/enum arrays)
  const u32s = (d, q, n) => { const out = []; for (let i = 0; i < n && q + 3 * n + i < d.length; i++) out.push(((d[q + i] << 24) | (d[q + n + i] << 16) | (d[q + 2 * n + i] << 8) | d[q + 3 * n + i]) >>> 0); return out; };
  const f32 = (u) => { const b = new DataView(new ArrayBuffer(4)); b.setUint32(0, ((u >>> 1) | ((u & 1) << 31)) >>> 0); return b.getFloat32(0); };
  RAIO.modelTraits = function (bytes) {
    const head = latin1.decode(bytes.subarray(0, 8));
    const fx = new Set();
    let mask = false, strength = null, neon = false;
    if (head === '<roblox!') {
      const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
      const classes = {};
      let p = 32;
      while (p + 16 <= bytes.length) {
        const name = latin1.decode(bytes.subarray(p, p + 4));
        const comp = dv.getUint32(p + 4, true), raw = dv.getUint32(p + 8, true);
        p += 16;
        let data = bytes.subarray(p, p + (comp || raw));
        p += comp || raw;
        if (name === 'END\0') break;
        if (name !== 'INST' && name !== 'PROP') continue;
        if (comp) data = data[0] === 0x28 && data[1] === 0xb5 && data[2] === 0x2f && data[3] === 0xfd ? window.fzstd.decompress(data) : lz4Block(data, raw);
        const ddv = new DataView(data.buffer, data.byteOffset, data.byteLength);
        const id = ddv.getUint32(0, true), nlen = ddv.getUint32(4, true);
        const nm = latin1.decode(data.subarray(8, 8 + nlen));
        if (name === 'INST') {
          const count = ddv.getUint32(8 + nlen + 1, true);
          classes[id] = { name: nm, count };
          if (FX_CLASSES.includes(nm)) fx.add(nm);
          continue;
        }
        const cls = classes[id]; if (!cls) continue;
        const type = data[8 + nlen], q = 9 + nlen;
        if (cls.name === 'SurfaceAppearance' && /^Emissive(Mask|Map)/i.test(nm)) {
          if (idsIn(latin1.decode(data.subarray(q))).length || /rbxasset:\/\/|rbxthumb:/.test(latin1.decode(data.subarray(q)))) mask = true;
        } else if (cls.name === 'SurfaceAppearance' && nm === 'EmissiveStrength' && type === 0x04) {
          strength = Math.max(strength ?? 0, ...u32s(data, q, cls.count).map(f32));
        } else if (nm === 'Material' && type === 0x12) {
          if (u32s(data, q, cls.count).includes(NEON)) neon = true;
        }
      }
    } else if (head.startsWith('<roblox')) {
      const doc = new DOMParser().parseFromString(new TextDecoder().decode(bytes), 'text/xml');
      for (const it of doc.querySelectorAll('Item')) {
        const c = it.getAttribute('class');
        if (FX_CLASSES.includes(c)) fx.add(c);
        const props = it.querySelector(':scope > Properties');
        if (!props) continue;
        for (const pr of props.children) {
          const n = pr.getAttribute('name') || '';
          if (c === 'SurfaceAppearance' && /^Emissive(Mask|Map)/i.test(n) && /\d{3,}|rbxasset/.test(pr.textContent)) mask = true;
          if (c === 'SurfaceAppearance' && n === 'EmissiveStrength') strength = Math.max(strength ?? 0, Number(pr.textContent) || 0);
          if (n === 'Material' && Number(pr.textContent) === NEON) neon = true;
        }
      }
    }
    return { emissive: mask && (strength === null || strength > 0), neon, fx: [...fx] };
  };

  // Identifies non-model files (images, meshes, audio) by their first bytes.
  RAIO.sniffFile = function (bytes) {
    const h = latin1.decode(bytes.subarray(0, 12));
    // (TextDecoder 'latin1' is really windows-1252, so high bytes are checked numerically)
    if (bytes[0] === 0x89 && h.slice(1, 4) === 'PNG') return { kind: 'image', ext: 'png', mime: 'image/png' };
    if (bytes[0] === 0xff && bytes[1] === 0xd8) return { kind: 'image', ext: 'jpg', mime: 'image/jpeg' };
    if (h.startsWith('GIF8')) return { kind: 'image', ext: 'gif', mime: 'image/gif' };
    if (h.startsWith('RIFF') && h.slice(8, 12) === 'WEBP') return { kind: 'image', ext: 'webp', mime: 'image/webp' };
    if (h.startsWith('version ')) return { kind: 'mesh', ext: 'mesh', mime: 'application/octet-stream', version: latin1.decode(bytes.subarray(8, 12)) };
    if (h.startsWith('OggS')) return { kind: 'audio', ext: 'ogg', mime: 'audio/ogg' };
    if (h.startsWith('ID3') || (bytes[0] === 0xff && (bytes[1] & 0xe0) === 0xe0)) return { kind: 'audio', ext: 'mp3', mime: 'audio/mpeg' };
    if (h.startsWith('RIFF')) return { kind: 'audio', ext: 'wav', mime: 'audio/wav' };
    if (h.startsWith('<roblox!')) return { kind: 'model', ext: 'rbxm', mime: 'application/octet-stream' };
    if (h.startsWith('<roblox')) return { kind: 'model', ext: 'rbxmx', mime: 'application/xml' };
    return { kind: 'file', ext: 'bin', mime: 'application/octet-stream' };
  };
})();
