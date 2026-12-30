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

## The page is never taken apart

Lifting works on a picture of the tab, drawn in a canvas above the page. The real page keeps running underneath, untouched, so letting go can't break it: the canvas is simply removed. This also means video, canvas drawings, embedded frames and shadow DOM all lift like anything else.

An "owner map" the size of the page records which part each pixel belongs to. Each panel draws only its own pixels, and shows glass where a child was lifted out of it.

## Fitting, zooming, moving around

All lifted panels stay parallel to the page, so seen from the camera each one is the page made a little bigger around one point. `view.js` uses that to answer its questions with plain rectangles:

- `fit()` finds the largest size at which every part stays inside the window and clear of the bars, for the four most extreme tilts. In between, the camera slides between those four positions.
- `untangle()` looks for lifted parts that would lie over words that were readable before. Those are held over their own place, and lowered if that isn't enough. Everything else drifts freely, which is what makes it look deep.

Zooming out shows page that was never on screen, so there is no picture of it. `sketch()` in `lens.js` draws those parts from what the browser already has loaded: words, pictures, colours. Pictures the browser won't let a script read are laid over the panel as elements instead. If you move far from where the page really is, the page scrolls along, so pages that load more as you scroll keep doing so.

## What stays

A look is plain data, version 1, one per site, in `chrome.storage.local` under `look:<host>`. The full shape is at the top of `src/look.js`. It is written to be shareable later: `clean()` already treats anything it reads as untrusted.

Changes are applied as CSS and nothing else. The browser re-applies them by itself when a page rebuilds, so no code watches the page. Two exceptions, only on sites that need them: parts inside shadow roots, and modal dialogs, which have to be closed as well as hidden.

## Finding a part again

`name.js` ranks every handle an element offers: ids, test ids, custom element names, labels, human-looking class names. Scrambled build-tool names are ignored. If several things match, it looks for what is different inside: a shelf whose links all go to `/shorts/`, a card whose link has this one video id. Counting positions is the last resort, and those rules only apply to pages of the same shape.

## Nothing runs when the key is up

No timers, no animation loop, no observers (apart from the two exceptions above). While lifted, drawing stops as soon as everything is still. The graphics memory is given back 25 seconds after the last hold.

## Where later ideas plug in

- New kinds of change: another `op` in `look.js` (`cssFor`, `clean`) and a gesture in `lens.js`.
- Beams to servers: `scene.js` already draws lines per frame; the server list is read in `header()`.
- Sharing: serialise `GM.sentry.look`, read it back through `clean()`.
- `GM.on(event)` reports `arm`, `open`, `hide`, `close`, `idle`; the lesson is built on it.
