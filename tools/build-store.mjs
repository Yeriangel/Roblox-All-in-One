// Builds the Chrome Web Store zip: node tools/build-store.mjs
// Your own copy (loaded unpacked from this folder) keeps the GitHub updater. The store copy:
//  - is built from the last commit (git archive HEAD), so it matches what is on GitHub,
//  - leaves out the updater helper, the Claude bridge server, the Premium server, tools, store assets and docs,
//  - cuts every block between STORE-STRIP-START and STORE-STRIP-END (and lines ending in STORE-STRIP-LINE):
//    the GitHub update check, the updater helper calls and the Claude bridge,
//  - drops the "nativeMessaging" permission (only the updater helper used it) and shortens the description,
//  - sets STORE_BUILD in features.js, so the settings for those features are hidden too.
// Output: dist/Roblox-All-in-One-store-<version>.zip with manifest.json at the top (what the store wants).
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const LEAVE_OUT = ['updater', 'claude-bridge', 'premium-server', 'tools', 'store', 'HOW TO INSTALL.txt', '.gitignore', '.gitattributes'];
const STORE_DESCRIPTION = 'Roblox toolkit: asset inspector, 3D viewer, server regions, account switcher, Rolimons values, trade tools and more.';
// Must not be in the store copy: self-updating, the native helper, the Claude bridge
const FORBIDDEN = /api\.github\.com|sendNativeMessage|connectNative|com\.raio\.updater|claude-bridge|BRIDGE_PORTS|STORE-STRIP/;

const fail = (m) => { console.error('Build stopped: ' + m); process.exit(1); };
// Git for Windows may not be on Node's PATH
const GIT = ['git', 'C:\\Program Files\\Git\\cmd\\git.exe'].find((g) => { try { execFileSync(g, ['--version'], { stdio: 'ignore' }); return true; } catch { return false; } });
if (!GIT) fail('git was not found');
const git = (...a) => execFileSync(GIT, a, { cwd: root, encoding: 'utf8' });
const tar = process.platform === 'win32' ? path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'tar.exe') : 'bsdtar';

const dirty = git('status', '--porcelain').split('\n').filter((l) => l.trim() && !/ (dist|store|tools)\//.test(l));
if (dirty.length) console.warn(`Note: ${dirty.length} uncommitted change(s) are NOT in this zip (it is built from the last commit):\n  ${dirty.join('\n  ')}`);

// 1. Last commit -> dist/store
const dist = path.join(root, 'dist'), out = path.join(dist, 'store'), tmpTar = path.join(dist, 'head.tar');
fs.rmSync(out, { recursive: true, force: true });
fs.mkdirSync(out, { recursive: true });
git('archive', '--format=tar', '-o', tmpTar, 'HEAD');
execFileSync(tar, ['-x', '-f', tmpTar, '-C', out]);
fs.rmSync(tmpTar);
for (const f of fs.readdirSync(out)) if (LEAVE_OUT.includes(f) || /\.md$/i.test(f)) fs.rmSync(path.join(out, f), { recursive: true, force: true });

// 2. Cut the store-strip blocks
const walk = (d) => fs.readdirSync(d, { withFileTypes: true }).flatMap((e) => e.isDirectory() ? walk(path.join(d, e.name)) : [path.join(d, e.name)]);
const BLOCK_JS = /^[ \t]*\/\/ STORE-STRIP-START[^\n]*\n[\s\S]*?^[ \t]*\/\/ STORE-STRIP-END[^\n]*\n/gm;
const BLOCK_HTML = /^[ \t]*<!-- STORE-STRIP-START -->[^\n]*\n[\s\S]*?^[ \t]*<!-- STORE-STRIP-END -->[^\n]*\n/gm;
const LINE = /^[^\n]*\/\/ STORE-STRIP-LINE[^\n]*\n/gm;
const cut = [];
for (const f of walk(out).filter((f) => /\.(js|html)$/.test(f) && !f.includes(path.sep + 'lib' + path.sep))) {
  const before = fs.readFileSync(f, 'utf8');
  const after = before.replace(BLOCK_JS, '').replace(BLOCK_HTML, '').replace(LINE, '');
  if (after !== before) { fs.writeFileSync(f, after); cut.push(f); }
  if (FORBIDDEN.test(after)) fail(`${path.relative(out, f)} still has updater or bridge code: ${after.match(FORBIDDEN)[0]}`);
}
for (const f of cut.filter((f) => f.endsWith('.js'))) {
  try { execFileSync(process.execPath, ['--check', f], { stdio: 'pipe' }); }
  catch (e) { fail(`${path.relative(out, f)} is broken after cutting: ${String(e.stderr).split('\n').slice(0, 4).join(' ')}`); }
}

// 3. Manifest and the store flag
const manifest = JSON.parse(fs.readFileSync(path.join(out, 'manifest.json'), 'utf8'));
manifest.permissions = manifest.permissions.filter((p) => p !== 'nativeMessaging');
if (STORE_DESCRIPTION.length > 132) fail('the store allows 132 characters in the description');
manifest.description = STORE_DESCRIPTION;
fs.writeFileSync(path.join(out, 'manifest.json'), JSON.stringify(manifest, null, 2) + '\n');
const fp = path.join(out, 'features.js');
const feat = fs.readFileSync(fp, 'utf8');
if (!feat.includes('const STORE_BUILD = false;')) fail('features.js: STORE_BUILD line not found');
fs.writeFileSync(fp, feat.replace('const STORE_BUILD = false;', 'const STORE_BUILD = true;'));

// 4. Every file the manifest and pages point at must be there
const need = new Set([manifest.background.service_worker, manifest.action.default_popup, manifest.options_page,
  ...Object.values(manifest.icons), ...manifest.content_scripts.flatMap((c) => [...(c.js || []), ...(c.css || [])])]);
for (const f of walk(out).filter((f) => f.endsWith('.html'))) {
  for (const m of fs.readFileSync(f, 'utf8').matchAll(/<(?:script|link)[^>]+(?:src|href)="([^"#?:]+)"/g)) need.add(path.relative(out, path.resolve(path.dirname(f), m[1])));
}
for (const x of fs.readFileSync(path.join(out, 'background.js'), 'utf8').match(/importScripts\(([^)]*)\)/)?.[1].match(/'[^']+'/g) || []) need.add(x.slice(1, -1));
const missing = [...need].filter((f) => !fs.existsSync(path.join(out, f)));
if (missing.length) fail('missing files: ' + missing.join(', '));

// 5. Zip with manifest.json at the top (Windows' own tar writes a zip when the name ends in .zip)
const zip = path.join(dist, `Roblox-All-in-One-store-${manifest.version}.zip`);
fs.rmSync(zip, { force: true });
execFileSync(tar, ['-a', '-c', '-f', zip, '-C', out, ...fs.readdirSync(out)], { stdio: 'inherit' });
console.log(`${walk(out).length} files, ${cut.length} trimmed -> ${path.relative(root, zip)} (${Math.round(fs.statSync(zip).size / 1024)} KB)`);
