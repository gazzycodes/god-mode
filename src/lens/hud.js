// The words and buttons that float over the lifted page. Plain DOM inside closed
// shadow roots, so the page's styles can't reach it and it can't reach the page.
(() => {
  const GM = globalThis.GM;

  const BASE = `
  :host{all:initial!important;position:fixed!important;inset:0!important;margin:0!important;border:0!important;padding:0!important;background:none!important;overflow:visible!important;display:block!important;color-scheme:dark}
  *{box-sizing:border-box;margin:0}
  .face{--ice:#a9e6ff;--dim:#8fb6c8;--ink:#060b11;--ember:#ffa24a;font:500 14px/1.35 "God Mode Saira","Bahnschrift","Segoe UI",system-ui,sans-serif;color:#e6f6fd;letter-spacing:.01em;-webkit-font-smoothing:antialiased;user-select:none}
  button{font:600 14px/1 "God Mode Saira","Bahnschrift","Segoe UI",system-ui,sans-serif;letter-spacing:.01em;height:36px;padding:0 14px;border-radius:9px;border:1px solid rgba(169,230,255,.55);background:#12303f;color:#eafaff;display:inline-flex;align-items:center;gap:8px;cursor:pointer;white-space:nowrap;transition:background .12s,border-color .12s,transform .12s}
  button:hover,button.over{background:#1d4b61;border-color:#c9f0ff}
  button:active,button.down{transform:translateY(1px)}
  button.main{background:#a9e6ff;border-color:#a9e6ff;color:#04121a}
  button.main:hover,button.main.over{background:#d4f3ff;border-color:#d4f3ff}
  button.hot{background:#ffa24a;border-color:#ffa24a;color:#1d0d00}
  button.hot:hover,button.hot.over{background:#ffc084;border-color:#ffc084}
  button:focus-visible{outline:2px solid #fff;outline-offset:2px}
  kbd{font:600 12px/20px "God Mode Saira","Bahnschrift","Segoe UI",system-ui,sans-serif;min-width:22px;height:22px;padding:0 6px;text-align:center;border-radius:5px;border:1px solid rgba(169,230,255,.5);border-bottom-width:2px;background:rgba(6,11,17,.7);color:#d9f4ff;display:inline-block}
  button kbd{background:rgba(4,18,26,.18);border-color:currentColor;color:inherit;opacity:.8}
  `;

  const HUD = `
  canvas.gl{position:absolute;inset:0;width:100%;height:100%;display:block}
  .photos{position:absolute;inset:0;overflow:hidden;pointer-events:none}.photos canvas{position:absolute;left:0;top:0;transform-origin:0 0;backface-visibility:visible}
  .hud{position:absolute;inset:0;opacity:0;transition:opacity .16s ease-out;pointer-events:none}
  .hud.on{opacity:1}
  .tl{position:absolute;left:26px;top:22px;padding-left:16px}
  .tl:before{content:"";position:absolute;left:0;top:4px;bottom:3px;width:2px;background:var(--ice);transform-origin:top;animation:grow .45s cubic-bezier(.2,.8,.2,1) both}
  .site{font-weight:600;font-size:24px;line-height:1.1;text-shadow:0 1px 12px #000}
  .stats{color:#b7d6e4;font-size:14px;margin-top:5px;text-shadow:0 1px 8px #000,0 0 2px #000}
  .stats b{font-weight:600;color:#fff;font-variant-numeric:tabular-nums}
  .tr{position:absolute;right:26px;top:22px;display:flex;gap:10px;align-items:center}
  .foot{position:absolute;left:50%;bottom:24px;transform:translateX(-50%);display:flex;flex-direction:column;align-items:center;gap:12px}
  .bar{display:flex;align-items:center;border-radius:13px;background:rgba(6,11,17,.9);border:1px solid rgba(169,230,255,.26);max-width:97vw}
  .hints{display:flex;gap:20px;padding:0 20px;color:#c4dfeb;white-space:nowrap}
  .zoom{display:flex;gap:7px;align-items:center;padding:7px 8px 7px 14px;border-left:1px solid rgba(169,230,255,.22)}
  .zoom button{padding:0 11px}.zoom .sign{font-size:19px;line-height:1;margin-top:-2px}
  .zoom output{min-width:47px;text-align:center;font-weight:600;color:#fff;font-variant-numeric:tabular-nums}
  .hints b{color:#fff;font-weight:600;margin-right:6px}
  .note{display:flex;gap:10px;align-items:center;padding:7px 14px 7px 20px}
  .noted .hints{display:none}
  .note[hidden]{display:none}
  .note .what{margin-right:8px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;max-width:min(420px,34vw)}
  .note .what b{font-weight:600;color:#fff}
  .note{animation:rise .24s cubic-bezier(.2,.9,.25,1.1) both}
  .tag{position:absolute;left:0;top:0;min-width:150px;max-width:330px;padding:10px 14px 11px;border-radius:3px 11px 11px 11px;background:rgba(6,11,17,.9);border:1px solid rgba(169,230,255,.5);will-change:transform;opacity:0;transition:opacity .1s,border-color .12s}
  .tag.on{opacity:1}
  .tag.grab{border-color:var(--ember)}
  .tag .name{font-weight:600;font-size:16px;color:#fff;overflow:hidden;text-overflow:ellipsis;display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical}
  .tag .meta{color:#a5c6d5;font-size:13px;margin-top:2px;font-variant-numeric:tabular-nums}
  .tag.grab .meta{color:#ffc78f;font-size:14px}
  .tag .acts{display:none;flex-direction:column;gap:8px;margin-top:11px}
  .tag.pinned .acts{display:flex}
  .tag .pair{display:flex;gap:8px}.tag .pair button{flex:1;justify-content:center}
  .tag .acts button{justify-content:center}
  svg.lead{position:absolute;inset:0;width:100%;height:100%;overflow:visible}
  svg.lead path{fill:none;stroke:var(--ice);stroke-width:1.2;opacity:.8}
  svg.lead circle{fill:var(--ink);stroke:var(--ice);stroke-width:1.5}
  .grab svg.lead *{stroke:var(--ember)}
  .ring{position:absolute;left:-23px;top:-23px;width:46px;height:46px;will-change:transform;opacity:0;transition:opacity .15s}
  .ring.on{opacity:1}
  .ring svg{width:46px;height:46px;transition:transform .22s cubic-bezier(.2,.9,.3,1.3)}
  .ring.lock svg{transform:rotate(45deg) scale(.82)}
  .ring.grab svg{transform:rotate(90deg) scale(1.18)}
  .ring circle{fill:none;stroke:var(--ice);stroke-width:1.4;stroke-dasharray:20 11.4;opacity:.9}
  .ring.grab circle{stroke:var(--ember);stroke-width:2}
  .grip{position:absolute;left:-17px;top:-17px;width:34px;height:34px;border-radius:50%;background:#a9e6ff;color:#04121a;display:none;place-items:center;box-shadow:0 0 0 5px rgba(169,230,255,.22)}
  .grip.on{display:grid}
  .grip.over{background:#fff}
  @keyframes grow{from{transform:scaleY(0)}}
  @keyframes rise{from{opacity:0;transform:translateY(10px)}}
  @media (max-width:1240px){.hints .wide{display:none}}
  @media (max-width:900px){.bar{flex-direction:column}.hints{padding:10px 18px 2px;gap:16px;font-size:13px}.hints b{margin-right:5px}.zoom{border-left:0;padding-left:8px}}
  @media (max-width:900px) and (max-height:520px){.hints{display:none}}
  @media (max-width:640px){.hints .more{display:none}}
  @media (max-width:640px){.tl{left:14px;top:14px}.site{font-size:19px}.tr{right:14px;top:14px}.foot{bottom:12px}.noted .zoom{display:none}.zoom kbd,.tr kbd{display:none}}
  @media (prefers-reduced-motion:reduce){*{animation:none!important;transition:none!important}}
  `;

  const TOAST = `
  :host{inset:auto auto 26px 50%!important;transform:translateX(-50%)!important;width:max-content!important;height:auto!important;max-width:94vw!important}
  .box{display:flex;gap:10px;align-items:center;padding:9px 9px 9px 18px;border-radius:13px;background:#060b11;border:1px solid rgba(169,230,255,.45);box-shadow:0 10px 34px rgba(0,0,0,.4);animation:rise .26s cubic-bezier(.2,.9,.25,1.1) both}
  .what{margin-right:8px}.what b{font-weight:600;color:#fff}
  .plain{padding-right:18px;min-height:44px;max-width:560px}
  @keyframes rise{from{opacity:0;transform:translateY(12px)}}
  @media (prefers-reduced-motion:reduce){.box{animation:none}}
  `;

  const ICON = {
    undo: '<svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M6 3 2.5 6.5 6 10M3 6.5h6.2a3.8 3.8 0 0 1 0 7.5H6"/></svg>',
    bin: '<svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"><path d="m4 4 8 8M12 4l-8 8"/></svg>',
    share: '<svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M8 10V2M5 4.6 8 1.8l3 2.8M3.5 7.5v6h9v-6"/></svg>',
    size: '<svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M9 13h4V9M7 3H3v4M13 13 3 3"/></svg>',
  };
  const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const many = (n, one, more = one + 's') => `${n} ${n === 1 ? one : more}`;

  let fontsIn = false;
  async function useFonts(list) {
    if (fontsIn || !list) return;
    fontsIn = true;
    for (const { w, data } of list) {
      const face = new FontFace('God Mode Saira', Uint8Array.from(atob(data), (c) => c.charCodeAt(0)), { weight: String(w) });
      document.fonts.add(face);
      face.load().catch(() => {});
    }
  }

  function shell(tag, css) {
    const host = document.createElement(tag);
    host.setAttribute('popover', 'manual');
    const root = host.attachShadow({ mode: 'closed' });
    const style = new CSSStyleSheet();
    style.replaceSync(BASE + css);
    root.adoptedStyleSheets = [style];
    return { host, root };
  }
  const show = (host) => { document.documentElement.append(host); host.showPopover(); };
  const hide = (host) => { try { host.hidePopover(); } catch { /* already hidden */ } host.remove(); };

  function createHud() {
    const { host, root } = shell('god-mode-hud', HUD);
    const wrap = document.createElement('div');
    wrap.innerHTML = `<canvas class="gl"></canvas><div class="photos"></div><div class="face hud">
      <svg class="lead"><path/><circle r="3.5"/></svg>
      <div class="tl"><div class="site"></div><div class="stats"></div></div>
      <div class="ring"><svg viewBox="0 0 46 46"><circle cx="23" cy="23" r="20"/></svg></div>
      <div class="grip" data-act="size">${ICON.size}</div>
      <div class="tag"><div class="name"></div><div class="meta"></div><div class="acts"></div></div>
      <div class="tr"></div>
      <div class="foot"><div class="bar"><div class="note" hidden></div><div class="hints"></div>
        <div class="zoom"><button data-act="zoom-out" aria-label="Zoom out"><span class="sign">−</span><kbd>1</kbd></button><output>100%</output><button data-act="zoom-in" aria-label="Zoom in"><span class="sign">+</span><kbd>2</kbd></button><button data-act="fit">Fit <kbd>3</kbd></button></div></div></div>
    </div>`;
    root.append(...wrap.childNodes);
    const $ = (s) => root.querySelector(s);
    const el = { bar: $('.bar'), zoom: $('.zoom'), percent: $('output'), tl: $('.tl'), hud: $('.hud'), site: $('.site'), stats: $('.stats'), tr: $('.tr'), note: $('.note'), hints: $('.hints'), tag: $('.tag'), name: $('.tag .name'), meta: $('.tag .meta'), acts: $('.tag .acts'), ring: $('.ring'), grip: $('.grip'), path: $('.lead path'), dot: $('.lead circle'), lead: $('.lead') };
    let over = null;
    let noteTimer = 0;

    const set = (node, html) => { if (node._html !== html) { node.innerHTML = html; node._html = html; } };

    return {
      host, root, canvas: $('canvas.gl'), photos: $('.photos'), el, set,
      show: () => show(host), hide: () => hide(host),
      visible: (on) => el.hud.classList.toggle('on', on),
      cursor: (c) => { if (host._c !== c) { host.style.setProperty('cursor', c, 'important'); host._c = c; } },
      header(site, stats) { set(el.site, esc(site)); set(el.stats, stats); },
      buttons(html) { set(el.tr, html); },
      hints(html) { set(el.hints, html); },
      note(html) { el.note.hidden = !html; el.bar.classList.toggle('noted', !!html); clearTimeout(noteTimer); if (html) noteTimer = setTimeout(() => this.note(''), 9000); if (html && el.note._html !== html) { set(el.note, html); el.note.style.animation = 'none'; void el.note.offsetWidth; el.note.style.animation = ''; } },
      ring(x, y, mode) {
        el.ring.className = `ring ${x == null ? '' : 'on'} ${mode || ''}`;
        if (x != null) el.ring.style.transform = `translate(${x}px,${y}px)`;
      },
      // The label sits beside its part and is tied to it by a thin line.
      tag(anchor, words, acts, state, vw, vh) {
        const cls = `tag ${words ? 'on' : ''} ${state || ''}`;
        if (el.tag.className !== cls) el.tag.className = cls;
        el.lead.style.display = words ? '' : 'none';
        el.hud.classList.toggle('grab', state === 'grab');
        if (!words) return;
        set(el.name, esc(words.name)); set(el.meta, words.meta); set(el.acts, acts || '');
        const w = el.tag.offsetWidth, h = el.tag.offsetHeight;
        const right = anchor.right.x + 34 + w < vw - 12;
        const from = right ? anchor.right : anchor.left;
        let x = right ? from.x + 34 : from.x - 34 - w;
        if (x < 12) x = Math.min(vw - w - 12, Math.max(12, anchor.right.x - w - 20));
        const y = Math.max(86, Math.min(vh - h - 96, from.y - 14));
        el.tag.style.transform = `translate(${Math.round(x)}px,${Math.round(y)}px)`;
        const tx = right ? x : x + w, ty = y + 14;
        el.path.setAttribute('d', `M${from.x} ${from.y} L${(from.x + tx) / 2} ${ty} H${tx}`);
        el.dot.setAttribute('cx', from.x); el.dot.setAttribute('cy', from.y);
      },
      grip(p) { el.grip.classList.toggle('on', !!p); if (p) el.grip.style.transform = `translate(${p.x}px,${p.y}px)`; },
      // The page may have made everything outside its own dialog unclickable, so
      // buttons are found by where they are and not by asking the browser.
      hit(x, y) {
        for (const b of root.querySelectorAll('[data-act]')) {
          const r = b.getBoundingClientRect();
          if (r.width && x >= r.left - 3 && x <= r.right + 3 && y >= r.top - 3 && y <= r.bottom + 3) return b;
        }
        return null;
      },
      // What the page has to stay clear of. The two buttons at the top come and go, so
      // their place is kept free from the start.
      boxes(vw, vh) {
        const a = el.tl.getBoundingClientRect(), b = el.bar.getBoundingClientRect();
        const room = Math.min(vw * 0.44, 320);
        return [{ l: 0, t: 0, r: a.right, b: a.bottom, top: true }, { l: vw - room, t: 0, r: vw, b: 62, top: true }, { l: b.left, t: b.top, r: b.right, b: vh, top: false }];
      },
      inTag(x, y) { if (!el.tag.classList.contains('pinned')) return false; const r = el.tag.getBoundingClientRect(); return x >= r.left && x <= r.right && y >= r.top && y <= r.bottom; },
      hover(b) { if (over === b) return; over?.classList.remove('over', 'down'); over = b; b?.classList.add('over'); },
    };
  }

  // ------------------------------------------------- the message after landing

  let toast = null;
  function hideToast() { if (!toast) return false; clearTimeout(toast.timer); hide(toast.host); toast = null; return true; }
  function showToast(html, acts = {}, ms = 7000) {
    hideToast();
    const { host, root } = shell('god-mode-toast', TOAST);
    const box = document.createElement('div');
    box.className = `face box ${Object.keys(acts).length ? '' : 'plain'}`;
    box.setAttribute('role', 'status');
    box.innerHTML = html;
    root.append(box);
    const start = () => setTimeout(hideToast, ms);
    toast = { host, timer: start() };
    box.addEventListener('pointerenter', () => clearTimeout(toast?.timer));
    box.addEventListener('pointerleave', () => { if (toast) toast.timer = start(); });
    box.addEventListener('click', (e) => { const a = e.target.closest('[data-act]'); if (a && e.isTrusted) { e.stopPropagation(); acts[a.dataset.act]?.(); } });
    show(host);
    toast.root = root;
  }

  GM.hud = { shell, show, hide, createHud, showToast, hideToast, useFonts, ICON, esc, many };
})();
