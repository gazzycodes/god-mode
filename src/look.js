// A "look" is everything someone changed on one site, as plain data.
// It is the only thing God Mode saves. link.js turns it into a link and back.
//
//   { v: 1, host: "youtube.com", on: true, edits: [ edit, ... ] }
//
//   edit = {
//     id,                      short random id
//     op: "hide" | "place",    what was done
//     at: {
//       sel,                   CSS selector for the part
//       in?: [sel, ...],       hosts to walk through first, for parts inside shadow roots
//       path?: "/watch",       only on pages of this shape (left out = the whole site)
//       unlock?: true,         the part had locked scrolling, so unlock it while it is hidden
//       modal?: true           the part is a modal dialog, so it also has to be closed
//     },
//     to?: { x, y, s, rel, bg }   for "place": offset in px, size factor, needs position:relative,
//                              backing colour when it now lies over something else
//     name, kind, many,        words for people, never used for matching
//     t,                       when
//     from?,                   tag of the link it came from, so all of that can be taken back at once
//     box?: [w, h], wide?      the part's size and its container's width when it was changed,
//                              to judge and refit the change on someone else's screen
//   }
(() => {
  const GM = (globalThis.GM ??= {});
  const VERSION = 1;

  const hostOf = (loc) => (loc.host || loc.protocol.replace(':', '')).replace(/^www\./, '');

  // "/r/pics/comments/18xk2/some-long-title" -> "/r/pics/comments/*/*"
  // Pages with the same shape are built from the same template.
  function pathShape(pathname) {
    const parts = pathname.split('/').filter(Boolean).map((p) =>
      /^[a-z]+(?:[_-][a-z]+){0,2}(?:\.[a-z]+)?$/i.test(p) && p.length <= 24 ? p.toLowerCase() : '*');
    return '/' + parts.join('/');
  }

  const HIDE =
    'display:none!important;visibility:hidden!important;pointer-events:none!important;' +
    'clip-path:inset(50%)!important;';

  function cssFor(edit) {
    const { sel, unlock } = edit.at;
    if (edit.op === 'hide') {
      let css = `${sel}{${HIDE}}`;
      if (unlock) {
        // :has() can't be nested, so a selector that already uses it unlocks for good.
        const when = sel.includes(':has(') ? 'html' : `html:has(${sel})`;
        css += `${when},${when} body{overflow:auto!important;}${when} body{position:static!important;}`;
      }
      return css;
    }
    if (edit.op === 'place') {
      const { x = 0, y = 0, s = 1, rel, bg } = edit.to || {};
      return `${sel}{translate:${x}px ${y}px!important;` +
             (s !== 1 ? `scale:${s}!important;transform-origin:50% 50%!important;` : '') +
             (rel ? 'position:relative!important;' : '') +
             (bg ? `background-color:${bg}!important;` : '') + 'z-index:40!important;}';
    }
    return '';
  }

  const live = (look, shape) =>
    !look || look.on === false ? [] : look.edits.filter((e) => !e.at.path || e.at.path === shape);

  // CSS for the main document, plus rules that have to go inside shadow roots.
  function compile(look, pathname) {
    const css = [];
    const deep = [];
    let modal = false;
    for (const e of live(look, pathShape(pathname))) {
      if (e.at.modal) modal = true;
      if (e.at.in?.length) deep.push({ in: e.at.in, css: cssFor(e) });
      else css.push(cssFor(e));
    }
    return { css: css.join('\n'), deep, modal };
  }

  // Anything read from storage or from a shared link goes through here.
  function clean(raw, host) {
    const look = { v: VERSION, host, on: true, edits: [] };
    if (!raw || typeof raw !== 'object' || raw.v !== VERSION) return look;
    look.on = raw.on !== false;
    const num = (n, d) => (Number.isFinite(n) ? Math.round(n * 1000) / 1000 : d);
    const selector = (s) => typeof s === 'string' && s.length < 900 && !/[{}<]|\/\*/.test(s);
    for (const e of Array.isArray(raw.edits) ? raw.edits.slice(0, 400) : []) {
      if (!e || !e.at || !selector(e.at.sel)) continue;
      if (e.op !== 'hide' && e.op !== 'place') continue;
      const at = { sel: e.at.sel };
      if (Array.isArray(e.at.in) && e.at.in.length) {
        if (!e.at.in.every(selector)) continue;
        at.in = e.at.in.slice(0, 8);
      }
      if (typeof e.at.path === 'string') at.path = e.at.path;
      if (e.at.unlock) at.unlock = true;
      if (e.at.modal) at.modal = true;
      const edit = {
        id: String(e.id || newId()), op: e.op, at,
        name: String(e.name || 'Part').slice(0, 60), kind: String(e.kind || 'part').slice(0, 24),
        many: num(e.many, 0) || 0, t: num(e.t, 0),
      };
      if (typeof e.from === 'string' && e.from) edit.from = e.from.slice(0, 12);
      if (Array.isArray(e.box)) edit.box = [num(e.box[0], 0), num(e.box[1], 0)];
      if (e.wide) edit.wide = num(e.wide, 0);
      if (e.op === 'place') {
        edit.to = {
          x: num(e.to?.x, 0), y: num(e.to?.y, 0),
          s: Math.min(6, Math.max(0.2, num(e.to?.s, 1))), rel: !!e.to?.rel,
        };
        // A colour and nothing but: url() here would let a link call home.
        if (/^(rgba?|hsla?|hwb|lab|lch|oklab|oklch|color)\([\d.,%\s/a-z-]+\)$/i.test(e.to?.bg || '')) edit.to.bg = e.to.bg;
      }
      look.edits.push(edit);
    }
    return look;
  }

  const newId = () => Math.random().toString(36).slice(2, 9);
  const keyFor = (host) => `look:${host}`;

  const DEFAULT_KEY = { code: 'Backquote', label: '`' };

  // Keys that would get in the way if they were held: typing, scrolling, moving about.
  function keyFrom(e) {
    if (/^(Escape|Tab|Enter|Space|Backspace|Delete|Arrow.*|Page.*|Home|End|Key[AXZ]|Shift.*|Alt.*|Meta.*|OS.*|F5|F11|F12|CapsLock|NumLock|ControlLeft)$/.test(e.code) || !e.code) return null;
    const label = e.code === 'Backquote' ? '`' : e.key.length === 1 ? e.key.toUpperCase() : e.code.replace(/^(Control)(Left|Right)$/, '$2 Ctrl');
    return { code: e.code, label };
  }

  // Something happened that other pieces may care about: the lesson, the sharing card.
  GM.tell = (...what) => [GM.on?.(...what), GM.share?.on(...what)].some(Boolean);

  GM.look = { VERSION, keyFrom, hostOf, pathShape, cssFor, compile, clean, newId, keyFor, live, DEFAULT_KEY };
})();
