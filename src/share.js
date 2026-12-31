// Sending your version of a site, and looking at one someone sent you.
//
// Both are a card in the corner of the page, inside a closed shadow root. Sending shows
// what would go into the link and leaves out whatever could give something private away.
// Receiving marks every part it would change on the page itself and describes it from what
// is really there, never from what the link says. Nothing changes until "Use it".
(() => {
  const GM = globalThis.GM;
  if (GM.share) return;
  const { shell, show, hide, showToast, hideToast, ICON, esc, many } = GM.hud;
  const { sentry } = GM;
  const calm = matchMedia('(prefers-reduced-motion: reduce)');

  const CARD = `
  :host{inset:auto 20px 20px auto!important;width:min(392px,calc(100vw - 24px))!important;height:auto!important;max-height:calc(100vh - 40px)!important}
  .card{display:flex;flex-direction:column;max-height:calc(100vh - 40px);border-radius:15px;background:#070d14;border:1px solid rgba(169,230,255,.5);box-shadow:0 18px 60px rgba(0,0,0,.5);animation:rise .28s cubic-bezier(.2,.9,.25,1.1) both;user-select:text}
  header{padding:18px 20px 12px;border-bottom:1px solid rgba(169,230,255,.16)}
  h1{font-size:19px;line-height:1.2;font-weight:600;color:#fff;overflow-wrap:anywhere}
  header p{margin-top:6px;color:#b4d0dc;font-size:14px}
  ul{list-style:none;padding:0 20px;overflow:auto;flex:1 1 auto;min-height:64px}
  li{display:flex;gap:12px;align-items:center;padding:10px 0;border-bottom:1px solid rgba(169,230,255,.12)}
  li:last-child{border:0}
  li .n{flex:none;width:24px;height:24px;border-radius:7px;border:1.5px solid var(--c,#ffa24a);color:#fff;font-weight:600;font-size:13px;line-height:21px;text-align:center}
  li .w{flex:1;min-width:0}
  li b{display:block;font-weight:600;color:#fff;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
  li span.s{display:block;color:#a5c6d5;font-size:13px;overflow-wrap:anywhere}
  li span.why{display:block;color:#ffc78f;font-size:13px;margin-top:2px;overflow-wrap:anywhere}
  li.off b,li.off span.s,li.off .n{opacity:.55}
  label.switch{flex:none;display:block;width:46px;height:28px;position:relative;cursor:pointer}
  label.switch input{position:absolute;opacity:0;inset:0;width:100%;height:100%;margin:0;cursor:pointer}
  label.switch i{position:absolute;inset:1px 0;border-radius:14px;background:#22313d;border:1px solid rgba(169,230,255,.55);pointer-events:none;transition:background .15s}
  label.switch i:after{content:"";position:absolute;left:3px;top:3px;width:18px;height:18px;border-radius:50%;background:#cfe6f0;transition:transform .15s}
  label.switch input:checked+i{background:#2f8fb8}label.switch input:checked+i:after{transform:translateX(18px);background:#fff}
  label.switch input:focus-visible+i{outline:2px solid #fff;outline-offset:2px}
  footer{padding:14px 20px 18px;border-top:1px solid rgba(169,230,255,.16);display:flex;flex-direction:column;gap:12px}
  .go{display:flex;gap:10px}.go button{height:42px;font-size:15px;justify-content:center}.go .main{flex:1}
  .go button:disabled{opacity:.45;cursor:default}
  .page{display:flex;gap:12px;align-items:center}.page div{flex:1;min-width:0}.page b{display:block;font-weight:600;color:#fff}.page span{display:block;color:#a5c6d5;font-size:13px;overflow-wrap:anywhere}
  details{color:#a5c6d5;font-size:13px}summary{cursor:pointer;color:#a9e6ff;text-decoration:underline;text-underline-offset:3px;padding:2px 0;width:max-content}
  pre{margin-top:8px;max-height:130px;overflow:auto;white-space:pre-wrap;overflow-wrap:anywhere;font:12px/1.5 ui-monospace,Consolas,monospace;color:#cfe8f3;background:#0c1620;border-radius:8px;padding:10px}
  [hidden]{display:none!important}
  .fine{color:#a5c6d5;font-size:13px}
  @keyframes rise{from{opacity:0;transform:translateY(14px)}}
  @media (max-height:520px){details{display:none}}
  @media (prefers-reduced-motion:reduce){*{animation:none!important;transition:none!important}}
  `;
  const MARKS = `
  :host{pointer-events:none!important}
  svg{position:absolute;inset:0;width:100%;height:100%;overflow:hidden}
  rect{fill:color-mix(in srgb,var(--c) 14%,transparent);stroke:var(--c);stroke-width:2.5}
  .to{fill:none;stroke-dasharray:7 5}.lead{stroke:var(--c);stroke-width:2;stroke-dasharray:2 5;stroke-linecap:round}
  .off rect{fill:none;stroke-dasharray:3 6;opacity:.65}
  .lit rect{fill:color-mix(in srgb,var(--c) 34%,transparent);stroke-width:4}
  .num rect{fill:#070d14;stroke-width:1.5}.off .num rect{opacity:1}
  text{font:600 14px "God Mode Saira","Bahnschrift","Segoe UI",system-ui,sans-serif;fill:#fff;text-anchor:middle;dominant-baseline:central}
  `;
  const EMBER = '#ffa24a', ICE = '#5cc8f5';

  let card = null, marks = null;    // what is open now
  let job = null;                   // changes waiting for the page to lift

  // A page's own modal dialog makes everything outside it dead to the mouse, ours included.
  const put = (host) => { const d = [...document.querySelectorAll('dialog')].filter((x) => x.matches(':modal')).at(-1); if (d) { d.append(host); host.showPopover(); } else show(host); };

  function openCard(html, acts) {
    closeCard();
    const { host, root } = shell('god-mode-card', CARD);
    const box = document.createElement('div');
    box.className = 'face card'; box.setAttribute('role', 'dialog'); box.setAttribute('aria-label', 'God Mode');
    box.innerHTML = html;
    root.append(box);
    box.addEventListener('click', (e) => { const a = e.target.closest('[data-act]'); if (a && e.isTrusted && !a.disabled) acts[a.dataset.act]?.(); });
    // Typing and clicking here is not meant for the page.
    for (const t of ['keydown', 'keyup', 'keypress', 'pointerdown', 'mousedown', 'mouseup', 'click', 'wheel']) host.addEventListener(t, (e) => e.stopPropagation());
    put(host);
    card = { host, root, box, $: (s) => root.querySelector(s), off: [] };
    return card;
  }
  function closeCard() {
    if (!card) return;
    card.off.forEach((f) => f());
    hide(card.host); card = null;
    if (marks) { hide(marks.host); marks = null; }
  }

  // The parts an edit is about, right now, on this page.
  function find(at) {
    let roots = [document];
    for (const step of at.in || []) roots = roots.flatMap((r) => { try { return [...r.querySelectorAll(step)].map(sentry.openRoot).filter(Boolean); } catch { return []; } });
    return roots.flatMap((r) => { try { return [...r.querySelectorAll(at.sel)]; } catch { return []; } });
  }
  const tidy = (s) => (s || '').replace(/\s+/g, ' ').trim().slice(0, 44);
  const seen = (el) => { const r = el.getBoundingClientRect(); return r.width > 3 && r.height > 3 && getComputedStyle(el).visibility !== 'hidden'; };
  const same = (a, b) => a.op === b.op && a.at.sel === b.at.sel && (a.at.path || '') === (b.at.path || '') && String(a.at.in || '') === String(b.at.in || '');

  // --------------------------------------------------------------------- sending

  // Words a site's builders use for the furniture. Anything else in a label may be about you.
  const PLAIN = new Set(('a about account actions activity ad add ads advert advertisement advertisements alert alerts all and announcement app apps archive article articles aside author back banner bar best block blog bottom box breadcrumb breadcrumbs browse button buttons calendar card cards carousel cart catalog categories category channel channels chat chips close collection comments community compare consent contact container content cookie cookies cover create dashboard deals details dialog discover docs download drawer dropdown edit editor embed events explore external featured feed feedback feeds filter filters follow following footer for form forum friends from gallery games get global grid group groups guide header headline headlines help hero hide highlights history home icon image images in inbox index info install item items jobs join labels language latest layout left library like links list live load local logo main map market marketplace media member menu message messages mobile modal more most music nav navigation navbar need new news newsletter next notice notification notifications of offer offers official on open options or other our out overlay page pages pane panel people photos pick picks pinned playlist playlists podcast podcasts policy popular popup post posts premium previous primary privacy product products profile promo promoted promotion promotions quick rail read reader recent recently recommendation recommendations recommended reels region related reply report results reviews right row sale save search secondary section settings share shelf shop shopping shorts show side sidebar sidenav sign signup site skip slide slider social sponsored sports stories story strip subscribe subscriptions suggested suggestions support tab table tabs tags team teaser the ticker title to today tool toolbar tools top topics trending trends up updates upgrade user users utility video videos view watch weather week welcome whats widget widgets with you your').split(' '));
  const plain = (s) => (s.toLowerCase().match(/[\p{L}\p{N}']+/gu) || []).every((w) => PLAIN.has(w.replace(/'s?$|'/g, '')));
  const LOOSE = /[\w.+-]+@[\w-]+\.\w|\d{5,}/;    // an e-mail address, or a long number

  // Why this one might be better left out of a link, in words, or null.
  function reason(edit) {
    const all = [edit.at.sel, ...(edit.at.in || [])].join(' ');
    let words = null;
    for (const [, attr, , raw] of all.matchAll(/\[([\w-]+)([*^$~|]?=)"((?:[^"\\]|\\.)*)"/g)) {
      const v = raw.replace(/\\(.)/g, '$1');
      if (attr === 'href' || attr === 'src') { if (!(/^\/[a-z-]{2,20}\/$/.test(v) && plain(v))) return /^\/[a-z-]{2,20}\/$/.test(v) ? `Found by links to “${v}” on your page` : 'It’s one single item from your page, so others won’t have it'; }
      else if (/^(aria-label|title|alt|name|placeholder|value)$/.test(attr) && !plain(v)) words ??= v;
      if (LOOSE.test(v)) words ??= v;
    }
    if (words) return `Found by words from your page: “${words}”`;
    if (LOOSE.test(all)) return `Found by “${all.match(LOOSE)[0]}” on your page`;
    // An id is nearly always the builder's word (#clock on a clock), unless the page made it
    // from yours: a project, a person.
    const text = (...a) => ` ${a.join(' ').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ')} `;
    let where = location.pathname; try { where = decodeURI(where); } catch { /* not proper UTF-8 */ }
    const title = text(document.title, where);
    const label = text(edit.name, ...find(edit.at).slice(0, 1).flatMap((el) => [...el.querySelectorAll('h1,h2,h3,h4,b,strong')].slice(0, 4).map((h) => h.textContent)));
    for (const [, id, , v] of all.matchAll(/#((?:[\w-]|\\.|[^\x00-\x7f])+)|\[(id|data-[\w-]+)[*^$~|]?="((?:[^"\\]|\\.)*)"/g)) {
      const name = (id || v || '').replace(/\\(.)/g, '$1');
      const parts = name.replace(/([a-z])([A-Z])/g, '$1 $2').toLowerCase().match(/[\p{L}]{4,}/gu) || [];
      const yours = (w) => !plain(w) && !sentry.host.includes(w) && (title.includes(` ${w} `) || (parts.length > 1 && label.includes(` ${w} `)));
      if (parts.some(yours)) return `Found by “${name}”, which may be a name from your page`;
    }
    if (edit.at.path && !plain(edit.at.path)) return `Only for pages like ${edit.at.path}`;
    return null;
  }

  async function send() {
    hideToast();
    const look = sentry.look, host = sentry.host;
    if (!GM.link.publicHost(host)) return showToast('This address only exists for you, so a link to it wouldn’t work for anyone else.', {}, 7000);
    // Changes made before sharing existed don't know their size yet.
    const sized = (e) => { const el = e.op === 'place' && !(e.box && e.wide) && find(e.at)[0]; return el?.offsetWidth ? { ...e, box: [el.offsetWidth, el.offsetHeight], wide: el.parentElement?.clientWidth || 0 } : { ...e }; };
    const rows = look.edits.map((e) => ({ e: sized(e), why: reason(e) })).sort((a, b) => !!a.why - !!b.why);
    if (!rows.length) return showToast('Nothing to share yet. Change something on this page first.', {}, 5000);
    for (const r of rows) r.on = !r.why;
    const here = location.pathname + location.search, deep = here !== '/';
    const c = openCard(`
      <header><h1>Share your version of ${esc(host)}</h1><p>Whoever opens the link sees what it changes and chooses. It holds only what’s switched on here. Your name isn’t in it.</p></header>
      <ul></ul>
      <footer>
        ${deep ? `<div class="page"><div><b>Open this exact page</b><span></span></div><label class="switch"><input type="checkbox" id="deep" aria-label="Open this exact page"><i></i></label></div>` : ''}
        <div class="go"><button class="main" data-act="copy">Copy link</button><button data-act="close">Close</button></div>
        <details><summary>See exactly what’s in the link</summary><pre></pre></details>
      </footer>`, { close: closeCard, copy });
    c.$('ul').append(...rows.map((r) => row({ name: r.e.name, what: said(r.e) + (r.e.at.path && !r.why ? `, only on pages like ${r.e.at.path}` : ''), why: r.why, on: r.on, color: r.e.op === 'place' ? ICE : EMBER, flip: (on) => { r.on = on; fresh(); } })));
    const page = c.$('.page span'), box = c.$('#deep');
    const chosen = () => rows.filter((r) => r.on).map((r) => r.e);
    function fresh() {
      const n = chosen().length;
      const b = c.$('[data-act=copy]'); b.disabled = !n; b.textContent = n ? `Copy link with ${many(n, 'change')}` : 'Switch something on first';
      if (page) page.textContent = box.checked ? `The link will hold this address: ${host}${here}` : 'Off: the link opens the front page';
      c.$('pre').textContent = [`site: ${host}`, `opens: ${box?.checked ? here : '/'}`, ...chosen().map((e) => `${e.op === 'hide' ? 'hide' : `move ${e.to.x}, ${e.to.y}  size ${e.to.s}`}  ${(e.at.in || []).join(' >> ')} ${e.at.sel}${e.at.path ? `  on ${e.at.path}` : ''}`)].join('\n');
    }
    box?.addEventListener('change', fresh);
    fresh();
    async function copy() {
      const url = await GM.link.pack({ host, www: /^www\./.test(location.host), path: box?.checked ? here : '', edits: chosen() });
      const ok = await toClipboard(url);
      if (card !== c) return;
      const b = c.$('[data-act=copy]');
      if (!ok) {   // the page forbids it: show the link to copy by hand
        const p = c.$('pre'); p.textContent = url; c.$('details').open = true; getSelection().selectAllChildren(p);
        b.textContent = 'Press Ctrl and C to copy it'; return;
      }
      b.textContent = 'Copied. Paste it to anyone';
      setTimeout(() => { if (card === c) fresh(); }, 2600);
    }
    send.last = () => GM.link.pack({ host, www: /^www\./.test(location.host), path: box?.checked ? here : '', edits: chosen() });
  }
  const said = (e) => (e.op === 'place' ? 'Moved or resized' : e.many ? 'Removed, with all like it' : 'Removed');

  async function toClipboard(text) {
    try { await navigator.clipboard.writeText(text); return true; } catch { /* not allowed on this page: the old way */ }
    const t = document.createElement('textarea');
    t.value = text; t.style.cssText = 'position:fixed;opacity:0;left:0;top:0';
    card.root.append(t); t.focus(); t.select();
    let ok = false; try { ok = document.execCommand('copy'); } catch { /* no */ }
    t.remove();
    return ok;
  }

  function row({ name, what, why, on, color, n, flip, look }) {
    const li = document.createElement('li');
    li.style.setProperty('--c', color);
    li.innerHTML = `${n ? `<div class="n">${n}</div>` : ''}<div class="w"><b></b><span class="s"></span><span class="why"></span></div><label class="switch"><input type="checkbox"><i></i></label>`;
    li.querySelector('b').textContent = name; li.querySelector('.s').textContent = what;
    const w = li.querySelector('.why'); w.textContent = why || ''; w.hidden = !why;
    const box = li.querySelector('input'); box.checked = on; box.setAttribute('aria-label', name);
    const mark = () => li.classList.toggle('off', !box.checked);
    box.addEventListener('change', () => { mark(); flip(box.checked); }); mark();
    if (look) { li.addEventListener('pointerenter', () => look(true)); li.addEventListener('pointerleave', () => look(false)); }
    return li;
  }

  // ------------------------------------------------------------------- receiving

  const TOUCHY = /passw|login|log-in|signin|sign-in|alert|warn|error|danger|secur|phish|scam|captcha|payment|checkout|price|total|billing|unsubscribe|cancel|delete/i;

  // What would this change do here? Everything said about it comes from the page.
  function judge(edit) {
    const els = find(edit.at), shown = els.filter(seen);
    const r = { edit, els: shown, there: shown.length > 0, why: null };
    if (!shown.length) {
      r.name = edit.kind === 'part' ? 'Something' : `A ${edit.kind}`.replace(/^A (?=[aeio])/, 'An ').replace(/ main content$/, ' main part');
      r.what = `${edit.op === 'hide' ? 'Removes it' : 'Moves it'}${edit.at.path ? ` on pages like ${edit.at.path}` : ', once it shows up'}. It isn’t on this page`;
      if (TOUCHY.test(edit.at.sel)) r.why = 'It may be about a warning, a sign-in or a payment, and I can’t show it to you here';
      return r;
    }
    const el = shown[0], box = el.getBoundingClientRect();
    const media = el.matches('img,video,canvas') ? el : null;
    const d = GM.name.describe({ els: [el], rect: { x: box.x, y: box.y, w: box.width, h: box.height }, kids: [], media, text: /^H[1-6]$/.test(el.tagName), floats: /fixed|sticky/.test(getComputedStyle(el).position) });
    r.name = (!d.titled && tidy(el.querySelector('input[placeholder],textarea[placeholder]')?.placeholder)) || d.name; r.kind = d.kind;
    r.what = edit.op === 'hide' ? (shown.length > 1 ? `Removes this and ${shown.length - 1} more like it` : `Removes this ${d.kind}`) : `Moves or resizes this ${d.kind}`;
    const inside = (sel) => shown.some((e) => e.matches(sel) || e.querySelector(sel));
    let area = 0; for (const e of shown) { const b = e.getBoundingClientRect(); area += Math.max(0, Math.min(innerWidth, b.right) - Math.max(0, b.left)) * Math.max(0, Math.min(innerHeight, b.bottom) - Math.max(0, b.top)); }
    if (els.some((e) => e === document.body || e === document.documentElement || e.contains(document.body))) r.why = 'It would remove the whole page';
    else if (inside('input[type=password],[autocomplete^=cc-]')) r.why = 'It holds a sign-in or payment form';
    else if (shown.some((e) => [e, ...e.querySelectorAll('[role=alert],[role=alertdialog]')].some((x) => /^alert/.test(x.getAttribute('role') || '') && seen(x) && x.textContent.trim()))) r.why = 'It holds a warning from this site';
    else if (edit.op === 'hide' && area > innerWidth * innerHeight * 0.7 && !/fixed/.test(getComputedStyle(el).position)) r.why = 'It would remove most of this page';
    else if (edit.at.path && edit.box && (off(box.width, edit.box[0]) || off(box.height, edit.box[1]))) r.why = 'It’s found by its place, and it looks different on your page. It may be the wrong part';
    else if (edit.at.path && !edit.box) r.why = 'It’s found by its place on the page, so check that this is the right part';
    return r;
  }
  const off = (a, b) => b > 0 && (a / b > 1.7 || b / a > 1.7);

  // Pixels from someone else's screen, made to fit this one.
  function refit(r) {
    const { edit } = r, to = { ...edit.to };
    const el = r.els[0];
    if (!el) return to;
    const mine = el.parentElement?.clientWidth || 0, k = edit.wide > 40 && mine > 40 ? mine / edit.wide : 1;
    if (Math.abs(k - 1) > 0.02) to.x *= k;
    const b = el.getBoundingClientRect(), W = document.documentElement.clientWidth;
    if (b.width * to.s > W - 16) to.s = Math.max(0.2, (W - 16) / b.width);
    const mid = b.left + b.width / 2 + to.x, half = b.width * to.s / 2;
    if (mid - half < 8) to.x += 8 - (mid - half); else if (mid + half > W - 8) to.x -= mid + half - W + 8;
    const top = b.top + scrollY + b.height / 2 + to.y - b.height * to.s / 2;
    if (top < 0) to.y -= top;
    to.x = Math.round(to.x); to.y = Math.round(to.y); to.s = Math.round(to.s * 100) / 100;
    return to;
  }

  async function receive(code) {
    const got = await GM.link.unpack(code);
    if (!got || got.host !== sentry.host) return sentry.arrived();
    const own = sentry.look.edits;
    const news = got.edits.filter((e) => !own.some((o) => same(o, e)));
    const already = got.edits.length - news.length;
    if (!news.length) { sentry.arrived(); return showToast(`You already have everything in this link on <b>${esc(got.host)}</b>.`, {}, 6000); }
    if (document.readyState !== 'complete') await new Promise((r) => { addEventListener('load', r, { once: true }); setTimeout(r, 4000); });
    const picks = new Map();     // what the person switched themselves
    let rows = [], lit = null, sign = '';
    const c = openCard(`<header><h1></h1><p></p></header><ul></ul>
      <footer><p class="fine"></p><div class="go"><button class="main" data-act="use"></button><button data-act="no">No thanks</button></div></footer>`, { use, no });
    c.$('h1').textContent = `Someone’s version of ${got.host}`;
    const m = shell('god-mode-marks', MARKS);
    m.root.append(document.createElementNS('http://www.w3.org/2000/svg', 'svg'));
    marks = m; put(m.host); c.host.hidePopover(); c.host.showPopover();   // the card stays on top

    function look() {
      rows = news.map(judge).map((r, i) => ({ ...r, i, on: picks.get(i) ?? !r.why }));
      rows.sort((a, b) => b.there - a.there || !!a.why - !!b.why || a.i - b.i);
      rows.forEach((r, i) => { r.n = i + 1; });
      const now = JSON.stringify(rows.map((r) => [r.i, r.there, r.name, r.what, r.why, r.on]));
      if (now !== sign) { sign = now; list(); }
      draw();
    }
    function list() {
      const here = rows.filter((r) => r.there).length;
      c.$('header p').textContent = here ? 'Nothing has changed yet. Each part is marked on the page.' : 'None of it is on this page yet. If you need to sign in first, go ahead: this waits for you.';
      const y = c.$('ul').scrollTop;
      c.$('ul').replaceChildren(...rows.map((r) => row({ n: r.n, name: r.name, what: r.what, why: r.why, on: r.on, color: r.edit.op === 'place' ? ICE : EMBER,
        flip: (on) => { picks.set(r.i, on); r.on = on; ready(); draw(); }, look: r.there && ((on) => { lit = on ? r.i : null; draw(); }) })));
      c.$('ul').scrollTop = y;
      ready();
    }
    function ready() {
      const n = rows.filter((r) => r.on).length, b = c.$('[data-act=use]');
      b.disabled = !n; b.textContent = n === rows.length ? 'Use it' : n ? `Use ${many(n, 'change')}` : 'Switch something on first';
      const mine = own.length ? `Your own ${many(own.length, 'change')} here ${own.length === 1 ? 'stays' : 'stay'}. ` : '';
      c.$('.fine').textContent = `${mine}${already ? `You already have ${already} of these. ` : ''}You can take it all back at once, any time.`;
    }
    function draw() {
      if (marks !== m) return;
      let html = '';
      const W = innerWidth, H = innerHeight;
      for (const r of rows) for (const [k, el] of r.els.slice(0, 60).entries()) {
        const b = el.getBoundingClientRect();
        if (b.bottom < -400 || b.top > H + 400 || !b.width) continue;
        const color = r.edit.op === 'place' ? ICE : EMBER;
        const x = Math.max(2, b.left), y = Math.max(2, b.top), w = Math.min(W - 2, b.right) - x, h = Math.min(H - 2, b.bottom) - y;
        const nx = Math.max(3, x - 11), ny = Math.max(3, y - 12);   // on the corner, clear of the part's own words
        let more = '';
        if (r.edit.op === 'place') {
          const to = refit(r), cx = b.left + b.width / 2, cy = b.top + b.height / 2, tw = b.width * to.s, th = b.height * to.s;
          more = `<line class="lead" x1="${cx}" y1="${cy}" x2="${cx + to.x}" y2="${cy + to.y}"/><rect class="to" x="${cx + to.x - tw / 2}" y="${cy + to.y - th / 2}" width="${tw}" height="${th}" rx="8"/>`;
        }
        if (w > 0 && h > 0) html += `<g class="${r.on ? '' : 'off'} ${lit === r.i ? 'lit' : ''}" style="--c:${color}"><rect x="${x}" y="${y}" width="${w}" height="${h}" rx="8"/>${more}${k ? '' : `<g class="num"><rect x="${nx}" y="${ny}" width="26" height="24" rx="7"/><text x="${nx + 13}" y="${ny + 13}">${r.n}</text></g>`}</g>`;
      }
      if (m._html !== html) { m._html = html; m.root.querySelector('svg').innerHTML = html; }
    }
    // Pages keep moving and loading, so look again now and then, but only while this is open.
    let frame = 0;
    const soon = () => { if (!frame) frame = requestAnimationFrame(() => { frame = 0; draw(); }); };
    addEventListener('scroll', soon, { capture: true, passive: true }); addEventListener('resize', soon);
    const timer = setInterval(() => { if (!document.hidden) look(); }, 900);
    c.off.push(() => { clearInterval(timer); cancelAnimationFrame(frame); removeEventListener('scroll', soon, true); removeEventListener('resize', soon); });
    look();

    function no() { closeCard(); sentry.arrived(); }
    function use() {
      look();
      const from = GM.look.newId(), t = Date.now();
      const take = rows.filter((r) => r.on).map((r) => {
        const e = { ...r.edit, at: { ...r.edit.at }, id: GM.look.newId(), from, t, name: r.there ? r.name : r.edit.name, kind: r.there ? r.kind : r.edit.kind };
        if (e.op === 'place') e.to = refit(r);
        return { e, there: r.there };
      });
      // The same check that everything read from storage goes through.
      const ok = GM.look.clean({ v: 1, edits: take.map((x) => x.e) }, got.host).edits;
      const seenHere = new Set(take.filter((x) => x.there).map((x) => x.e.id));
      closeCard();
      play({ edits: ok, from, visible: ok.filter((e) => seenHere.has(e.id)) });
    }
  }

  // Let the page lift and the parts fly by themselves. If it can't lift, just apply them.
  function play(j) {
    job = j;
    if (!j.visible.length || document.hidden || !sentry.lift()) return settle();
    j.timer = setTimeout(() => { if (job === j && !j.dealt) { GM.lens?.close?.(); settle(); } }, 4000);
  }
  function settle() {
    const j = job;
    if (!j) return;
    job = null; clearTimeout(j.timer);
    sentry.keep(j.edits); sentry.arrived();    // only now: leaving halfway shows the card again
    const back = () => { sentry.returnLink(j.from); showToast('All of it is back.', {}, 2200); };
    showToast(`<span class="what"><b>${many(j.edits.length, 'change')} from the link</b> on ${esc(sentry.host)}. It stays this way.</span><button data-act="back">${ICON.undo}Undo all</button>`, { back }, 12000);
  }

  // Told by the rest of God Mode what is going on.
  let tucked = false;
  const tuck = (away) => { tucked = away; for (const x of [marks?.root.querySelector('svg'), card?.box]) if (x) x.style.display = away ? 'none' : ''; };
  function on(what) {
    if (what === 'arm' && card) { tuck(true); return true; }
    if (what === 'arm' && job) return true;      // the card has only just gone: let the screen catch up first
    if ((what === 'idle' || what === 'close') && tucked) tuck(false);
    if (what === 'open' && job) { job.dealt = true; clearTimeout(job.timer); GM.lens.deal(job.visible); }
    if (what === 'close' && job?.dealt) settle();
    return false;
  }

  GM.share = { send, receive, on, close: closeCard, find, reason, refit, judge, get card() { return card; }, get marks() { return marks; } };
})();
