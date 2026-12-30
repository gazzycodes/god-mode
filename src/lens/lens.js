// The conductor: takes the picture and the parts, runs the motion, listens to the
// hand, and turns gestures into edits. Everything it starts, it stops on close().
(() => {
  const GM = globalThis.GM;
  const { ICON, esc, many } = GM.hud;

  const THROW_SPEED = 0.85;    // px per ms at release that counts as a throw
  const TILT = { ry: -0.25, rx: 0.2 };
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
  const calm = matchMedia('(prefers-reduced-motion: reduce)');

  let hud = null, scene = null, idleTimer = 0;
  let S = null;                // everything about the current hold; null when closed
  const perf = (GM.perf = { frames: [], opens: [] });

  // ------------------------------------------------------------ opening

  async function open(shot, opts) {
    const t0 = performance.now();
    GM.hud.useFonts(shot.fonts);
    if (shot.error || !shot.url) { opts.onClose(); return fail(shot.error); }
    if ((globalThis.visualViewport?.scale || 1) > 1.02) { opts.onClose(); return GM.hud.showToast('This page is pinched in. Zoom back out, then hold the key again.'); }
    clearTimeout(idleTimer);
    const me = (S = { opts, closing: false, dead: false, nodes: [], byEl: new Map(), made: [], pointer: null, L: 0, t: 0 });
    try {
      const bin = atob(shot.url.slice(shot.url.indexOf(',') + 1));
      const bytes = new Uint8Array(bin.length);
      for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
      const bitmap = await createImageBitmap(new Blob([bytes], { type: 'image/jpeg' }));
      if (S !== me || me.closing) return finish(me);
      const t1 = performance.now();
      me.vw = document.documentElement.clientWidth || innerWidth;
      me.vh = document.compatMode === 'BackCompat' ? innerHeight : document.documentElement.clientHeight || innerHeight;
      const found = GM.scan(me.vw, me.vh);
      const t2 = performance.now();

      hud ||= GM.hud.createHud();
      if (!scene || scene.gl.isContextLost()) { if (scene) hud = GM.hud.createHud(); scene = new GM.Scene(hud.canvas); }
      me.calm = calm.matches;
      seePicture(me, bitmap);
      buildNodes(me, found);
      scene.quality = GM.quality || 1;
      scene.load(bitmap, me.nodes.slice(1), me.vw, me.vh, innerWidth, innerHeight);
      bitmap.close();
      me.hovered = hoverGuess();
      me.wave = { ...me.hovered };
      startVideos(me);
      Object.assign(scene.cam, { rx: 0, ry: 0, s: 1, x: 0, y: 0 });
      scene.draw(me.nodes, 0, false);
      hud.host.style.opacity = '1';
      hud.show();
      hud.visible(false);
      hud.note(''); hud.tag(null, null); hud.grip(null); hud.ring(null); hud.cursor('default');
      listen(true);
      header(); hints();
      setTimeout(() => { if (S === me && !me.closing) hud.visible(true); }, me.calm ? 0 : 200);
      me.last = performance.now();
      wake();
      GM.on?.('open');
      perf.opens.push({ decode: t1 - t0, scan: t2 - t1, build: performance.now() - t2, parts: me.nodes.length - 1, total: performance.now() - t0 });
    } catch (e) {
      finish(me);
      fail(String(e?.message || e));
    }
  }

  function fail(why = '') {
    if (/no-webgl/.test(why)) return GM.hud.showToast('God Mode needs graphics acceleration. In Chrome settings, search for “graphics acceleration”, turn it on and restart Chrome.', {}, 12000);
    if (/permission|activeTab|cannot access|all_urls/i.test(why)) return GM.hud.showToast('Chrome hasn’t let God Mode read this site. Right-click its icon, choose “This can read and change site data”, then “On all sites”.', {}, 12000);
    if (/image readback|no-answer|quota/i.test(why)) return GM.hud.showToast('Chrome was too busy to take the picture. Hold the key again.');
    console.warn('[God Mode]', why);
    GM.hud.showToast('That didn’t work on this page. The page itself is untouched.');
  }

  // Where is the mouse? We don't track it between holds, but the page knows.
  function hoverGuess() {
    const over = [...document.querySelectorAll(':hover')].pop();
    if (!over || over === document.documentElement || over === document.body) return { x: S.vw / 2, y: S.vh / 2 };
    const r = over.getBoundingClientRect();
    return { x: clamp(r.left + r.width / 2, 0, S.vw), y: clamp(r.top + r.height / 2, 0, S.vh) };
  }

  // ------------------------------------------------------------ the panels

  // Any CSS colour to numbers, by letting the browser paint one pixel of it.
  const inks = new Map();
  let dot = null;
  function rgba(css) {
    if (!css) return [0, 0, 0, 0];
    if (!inks.has(css)) {
      dot ||= new OffscreenCanvas(1, 1).getContext('2d', { willReadFrequently: true });
      dot.clearRect(0, 0, 1, 1); dot.fillStyle = css; dot.fillRect(0, 0, 1, 1);
      inks.set(css, [...dot.getImageData(0, 0, 1, 1).data].map((v) => v / 255));
    }
    return inks.get(css);
  }
  // The colour that turns to glass. It is read off the picture itself, along the inside
  // edge of the part, because style sheets don't tell the truth about what is behind a
  // part. Buttons and badges with a strong colour stay solid.
  const SOLID = [0, 0, 0, 0];
  const calmColor = (c) => Math.max(c[0], c[1], c[2]) - Math.min(c[0], c[1], c[2]) <= 0.22;
  function seePicture(me, bitmap) {
    const w = Math.min(480, me.vw), h = Math.round(w * innerHeight / innerWidth);
    const g = new OffscreenCanvas(w, h).getContext('2d', { willReadFrequently: true });
    g.imageSmoothingEnabled = false;
    g.drawImage(bitmap, 0, 0, w, h);
    me.eye = { w, h, k: w / innerWidth, px: g.getImageData(0, 0, w, h).data };
  }
  function keyFor(me, r, css, kids = [], veil = null) {
    const { w, h, k, px } = me.eye;
    const tally = new Map();
    let n = 0;
    const at = (x, y) => {
      if (kids.some(({ rect: q }) => x > q.x - 2 && y > q.y - 2 && x < q.x + q.w + 2 && y < q.y + q.h + 2)) return;
      const i = (clamp(Math.round(y * k), 0, h - 1) * w + clamp(Math.round(x * k), 0, w - 1)) * 4;
      const id = (px[i] >> 3 << 10) | (px[i + 1] >> 3 << 5) | (px[i + 2] >> 3);
      const t = tally.get(id) || [0, px[i], px[i + 1], px[i + 2]];
      t[0]++; tally.set(id, t); n++;
    };
    const e = Math.min(5, r.w / 5, r.h / 5);
    for (let i = 1; i < 12; i++) {
      const x = r.x + r.w * i / 12, y = r.y + r.h * i / 12;
      at(x, r.y + e); at(x, r.y + r.h - e); at(r.x + e, y); at(r.x + r.w - e, y);
    }
    const [top] = [...tally.values()].sort((a, b) => b[0] - a[0]);
    let c = n > 7 && top[0] > n * 0.3 ? [top[1] / 255, top[2] / 255, top[3] / 255] : null;
    if (!c) { const s = rgba(css); if (s[3] < 0.5) return SOLID; c = s.slice(0, 3).map((v, i) => (veil ? v * (1 - veil[3]) + veil[i] * veil[3] : v)); }
    return calmColor(c) ? [...c, 1] : SOLID;
  }

  const blank = () => ({ dx: 0, dy: 0, rx: 0, ry: 0, rz: 0, scale: 1, z: 0, vz: 0, lift: 0, hot: 0, near: 0, grab: 0, alpha: 1, dim: 1, mode: 0, k: 1, radius: 0, key: SOLID });

  function buildNodes(me, { parts, sheets, ground }) {
    me.sheets = sheets;
    scene.light = 0; me.light = 0;
    const veil = sheets.find((s) => s.color);
    me.veil = veil ? { z: veil.z, rgba: rgba(veil.color) } : null;
    const base = { ...blank(), key: keyFor(me, { x: 0, y: 0, w: me.vw, h: me.vh }, ground), id: 0, part: null, x: 0, y: 0, w: me.vw, h: me.vh, srcX: 0, srcY: 0, tz: 0, veil: me.veil?.rgba };
    me.nodes = [base];
    me.nextId = 1;
    me.deep = Math.max(1, ...parts.map((p) => p.level));
    for (const p of parts) addNode(me, p);
    link(me);
  }
  function addNode(me, p) {
    if (me.nextId > 250) return null;
    const r = p.rect;
    const n = { ...blank(), id: me.nextId++, part: p, full0: { ...p.full }, fx: p.full.x, fy: p.full.y, ox: r.x - p.full.x, oy: r.y - p.full.y, w: r.w, h: r.h, radius: p.radius, key: p.media || p.image ? SOLID : keyFor(me, r, p.bg, p.kids, me.veil && p.z < me.veil.z ? me.veil.rgba : null) };
    if (me.veil && p.z < me.veil.z) n.veil = me.veil.rgba;
    n.to = { fx: n.fx, fy: n.fy, ox: n.ox, oy: n.oy, w: n.w, h: n.h };
    settle(n);
    me.nodes.push(n);
    for (const el of p.els) me.byEl.set(el, n);
    return n;
  }
  const settle = (n) => { n.x = n.fx + n.ox; n.y = n.fy + n.oy; n.srcX = n.full0.x + n.ox / n.k; n.srcY = n.full0.y + n.oy / n.k; };
  function link(me) {
    const step = clamp(230 / me.deep, 38, 62) * (me.calm ? 0.45 : 1);
    let roof = 0;
    for (const n of me.nodes) {
      if (!n.part) continue;
      n.up = n.part.parent ? me.byEl.get(n.part.parent.el) : null;
      n.tz = n.part.level * step + (n.part.sticky ? 26 : 0) + (n.part.media ? 6 : 0);
      if (!n.part.floats && !n.gone) roof = Math.max(roof, n.tz);
    }
    // Whatever floats over the page floats over everything here as well.
    for (const n of me.nodes) if (n.part?.floats) n.tz += Math.max(0, roof - step * 0.4);
    // Later ids are drawn over earlier ones at the same height, like on the page.
  }
  const group = (n) => {
    const out = [n];
    const walk = (p) => { for (const k of p.kids) { const c = S.byEl.get(k.el); if (c && !c.gone) out.push(c); walk(k); } };
    walk(n.part);
    return out;
  };

  // ------------------------------------------------------------ video stays alive

  function startVideos(me) {
    me.videos = [];
    for (const n of me.nodes) {
      const v = n.part?.media;
      if (v?.tagName !== 'VIDEO' || v.readyState < 2 || !v.videoWidth) continue;
      try {
        const own = scene.texture(v);
        const b = v.getBoundingClientRect();
        const fit = getComputedStyle(v).objectFit;
        let { width: w, height: h } = b, x = 0, y = 0;
        if (fit !== 'fill') {
          const s = (fit === 'cover' ? Math.max : Math.min)(b.width / v.videoWidth, b.height / v.videoHeight);
          w = v.videoWidth * s; h = v.videoHeight * s; x = (b.width - w) / 2; y = (b.height - h) / 2;
        }
        n.own = own; n.video = v;
        n.region = [b.left + x - n.x, b.top + y - n.y, w, h];
        n.mode = 2;
        const beat = () => {
          if (S !== me || me.dead) return;
          me.videoDirty = true; wake();
          v.requestVideoFrameCallback(beat);
        };
        v.requestVideoFrameCallback?.(beat);
        me.videos.push(n);
      } catch { /* protected or from another site: the still picture is fine */ }
    }
  }
  function pumpVideos(me) {
    me.videoDirty = false;
    for (const n of me.videos) { try { scene.refresh(n.own, n.video); } catch { n.mode = 0; } }
  }

  // ------------------------------------------------------------ motion

  let raf = 0;
  const wake = () => { if (!raf && S && !GM.byHand) raf = requestAnimationFrame(tick); };

  // Spring toward a target; returns true while still moving.
  function spring(o, key, vel, target, w, z, dt, eps) {
    const x = o[key] - target;
    o[vel] = o[vel] || 0;
    const steps = Math.max(1, Math.ceil(dt / 0.009));
    const h = dt / steps;
    let p = x, v = o[vel];
    for (let i = 0; i < steps; i++) { v += (-2 * z * w * v - w * w * p) * h; p += v * h; }
    if (Math.abs(p) < eps && Math.abs(v) < eps * 20) { o[key] = target; o[vel] = 0; return Math.abs(x) > eps; }
    o[key] = target + p; o[vel] = v;
    return true;
  }
  const ease = (o, key, target, rate, dt, eps = 0.004) => {
    const d = target - o[key];
    if (Math.abs(d) < eps) { if (o[key] !== target) { o[key] = target; return true; } return false; }
    o[key] += d * (1 - Math.exp(-rate * dt));
    return true;
  };

  function tick(now) {
    raf = 0;
    const me = S;
    if (!me) return;
    try {
      const gap = now - me.last;
      const dt = clamp(gap / 1000, 0.001, 0.05);
      me.last = now;
      const c0 = performance.now();
      const moving = step(me, dt);
      if (S !== me) return;
      if (me.videoDirty) pumpVideos(me);
      scene.draw(me.nodes, me.L, !me.plain);
      place(me);
      if (perf.on) perf.frames.push({ gap, cpu: performance.now() - c0 });
      watchSpeed(me, gap, moving);
      if (moving) wake(); else me.idle = true;
    } catch (e) {
      console.warn('[God Mode]', e);
      finish(me);
    }
  }

  // On a slow graphics card, sharpness goes first, then the trimmings. Never the speed.
  function watchSpeed(me, gap, moving) {
    if (me.idle || GM.keepSharp) { me.idle = false; me.slow = 0; return; }
    if (!moving || me.t < 0.25 || gap > 250) return;
    me.slow = clamp((me.slow || 0) + (gap > 21 ? 1 : -1.5), 0, 40);
    if (me.slow > 9) {
      me.slow = 0;
      if (scene.quality > 0.5) { scene.quality = GM.quality = Math.max(0.5, scene.quality - 0.22); } else me.plain = true;
    }
  }

  function step(me, dt) {
    me.t += dt;
    let busy = false;
    const out = me.closing;
    const run = (v) => { busy = v || busy; };

    // camera
    const px = me.pointer ? me.pointer.x / me.vw * 2 - 1 : 0;
    const py = me.pointer ? me.pointer.y / me.vh * 2 - 1 : 0;
    const cam = scene.cam;
    const on = out ? 0 : 1;
    const w = out ? 21 : 9.5, z = out ? 1 : 0.86;
    me.cv ||= {};
    const bag = Object.assign(me.cv, cam, { L: me.L });
    const steer = me.held ? 0.35 : 1;
    run(spring(bag, 'rx', 'vrx', on * (me.calm ? 0 : TILT.rx - py * 0.085 * steer), w, z, dt, 0.0004));
    run(spring(bag, 'ry', 'vry', on * (me.calm ? 0 : TILT.ry + px * 0.15 * steer), w, z, dt, 0.0004));
    run(spring(bag, 's', 'vs', on ? (me.calm ? 0.88 : 0.76) : 1, w, z, dt, 0.0005));
    run(spring(bag, 'x', 'vx', on * (me.calm ? 0 : -6), w, z, dt, 0.2));
    run(spring(bag, 'y', 'vy', on * (me.calm ? -4 : 14), w, z, dt, 0.2));
    run(ease(bag, 'L', on, out ? 15 : 8, dt));
    Object.assign(cam, { rx: bag.rx, ry: bag.ry, s: bag.s, x: bag.x, y: bag.y });
    me.L = bag.L;
    scene.aim();

    run(ease(me, 'light', me.veilOff ? 1 : 0, 7, dt)); scene.light = me.light;
    const base = me.nodes[0];
    base.lift = me.L; base.dim = 1 - 0.3 * me.L;

    // panels
    const sel = me.held?.n || me.pin || me.over;
    const lit = me.litFor === sel && me.lit ? me.lit : (me.litFor = sel, me.lit = sel ? new Set(group(sel)) : null);
    for (const n of me.nodes) {
      if (!n.id || n.gone) continue;
      const wait = out || me.calm ? 0 : clamp(Math.hypot(n.x + n.w / 2 - me.wave.x, n.y + n.h / 2 - me.wave.y) * 0.00026, 0, 0.32);
      const born = n.born ?? 0;
      let near = 0;
      if (!out && me.pointer && !me.held) {
        const q = scene.pick(me.pointer.x, me.pointer.y, n.z);
        const d = Math.hypot(Math.max(n.x - q.x, 0, q.x - n.x - n.w), Math.max(n.y - q.y, 0, q.y - n.y - n.h));
        near = clamp(1 - d / 190, 0, 1); near *= near;
      }
      const hot = lit?.has(n) ? 1 : 0;
      run(ease(n, 'near', near, 12, dt, 0.01));
      run(ease(n, 'hot', out ? 0 : hot, 18, dt, 0.01));
      run(ease(n, 'grab', me.held && hot ? 1 : 0, 18, dt, 0.01));
      run(ease(n, 'dim', 1 - me.L * (sel && !hot ? 0.28 : 0), 12, dt, 0.01));
      run(ease(n, 'alpha', n.fade ? 0 : 1, n.fade ? 14 : 9, dt, 0.01));
      if (n.fade && n.alpha < 0.01) { n.gone = true; continue; }
      if (me.t > wait + born) {
        const goal = on * (n.tz + (me.calm ? 6 : 15) * n.near + (me.calm ? 10 : 30) * n.hot + (me.held && hot ? 34 : 0));
        run(spring(n, 'z', 'vz', goal, out ? 21 : 12.5, out ? 1 : 0.68, dt, 0.08));
      } else busy = true;
      n.lift = clamp(n.z / Math.max(20, n.tz * 0.8), 0, 1);
      // gliding to a new place after the page closed the gap
      let slid = false;
      for (const k of ['fx', 'fy', 'ox', 'oy', 'w', 'h']) slid = spring(n, k, 'v' + k, n.to[k], me.calm ? 40 : 11, 0.88, dt, 0.06) || slid;
      if (slid) { settle(n); busy = true; }
    }

    if (me.held) run(carry(me, dt)); else run(swing(me, dt));
    run(fly(me, dt));
    run(burst(me, dt));

    if (out && (me.t - me.closeAt > 0.42 || (me.L < 0.02 && me.nodes.every((n) => n.gone || n.z < 1.2)))) { land(me); return true; }
    return busy;
  }

  // Move a part and everything on it as one stiff piece.
  function pose(root, members) {
    const r = rot(root.rx, root.ry, root.rz);
    const cx = root.x + root.w / 2, cy = root.y + root.h / 2;
    for (const n of members) {
      if (n === root) continue;
      const v = [n.x + n.w / 2 - cx, n.y + n.h / 2 - cy, n.z - root.z];
      const s = root.scale;
      const m = (i) => (r[i] * v[0] + r[3 + i] * v[1] + r[6 + i] * v[2]) * s;
      n.dx = root.dx + m(0) - v[0]; n.dy = root.dy + m(1) - v[1]; n.dz = 0;
      n.rx = root.rx; n.ry = root.ry; n.rz = root.rz; n.scale = s;
    }
  }
  const rot = (rx, ry, rz) => {
    const [cx, sx, cy, sy, cz, sz] = [Math.cos(rx), Math.sin(rx), Math.cos(ry), Math.sin(ry), Math.cos(rz), Math.sin(rz)];
    return [cy * cz, sx * sy * cz + cx * sz, -cx * sy * cz + sx * sz, -cy * sz, -sx * sy * sz + cx * cz, cx * sy * sz + sx * cz, sy, -sx * cy, cx * cy];
  };

  // Follow the hand, leaning into the movement.
  function carry(me, dt) {
    const h = me.held, n = h.n;
    let busy = false;
    if (h.size) {
      busy = spring(n, 'scale', 'vscale', h.s, 30, 0.9, dt, 0.001);
    } else {
      const q = scene.pick(me.pointer.x, me.pointer.y, n.z);
      const tx = q.x - h.from.x, ty = q.y - h.from.y;
      busy = spring(n, 'dx', 'vdx', tx, 34, 0.82, dt, 0.1) | spring(n, 'dy', 'vdy', ty, 34, 0.82, dt, 0.1);
      const lean = me.calm ? 0 : 1;
      busy |= spring(n, 'ry', 'vry', lean * clamp(n.vdx / 5200, -0.5, 0.5), 14, 0.7, dt, 0.001);
      busy |= spring(n, 'rx', 'vrx', lean * clamp(-n.vdy / 5200, -0.5, 0.5), 14, 0.7, dt, 0.001);
      busy |= spring(n, 'rz', 'vrz', lean * clamp(n.vdx / 16000, -0.16, 0.16), 12, 0.7, dt, 0.001);
    }
    pose(n, h.members);
    return !!busy;
  }
  // Parts that were let go swing back.
  function swing(me, dt) {
    if (!me.loose) return false;
    const { n, members } = me.loose;
    let busy = false;
    for (const [k, t] of [['dx', 0], ['dy', 0], ['rx', 0], ['ry', 0], ['rz', 0], ['scale', 1]]) busy = spring(n, k, 'v' + k, t, me.closing ? 24 : 15, me.closing ? 1 : 0.7, dt, k === 'dx' || k === 'dy' ? 0.1 : 0.001) || busy;
    pose(n, members);
    if (!busy) me.loose = null;
    return busy;
  }
  function fly(me, dt) {
    if (!me.flying?.length) return false;
    for (const f of me.flying) {
      f.t += dt;
      f.n.dx += f.vel[0] * dt; f.n.dy += f.vel[1] * dt; f.n.z += f.vel[2] * dt; for (const m of f.members) if (m !== f.n) m.z += f.vel[2] * dt;
      f.n.ry += f.spin[1] * dt; f.n.rx += f.spin[0] * dt; f.n.rz += f.spin[2] * dt;
      pose(f.n, f.members);
      if (f.t >= f.fuse) { smash(me, f); f.done = true; }
    }
    me.flying = me.flying.filter((f) => !f.done);
    return true;
  }
  function smash(me, f) {
    const big = f.members.filter((n) => n.alpha > 0.5).sort((a, b) => b.w * b.h - a.w * a.h);
    f.pieces = [];
    for (const [i, n] of big.entries()) {
      n.gone = true;
      if (me.calm || i > 15 || n.w * n.h < 900) continue;
      const lx = clamp(f.hit.x - n.x - n.w / 2, -n.w / 2, n.w / 2), ly = clamp(f.hit.y - n.y - n.h / 2, -n.h / 2, n.h / 2);
      f.pieces.push(scene.shatter(n, { x: lx, y: ly }, [f.vel[0] * 0.55, f.vel[1] * 0.55, f.vel[2]]));
    }
    f.record.pieces = f.pieces;
  }
  function burst(me, dt) {
    if (!scene.shards.size) return false;
    for (const s of scene.shards) {
      s.t += dt * s.dir * (s.dir > 0 ? 0.92 : 1.9);
      if (s.t > 1.15 && s.dir > 0) { scene.gl.deleteBuffer(s.buf); scene.shards.delete(s); }
      if (s.t <= 0 && s.dir < 0) { scene.gl.deleteBuffer(s.buf); scene.shards.delete(s); s.done?.(); }
    }
    return true;
  }

  // ------------------------------------------------------------ words on screen

  function place(me) {
    if (me.closing) return;
    const n = me.held?.n || me.pin || me.over;
    const p = me.pointer;
    hud.ring(p?.x, p?.y, me.held ? 'grab' : n ? 'lock' : '');
    if (!n || n.gone) { hud.tag(null, null); hud.grip(null); return; }
    const at = (cx, cy) => {
      const r = rot(n.rx, n.ry, n.rz), vx = (cx - 0.5) * n.w * n.scale, vy = (cy - 0.5) * n.h * n.scale;
      return scene.project(n.x + n.w / 2 + n.dx + r[0] * vx + r[3] * vy, n.y + n.h / 2 + n.dy + r[1] * vx + r[4] * vy, n.z + r[2] * vx + r[5] * vy);
    };
    const d = GM.name.describe(n.part);
    let meta;
    if (me.held?.size) meta = `${Math.round(me.held.s * me.held.base * 100)}% of its size`;
    else if (me.held) meta = me.held.fast ? 'Let go to throw it out' : 'Throw it to remove, or set it down here';
    else {
      if (n.mates == null) n.mates = n.part.els.reduce((m, e) => Math.max(m, GM.name.kin(e).length), 1);
      meta = `${d.titled ? d.kind + ' · ' : ''}${Math.round(n.part.full.w)} × ${Math.round(n.part.full.h)}${n.mates >= 3 ? ` · one of ${n.mates}` : ''}`;
    }
    hud.tag({ right: at(1, 0), left: at(0, 0) }, { name: d.name, meta }, me.pin === n ? actions(n) : '', me.held ? 'grab' : me.pin ? 'pinned' : '', me.vw, me.vh);
    hud.grip(me.pin === n && !me.held ? at(1, 1) : me.held?.size ? at(1, 1) : null);
  }

  function actions(n) {
    if (n.acts) return n.acts;
    if (!n.part.els[0].isConnected) return '';
    const g = n.mates >= 3 ? GM.name.address(n.part, true) : null;
    const placed = editFor(n);
    return (n.acts = `<button class="hot" data-act="remove">${ICON.bin}Remove</button>` +
      (g ? `<button data-act="remove-all">${ICON.bin}Remove all ${g.count} like it</button>` : '') +
      `<div class="pair"><button data-act="smaller"${n.part.kids.length ? '' : ' style="display:none"'}>Smaller part</button><button data-act="bigger"${n.part.parent ? '' : ' style="display:none"'}>Bigger part</button></div>` +
      (placed ? `<button data-act="unplace">${ICON.undo}Back to its own place</button>` : ''));
  }

  function header() {
    const me = S;
    const count = me.nodes.filter((n) => n.id && !n.gone && !n.fade).length;
    const servers = new Set();
    for (const r of performance.getEntriesByType('resource')) {
      try { const h = new URL(r.name).hostname; if (h && h.split('.').slice(-2).join('.') !== location.hostname.split('.').slice(-2).join('.')) servers.add(h); } catch { /* odd url */ }
    }
    const edits = GM.look.live(GM.sentry.look, GM.sentry.shape).length;
    hud.header(location.protocol === 'chrome-extension:' ? 'Practice page' : GM.sentry.host, `<b>${count}</b> parts` + (servers.size ? ` · talking to <b>${servers.size}</b> other ${servers.size === 1 ? 'server' : 'servers'}` : '') + (edits ? ` · <b>${edits}</b> ${edits === 1 ? 'change' : 'changes'} by you` : ''));
    hud.buttons((me.made.length ? `<button data-act="undo">${ICON.undo}Undo <kbd>Z</kbd></button>` : '') +
      (edits ? '<button data-act="clear">Bring everything back</button>' : '') +
      (me.opts.latched ? '<button class="main" data-act="done">Done <kbd>Esc</kbd></button>' : ''));
  }
  function hints() {
    const k = esc(S.opts.keyLabel);
    hud.hints(`<span><b>Throw</b>remove</span><span><b>Drag</b>move</span><span><b>Click</b>more</span><span class="wide"><b>Scroll</b>bigger or smaller part</span>` + (S.opts.latched ? '' : `<span>Let go of <kbd>${k}</kbd> to land</span>`));
  }

  // ------------------------------------------------------------ the hand

  const moveEvents = ['pointermove', 'mousemove', 'mouseover', 'mouseout', 'pointerover', 'pointerout', 'mouseenter', 'mouseleave', 'pointerrawupdate', 'touchmove', 'scroll'];
  function listen(on) {
    const f = on ? addEventListener : removeEventListener;
    f('pointermove', move, true);
    f('wheel', wheel, { capture: true, passive: false });
    f('resize', resized);
    for (const t of moveEvents.slice(1, -1)) f(t, mute, true);
  }
  const mute = (e) => e.stopImmediatePropagation();
  const resized = () => { if (S && !S.closing) { finish(S); } };

  function under(x, y) {
    let best = null;
    for (const n of S.nodes) {
      if (!n.id || n.gone || n.fade || (best && (n.z < best.z || (n.z === best.z && n.id < best.id)))) continue;
      const q = scene.pick(x, y, n.z);
      if (q.x >= n.x && q.y >= n.y && q.x <= n.x + n.w && q.y <= n.y + n.h) best = n;
    }
    return best;
  }
  // People point at a thumbnail and mean the whole card, so start there.
  function likely(leaf) {
    let n = leaf;
    const big = S.vw * S.vh * 0.42;
    for (let p = leaf; p; p = p.part.parent && S.byEl.get(p.part.parent.el)) {
      const a = p.w * p.h;
      if (a > big && p !== leaf && !p.part.floats) break;
      if (p.part.repeated || p.part.floats) return p;
      if (p !== leaf && p.part.box && leaf.w * leaf.h > a * 0.3) n = p;
    }
    return n;
  }
  function aimAt(leaf) {
    const me = S;
    if (!leaf) { me.over = null; me.leaf = null; return; }
    if (leaf === me.leaf) return;
    // Someone who scrolled up to a bigger part keeps it while still inside it.
    if (me.chosen && !me.chosen.gone && group(me.chosen).includes(leaf)) { me.leaf = leaf; me.over = me.chosen; return; }
    me.chosen = null; me.leaf = leaf; me.over = likely(leaf);
  }
  function resizePick(dir) {
    const me = S;
    const cur = me.pin || me.over;
    if (!cur) return;
    let next = null;
    if (dir > 0) next = cur.part.parent && me.byEl.get(cur.part.parent.el);
    else {
      const line = [];
      for (let p = me.leaf; p && p !== cur; p = p.part.parent && me.byEl.get(p.part.parent.el)) line.push(p);
      next = line.at(-1) || (cur.part.kids[0] && me.byEl.get(cur.part.kids[0].el));
    }
    if (!next || next.gone) return;
    if (me.pin) me.pin = next;
    me.over = me.chosen = next;
    wake();
  }

  function move(e) {
    e.stopImmediatePropagation();
    const me = S;
    if (!me || me.closing || !e.isTrusted) return;
    const p = { x: e.clientX, y: e.clientY, t: e.timeStamp };
    me.pointer = p;
    const h = me.held;
    if (h) {
      for (const c of e.getCoalescedEvents?.() || []) h.trail.push({ x: c.clientX, y: c.clientY, t: c.timeStamp });
      recent(h.trail, p);
      h.moved = Math.max(h.moved, Math.hypot(p.x - h.start.x, p.y - h.start.y));
      if (h.size) {
        const c = scene.project(h.n.x + h.n.w / 2 + h.n.dx, h.n.y + h.n.h / 2 + h.n.dy, h.n.z);
        h.s = clamp(Math.hypot(p.x - c.x, p.y - c.y) / h.reach, 0.25 / h.base, 5 / h.base);
      } else h.fast = speed(h.trail).v > THROW_SPEED || offEdge(p);
    } else {
      const b = hud.hit(p.x, p.y);
      hud.hover(b);
      if (!me.pin) aimAt(b || hud.inTag(p.x, p.y) ? null : under(p.x, p.y));
      hud.cursor(b ? 'pointer' : me.over || me.pin ? 'grab' : 'default');
    }
    wake();
  }
  // Keep the last moment of the movement, plus one point from before it, so a quick
  // flick still has a length when the screen could only draw a frame or two of it.
  function recent(trail, p) {
    trail.push(p);
    while (trail.length > 2 && p.t - trail[1].t > 70) trail.shift();
  }
  const offEdge = (p) => p.x < 14 || p.y < 14 || p.x > S.vw - 14 || p.y > S.vh - 14;
  function speed(trail) {
    const a = trail[0], b = trail.at(-1);
    const dt = Math.max(8, b.t - a.t);
    return { x: (b.x - a.x) / dt, y: (b.y - a.y) / dt, v: Math.hypot(b.x - a.x, b.y - a.y) / dt };
  }

  function pointer(e) {
    e.preventDefault();
    e.stopImmediatePropagation();
    const me = S;
    if (!me || me.closing) return;
    if (e.type === 'pointerdown') {
      if (e.button !== 0) return;
      me.pointer = { x: e.clientX, y: e.clientY, t: e.timeStamp };
      const b = hud.hit(e.clientX, e.clientY);
      if (b) {
        if (b.dataset.act === 'size') return grabSize(e);
        me.press = b; b.classList.add('down'); return;
      }
      if (hud.inTag(e.clientX, e.clientY)) return;
      freshen();
      if (me.pin) {
        const at = under(e.clientX, e.clientY);
        if (!at || !group(me.pin).includes(at)) { me.pin = null; me.leaf = null; aimAt(at); if (!at) return wake(); } else me.over = me.pin;
      } else { me.leaf = null; aimAt(under(e.clientX, e.clientY)); }
      if (me.over) grab(me.over, e);
    } else if (e.type === 'pointerup') {
      if (me.press) { const b = me.press; me.press = null; b.classList.remove('down'); if (hud.hit(e.clientX, e.clientY) === b) act(b.dataset.act); return; }
      if (me.held) drop(e);
    }
    wake();
  }

  function grab(n, e) {
    const me = S;
    if (me.loose) { for (const m of me.loose.members) Object.assign(m, { dx: 0, dy: 0, rx: 0, ry: 0, rz: 0, scale: 1 }); me.loose = null; }
    const p = { x: e.clientX, y: e.clientY, t: e.timeStamp };
    me.held = { n, members: group(n), from: scene.pick(p.x, p.y, n.z), start: p, trail: [p], moved: 0, wasPin: me.pin };
    hud.cursor('grabbing');
    hud.el.hud.classList.remove('idle');
  }
  function grabSize(e) {
    const me = S, n = me.pin;
    const c = scene.project(n.x + n.w / 2, n.y + n.h / 2, n.z);
    const was = editFor(n)?.to?.s || 1;
    me.held = { n, size: true, s: 1, base: was, members: group(n), reach: Math.max(20, Math.hypot(e.clientX - c.x, e.clientY - c.y)), start: { x: e.clientX, y: e.clientY }, trail: [], moved: 0 };
    hud.cursor('nwse-resize');
    wake();
  }
  function drop(e) {
    const me = S, h = me.held;
    me.held = null;
    hud.cursor('grab');
    const p = { x: e.clientX, y: e.clientY, t: e.timeStamp };
    if (h.size) {
      if (Math.abs(h.s - 1) < 0.02) { me.loose = h; return; }
      return keepPlace(h, 0, 0, h.s);
    }
    recent(h.trail, p);
    const v = speed(h.trail);
    if (h.moved < 7) {
      me.loose = h;
      me.pin = h.wasPin === h.n ? null : h.n;
      return;
    }
    if (h.moved > 24 && v.v > THROW_SPEED || offEdge(p)) return throwOut(h, v);
    me.pin = null;
    if (h.moved < 14) { me.loose = h; return; }
    const q = scene.pick(p.x, p.y, h.n.z);
    keepPlace(h, q.x - h.from.x, q.y - h.from.y, 1);
  }

  let wheelSum = 0, wheelAt = 0;
  function wheel(e) {
    e.preventDefault();
    e.stopImmediatePropagation();
    if (!S || S.closing || S.held) return;
    if (e.timeStamp - wheelAt > 260) wheelSum = 0;
    wheelAt = e.timeStamp;
    wheelSum += e.deltaMode ? e.deltaY * 34 : e.deltaY;
    if (Math.abs(wheelSum) >= 50) { resizePick(wheelSum < 0 ? 1 : -1); wheelSum = 0; }
  }

  function key(e) {
    const me = S;
    if (!me || me.closing || e.repeat) return;
    if (e.code === 'Escape') { if (me.held) { me.loose = me.held; me.held = null; wake(); } else if (me.pin) { me.pin = null; wake(); } else close(); return; }
    if (e.code === 'KeyZ') return act('undo');
    if (e.code === 'KeyA' && me.offer) return act('all-after');
    if (e.code === 'Delete' || e.code === 'Backspace' || e.code === 'KeyX') return act('remove');
  }

  function act(name) {
    const me = S;
    const n = me.pin || me.over;
    if (name === 'done') return close();
    if (name === 'undo') return undo();
    if (name === 'clear') return clearAll();
    if (name === 'bigger') return resizePick(1);
    if (name === 'smaller') return resizePick(-1);
    if (name === 'all-after' && me.offer) { const o = me.offer; me.offer = null; return removeRest(o); }
    if (!n) return;
    const push = { x: n.x + n.w / 2 > me.vw / 2 ? 1.5 : -1.5, y: -0.5, v: 1.6 };
    if (name === 'remove') throwOut({ n, members: group(n), from: { x: n.x + n.w / 2, y: n.y + n.h / 2 } }, push);
    if (name === 'remove-all') throwOut({ n, members: group(n), from: { x: n.x + n.w / 2, y: n.y + n.h / 2 } }, push, true);
    if (name === 'unplace') {
      const ed = editFor(n);
      if (ed) { GM.sentry.remove(ed.id); me.made.push({ kind: 'took', edits: [ed] }); n.acts = null; me.pin = null; hud.note(''); rescan(); header(); }
    }
    wake();
  }

  // ------------------------------------------------------------ making edits

  const editFor = (n) => {
    const look = GM.sentry.look;
    return look.edits.find((e) => e.op === 'place' && !e.at.in && n.part.els.some((el) => { try { return el.matches(e.at.sel); } catch { return false; } }));
  };

  // A pop-up is more than its box: there is the dimmed sheet behind it, and often the
  // page has been told not to scroll until it is answered.
  function popupSheets(part) {
    if (!part.floats) return { around: null, behind: [] };
    const root = (p) => { while (p.parent) p = p.parent; return p; };
    if (root(part) !== part) return { around: null, behind: [] };
    const around = part.sheet && S.nodes.filter((n) => n.part && !n.gone && n.part.sheet === part.sheet && !n.part.parent && n.w * n.h > 9000).length <= 1 ? part.sheet : null;
    const behind = GM.name.describe(part).kind === 'pop-up' ? S.sheets.filter((s) => s !== part.sheet && s.z <= part.z && s.els[0].isConnected) : [];
    return { around, behind };
  }

  function makeHide(part, all) {
    const { around, behind } = all ? { around: null, behind: [] } : popupSheets(part);
    const where = GM.name.address(around || part, all);
    if (!where) return null;
    const at = where.at;
    for (const x of behind) {
      const b = GM.name.address(x, false);
      if (!b.at.in && !at.in) { at.sel += `,${b.at.sel}`; if (b.at.path) at.path ||= b.at.path; }
    }
    if (part.floats) {
      const h = getComputedStyle(document.documentElement), b = getComputedStyle(document.body);
      if (/hidden|clip/.test(h.overflowY + b.overflowY) || b.position === 'fixed') at.unlock = true;
      if (part.els[0].closest?.('dialog:modal')) at.modal = true;
    }
    const d = GM.name.describe(part);
    return { edit: { op: 'hide', at, name: d.name, kind: d.kind, many: all ? where.count : 0 }, where, unveil: !!(around || behind.length) };
  }

  function throwOut(h, v, all) {
    const me = S;
    me.pin = me.over = me.leaf = me.chosen = null;
    const plan = freshen(h.n) ? makeHide(h.n.part, all) : null;
    if (!plan) { me.loose = h; return; }
    const k = 1000 / scene.cam.s;
    const len = Math.max(0.01, v.v);
    const pace = clamp(len, 1.1, 3.4) / len;
    const vel = [v.x * k * pace, v.y * k * pace, 260];
    const record = { kind: 'hid', nodes: [] };
    const launch = (n, members, delay) => {
      for (const m of members) { m.up = null; record.nodes.push(m); }
      (me.flying ||= []).push({ n, members, vel, spin: [clamp(-vel[1] / 900, -3, 3), clamp(vel[0] / 900, -3, 3), clamp(vel[0] / 2600, -1, 1)], t: -delay, fuse: me.calm ? 0.16 : 0.13, hit: h.from, record });
    };
    launch(h.n, h.members, 0);
    if (plan.unveil) { me.veilOff = true; record.unveil = true; }
    if (all) {
      let i = 0;
      for (const n of [...me.nodes]) {
        if (!n.id || n === h.n || n.gone || record.nodes.includes(n)) continue;
        if (n.part.els.some((el) => { try { return el.matches(plan.edit.at.sel); } catch { return false; } })) launch(n, group(n), 0.03 * ++i);
      }
    }
    const edit = GM.sentry.add(plan.edit);
    record.edits = [edit];
    me.made.push(record);
    GM.on?.('hide', edit);
    const mates = all ? null : GM.name.address(h.n.part, true);
    me.offer = null;
    if (!all && h.n.part.repeated && mates && mates.count >= 1) me.offer = { part: h.n.part, sel: mates.at, count: mates.count };
    const what = all ? `All ${plan.where.count} like <b>${esc(plan.edit.name)}</b> are gone` : `<b>${esc(plan.edit.name)}</b> is gone`;
    hud.note(`<span class="what">${what}</span>` + (me.offer ? `<button data-act="all-after">Remove all ${me.offer.count} like it <kbd>A</kbd></button>` : '') + `<button data-act="undo">${ICON.undo}Undo <kbd>Z</kbd></button>`);
    rescan();
    for (const ms of [260, 900]) setTimeout(() => { if (S === me && !me.closing) rescan(); }, ms);
    header();
    wake();
  }

  function removeRest(offer) {
    const me = S;
    const n = me.nodes.find((m) => m.id && !m.gone && !m.fade && m.part.els.some((el) => { try { return el.matches(offer.sel.sel); } catch { return false; } }));
    if (n) return throwOut({ n, members: group(n), from: { x: n.x + n.w / 2, y: n.y + n.h / 2 } }, { x: n.x > me.vw / 2 ? 1.5 : -1.5, y: -0.5, v: 1.6 }, true);
    const d = GM.name.describe(offer.part);
    const edit = GM.sentry.add({ op: 'hide', at: offer.sel, name: d.name, kind: d.kind, many: offer.count });
    me.made.push({ kind: 'hid', edits: [edit], nodes: [] });
    hud.note(''); header(); rescan();
  }

  const px = (v) => { const m = String(v).match(/-?[\d.]+px/g); return m ? m.map(parseFloat) : null; };
  function keepPlace(h, dx, dy, s) {
    const me = S, n = h.n;
    if (!freshen(n)) { me.loose = h; return; }
    const el = n.part.els[0];
    const old = editFor(n);
    let edit;
    if (old) edit = { ...old, to: { ...old.to, x: old.to.x + dx, y: old.to.y + dy, s: clamp(old.to.s * s, 0.2, 6) } };
    else {
      const where = GM.name.address(n.part, false);
      const cs = getComputedStyle(el);
      const was = px(cs.translate) || [0, 0];
      const d = GM.name.describe(n.part);
      edit = { op: 'place', at: where.at, to: { x: was[0] + dx, y: (was[1] || 0) + dy, s, rel: cs.position === 'static' }, name: d.name, kind: d.kind, many: 0 };
    }
    edit.to.x = Math.round(edit.to.x); edit.to.y = Math.round(edit.to.y); edit.to.s = Math.round(edit.to.s * 100) / 100;
    // Laid over other things, see-through text would be unreadable.
    const spot = { x: n.x + dx, y: n.y + dy, w: n.w * s, h: n.h * s };
    const mine = new Set(h.members);
    const covers = me.nodes.some((o) => o.id && !o.gone && !mine.has(o) && !o.part.els[0].contains(el) && !o.part.kids.length &&
      Math.min(o.x + o.w, spot.x + spot.w) - Math.max(o.x, spot.x) > 8 && Math.min(o.y + o.h, spot.y + spot.h) - Math.max(o.y, spot.y) > 8);
    if (covers && !n.part.media && rgba(getComputedStyle(el).backgroundColor)[3] < 0.9 && !edit.to.bg) edit.to.bg = n.part.bg;
    else if (!covers) delete edit.to.bg;
    const made = GM.sentry.add(edit);
    me.made.push({ kind: old ? 'moved' : 'put', edits: [made], before: old });
    // Hand the drag offset over to the new resting place so nothing jumps.
    for (const m of h.members) {
      const sc = m.scale;
      m.fx += m.dx - (sc - 1) * m.w / 2 - (sc - 1) * m.ox; m.fy += m.dy - (sc - 1) * m.h / 2 - (sc - 1) * m.oy;
      m.w *= sc; m.h *= sc; m.ox *= sc; m.oy *= sc; m.k *= sc; m.radius *= sc;
      Object.assign(m, { dx: 0, dy: 0, scale: 1, acts: null }); settle(m);
    }
    me.loose = { n, members: h.members };
    me.pin = s !== 1 ? n : null; me.leaf = null;
    hud.note(`<span class="what"><b>${esc(made.name)}</b> ${s !== 1 ? `is now ${Math.round(made.to.s * 100)}% of its size` : 'stays here now'}</span><button data-act="undo">${ICON.undo}Undo <kbd>Z</kbd></button>`);
    rescan();
    header();
    wake();
  }

  function undo() {
    const me = S;
    const r = me.made.pop();
    if (!r) return;
    if (r.kind === 'moved') GM.sentry.add(r.before);
    else if (r.kind === 'took' || r.kind === 'cleared') GM.sentry.restore(r.edits);
    else for (const e of r.edits) GM.sentry.remove(e.id);
    me.offer = null;
    hud.note('');
    // Time runs backwards: the pieces fly home and become the part again.
    if (r.kind === 'hid') {
      if (r.unveil) me.veilOff = false;
      me.flying = (me.flying || []).filter((f) => f.record !== r);
      for (const n of r.nodes) {
        const piece = r.pieces?.find((s) => s.n === n && scene.shards.has(s));
        const back = () => { Object.assign(n, blank(), { gone: false, fade: false, key: n.key, own: n.own, mode: n.mode, region: n.region, k: n.k, radius: n.radius, z: piece ? n.tz : 0, alpha: piece ? 1 : 0 }); rescan(); wake(); };
        if (piece) { piece.dir = -1; piece.done = back; } else back();
      }
    }
    rescan();
    header();
    wake();
  }

  function clearAll() {
    const me = S;
    const was = GM.sentry.clear();
    if (!was.length) return;
    me.made.push({ kind: 'cleared', edits: was });
    me.offer = null; me.pin = null; me.veilOff = false;
    hud.note(`<span class="what"><b>Everything is back</b> on ${esc(GM.sentry.host)}</span><button data-act="undo">${ICON.undo}Undo <kbd>Z</kbd></button>`);
    for (const n of me.nodes) if (n.gone && n.id && !n.fade) Object.assign(n, blank(), { gone: false, alpha: 0, key: n.key, k: n.k, radius: n.radius, own: n.own, mode: n.mode, region: n.region });
    rescan();
    header();
    wake();
  }

  // The page closed the gap. Look at it again and let every panel glide to where its
  // part is now. Parts we have no picture of yet are drawn as a blueprint.
  function rescan(again = true) {
    const me = S;
    if (!me || me.closing) return;
    if (again) GM.sentry.settled().then(() => { if (S === me && !me.closing) rescan(false); });
    const { parts } = GM.scan(me.vw, me.vh);
    const busy = new Set((me.flying || []).flatMap((f) => f.members));
    const seen = new Set();
    for (const p of parts) {
      let n = null;
      for (const el of p.els) { const c = me.byEl.get(el); if (c && !seen.has(c)) { n = c; break; } }
      if (!n) n = me.nodes.find((c) => c.part && !c.gone && !seen.has(c) && !c.part.els[0].isConnected && twin(c.part, p)) || null;
      if (n && busy.has(n)) continue;
      if (!n) {
        n = addNode(me, p);
        if (!n) continue;
        n.alpha = 0; n.born = me.t; n.mode = 1;
        n.own = scene.texture(blueprint(p));
      } else {
        if (n.gone && !me.nodes.includes(n)) continue;
        for (const el of n.part.els) if (me.byEl.get(el) === n) me.byEl.delete(el);
        n.part = p; n.fade = false; n.acts = null; n.mates = null;
        for (const el of p.els) me.byEl.set(el, n);
        const { rw, even } = aimNode(n);
        const sx = n.full0.x + n.to.ox / n.k, sy = n.full0.y + n.to.oy / n.k, sw = p.rect.w / n.k, sh = p.rect.h / n.k;
        const shown = Math.max(0, Math.min(sx + sw, me.vw) - Math.max(sx, 0)) * Math.max(0, Math.min(sy + sh, me.vh) - Math.max(sy, 0)) / (sw * sh);
        if (n.mode === 0 && (shown < 0.55 || (!even && p.text && Math.abs(rw - 1) > 0.12))) { n.mode = 1; n.own = scene.texture(blueprint(p)); }
      }
      seen.add(n);
    }
    // A part can stop being worth its own panel when the page closes up (a thumbnail that
    // now fills its card). It still holds its piece of the picture, so it has to come along.
    for (const n of me.nodes) {
      if (!n.id || n.gone || seen.has(n) || busy.has(n)) continue;
      const at = GM.whereIs(n.part, me.vw, me.vh);
      if (!at) { n.fade = true; continue; }
      n.fade = false;
      Object.assign(n.part, at);
      const up = n.part.parent && me.byEl.get(n.part.parent.el);
      n.part.parent = up && !up.gone ? up.part : null;
      if (up && !up.part.kids.includes(n.part)) up.part.kids.push(n.part);
      aimNode(n);
    }
    me.deep = Math.max(1, ...parts.map((p) => p.level));
    link(me);
    me.lit = null; me.litFor = undefined;
    if (me.over?.gone || me.over?.fade) me.over = null;
    if (me.pin?.gone || me.pin?.fade) me.pin = null;
    wake();
  }

  // Send a panel to where its part is now, scaled if the part was scaled.
  function aimNode(n) {
    const p = n.part;
    const rw = p.full.w / n.full0.w, rh = p.full.h / n.full0.h;
    const even = Math.abs(rw - rh) < 0.035 * rw;
    n.k = even ? rw : 1;
    n.to = { fx: p.full.x, fy: p.full.y, ox: p.rect.x - p.full.x, oy: p.rect.y - p.full.y, w: p.rect.w, h: p.rect.h };
    return { rw, even };
  }

  // Busy pages throw elements away and build identical ones while we hold a picture of
  // the old ones. Same kind of element in the same spot is the same part.
  const twin = (a, b) => {
    const [x, y] = [a.els[0], b.els[0]];
    const near = (ks) => ks.every((k) => Math.abs(a.full[k] - b.full[k]) < 7);
    if (x.localName !== y.localName || !near(['w', 'h'])) return false;
    if (near(['x', 'y'])) return true;
    const h = GM.name.handles(x)[0];   // moved meanwhile, but carrying the same name
    return !!h && h.w >= 6 && y.matches(h.css);
  };
  const freshen = (n) => {
    if (n ? !n.part.els[0].isConnected : S.nodes.some((m) => m.part && !m.gone && !m.part.els[0].isConnected)) rescan();
    return !n || n.part.els[0].isConnected;
  };

  // A line drawing of a part: its boxes, its pictures as frames, its real words.
  function blueprint(p) {
    const s = Math.min(2, devicePixelRatio || 1, 1400 / Math.max(p.rect.w, p.rect.h));
    const c = new OffscreenCanvas(Math.max(2, Math.round(p.rect.w * s)), Math.max(2, Math.round(p.rect.h * s)));
    const g = c.getContext('2d');
    g.fillStyle = 'rgba(10,24,34,.86)'; g.fillRect(0, 0, c.width, c.height);
    g.scale(s, s); g.translate(-p.rect.x, -p.rect.y);
    g.strokeStyle = 'rgba(169,230,255,.07)'; g.lineWidth = 1;
    g.beginPath();
    for (let x = p.rect.x - p.rect.h; x < p.rect.x + p.rect.w; x += 14) { g.moveTo(x, p.rect.y + p.rect.h); g.lineTo(x + p.rect.h, p.rect.y); }
    g.stroke();
    let budget = 260;
    const draw = (el) => {
      if (budget-- < 0) return;
      const r = el.getBoundingClientRect();
      if (r.bottom < p.rect.y || r.top > p.rect.y + p.rect.h) return;
      if (/^(IMG|VIDEO|CANVAS|IFRAME|svg)$/.test(el.tagName) && r.width > 6) {
        g.fillStyle = 'rgba(169,230,255,.09)'; g.fillRect(r.left, r.top, r.width, r.height);
        if (r.width > 40) { g.strokeStyle = 'rgba(169,230,255,.3)'; g.strokeRect(r.left + 0.5, r.top + 0.5, r.width - 1, r.height - 1); g.beginPath(); g.moveTo(r.left, r.top); g.lineTo(r.right, r.bottom); g.moveTo(r.right, r.top); g.lineTo(r.left, r.bottom); g.strokeStyle = 'rgba(169,230,255,.13)'; g.stroke(); }
        return;
      }
      const root = GM.sentry.openRoot(el);
      for (const n of (root || el).childNodes) {
        if (n.nodeType === 1) { if (!/^(SCRIPT|STYLE|TEMPLATE)$/.test(n.tagName)) draw(n); continue; }
        if (n.nodeType !== 3 || !n.data.trim()) continue;
        const cs = getComputedStyle(el);
        if (cs.visibility === 'hidden') continue;
        g.font = `${cs.fontWeight} ${cs.fontSize} ${cs.fontFamily}`; g.fillStyle = 'rgba(205,240,255,.86)'; g.textBaseline = 'middle';
        const range = document.createRange();
        for (const m of n.data.slice(0, 700).matchAll(/\S+/g)) {
          range.setStart(n, m.index); range.setEnd(n, m.index + m[0].length);
          const b = range.getBoundingClientRect();
          if (b.width) g.fillText(m[0], b.left, b.top + b.height / 2);
        }
      }
    };
    draw(p.els[0]);
    return c;
  }

  // ------------------------------------------------------------ closing

  function close() {
    const me = S;
    if (!me || me.closing) return;
    me.closing = true;
    me.closeAt = me.t;
    if (me.held) { me.loose = me.held; me.held = null; }
    me.pin = me.over = null;
    if (!hud || !hud.host.isConnected) return;   // still loading: open() will see it and stop
    hud.visible(false);
    hud.host.style.pointerEvents = 'none';
    me.last = performance.now();
    wake();
    // Whatever happens to the animation (a hidden tab stops it), the page comes back.
    setTimeout(() => { if (S === me) finish(me); }, 700);
  }

  function land(me) {
    if (me.landing) return;
    me.landing = true;
    listen(false);
    const host = hud.host;
    const fade = host.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 90, fill: 'forwards' });
    const end = () => { finish(me); fade.cancel(); };
    fade.onfinish = end;
  }

  // Take everything down, at once. Safe to call at any moment.
  function finish(me) {
    if (me.dead) return;
    me.dead = true;
    if (S === me) S = null;
    cancelAnimationFrame(raf); raf = 0;
    listen(false);
    if (hud) { hud.hide(); hud.host.style.pointerEvents = ''; hud.hover(null); }
    for (const n of me.nodes) if (n.own && scene) scene.gl.deleteTexture(n.own);
    scene?.unload();
    idleTimer = setTimeout(() => { scene?.destroy(); scene = null; hud = null; }, 25000);
    me.opts.onClose();
    GM.on?.('close', me.made.length);
    if (me.made.length) after(me);
  }

  function after(me) {
    const hid = me.made.filter((m) => m.kind === 'hid').length;
    const moved = new Set(me.made.filter((m) => m.kind === 'put' || m.kind === 'moved').flatMap((m) => m.edits.map((e) => e.id))).size;
    const words = [hid && `${many(hid, 'part')} removed`, moved && `${many(moved, 'part')} moved`].filter(Boolean).join(', ');
    if (!words) return;
    const made = [...me.made];
    const back = () => {
      const r = made.pop();
      if (!r) return GM.hud.hideToast();
      if (r.kind === 'moved') GM.sentry.add(r.before);
      else if (r.kind === 'took' || r.kind === 'cleared') GM.sentry.restore(r.edits);
      else r.edits.forEach((e) => GM.sentry.remove(e.id));
      if (made.length) say(`${many(made.length, 'change')} left`); else GM.hud.showToast('Undone.', {}, 1800);
    };
    const say = (text) => GM.hud.showToast(`<span class="what"><b>${esc(text)}</b> on ${location.protocol === 'chrome-extension:' ? 'this page' : esc(GM.sentry.host)}. It stays this way.</span><button data-act="undo">${ICON.undo}Undo</button>`, { undo: back });
    say(words[0].toUpperCase() + words.slice(1));
  }

  // For tests and recordings: with GM.byHand set, time only moves when told to.
  const advance = (ms) => { if (S) tick(S.last + ms); };

  GM.lens = { advance, open, close, key, pointer, hideToast: GM.hud.hideToast, get state() { return S; }, get scene() { return scene; }, get hud() { return hud; } };
})();
