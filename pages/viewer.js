import * as THREE from '../lib/three.module.js';
import { OrbitControls } from '../lib/OrbitControls.js';
import { OBJLoader } from '../lib/OBJLoader.js';
import { MTLLoader } from '../lib/MTLLoader.js';
import { parseRobloxMesh } from './meshparse.js';

const params = new URLSearchParams(location.search);
const src = params.get('src');
const name = (params.get('name') || 'model').replace(/[\\/:*?"<>|]+/g, '_');
const assetId = params.get('id') || '';
const $ = (id) => document.getElementById(id);
const status = $('status');

const hashUrl = (h) => {
  if (/^https?:/.test(h)) return h;
  let i = 31;
  for (const c of h) i ^= c.charCodeAt(0);
  return `https://t${i % 8}.rbxcdn.com/${h}`;
};

const stage = $('stage');
const renderer = new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true });
renderer.setPixelRatio(devicePixelRatio);
renderer.outputColorSpace = THREE.SRGBColorSpace;
stage.append(renderer.domElement);
const scene = new THREE.Scene();
scene.background = new THREE.Color(0x101216);
const camera = new THREE.PerspectiveCamera(40, 1, 0.01, 1000);
const controls = new OrbitControls(camera, renderer.domElement);
controls.enableDamping = true;
scene.add(new THREE.HemisphereLight(0xffffff, 0x444455, 1.6));
const key = new THREE.DirectionalLight(0xffffff, 1.6); key.position.set(3, 5, 4); scene.add(key);
const rim = new THREE.DirectionalLight(0xffffff, 0.6); rim.position.set(-4, 2, -3); scene.add(rim);

function resize() {
  const w = stage.clientWidth, h = stage.clientHeight;
  renderer.setSize(w, h); camera.aspect = w / h; camera.updateProjectionMatrix();
}
addEventListener('resize', resize); resize();
renderer.setAnimationLoop(() => { controls.update(); renderer.render(scene, camera); });

let model, objText, mtlText, homePos, homeTarget, thumbCamera = null;
const texBlobs = {}; // hash -> Blob
const origMaps = new Map();

function save(blob, filename) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob); a.download = filename; a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 20000);
}

// ---- per-mesh mode: the Roblox page posts the raw .mesh bytes (+ candidate textures) to this frame ----
let meshMat = null;
function loadMesh() {
  status.textContent = 'Waiting for mesh data…';
  return new Promise((resolve, reject) => {
    addEventListener('message', (e) => {
      if (e.origin !== 'https://www.roblox.com' || !e.data?.raioMesh) return;
      try {
        const mesh = parseRobloxMesh(new Uint8Array(e.data.raioMesh));
        const g = new THREE.BufferGeometry();
        g.setAttribute('position', new THREE.BufferAttribute(mesh.positions, 3));
        g.setAttribute('normal', new THREE.BufferAttribute(mesh.normals, 3));
        g.setAttribute('uv', new THREE.BufferAttribute(mesh.uvs, 2));
        g.setIndex(new THREE.BufferAttribute(mesh.indices, 1));
        meshMat = new THREE.MeshStandardMaterial({ color: 0xd8dbe0, roughness: 0.7, metalness: 0.05, side: THREE.DoubleSide });
        const m = new THREE.Mesh(g, meshMat);
        m.name = 'Mesh v' + mesh.version;
        const grp = new THREE.Group(); grp.add(m);
        for (const t of e.data.textures || []) texBlobs[t.id] = new Blob([t.bytes], { type: 'image/png' });
        objText = toObj(mesh, name);
        mtlText = '';
        extraStats = [['Mesh format', 'v' + mesh.version], ['LOD levels', String(mesh.lods)]];
        resolve(grp);
      } catch (err) { reject(err); }
    });
    parent.postMessage({ raioViewerReady: true }, 'https://www.roblox.com');
  });
}

function toObj(mesh, label) {
  const out = [`# ${label} — exported by Roblox All-in-One`, `o ${label.replace(/\s+/g, '_')}`];
  const p = mesh.positions, n = mesh.normals, t = mesh.uvs, idx = mesh.indices;
  for (let i = 0; i < p.length; i += 3) out.push(`v ${p[i]} ${p[i + 1]} ${p[i + 2]}`);
  for (let i = 0; i < t.length; i += 2) out.push(`vt ${t[i]} ${t[i + 1]}`);
  for (let i = 0; i < n.length; i += 3) out.push(`vn ${n[i]} ${n[i + 1]} ${n[i + 2]}`);
  for (let i = 0; i < idx.length; i += 3) {
    const a = idx[i] + 1, b = idx[i + 1] + 1, c = idx[i + 2] + 1;
    out.push(`f ${a}/${a}/${a} ${b}/${b}/${b} ${c}/${c}/${c}`);
  }
  return out.join('\n');
}

let extraStats = [];
async function load() {
  const obj = params.get('mode') === 'mesh' ? await loadMesh() : await loadThumb3d();
  present(obj);
}

async function loadThumb3d() {
  if (!src) throw new Error('No model source given');
  const meta = await (await fetch(src)).json();
  thumbCamera = meta.camera || null;
  const [objRes, mtlRes] = await Promise.all([fetch(hashUrl(meta.obj)), fetch(hashUrl(meta.mtl))]);
  objText = await objRes.text();
  mtlText = await mtlRes.text();
  for (const h of meta.textures || []) {
    try { texBlobs[h.split('/').pop()] = await (await fetch(hashUrl(h))).blob(); } catch {}
  }
  const manager = new THREE.LoadingManager();
  const texUrls = {}; // one object URL per texture, reused
  manager.setURLModifier((url) => {
    const h = url.split('/').pop();
    if (!texBlobs[h]) return url;
    return (texUrls[h] ||= URL.createObjectURL(texBlobs[h]));
  });
  const mtl = new MTLLoader(manager).parse(mtlText, '');
  mtl.preload();
  const obj = new OBJLoader(manager).setMaterials(mtl).parse(objText);
  // Roblox's files say "map_d <same texture>", meaning: use the texture's own transparency. three.js reads an
  // alphaMap from the GREEN colour instead, so every dark part (black horns, wings, the dark half of a limb)
  // turned invisible. Drop the alphaMap; the colour texture's real alpha does the job.
  obj.traverse((m) => {
    if (!m.isMesh) return;
    for (const mat of [].concat(m.material)) if (mat.alphaMap) { mat.alphaMap = null; mat.transparent = true; mat.needsUpdate = true; }
  });
  return obj;
}

// Ghost = every part half see-through (to look inside a model or behind accessories).
// Normal = how Roblox draws it: on body parts ("Player…") a texture's see-through areas show the skin colour
// underneath (not holes); on accessories ("Handle…") see-through areas are cut out cleanly. Everything is solid.
const ghostOrig = new Map();
const GHOST_OPACITY = 0.35;
const BLEND = '#ifdef USE_MAP\n\tvec4 sampledDiffuseColor = texture2D( map, vMapUv );\n\tdiffuseColor.rgb = mix( diffuseColor.rgb, sampledDiffuseColor.rgb, sampledDiffuseColor.a );\n#endif';
function blendInto(mat, on) {
  mat.userData.raioBlend = on;
  if (!mat.userData.raioPatched) {
    mat.userData.raioPatched = true;
    const prev = mat.onBeforeCompile;
    mat.onBeforeCompile = (sh, r) => {
      prev?.call(mat, sh, r);
      if (mat.userData.raioBlend) sh.fragmentShader = sh.fragmentShader.replace('#include <map_fragment>', BLEND);
    };
    mat.customProgramCacheKey = () => 'raio-blend-' + (mat.userData.raioBlend ? 1 : 0);
  }
}
// How much of a part would survive a see-through cut: sample the texture's alpha where the part's
// triangles actually point (their UVs), not the whole picture (empty atlas space doesn't count).
const alphaPix = new Map(); // image -> { w, h, data }
function pixelsOf(img) {
  if (alphaPix.has(img)) return alphaPix.get(img);
  const w = Math.min(512, img.width || img.naturalWidth || 0), h = Math.min(512, img.height || img.naturalHeight || 0);
  if (!w || !h) return null;
  const c = document.createElement('canvas'); c.width = w; c.height = h;
  const g = c.getContext('2d', { willReadFrequently: true });
  g.drawImage(img, 0, 0, w, h);
  const px = { w, h, data: g.getImageData(0, 0, w, h).data };
  alphaPix.set(img, px);
  return px;
}
function keptShare(mesh, mat, group) {
  const img = mat.map?.image;
  const uv = mesh.geometry.attributes.uv;
  if (!img || !uv) return 1;
  const px = pixelsOf(img);
  if (!px) return 1;
  const idx = mesh.geometry.index;
  const start = group ? group.start : 0;
  const end = group ? Math.min(group.start + group.count, idx ? idx.count : uv.count) : (idx ? idx.count : uv.count);
  const tris = Math.floor((end - start) / 3);
  if (!tris) return 1;
  // ~3000 samples spread inside the triangles (a 2-triangle hair card still gets a fair test)
  const per = Math.max(1, Math.min(64, Math.floor(3000 / tris)));
  const step = Math.max(1, Math.floor(tris / 3000));
  const ia = [0, 0, 0];
  let kept = 0, n = 0;
  for (let t = 0; t < tris; t += step) {
    for (let k = 0; k < 3; k++) ia[k] = idx ? idx.getX(start + t * 3 + k) : start + t * 3 + k;
    for (let s = 0; s < per; s++) {
      // low-discrepancy point in the triangle
      let a = ((s + 0.5) * 0.7548776662) % 1, b = ((s + 0.5) * 0.5698402910) % 1;
      if (a + b > 1) { a = 1 - a; b = 1 - b; }
      const c = 1 - a - b;
      let u = a * uv.getX(ia[0]) + b * uv.getX(ia[1]) + c * uv.getX(ia[2]);
      let v = a * uv.getY(ia[0]) + b * uv.getY(ia[1]) + c * uv.getY(ia[2]);
      u = (u % 1 + 1) % 1; v = (v % 1 + 1) % 1;
      const x = Math.min(px.w - 1, Math.floor(u * px.w));
      const y = Math.min(px.h - 1, Math.floor((mat.map.flipY === false ? v : 1 - v) * px.h));
      if (px.data[(y * px.w + x) * 4 + 3] >= 128) kept++;
      n++;
    }
  }
  return n ? kept / n : 1;
}
const solidMode = new Map(); // material -> 'opaque' | 'cut' | 'blend'
function modeFor(mesh, mat, group) {
  if (solidMode.has(mat)) return solidMode.get(mat);
  const orig = ghostOrig.get(mat);
  let mode;
  if (!orig.transparent && !mat.alphaMap) mode = 'opaque'; // the file draws it solid: so do we
  else if (/^player/i.test(mesh.name || '')) mode = 'blend'; // body: see-through areas show the skin colour
  else if (!mat.map?.image) mode = 'opaque';
  else {
    // Accessories and layered clothing: clean cut-out holes (lace, feathers, hair cards) as long as a fair
    // part stays. Some textures (often layered clothing) carry a low alpha almost everywhere: a cut would
    // erase the whole part, so those are drawn solid.
    const share = keptShare(mesh, mat, group);
    mode = share >= 0.15 ? 'cut' : 'opaque';
  }
  solidMode.set(mat, mode);
  return mode;
}
function applyGhost(on) {
  model?.traverse((m) => {
    if (!m.isMesh) return;
    const mats = [].concat(m.material);
    const groups = Array.isArray(m.material) ? m.geometry.groups : [null];
    mats.forEach((mat, gi) => {
      if (!ghostOrig.has(mat)) ghostOrig.set(mat, { transparent: mat.transparent, opacity: mat.opacity, depthWrite: mat.depthWrite, alphaTest: mat.alphaTest, alphaMap: mat.alphaMap });
      const orig = ghostOrig.get(mat);
      const mode = modeFor(m, mat, groups.find((g) => g && g.materialIndex === gi) || null);
      // Both views draw parts the same way (holes cut, body textures over the skin colour). Ghost then makes
      // every part half see-through, so you can look through the hair, coats and bodies at what is behind.
      Object.assign(mat, on
        // three.js tests the cut against texture alpha × opacity, so the cut level scales with the ghost opacity
        ? { transparent: true, opacity: GHOST_OPACITY, depthWrite: false, alphaTest: mode === 'cut' ? 0.5 * GHOST_OPACITY : 0, alphaMap: null }
        : { transparent: false, opacity: 1, depthWrite: true, alphaTest: mode === 'cut' ? 0.5 : 0, alphaMap: mode === 'opaque' ? null : orig.alphaMap });
      blendInto(mat, mode === 'blend');
      mat.needsUpdate = true;
    });
  });
}
function texturesReady(obj, ms = 6000) {
  const imgs = [];
  obj.traverse((m) => { if (m.isMesh) [].concat(m.material).forEach((mat) => mat.map && imgs.push(mat.map)); });
  const t0 = Date.now();
  return new Promise((res) => {
    const tick = () => {
      if (imgs.every((t) => t.image && (t.image.complete !== false) && (t.image.width || t.image.naturalWidth)) || Date.now() - t0 > ms) res();
      else setTimeout(tick, 100);
    };
    tick();
  });
}

function present(obj) {
  model = obj;
  scene.add(obj);
  // Remember the file's own settings first; pick each part's mode once the textures can be sampled
  obj.traverse((m) => { if (m.isMesh) [].concat(m.material).forEach((mat) => { if (!ghostOrig.has(mat)) ghostOrig.set(mat, { transparent: mat.transparent, opacity: mat.opacity, depthWrite: mat.depthWrite, alphaTest: mat.alphaTest, alphaMap: mat.alphaMap }); }); });
  texturesReady(obj).then(() => { if (model === obj) applyGhost($('ghost').classList.contains('on')); });

  // Frame the model
  const box = new THREE.Box3().setFromObject(obj);
  const size = box.getSize(new THREE.Vector3()).length() || 1;
  const center = box.getCenter(new THREE.Vector3());
  controls.target.copy(center);
  // Roblox avatars face -Z, so the front view is from -Z. Roblox's own thumbnail camera wins when given.
  let dir = new THREE.Vector3(0.55, 0.3, -0.75);
  const cp = thumbCamera?.position;
  if (cp && [cp.x, cp.y, cp.z].every(Number.isFinite)) {
    const d = new THREE.Vector3(cp.x, cp.y, cp.z).sub(center);
    if (d.lengthSq() > 1e-6) dir = d.normalize().multiplyScalar(Math.hypot(0.55, 0.3, 0.75));
  }
  camera.position.copy(center).add(dir.multiplyScalar(size));
  camera.near = size / 200; camera.far = size * 50; camera.updateProjectionMatrix();
  homePos = camera.position.clone(); homeTarget = center.clone();

  // Stats + mesh list
  let verts = 0, tris = 0;
  const meshes = $('meshes');
  obj.traverse((m) => {
    if (!m.isMesh) return;
    const g = m.geometry;
    const v = g.attributes.position.count;
    verts += v; tris += g.index ? g.index.count / 3 : v / 3;
    const mats = Array.isArray(m.material) ? m.material : [m.material];
    mats.forEach((mat) => { origMaps.set(mat, mat.map); mat.side = THREE.DoubleSide; });
    const b = document.createElement('button');
    b.textContent = (m.name || 'Mesh') + ` (${Math.round(g.index ? g.index.count / 3 : v / 3).toLocaleString()} tris)`;
    b.className = 'on';
    b.onclick = () => { m.visible = !m.visible; b.classList.toggle('on', m.visible); };
    meshes.append(b);
  });
  const s = box.getSize(new THREE.Vector3());
  $('stats').innerHTML = '';
  for (const [k, v] of [['Asset ID', assetId], ['Triangles', Math.round(tris).toLocaleString()], ['Vertices', verts.toLocaleString()], ['Size', `${s.x.toFixed(2)} × ${s.y.toFixed(2)} × ${s.z.toFixed(2)}`], ['Textures', String(Object.keys(texBlobs).length)], ...extraStats]) {
    const a = document.createElement('span'); a.textContent = k;
    const b = document.createElement('span'); b.textContent = v;
    $('stats').append(a, b);
  }

  // Texture list
  for (const [h, blob] of Object.entries(texBlobs)) {
    const row = document.createElement('div'); row.className = 'tex';
    const img = document.createElement('img'); img.src = URL.createObjectURL(blob);
    const info = document.createElement('div');
    img.onload = () => { info.textContent = `${img.naturalWidth}×${img.naturalHeight}`; info.append(document.createElement('br'), dl); };
    const dl = document.createElement('button'); dl.textContent = 'Download';
    dl.onclick = () => save(blob, `${name}_texture_${h.slice(0, 8)}.png`);
    row.append(img, info); $('textures').append(row);
    if (meshMat) {
      // In per-mesh mode the user picks which texture to wrap onto the mesh
      const apply = document.createElement('button'); apply.textContent = 'Apply';
      apply.onclick = () => {
        const tex = new THREE.TextureLoader().load(img.src);
        tex.colorSpace = THREE.SRGBColorSpace;
        meshMat.map = tex; meshMat.color.set(0xffffff); meshMat.needsUpdate = true;
        origMaps.set(meshMat, tex);
      };
      img.addEventListener('load', () => info.append(' ', apply));
    }
  }
  if (meshMat && !Object.keys(texBlobs).length) $('textures').textContent = 'No textures found next to this mesh.';
  if (meshMat) { $('dlMtl').remove(); $('dlAll').remove(); $('dlObj').textContent = 'Download as OBJ'; }
  status.remove();
}

$('wire').onclick = (e) => {
  const on = e.target.classList.toggle('on');
  model?.traverse((m) => { if (m.isMesh) [].concat(m.material).forEach((mat) => { mat.wireframe = on; }); });
};
$('tex').onclick = (e) => {
  const on = e.target.classList.toggle('on');
  for (const [mat, map] of origMaps) { mat.map = on ? map : null; mat.needsUpdate = true; }
};
$('spin').onclick = (e) => { controls.autoRotate = e.target.classList.toggle('on'); };
if (params.get('spin') === '1') { controls.autoRotate = true; $('spin').classList.add('on'); }
$('ghost').onclick = (e) => applyGhost(e.target.classList.toggle('on'));
$('bg').onclick = (e) => { scene.background.set(e.target.classList.toggle('on') ? 0xe9ebef : 0x101216); };
$('reset').onclick = () => {
  if (!homePos) return;
  camera.position.copy(homePos); controls.target.copy(homeTarget);
  controls.update(); // keep damping from carrying the old spin into the reset view
};
$('shot').onclick = () => renderer.domElement.toBlob((b) => save(b, `${name}_${assetId}.png`));
$('dlObj').onclick = () => objText && save(new Blob([objText], { type: 'text/plain' }), `${name}_${assetId}.obj`);
$('dlMtl').onclick = () => mtlText && save(new Blob([mtlText], { type: 'text/plain' }), `${name}_${assetId}.mtl`);
$('dlAll').onclick = async () => {
  if (!objText) return;
  // Rewrite texture references to readable filenames so the files work together after download
  let mtl = mtlText;
  const files = [];
  Object.entries(texBlobs).forEach(([h, blob], i) => {
    const fn = `${name}_${assetId}_tex${i + 1}.png`;
    mtl = mtl.split(h).join(fn);
    files.push([blob, fn]);
  });
  const obj = objText.replace(/^mtllib .*/m, `mtllib ${name}_${assetId}.mtl`);
  save(new Blob([obj], { type: 'text/plain' }), `${name}_${assetId}.obj`);
  save(new Blob([mtl], { type: 'text/plain' }), `${name}_${assetId}.mtl`);
  for (const [blob, fn] of files) { await new Promise((r) => setTimeout(r, 250)); save(blob, fn); }
};

load().catch((e) => { status.textContent = 'Could not load the model: ' + e.message; });
