// Two questions about a part:
//   what would a person call it?            -> describe()
//   how do we find it again tomorrow?       -> address()
//
// Sites rebuild themselves all the time and many use scrambled class names, so an
// address prefers things a developer wrote on purpose (ids, test ids, element
// names, where the links inside lead) and only counts positions as a last resort.
(() => {
  const GM = globalThis.GM;
  const q = (v) => `"${String(v).replace(/["\\]/g, '\\$&').replace(/\n/g, '\\a ')}"`;
  const all = (root, sel) => { try { return [...root.querySelectorAll(sel)]; } catch { return []; } };
  const tidy = (s) => (s || '').replace(/\s+/g, ' ').trim();
  // A form with a field called "id" answers form.id with that field.
  const idOf = (el) => el.getAttribute('id') || '';
  const visible = (el) => { const r = el.getBoundingClientRect(); return r.width > 0 && r.height > 0; };

  // ------------------------------------------------------------- describing

  const KIND = { HEADER: 'header', NAV: 'navigation', ASIDE: 'sidebar', FOOTER: 'footer', FORM: 'form', DIALOG: 'pop-up', TABLE: 'table', ARTICLE: 'article', MAIN: 'main content', VIDEO: 'video', IMG: 'picture', PICTURE: 'picture', CANVAS: 'drawing', IFRAME: 'embedded page', svg: 'picture', FIGURE: 'figure', PRE: 'code', BUTTON: 'button', INPUT: 'text box', TEXTAREA: 'text box', SELECT: 'menu' };
  const ROLE_KIND = { banner: 'header', navigation: 'navigation', complementary: 'sidebar', contentinfo: 'footer', dialog: 'pop-up', alertdialog: 'pop-up', search: 'search', feed: 'feed', toolbar: 'toolbar', button: 'button' };
  const AD = /(^|[^a-z])(ads?|advert\w*|adsbygoogle|doubleclick|googlesyndication|sponsor\w*|taboola|outbrain|google_ads\w*)([^a-z]|$)/i;

  function looksLikeAd(el) {
    const id = `${idOf(el)} ${el.getAttribute('class') || ''} ${el.tagName === 'IFRAME' ? `${el.name} ${el.src} ${el.title}` : ''} ${el.getAttribute('aria-label') || ''}`;
    return AD.test(id.replace(/_/g, ' '));
  }

  function kindOf(part) {
    for (const el of part.els) {
      if (looksLikeAd(el)) return 'ad';
      const role = ROLE_KIND[el.getAttribute('role')];
      if (role) return role;
    }
    if (part.floats) {
      const { innerWidth: vw, innerHeight: vh } = window;
      if (part.rect.w * part.rect.h > vw * vh * 0.6 || (part.rect.w < vw * 0.9 && part.rect.h > vh * 0.2)) return 'pop-up';
      return 'bar';
    }
    if (part.media) return KIND[part.media.tagName] || 'picture';
    for (const el of part.els) if (KIND[el.tagName]) return KIND[el.tagName];
    if (part.text) return /^H[1-6]$/.test(part.els.at(-1).tagName) ? 'heading' : 'text';
    if (part.repeated) return 'card';
    return 'section';
  }

  function titleOf(part) {
    const els = part.els;
    for (const el of els) {
      const a = tidy(el.getAttribute('aria-label'));
      if (a && a.length < 80) return a;
      const by = el.getAttribute('aria-labelledby');
      const ref = by && el.getRootNode().getElementById?.(by.split(' ')[0]);
      if (ref && tidy(ref.textContent)) return tidy(ref.textContent);
    }
    const last = els.at(-1);
    if (part.text || part.control) return tidy(last.innerText || last.value || last.placeholder);
    const alt = part.media && tidy(part.media.getAttribute('alt') || part.media.getAttribute('title'));
    if (alt) return alt;
    // A shelf is called by its own heading, not by the first thing on it.
    const items = part.kids?.filter((k) => k.repeated).map((k) => k.els[0]) || [];
    const shelf = items.length >= 3;
    // Nor is a page called by a heading halfway down it.
    const lower = (part.kids || []).filter((k) => k.rect.y > part.rect.y + part.rect.h * 0.25).map((k) => k.els[0]);
    for (const h of all(last, 'h1,h2,h3,h4,[role=heading],legend,caption,#title,#video-title,.title')) {
      const t = tidy(h.innerText);
      if (t && visible(h) && !(shelf && items.some((i) => i.contains(h))) && !lower.some((k) => k.contains(h))) return t;
    }
    if (shelf) return `Row of ${items.length}`;
    const img = last.querySelector?.('img[alt]:not([alt=""])');
    if (img) return tidy(img.alt);
    const t = tidy(last.innerText);
    return t.length > 2 ? t : '';
  }

  function describe(part) {
    if (part.called) return part.called;
    const kind = kindOf(part);
    let title = titleOf(part);
    if (title.length > 44) title = title.slice(0, 42).replace(/\s\S*$/, '') + '…';
    const cap = kind[0].toUpperCase() + kind.slice(1);
    return (part.called = { kind, name: title || cap, titled: !!title });
  }

  // ------------------------------------------------------------- addressing

  const STATE = /^(active|open|opened|show|shown|visible|hidden|selected|hover|focus|focused|loaded|loading|animated?|in|out|is|has|current|expanded|collapsed|sticky|stuck|fixed|scrolled|dark|light|first|last|odd|even|js|no-js|enabled|disabled|playing|paused|ready)$/i;
  const UTILITY = /^(-?(m|p)[trblxy]?-|w-|h-|min-|max-|flex|grid|block|inline|table$|absolute|relative|static|fixed|sticky|top-|left-|right-|bottom-|z-|text-|font-|bg-|border|rounded|shadow|opacity|overflow|items-|justify-|gap-|space-|col|row|order-|self-|leading-|tracking-|cursor|select-|transition|duration|ease|transform|translate|scale|rotate|object-|aspect-|container|clearfix|pull-|float|d-|align|whitespace|truncate|sr-only|group$|peer$|ring|outline|fill|stroke|dark:|sm:|md:|lg:|xl:|hover:|focus:)/;

  // Written by a person, or spat out by a build tool?
  function human(word) {
    if (word.length < 2 || word.length > 48 || /^[_:«]?r[_:»\d]/i.test(word) || /[«»]/.test(word)) return false;
    for (const bit of word.split(/[-_:.]+/).filter(Boolean)) {
      if (/^\d{1,2}$/.test(bit)) continue;
      if (/\d/.test(bit) && !/^[a-z]{3,}\d{1,2}$/i.test(bit)) return false;
      const bare = bit.replace(/\d+$/, '');
      if (bare.length >= 4 && !/[aeiouy]/i.test(bare)) return false;
      if (/[a-z][A-Z]{2,}[a-z]?|[A-Z][a-z][A-Z][a-z]?[A-Z]|[a-z][A-Z][a-z][A-Z]/.test(bare)) return false;
      if (bare.length >= 5 && /[bcdfghjklmnpqrstvwxz]{5,}/i.test(bare)) return false;
    }
    return true;
  }

  const GENERIC = /^(contents?|container|wrapper|inner|outer|items?|box|block|row|column|dismissible|details|body|page|root|app|title|text|image|link|button|header-?text)$/i;

  const TEST_ATTRS = ['data-testid', 'data-test-id', 'data-test', 'data-qa', 'data-cy', 'data-e2e', 'data-component', 'data-module', 'data-widget', 'data-widget-type', 'data-a-target', 'data-region', 'data-section', 'data-area', 'data-name', 'data-ad-slot', 'data-ad-client', 'data-pagelet', 'data-tracking-area', 'itemtype', 'itemprop', 'slot'];

  // Every reliable handle an element offers, best first. w = how much we trust it.
  function handles(el) {
    const out = [];
    const tag = el.localName;
    const put = (css, w) => out.push({ css, w });
    const id = idOf(el);
    if (id && !STATE.test(id)) {
      // Some sites use the same id over and over ("content"), which makes it a poor name.
      if (GENERIC.test(id) || all(el.getRootNode(), `#${CSS.escape(id)}`).length > 1) put(`#${CSS.escape(id)}`, 3);
      else if (human(id) && !/\d{3,}/.test(id)) put(`#${CSS.escape(id)}`, tag.includes('-') || /^(iframe|header|nav|aside|main|footer|section|form|dialog)$/.test(tag) ? 9.5 : 9);
      else {
        const stem = id.match(/^[a-z][a-z_-]{4,}(?=[-_:./]*\d|[-_:][a-z\d]*\d)/i)?.[0];
        if (stem && human(stem.replace(/[-_]+$/, ''))) put(`${tag}[id^=${q(stem)}]`, 6);
      }
    }
    for (const a of TEST_ATTRS) {
      const v = el.getAttribute(a);
      if (!v || v.length > 80) continue;
      if (/\d{4,}/.test(v) && !a.startsWith('data-ad')) continue;
      put(`[${a}=${q(v)}]`, a === 'slot' || a.startsWith('item') ? 4.5 : 8);
    }
    if (tag.includes('-')) put(tag, 6.5);
    const label = el.getAttribute('aria-label');
    if (label && label.length <= 48 && !/\d/.test(label)) put(`${tag}[aria-label=${q(label)}]`, 6);
    const role = el.getAttribute('role');
    if (role && !/^(presentation|none|group|generic|button|link|img)$/.test(role)) put(`${tag}[role=${q(role)}]`, 4);
    for (const c of el.classList) {
      if (STATE.test(c)) continue;
      const mod = c.match(/^([A-Za-z][\w-]*?(?:__|_)[A-Za-z][A-Za-z-]*(?:__|_|-))[\w-]{5,}$/);
      if (mod && human(mod[1].replace(/[-_]+$/, '')) && !/^[a-z]+(-[a-z]+)*$/.test(c.slice(mod[1].length))) { put(`[class*=${q(mod[1])}]`, 5); continue; }
      if (!human(c) || c.length < 3) continue;
      if (/^(is|has|js)-/.test(c)) continue;
      put(`.${CSS.escape(c)}`, UTILITY.test(c) ? 0.6 : GENERIC.test(c) ? 2.6 : 5 + Math.min(0.9, c.length / 30));
    }
    if (/^(header|nav|aside|main|footer|article|section|form|dialog|video|table|figure|h1)$/.test(tag)) put(tag, 3);
    return out.sort((a, b) => b.w - a.w);
  }

  const join = (tag, hs) => {
    const css = hs.map((h) => h.css);
    const named = css.find((c) => /^[a-z]/i.test(c));
    return (named || '') + css.filter((c) => c !== named).join('');
  };

  // What makes this one different from others built the same way? For YouTube's
  // Shorts shelf the answer is "its links go to /shorts".
  function telltales(el) {
    const out = [];
    const links = all(el, 'a[href]').slice(0, 120);
    if (links.length >= 2) {
      const tally = new Map();
      for (const a of links) {
        const seg = (a.getAttribute('href') || '').match(/^(?:https?:\/\/[^/]+)?(\/[a-z][a-z-]{2,20})(?=[/?#]|$)/i)?.[1];
        if (seg && human(seg.slice(1))) tally.set(seg, (tally.get(seg) || 0) + 1);
      }
      const [best] = [...tally].sort((a, b) => b[1] - a[1]);
      if (best && best[1] >= links.length * 0.5) out.push({ css: `:has(a[href*=${q(best[0] + '/')}])`, w: 9 });
    }
    for (const a of el.attributes) {
      if (/^(is|has|data)-[a-z-]+$/.test(a.name) && a.value.length < 24 && !/\d/.test(a.value) && !/^data-(v|react|astro|svelte|ng)/.test(a.name)) out.push({ css: `[${a.name}${a.value ? `=${q(a.value)}` : ''}]`, w: 5.5 });
    }
    let n = 0;
    const walker = document.createTreeWalker(el, NodeFilter.SHOW_ELEMENT);
    for (let d = walker.nextNode(); d && n < 260; d = walker.nextNode(), n++) {
      const heading = /^H[1-6]$/.test(d.tagName) || idOf(d) === 'title' || d.getAttribute('role') === 'heading';
      const t = d.getAttribute('title') || d.getAttribute('aria-label');
      if (t && t.length <= 40 && !/\d/.test(t) && (heading || d.closest('h1,h2,h3,h4,[role=heading]'))) out.push({ css: `:has([${d.hasAttribute('title') ? 'title' : 'aria-label'}=${q(t)}])`, w: 8.5 });
      for (const h of handles(d)) if (h.w >= 5 && !/^\./.test(h.css)) out.push({ css: `:has(${h.css})`, w: h.w - 2.5 });
      for (const a of d.attributes) if (/^is-[a-z-]+$/.test(a.name) && !a.value) out.push({ css: `:has([${a.name}])`, w: 8 });
    }
    return out.sort((a, b) => b.w - a.w);
  }

  // The one link that says which item this is.
  function identity(el) {
    const links = el.matches('a[href]') ? [el] : all(el, 'a[href]');
    let best = null, size = 0;
    for (const a of links.slice(0, 60)) {
      const raw = a.getAttribute('href');
      if (!raw || /^(#|javascript:|mailto:)/.test(raw)) continue;
      const r = a.getBoundingClientRect();
      if (r.width * r.height > size) { size = r.width * r.height; best = a; }
    }
    if (!best) return null;
    const raw = best.getAttribute('href');
    let url; try { url = new URL(raw, location.href); } catch { return null; }
    let key = null;
    for (const k of ['v', 'id', 'p', 'story_fbid', 'item', 'pid', 'sku']) {
      const v = url.searchParams.get(k);
      if (v && v.length >= 3 && raw.includes(`${k}=${v}`)) { key = `[href*=${q(`${k}=${v}`)}]`; break; }
    }
    if (!key) key = url.pathname.length >= 6 && raw.includes(url.pathname) ? `[href*=${q(url.pathname)}]` : raw.length < 300 ? `[href=${q(raw)}]` : null;
    if (!key) return null;
    return best === el ? key : `:has(a${key})`;
  }

  const kin = (el) => {
    const p = el.parentElement || el.getRootNode();
    return p?.children ? [...p.children].filter((c) => c.localName === el.localName && (c.classList[0] || '') === (el.classList[0] || '')) : [el];
  };

  // The list item or feed section around an element, told apart from the others.
  function whichItem(el) {
    const root = el.getRootNode();
    const just = (sel, a) => { const m = all(root, sel); return m.length === 1 && m[0] === a; };
    for (let a = el.parentElement, up = 0; a && a !== document.body && up < 12; a = a.parentElement, up++) {
      if (kin(a).length < 3 && (a.parentElement?.children.length || 0) < 4) continue;
      const stem = handles(a).find((x) => x.w >= 5 && !x.css.startsWith('#'))?.css;
      if (!stem) continue;
      if (kin(a).length >= 3) { const who = identity(a); if (who && just(stem + who, a)) return { el: a, sel: stem + who }; }
      for (const t of telltales(a)) { if (t.w < 7) break; if (just(stem + t.css, a)) return { el: a, sel: stem + t.css }; }
    }
    return null;
  }
  // The shortest way to an element from an ancestor.
  function within(top, el) {
    const one = (s) => { const m = all(top, s); return m.length === 1 && m[0] === el; };
    const hs = handles(el);
    for (const h of hs) if (h.w >= 2.5 && one(h.css)) return h.css;
    for (const h of hs.slice(0, 3)) for (const g of hs.slice(0, 5)) if (h !== g && h.w >= 2.5 && one(join(el.localName, [h, g]))) return join(el.localName, [h, g]);
    const steps = [];
    for (let n = el; n && n !== top; n = n.parentElement) {
      const same = [...n.parentElement.children].filter((c) => c.localName === n.localName);
      steps.unshift(n.localName + (same.length > 1 ? `:nth-of-type(${same.indexOf(n) + 1})` : ''));
    }
    return steps.length < 12 ? `> ${steps.join(' > ')}` : null;
  }

  // Shadow roots between the document and the part.
  function path(el) {
    const inside = [];
    let root = el.getRootNode();
    while (root instanceof ShadowRoot) {
      inside.unshift(root.host);
      root = root.host.getRootNode();
    }
    if (!inside.length) return null;
    const steps = [];
    for (const h of inside) steps.push(plain(h).sel);
    return steps;
  }

  function positional(el) {
    const steps = [];
    let n = el;
    const root = el.getRootNode();
    for (let i = 0; n && n !== document.body && n !== document.documentElement && i < 60; i++) {
      const strong = i > 0 && handles(n).find((h) => h.w >= 6 && all(root, h.css).length === 1);
      if (strong) { steps.unshift(strong.css); break; }
      const same = n.parentElement ? [...n.parentElement.children].filter((c) => c.localName === n.localName) : [n];
      steps.unshift(n.localName.replace(/[^\w-]/g, '\\$&') + (same.length > 1 ? `:nth-of-type(${same.indexOf(n) + 1})` : ''));
      n = n.parentElement;
      if (n === document.body) steps.unshift('body');
      else if (i >= 5 && all(root, steps.join(' > ')).length === 1) break;
    }
    return steps.join(' > ');
  }

  // Shortest trustworthy selector that finds exactly this element right now.
  function plain(el) {
    const root = el.getRootNode();
    const only = (sel) => { const m = all(root, sel); return m.length === 1 && m[0] === el; };
    const hs = handles(el).slice(0, 8);
    for (const h of hs) if (h.w >= 2.5 && only(h.css)) return { sel: h.css, w: h.w };
    for (let i = 0; i < hs.length; i++) for (let j = i + 1; j < hs.length; j++) {
      const s = join(el.localName, [hs[i], hs[j]]);
      if (hs[i].w >= 2.5 && only(s)) return { sel: s, w: hs[i].w - 0.5 };
    }
    const own = hs.filter((h) => h.w >= 2.5).slice(0, 4).map((h) => h.css);
    own.push(el.localName.replace(/[^\w-]/g, '\\$&'));
    let a = el.parentElement;
    for (let up = 0; a && a !== document.body && up < 9; up++, a = a.parentElement) {
      for (const h of handles(a).slice(0, 4)) {
        if (h.w < 4.5) continue;
        for (const o of own) {
          const s = up === 0 ? `${h.css} > ${o}` : `${h.css} ${o}`;
          if (only(s)) return { sel: s, w: Math.min(h.w, 6) - (o === el.localName ? 1.5 : 0.5) };
        }
      }
    }
    return { sel: positional(el), w: 0, weak: true };
  }

  // How others of the same kind are found, for "remove all like this".
  function group(el) {
    const root = el.getRootNode();
    const mates = kin(el);
    const own = handles(el).filter((h) => h.w >= 3);
    const good = (sel) => {
      const m = all(root, sel);
      if (!m.includes(el) || m.length < 2) return null;
      const got = mates.filter((k) => m.includes(k)).length;
      return got >= Math.max(2, mates.length * 0.6) ? m : null;
    };
    const nested = (m) => m.some((x) => m.some((y) => x !== y && x.contains(y)));
    const found = [];
    const offer = (sel, w) => {
      const m = good(sel);
      if (!m || nested(m)) return;
      // Matching things outside this list (a Short while removing videos) counts against it.
      const strangers = m.filter((x) => !mates.includes(x) && !like(x, el)).length;
      found.push({ sel, els: m, w: w - (strangers / m.length) * 6 });
    };
    const named = own.filter((h) => h.w >= 5 && !h.css.startsWith('#')).slice(0, 5);
    named.forEach((h, i) => { offer(h.css, h.w); named.slice(i + 1).forEach((g) => offer(join(el.localName, [h, g]), h.w - 0.4)); });
    let a = el.parentElement;
    for (let up = 0; a && a !== document.body && up < 6 && !found.some((f) => f.w >= 5); up++, a = a.parentElement) {
      for (const ha of handles(a).slice(0, 3)) {
        if (ha.w < 4.5) continue;
        for (const o of [...own.map((h) => h.css), el.localName]) offer(up === 0 ? `${ha.css} > ${o}` : `${ha.css} ${o}`, ha.w - 1.2);
      }
    }
    return found.sort((x, y) => y.w - x.w)[0] || null;
  }
  // Same kind of thing in another list on the page (the feed loads in several lists).
  const like = (a, b) => a.parentElement?.localName === b.parentElement?.localName && a.className === b.className && a.attributes.length === b.attributes.length;

  // The full answer: { at, w, count } for one part, or for everything like it.
  function address(part, many) {
    const els = part.els;   // a part, or a pop-up's sheet: both list their elements, outermost first
    const inside = path(els[0]);
    const finish = (sel, w, weak, count = 1) => {
      const at = { sel };
      if (inside) at.in = inside;
      if (weak) at.path = GM.look.pathShape(location.pathname);
      return { at, w, weak: !!weak, count };
    };

    const groupEl = els.find((e) => kin(e).length >= 3) || null;
    if (many) {
      const g = groupEl && group(groupEl);
      return g ? finish(g.sel, 6, false, g.els.length) : null;
    }

    // One card out of many: remember which card, not its place in the row.
    if (groupEl) {
      const g = group(groupEl);
      const who = identity(groupEl);
      if (g && who) {
        const root = groupEl.getRootNode();
        const exact = (sel) => { const m = all(root, sel); return m.length === 1 && m[0] === groupEl; };
        if (exact(g.sel + who)) return finish(g.sel + who, 6.5, false);
        // The same link sits in two lists, so say which list.
        for (let a = groupEl.parentElement, up = 0; a && a !== document.body && up < 8; a = a.parentElement, up++) {
          for (const h of handles(a).slice(0, 4)) if (h.w >= 4.5 && exact(`${h.css} ${g.sel}${who}`)) return finish(`${h.css} ${g.sel}${who}`, 6, false);
        }
      }
    }

    // Inside one item of a list, say which item first: "the picture in this card".
    const strong = els.some((el) => handles(el).some((h) => h.w >= 8 && all(el.getRootNode(), h.css).length === 1));
    if (!strong) {
      const ctx = whichItem(els[0]);
      if (ctx) {
        for (const el of els) {
          if (el.getRootNode() !== els[0].getRootNode()) break;
          const s = within(ctx.el, el);
          const m = s ? all(el.getRootNode(), `${ctx.sel} ${s}`) : [];
          if (m.length === 1 && m[0] === el) return finish(`${ctx.sel} ${s}`, 6, false);
        }
      }
    }

    let best = null;
    for (const [i, el] of els.entries()) {
      if (el.getRootNode() !== els[0].getRootNode()) break;
      const p = plain(el);
      const w = p.w - i * 0.35;   // the outermost wrapper also takes its empty space with it
      if (!best || w > best.w) best = { ...p, w, el };
    }

    // Sections of a feed: it may be the only one of its kind so far, but more can load.
    const outer = els[0];
    const siblings = outer.parentElement?.children.length || 0;
    if (best.weak || (best.w < 8 && siblings >= 4)) {
      const root = outer.getRootNode();
      for (const el of best.weak ? [outer, best.el] : [outer]) {
        const stem = handles(el).find((x) => x.w >= 5 && !x.css.startsWith('#'))?.css;
        if (!stem) continue;
        for (const t of telltales(el)) {
          if (t.w < 3.5) break;
          const m = all(root, stem + t.css);
          if (m.length === 1 && m[0] === el) return finish(stem + t.css, Math.min(t.w, 7), false);
        }
      }
    }
    return finish(best.sel, best.w, best.weak);
  }

  GM.name = { describe, address, handles, human, kin };
})();
