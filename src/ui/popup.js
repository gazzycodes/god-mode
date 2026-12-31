const { hostOf, clean, keyFor, DEFAULT_KEY } = GM.look;
const $ = (id) => document.getElementById(id);
let tab = null, host = '', look = null, usable = false, key = DEFAULT_KEY;

const say = (text) => { $('state').textContent = text; };

async function start() {
  [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  let url = null;
  try { url = new URL(tab.url); } catch { /* no address yet */ }
  host = url ? hostOf(url) : '';
  const got = await chrome.storage.local.get([keyFor(host), 'prefs']);
  key = got.prefs?.key || DEFAULT_KEY;
  look = clean(got[keyFor(host)], host);
  $('key').textContent = key.label;
  $('site').textContent = /^(https?|file):/.test(url?.protocol) ? host || 'This file' : 'God Mode';
  usable = await chrome.tabs.sendMessage(tab.id, { t: 'count' }, { frameId: 0 }).then(Boolean, () => false);
  $('lift').disabled = !usable;
  render();
}

function render() {
  const n = look.edits.length;
  if (!usable) say(/^https?:/.test(tab?.url || '') ? 'Reload this page once, then try again.' : 'Chrome keeps its own pages closed to extensions. Try any website.');
  else say(n ? (look.on ? `${n} ${n === 1 ? 'change' : 'changes'} here` : 'Your changes are switched off') : 'Nothing changed here yet');
  $('mine').hidden = !n;
  $('on').checked = look.on;
  const linked = look.edits.filter((e) => e.from).length;
  $('back').hidden = !linked || linked === n; $('back').textContent = `Bring back only what the link changed (${linked})`;
  $('share').hidden = !/^https:/.test(tab?.url || '') || !usable;
  $('count').textContent = `Changed here (${n})`;
  $('list').replaceChildren(...[...look.edits].reverse().map((e) => {
    const li = document.createElement('li');
    const div = document.createElement('div');
    const b = document.createElement('b'); b.textContent = e.name;
    const s = document.createElement('span');
    s.textContent = e.op === 'place' ? 'moved or resized' : e.many ? `removed, with all like it` : `removed ${e.kind === 'part' ? '' : e.kind}`.trim();
    if (e.from) s.textContent += ', from a link';
    div.append(b, s);
    const back = document.createElement('button'); back.textContent = 'Bring back';
    back.onclick = () => { look.edits = look.edits.filter((x) => x.id !== e.id); save(); };
    li.append(div, back);
    return li;
  }));
}
async function save() {
  if (look.edits.length) await chrome.storage.local.set({ [keyFor(host)]: { ...look, updated: Date.now() } });
  else { look.on = true; await chrome.storage.local.remove(keyFor(host)); }
  render();
}

$('lift').onclick = async () => { await chrome.tabs.sendMessage(tab.id, { t: 'latch' }, { frameId: 0 }).catch(() => {}); window.close(); };
$('on').onchange = () => { look.on = $('on').checked; save(); };
$('all').onclick = () => { look.edits = []; save(); };
$('back').onclick = () => { look.edits = look.edits.filter((e) => !e.from); save(); };
$('share').onclick = async () => { await chrome.tabs.sendMessage(tab.id, { t: 'share' }, { frameId: 0 }).catch(() => {}); window.close(); };
$('guide').onclick = () => { chrome.tabs.create({ url: chrome.runtime.getURL('src/ui/welcome.html') }); window.close(); };
$('rekey').onclick = () => {
  const how = $('how');
  how.className = 'asking'; how.textContent = 'Press the key you want to hold';
  addEventListener('keydown', async (e) => {
    e.preventDefault(); e.stopPropagation();
    const pick = GM.look.keyFrom(e);
    if (pick) { key = pick; const { prefs } = await chrome.storage.local.get('prefs'); await chrome.storage.local.set({ prefs: { ...prefs, key } }); }
    how.className = ''; how.innerHTML = 'or hold <kbd id="key"></kbd> on the page'; $('key').textContent = key.label;
    if (!pick) say('That key is needed for other things. Pick another.');
  }, { once: true, capture: true });
};
start();
