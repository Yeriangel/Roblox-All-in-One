#!/usr/bin/env node
// Roblox All-in-One <-> Claude Code bridge (MCP server, no dependencies).
//
// Claude Code starts this file (stdio MCP). It also opens a WebSocket on 127.0.0.1 that the
// Roblox All-in-One extension connects to after you paste the pairing code into its settings.
// When Claude calls a tool, the request goes to the extension, which reads your trades with your
// own Roblox login and Rolimons values, and sends the answer back.
//
// Read-only on purpose: nothing here can accept, decline, counter or send a trade.
//
// Add to Claude Code:  claude mcp add roblox-trades --scope user -- node "<path>/claude-bridge/server.js"
'use strict';
const http = require('http');
const crypto = require('crypto');
const fs = require('fs');
const os = require('os');
const path = require('path');

const VERSION = '1.0.0';
const PORTS = [47811, 47812, 47813, 47814, 47815]; // several Claude Code windows can each run one
const log = (...a) => process.stderr.write('[roblox-trades] ' + a.join(' ') + '\n');

// ---------- pairing code (saved so it survives restarts) ----------
const dir = path.join(os.homedir(), '.roblox-all-in-one');
const tokenFile = path.join(dir, 'claude-pairing-code.txt');
function pairingCode() {
  try { const t = fs.readFileSync(tokenFile, 'utf8').trim(); if (/^RAIO-[A-Z0-9]{4}-[A-Z0-9]{4}$/.test(t)) return t; } catch {}
  const abc = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  const part = () => Array.from(crypto.randomBytes(4), (b) => abc[b % abc.length]).join('');
  const t = `RAIO-${part()}-${part()}`;
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(tokenFile, t + '\n', { mode: 0o600 });
  return t;
}
const TOKEN = pairingCode();

// ---------- minimal WebSocket server ----------
let ext = null; // the connected, paired extension socket
let extInfo = null;
let port = null;
const pending = new Map();

function frame(text) {
  const data = Buffer.from(text);
  const len = data.length;
  const head = len < 126 ? Buffer.from([0x81, len]) : len < 65536 ? Buffer.from([0x81, 126, len >> 8, len & 255]) : Buffer.concat([Buffer.from([0x81, 127]), (() => { const b = Buffer.alloc(8); b.writeBigUInt64BE(BigInt(len)); return b; })()]);
  return Buffer.concat([head, data]);
}
function control(op, payload = Buffer.alloc(0)) { return Buffer.concat([Buffer.from([0x80 | op, payload.length]), payload]); }

function onSocket(sock) {
  let buf = Buffer.alloc(0), paired = false, parts = [];
  const send = (obj) => { try { sock.write(frame(JSON.stringify(obj))); } catch {} };
  const drop = () => {
    if (ext === sock) { ext = null; extInfo = null; for (const [, p] of pending) p.reject(new Error('The extension disconnected.')); pending.clear(); log('extension disconnected'); }
    sock.destroy();
  };
  sock.on('error', drop); sock.on('close', drop); sock.on('end', drop); // http upgrade sockets are half-open by default
  sock.on('data', (chunk) => {
    buf = Buffer.concat([buf, chunk]);
    while (buf.length >= 2) {
      const fin = buf[0] & 0x80, op = buf[0] & 0x0f, masked = buf[1] & 0x80;
      let len = buf[1] & 0x7f, off = 2;
      if (len === 126) { if (buf.length < 4) return; len = buf.readUInt16BE(2); off = 4; }
      else if (len === 127) { if (buf.length < 10) return; len = Number(buf.readBigUInt64BE(2)); off = 10; }
      if (len > 16 * 1024 * 1024) return drop();
      if (!masked) return drop(); // browsers always mask
      if (buf.length < off + 4 + len) return;
      const mask = buf.subarray(off, off + 4);
      const data = Buffer.from(buf.subarray(off + 4, off + 4 + len));
      for (let i = 0; i < data.length; i++) data[i] ^= mask[i & 3];
      buf = buf.subarray(off + 4 + len);
      if (op === 8) { try { sock.write(control(8)); } catch {} return drop(); }
      if (op === 9) { try { sock.write(control(10, data)); } catch {} continue; }
      if (op === 10) continue;
      parts.push(data);
      if (!fin) continue;
      const text = Buffer.concat(parts).toString('utf8'); parts = [];
      let msg; try { msg = JSON.parse(text); } catch { continue; }
      if (!paired) {
        if (msg.type !== 'hello') return drop();
        const given = typeof msg.token === 'string' ? Buffer.from(msg.token.toUpperCase()) : Buffer.alloc(0), want = Buffer.from(TOKEN);
        const ok = given.length === want.length && crypto.timingSafeEqual(given, want); // byte lengths must match first
        if (!ok) { send({ type: 'reject', reason: 'Wrong pairing code' }); log('rejected an extension with a wrong pairing code'); setTimeout(drop, 100); return; }
        paired = true;
        if (ext && ext !== sock) { try { ext.destroy(); } catch {} }
        ext = sock; extInfo = { version: msg.version, user: msg.user || null, at: Date.now() };
        send({ type: 'welcome', server: VERSION });
        log('extension connected' + (msg.user ? ` (signed in as @${msg.user.name})` : ''));
        continue;
      }
      if (msg.type === 'ping') { send({ type: 'pong' }); continue; }
      if (msg.type === 'user') { extInfo.user = msg.user; continue; }
      const p = pending.get(msg.id);
      if (p) { pending.delete(msg.id); msg.error ? p.reject(new Error(msg.error)) : p.resolve(msg.result); }
    }
  });
}

function askExtension(method, params, timeoutMs = 120000) {
  if (!ext) return Promise.reject(new Error(notConnectedText()));
  const id = crypto.randomUUID();
  return new Promise((resolve, reject) => {
    const t = setTimeout(() => { pending.delete(id); reject(new Error('The extension did not answer in time (Roblox may be rate-limiting). Try again with a smaller limit.')); }, timeoutMs);
    pending.set(id, { resolve: (v) => { clearTimeout(t); resolve(v); }, reject: (e) => { clearTimeout(t); reject(e); } });
    try { ext.write(frame(JSON.stringify({ id, method, params }))); } catch (e) { pending.delete(id); clearTimeout(t); reject(e); }
  });
}

function notConnectedText() {
  return [
    'The Roblox All-in-One extension is not connected to Claude yet.',
    'Tell the user to:',
    '1. Open the extension settings (click the extension icon, then Settings) and find "Connect Claude Code" under Rolimons & Trading.',
    '2. Turn it on and paste this pairing code: ' + TOKEN,
    '3. Make sure they are signed in to roblox.com in the same browser.',
    `It connects within about 30 seconds. (Bridge listening on 127.0.0.1:${port || '?'})`
  ].join('\n');
}

const server = http.createServer((req, res) => { res.writeHead(426, { 'Content-Type': 'text/plain' }); res.end('Roblox All-in-One Claude bridge. Connect with the extension.'); });
server.on('upgrade', (req, sock) => {
  const origin = String(req.headers.origin || '');
  const key = req.headers['sec-websocket-key'];
  // Only browser extensions may connect (web pages can't fake their Origin), and only from this computer.
  if (!origin.startsWith('chrome-extension://') || !key || !['127.0.0.1', '::ffff:127.0.0.1', '::1'].includes(sock.remoteAddress)) { sock.end('HTTP/1.1 403 Forbidden\r\n\r\n'); return; }
  const accept = crypto.createHash('sha1').update(key + '258EAFA5-E914-47DA-95CA-C5AB0DC85B11').digest('base64');
  sock.write(`HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Accept: ${accept}\r\n\r\n`);
  sock.setNoDelay(true);
  onSocket(sock);
});
(function listen(i) {
  if (i >= PORTS.length) { log('all bridge ports are busy; close other Claude Code windows using roblox-trades'); return; }
  server.once('error', (e) => { if (e.code === 'EADDRINUSE') listen(i + 1); else log('server error', e.message); });
  server.listen(PORTS[i], '127.0.0.1', () => { port = PORTS[i]; log(`listening on 127.0.0.1:${port}, pairing code ${TOKEN}`); });
})(0);

// ---------- MCP tools ----------
const TOOLS = [
  {
    name: 'connection_status',
    description: 'Check whether the Roblox All-in-One extension is connected and which Roblox account is signed in. If it is not connected, the result explains how the user connects it (including their pairing code). Call this first if another tool says the extension is not connected.',
    inputSchema: { type: 'object', properties: {}, additionalProperties: false }
  },
  {
    name: 'list_trades',
    description: 'List the signed-in user\'s Roblox trades with every item valued by Rolimons. type: "inbound" (trades sent to the user, waiting for them), "outbound" (trades the user sent and is waiting on), "completed" or "inactive". Each trade has both sides from the user\'s point of view (give / get) with each item\'s Rolimons value, RAP, demand, trend and projected/hyped/rare flags, Robux (received Robux counted at 70% after Roblox\'s fee), the value difference and percent, and a value verdict (WIN / LOSS / EVEN). The verdict is value-only: when advising, also weigh demand, trend, projected items (RAP is inflated, avoid receiving them), rare/hyped flags and whether items are valued or only RAP-priced. Read-only.',
    inputSchema: { type: 'object', properties: { type: { type: 'string', enum: ['inbound', 'outbound', 'completed', 'inactive'] }, limit: { type: 'integer', minimum: 1, maximum: 25, description: 'How many trades (newest first). Default 10.' } }, required: ['type'], additionalProperties: false }
  },
  {
    name: 'get_trade',
    description: 'Full valuation of one trade by its trade ID (same shape as one entry of list_trades). Read-only.',
    inputSchema: { type: 'object', properties: { id: { type: 'integer' } }, required: ['id'], additionalProperties: false }
  },
  {
    name: 'item_values',
    description: 'Look up limited items on Rolimons by asset ID, exact name, part of a name, or acronym (e.g. "DC" for Dominus Classic). Returns value, RAP, demand, trend and projected/hyped/rare flags. Use it to evaluate a trade idea the user describes.',
    inputSchema: { type: 'object', properties: { queries: { type: 'array', items: { type: 'string' }, minItems: 1, maxItems: 30 } }, required: ['queries'], additionalProperties: false }
  },
  {
    name: 'my_limiteds',
    description: 'The signed-in user\'s own limited items with Rolimons values and totals (useful for suggesting what they could offer). Read-only.',
    inputSchema: { type: 'object', properties: {}, additionalProperties: false }
  }
];

async function callTool(name, args) {
  if (name === 'connection_status') {
    if (!ext) return notConnectedText();
    return JSON.stringify({ connected: true, extension: extInfo.version, signedInAs: extInfo.user, since: new Date(extInfo.at).toISOString(), port });
  }
  if (!TOOLS.some((t) => t.name === name)) throw new Error('Unknown tool ' + name);
  const result = await askExtension(name, args || {});
  return JSON.stringify(result);
}

// ---------- MCP over stdio (newline-delimited JSON-RPC) ----------
const out = (obj) => process.stdout.write(JSON.stringify(obj) + '\n');
let inbuf = '';
process.stdin.setEncoding('utf8');
process.stdin.on('data', (d) => {
  inbuf += d;
  let i;
  while ((i = inbuf.indexOf('\n')) >= 0) {
    const line = inbuf.slice(0, i).trim(); inbuf = inbuf.slice(i + 1);
    if (line) handle(line);
  }
});
process.stdin.on('end', () => process.exit(0));

async function handle(line) {
  let msg; try { msg = JSON.parse(line); } catch { return out({ jsonrpc: '2.0', id: null, error: { code: -32700, message: 'Parse error' } }); }
  const { id, method, params } = msg;
  if (id === undefined) return; // notification
  try {
    if (method === 'initialize') {
      return out({ jsonrpc: '2.0', id, result: {
        protocolVersion: params?.protocolVersion || '2025-06-18',
        capabilities: { tools: {} },
        serverInfo: { name: 'roblox-trades', version: VERSION },
        instructions: 'Reads the user\'s Roblox trades and Rolimons values through the Roblox All-in-One browser extension. Read-only: it cannot accept, decline or send trades; tell the user to do that themselves on roblox.com. If a tool says the extension is not connected, relay the steps and pairing code it gives.'
      } });
    }
    if (method === 'ping') return out({ jsonrpc: '2.0', id, result: {} });
    if (method === 'tools/list') return out({ jsonrpc: '2.0', id, result: { tools: TOOLS } });
    if (method === 'tools/call') {
      try {
        const text = await callTool(params?.name, params?.arguments);
        return out({ jsonrpc: '2.0', id, result: { content: [{ type: 'text', text }] } });
      } catch (e) {
        return out({ jsonrpc: '2.0', id, result: { content: [{ type: 'text', text: e.message }], isError: true } });
      }
    }
    out({ jsonrpc: '2.0', id, error: { code: -32601, message: 'Method not found: ' + method } });
  } catch (e) {
    out({ jsonrpc: '2.0', id, error: { code: -32603, message: e.message } });
  }
}
