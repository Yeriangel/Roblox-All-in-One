// Parser for Roblox .mesh files (versions 1.00 to 6.00, plus uncompressed 7.00 COREMESH).
// Returns { version, positions: Float32Array, normals, uvs, indices: Uint32Array, lods }.
const dec = new TextDecoder('latin1');

export function parseRobloxMesh(buf) {
  try { return parseInner(buf); }
  catch (e) { if (e instanceof RangeError) throw new Error('The mesh file is cut off or damaged.'); throw e; }
}
function parseInner(buf) {
  const bytes = buf instanceof Uint8Array ? buf : new Uint8Array(buf);
  const nl = bytes.indexOf(10);
  const header = dec.decode(bytes.subarray(0, nl)).trim();
  const m = /^version (\d+)\.(\d+)/.exec(header);
  if (!m) throw new Error('Not a Roblox mesh file');
  const major = Number(m[1]);
  const version = `${m[1]}.${m[2]}`;
  if (major === 1) return parseV1(bytes, version);
  const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let p = nl + 1;
  if (major === 2 || major === 3) {
    const hsize = dv.getUint16(p, true);
    const vsize = dv.getUint8(p + 2);
    let numLods = 0, nv, nf;
    if (major === 2) { nv = dv.getUint32(p + 4, true); nf = dv.getUint32(p + 8, true); }
    else { numLods = dv.getUint16(p + 6, true); nv = dv.getUint32(p + 8, true); nf = dv.getUint32(p + 12, true); }
    p += hsize;
    const v = readVerts(dv, p, nv, vsize); p += nv * vsize;
    const indices = readFaces(dv, p, nf); p += nf * 12;
    const lods = []; for (let i = 0; i < numLods; i++) lods.push(dv.getUint32(p + i * 4, true));
    return finish(version, v, indices, lods);
  }
  if (major === 4 || major === 5) {
    const hsize = dv.getUint16(p, true);
    const nv = dv.getUint32(p + 4, true);
    const nf = dv.getUint32(p + 8, true);
    const numLods = dv.getUint16(p + 12, true);
    const numBones = dv.getUint16(p + 14, true);
    p += hsize;
    const v = readVerts(dv, p, nv, 40); p += nv * 40;
    if (numBones > 0) p += nv * 8; // skinning data
    const indices = readFaces(dv, p, nf); p += nf * 12;
    const lods = []; for (let i = 0; i < numLods; i++) lods.push(dv.getUint32(p + i * 4, true));
    return finish(version, v, indices, lods);
  }
  if (major === 6 || major === 7) {
    let v = null, indices = null, lods = [];
    while (p + 16 <= bytes.length) {
      const type = dec.decode(bytes.subarray(p, p + 8));
      const cver = dv.getUint32(p + 8, true);
      const size = dv.getUint32(p + 12, true);
      const d = p + 16;
      if (type === 'COREMESH') {
        if (cver !== 1) throw new Error(`This mesh uses Draco compression (v${version}), which the per-mesh preview can't read yet. Use the item's 3D Explorer instead.`);
        const nv = dv.getUint32(d, true);
        v = readVerts(dv, d + 4, nv, 40);
        const nf = dv.getUint32(d + 4 + nv * 40, true);
        indices = readFaces(dv, d + 8 + nv * 40, nf);
      } else if (type === 'LODS\0\0\0\0') {
        const n = dv.getUint32(d + 3, true);
        for (let i = 0; i < n; i++) lods.push(dv.getUint32(d + 7 + i * 4, true));
      }
      p = d + size;
    }
    if (!v) throw new Error('No geometry found in mesh');
    return finish(version, v, indices, lods);
  }
  throw new Error('Unsupported mesh version ' + version);
}

function readVerts(dv, p, n, size) {
  const pos = new Float32Array(n * 3), nor = new Float32Array(n * 3), uv = new Float32Array(n * 2);
  for (let i = 0; i < n; i++) {
    const o = p + i * size;
    for (let k = 0; k < 3; k++) { pos[i * 3 + k] = dv.getFloat32(o + k * 4, true); nor[i * 3 + k] = dv.getFloat32(o + 12 + k * 4, true); }
    uv[i * 2] = dv.getFloat32(o + 24, true);
    uv[i * 2 + 1] = 1 - dv.getFloat32(o + 28, true);
  }
  return { pos, nor, uv };
}

function readFaces(dv, p, n) {
  const idx = new Uint32Array(n * 3);
  for (let i = 0; i < n * 3; i++) idx[i] = dv.getUint32(p + i * 4, true);
  return idx;
}

// Keep only the highest-detail LOD
function finish(version, v, indices, lods) {
  let idx = indices;
  if (lods.length >= 2 && lods[1] > lods[0]) idx = indices.subarray(lods[0] * 3, lods[1] * 3);
  return { version, positions: v.pos, normals: v.nor, uvs: v.uv, indices: idx, lods: Math.max(1, lods.length - 1) };
}

function parseV1(bytes, version) {
  const text = dec.decode(bytes);
  const lines = text.split(/\r?\n/);
  const scale = version === '1.00' ? 0.5 : 1;
  const nums = (lines[2] || '').match(/-?[\d.]+(?:e[-+]?\d+)?/gi)?.map(Number) || [];
  const count = nums.length / 9;
  const pos = new Float32Array(count * 3), nor = new Float32Array(count * 3), uv = new Float32Array(count * 2);
  for (let i = 0; i < count; i++) {
    const o = i * 9;
    pos.set([nums[o] * scale, nums[o + 1] * scale, nums[o + 2] * scale], i * 3);
    nor.set([nums[o + 3], nums[o + 4], nums[o + 5]], i * 3);
    uv.set([nums[o + 6], 1 - nums[o + 7]], i * 2);
  }
  const idx = new Uint32Array(count); for (let i = 0; i < count; i++) idx[i] = i;
  return { version, positions: pos, normals: nor, uvs: uv, indices: idx, lods: 1 };
}
