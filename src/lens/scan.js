// Turns the live page into a short list of "parts": the things a person would
// point at and name. A page has thousands of elements; we want a few dozen.
(() => {
  const GM = globalThis.GM;

  const SKIP = new Set(['SCRIPT', 'STYLE', 'LINK', 'META', 'NOSCRIPT', 'TEMPLATE', 'BR', 'WBR', 'HEAD', 'TITLE', 'SOURCE', 'TRACK', 'OPTION', 'PARAM', 'MAP', 'AREA', 'GOD-MODE-HUD', 'GOD-MODE-TOAST', 'GOD-MODE-COACH']);
  const MEDIA = new Set(['IMG', 'VIDEO', 'CANVAS', 'IFRAME', 'PICTURE', 'EMBED', 'OBJECT', 'svg', 'SVG']);
  const LANDMARK = new Set(['HEADER', 'NAV', 'ASIDE', 'MAIN', 'ARTICLE', 'SECTION', 'FOOTER', 'FORM', 'DIALOG', 'FIGURE', 'TABLE', 'BLOCKQUOTE', 'PRE', 'DETAILS', 'FIELDSET']);
  const ROLES = /^(banner|navigation|complementary|main|article|region|contentinfo|form|search|dialog|alertdialog|toolbar|menu|menubar|tablist|feed|list|grid|figure|alert|status)$/;
  const CONTROL = new Set(['BUTTON', 'INPUT', 'SELECT', 'TEXTAREA']);
  const MAX_PARTS = 120;
  const MAX_LEVEL = 5;

  const isect = (a, b) => {
    const x = Math.max(a.x, b.x), y = Math.max(a.y, b.y);
    return { x, y, w: Math.min(a.x + a.w, b.x + b.w) - x, h: Math.min(a.y + a.h, b.y + b.h) - y };
  };
  const area = (r) => (r.w > 0 && r.h > 0 ? r.w * r.h : 0);
  const alphaOf = (c) => {
    if (!c || c === 'transparent') return 0;
    const m = c.match(/[,/]\s*([\d.]+%?)\s*\)$/);
    if (!/^(rgba|hsla|color|oklch|oklab|lab|lch)/.test(c) || !m || (c.startsWith('color') && !c.includes('/'))) return 1;
    return m[1].endsWith('%') ? parseFloat(m[1]) / 100 : parseFloat(m[1]);
  };

  function childrenOf(el) {
    const root = GM.sentry.openRoot(el);
    if (root) return root.children;
    if (el.tagName === 'SLOT') { const a = el.assignedElements({ flatten: true }); return a.length ? a : el.children; }
    return el.children;
  }

  function hasOwnText(el) {
    for (let n = el.firstChild; n; n = n.nextSibling) if (n.nodeType === 3 && n.data.trim().length > 1) return true;
    return false;
  }

  function textBox(el) {
    const range = document.createRange();
    range.selectNodeContents(el);
    const r = range.getBoundingClientRect();
    return r.width ? { x: r.left - 6, y: r.top - 4, w: r.width + 12, h: r.height + 8 } : null;
  }

  function hasBox(s, parentBg) {
    if (alphaOf(s.backgroundColor) > 0.04 && s.backgroundColor !== parentBg) return true;
    if (s.backgroundImage !== 'none' || s.boxShadow !== 'none') return true;
    const sides = ['Top', 'Right', 'Bottom', 'Left'].filter((k) => parseFloat(s[`border${k}Width`]) > 0 && s[`border${k}Style`] !== 'none' && alphaOf(s[`border${k}Color`]) > 0.08);
    return sides.length >= 3;
  }

  function rootBg() {
    const c = getComputedStyle(document.documentElement).backgroundColor;
    if (alphaOf(c) > 0.5) return c;
    return /dark/.test(getComputedStyle(document.documentElement).colorScheme) ? 'rgb(18, 18, 18)' : 'rgb(255, 255, 255)';
  }

  // First pass: every visible element, with what makes it stand out.
  // band: how much of the page to read, in window coordinates. The window itself by default.
  function survey(vw, vh, band, scroller) {
    const window_ = { x: 0, y: 0, w: vw, h: vh };
    const view = band;
    let seen = 0;

    function visit(el, clip, bg, layer) {
      if (SKIP.has(el.tagName) || seen > 16000) return null;
      seen++;
      const b = el.getBoundingClientRect();
      const s = getComputedStyle(el);
      if (s.display === 'none' || parseFloat(s.opacity) < 0.05) return null;
      const contents = s.display === 'contents';
      const full = { x: b.left, y: b.top, w: b.width, h: b.height };
      const fixed = s.position === 'fixed' || s.position === 'sticky';
      if (s.position === 'fixed') clip = window_;
      let mine = isect(full, clip);
      const own = !contents && s.visibility !== 'hidden' && area(mine) > 0;
      // Nothing of it can show if it is off screen and keeps its children inside.
      const clips = !contents && s.overflow !== 'visible' && el !== document.body;
      if (clips && !own && s.position !== 'fixed') return null;
      const far = !contents && b.width > 0 && b.height > 0 && (b.top > band.y + band.h + 1500 || b.bottom < band.y - 1500);
      if (far && s.position !== 'fixed') return null;

      const tag = el.tagName;
      let z = layer;
      const zi = parseInt(s.zIndex, 10);
      if (s.position !== 'static' && (zi > 0 || s.position === 'fixed')) z = layer + (zi > 0 ? Math.min(zi, 1e6) : 0) + (fixed ? 1 : 0);
      const top = el.popover != null && el.matches(':popover-open') || (tag === 'DIALOG' && el.matches(':modal'));
      if (top) z += 1e7;

      const node = {
        el, full, rect: mine, own, tag, fixed: s.position === 'fixed', sticky: s.position === 'sticky', top, z,
        media: MEDIA.has(tag), text: false, box: own && hasBox(s, bg),
        mark: LANDMARK.has(tag) || ROLES.test(el.getAttribute('role') || ''),
        custom: tag.includes('-'), inline: s.display === 'inline', control: CONTROL.has(tag) || el.getAttribute('role') === 'button',
        radius: parseFloat(s.borderTopLeftRadius) || 0, radiusPct: s.borderTopLeftRadius.endsWith('%'),
        size: parseFloat(s.fontSize), kids: [], repeated: 0,
        bg: alphaOf(s.backgroundColor) > 0.5 ? s.backgroundColor : bg, bgOwn: s.backgroundColor, image: own && s.backgroundImage !== 'none' && area(mine) < vw * vh * 0.75,
      };
      if (node.radiusPct) node.radius = Math.min(full.w, full.h) * node.radius / 100;
      // Over a photo or a gradient there is no single background colour to speak of.
      const painted = s.backgroundImage !== 'none' && mine.w * mine.h < vw * vh * 0.75;
      const nextBg = painted ? '' : alphaOf(s.backgroundColor) > 0.5 ? s.backgroundColor : bg;

      if (!node.media && !node.control) {
        if (own && (tag === 'PRE' || hasOwnText(el))) {
          node.text = true;
          if (!node.box) { const t = textBox(el); if (t) { node.full = t; node.rect = isect(t, clip); } }
        } else {
          const inner = el === scroller ? { x: full.x, y: band.y, w: full.w, h: band.h } : clips ? isect(clip, full) : clip;
          for (const c of childrenOf(el)) {
            const n = visit(c, inner, nextBg, z);
            if (!n) continue;
            if (n.own) node.kids.push(n); else node.kids.push(...n.kids);
          }
          markRepeats(node.kids);
        }
      } else if (tag === 'PICTURE') {
        const img = el.querySelector('img');
        if (img) { const r = img.getBoundingClientRect(); node.full = { x: r.left, y: r.top, w: r.width, h: r.height }; node.rect = isect(node.full, clip); node.own = area(node.rect) > 0; node.radius = parseFloat(getComputedStyle(img).borderTopLeftRadius) || node.radius; }
      }
      return node;
    }
    // In fullscreen the rest of the page still has a size, but nobody can see it.
    const stage = document.fullscreenElement;
    const root = visit(stage || document.body, view, stage ? 'rgb(0, 0, 0)' : rootBg(), 0) || { kids: [] };
    if (stage) return root;
    // Things a page hangs directly off <html> (cookie bars, chat bubbles).
    for (const c of document.documentElement.children) {
      if (c === document.body || c === document.head) continue;
      const n = visit(c, view, '', 0);
      if (n) (n.own ? [n] : n.kids).forEach((k) => root.kids.push(k));
    }
    return root;
  }

  // Cards in a row, rows in a table, items in a feed.
  function markRepeats(kids) {
    if (kids.length < 3) return;
    const groups = new Map();
    const seen = new Map();
    const first = (k) => `${k.tag}.${k.el.classList[0] || ''}`;
    for (const k of kids) seen.set(first(k), (seen.get(first(k)) || 0) + 1);
    for (const k of kids) {
      const sig = seen.get(first(k)) > 1 ? first(k) : `${k.tag}.`;   // the one marked "active" still belongs
      if (!groups.has(sig)) groups.set(sig, []);
      groups.get(sig).push(k);
    }
    for (const g of groups.values()) {
      if (g.length < 3) continue;
      const w = g.map((k) => k.full.w).sort((a, b) => a - b)[g.length >> 1];
      const alike = g.filter((k) => Math.abs(k.full.w - w) < w * 0.25);
      // Links in a bar are as wide as their words, but they stand in one line.
      const line = g.filter((k) => Math.abs(k.full.y - g[0].full.y) < 3 && Math.abs(k.full.h - g[0].full.h) < 3 && k.full.h < 70);
      if (alike.length < line.length) alike.splice(0, alike.length, ...line);
      if (alike.length >= 3) for (const k of alike) k.repeated = alike.length;
    }
  }

  // Second pass: fold wrappers that show the same thing into one unit, then keep
  // only units that carry weight.
  // A frame around a photo is the photo, whatever the frame itself is made of.
  function pictureIn(node, whole, depth = 0) {
    return node.kids.some((k) => (k.media && area(k.full) > whole * 0.85) || (depth < 2 && pictureIn(k, whole, depth + 1)));
  }
  function hasRow(node, depth) {
    return node.kids.some((k) => k.repeated >= 3 || (depth < 3 && hasRow(k, depth + 1)));
  }

  function reduce(root, vw, vh, bandH) {
    const viewArea = vw * vh;
    const parts = [];
    const sheets = [];
    const loose = [];      // words that lie directly on the page
    let ground = rootBg();


    function unitOf(node) {
      const chain = [node];
      let n = node;
      while (!n.text && !n.media && n.kids.length === 1 && area(n.kids[0].rect) > area(n.rect) * 0.88 && !(n.kids[0].fixed && !n.fixed)) {
        n = n.kids[0]; chain.push(n);
      }
      const boxed = chain.find((c) => c.box) || chain.find((c) => c.media) || chain[0];
      return {
        chain, inner: n, face: boxed,
        box: chain.some((c) => c.box), media: chain.find((c) => c.media), text: n.text,
        mark: chain.some((c) => c.mark), custom: chain.some((c) => c.custom), control: chain.some((c) => c.control),
        fixed: chain.some((c) => c.fixed), sticky: chain.some((c) => c.sticky), top: chain.some((c) => c.top),
        repeated: Math.max(...chain.map((c) => c.repeated)), z: Math.max(...chain.map((c) => c.z)), size: n.size, inline: n.inline && chain.length === 1,
      };
    }

    function walk(node, parent, level, sheet) {
      const u = unitOf(node);
      const r = u.face.rect;
      const a = area(r);
      const floats = u.fixed || u.top;
      // The dimming sheet a pop-up lays over the page. It isn't a part of its own: it
      // goes when its pop-up goes.
      if (floats && !u.media && !u.text && r.w > vw * 0.9 && r.h > vh * 0.9 && alphaOf(u.face.bgOwn) < 0.96 && !u.chain.some((c) => c.image)) {
        const mine = { els: u.chain.map((c) => c.el), color: u.chain.map((c) => c.bgOwn).find((c) => alphaOf(c) > 0.04) || null, z: u.z, order: parts.length };
        sheets.push(mine);
        for (const k of u.inner.kids) walk(k, null, 1, mine);
        return;
      }
      const lifted = floats || !!sheet || !!parent?.floats;
      const isBase = !lifted && r.w > vw * 0.8 && r.h > vh * 0.8 && !u.media;
      if (isBase && alphaOf(u.face.bg) > 0.5) ground = u.face.bg;
      let score = 0;
      if (u.box) score += 3;
      if (u.media) score += 3;
      if (u.mark) score += 2.5;
      if (u.repeated) score += 3;
      if (floats) score += 5;
      if (u.sticky) score += 2;
      if (u.custom) score += 1;
      // A shelf: something with a row of alike things in it.
      if (!isBase && a < viewArea * 0.7 && u.inner.kids.length > 1 && hasRow(u.inner, 0)) score += 2;
      if (u.control) score += 2;
      if (u.text) score += u.inline ? 0 : u.size >= 20 ? 3 : 1.5;
      if (u.inner.kids.length > 1) score += 0.5;
      if (a > viewArea * 0.02) score += 1;
      // A plain wrapper that nearly fills its parent adds a layer and says nothing.
      const plainBox = !u.box && !u.media && !u.text && !u.repeated;
      const roomy = parent ? a < area(parent.rect) * (plainBox ? 0.74 : 0.93) || floats : true;
      const minArea = u.repeated && u.text ? 420 : u.text || u.control ? 700 : 1100;
      const keep = !isBase && a >= minArea && r.w >= 22 && r.h >= 14 && score >= 3 && level <= MAX_LEVEL && roomy;
      let next = parent;
      if (keep) {
        const el = u.chain[0].el;
        next = {
          el, els: u.chain.map((c) => c.el), face: u.face.el, rect: { ...r }, full: { ...u.face.full }, radius: Math.min(u.face.radius || u.chain.find((c) => c.radius)?.radius || 0, r.w / 2, r.h / 2),
          parent, level, kids: [], z: u.z, floats: lifted, sheet: sheet || null, top: u.top, sticky: u.sticky, box: u.box, media: u.media?.el || null, text: u.text,
          bg: u.face.bg, image: u.chain.some((c) => c.image) || pictureIn(u.inner, area(u.face.full)),
          mark: u.mark, repeated: u.repeated, control: u.control, score, order: parts.length, words: [],
        };
        parts.push(next);
        parent?.kids.push(next);
      }
      // Remember where the words are, so that nothing gets lifted over them.
      if ((u.text || u.control) && r.w > 3 && r.h > 3) {
        const pad = u.text && !u.box ? [6, 4] : [Math.min(8, r.w / 6), Math.min(5, r.h / 6)];
        const word = { x: r.x + pad[0], y: r.y + pad[1], w: r.w - 2 * pad[0], h: r.h - 2 * pad[1] };
        if (word.w > 2 && word.h > 2) (next ? next.words : loose).push(word);
      }
      for (const k of u.inner.kids) walk(k, next, keep ? level + 1 : level, sheet);
    }
    for (const k of root.kids) walk(k, null, 1);

    const most = Math.min(420, Math.round(MAX_PARTS * Math.max(1, bandH / vh * 0.75)));
    if (parts.length > most) {
      const rank = [...parts].sort((p, q) => (q.floats - p.floats) || (area(q.rect) * (1 + q.score / 4) / (q.level + 1) - area(p.rect) * (1 + p.score / 4) / (p.level + 1)));
      const keep = new Set(rank.slice(0, most));
      for (const p of parts) {
        while (p.parent && !keep.has(p.parent)) p.parent = p.parent.parent;
      }
      for (const p of parts) if (!keep.has(p)) (p.parent ? p.parent.words : loose).push(...p.words);
      const kept = parts.filter((p) => keep.has(p));
      for (const p of kept) p.kids = [];
      for (const p of kept) { p.parent?.kids.push(p); }
      for (const p of kept) { p.level = p.parent ? p.parent.level + 1 : 1; }
      return { parts: kept, sheets, ground, loose };
    }
    return { parts, sheets, ground, loose };
  }

  // What scrolls: the page, or on app-like sites one big box inside it.
  function findScroller(vw, vh) {
    const page = document.scrollingElement || document.documentElement;
    if (document.fullscreenElement) return null;
    if (page.scrollHeight > page.clientHeight + 40 && !/hidden|clip/.test(getComputedStyle(page).overflowY)) return page;
    for (let el of document.elementsFromPoint(vw / 2, vh / 2)) {
      for (; el && el !== page; el = el.parentElement || el.getRootNode().host) {
        if (el.scrollHeight > el.clientHeight + 40 && el.clientHeight > vh * 0.5 && el.clientWidth > vw * 0.4 && /auto|scroll|overlay/.test(getComputedStyle(el).overflowY)) return el;
      }
    }
    return null;
  }

  function scan(vw, vh, band = { x: 0, y: 0, w: vw, h: vh }, scroller = null) {
    const t = performance.now();
    if (!document.body) return { parts: [], sheets: [], loose: [], ms: 0 };
    const { parts, sheets, ground, loose } = reduce(survey(vw, vh, band, scroller), vw, vh, band.h);
    // What is painted on top of what: floating layers last, then deeper parts.
    parts.sort((a, b) => a.z - b.z || a.level - b.level || a.order - b.order);
    return { parts, sheets, ground, loose, ms: performance.now() - t };
  }

  // Where a known part is now, without reading the whole page again. Null if it isn't showing.
  function whereIs(part, band) {
    const el = part.face?.isConnected ? part.face : part.els[0];
    if (!el.isConnected || !el.checkVisibility?.({ opacityProperty: true, visibilityProperty: true })) return null;
    const b = el.getBoundingClientRect();
    const full = (part.text && !part.box && textBox(el)) || { x: b.left, y: b.top, w: b.width, h: b.height };
    const rect = isect(full, band);
    return area(rect) > 60 ? { full, rect } : null;
  }

  GM.scan = scan;
  GM.whereIs = whereIs;
  GM.findScroller = findScroller;
})();
