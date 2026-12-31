// The jobs only a background worker can do: take the picture of the tab, load the lens
// into a page the first time it is needed, hold a site's look in place where the page
// can't wipe it, and open the lesson after install.

const LENS = ['src/lens/scan.js', 'src/lens/name.js', 'src/lens/scene.js', 'src/lens/view.js', 'src/lens/hud.js', 'src/lens/lens.js'];
const SHARE = ['src/link.js', 'src/share.js'];
const CAPTURE_GAP = 510;   // Chrome allows two pictures a second

const HOME = 'https://gazzycodes.github.io/god-mode/';

let lastCapture = 0;
let fonts = null;

const wait = (ms) => new Promise((r) => setTimeout(r, ms));

async function capture(windowId) {
  const gap = CAPTURE_GAP - (Date.now() - lastCapture);
  if (gap > 0) await wait(gap);
  lastCapture = Date.now();
  return chrome.tabs.captureVisibleTab(windowId, { format: 'jpeg', quality: 95 });
}

async function toBase64(path) {
  const bytes = new Uint8Array(await (await fetch(chrome.runtime.getURL(path))).arrayBuffer());
  let s = '';
  for (let i = 0; i < bytes.length; i += 8192) s += String.fromCharCode(...bytes.subarray(i, i + 8192));
  return btoa(s);
}
const loadFonts = () => (fonts ??= Promise.all([500, 600].map(async (w) => ({ w, data: await toBase64(`assets/saira-${w}.woff2`) }))));

const tabIsOurs = (tab) => !!tab.url?.startsWith(chrome.runtime.getURL(''));

async function lift(tab, need) {
  const inject = need && !tabIsOurs(tab)
    ? chrome.scripting.executeScript({ target: { tabId: tab.id, frameIds: [0] }, files: LENS }) : null;
  const [url, fontData] = await Promise.all([capture(tab.windowId), need ? loadFonts() : null, inject]);
  return { url, fonts: fontData };
}

chrome.runtime.onMessage.addListener((m, sender, reply) => {
  if (sender.id !== chrome.runtime.id || !sender.tab) return;
  if (m.t === 'lift') {
    lift(sender.tab, m.need).then(reply, (e) => reply({ error: String(e?.message || e) }));
    return true;
  }
  if (m.t === 'kit') {
    const tab = sender.tab;
    // A link is only shown in the tab it was opened in.
    if (sender.frameId !== 0 || tabIsOurs(tab) || (m.tab && m.tab !== tab.id)) { reply(false); return; }
    Promise.all([m.need ? loadFonts() : null, chrome.scripting.executeScript({ target: { tabId: tab.id, frameIds: [0] }, files: m.need ? [...LENS, ...SHARE] : SHARE })])
      .then(([f]) => reply({ fonts: f }), () => reply(false));
    return true;
  }
  if (m.t === 'css') {
    if (sender.frameId !== 0 || tabIsOurs(sender.tab)) { reply(false); return; }
    const where = { target: { tabId: sender.tab.id, documentIds: [sender.documentId] }, origin: 'USER' };
    (async () => {
      if (m.add) await chrome.scripting.insertCSS({ ...where, css: m.add });
      if (m.drop) await chrome.scripting.removeCSS({ ...where, css: m.drop });
    })().then(() => reply(true), () => reply(false));
    return true;
  }
  if (m.t === 'frame-key') chrome.tabs.sendMessage(sender.tab.id, m, { frameId: 0 }).catch(() => {});
});

// Tabs that were already open don't get content scripts by themselves, so without
// this the key would do nothing until every tab is reloaded.
async function wakeOpenTabs() {
  for (const tab of await chrome.tabs.query({ url: ['http://*/*', 'https://*/*', 'file://*/*'] })) {
    if (tab.discarded) continue;
    chrome.scripting.executeScript({ target: { tabId: tab.id }, files: ['src/look.js', 'src/sentry.js'] }).catch(() => {});
    chrome.scripting.executeScript({ target: { tabId: tab.id, allFrames: true }, files: ['src/relay.js'] }).catch(() => {});
    // Someone who installed God Mode because of a link still has the link's page open.
    if (tab.url?.startsWith(HOME)) chrome.scripting.executeScript({ target: { tabId: tab.id }, files: ['src/door.js'] }).catch(() => {});
  }
}

chrome.runtime.onInstalled.addListener(async ({ reason }) => {
  // Someone who came for a friend's link wants to see that first; the lesson waits behind it.
  const [link] = reason === 'install' ? (await chrome.tabs.query({ url: `${HOME}*` })).filter((t) => t.url.includes('#1.')) : [];
  wakeOpenTabs();
  if (reason === 'install') chrome.tabs.create({ url: chrome.runtime.getURL('src/ui/welcome.html'), active: !link });
  if (link) { chrome.tabs.update(link.id, { active: true }); chrome.windows.update(link.windowId, { focused: true }).catch(() => {}); }
});
