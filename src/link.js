// A link that carries someone's version of a site. Everything is inside the link,
// after the #, a part of an address that browsers never send to any server.
//
// Links come from strangers as often as from friends, so unpack() treats what it reads as
// hostile: plain data of a known shape, every selector parsed by the browser and written
// out again, sizes and counts limited. What comes out can hide, move and resize parts of
// one https site, and nothing else. No words from the link are ever shown as our own.
//
//   https://…/god-mode/#1.<base64url( deflate( JSON ) )>
//   { h: host, w?: 1 needs "www.", p?: address to open, e: [ edit, … ] }
//   edit = { s: selector, i?: [shadow hosts], p?: page shape, f: flags, k: kind, b?: [w, h],
//            o?: [x, y, size, container width], g?: backing colour }
//
// docs/link.js is a copy of this file, for the page people without God Mode see.
(() => {
  const GM = (globalThis.GM ??= {});
  const HOME = 'https://gazzycodes.github.io/god-mode/';
  const MARK = '1.';
  const MAX_CODE = 24000, MAX_TEXT = 200000, MAX_EDITS = 120;
  const KINDS = ['part', 'section', 'header', 'navigation', 'sidebar', 'footer', 'form', 'pop-up', 'table', 'article', 'main content', 'video', 'picture', 'drawing', 'embedded page', 'figure', 'code', 'button', 'text box', 'menu', 'search', 'feed', 'toolbar', 'ad', 'bar', 'heading', 'text', 'card'];
  const F = { unlock: 1, modal: 2, rel: 4, many: 8 };

  const to64 = (bytes) => { let s = ''; for (let i = 0; i < bytes.length; i += 8192) s += String.fromCharCode(...bytes.subarray(i, i + 8192)); return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, ''); };
  const from64 = (s) => Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0));
  async function through(stream, bytes, limit) {
    const reader = new Blob([bytes]).stream().pipeThrough(stream).getReader();
    const parts = []; let size = 0;
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.length;
      if (size > limit) { reader.cancel().catch(() => {}); throw new Error('too big'); }
      parts.push(value);
    }
    return new Uint8Array(await new Blob(parts).arrayBuffer());
  }

  // A public site by its name. No ports, no numbers, nothing that lives on one computer.
  const publicHost = (h) => typeof h === 'string' && h.length <= 120 && /^(?=.*[a-z])[a-z\d-]+(\.[a-z\d-]+)*\.(?=[a-z\d-]*[a-z])[a-z\d-]{2,}$/.test(h) &&
    !/(^|\.)(localhost|local|localdomain|internal|intranet|lan|home|corp|test|invalid|onion|arpa)$/.test(h);

  // Let the browser itself read the selector and say it back. Anything that isn't one
  // plain rule, or that only makes sense half finished, is thrown out.
  function selector(s) {
    if (typeof s !== 'string' || !s || s.length > 900 || /[{}<;@\\]\s*$|[{}<;]|\/\*|url\(/i.test(s)) return null;
    try {
      const sheet = new CSSStyleSheet();
      sheet.insertRule(`${s}{color:red}`);
      const r = sheet.cssRules;
      if (r.length !== 1 || r[0].constructor.name !== 'CSSStyleRule' || r[0].style.length !== 1 || r[0].cssRules?.length) return null;
      const out = r[0].selectorText;
      document.createDocumentFragment().querySelector(out);
      return /^(\*|html|body|:root|head)$/i.test(out) ? null : out;
    } catch { return null; }
  }

  async function pack({ host, www, path, edits }) {
    const e = edits.map((x) => {
      const o = { s: x.at.sel };
      if (x.at.in) o.i = x.at.in;
      if (x.at.path) o.p = x.at.path;
      const f = (x.at.unlock ? F.unlock : 0) | (x.at.modal ? F.modal : 0) | (x.to?.rel ? F.rel : 0) | (x.many ? F.many : 0);
      if (f) o.f = f;
      const k = KINDS.indexOf(x.kind); if (k > 0) o.k = k;
      if (x.box) o.b = x.box.map(Math.round);
      if (x.op === 'place') { o.o = [x.to.x, x.to.y, x.to.s, Math.round(x.wide || 0)]; if (x.to.bg) o.g = x.to.bg; }
      return o;
    });
    const raw = new TextEncoder().encode(JSON.stringify({ h: host, ...(www ? { w: 1 } : {}), ...(path ? { p: path } : {}), e }));
    return HOME + '#' + MARK + to64(await through(new CompressionStream('deflate-raw'), raw, MAX_TEXT));
  }

  // code: the part after the #. Gives null for anything that isn't a sound link.
  async function unpack(code) {
    try {
      code = String(code).replace(/^#/, '');
      if (!code.startsWith(MARK) || code.length > MAX_CODE || !/^[\w-]+$/.test(code.slice(MARK.length))) return null;
      const raw = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(await through(new DecompressionStream('deflate-raw'), from64(code.slice(MARK.length)), MAX_TEXT)));
      if (!raw || !publicHost(raw.h) || !Array.isArray(raw.e) || raw.e.length > MAX_EDITS) return null;
      const num = (n, lo, hi, d) => (Number.isFinite(n) ? Math.min(hi, Math.max(lo, n)) : d);
      const path = (p) => typeof p === 'string' && p.length < 600 && /^\/(?!\/)[\x21-\x7e]*$/.test(p) && !/[\\<>"'`]/.test(p) ? p : null;
      const edits = [];
      let dropped = 0;
      for (const x of raw.e) {
        const sel = selector(x?.s);
        const inside = x?.i === undefined ? null : Array.isArray(x.i) && x.i.length <= 8 ? x.i.map(selector) : [null];
        const on = x?.p === undefined ? undefined : path(x.p);
        if (!sel || inside?.includes(null) || on === null) { dropped++; continue; }
        const f = Number.isInteger(x.f) ? x.f : 0;
        const at = { sel };
        if (inside?.length) at.in = inside;
        if (on) at.path = on;
        if (f & F.unlock) at.unlock = true;
        if (f & F.modal) at.modal = true;
        const kind = KINDS[x.k] || 'part';
        const edit = { op: x.o ? 'place' : 'hide', at, kind, name: kind[0].toUpperCase() + kind.slice(1), many: f & F.many ? 1 : 0 };
        if (Array.isArray(x.b)) edit.box = [num(x.b[0], 0, 20000, 0), num(x.b[1], 0, 100000, 0)];
        if (x.o) {
          if (!Array.isArray(x.o)) { dropped++; continue; }
          edit.to = { x: num(x.o[0], -5000, 5000, 0), y: num(x.o[1], -5000, 5000, 0), s: num(x.o[2], 0.2, 6, 1), rel: !!(f & F.rel) };
          edit.wide = num(x.o[3], 0, 20000, 0);
          if (typeof x.g === 'string' && x.g.length < 80) edit.to.bg = x.g;   // look.clean() has the last word on it
        }
        edits.push(edit);
      }
      if (!edits.length) return null;
      return { host: raw.h, www: raw.w === 1, path: path(raw.p) || '/', edits, dropped };
    } catch { return null; }
  }

  const address = (l) => `https://${l.www ? 'www.' : ''}${l.host}${l.path}`;

  // "It removes 3 things and moves 1": our words, counted, not taken from the link.
  function sum(edits) {
    const hid = edits.filter((e) => e.op === 'hide').length, put = edits.length - hid;
    const n = (k) => `${k} ${k === 1 ? 'thing' : 'things'}`;
    return [hid && `removes ${n(hid)}`, put && `moves or resizes ${hid ? put : n(put)}`].filter(Boolean).join(' and ');
  }

  GM.link = { HOME, KINDS, pack, unpack, publicHost, address, sum, selector };
})();
