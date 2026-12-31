// Runs only on the page that God Mode links lead to. People who have God Mode don't need
// that page: the same link opens inside the extension, which works even when offline.
(() => {
  const open = () => { if (/^#1\.[\w-]+$/.test(location.hash)) location.replace(chrome.runtime.getURL('src/ui/open.html') + location.hash); };
  if (!globalThis.chrome?.runtime?.id) return;
  open();
  addEventListener('hashchange', open);
})();
