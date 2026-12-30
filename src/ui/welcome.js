// The lesson: a real page full of clutter and the real tool, one step at a time.
(() => {
  const $ = (id) => document.getElementById(id);
  const coach = document.querySelector('god-mode-coach');
  let step = 0, open = false, hidden = 0, key = GM.look.DEFAULT_KEY;

  const show = () => { if (coach.matches(':popover-open')) coach.hidePopover(); coach.showPopover(); };
  const button = (text, main, go) => { const b = document.createElement('button'); b.textContent = text; if (main) b.className = 'main'; b.onclick = go; return b; };

  function draw() {
    const words = [
      ['Hold this key', 'It’s the one under Esc. Keep it down and this messy page comes apart.'],
      ['Now throw the yellow pop-up away', 'Keep holding the key. Grab the pop-up with the mouse and flick it off, like dealing a card.'],
      ['Let go of the key', 'The page comes back together without it.'],
      ['It’s gone for good', 'Reload any site and what you threw out stays out. Try the ads here too, or go and fix a site you use every day. While you hold the key, press 1 to step back and see more of a long page, and 2 to come closer.'],
    ][step];
    if (step === 0 && key.code !== 'Backquote') words[1] = 'Keep it down and this messy page comes apart.';
    $('title').textContent = words[0];
    $('text').textContent = words[1];
    $('keys').hidden = step !== 0;
    $('keys').querySelectorAll('kbd:not(.big),br').forEach((n) => { n.style.display = key.code === 'Backquote' ? '' : 'none'; });
    $('bigkey').textContent = key.label;
    coach.querySelectorAll('.steps i').forEach((n, i) => n.classList.toggle('on', i < step || (i === step && step < 3)));
    const acts = [];
    if (step === 0) acts.push(button('Use another key', false, rekey));
    if (step === 3) {
      acts.push(button('Bring the clutter back', false, () => { GM.sentry.clear(); hidden = 0; step = 0; draw(); }));
      acts.push(button('Close this page', true, async () => { const t = await chrome.tabs.getCurrent(); chrome.tabs.remove(t.id); }));
      $('text').textContent += ` In a text box, hold Ctrl and ${key.label} together.`;
    }
    $('acts').replaceChildren(...acts);
  }

  function rekey() {
    $('title').textContent = 'Press the key you want';
    $('text').textContent = 'Pick one you can hold with one hand while the other is on the mouse.';
    $('acts').replaceChildren(); $('keys').hidden = true;
    addEventListener('keydown', async (e) => {
      e.preventDefault(); e.stopImmediatePropagation();
      const pick = GM.look.keyFrom(e);
      if (!pick) { rekey(); $('text').textContent = 'That one is needed for other things. Press another.'; return; }
      key = pick;
      const { prefs } = await chrome.storage.local.get('prefs');
      await chrome.storage.local.set({ prefs: { ...prefs, key } });
      draw();
    }, { once: true, capture: true });
  }

  GM.on = (what) => {
    if (what === 'arm') { coach.hidePopover(); return true; }          // keep the lesson out of the picture
    if (what === 'idle' && !open) show();
    if (what === 'open') { open = true; coach.classList.add('lifted'); if (step < 1) step = 1; draw(); show(); }
    if (what === 'hide') { hidden++; step = 2; draw(); }
    if (what === 'close') { open = false; coach.classList.remove('lifted'); step = hidden ? 3 : 0; draw(); show(); }
  };

  chrome.storage.local.get('prefs').then(({ prefs }) => {
    if (prefs?.key) key = prefs.key;
    GM.sentry.clear();
    draw(); show();
  });
})();
