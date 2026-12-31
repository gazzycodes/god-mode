// Starts a real Chrome with the extension loaded and serves test pages under
// whatever web address a test asks for, so site rules behave as they would live.
import { createRequire } from 'node:module';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
let pw; try { pw = require('playwright'); } catch { pw = require('/opt/node-tools/node_modules/playwright'); }
export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const PAGES = path.join(ROOT, 'tests/pages');
const CHROME = process.env.CHROME || path.join(os.homedir(), 'chrome/chrome-linux64/chrome');
export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

export async function start({ width = 1440, height = 860, scale = 1, routes = {}, args = [], ext = ROOT, profile, motion, bare } = {}) {
  const dir = profile || fs.mkdtempSync(path.join(os.tmpdir(), 'gm-'));
  // Chrome only runs unpacked extensions while developer mode is on, as it is for anyone who loads this one.
  if (!profile) { fs.mkdirSync(path.join(dir, 'Default'), { recursive: true }); fs.writeFileSync(path.join(dir, 'Default/Preferences'), JSON.stringify({ extensions: { ui: { developer_mode: true } } })); }
  const ctx = await pw.chromium.launchPersistentContext(dir, {
    executablePath: CHROME, headless: false, viewport: { width, height }, deviceScaleFactor: scale, reducedMotion: motion || 'no-preference',
    args: ['--headless=new', ...(bare ? ['--enable-unsafe-extension-debugging'] : [`--disable-extensions-except=${ext}`, `--load-extension=${ext}`]), '--no-sandbox', '--enable-unsafe-swiftshader', '--use-angle=swiftshader', '--autoplay-policy=no-user-gesture-required', '--hide-scrollbars=false', ...args],
    ignoreDefaultArgs: ['--disable-extensions', '--hide-scrollbars'],
  });
  const type = { mp4: 'video/mp4', jpg: 'image/jpeg', woff2: 'font/woff2', html: 'text/html; charset=utf-8', js: 'text/javascript', css: 'text/css', webm: 'video/webm', svg: 'image/svg+xml', png: 'image/png' };
  for (const [host, file] of Object.entries(routes)) {
    await ctx.route((u) => u.host === host, (r) => {
      const p = new URL(r.request().url()).pathname;
      const spec = typeof file === 'string' ? { file } : file;
      const at = spec.dir ? path.join(ROOT, spec.dir) : PAGES;      // { dir, base }: a folder served under a path, like GitHub Pages
      const local = path.join(at, spec.base ? p.replace(spec.base, '/') : p);
      const f = p !== '/' && fs.existsSync(local) && fs.statSync(local).isFile() ? local : path.join(at, spec.file || 'index.html');
      r.fulfill({ body: fs.readFileSync(f), contentType: type[f.split('.').pop()], headers: spec.headers || {} });
    });
  }
  const stop = async () => { await ctx.close(); if (!profile) fs.rmSync(dir, { recursive: true, force: true }); };
  // bare: a Chrome without the extension, which can be installed later, like a person would.
  if (bare) return { ctx, dir, stop, install: async () => (await ctx.browser().newBrowserCDPSession()).send('Extensions.loadUnpacked', { path: ext }) };
  let sw = ctx.serviceWorkers()[0] || await ctx.waitForEvent('serviceworker', { timeout: 15000 });
  await sleep(700);
  for (const p of ctx.pages()) if (p.url().includes('welcome')) await p.close().catch(() => {});
  const id = new URL(sw.url()).host;
  return { ctx, sw, id, dir, stop };
}

// Run code inside the extension's own world of a page, to look at its state.
export async function inside(page, fn, arg) {
  const cdp = page._gm ||= await page.context().newCDPSession(page);
  if (!cdp._ctx) { cdp._ctx = []; cdp.on('Runtime.executionContextCreated', ({ context: c }) => { if (c.auxData?.type === 'isolated' && c.origin.startsWith('chrome-extension')) cdp._ctx.push(c); else if (c.auxData?.type === 'isolated' && c.name === 'God Mode') cdp._ctx.push(c); }); cdp.on('Runtime.executionContextsCleared', () => { cdp._ctx = []; }); await cdp.send('Runtime.enable'); await sleep(80); }
  const frame = (await cdp.send('Page.getFrameTree')).frameTree.frame.id;
  const c = cdp._ctx.filter((x) => x.auxData.frameId === frame).sort((a, b) => a.id - b.id).at(-1);
  if (!c) throw new Error('extension world not found');
  const r = await cdp.send('Runtime.evaluate', { contextId: c.id, expression: `(${fn})(${JSON.stringify(arg ?? null)})`, awaitPromise: true, returnByValue: true });
  if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description || r.exceptionDetails.text);
  return r.result.value;
}
export const hold = (page) => page.keyboard.down('Backquote');
export const letGo = (page) => page.keyboard.up('Backquote');
export async function opened(page, ms = 6000) {
  const t = Date.now();
  while (Date.now() - t < ms) { if (await inside(page, () => !!(globalThis.GM?.lens?.state && globalThis.GM.lens.hud?.host.isConnected && globalThis.GM.lens.state.t > 0))) return true; await sleep(30); }
  return false;
}
export async function closed(page, ms = 4000) {
  const t = Date.now();
  while (Date.now() - t < ms) { if (await inside(page, () => !globalThis.GM?.lens?.state)) return true; await sleep(20); }
  return false;
}

// A real flick is over in a tenth of a second. Software drawing in a test machine is
// far slower than that, so the events carry their own clock.
export async function fling(page, from, to, ms = 90) {
  const cdp = page._gm;
  const t0 = Date.now() / 1000;
  const send = (type, x, y, t, buttons) => cdp.send('Input.dispatchMouseEvent', { type, x, y, button: 'left', buttons, clickCount: 1, timestamp: t0 + t / 1000, pointerType: 'mouse' });
  await send('mousePressed', from.x, from.y, 0, 1);
  const all = [];
  for (let i = 1; i <= 5; i++) all.push(send('mouseMoved', from.x + (to.x - from.x) * i / 5, from.y + (to.y - from.y) * i / 5, ms * i / 5, 1));
  all.push(send('mouseReleased', to.x, to.y, ms + 4, 0));
  await Promise.all(all);
}
// Where a part is on screen right now. match runs inside the page.
export const spot = (page, match) => inside(page, `(s) => { const L = GM.lens.state; const n = L.nodes.filter((x) => x.part && !x.gone && !x.fade).find((x) => (${match})(x.part, x)); if (!n) return null; const c = GM.lens.scene.project(n.x + n.w / 2, n.y + n.h / 2, n.z); return { x: c.x, y: c.y, w: n.w, h: n.h }; }`);
