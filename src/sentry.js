// The only God Mode code that lives on every page. It does two small jobs:
//   1. put back the look someone made for this site, before the page paints
//   2. notice the hold key, and only then ask for the heavy part (the lens)
// Nothing here runs on a timer, and nothing runs between key presses.
(() => {
  const GM = globalThis.GM;
  if (GM.sentry?.alive()) return;
  const { hostOf, pathShape, compile, clean, newId, keyFor, live, DEFAULT_KEY } = GM.look;

  GM.share = null;          // an older copy belongs to an older version of this script
  const HOLD_MS = 170;      // shorter than this is a tap and belongs to the page
  const ARM_MS = 50;        // the picture is asked for early so the lift feels instant
  const host = hostOf(location);
  const storeKey = keyFor(host);

  let look = clean(null, host);
  let prefs = { key: DEFAULT_KEY };
  let shape = pathShape(location.pathname);

  // ---------------------------------------------------------------- the look

  const sheet = new CSSStyleSheet();
  const deepSheets = new WeakMap();   // ShadowRoot -> CSSStyleSheet
  let compiled = { css: '', deep: [], modal: false };
  let watcher = null;
  let watchTimer = 0;

  const adopt = (root, s) => {
    if (!root.adoptedStyleSheets.includes(s)) root.adoptedStyleSheets = [...root.adoptedStyleSheets, s];
  };
  const openRoot = (el) => {
    try { return globalThis.chrome?.dom?.openOrClosedShadowRoot?.(el) || el.shadowRoot; } catch { return el.shadowRoot; }
  };

  function apply() {
    shape = pathShape(location.pathname);
    compiled = compile(look, location.pathname);
    if (sheet._css !== compiled.css) { sheet.replaceSync(compiled.css); sheet._css = compiled.css; }
    if (compiled.css) adopt(document, sheet);
    pin();
    applyDeep(true);
    const needsWatching = compiled.deep.length || compiled.modal;
    if (needsWatching && !watcher) {
      watcher = new MutationObserver(() => {
        if (!watchTimer) watchTimer = setTimeout(() => { watchTimer = 0; applyDeep(); closeModals(); }, 120);
      });
      watcher.observe(document, { childList: true, subtree: true, attributes: true, attributeFilter: ['open'] });
    } else if (!needsWatching && watcher) { watcher.disconnect(); watcher = null; }
    closeModals();
  }

  // The sheet above works at once, but a page can wipe it. So the same rules also go in
  // through Chrome itself, where the page can neither see nor remove them.
  let pinned = '';
  let pinning = Promise.resolve();
  function pin() {
    const css = compiled.css;
    if (css === pinned || !alive()) return;
    const old = pinned;
    pinned = css;
    pinning = pinning.then(() => chrome.runtime.sendMessage({ t: 'css', add: css, drop: old })).catch(() => {});
  }

  let deepRoots = new Set();
  function applyDeep(reset) {
    if (!compiled.deep.length && !deepRoots.size) return;
    const perRoot = new Map();
    for (const rule of compiled.deep) {
      let roots = [document];
      for (const step of rule.in) {
        roots = roots.flatMap((r) => { try { return [...r.querySelectorAll(step)].map(openRoot).filter(Boolean); } catch { return []; } });
      }
      for (const r of roots) perRoot.set(r, (perRoot.get(r) || '') + rule.css + '\n');
    }
    if (reset) for (const r of deepRoots) if (!perRoot.has(r)) deepSheets.get(r)?.replaceSync('');
    for (const [r, css] of perRoot) {
      let s = deepSheets.get(r);
      if (!s) deepSheets.set(r, (s = new CSSStyleSheet()));
      if (s._css !== css) { s.replaceSync(css); s._css = css; }
      adopt(r, s);
    }
    deepRoots = new Set(perRoot.keys());
  }

  function closeModals() {
    if (!compiled.modal) return;
    for (const e of live(look, shape)) {
      if (!e.at.modal || e.op !== 'hide' || e.at.in) continue;
      for (const d of document.querySelectorAll(e.at.sel)) {
        const dlg = d.matches('dialog') ? d : d.closest('dialog');
        if (dlg?.open && dlg.matches(':modal')) dlg.close();
      }
    }
  }

  // One at a time: two changes in the same moment must not overwrite each other.
  let saving = Promise.resolve();
  let waiting = 0, mine = 0;      // our own writes still on their way, and the time of the last one
  const persist = (change) => { waiting++; return (saving = saving.then(() => save(change)).catch(() => {}).finally(() => { waiting--; })); };
  async function save(change) {
    const got = await chrome.storage.local.get(storeKey);
    const fresh = clean(got[storeKey], host);
    change(fresh);
    fresh.updated = Math.max(Date.now(), mine + 1, (got[storeKey]?.updated || 0) + 1);
    if (fresh.edits.length || !fresh.on) await chrome.storage.local.set({ [storeKey]: fresh });
    else await chrome.storage.local.remove(storeKey);
    mine = fresh.updated;
    if (waiting === 1) { look = fresh; apply(); }     // with whatever another tab changed meanwhile
  }
  const put = (l, edit) => {
    const i = l.edits.findIndex((e) => e.id === edit.id);
    if (i < 0) l.edits.push(edit); else l.edits[i] = edit;
  };
  const drop = (l, id) => { l.edits = l.edits.filter((e) => e.id !== id); };

  // Changes show at once and are written to storage behind the scenes.
  const add = (edit) => { edit.id ||= newId(); edit.t ||= Date.now(); put(look, edit); look.on = true; apply(); persist((l) => { l.on = true; put(l, edit); }); return edit; };
  const remove = (id) => { drop(look, id); apply(); return persist((l) => drop(l, id)); };
  const clear = () => { const was = look.edits; look.edits = []; apply(); persist((l) => { l.edits = []; }); return was; };
  // Changes from a link: shown one by one while they fly off, saved together at the end.
  const show = (edit) => { put(look, edit); look.on = true; apply(); };
  const keep = (edits) => { for (const e of edits) put(look, e); look.on = true; apply(); return persist((l) => { l.on = true; edits.forEach((e) => put(l, e)); }); };
  const returnLink = (from) => { const not = (e) => e.from !== from; look.edits = look.edits.filter(not); apply(); return persist((l) => { l.edits = l.edits.filter(not); }); };
  const restore = (edits) => { for (const e of edits) put(look, e); apply(); persist((l) => edits.forEach((e) => put(l, e))); };

  // ------------------------------------------------------------ the hold key

  // idle -> armed (key is down, might be a tap) -> open (page is lifted)
  let state = 'idle';
  let latched = false;
  let ticket = 0;
  let timers = [];
  let picture = null;
  let wanted = false;

  const alive = () => !!globalThis.chrome?.runtime?.id;
  const typingIn = (e) => {
    const t = e.composedPath()[0];
    if (!(t instanceof Element)) return document.designMode === 'on';
    if (t.isContentEditable || document.designMode === 'on') return true;
    if (t.tagName === 'INPUT') return !/^(button|checkbox|radio|submit|reset|range|color|file|image)$/.test(t.type);
    return /^(TEXTAREA|SELECT)$/.test(t.tagName) || !!t.closest('[role=textbox],[role=combobox],[role=searchbox]');
  };

  function arm(early) {
    state = 'armed'; wanted = false; picture = null;
    const mine = ++ticket;
    const get = async () => {
      // Our own message must not end up in the picture; give the screen a moment to drop it.
      const cleared = [GM.lens?.hideToast?.(), GM.tell('arm')].some(Boolean);
      if (cleared) await new Promise((r) => { setTimeout(r, 90); requestAnimationFrame(() => requestAnimationFrame(r)); });
      if (mine !== ticket) return;
      chrome.runtime.sendMessage({ t: 'lift', need: !GM.lens }).then((res) => {
        if (mine !== ticket) return;
        picture = res || { error: 'no-answer' };
        go();
      }, () => { if (mine === ticket) reset(); });
    };
    if (early) { wanted = true; get(); return; }
    timers = [setTimeout(get, ARM_MS), setTimeout(() => { wanted = true; go(); }, HOLD_MS)];
  }
  function go() {
    if (state !== 'armed' || !wanted || !picture || !GM.lens) return;
    state = 'open';
    const p = picture; picture = null;
    GM.lens.open(p, { latched, keyLabel: prefs.key.label, onClose: reset });
  }
  function reset() { if (state !== 'idle') GM.tell('idle'); timers.forEach(clearTimeout); timers = []; ticket++; state = 'idle'; latched = false; picture = null; }
  function release() {
    if (state === 'open') GM.lens.close();
    else if (state === 'armed') reset();
  }

  const swallow = (e) => { e.preventDefault(); e.stopImmediatePropagation(); };

  function keydown(e) {
    if (!e.isTrusted) return;
    if (!alive()) return retire();
    const isKey = e.code === prefs.key.code;
    if (state === 'open') {
      swallow(e);
      if (isKey) { if (latched && !e.repeat) release(); } else GM.lens.key(e);
      return;
    }
    if (!isKey) { if (state === 'armed' && !latched) reset(); return; }
    if (e.repeat) { if (state === 'armed') swallow(e); return; }
    if (e.altKey || e.metaKey || e.shiftKey || e.getModifierState('AltGraph')) return;
    const types = e.key.length === 1 || e.key === 'Dead' || e.key === 'Process';
    if (types && typingIn(e) && !e.ctrlKey) return;   // in a text box the key types; Ctrl makes it ours
    if (types && e.ctrlKey) swallow(e);
    if (state === 'idle') arm();
  }
  function keyup(e) {
    if (!e.isTrusted) return;
    if (e.code === prefs.key.code) { if (state === 'open') swallow(e); if (!latched) release(); } else if (state === 'open') swallow(e);
  }
  // A key that goes up while another window has focus is never reported, so losing
  // focus always counts as letting go.
  const lost = () => { if (state !== 'idle' && !latched) release(); };
  const hidden = () => { if (document.hidden && state !== 'idle') release(); };

  // While the page is lifted, the page underneath must not feel the mouse.
  const pressEvents = ['pointerdown', 'pointerup', 'mousedown', 'mouseup', 'click', 'auxclick', 'dblclick', 'contextmenu', 'dragstart', 'selectstart', 'touchstart', 'touchend'];
  const press = (e) => { if (state === 'open' && e.isTrusted) GM.lens.pointer(e); };

  addEventListener('keydown', keydown, true);
  addEventListener('keyup', keyup, true);
  addEventListener('blur', lost);
  addEventListener('pagehide', lost);
  document.addEventListener('visibilitychange', hidden);
  for (const t of pressEvents) addEventListener(t, press, { capture: true, passive: false });

  // ---------------------------------------------------------------- wiring

  const onStore = (changes, area) => {
    if (area !== 'local') return;
    // News of our own earlier writes comes late, and would bring a part back for a moment.
    const c = changes[storeKey];
    if (c && !waiting && ((c.newValue || c.oldValue)?.updated || Infinity) >= mine) { look = clean(c.newValue, host); apply(); }
    if (changes.prefs) prefs = { key: DEFAULT_KEY, ...changes.prefs.newValue };
  };
  // Sharing is rare, so its code is only brought in when someone sends or opens a link.
  async function bring(tab) {
    if (!GM.share) {
      const res = await chrome.runtime.sendMessage({ t: 'kit', need: !GM.lens, tab });
      if (!res || !GM.share) return false;
      GM.hud.useFonts(res.fonts);
    }
    return true;
  }
  const canShare = location.protocol === 'https:';
  const share = async () => { if (canShare && await bring()) GM.share.send(); };
  const arrived = () => chrome.storage.local.remove('arrive');

  const onMessage = (m, _s, reply) => {
    if (m.t === 'share') { share(); reply(true); }
    if (m.t === 'frame-key') { if (m.type === 'down') { if (state === 'idle') arm(); } else if (!latched) release(); }
    if (m.t === 'latch') { if (state === 'idle') { latched = true; arm(true); } reply(true); }
    if (m.t === 'count') reply({ host, edits: live(look, shape).length });
  };
  const onNav = () => { if (pathShape(location.pathname) !== shape) apply(); };

  chrome.storage.onChanged.addListener(onStore);
  chrome.runtime.onMessage.addListener(onMessage);
  globalThis.navigation?.addEventListener('currententrychange', onNav);
  addEventListener('popstate', onNav);
  // Some pages throw away style sheets they don't know while starting up.
  const again = () => { if (compiled.css) adopt(document, sheet); applyDeep(); };
  document.addEventListener('DOMContentLoaded', again);
  addEventListener('load', again);
  addEventListener('pageshow', again);

  chrome.storage.local.get([storeKey, 'prefs', 'arrive']).then((got) => {
    if (got.prefs) prefs = { key: DEFAULT_KEY, ...got.prefs };
    if (got[storeKey]) { look = clean(got[storeKey], host); apply(); GM.readyAt = performance.now(); }
    // Someone opened a link to a version of this site in this tab. Show it; nothing changes yet.
    const a = got.arrive;
    if (a && a.host === host && canShare && Date.now() - a.t < 30 * 60e3) bring(a.tab).then((ok) => ok && GM.share.receive(a.code)).catch(() => {});
    else if (a && Date.now() - a.t >= 30 * 60e3) arrived();
  }, () => {});

  // The extension was updated or removed under this page: step aside quietly.
  function retire() {
    removeEventListener('keydown', keydown, true);
    removeEventListener('keyup', keyup, true);
    for (const t of pressEvents) removeEventListener(t, press, true);
    globalThis.navigation?.removeEventListener('currententrychange', onNav);
    watcher?.disconnect();
  }

  GM.sentry = {
    host, openRoot, alive, settled: () => Promise.all([pinning, saving]), add, remove, clear, restore, apply, show, keep, returnLink, canShare, share, arrived,
    // Lift the page without anyone holding the key.
    lift() { if (state !== 'idle') return false; latched = true; arm(true); return true; },
    get look() { return look; },
    get shape() { return shape; },
    get keyLabel() { return prefs.key.label; },
  };
})();
