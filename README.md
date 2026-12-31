# God Mode

Hold one key and any website lifts apart in 3D. Throw out what you don't want, move or resize what you do, let go. The page snaps back together without it, and it stays that way.

By URUJ Labs. A Chrome extension, early version.

## Try it

1. Download this repository (**Code → Download ZIP**) and unzip it.
2. Open `chrome://extensions` in Chrome and switch on **Developer mode** (top right).
3. Press **Load unpacked** and pick the unzipped folder (the one with `manifest.json` in it). Leave Developer mode on and keep the folder where it is: Chrome runs the extension from there.
4. A practice page opens and teaches you the rest in about 20 seconds.

## How to use it

| Do this | and this happens |
| --- | --- |
| Hold `` ` `` (the key under Esc) | the page lifts apart |
| Throw a part | it shatters and is removed from that site |
| Drag a part and set it down | it moves there |
| Click a part | buttons: remove it, remove all like it, pick a bigger or smaller part, and a handle to resize it |
| Scroll over a part | pick the bigger thing around it, or the smaller thing inside it |
| `1` / `2`, the − and + buttons, or `Ctrl` and scroll | zoom out to see more of a long page, or closer. This never changes Chrome's own zoom |
| `3`, or the Fit button | back to the whole window |
| Drag with the right button, scroll over empty space, or the arrow keys | move around. The rest of the page is drawn as you reach it |
| `Z` | undo |
| Let go | back to the normal page, with your changes, at the spot you were looking at |

In a text box, hold `Ctrl` as well. The toolbar button does the same without holding anything, lists every change on the site, and can switch them off or bring everything back.

## Sharing your version of a site

1. Change a site, then press **Share** in the message after you let go, or **Share my version** behind the toolbar button.
2. Look through what goes into the link. Anything that could give something of yours away is switched off, with the reason next to it.
3. **Copy link** and send it.

Your friend opens the link and sees every change marked on their own page. Nothing happens until they press **Use it**; then the page lifts, the parts fly off, and it lands. **Undo all** takes back everything that came with the link and leaves their own changes alone.

A friend without God Mode gets a page that shows what it is and how to add it. Once it is added, that page carries on by itself.

## Updating

Put the new files over the old ones **in the same folder**, then press the round arrow on God Mode's card in `chrome://extensions`. Chrome ties your saved changes to the folder, so a new folder starts empty.

## Privacy

Everything stays on your computer. The extension makes no network requests at all: no account, no analytics, no server. To lift a page it takes a picture of the tab, uses it to draw, and throws it away when you let go. It never sends anything by itself. What it saves is the short list of changes you made per site, in Chrome's own local storage.

A link you share holds the changes themselves: which parts, and what happens to them. No names, no text from the page, and the address of the exact page only if you switch that on. The changes come after the `#` in the link, which browsers never send to a server, so nobody but the person you give the link to gets them. Opening a link does load our page from GitHub, like opening any web page.

A link can only hide, move and resize things. It can't run anything, and everything in it is checked as if a stranger wrote it.

Chrome will say it can "read and change all your data on all websites". It needs that to notice the key on any page and to keep your changes in place when you come back.

## For developers

No build step and no dependencies: what you see in `src/` is what runs. [docs/HOW-IT-WORKS.md](docs/HOW-IT-WORKS.md) explains the design, and `node tests/run.mjs` runs the tests in a real Chrome.
