#!/usr/bin/env node
// Live viewport check against the rendered profile page, over CDP.
//
// A plain `--window-size` screenshot lies on Windows: the window is clamped
// wider, then cropped, so the capture looks fine while the page overflows. This
// drives a real headless Chrome, emulates the width, and reads
// documentElement.scrollWidth — which is what AGENTS.md asks for.
//
//   node tools/cdp-viewport.mjs [--widths 360,390] [--url URL] [--port 9333]
//                               [--shot .tmp/page.png]
//
// Needs Node 22+ (global WebSocket) and a Chrome already listening on a
// debugging port. Start one first:
//
//   Windows (PowerShell)
//     & "C:\Program Files\Google\Chrome\Application\chrome.exe" `
//         --headless=new --disable-gpu --remote-debugging-port=9333 `
//         --user-data-dir="$env:TEMP\cdp-profile" about:blank
//   macOS / Linux
//     google-chrome --headless=new --disable-gpu --remote-debugging-port=9333 \
//         --user-data-dir=/tmp/cdp-profile about:blank
//
// Exits non-zero on horizontal overflow or on an image that failed to load.

import fs from 'node:fs';
import path from 'node:path';

const argv = process.argv.slice(2);
const opt = (name, fallback) => {
  const i = argv.indexOf(`--${name}`);
  if (i !== -1 && argv[i + 1]) return argv[i + 1];
  const eq = argv.find((a) => a.startsWith(`--${name}=`));
  return eq ? eq.slice(name.length + 3) : fallback;
};

const PORT = Number(opt('port', process.env.CDP_PORT || 9333));
const URL_ = opt('url', 'https://github.com/CAI991108');
const WIDTHS = opt('widths', '360,390').split(',').map((w) => Number(w.trim())).filter(Boolean);
const SHOT = opt('shot', '');
const SETTLE_MS = 3500;

if (typeof WebSocket !== 'function') {
  console.error('this script needs Node 22+ (global WebSocket)');
  process.exit(2);
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

let targets = null;
for (let i = 0; i < 20; i++) {
  try {
    targets = await (await fetch(`http://127.0.0.1:${PORT}/json/list`)).json();
    if (targets.some((t) => t.type === 'page')) break;
  } catch {}
  await sleep(250);
}
const page = (targets || []).find((t) => t.type === 'page');
if (!page) {
  console.error(`no Chrome page target on 127.0.0.1:${PORT} — start one (see the header of this file).`);
  process.exit(2);
}

const ws = new WebSocket(page.webSocketDebuggerUrl);
const pending = new Map();
const listeners = [];
let seq = 0;

ws.addEventListener('message', (ev) => {
  const msg = JSON.parse(ev.data);
  if (msg.id && pending.has(msg.id)) {
    const { resolve, reject } = pending.get(msg.id);
    pending.delete(msg.id);
    msg.error ? reject(new Error(JSON.stringify(msg.error))) : resolve(msg.result);
  } else if (msg.method) {
    const i = listeners.findIndex((l) => l.method === msg.method);
    if (i !== -1) listeners.splice(i, 1)[0].resolve(msg.params);
  }
});
await new Promise((res, rej) => {
  ws.addEventListener('open', res, { once: true });
  ws.addEventListener('error', () => rej(new Error('websocket failed')), { once: true });
});

const send = (method, params = {}) =>
  new Promise((resolve, reject) => {
    const id = ++seq;
    pending.set(id, { resolve, reject });
    ws.send(JSON.stringify({ id, method, params }));
  });
const once = (method, timeout = 25000) =>
  new Promise((resolve, reject) => {
    const l = { method, resolve };
    listeners.push(l);
    setTimeout(() => {
      const i = listeners.indexOf(l);
      if (i !== -1) {
        listeners.splice(i, 1);
        reject(new Error(`timeout waiting for ${method}`));
      }
    }, timeout);
  });

await send('Page.enable');
await send('Runtime.enable');

const probe = `JSON.stringify((() => {
  const de = document.documentElement;
  const body = document.querySelector('.markdown-body') || document.body;
  const imgs = [...body.querySelectorAll('img')];
  const broken = imgs.filter(i => i.complete && i.naturalWidth === 0).map(i => (i.alt || i.src).slice(0, 50));
  const overflowing = [...body.querySelectorAll('*')]
    .filter(e => e.getBoundingClientRect().right > de.clientWidth + 1 || e.getBoundingClientRect().left < -1)
    .map(e => e.tagName + (e.className ? '.' + String(e.className).split(' ')[0].slice(0, 24) : ''))
    .slice(0, 5);
  return {
    scrollWidth: de.scrollWidth,
    clientWidth: de.clientWidth,
    images: imgs.length,
    broken,
    overflowing,
  };
})())`;

const failures = [];
for (const width of WIDTHS) {
  await send('Emulation.setDeviceMetricsOverride', {
    width,
    height: 900,
    deviceScaleFactor: 2,
    mobile: width < 600,
    screenWidth: width,
    screenHeight: 900,
  });
  const loaded = once('Page.loadEventFired');
  await send('Page.navigate', { url: URL_ });
  await loaded.catch(() => {});
  await sleep(SETTLE_MS);

  const { result } = await send('Runtime.evaluate', { expression: probe, returnByValue: true });
  const data = JSON.parse(result.value);
  const overflow = data.scrollWidth > data.clientWidth;
  const ok = !overflow && data.broken.length === 0;
  console.log(
    `${ok ? 'PASS' : 'FAIL'}  ${String(width).padStart(4)} px  scrollWidth ${data.scrollWidth} / ${data.clientWidth}` +
      `  images ${data.images}  broken ${data.broken.length}`,
  );
  if (!ok) {
    failures.push(width);
    if (overflow) console.log(`      overflow: ${data.overflowing.join(', ') || '(unnamed)'}`);
    if (data.broken.length) console.log(`      broken: ${data.broken.join(', ')}`);
  }
  if (SHOT) {
    const shot = await send('Page.captureScreenshot', { format: 'png', captureBeyondViewport: false });
    const out = SHOT.replace(/\.png$/i, '') + (WIDTHS.length > 1 ? `-${width}` : '') + '.png';
    fs.mkdirSync(path.dirname(out), { recursive: true });
    fs.writeFileSync(out, Buffer.from(shot.data, 'base64'));
    console.log(`      shot → ${out}`);
  }
}

ws.close();
console.log(failures.length ? `\n${failures.length} width(s) failed` : `\nall widths clean (${WIDTHS.join(', ')} px)`);
process.exit(failures.length ? 1 : 0);
