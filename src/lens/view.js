// Where to stand. Three questions, all answered with plain geometry:
//   fit()        how far back must the camera be for everything to stay in the window?
//   untangle()   which parts would hide someone else's words, and how firmly must they
//                stay over their own place so that they don't?
//   hang()       given that, where does each part float right now?
//
// A part that comes closer to you drifts away from its place, outwards and sideways.
// That drift is the 3D look, so it is only held back (n.hug, 0 to 1) as far as needed.
(() => {
  const GM = globalThis.GM;
  const TILT = { ry: -0.25, rx: 0.2, byY: 0.085, byX: 0.15 };
  const EDGE = 12;

  // The tilt for a pointer at u, v (-1 to 1 across the window).
  const tilt = (u, v, how = 1) => ({ rx: how * (TILT.rx - v * TILT.byY), ry: how * (TILT.ry + u * TILT.byX) });

  // All lifted planes are parallel, so seen from the eye each one is just the page made
  // bigger around the point under the eye. That keeps every question flat and cheap.
  function hang(nodes, eye, rest, boost) {
    for (const n of nodes) {
      if (!n.part) continue;
      const up = n.up;
      const ux = up ? up.bx : 0, uy = up ? up.by : 0;
      n.ax = ux; n.ay = uy;
      // What rises extra, under the pointer, comes straight at you.
      const zn = Math.min(n.z, n.base * boost);
      if (n.hug > 0.001) {
        const zp = up ? Math.min(up.z, up.base * boost) : 0;
        const m = 0.72;
        const ex = rest[0] + (eye[0] - rest[0]) * m, ey = rest[1] + (eye[1] - rest[1]) * m, ez = eye[2];
        const k = n.hug * (zp - zn) / Math.max(200, ez - zp);
        n.ax += (n.fx + n.ox + n.w / 2 + ux - ex) * k;
        n.ay += (n.fy + n.oy + n.h / 2 + uy - ey) * k;
      }
      n.bx = n.ax; n.by = n.ay;
      if (n.z > zn) {
        const k = (zn - n.z) / Math.max(200, eye[2] - zn);
        n.ax += (n.fx + n.ox + n.w / 2 + n.ax - eye[0]) * k; n.ay += (n.fy + n.oy + n.h / 2 + n.ay - eye[1]) * k;
      }
      n.x = n.fx + n.ox + n.ax; n.y = n.fy + n.oy + n.ay;
    }
  }

  // The same thing for where the parts are heading, without touching them.
  function plan(nodes, eye, rest, boost, hug) {
    const out = new Map();
    for (const n of nodes) {
      if (!n.part || n.gone || n.fade) continue;
      const up = n.up && out.get(n.up);
      const ux = up ? up.ax : 0, uy = up ? up.ay : 0, zp = up ? up.z : 0;
      const z = n.base * boost, t = n.to;
      const q = { n, z, ax: ux, ay: uy, x: t.fx + t.ox, y: t.fy + t.oy, w: t.w, h: t.h, up };
      const c = hug.get(n) || 0;
      if (c > 0.001) {
        const m = 0.72;
        const ex = rest[0] + (eye[0] - rest[0]) * m, ey = rest[1] + (eye[1] - rest[1]) * m;
        const k = c * (zp - z) / Math.max(200, eye[2] - zp);
        q.ax += (q.x + q.w / 2 + ux - ex) * k; q.ay += (q.y + q.h / 2 + uy - ey) * k;
      }
      const f = eye[2] / Math.max(200, eye[2] - z);
      q.f = f;
      q.l = eye[0] + (q.x + q.ax - eye[0]) * f; q.t = eye[1] + (q.y + q.ay - eye[1]) * f; q.r = q.l + q.w * f; q.b = q.t + q.h * f;
      out.set(n, q);
    }
    return out;
  }

  const over = (l, t, r, b, q) => Math.max(0, Math.min(r, q.r) - Math.max(l, q.l)) * Math.max(0, Math.min(b, q.b) - Math.max(t, q.t));

  // Every place where a lifted part would lie over words that could be read before.
  function* covered(nodes, spots, eye, loose, limit) {
    const list = [...spots.values()].sort((a, b) => a.z - b.z);
    const flat = (q) => ({ l: q.x, t: q.y, r: q.x + q.w, b: q.y + q.h });
    const test = function* (w, z, home, own) {
      const f = eye[2] / Math.max(200, eye[2] - z);
      const l = eye[0] + (w.x + home.ax - eye[0]) * f, t = eye[1] + (w.y + home.ay - eye[1]) * f;
      const r = l + w.w * f, b = t + w.h * f, size = (r - l) * (b - t);
      for (let i = list.length - 1; i >= 0 && list[i].z > z - 40; i--) {
        const q = list[i];
        // At nearly the same height, the one you point at would come out on top.
        if (q.z < z + 0.5 && (q === home || q.up === home || home.up === q)) continue;
        if (q === own || q.l >= r || q.r <= l || q.t >= b || q.b <= t) continue;
        const hidden = over(l, t, r, b, q) / size - over(w.x, w.y, w.x + w.w, w.y + w.h, flat(q)) / (w.w * w.h);
        if (hidden > limit) yield { by: q, of: own, hidden };
      }
    };
    for (const w of loose) yield* test(w, 0, { ax: 0, ay: 0 }, null);
    for (const q of list) {
      for (const w of q.n.part.words) yield* test({ x: q.n.to.fx + w.x - q.n.part.full.x, y: q.n.to.fy + w.y - q.n.part.full.y, w: w.w, h: w.h }, q.z, q, q);
    }
  }

  // Rows of alike things move alike, or a tidy row would look like a mistake.
  const kinOf = (n) => (n.part.repeated ? `${n.up?.id || 0}|${n.part.els[0].localName}|${n.part.els[0].classList[0] || ''}` : n);

  // A big panel grows a lot as it comes closer, past its neighbours. If staying in place
  // isn't enough, it doesn't come quite as close. What lies on it keeps its distance to it.
  function heights(nodes, low) {
    for (const n of nodes) {
      const f = low.get(n) ?? 1;
      n.base = n.up ? Math.max(Math.min(n.tz, n.floor || 0), n.up.base + (n.tz - n.up.tz) * f) : Math.max(Math.min(n.tz, n.floor || 0), n.tz * f);
    }
  }

  function untangle(nodes, Scene, cam, vw, vh, loose, boost, how) {
    const hug = new Map();
    const low = new Map();
    heights(nodes, low);
    const firm = new Map();
    const u = [[0, 0], [-1, -1], [1, 1], [1, -1], [-1, 1]];
    const looks = u.map(([a, b]) => Scene.look({ ...cam, ...tilt(a, b, how) }, vw, vh).eye);
    const angles = nodes.length > 190 ? 1 : looks.length;
    let worst = [];
    for (let round = 0; round < 9; round++) {
      worst = [];
      const raise = new Set(), sink = new Set();
      for (let i = 0; i < angles; i++) {
        const spots = plan(nodes, looks[i], looks[0], boost, hug);
        for (const c of covered(nodes, spots, looks[i], loose, i ? 0.3 : 0.12)) {
          worst.push(c);
          // Hold back the part that covers and the part that is covered, up to where
          // their branches meet.
          const chain = new Set();
          for (let q = c.of; q; q = q.up) chain.add(q);
          let q = c.by, last = q;
          for (; q && !chain.has(q); q = q.up) { raise.add(kinOf(q.n)); last = q; }
          if ((hug.get(last.n) || 0) >= 1) sink.add(last.n);
          for (let p = c.of; p && p !== q; p = p.up) raise.add(kinOf(p.n));
        }
      }
      if (!raise.size) break;
      for (const n of sink) low.set(n, Math.max(0.3, (low.get(n) ?? 1) * 0.72));
      if (sink.size) heights(nodes, low);
      for (const k of raise) firm.set(k, Math.min(1, (firm.get(k) || 0) + 0.25));
      for (const n of nodes) if (n.part && firm.has(kinOf(n))) hug.set(n, firm.get(kinOf(n)));
    }
    return { hug, left: worst };
  }

  // boxes: what the words and buttons on screen take up: [{ l, t, r, b, top }]
  function fit(nodes, Scene, vw, vh, boxes, boost, hug, how, rough = false, near = 0) {
    const mid = { px: vw / 2, py: vh / 2 };
    const top = (x) => { let m = EDGE; for (const b of boxes) if (b.top && x > b.l - 60 && x < b.r + 60 && b.b + 8 > m) m = b.b + 8; return m; };
    const low = (x) => { let m = vh - EDGE; for (const b of boxes) if (!b.top && x > b.l - 60 && x < b.r + 60 && b.t - 8 < m) m = b.t - 8; return m; };

    // Best position for one size and one tilt; how far anything sticks out of the window.
    function seat(s, u, v, passes) {
      const cam = { ...mid, ...tilt(u, v, how), s, x: 0, y: 0 };
      const pts = seat.pts ||= new Float64Array(4 * 7000);
      const restTilt = tilt(0, 0, how);
      let out = 0;
      for (let pass = 0; pass < passes; pass++) {
        const look = Scene.look(cam, vw, vh);
        const rest = Scene.look({ ...cam, ...restTilt }, vw, vh);
        let m = 0;
        const add = (x, y, z, free) => { if (m > pts.length - 4) return; const p = look.project(x, y, z); pts[m] = p.x; pts[m + 1] = p.y; pts[m + 2] = 1 / p.w; pts[m + 3] = free; m += 4; };
        for (const [x, y] of [[0, 0], [vw, 0], [0, vh], [vw, vh]]) add(x, y, 0, 1);
        for (const q of plan(nodes, look.eye, rest.eye, boost, hug).values()) {
          const t = Math.max(0, q.y), b = Math.min(vh, q.y + q.h), l = Math.max(0, q.x), r = Math.min(vw, q.x + q.w);
          if (b - t < 3 || r - l < 3) continue;
          const steps = r - l > vw * 0.25 ? 6 : 1;
          for (let i = 0; i <= steps; i++) for (const y of [t, b]) add(l + (r - l) * i / steps + q.ax, y + q.ay, q.z + 18, 0);
        }
        let dx = 0, dy = 0;
        for (let i = 0; i < 6; i++) {
          let a = -1e9, b = -1e9, c = -1e9, d = -1e9;
          for (let j = 0; j < m; j += 4) {
            const x = pts[j] + dx * pts[j + 2], y = pts[j + 1] + dy * pts[j + 2], free = pts[j + 3];
            const e1 = EDGE - x, e2 = x - vw + EDGE, e3 = (free ? EDGE : top(x)) - y, e4 = y - (free ? vh - EDGE : low(x));
            if (e1 > a) a = e1; if (e2 > b) b = e2; if (e3 > c) c = e3; if (e4 > d) d = e4;
          }
          out = Math.max(a, b, c, d);
          dx += (a - b) / 2; dy += (c - d) / 2;
        }
        cam.x += dx; cam.y += dy;
      }
      return { x: cam.x, y: cam.y, out };
    }
    const corners = [[-1, -1], [1, -1], [-1, 1], [1, 1]];
    // rough: a first guess only, to know the angle to untangle for
    const good = (s) => corners.every(([u, v]) => seat(s, u, v, rough ? 1 : 2).out <= 1);
    let lo = rough || !near ? 0.12 : near * 0.8, hi = rough || !near ? 0.94 : Math.min(0.94, near * 1.2);
    if (near && !rough && !good(lo)) lo = 0.12;
    for (let i = 0; i < (rough ? 5 : near ? 6 : 9); i++) { const m = (lo + hi) / 2; if (good(m)) lo = m; else hi = m; }
    return { s: lo, seats: corners.map(([u, v]) => seat(lo, u, v, rough ? 1 : 2)) };
  }
  const between = (seats, u, v, k) => {
    const a = (1 - u) / 2, b = (1 - v) / 2;
    return b * (a * seats[0][k] + (1 - a) * seats[1][k]) + (1 - b) * (a * seats[2][k] + (1 - a) * seats[3][k]);
  };

  GM.view = { tilt, hang, plan, covered, untangle, fit, between };
})();
