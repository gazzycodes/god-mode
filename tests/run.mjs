// Plays with the extension the way a person would, in a real Chrome, on pages that copy
// the things that usually break tools like this.   node tests/run.mjs [name ...]
import { start, inside, hold, letGo, opened, closed, fling, spot, sleep } from './rig.mjs';

const only = process.argv.slice(2);
const results = [];
const tests = {};
const URLS = { tube: 'https://www.youtube.com', news: 'https://news.test', churn: 'https://churn.test', shadow: 'https://shadow.test', strict: 'https://strict.test', dialog: 'https://dialog.test', frame: 'https://frame.test', long: 'https://long.test' };
const CSP = { 'content-security-policy': "default-src 'none'; style-src 'none'; img-src 'none'; script-src 'none'; require-trusted-types-for 'script'; trusted-types 'none'; frame-ancestors 'none'" };
const routes = { 'www.youtube.com': 'tube.html', 'news.test': 'news.html', 'churn.test': 'churn.html', 'shadow.test': 'shadow.html', 'strict.test': { file: 'strict.html', headers: CSP }, 'dialog.test': 'dialog.html', 'frame.test': 'frame.html', 'embed.test': 'inner.html', 'long.test': 'long.html' };
const SIZE = { width: 1180, height: 720 };

const ok = (t, name, pass, note = '') => { results.push({ t, name, pass: !!pass }); console.log(`${pass ? '  ok  ' : ' FAIL '} ${t}: ${name}${note !== '' ? `  [${typeof note === 'string' ? note : JSON.stringify(note)}]` : ''}`); };
const visible = (page, sel) => page.evaluate((s) => { const e = document.querySelector(s); return !!e && e.getClientRects().length > 0 && getComputedStyle(e).visibility !== 'hidden'; }, sel);
const edits = (page) => inside(page, () => GM.sentry.look.edits);

async function visit(rig, url) {
  const page = await rig.ctx.newPage();
  page.errors = [];
  page.on('pageerror', (e) => page.errors.push(e.message));
  page.on('console', (m) => { if (/God Mode|WebGL|shader/i.test(m.text())) page.errors.push(m.text()); });
  await page.goto(url);
  await sleep(250);
  return page;
}
async function lift(page) {
  await hold(page);
  const up = await opened(page);
  if (up) { await inside(page, () => { GM.quality = 0.4; if (GM.lens.scene) GM.lens.scene.quality = 0.4; }); await sleep(900); }
  return up;
}
async function land(page) { await letGo(page); const r = await closed(page); await sleep(120); return r; }
async function throwPart(page, match, big = 0) {
  const at = await spot(page, match);
  if (!at) return false;
  await page.mouse.move(at.x, at.y); await sleep(160);
  for (let i = 0; i < big; i++) { await page.mouse.wheel(0, -120); await sleep(320); }
  const n = (await edits(page)).length;
  await fling(page, at, { x: at.x + (at.x > 600 ? -330 : 330), y: at.y - 60 });
  await sleep(500);
  return (await edits(page)).length > n;
}

tests.tube = async (rig, t) => {
  const p = await visit(rig, URLS.tube);
  ok(t, 'nothing is added to the page while idle', await p.evaluate(() => !document.querySelector('god-mode-hud,god-mode-toast') && document.adoptedStyleSheets.length === 0));
  await p.evaluate(() => scrollTo(0, 420)); await sleep(150);
  ok(t, 'lifts', await lift(p));
  const shelf = '(p) => p.els.some((e) => e.localName === "ytd-rich-section-renderer")';
  await p.mouse.wheel(0, 0);
  ok(t, 'the Shorts shelf is a part of its own', !!(await spot(p, shelf)));
  // aim at its heading, which belongs to the shelf
  const at = await inside(p, () => { const n = GM.lens.state.nodes.find((x) => x.part?.els.some((e) => e.localName === 'ytd-rich-section-renderer')); const c = GM.lens.scene.project(n.x + n.w * 0.6, n.y + 24, n.z); return { x: c.x, y: c.y }; });
  await p.mouse.move(at.x, at.y); await sleep(250);
  ok(t, 'pointing at it names it "Shorts"', await inside(p, () => GM.lens.state.over && GM.name.describe(GM.lens.state.over.part).name) === 'Shorts');
  await fling(p, at, { x: at.x - 320, y: at.y - 90 }); await sleep(700);
  const e = await edits(p);
  ok(t, 'throwing it makes one change, matched by where its links go', e.length === 1 && /shorts/.test(e[0].at.sel), e[0]?.at.sel);
  ok(t, 'letting go lands', await land(p));
  ok(t, 'the shelf is gone', !(await visible(p, '[is-shorts]')));
  ok(t, 'normal videos are still there', (await p.evaluate(() => [...document.querySelectorAll('ytd-rich-item-renderer')].filter((x) => x.getClientRects().length).length)) >= 15);
  ok(t, 'the page never felt a click', !(await p.evaluate(() => window.__clicked)));
  for (let i = 0; i < 6; i++) { await p.evaluate(() => scrollTo(0, 1e6)); await sleep(120); }
  const later = await p.evaluate(() => { const v = (e) => e.getClientRects().length > 0; const s = [...document.querySelectorAll('ytd-rich-section-renderer')]; return s.map((x) => [x.querySelector('#title').textContent, v(x)]); });
  ok(t, 'a second Shorts shelf that loads later is gone too, other shelves stay', later.length === 3 && later.every(([n, v]) => v === (n !== 'Shorts')), later);
  await p.evaluate(() => { history.pushState({}, '', '/watch?v=1'); dispatchEvent(new PopStateEvent('popstate')); }); await sleep(200);
  await p.evaluate(() => { history.pushState({}, '', '/'); dispatchEvent(new PopStateEvent('popstate')); scrollTo(0, 0); }); await sleep(200);
  ok(t, 'still gone after moving around inside the site', !(await visible(p, '[is-shorts]')));
  await p.reload(); await sleep(300);
  ok(t, 'still gone after a reload', !(await visible(p, '[is-shorts]')));
  // one video only
  await lift(p);
  const count = () => p.evaluate(() => [...document.querySelectorAll('ytd-rich-grid-renderer > #contents > ytd-rich-item-renderer')].filter((x) => x.getClientRects().length).length);
  const before = await count();
  ok(t, 'throwing one video removes one video', await throwPart(p, '(p) => p.repeated && p.els[0].localName === "ytd-rich-item-renderer"') && (await count()) === before - 1, [before, await count()]);
  await p.keyboard.press('KeyZ'); await sleep(900);
  ok(t, 'Z brings it back', (await count()) === before && (await edits(p)).length === 1);
  await land(p);
  await p.mouse.move(5, 5);
  // the watch page
  await p.goto(`${URLS.tube}/watch?v=abc`); await sleep(500);
  await lift(p);
  ok(t, 'the playing video stays alive while lifted', await inside(p, async () => { const v = GM.lens.state.videos[0]; return !!v && v.mode === 2 && !v.video.paused; }));
  const rel = await inside(p, () => { const n = GM.lens.state.nodes.find((x) => x.part?.repeated && x.part.els[0].localName === 'yt-lockup-view-model'); const c = GM.lens.scene.project(n.x + n.w / 2, n.y + n.h / 2, n.z); return { x: c.x, y: c.y }; });
  await p.mouse.move(rel.x, rel.y); await sleep(200); await p.mouse.wheel(0, -120); await sleep(350);
  const what = await inside(p, () => GM.lens.state.over?.part.els.map((e) => e.id || e.localName));
  await fling(p, rel, { x: rel.x - 350, y: rel.y }); await sleep(500); await land(p);
  ok(t, 'scrolling up takes the whole list of suggestions', !(await visible(p, 'yt-lockup-view-model')) && (await visible(p, 'video')), what);
  await p.goto(`${URLS.tube}/`); await sleep(300);
  ok(t, 'and the home page is not hurt by it', (await count()) >= 15);
  ok(t, 'no errors', p.errors.length === 0, p.errors);
  await p.close();
};

tests.news = async (rig, t) => {
  const p = await visit(rig, URLS.news);
  await lift(p);
  ok(t, 'throws the pop-up', await throwPart(p, '(p) => p.els.some((e) => e.getAttribute("role") === "dialog")'));
  await land(p);
  ok(t, 'the dimming sheet goes with it', !(await visible(p, '#gate-83121')), (await edits(p))[0].at);
  await p.mouse.move(400, 300); await p.mouse.wheel(0, 500); await sleep(250);
  ok(t, 'the page scrolls again', (await p.evaluate(() => scrollY)) > 100);
  await p.evaluate(() => scrollTo(0, 0));
  await lift(p);
  ok(t, 'throws the cookie bar', await throwPart(p, '(p) => p.els.some((e) => e.getAttribute("aria-label") === "Cookie banner")'));
  await sleep(200);
  ok(t, 'throws the floating video', await throwPart(p, '(p) => p.els.some((e) => e.dataset.component === "sticky-player")'));
  await sleep(200);
  ok(t, 'throws an ad frame', await throwPart(p, '(p) => p.els.some((e) => e.tagName === "IFRAME")'));
  await land(p);
  const e = await edits(p);
  ok(t, 'no random build names or numbers in what is remembered', e.every((x) => !/css-|8312|_0__/.test(x.at.sel) || /\^=/.test(x.at.sel)), e.map((x) => x.at.sel));
  await p.reload(); await sleep(300);
  ok(t, 'all four stay gone after a reload', !(await visible(p, '#gate-83121')) && !(await visible(p, '[aria-label="Cookie banner"]')) && !(await visible(p, '[data-component]')) && !(await visible(p, 'aside iframe')));
  ok(t, 'stories and the sign-up box are untouched', (await p.evaluate(() => [...document.querySelectorAll('article')].every((a) => a.getClientRects().length))) && (await visible(p, 'aside section')));
  ok(t, 'no errors', p.errors.length === 0, p.errors);
  await p.close();
};

tests.churn = async (rig, t) => {
  const p = await visit(rig, URLS.churn);
  await lift(p);
  ok(t, 'throws a part of a page that rebuilds itself all the time', await throwPart(p, '(p) => p.els.some((e) => e.dataset.testid === "upgrade-promo")'));
  await land(p); await sleep(700);
  ok(t, 'it stays gone through every rebuild', !(await visible(p, '[data-testid=upgrade-promo]')), (await edits(p))[0]?.at.sel);
  ok(t, 'the rest is there', await visible(p, '[data-testid=tile-orders]'));
  const got = await p.evaluate(() => __got);
  ok(t, 'the page heard no mouse and no key beyond the first press', got.filter((x) => !/^key(down|up)`$/.test(x)).length === 0 && got.filter((x) => x === 'keydown`').length <= 1, got);
  await p.keyboard.press('Backquote', { delay: 40 }); await sleep(400);
  ok(t, 'a quick tap belongs to the page', !(await inside(p, () => !!GM.lens?.state)) && (await p.evaluate(() => __got.at(-1))) === 'keyup`');
  await p.close();
};

tests.shadow = async (rig, t) => {
  const p = await visit(rig, URLS.shadow);
  await lift(p);
  ok(t, 'finds parts inside shadow roots', (await inside(p, () => GM.lens.state.nodes.length)) >= 8);
  ok(t, 'throws a part from a closed shadow root', await throwPart(p, '(p) => p.els.some((e) => e.className === "promo")'));
  await land(p);
  const seen = () => p.evaluate(() => { const s = document.querySelector('x-app').shadowRoot.querySelector('x-side'); return [s.peek('.promo').getClientRects().length, s.peek('.tips').getClientRects().length]; });
  ok(t, 'it is gone, its neighbour is not', JSON.stringify(await seen()) === '[0,1]', (await edits(p))[0]?.at);
  await p.reload(); await sleep(500);
  ok(t, 'it stays gone after a reload', JSON.stringify(await seen()) === '[0,1]');
  await lift(p);
  ok(t, 'throws a card', await throwPart(p, '(p) => p.els.some((e) => e.localName === "x-card" && e.getAttribute("t") === "Second")'));
  await land(p);
  const cards = await p.evaluate(() => [...document.querySelector('x-app').shadowRoot.querySelectorAll('x-card')].map((c) => c.getClientRects().length));
  ok(t, 'only that card is gone', JSON.stringify(cards) === '[1,0,1]', cards);
  await p.close();
};

tests.strict = async (rig, t) => {
  const p = await visit(rig, URLS.strict);
  ok(t, 'lifts a page with the strictest security rules', await lift(p));
  ok(t, 'throws a part', await throwPart(p, '(p) => p.els.some((e) => e.id === "promo")'));
  ok(t, 'the words on screen are drawn', await inside(p, () => GM.lens.hud.el.site.textContent) === 'strict.test');
  await land(p);
  ok(t, 'gone, and the message shows', !(await visible(p, '#promo')) && (await visible(p, '#keep')) && (await p.evaluate(() => !!document.querySelector('god-mode-toast'))));
  await p.reload(); await sleep(300);
  ok(t, 'stays gone', !(await visible(p, '#promo')));
  await p.click('#box');
  await p.keyboard.down('Backquote'); await sleep(500); await p.keyboard.up('Backquote');
  ok(t, 'in a text box the key just types', (await p.inputValue('#box')).startsWith('`') && !(await inside(p, () => !!GM.lens?.state)), await p.inputValue('#box'));
  await p.fill('#box', '');
  await p.keyboard.down('Control'); await p.keyboard.down('Backquote');
  const up = await opened(p); await p.keyboard.up('Backquote'); await p.keyboard.up('Control');
  ok(t, 'with Ctrl it lifts from a text box and types nothing', up && (await closed(p)) && (await p.inputValue('#box')) === '');
  await p.click('#rich'); await p.keyboard.press('Backquote');
  ok(t, 'rich text editors get the character', (await p.textContent('#rich')).includes('`'));
  ok(t, 'no errors', p.errors.length === 0, p.errors);
  await p.close();
};

tests.dialog = async (rig, t) => {
  const p = await visit(rig, URLS.dialog);
  await lift(p);
  ok(t, 'throws a real modal dialog', await throwPart(p, '(p) => p.els.some((e) => e.tagName === "DIALOG")'));
  await land(p);
  await p.click('#b', { timeout: 2000 }).catch(() => {});
  ok(t, 'the page behind it can be used', (await p.evaluate(() => window.__b)) === 1);
  await p.reload(); await sleep(500);
  await p.click('#b', { timeout: 2000 }).catch(() => {});
  ok(t, 'and after a reload', (await p.evaluate(() => window.__b)) === 1);
  await p.close();
};

tests.frame = async (rig, t) => {
  const p = await visit(rig, URLS.frame);
  await p.frameLocator('#embed').locator('#t').click();
  await hold(p);
  ok(t, 'the key works while an embedded frame has the keyboard', await opened(p));
  await letGo(p);
  ok(t, 'and letting go there lands', await closed(p));
  await p.frameLocator('#embed').locator('#i').click(); await p.keyboard.type('a`b');
  ok(t, 'typing inside the frame is left alone', (await p.frameLocator('#embed').locator('#i').inputValue()) === 'a`b');
  await p.close();
};

tests.stuck = async (rig, t) => {
  const p = await visit(rig, URLS.churn);
  await lift(p);
  // A test Chrome never really hides a tab, so say it did.
  await inside(p, () => { Object.defineProperty(document, 'hidden', { configurable: true, get: () => true }); document.dispatchEvent(new Event('visibilitychange')); delete document.hidden; }); await sleep(900);
  ok(t, 'switching tabs while holding puts the page back', !(await inside(p, () => !!GM.lens.state)));
  await letGo(p); await sleep(200);
  await lift(p);
  await inside(p, () => dispatchEvent(new Event('blur')));
  ok(t, 'losing the window puts the page back', await closed(p));
  await letGo(p); await sleep(600);
  await lift(p); await p.keyboard.press('Escape');
  ok(t, 'Esc puts the page back', await closed(p));
  await letGo(p);
  ok(t, 'nothing is left on the page', await p.evaluate(() => !document.querySelector('god-mode-hud')));
  let fine = 0;
  for (let i = 0; i < 5; i++) { await hold(p); await sleep(60 + i * 70); await letGo(p); await sleep(90); }
  await sleep(900);
  ok(t, 'nervous tapping leaves nothing behind', await inside(p, () => !GM.lens.state && !document.querySelector('god-mode-hud')));
  for (let i = 0; i < 3; i++) { await hold(p); if (await opened(p)) fine++; await letGo(p); await closed(p); }
  ok(t, 'three quick holds in a row all work', fine === 3, fine);
  await lift(p);
  const before = (await edits(p)).length;
  const at = await spot(p, '(p) => p.els.some((e) => e.dataset.testid === "tile-errors")');
  await p.mouse.move(at.x, at.y); await p.mouse.down(); await p.mouse.move(at.x + 60, at.y + 10, { steps: 3 });
  await letGo(p); await closed(p); await p.mouse.up();
  ok(t, 'letting go of the key mid-drag changes nothing', (await edits(p)).length === before);
  await p.close();
};

tests.place = async (rig, t) => {
  const p = await visit(rig, URLS.churn);
  await lift(p);
  const m = '(p) => p.els.some((e) => e.dataset.testid === "tile-orders")';
  const at = await spot(p, m);
  const box = () => p.evaluate(() => { const r = document.querySelector('[data-testid=tile-orders]').getBoundingClientRect(); return [r.x, r.y, r.width].map(Math.round); });
  const was = await box();
  await p.mouse.move(at.x, at.y); await sleep(150); await p.mouse.down();
  await p.mouse.move(at.x + 70, at.y + 90, { steps: 4 }); await sleep(260); await p.mouse.move(at.x + 80, at.y + 100); await sleep(260); await p.mouse.up(); await sleep(400);
  const now = await box();
  ok(t, 'setting a part down moves it', now[0] > was[0] + 60 && now[1] > was[1] + 70, [was, now]);
  const again = await spot(p, m);
  await p.mouse.move(again.x, again.y); await sleep(200); await p.mouse.down(); await p.mouse.up(); await sleep(700);
  const grip = await inside(p, () => { const r = GM.lens.hud.el.grip.getBoundingClientRect(); return r.width ? { x: r.x + r.width / 2, y: r.y + r.height / 2 } : null; });
  ok(t, 'clicking shows the buttons and the resize handle', !!grip && await inside(p, () => GM.lens.hud.el.tag.classList.contains('pinned') && GM.lens.hud.el.acts.querySelectorAll('button').length >= 3));
  if (grip) { await p.mouse.move(grip.x, grip.y); await p.mouse.down(); await p.mouse.move(grip.x + 60, grip.y + 45, { steps: 4 }); await sleep(300); await p.mouse.up(); await sleep(400); }
  const big = await box();
  ok(t, 'the handle resizes it', big[2] > now[2] * 1.15, [now, big]);
  await land(p); await p.reload(); await sleep(400);
  const kept = await box();
  ok(t, 'place and size are kept', Math.abs(kept[0] - big[0]) < 3 && Math.abs(kept[2] - big[2]) < 3, kept);
  await lift(p); await p.keyboard.press('KeyZ'); await sleep(200);
  const btn = await inside(p, () => { const b = [...GM.lens.hud.el.tr.querySelectorAll('button')].find((x) => x.dataset.act === 'clear'); const r = b.getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2 }; });
  await p.mouse.click(btn.x, btn.y); await sleep(500);
  ok(t, '"Bring everything back" does', (await edits(p)).length === 0 && JSON.stringify(await box()) === JSON.stringify(was));
  await p.keyboard.press('KeyZ'); await sleep(400);
  ok(t, 'and that can be undone too', (await edits(p)).length === 1);
  await land(p); await p.close();
};

tests.group = async (rig, t) => {
  const p = await visit(rig, URLS.tube);
  await lift(p);
  await throwPart(p, '(p) => p.repeated && p.els[0].localName === "ytd-rich-item-renderer"');
  ok(t, 'offers to remove all like it', await inside(p, () => GM.lens.hud.el.note.textContent.includes('Remove all')), await inside(p, () => GM.lens.hud.el.note.textContent));
  await p.keyboard.press('KeyA'); await sleep(900);
  await land(p);
  const left = await p.evaluate(() => { const v = (s) => [...document.querySelectorAll(s)].filter((x) => x.getClientRects().length).length; return [v('ytd-rich-grid-renderer > #contents > ytd-rich-item-renderer'), v('ytm-shorts-lockup-view-model')]; });
  ok(t, 'removes all videos and leaves Shorts alone', left[0] === 0 && left[1] > 0, [left, (await edits(p)).map((e) => e.at.sel)]);
  // the message after landing
  const toast = await inside(p, () => !!document.querySelector('god-mode-toast'));
  ok(t, 'a message with Undo stays after landing', toast);
  await p.close();
};

tests.popup = async (rig, t) => {
  const p = await visit(rig, URLS.strict);
  await lift(p); await throwPart(p, '(p) => p.els.some((e) => e.id === "promo")'); await land(p);
  // the real popup can't be opened from a test, so open its page and point it at the tab
  const tabId = await rig.sw.evaluate(async () => (await chrome.tabs.query({ url: 'https://strict.test/*' }))[0].id);
  const q = await rig.ctx.newPage();
  await q.addInitScript((id) => { const real = chrome.tabs.query.bind(chrome.tabs); chrome.tabs.query = async (o) => (o.active ? [await chrome.tabs.get(id)] : real(o)); window.close = () => { window.__closed = true; }; }, tabId);
  await q.setViewportSize({ width: 324, height: 560 });
  await q.goto(`chrome-extension://${rig.id}/src/ui/popup.html`); await sleep(300);
  ok(t, 'lists the change', (await q.textContent('#list')).includes('Promo block'), await q.textContent('#state'));
  await q.screenshot({ path: '/tmp/popup.png' });
  await q.click('.switch'); await sleep(200);
  ok(t, 'the switch turns changes off', await visible(p, '#promo'));
  await q.click('.switch'); await sleep(200);
  ok(t, 'and on again', !(await visible(p, '#promo')));
  await q.click('#list button'); await sleep(200);
  ok(t, '"Bring back" brings one part back', (await visible(p, '#promo')) && (await q.isHidden('#mine')));
  await q.click('#rekey'); await q.keyboard.press('F2'); await sleep(200);
  ok(t, 'the key can be changed', (await q.textContent('#key')) === 'F2');
  await p.bringToFront(); await p.keyboard.down('F2');
  ok(t, 'and the new key works in open tabs', await opened(p)); await p.keyboard.up('F2'); await closed(p); await sleep(500);
  await rig.sw.evaluate(() => chrome.storage.local.remove('prefs'));
  await q.evaluate(() => document.getElementById('lift').click()); await p.bringToFront();
  ok(t, 'the toolbar button lifts without holding anything', await opened(p));
  await sleep(300);
  ok(t, 'and shows a Done button', await inside(p, () => GM.lens.hud.el.tr.textContent.includes('Done')));
  await p.keyboard.press('Escape'); ok(t, 'Esc ends it', await closed(p));
  await p.close(); await q.close();
};

tests.long = async (rig, t) => {
  const p = await visit(rig, URLS.long);
  await p.evaluate(() => scrollTo(0, 300000)); await sleep(200);
  ok(t, 'lifts in the middle of twelve thousand rows', await lift(p));
  const o = await inside(p, () => GM.perf.opens.at(-1));
  ok(t, 'reading the page takes under 120 ms', o.scan < 120, `${Math.round(o.scan)} ms, ${o.parts} parts`);
  const y = await p.evaluate(() => scrollY);
  await land(p);
  ok(t, 'the page is where it was', y === await p.evaluate(() => scrollY));
  await p.close();
};

tests.update = async (rig, t) => {
  const p = await visit(rig, URLS.strict);
  await lift(p); await land(p);
  await rig.sw.evaluate(() => setTimeout(() => chrome.runtime.reload(), 50)).catch(() => {});
  await sleep(2500);
  p._gm = null;
  await hold(p); await sleep(200);
  ok(t, 'after an update, tabs that were already open still work', await opened(p));
  await letGo(p); await sleep(700);
  ok(t, 'and land cleanly, with one copy of everything', await p.evaluate(() => !document.querySelector('god-mode-hud')));
  await p.close();
};

tests.calm = async (rig, t) => {
  const p = await visit(rig, URLS.news);
  await p.emulateMedia({ reducedMotion: 'reduce' });
  await lift(p); await sleep(400);
  ok(t, 'people who asked for less motion get no tilt', await inside(p, () => GM.lens.scene.cam.rx === 0 && GM.lens.scene.cam.ry === 0 && GM.lens.state.calm));
  ok(t, 'removing still works', await throwPart(p, '(p) => p.els.some((e) => e.getAttribute("role") === "dialog")'));
  ok(t, 'without the shattering', await inside(p, () => GM.lens.scene.shards.size === 0));
  await land(p); await p.close();
};

tests.shapes = async (rig, t) => {
  for (const [w, h, dir] of [[420, 640, 'ltr'], [1180, 720, 'rtl'], [1900, 1000, 'ltr']]) {
    const p = await visit(rig, URLS.long);
    await p.setViewportSize({ width: w, height: h }); await p.evaluate((d) => { document.documentElement.dir = d; }, dir); await sleep(200);
    ok(t, `lifts at ${w} x ${h}, ${dir}`, await lift(p));
    const at = await spot(p, '(p) => p.els.some((e) => e.id === "row-3")');
    await p.mouse.move(at.x, at.y); await sleep(250);
    ok(t, 'points at the right row', await inside(p, () => GM.lens.state.over?.part.els.some((e) => e.id === 'row-3')));
    ok(t, 'no button or label falls off the screen', await inside(p, () => { const out = []; for (const s of ['tag', 'hints', 'site']) { const r = GM.lens.hud.el[s].getBoundingClientRect(); if (r.left < 0 || r.right > innerWidth || r.top < 0 || r.bottom > innerHeight) out.push(s); } return out.join() || 'fine'; }) === 'fine');
    await land(p);
    await p.close();
  }
};

const names = (only.length ? only : Object.keys(tests)).filter((n) => tests[n]);
const queue = [...names];
async function worker() {
  while (queue.length) {
    const n = queue.shift();
    const rig = await start({ ...SIZE, routes });
    try { await tests[n](rig, n); } catch (e) { ok(n, `stopped: ${e.message.split('\n')[0]}`, false); }
    await rig.stop();
  }
}
await Promise.all(Array.from({ length: Number(process.env.JOBS || 2) }, worker));
const bad = results.filter((r) => !r.pass);
console.log(`\n${results.length - bad.length} of ${results.length} passed`);
process.exit(bad.length ? 1 : 0);
