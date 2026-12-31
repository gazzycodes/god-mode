// The conductor: takes the picture and the parts, runs the motion, listens to the
// hand, and turns gestures into edits. Everything it starts, it stops on close().
(() => {
  const GM = globalThis.GM;
  const { ICON, esc, many } = GM.hud;

  const THROW_SPEED = 0.85;    // px per ms at release that counts as a throw
  const PANE = [0.066, 0.094, 0.124, 0.6];   // plain glass, same as scene.js mixes it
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
      me.band = { x: 0, y: 0, w: me.vw, h: me.vh };
      me.scroller = GM.findScroller(me.vw, me.vh);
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
      Object.assign(scene.cam, { rx: 0, ry: 0, s: 1, x: 0, y: 0, px: me.vw / 2, py: me.vh / 2 });
      hud.photos.replaceChildren();
      scene.draw(me.nodes, 0, false);
      hud.host.style.opacity = '1';
      hud.show();
      hud.visible(false);
      hud.note(''); hud.tag(null, null); hud.grip(null); hud.ring(null); hud.cursor('default');
      listen(true);
      header(); hints();
      stand(me);
      setTimeout(() => { if (S === me && !me.closing) hud.visible(true); }, me.calm ? 0 : 200);
      me.last = performance.now();
      wake();
      GM.tell('open');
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
  function keyFor(me, r, css, kids = [], veil = null, whole = false) {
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
    if (whole && (!top || top[0] < n * 0.6)) return SOLID;   // a photo or a gradient behind it all
    let c = n > 7 && top[0] > n * 0.3 ? [top[1] / 255, top[2] / 255, top[3] / 255] : null;
    if (!c) { const s = rgba(css); if (s[3] < 0.5) return SOLID; c = s.slice(0, 3).map((v, i) => (veil ? v * (1 - veil[3]) + veil[i] * veil[3] : v)); }
    return calmColor(c) ? [...c, 1] : SOLID;
  }

  const blank = () => ({ dx: 0, dy: 0, rx: 0, ry: 0, rz: 0, scale: 1, z: 0, vz: 0, lift: 0, hot: 0, near: 0, grab: 0, alpha: 1, dim: 1, mode: 0, k: 1, radius: 0, key: SOLID });

  function buildNodes(me, { parts, sheets, ground, loose }) {
    me.sheets = sheets; me.loose_ = loose; me.boost = 1; me.todo = [];
    scene.light = 0; me.light = 0;
    const veil = sheets.find((s) => s.color);
    me.veil = veil ? { z: veil.z, rgba: rgba(veil.color) } : null;
    const base = { ...blank(), key: keyFor(me, { x: 0, y: 0, w: me.vw, h: me.vh }, ground, parts.filter((p) => !p.parent), null, true), id: 0, part: null, x: 0, y: 0, w: me.vw, h: me.vh, srcX: 0, srcY: 0, tz: 0, veil: me.veil?.rgba };
    me.nodes = [base];
    // The rest of the page as a sheet of glass, for when you zoom out past the window.
    me.page = { ...blank(), id: -1, x: 0, y: 0, w: me.vw, h: me.vh, srcX: 0, srcY: 0, z: -3, alpha: 0, mode: 3, region: [...PANE.slice(0, 3), 0.5] };
    me.nextId = 1;
    me.deep = Math.max(1, ...parts.map((p) => p.level));
    // A pop-up or a bar lying over a part would give away the wrong colour for it.
    me.above = parts.filter((p) => p.floats && !p.parent);
    for (const p of parts) addNode(me, p);
    link(me);
  }
  function addNode(me, p) {
    if (me.nodes.length > 460) return null;
    const r = p.rect;
    const n = { ...blank(), ax: 0, ay: 0, bx: 0, by: 0, base: 0, hug: 0, hugTo: 0, id: me.nextId++, part: p, full0: { ...p.full }, fx: p.full.x, fy: p.full.y, ox: r.x - p.full.x, oy: r.y - p.full.y, w: r.w, h: r.h, radius: p.radius, key: p.media || p.image ? SOLID : keyFor(me, r, p.bg, p.floats || !me.above?.length ? p.kids : [...p.kids, ...me.above], me.veil && p.z < me.veil.z ? me.veil.rgba : null) };
    if (me.veil && p.z < me.veil.z) n.veil = me.veil.rgba;
    n.to = { fx: n.fx, fy: n.fy, ox: n.ox, oy: n.oy, w: n.w, h: n.h };
    settle(n);
    me.nodes.push(n);
    for (const el of p.els) me.byEl.set(el, n);
    return n;
  }
  const settle = (n) => { n.x = n.fx + n.ox + n.ax; n.y = n.fy + n.oy + n.ay; n.srcX = n.full0.x + n.ox / n.k; n.srcY = n.full0.y + n.oy / n.k; };
  function link(me) {
    const step = clamp(230 / me.deep, 38, 62) * (me.calm ? 0.45 : 1);
    const hulls = [];   // what is already in place: [node, its height]
    for (const n of me.nodes) {
      if (!n.part) continue;
      n.up = n.part.parent ? me.byEl.get(n.part.parent.el) : null;
      n.tz = n.part.level * step + (n.part.media ? 6 : 0);
      n.floor = 0;
    }
    // Floating, or stuck to an edge while the page scrolls under it.
    const lifts = (n) => { for (let p = n; p; p = p.up) if (p.part.floats || p.part.sticky) return true; return false; };
    for (const n of me.nodes) if (n.part && !n.gone && !lifts(n)) hulls.push(n);
    // Whatever floats over the page floats over everything it covers here as well. Where
    // nothing is under it (a bar along an edge) it only rises a little.
    const roots = new Map();
    for (const n of me.nodes) {
      if (!n.part || !lifts(n)) continue;
      let top = n; while (top.up && lifts(top.up)) top = top.up;
      if (!roots.has(top)) roots.set(top, []);
      roots.get(top).push(n);
    }
    for (const [top, members] of [...roots].sort((a, b) => a[0].part.z - b[0].part.z)) {
      const a = top.part.rect;
      const on = new Set();   // what it sits on is not something it covers
      for (let p = top.up; p; p = p.up) on.add(p);
      let roof = 0;
      for (const n of hulls) {
        if (on.has(n)) continue;
        const b = n.part.rect;
        if (n.tz > roof && Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x) > 8 && Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y) > 8) roof = n.tz;
      }
      const add = Math.max(top.part.sticky ? 26 : 0, roof + (roof ? 48 : 0) - top.tz);   // clear of a part that rises under the pointer
      for (const n of members) n.tz += add;
      top.floor = roof ? roof + 46 : 0;
      for (const n of members) if (!n.gone) hulls.push(n);
    }
    me.inOrder = me.nodes.filter((n) => n.part).sort((a, b) => a.part.level - b.part.level);
    for (const n of me.inOrder) n.base = n.tz;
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
      me.clock = (me.clock || 0) + clamp(gap / 1000, 0, 0.4);    // real time, however few frames there are
      const c0 = performance.now();
      const moving = step(me, dt);
      if (S !== me) return;
      if (me.videoDirty) pumpVideos(me);
      if (!me.unseen) scene.draw(me.page.alpha > 0.01 ? [me.page, ...me.nodes] : me.nodes, me.L, !me.plain);
      hangPhotos(me);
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
    const cam = scene.cam;
    const on = out ? 0 : 1;
    const w = out ? 21 : 9.5, z = out ? 1 : 0.86;
    me.cv ||= {};
    const bag = Object.assign(me.cv, cam, { L: me.L });
    const goal = out ? { rx: 0, ry: 0, s: 1, x: 0, y: 0, px: me.vw / 2, py: me.vh / 2 } : aimCam(me);
    const q = me.panning ? 60 : me.view ? 15 : w;
    run(spring(bag, 'rx', 'vrx', goal.rx, w, z, dt, 0.0004));
    run(spring(bag, 'ry', 'vry', goal.ry, w, z, dt, 0.0004));
    run(spring(bag, 's', 'vs', goal.s, out ? w : me.view ? 15 : w, me.view ? 1 : z, dt, 0.0003));
    for (const k of ['x', 'y', 'px', 'py']) run(spring(bag, k, 'v' + k, goal[k], out ? w : q, me.view || out ? 1 : z, dt, 0.15));
    run(ease(bag, 'L', on, out ? 15 : 8, dt));
    Object.assign(cam, { rx: bag.rx, ry: bag.ry, s: bag.s, x: bag.x, y: bag.y, px: bag.px, py: bag.py });
    me.L = bag.L;
    run(ease(me, 'boost', out ? 1 : boostFor(me, goal.s), 9, dt));
    scene.aim();
    if (me.restless && !out && me.t > me.restless) { me.restless = 0; calmDown(me); }
    if (me.restless) busy = true;

    run(ease(me, 'light', me.veilOff ? 1 : 0, 7, dt)); scene.light = me.light;
    const base = me.nodes[0];
    base.lift = me.L; base.dim = 1 - (base.key[3] ? 0.3 : 0.56) * me.L;
    const ext = extent(me);
    Object.assign(me.page, { x: ext.x, y: ext.y, w: ext.w, h: ext.h, lift: me.L });
    run(ease(me.page, 'alpha', !out && ext.h > me.vh + 20 && (me.view || me.band.h > me.vh) ? 1 : 0, 8, dt));
    scene.floor = me.page.alpha > 0.02 ? ext : { x: 0, y: 0, w: me.vw, h: me.vh };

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
      if (n.fade && n.alpha < 0.01) { retire(me, n); continue; }
      if (me.t > wait + born) {
        const goal = on * (n.base * me.boost + (me.calm ? 6 : 15) * n.near + (me.calm ? 10 : 30) * n.hot + (me.held && hot ? 34 : 0));
        run(spring(n, 'z', 'vz', goal, out ? 21 : 12.5, out ? 1 : 0.68, dt, 0.08));
      } else busy = true;
      n.lift = clamp(n.z / Math.max(20, n.base * 0.8), 0, 1);
      run(ease(n, 'hug', n.hugTo, 7, dt, 0.004));
      // gliding to a new place after the page closed the gap
      let slid = false;
      for (const k of ['fx', 'fy', 'ox', 'oy', 'w', 'h']) slid = spring(n, k, 'v' + k, n.to[k], me.calm ? 40 : 11, 0.88, dt, 0.06) || slid;
      if (slid) { settle(n); busy = true; }
    }

    me.nodes = me.nodes.filter((n) => !n.retired);
    const steady = GM.Scene.look({ ...cam, ...restTilt(me, cam.s) }, me.vw, me.vh).eye;
    GM.view.hang(me.inOrder, scene.view.eye, out ? scene.view.eye : steady, me.boost);
    run(sketch(me));
    if (!out) run(dealing(me));

    if (me.held) run(carry(me, dt)); else run(swing(me, dt));
    run(fly(me, dt));
    run(burst(me, dt));

    if (out && (me.t - me.closeAt > 0.42 || (me.L < 0.02 && Math.abs(scene.cam.py - me.vh / 2) < 2 && me.nodes.every((n) => n.gone || n.z < 1.2)))) { land(me); return true; }
    return busy;
  }

  // ------------------------------------------------------------ standing back, coming closer

  // me.view is null while everything simply fits, or { s, px, py }: a size, and the page
  // point in the middle of the window.
  const how = (me, s) => (me.calm ? 0 : 1 - 0.45 * clamp((s - 0.95) / 0.7, 0, 1));
  const restTilt = (me, s) => GM.view.tilt(0, 0, how(me, s));
  // From far away the layers would look flat, so they rise further; close up they come
  // down, so the depth you see stays the same.
  const boostFor = (me, s) => (me.fit ? clamp(s < me.fit.s ? (me.fit.s / s) ** 0.6 : me.fit.s / s, 0.25, 2.6) : 1);

  function aimCam(me) {
    const steer = me.held || me.panning ? 0.35 : 1;
    const u = me.pointer ? clamp(me.pointer.x / me.vw * 2 - 1, -1, 1) * steer : 0;
    const v = me.pointer ? clamp(me.pointer.y / me.vh * 2 - 1, -1, 1) * steer : 0;
    if (me.view) return { ...GM.view.tilt(u, v, how(me, me.view.s)), s: me.view.s, x: 0, y: 0, px: me.view.px, py: me.view.py };
    const f = me.fit;
    return { ...GM.view.tilt(u, v, how(me, f.s)), s: f.s, x: GM.view.between(f.seats, u, v, 'x'), y: GM.view.between(f.seats, u, v, 'y'), px: me.vw / 2, py: me.vh / 2 };
  }

  // Work out where to stand and which parts to keep over their own place.
  function stand(me, keep) {
    const t = performance.now();
    const boxes = hud.boxes(me.vw, me.vh);
    const tiltHow = me.calm ? 0 : 1;
    me.fit ||= { s: 0.62, seats: Array(4).fill({ x: 0, y: 0 }) };
    if (!keep) me.fit = GM.view.fit(me.inOrder, GM.Scene, me.vw, me.vh, boxes, 1, me.hugs || new Map(), tiltHow, true);
    untangle(me);
    if (!keep) me.fit = GM.view.fit(me.inOrder, GM.Scene, me.vw, me.vh, boxes, 1, me.hugs, tiltHow, false, me.fit.s);
    perf.stand = performance.now() - t;
  }
  function untangle(me) {
    const goal = aimCam(me);
    const boost = boostFor(me, goal.s);
    let list = me.inOrder;
    if (list.length > 190) {   // a long page: only what can be seen from here
      const see = seen(me, goal);
      list = list.filter((n) => n.up || (n.to.fy + n.to.oy < see.b && n.to.fy + n.to.oy + n.to.h > see.t));
      const set = new Set(list); list = list.filter((n) => !n.up || set.has(n.up));
    }
    const { hug, left } = GM.view.untangle(list, GM.Scene, { ...goal, rx: 0, ry: 0 }, me.vw, me.vh, me.loose_, boost, how(me, goal.s));
    me.hugs = hug; me.left = left;
    for (const n of list) n.hugTo = hug.get(n) || 0;
  }

  // The stretch of page that this camera can see.
  function seen(me, cam) {
    const v = GM.Scene.look(cam, me.vw, me.vh);
    const p = [[0, 0], [me.vw, 0], [0, me.vh], [me.vw, me.vh]].map(([x, y]) => v.pick(x, y, 0));
    return { l: Math.min(...p.map((q) => q.x)), r: Math.max(...p.map((q) => q.x)), t: Math.min(...p.map((q) => q.y)), b: Math.max(...p.map((q) => q.y)) };
  }
  // The whole page, in window coordinates.
  function extent(me) {
    const sc = me.scroller;
    if (!sc) return { x: 0, y: 0, w: me.vw, h: me.vh };
    if (sc === (document.scrollingElement || document.documentElement)) return { x: 0, y: -scrollY, w: me.vw, h: Math.max(me.vh, sc.scrollHeight) };
    const r = sc.getBoundingClientRect();
    return { x: r.left, y: Math.min(0, r.top - sc.scrollTop), w: r.width, h: Math.max(me.vh, sc.scrollHeight) };
  }
  const leastZoom = (me) => Math.min(me.fit.s, Math.max(0.1, (me.vh * 0.8) / extent(me).h));

  function setView(me, s, sx = me.vw / 2, sy = me.vh / 2) {
    const before = GM.Scene.look(aimCam(me), me.vw, me.vh);
    const hold = before.pick(sx, sy, 0);
    if (!me.view) { const c = before.pick(me.vw / 2, me.vh / 2, 0); me.view = { s: me.fit.s, px: c.x, py: c.y }; }
    me.view.s = clamp(s, leastZoom(me), 3);
    for (let i = 0; i < 4; i++) {
      const q = GM.Scene.look(aimCam(me), me.vw, me.vh).pick(sx, sy, 0);
      me.view.px += hold.x - q.x; me.view.py += hold.y - q.y;
    }
    moved(me);
  }
  function zoom(by, sx, sy) {
    const me = S;
    const now = me.view?.s ?? me.fit.s;
    let s = now * by;
    // Stop at "everything fits" and at life size on the way past.
    for (const stop of [me.fit.s, 1]) if ((now < stop * 0.985 && s > stop) || (now > stop * 1.015 && s < stop)) s = stop;
    setView(me, s, sx, sy);
  }
  function refit() { const me = S; me.view = null; stand(me); moved(me); }
  function pan(dx, dy) {
    const me = S;
    if (!me.view) setView(me, me.fit.s);
    const v = GM.Scene.look(aimCam(me), me.vw, me.vh);
    const a = v.pick(me.vw / 2, me.vh / 2, 0), b = v.pick(me.vw / 2 - dx, me.vh / 2 - dy, 0);
    me.view.px += b.x - a.x; me.view.py += b.y - a.y;
    moved(me);
  }
  function moved(me) {
    if (me.view) {
      // Keep the page in the window: once all of it fits, it sits in the middle.
      const e = extent(me), s = me.view.s;
      const keep = (p, from, size, win, spare) => { const half = Math.max(0, size / 2 - win / 2 / s) + spare / s; return clamp(p, from + size / 2 - half, from + size / 2 + half); };
      me.view.px = keep(me.view.px, e.x, e.w, me.vw, me.vw * 0.16);
      me.view.py = keep(me.view.py, e.y, e.h, me.vh - 90, me.vh * 0.13);
      reach(me);
    }
    me.over = null; me.leaf = null;
    me.restless = me.t + 0.16;
    wake();
  }
  // Once the camera rests: tidy up for the new angle and let the real page follow.
  function calmDown(me) {
    if (me.panning) { me.restless = me.t + 0.16; return; }
    follow(me);
    reach(me);
    untangle(me);
    if (me.pointer && !me.held && !me.pin) aimAt(under(me.pointer.x, me.pointer.y));
    wake();
  }

  // Read more of the page when the camera comes near the end of what we know.
  function reach(me) {
    if (!me.scroller || !me.view) return;
    const e = extent(me), v = seen(me, aimCam(me));
    const top = Math.max(e.y, v.t), low = Math.min(e.y + e.h, v.b);
    const b = me.band;
    if (top >= b.y - 4 && low <= b.y + b.h + 4) return;
    const room = me.vh * 0.8;
    let y0 = Math.max(e.y, Math.min(top - room, b.y)), y1 = Math.min(e.y + e.h, Math.max(low + room, b.y + b.h));
    if (y1 - y0 > me.vh * 14) { y0 = Math.max(e.y, top - room); y1 = Math.min(e.y + e.h, low + room); }
    me.band = { x: 0, y: y0, w: me.vw, h: y1 - y0 };
    rescan(false);
  }

  // If you walked away from the part of the page that is really on screen, the page
  // scrolls along underneath. You land where you were looking, and pages that load
  // more as you scroll do so.
  function follow(me, last = false) {
    const sc = me.scroller;
    if (!sc || !me.view) return;
    const v = seen(me, aimCam(me));
    const span = Math.min(me.vh, v.b - v.t);
    let by = me.view.py - me.vh / 2;
    if (!last) { if (Math.min(v.b, me.vh) - Math.max(v.t, 0) > span * 0.5) return; }
    // Landing: up close, scroll just enough to keep what you saw in the window; from
    // further away, bring the middle of your view to the middle.
    else if (v.b - v.t < me.vh) by = v.t < 0 ? v.t : Math.max(0, v.b - me.vh);
    else if (Math.abs(by) < me.vh * 0.2) return;
    const was = sc.scrollTop;
    sc.scrollTo({ top: was + by, behavior: 'instant' });
    const d = sc.scrollTop - was;
    if (!d) return;
    const cam = scene.cam;
    cam.py -= d; if (me.cv) me.cv.py = cam.py;
    me.view.py -= d; me.band.y -= d; me.nodes[0].y -= d; me.wave.y -= d;
    for (const n of me.nodes) if (n.part) { n.fy -= d; n.to.fy -= d; settle(n); }
    for (const w of me.loose_) w.y -= d;
    rescan(false);
    for (const ms of [300, 1000]) setTimeout(() => { if (S === me && !me.closing) rescan(false); }, ms);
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
    hud.set(hud.el.percent, `${Math.round(scene.cam.s * 100)}%`);
    const n = me.held?.n || me.pin || me.over;
    const p = me.pointer;
    hud.ring(p?.x, p?.y, me.held || me.panning ? 'grab' : n ? 'lock' : '');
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
    if (!n.part.els[0].isConnected) {   // rebuilt by the page a moment ago: find it again, then offer the buttons
      const me = S;
      setTimeout(() => { if (S === me && !me.closing && freshen(n)) wake(); });
      return '';
    }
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
    hud.header(location.protocol === 'chrome-extension:' ? 'Practice page' : GM.sentry.host, `<b>${count}</b> parts` + (servers.size ? ` · talking to <b>${servers.size}</b> other ${servers.size === 1 ? 'server' : 'servers'}` : '') + (edits ? ` · <b>${edits}</b> ${edits === 1 ? 'change' : 'changes'} here` : ''));
    if (me.deal) return hud.buttons('');   // it plays by itself and is over in a moment
    hud.buttons((me.made.length ? `<button data-act="undo">${ICON.undo}Undo <kbd>Z</kbd></button>` : '') +
      (edits ? '<button data-act="clear">Bring everything back</button>' : '') +
      (edits && GM.sentry.canShare ? `<button data-act="share">${ICON.share}Share</button>` : '') +
      (me.opts.latched ? '<button class="main" data-act="done">Done <kbd>Esc</kbd></button>' : ''));
  }
  function hints() {
    const k = esc(S.opts.keyLabel);
    hud.hints(`<span><b>Throw</b>remove</span><span><b>Drag</b>move</span><span><b>Click</b>more</span><span class="more"><b>Scroll</b>bigger part</span><span class="more"><b>Right-drag</b>look around</span>` + (S.opts.latched ? '' : `<span class="wide">Let go of <kbd>${k}</kbd> to land</span>`));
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
  // Grab a pop-up anywhere, by its title too, and you have the pop-up.
  function popup(leaf) {
    let top = leaf;
    while (top.up?.part.floats) top = top.up;
    const { x, w, h } = top.part.rect;
    const side = h > S.vh * 0.6 && (x < 4 || x + w > S.vw - 4);
    return top.part.floats && !side && h > S.vh * 0.14 && w > S.vw * 0.14 && w * h < S.vw * S.vh * 0.7 ? top : null;
  }
  function likely(leaf) {
    let n = leaf;
    const whole = popup(leaf);
    if (whole) return whole;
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
    if (me.panning) {
      const a = me.panning;
      pan(p.x - a.x, p.y - a.y);
      me.panning = { x: p.x, y: p.y, moved: a.moved + Math.hypot(p.x - a.x, p.y - a.y) };
      return;
    }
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
      hud.cursor(b ? 'pointer' : me.over || me.pin ? 'grab' : 'move');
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
      if (e.button === 1 || e.button === 2) { if (!me.held) startPan(e); return; }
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
        if (!at || !group(me.pin).includes(at)) { me.pin = null; me.leaf = null; aimAt(at); if (!at) return startPan(e); } else me.over = me.pin;
      } else {
        // What is lit up is what you get, even if its rising brought another part under the pointer.
        const at = under(e.clientX, e.clientY);
        if (!me.idle || !me.over || !at || !group(me.over).includes(at)) { me.leaf = null; aimAt(at); }
      }
      if (me.over) grab(me.over, e); else startPan(e);
    } else if (e.type === 'pointerup') {
      if (me.panning) { me.panning = null; hud.cursor('move'); moved(me); return; }
      if (me.press) { const b = me.press; me.press = null; b.classList.remove('down'); if (hud.hit(e.clientX, e.clientY) === b) act(b.dataset.act); return; }
      if (me.held) drop(e);
    }
    wake();
  }

  function startPan(e) { S.panning = { x: e.clientX, y: e.clientY, moved: 0 }; hud.cursor('grabbing'); wake(); }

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
    // Pinching a touchpad arrives as a scroll with Ctrl held, so this is both.
    if (e.ctrlKey || e.metaKey) { zoom(Math.exp(clamp(-(e.deltaMode ? e.deltaY * 34 : e.deltaY), -140, 140) * (Math.abs(e.deltaY) < 40 && !e.deltaMode ? 0.011 : 0.0022)), e.clientX, e.clientY); return; }
    // Over empty space there is no part to pick, so scrolling moves along the page.
    if (!S.over && !S.pin) { pan(-e.deltaX, -(e.deltaMode ? e.deltaY * 34 : e.deltaY)); return; }
    if (e.timeStamp - wheelAt > 260) wheelSum = 0;
    wheelAt = e.timeStamp;
    wheelSum += e.deltaMode ? e.deltaY * 34 : e.deltaY;
    if (Math.abs(wheelSum) >= 50) { resizePick(wheelSum < 0 ? 1 : -1); wheelSum = 0; }
  }

  function key(e) {
    const me = S;
    if (!me || me.closing) return;
    // These may repeat while held down.
    const walk = { ArrowUp: [0, 90], ArrowDown: [0, -90], ArrowLeft: [90, 0], ArrowRight: [-90, 0], PageUp: [0, me.vh * 0.7], PageDown: [0, -me.vh * 0.7] }[e.code];
    if (walk) return pan(...walk);
    if (/^(Digit1|Minus|NumpadSubtract)$/.test(e.code)) return act('zoom-out');
    if (/^(Digit2|Equal|NumpadAdd)$/.test(e.code)) return act('zoom-in');
    if (e.repeat) return;
    if (/^(Digit3|Digit0|Numpad0)$/.test(e.code)) return act('fit');
    if (e.code === 'Escape') { if (me.held) { me.loose = me.held; me.held = null; wake(); } else if (me.pin) { me.pin = null; wake(); } else close(); return; }
    if (e.code === 'KeyZ') return act('undo');
    if (e.code === 'KeyA' && me.offer) return act('all-after');
    if (e.code === 'Delete' || e.code === 'Backspace' || e.code === 'KeyX') return act('remove');
  }

  function act(name) {
    const me = S;
    const n = me.pin || me.over;
    if (name === 'done') return close();
    if (name === 'share') { me.next = GM.sentry.share; return close(); }
    if (name === 'zoom-in') return zoom(1.28);
    if (name === 'zoom-out') return zoom(1 / 1.28);
    if (name === 'fit') return refit();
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
    return look.edits.findLast((e) => e.op === 'place' && !e.at.in && n.part.els.some((el) => { try { return el.matches(e.at.sel); } catch { return false; } }));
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
    return { edit: { op: 'hide', at, name: d.name, kind: d.kind, many: all ? where.count : 0, box: [Math.round(part.full.w), Math.round(part.full.h)] }, where, unveil: !!(around || behind.length) };
  }

  // What lay behind a pop-up was never in the picture. Draw it once the pop-up leaves.
  function uncover(me, top, members) {
    if (!top.part.floats) return;
    const a = { x: top.full0.x + top.ox / top.k, y: top.full0.y + top.oy / top.k, w: top.w / top.k, h: top.h / top.k };
    for (const n of me.nodes) {
      if (!n.part || n.gone || n.mode !== 0 || n.queued || members.includes(n) || n.part.floats || !(n.part.words.length || n.part.media)) continue;
      const w = n.w / n.k, h = n.h / n.k, x = n.full0.x + n.ox / n.k, y = n.full0.y + n.oy / n.k;
      const over = Math.max(0, Math.min(a.x + a.w, x + w) - Math.max(a.x, x)) * Math.max(0, Math.min(a.y + a.h, y + h) - Math.max(a.y, y));
      if (over < w * h * 0.06 || (n.part.media && !/^(IMG|VIDEO|CANVAS)$/.test(n.part.media.tagName))) continue;
      n.queued = true; me.todo.push(n);
    }
  }
  function launch(me, n, members, vel, hit, record, delay = 0) {
    uncover(me, n, members);
    for (const m of members) { m.up = null; record.nodes.push(m); }
    (me.flying ||= []).push({ n, members, vel, spin: [clamp(-vel[1] / 900, -3, 3), clamp(vel[0] / 900, -3, 3), clamp(vel[0] / 2600, -1, 1)], t: -delay, fuse: me.calm ? 0.16 : 0.13, hit, record });
  }

  // Changes that came in a link, played out by themselves: each part is thrown or glides
  // to its new place, then the page lands. Saving is up to whoever asked.
  function deal(edits) {
    const me = S;
    const gap = Math.min(0.34, 2.6 / edits.length);
    const from = me.clock || 0, last = 1.05 + edits.length * gap + 0.95;
    me.deal = edits.map((e, i) => ({ e, at: from + 1.05 + i * gap }));
    me.dealt = from + last;
    // A computer too slow to play it still gets its page back in time.
    if (!GM.byHand) setTimeout(() => { if (S === me && me.deal) { me.deal = null; close(); } }, last * 1000 + 2500);
    hud.note(`<span class="what"><b>${many(edits.length, 'change')}</b> from the link</span>`);
    header();
    wake();
  }
  function dealing(me) {
    if (!me.deal) return false;
    me.over = me.leaf = null;
    while (me.deal[0] && me.clock >= me.deal[0].at) dealOne(me, me.deal.shift().e);
    if (!me.deal.length && me.clock > me.dealt) { me.deal = null; close(); }
    return true;
  }
  function dealOne(me, e) {
    const is = (el) => { try { return el.matches(e.at.sel); } catch { return false; } };
    if (e.op === 'hide') {
      const record = { kind: 'hid', nodes: [] };
      for (const n of [...me.nodes]) {
        if (!n.id || n.gone || n.fade || record.nodes.includes(n) || !n.part.els.some(is)) continue;
        const x = n.x + n.w / 2, k = 1000 / scene.cam.s;
        launch(me, n, group(n), [(x > me.vw / 2 ? 1.7 : -1.7) * k, -0.75 * k, 260], { x, y: n.y + n.h / 2 }, record, 0.03 * record.nodes.length);
      }
      if (me.sheets.some((s) => s.els.some(is))) me.veilOff = true;
    }
    GM.sentry.show(e);
    rescan();
    for (const ms of [260, 900]) setTimeout(() => { if (S === me && !me.closing) rescan(); }, ms);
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
    launch(me, h.n, h.members, vel, h.from, record);
    if (plan.unveil) { me.veilOff = true; record.unveil = true; }
    if (all) {
      let i = 0;
      for (const n of [...me.nodes]) {
        if (!n.id || n === h.n || n.gone || record.nodes.includes(n)) continue;
        if (n.part.els.some((el) => { try { return el.matches(plan.edit.at.sel); } catch { return false; } })) launch(me, n, group(n), vel, h.from, record, 0.03 * ++i);
      }
    }
    const edit = GM.sentry.add(plan.edit);
    record.edits = [edit];
    me.made.push(record);
    GM.tell('hide', edit);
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
      edit = { op: 'place', at: where.at, to: { x: was[0] + dx, y: (was[1] || 0) + dy, s, rel: cs.position === 'static' }, name: d.name, kind: d.kind, many: 0, box: [Math.round(n.part.full.w), Math.round(n.part.full.h)], wide: el.parentElement?.clientWidth || 0 };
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
        const back = () => { Object.assign(n, blank(), { gone: false, fade: false, key: n.key, own: n.own, photo: n.photo, mode: n.mode, region: n.region, k: n.k, radius: n.radius, z: piece ? n.base : 0, alpha: piece ? 1 : 0 }); rescan(); wake(); };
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
  // part is now. Parts we have no picture of yet are drawn by sketch().
  function rescan(again = true) {
    const me = S;
    if (!me || me.closing) return;
    if (again) GM.sentry.settled().then(() => { if (S === me && !me.closing) rescan(false); });
    const { parts, loose } = GM.scan(me.vw, me.vh, me.band, me.scroller);
    me.loose_ = loose;
    const busy = new Set((me.flying || []).flatMap((f) => f.members));
    const seen = new Set();
    // A wrapper and the one thing in it count as one part until more comes into view. When
    // they come apart, the picture belongs to the inner one.
    const owner = new Map();
    for (const p of parts) for (const el of p.els) owner.set(el, p);
    for (const p of parts) {
      let n = null;
      for (const el of p.els) { const c = me.byEl.get(el); if (c && !seen.has(c) && (owner.get(c.part.els.at(-1)) ?? p) === p) { n = c; break; } }
      if (!n) n = me.nodes.find((c) => c.part && !c.gone && !seen.has(c) && !c.part.els[0].isConnected && twin(c.part, p)) || null;
      if (n && busy.has(n)) continue;
      if (!n) {
        n = addNode(me, p);
        if (!n) continue;
        n.alpha = 0; n.born = me.t; n.mode = 3; n.region = PANE;
        me.todo.push(n);
      } else {
        if (n.gone && n.faded) Object.assign(n, { gone: false, faded: false, alpha: 0 });
        for (const el of n.part.els) if (me.byEl.get(el) === n) me.byEl.delete(el);
        n.part = p; n.fade = false; n.acts = null; n.mates = null;
        for (const el of p.els) me.byEl.set(el, n);
        const { rw, even } = aimNode(n);
        // Was all of it in the picture? If words or a photo weren't, it needs drawing.
        const out = (r) => { const x = n.full0.x + (r.x - p.full.x) / n.k, y = n.full0.y + (r.y - p.full.y) / n.k; return x < -3 || y < -3 || x + r.w / n.k > me.vw + 3 || y + r.h / n.k > me.vh + 3; };
        if (n.mode === 0 && !n.queued && (p.words.some(out) || (p.media && out(p.rect)) || (!even && p.text && Math.abs(rw - 1) > 0.12))) { n.queued = true; me.todo.push(n); }
      }
      seen.add(n);
    }
    // A part can stop being worth its own panel when the page closes up (a thumbnail that
    // now fills its card). It still holds its piece of the picture, so it has to come along.
    for (const n of me.nodes) {
      if (!n.id || n.gone || seen.has(n) || busy.has(n)) continue;
      const at = GM.whereIs(n.part, me.band);
      if (!at) { n.fade = true; continue; }
      n.fade = false;
      Object.assign(n.part, at);
      const up = n.part.parent && me.byEl.get(n.part.parent.el);
      n.part.parent = up && !up.gone ? up.part : null;
      if (up && !up.part.kids.includes(n.part)) up.part.kids.push(n.part);
      aimNode(n);
    }
    link(me);
    untangle(me);
    if (!me.view) keepFitting(me);
    header();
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

  // After an edit the camera only moves if something would otherwise leave the window.
  function keepFitting(me) {
    const next = GM.view.fit(me.inOrder, GM.Scene, me.vw, me.vh, hud.boxes(me.vw, me.vh), 1, me.hugs, me.calm ? 0 : 1);
    if (next.s < me.fit.s * 0.985) me.fit = next;
  }

  // Take a faded part out. Parts from the picture are kept, in case they come back.
  function retire(me, n) {
    n.gone = true; n.faded = true;
    if (n.mode === 0 || n.mode === 2) return;
    n.retired = true;
    for (const el of n.part.els) if (me.byEl.get(el) === n) me.byEl.delete(el);
    if (n.own) scene.gl.deleteTexture(n.own);
    n.photo?.remove();
    n.own = n.photo = null;
  }

  // Parts that weren't on screen have no picture. They are drawn in the same light on
  // glass, a few per frame, nearest first.
  function sketch(me) {
    if (!me.todo.length || me.closing) return false;
    const t = performance.now();
    const mid = me.view ? me.view.py : me.vh / 2;
    me.todo.sort((a, b) => Math.abs(b.y + b.h / 2 - mid) - Math.abs(a.y + a.h / 2 - mid));
    while (me.todo.length && performance.now() - t < 5) {
      const n = me.todo.pop();
      n.queued = false;
      if (n.gone || n.retired || !n.part.els[0].isConnected) continue;
      const made = drawing(n.part);
      const old = n.own;
      if (made.photo) { n.photo?.remove(); n.photo = made.photo; n.photoAt = { w: n.part.rect.w, h: n.part.rect.h }; hud.photos.append(made.photo); }
      if (made.canvas) { n.own = scene.texture(made.canvas); n.mode = 1; } else { n.own = null; n.mode = 3; n.region = made.fill; }
      if (old) scene.gl.deleteTexture(old);
      n.full0 = { ...n.part.full }; n.k = 1;
    }
    return true;
  }

  const clean = new Map();
  function readable(img) {
    let where = '';
    try { where = new URL(img.currentSrc || img.src || 'data:', location.href).origin; } catch { /* odd address */ }
    const id = `${where}|${img.crossOrigin}`;
    if (where !== 'null' && clean.has(id)) return clean.get(id);
    let ok = true;
    try { const g = new OffscreenCanvas(1, 1).getContext('2d', { willReadFrequently: true }); g.drawImage(img, 0, 0, 1, 1); g.getImageData(0, 0, 1, 1); } catch { ok = false; }
    clean.set(id, ok);
    return ok;
  }
  function paint(g, img, r, fit) {
    const iw = img.naturalWidth || img.videoWidth || img.width, ih = img.naturalHeight || img.videoHeight || img.height;
    if (!iw || !ih) return false;
    let { left: x, top: y, width: w, height: h } = r;
    g.save(); g.beginPath(); g.rect(x, y, w, h); g.clip();
    if (fit === 'cover' || fit === 'contain') { const k = (fit === 'cover' ? Math.max : Math.min)(w / iw, h / ih); x += (w - iw * k) / 2; y += (h - ih * k) / 2; w = iw * k; h = ih * k; }
    g.drawImage(img, x, y, w, h);
    g.restore();
    return true;
  }

  // A colourful CSS gradient, near enough: its colours along its direction.
  function blendOf(css) {
    const m = css.match(/^linear-gradient\((?:(-?[\d.]+)deg|to ([a-z ]+))?,?\s*(.+)\)$/);
    if (!m) return null;
    const stops = [...m[3].matchAll(/((?:rgba?|color|oklch|oklab|lab|lch|hsla?)\([^()]*\))\s*(?:([\d.]+)%)?/g)].map((x) => ({ css: x[1], at: x[2] ? x[2] / 100 : null }));
    if (stops.length < 2 || stops.length > 8 || stops.some((s) => rgba(s.css)[3] < 0.5) || stops.every((s) => calmColor(rgba(s.css)))) return null;
    const side = { top: 0, right: 90, bottom: 180, left: 270, 'right top': 45, 'right bottom': 135, 'left bottom': 225, 'left top': 315 };
    return { stops, turn: (m[1] != null ? +m[1] : side[(m[2] || 'bottom').split(' ').sort().reverse().join(' ')] ?? 180) * Math.PI / 180 };
  }
  function wash(g, { stops, turn }, r) {
    const x = r.x + r.w / 2, y = r.y + r.h / 2, l = (Math.abs(r.w * Math.sin(turn)) + Math.abs(r.h * Math.cos(turn))) / 2;
    const f = g.createLinearGradient(x - Math.sin(turn) * l, y + Math.cos(turn) * l, x + Math.sin(turn) * l, y - Math.cos(turn) * l);
    stops.forEach((s, i) => f.addColorStop(clamp(s.at ?? i / (stops.length - 1), 0, 1), s.css));
    g.fillStyle = f; g.fillRect(r.x, r.y, r.w, r.h);
  }

  // { canvas } a drawing, { fill } plain glass or one colour, { photo } a picture the
  // browser won't let us copy into WebGL, shown as an element laid over the panel.
  function drawing(p) {
    const box = p.rect, dpr = devicePixelRatio || 1;
    const face = getComputedStyle(p.face?.isConnected ? p.face : p.els[0]);
    const bg = rgba(face.backgroundColor), blend = blendOf(face.backgroundImage);
    const fill = blend ? [...rgba(blend.stops[0].css).slice(0, 3), 1] : bg[3] > 0.5 && !calmColor(bg) ? [bg[0], bg[1], bg[2], 1] : PANE;
    const s = Math.min(2, dpr, 1500 / Math.max(box.w, box.h));
    let c = null, g = null, photo = null;
    const start = () => {
      if (g) return g;
      c = new OffscreenCanvas(Math.max(2, Math.round(box.w * s)), Math.max(2, Math.round(box.h * s)));
      g = c.getContext('2d');
      g.fillStyle = `rgba(${fill.slice(0, 3).map((v) => Math.round(v * 255))},${fill[3]})`; g.fillRect(0, 0, c.width, c.height);
      g.scale(s, s); g.translate(-box.x, -box.y);
      if (blend) wash(g, blend, box);
      return g;
    };
    const skip = new Set(p.kids.map((k) => k.els[0]));
    const light = (css) => { const v = rgba(css); return !calmColor(v) || fill !== PANE ? css : `rgba(214,243,255,${0.55 + 0.45 * Math.abs(Math.max(v[0], v[1], v[2]) - (GM.dark ? 0 : 1))})`; };
    let budget = 220;
    const draw = (el, top) => {
      if (budget-- < 0 || (!top && skip.has(el)) || /^(SCRIPT|STYLE|TEMPLATE|NOSCRIPT)$/.test(el.tagName)) return;
      const r = el.getBoundingClientRect();
      if (r.width && r.height && (r.bottom < box.y || r.top > box.y + box.h || r.right < box.x || r.left > box.x + box.w)) return;
      const cs = getComputedStyle(el);
      if (cs.display === 'none' || cs.visibility === 'hidden') return;
      if (/^(IMG|VIDEO|CANVAS)$/.test(el.tagName) && r.width > 5) {
        if (readable(el)) { if (paint(start(), el, r, cs.objectFit)) return; }
        else if (!photo && r.width * r.height > box.w * box.h * 0.4) {
          const k = Math.min(1.5, dpr, 700 / Math.max(box.w, box.h));
          photo = document.createElement('canvas');
          photo.width = Math.max(2, Math.round(box.w * k)); photo.height = Math.max(2, Math.round(box.h * k));
          photo.style.cssText = `width:${box.w}px;height:${box.h}px;border-radius:${p.radius}px`;
          const h = photo.getContext('2d'); h.scale(k, k); h.translate(-box.x, -box.y);
          paint(h, el, r, cs.objectFit);
          return;
        }
        frame(start(), r); return;
      }
      if (/^(IFRAME|svg)$/.test(el.tagName) && r.width > 5) { if (r.width > 34) frame(start(), r); else { start().fillStyle = 'rgba(190,232,250,.5)'; start().fillRect(r.left + r.width * 0.2, r.top + r.height * 0.2, r.width * 0.6, r.height * 0.6); } return; }
      if (!top) {
        const b = rgba(cs.backgroundColor);
        if (b[3] > 0.1 && r.width < box.w * 0.98) { const h = start(); h.fillStyle = calmColor(b) ? 'rgba(169,230,255,.07)' : cs.backgroundColor; h.beginPath(); h.roundRect(r.left, r.top, r.width, r.height, Math.min(r.height / 2, parseFloat(cs.borderTopLeftRadius) || 0)); h.fill(); }
        else if (cs.backgroundImage.includes('url(') && r.width > 34) frame(start(), r);
      }
      const root = GM.sentry.openRoot(el);
      for (const n of (root || el).childNodes) {
        if (n.nodeType === 1) { draw(n, false); continue; }
        if (n.nodeType !== 3 || !n.data.trim()) continue;
        const h = start();
        h.font = `${cs.fontStyle} ${cs.fontWeight} ${cs.fontSize} ${cs.fontFamily}`; h.fillStyle = light(cs.color); h.textBaseline = 'middle';
        const range = document.createRange();
        for (const m of n.data.slice(0, 900).matchAll(/\S+/g)) {
          range.setStart(n, m.index); range.setEnd(n, m.index + m[0].length);
          const b = range.getBoundingClientRect();
          if (b.width && b.bottom > box.y && b.top < box.y + box.h) h.fillText(cs.textTransform === 'uppercase' ? m[0].toUpperCase() : m[0], b.left, b.top + b.height / 2);
        }
      }
    };
    const frame = (h, r) => {
      const f = h.createLinearGradient(r.left, r.top, r.right, r.bottom);
      f.addColorStop(0, 'rgba(120,196,228,.26)'); f.addColorStop(1, 'rgba(120,196,228,.08)');
      h.fillStyle = f; h.fillRect(r.left, r.top, r.width, r.height);
      h.strokeStyle = 'rgba(169,230,255,.35)'; h.lineWidth = 1; h.strokeRect(r.left + 0.5, r.top + 0.5, r.width - 1, r.height - 1);
      if (r.width > 46 && r.height > 40) {
        const x = r.left + r.width / 2, y = r.top + r.height / 2, k = Math.min(16, r.height / 5);
        h.beginPath(); h.moveTo(x - k * 1.5, y + k); h.lineTo(x - k * 0.4, y - k * 0.5); h.lineTo(x + k * 0.3, y + k * 0.35); h.lineTo(x + k * 0.7, y - k * 0.1); h.lineTo(x + k * 1.5, y + k); h.closePath(); h.stroke();
      }
    };
    if (blend) start();
    draw(p.els[0], true);
    return { canvas: c, fill, photo };
  }

  // Lay each photo element exactly over its panel.
  function hangPhotos(me) {
    if (!hud.photos.childElementCount) return;
    const { vw, vh } = me;
    for (const n of me.nodes) {
      const c = n.photo;
      if (!c) continue;
      const M = n.matrix; n.matrix = null;
      if (!M || n.gone) { if (c._on !== 0) { c.style.display = 'none'; c._on = 0; } continue; }
      if (c._on !== 1) { c.style.display = ''; c._on = 1; }
      const sx = n.w / n.photoAt.w, sy = n.h / n.photoAt.h;
      // clip space to window pixels, then to the element's own top-left corner
      const row = (i, k, half) => [0, 4, 12].map((j) => M[j + i] * half * k + M[j + 3] * half);
      const X = row(0, 1, vw / 2), Y = row(1, -1, vh / 2), W = [M[3], M[7], M[15]];
      const m = (R) => [R[0] * sx, R[1] * sy, R[2] - R[0] * n.w / 2 - R[1] * n.h / 2];
      const [a, b, w] = [m(X), m(Y), m(W)];
      c.style.transform = `matrix3d(${a[0]},${b[0]},0,${w[0]},${a[1]},${b[1]},0,${w[1]},0,0,1,0,${a[2]},${b[2]},0,${w[2]})`;
      c.style.opacity = (n.alpha * n.dim * me.L).toFixed(3);
    }
  }

  // ------------------------------------------------------------ closing

  function close() {
    const me = S;
    if (!me || me.closing) return;
    me.closing = true;
    me.closeAt = me.t;
    if (me.held) { me.loose = me.held; me.held = null; }
    me.pin = me.over = null; me.panning = null;
    if (me.view && hud?.host.isConnected) follow(me, true);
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
    const fade = host.animate([{ opacity: 1 }, { opacity: 0 }], { duration: me.nodes[0].y ? 170 : 90, fill: 'forwards' });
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
    GM.tell('close', me.made.length);
    if (me.next) me.next(); else if (me.made.length) after(me);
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
    const say = (text) => GM.hud.showToast(`<span class="what"><b>${esc(text)}</b> on ${location.protocol === 'chrome-extension:' ? 'this page' : esc(GM.sentry.host)}. It stays this way.</span><button data-act="undo">${ICON.undo}Undo</button>` + (GM.sentry.canShare ? `<button data-act="share">${ICON.share}Share</button>` : ''), { undo: back, share: () => { GM.hud.hideToast(); GM.sentry.share(); } });
    say(words[0].toUpperCase() + words.slice(1));
  }

  // For tests and recordings: with GM.byHand set, time only moves when told to.
  const advance = (ms, quiet) => { if (S) { S.unseen = quiet; tick(S.last + ms); if (S) S.unseen = false; } };

  GM.lens = { deal, advance, zoom, pan, refit, aimCam: () => aimCam(S), open, close, key, pointer, hideToast: GM.hud.hideToast, get state() { return S; }, get scene() { return scene; }, get hud() { return hud; } };
})();
