// Checks on the lifted picture itself, done from where things really are at that moment
// and not from what the layout code intended.
import { inside } from './rig.mjs';

export const settle = (page, n = 120) => inside(page, (n) => { for (let i = 0; i < n; i++) GM.lens.advance(16, true); }, n);

// Everything that was in the window before: is it in the window now, clear of the bars?
// Can the words that could be read before still be read?
export async function survey(page) {
  return inside(page, () => {
    const L = GM.lens.state, v = GM.lens.scene.view, { vw, vh } = L;
    const boxes = GM.lens.hud.boxes(vw, vh);
    let out = 0, who = '', under = 0;
    const live = L.nodes.filter((n) => n.part && !n.gone && !n.fade);
    for (const n of live) {
      const l = Math.max(0, n.to.fx + n.to.ox) - n.to.fx - n.to.ox, t = Math.max(0, n.to.fy + n.to.oy) - n.to.fy - n.to.oy;
      const r = Math.min(vw, n.to.fx + n.to.ox + n.w) - n.to.fx - n.to.ox, b = Math.min(vh, n.to.fy + n.to.oy + n.h) - n.to.fy - n.to.oy;
      if (r - l < 3 || b - t < 3) continue;
      for (let i = 0; i <= 8; i++) for (const y of [t, b]) {
        const q = v.project(n.x + l + (r - l) * i / 8, n.y + y, n.z);
        const o = Math.max(-q.x, q.x - vw, -q.y, q.y - vh);
        if (o > out) { out = o; who = `${n.part.els[0].localName}.${n.part.els[0].className}`.slice(0, 60); }
        if (boxes.some((x) => q.x > x.l && q.x < x.r && q.y > x.t && q.y < x.b)) under++;
      }
    }
    // words, by shrinking everything onto the page as seen from the eye
    const e = v.eye, f = (z) => e[2] / (e[2] - z);
    const rect = (x, y, w, h, z) => { const k = f(z); return { l: e[0] + (x - e[0]) * k, t: e[1] + (y - e[1]) * k, r: e[0] + (x + w - e[0]) * k, b: e[1] + (y + h - e[1]) * k }; };
    const area = (a, b) => Math.max(0, Math.min(a.r, b.r) - Math.max(a.l, b.l)) * Math.max(0, Math.min(a.b, b.b) - Math.max(a.t, b.t));
    const tops = live.map((n) => ({ n, z: n.z, a: rect(n.x, n.y, n.w, n.h, n.z), flat: { l: n.to.fx + n.to.ox, t: n.to.fy + n.to.oy, r: n.to.fx + n.to.ox + n.w, b: n.to.fy + n.to.oy + n.h } }));
    let words = 0; const hidden = [];
    const check = (w, dx, dy, z, own) => {
      if (w.y + w.h < 0 || w.y > vh) return;
      words++;
      const a = rect(w.x + dx, w.y + dy, w.w, w.h, z), size = (a.r - a.l) * (a.b - a.t), flat = { l: w.x, t: w.y, r: w.x + w.w, b: w.y + w.h };
      let worst = 0, by = null;
      for (const q of tops) if (q.n !== own && q.z > z + 1) { const h = area(a, q.a) / size - area(flat, q.flat) / (w.w * w.h); if (h > worst) { worst = h; by = q.n; } }
      if (worst > 0.34) hidden.push([Math.round(worst * 100), `${own?.part.els[0].localName || 'page'} <- ${by.part.els[0].localName}.${String(by.part.els[0].className?.baseVal ?? by.part.els[0].className).slice(0, 24)}`]);
    };
    for (const w of L.loose_) check(w, 0, 0, 0, null);
    for (const n of live) for (const w of n.part.words) check({ ...w, x: n.to.fx + w.x - n.part.full.x, y: n.to.fy + w.y - n.part.full.y }, n.x - n.to.fx - n.to.ox, n.y - n.to.fy - n.to.oy, n.z, n);
    // how three-dimensional is it still? average drift of a part from its own place, on screen
    let drift = 0; for (const n of live) { const a = v.project(n.x + n.w / 2, n.y + n.h / 2, n.z), b = v.project(n.fx + n.ox + n.w / 2, n.fy + n.oy + n.h / 2, 0); drift += Math.hypot(a.x - b.x, a.y - b.y); }
    return { out: Math.round(out * 10) / 10, who, under, words, hidden, parts: live.length, s: Math.round(L.fit.s * 1000) / 1000, stand: Math.round(GM.perf.stand), drift: Math.round(drift / Math.max(1, live.length)), hug: live.filter((n) => n.hug > 0.01).length };
  });
}
export const MICE = [[0.5, 0.5], [0.02, 0.03], [0.98, 0.03], [0.02, 0.97], [0.98, 0.97]];
