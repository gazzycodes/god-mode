// The page for people who opened a friend's link and don't have God Mode. With God Mode
// installed this page is never seen: src/door.js takes over first.
(async () => {
  const $ = (id) => document.getElementById(id);
  const phone = navigator.userAgentData?.mobile ?? /Android|iPhone|iPad|Mobile/i.test(navigator.userAgent);
  $('phone').hidden = !phone; $('computer').hidden = phone;
  const copy = (button, text) => { button.onclick = async () => { const was = button.textContent; try { await navigator.clipboard.writeText(text()); button.textContent = 'Copied'; } catch { button.textContent = 'Copy it from the address bar'; } setTimeout(() => { button.textContent = was; }, 2200); }; };
  copy($('copy'), () => 'chrome://extensions'); copy($('send'), () => location.href);
  if (matchMedia('(prefers-reduced-motion: reduce)').matches) { $('film').autoplay = false; $('film').pause(); $('film').controls = true; }
  addEventListener('hashchange', () => location.reload());

  if (!location.hash) return;
  const got = await GM.link.unpack(location.hash);
  if (!got) {
    $('title').textContent = 'This link was cut off on the way';
    $('text').textContent = 'Ask for it once more. Here is what it’s about in the meantime: hold one key and any website lifts apart, so you can throw out what you don’t want.';
    return;
  }
  const site = document.createElement('em'); site.textContent = got.host;
  $('title').replaceChildren('Someone sent you their own version of ', site);
  $('text').textContent = `It ${GM.link.sum(got.edits)}. With God Mode you see each change on the page first, and choose.`;
  $('get').textContent = 'Get God Mode to see it';
  $('then').textContent = 'Keep this page open. It carries on by itself once God Mode is in.';
  const a = $('plain'); a.hidden = false; a.href = GM.link.address(got); a.rel = 'noreferrer'; a.textContent = `Open ${got.host} the way it normally is`;
})();
