// Runs inside embedded frames only. If the hold key is pressed while a frame has
// the keyboard, the page around it would never hear about it, so pass it up.
(() => {
  if (window === window.top || !globalThis.chrome?.runtime?.id) return;
  let code = 'Backquote';
  let down = false;
  chrome.storage.local.get('prefs').then(({ prefs }) => { if (prefs?.key?.code) code = prefs.key.code; }, () => {});

  const typing = (e) => {
    const t = e.composedPath()[0];
    return t?.isContentEditable || document.designMode === 'on' ||
      /^(INPUT|TEXTAREA|SELECT)$/.test(t?.tagName || '');
  };
  const send = (type) => {
    try { chrome.runtime.sendMessage({ t: 'frame-key', type }).catch(() => {}); } catch { /* extension was reloaded */ }
  };
  addEventListener('keydown', (e) => {
    if (!e.isTrusted || e.code !== code || e.altKey || e.metaKey) return;
    if ((e.key.length === 1 || e.key === 'Dead') && typing(e) && !e.ctrlKey) return;
    if (e.repeat) { if (down) e.preventDefault(); return; }
    down = true;
    send('down');
  }, true);
  const up = () => { if (down) { down = false; send('up'); } };
  addEventListener('keyup', (e) => { if (e.code === code) up(); }, true);
  addEventListener('blur', up);
})();
