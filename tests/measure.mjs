// Numbers, not opinions: how exact the hand-over is, what it costs, what it leaves behind.
//   node tests/measure.mjs
import fs from 'node:fs';
import { start, inside, hold, letGo, opened, closed, sleep, ROOT } from './rig.mjs';

const routes = { 'www.youtube.com': 'tube.html', 'news.test': 'news.html', 'long.test': 'long.html', 'churn.test': 'churn.html' };
const say = (k, v) => console.log(`${k.padEnd(52)} ${v}`);
const SIZE = { width: 1366, height: 768 };

async function diff(page, a, b) {
  return page.evaluate(async ([a, b]) => {
    const px = async (s) => { const i = await createImageBitmap(await (await fetch(`data:image/png;base64,${s}`)).blob()); const c = new OffscreenCanvas(i.width, i.height); const g = c.getContext('2d'); g.drawImage(i, 0, 0); return g.getImageData(0, 0, i.width, i.height).data; };
    const [x, y] = await Promise.all([px(a), px(b)]);
    let sum = 0, far = 0; for (let i = 0; i < x.length; i += 4) { const d = Math.max(Math.abs(x[i] - y[i]), Math.abs(x[i + 1] - y[i + 1]), Math.abs(x[i + 2] - y[i + 2])); sum += d; if (d > 40) far++; }
    return { mean: sum / (x.length / 4), far: far / (x.length / 4) };
  }, [a, b]);
}
const shot = async (p) => (await p.screenshot()).toString('base64');

async function exactness() {
  const r = await start({ ...SIZE, routes });
  const blank = await r.ctx.newPage(); await blank.goto('https://news.test/x'); // any page that may fetch data:
  for (const u of ['https://www.youtube.com/', 'https://long.test/']) {
    const p = await r.ctx.newPage(); await p.goto(u); await sleep(400); await p.mouse.move(2, 300); await sleep(100);
    const before = await shot(p);
    await inside(p, () => { GM.keepSharp = true; });
    await hold(p); await opened(p); await sleep(500);
    // Hold every part flat in its own place and look straight at it: this must be the page again.
    await inside(p, () => {
      const L = GM.lens.state, S = GM.lens.scene, d = S.draw.bind(S);
      GM.lens.hud.visible(false); GM.lens.hud.el.hud.style.display = 'none';
      S.draw = () => {
        for (const n of L.nodes) { Object.assign(n, { z: 0, lift: 0, near: 0, hot: 0, dim: 1 }); if (n.part) { n.x = n.fx + n.ox; n.y = n.fy + n.oy; } }
        Object.assign(S.cam, { rx: 0, ry: 0, s: 1, x: 0, y: 0, px: L.vw / 2, py: L.vh / 2 }); S.aim();
        d(L.nodes, 0, false);
      };
      S.draw();
    });
    await sleep(400);
    const flat = await shot(p);
    await inside(p, () => { delete GM.lens.scene.draw; GM.lens.hud.el.hud.style.display = ''; });
    await letGo(p); await closed(p); await sleep(300);
    const after = await shot(p);
    const a = await diff(blank, before, flat), b = await diff(blank, before, after);
    say(`${u}: lifted-but-flat picture vs page`, `average ${a.mean.toFixed(2)} of 255, ${(a.far * 100).toFixed(3)}% of pixels clearly off`);
    say(`${u}: page after landing vs before`, `average ${b.mean.toFixed(3)}, ${(b.far * 100).toFixed(4)}% off`);
    await p.close();
  }
  await r.stop();
}

async function cost() {
  const load = async (ext) => {
    const r = await start({ ...SIZE, routes, ext });
    const p = await r.ctx.newPage(); const cdp = await r.ctx.newCDPSession(p); await cdp.send('Performance.enable');
    const all = [];
    for (let i = 0; i < 14; i++) { await p.goto('https://news.test/'); await sleep(60); const m = Object.fromEntries((await cdp.send('Performance.getMetrics')).metrics.map((x) => [x.name, x.value])); all.push([m.ScriptDuration * 1000, m.TaskDuration * 1000, m.JSHeapUsedSize / 1e6]); }
    await r.stop();
    const mid = (k) => all.slice(3).map((x) => x[k]).sort((a, b) => a - b)[5];
    return [mid(0), mid(1), mid(2)];
  };
  fs.mkdirSync('/tmp/gm-empty', { recursive: true }); fs.writeFileSync('/tmp/gm-empty/manifest.json', '{"manifest_version":3,"name":"e","version":"1","background":{"service_worker":"b.js"}}'); fs.writeFileSync('/tmp/gm-empty/b.js', '');
  const w = await load(ROOT), o = await load('/tmp/gm-empty');
  say('extra script time per page load', `${(w[0] - o[0]).toFixed(1)} ms (page alone ${o[0].toFixed(1)} ms)`);
  say('extra memory on an idle page', `${(w[2] - o[2]).toFixed(2)} MB`);
  say('size of what loads on every page', `${((fs.statSync(`${ROOT}/src/look.js`).size + fs.statSync(`${ROOT}/src/sentry.js`).size) / 1024).toFixed(1)} KB, from disk`);
}

async function living() {
  const r = await start({ ...SIZE, routes });
  const p = await r.ctx.newPage(); await p.goto('https://www.youtube.com/'); await sleep(400);
  await inside(p, () => { GM.quality = 0.3; });
  const heap = () => inside(p, () => performance.memory?.usedJSHeapSize / 1e6);
  const t = []; let h0;
  for (let i = 0; i < 12; i++) { const a = Date.now(); await hold(p); await opened(p); t.push(Date.now() - a); await inside(p, () => { GM.perf.on = true; GM.quality = 0.3; }); await sleep(250); await letGo(p); await closed(p); await sleep(450); if (i === 3) h0 = await heap(); }
  t.sort((a, b) => a - b);
  const o = await inside(p, () => GM.perf.opens.map((x) => x.scan).sort((a, b) => a - b)[6]);
  say('key down to page lifting, middle of 12', `${t[6]} ms (170 ms of it is the hold itself)`);
  say('working out where everything fits', `${(await inside(p, () => GM.perf.stand)).toFixed(0)} ms`);
  say('reading the page for parts', `${o.toFixed(1)} ms`);
  say('memory growth over 8 more holds', `${((await heap()) - h0).toFixed(1)} MB`);
  await p.mouse.move(600, 400);
  await hold(p); await opened(p); await sleep(5000);
  const f = await inside(p, async () => { const a = GM.perf.frames.length; await new Promise((r) => setTimeout(r, 1200)); const c = GM.perf.frames.map((x) => x.cpu).sort((x, y) => x - y); return { still: GM.perf.frames.length - a, mid: c[c.length >> 1], p95: c[Math.floor(c.length * 0.95)] }; });
  say('frames drawn in 1.2 s while lifted and still', f.still);
  say('our own work per frame', `${f.mid.toFixed(1)} ms middle, ${f.p95.toFixed(1)} ms worst 5% (16.7 ms is the budget for 60 a second)`);
  for (let i = 0; i < 4; i++) await p.keyboard.press('Digit1');
  await sleep(4000);
  const g = await inside(p, async () => { GM.perf.frames.length = 0; const n = GM.lens.state.nodes.length; await new Promise((r) => setTimeout(r, 1200)); return { n, still: GM.perf.frames.length }; });
  await p.mouse.move(500, 300); await sleep(700);
  const c = await inside(p, () => { const c = GM.perf.frames.map((x) => x.cpu).sort((x, y) => x - y); return [c[c.length >> 1], c[Math.floor(c.length * 0.95)]]; });
  say('zoomed far out: parts, frames drawn while still', `${g.n}, ${g.still}`);
  say('our own work per frame there', `${c[0].toFixed(1)} ms middle, ${c[1].toFixed(1)} ms worst 5%`);
  await letGo(p); await closed(p);
  await r.stop();
}

async function flash() {
  const r = await start({ ...SIZE, routes });
  const p = await r.ctx.newPage(); await p.goto('https://news.test/'); await sleep(200);
  await inside(p, () => GM.sentry.add({ op: 'hide', at: { sel: '[data-component="sticky-player"]' }, name: 'x', kind: 'x', many: 0 })); await sleep(300);
  const late = [];
  for (let i = 0; i < 12; i++) { await p.reload(); await sleep(120); late.push(await inside(p, () => GM.readyAt - performance.getEntriesByName('first-paint')[0]?.startTime)); }
  say('changes in place before the first paint', `${late.filter((x) => x <= 0).length} of 12 loads (${late.map((x) => Math.round(x)).join(', ')} ms)`);
  await r.stop();
}
const parts = { exactness, cost, living, flash };
for (const n of process.argv.slice(2).length ? process.argv.slice(2) : Object.keys(parts)) await parts[n]();
