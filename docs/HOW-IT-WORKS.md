# How it works

## The pieces

| File | Where it runs | What it does |
| --- | --- | --- |
| `src/look.js` | everywhere | The saved format for a site's changes (a "look"), and turning it into CSS |
| `src/sentry.js` | every page, always | Puts a site's look back before the page paints; notices the hold key. Small on purpose |
| `src/relay.js` | embedded frames | Passes the hold key up when a frame has the keyboard |
| `src/background.js` | service worker | Takes the picture of the tab, loads the lens the first time it is needed |
| `src/lens/scan.js` | on first hold | Turns thousands of elements into a few dozen parts a person would recognise |
| `src/lens/name.js` | on first hold | What to call a part, and how to find it again tomorrow |
| `src/lens/scene.js` | on first hold | WebGL: panels, glass, struts, shatter |
| `src/lens/view.js` | on first hold | How far to stand back so everything fits, and keeping parts off each other's words |
| `src/lens/hud.js` | on first hold | The words and buttons on top |
| `src/lens/lens.js` | on first hold | Motion, gestures, making and undoing changes |
| `src/link.js` | when sharing | A look packed into a link, and back. `docs/link.js` is the same file |
| `src/share.js` | when sharing | The two cards: what goes into your link, and what someone else's would do here |
| `src/door.js` | only on our own page for links | Hands a link over to the extension |
| `docs/` | the public page for links | What people without God Mode see |

## The page is never taken apart

Lifting works on a picture of the tab, drawn in a canvas above the page. The real page keeps running underneath, untouched, so letting go can't break it: the canvas is simply removed. This also means video, canvas drawings, embedded frames and shadow DOM all lift like anything else.

An "owner map" the size of the page records which part each pixel belongs to. Each panel draws only its own pixels, and shows glass where a child was lifted out of it.

## Fitting, zooming, moving around

All lifted panels stay parallel to the page, so seen from the camera each one is the page made a little bigger around one point. `view.js` uses that to answer its questions with plain rectangles:

- `fit()` finds the largest size at which every part stays inside the window and clear of the bars, for the four most extreme tilts. In between, the camera slides between those four positions.
- `untangle()` looks for lifted parts that would lie over words that were readable before. Those are held over their own place, and lowered if that isn't enough. Everything else drifts freely, which is what makes it look deep.

Zooming out shows page that was never on screen, so there is no picture of it. `sketch()` in `lens.js` draws those parts from what the browser already has loaded: words, pictures, colours. Pictures the browser won't let a script read are laid over the panel as elements instead. If you move far from where the page really is, the page scrolls along, so pages that load more as you scroll keep doing so.

## What stays

A look is plain data, version 1, one per site, in `chrome.storage.local` under `look:<host>`. The full shape is at the top of `src/look.js`. `clean()` treats anything it reads as untrusted.

Changes are applied as CSS and nothing else. The browser re-applies them by itself when a page rebuilds, so no code watches the page. Two exceptions, only on sites that need them: parts inside shadow roots, and modal dialogs, which have to be closed as well as hidden.

## Finding a part again

`name.js` ranks every handle an element offers: ids, test ids, custom element names, labels, human-looking class names. Scrambled build-tool names are ignored. If several things match, it looks for what is different inside: a shelf whose links all go to `/shorts/`, a card whose link has this one video id. Counting positions is the last resort, and those rules only apply to pages of the same shape.

## Links

`https://gazzycodes.github.io/god-mode/#1.<data>`, where the data is the changes as JSON, deflated and base64url encoded; three changes take about 220 characters. It sits after the `#`, so no server ever sees it.

With God Mode installed, `door.js` swaps the page for `src/ui/open.html` in the extension itself. "Open" leaves a note in storage for that one tab and goes to the site, where `sentry.js` finds the note and brings in `share.js`. The note is dropped after 30 minutes, or once the person has decided.

`unpack()` lets through public https sites only, and only three kinds of thing per change: a selector the browser itself has parsed, numbers within limits, and a colour. Everything goes through `clean()` again before it is used. What the card says about a part comes from the page it is on, never from the link.

Another person's page is not yours, so each part is judged where it lands. Off until they switch it on: sign-in and payment forms, warnings, most of the page at once, and parts found by position that look different there. Moves are scaled to the width of what the part sits in, and kept inside the window.

Sending has its own check, `reason()`: labels, ids, links and page addresses with words a site's builder would not have written are left out until you say otherwise.

## Nothing runs when the key is up

No timers, no animation loop, no observers (apart from the two exceptions above). While lifted, drawing stops as soon as everything is still. The graphics memory is given back 25 seconds after the last hold.

## Where later ideas plug in

- New kinds of change: another `op` in `look.js` (`cssFor`, `clean`) and a gesture in `lens.js`.
- Beams to servers: `scene.js` already draws lines per frame; the server list is read in `header()`.
- `GM.on(event)` reports `arm`, `open`, `hide`, `close`, `idle`; the lesson is built on it.
