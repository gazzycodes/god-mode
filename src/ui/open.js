// Where a link lands for someone who has God Mode: which site it is for, what it does in
// numbers, and a button. The site itself is only opened when they press it.
const $ = (id) => document.getElementById(id);
(async () => {
  const got = await GM.link.unpack(location.hash);
  const leave = async () => { const t = await chrome.tabs.getCurrent(); chrome.tabs.remove(t.id); };
  $('no').onclick = leave;
  if (!got) {
    $('title').textContent = 'This link doesn’t work';
    $('text').textContent = 'It may have been cut off on the way. Ask for it once more.';
    $('go').remove(); $('no').textContent = 'Close'; $('fine').remove();
    return;
  }
  $('site').textContent = got.host;
  $('text').textContent = `It ${GM.link.sum(got.edits)}.`;
  $('go').textContent = `Open ${got.host}`;
  $('go').onclick = async () => {
    const tab = await chrome.tabs.getCurrent();
    await chrome.storage.local.set({ arrive: { host: got.host, code: location.hash.slice(1), tab: tab.id, t: Date.now() } });
    location.href = GM.link.address(got);
  };
})();
addEventListener('hashchange', () => location.reload());
