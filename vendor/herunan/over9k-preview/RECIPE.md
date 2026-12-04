# Over9k Simulator & Web Preview

Part of [Over9k](../README.md): maximise your agentic productivity and visibility. An iOS/Android simulator and web preview, live, next to the agents building
it: an iOS simulator or Android emulator, or your web app in a browser of its own, in a panel you
click, scroll and type in.

![Over9k Preview](preview.png)

## What you see

The panel docks on the right, 420px wide, on `background` with 8px padding and
an 8px gap. Colours are theme names.

- **A 30px bar** of 26px icon buttons (14px lucide-style icons, `muted`, `hover`
  behind the one under the pointer, half opacity when they can't act), each
  with a tooltip:
  - **Web | App**, two 22px cells in a 1px `border` capsule on `chrome`, the
    picked one on `raised` (a globe, a phone).
  - **Web:** Back, Forward, Reload, the **address** (filling the row: 30px, 8px
    radius, `surface`, 1px `border`, 12.5px text, placeholder `localhost:3000`,
    shown without `http://`), Phone size (on: `selected`), Open in your browser.
  - **App:** Stop (`ansi1` on hover), the **device picker** (filling the row,
    like the address: a status tick, `iPhone 17 • iOS 27.2`, up-down chevrons),
    Home, Lock, Volume, Rotate, and on iOS Keyboard.
  - Under 460px wide the bar wraps: for Web the address gets a second row (and
    Forward goes); for App the picker (with Stop) gets a second row and the
    device's buttons a third, centred.
- **Web's page** fills the rest in a 1px `border`, 8px-radius frame, at the
  frame's own size (a phone's, 390×844, scaled down to fit and centred on
  `surface`, with Phone size on). Instead of the page, one centred 12px `dim`
  line: `Opening localhost:5173…`, or `Can't reach localhost:5173. Start its
  server and it shows here.` With no address: a globe, "Preview a web app",
  "Type its address above: 3000 is enough for localhost:3000.", then "Running
  in <project>" and a 28px chip per dev server listening from inside the
  project's folder (`localhost:5173` and the program's name).
- **App's phone**, centred in the rest: a `#1c1c1e` bezel with a 1px `#3a3a3c`
  border and 5px padding around the screen, which keeps the frame's aspect
  ratio and has corners of 13% of its shorter side. Instead of the screen, a
  black rounded rectangle with one 12px `dim` line (`Booting Pixel 6…`, `Pick a
  device above`, …). The picker's menu drops over the view: devices by
  platform, a green dot on running ones, a check on the picked one, and for a
  running iOS simulator **Repair input**.

## How it behaves

- Each space keeps its source (Web or App), its address and Phone size (shared
  `over9k.preview`); the device picked is one for all.
- **Web** runs one headless Chrome (or Chromium, Brave, Edge) for every view,
  with its own profile (`~/.cache/over9k/preview-chrome`) and its DevTools port
  on 127.0.0.1 (19339); each view is a tab in it, and it quits with the last.
  The mod talks to the tab over a WebSocket: `Page.startScreencast` sends a
  JPEG whenever the page changes, and the mouse, wheel and keys go back with
  `Input.dispatchMouseEvent` / `dispatchKeyEvent`, at the page's own CSS
  pixels. The page is as large as its frame, at up to the screen's pixel
  density (capped near 3.2M pixels a frame).
- `3000` means `localhost:3000`, `localhost:5173/login` gets `http://`, and a
  bare domain `https://`.
- Cmd (Ctrl off macOS) +C, X, V, A, Z, R, L, [ and ] copy, cut, paste (through
  Herdr's clipboard), select all, undo, reload, go to the address, and go back
  and forward. Other Cmd chords stay Herdr's.
- A page that can't be reached is tried again every 2 seconds, so it shows as
  soon as its server is up. Where the page goes by itself (a link, a redirect),
  the address and the space follow.
- **App** lists iOS simulators (`xcrun simctl`, macOS) and Android emulators
  (the SDK's `emulator -list-avds`), boots the picked one (Android without a
  window), and streams it: iOS through `npx serve-sim`, Android through
  `android-stream.mjs` (Node), both as a multipart stream on 127.0.0.1. Click
  taps, drag swipes, the wheel scrolls, keys type. Volume: click or scroll up
  raises, right-click or scroll down lowers.
- **Frames are files:** each goes to `mods/over9k-preview-screen/<view>-N.jpg`
  (a ring of 10 per view, at most one every 30 ms), and moves to the top of a
  stack of `image()`s 140 ms later, once Herdr has reloaded it. That folder is
  a mod that draws nothing, so the writes don't reload `over9k-preview`.
- As a pane (`pane.split {direction: "right", mod: "over9k-preview"}`), each
  pane has its own page or device.
- In the Over9k layout it also opens in full, in the panes' place, and
  `preview.sh <address | app> [side|full]` opens it from a terminal or an agent.

## What it's built from

- Mods: `over9k-preview` (`main.js`, `web.js`, `devices.js`, and Herdr
  Simulator's `serve-sim.js`, `android.js`, `android-stream.mjs`) and
  `over9k-preview-screen` (the frames' folder).
- herdr API: `shared` / `setShared`, `layout`, `spaces`, `window`, `props`,
  `nextCommand`, `exec`, `run`; the `websocket`, `net`, `fs/promises` and
  `buffer` modules; `fetch`.
- Programs: `sh`, `curl`, `lsof` (the dev servers' list), a Chromium browser;
  for App, Xcode and Node (iOS), the Android SDK, Node and `nc` (Android).
- Art: Lucide icons (ISC), and Herdr Simulator's (MIT), whose App half this is:
  github.com/alok-debnath/herdr-simulator, a fork of wobsoriano/herdr-sim.

## Watch out

- The page is a picture: about 0.2 seconds behind, with no text selection
  handles, drag and drop of files, or the browser's own menus and dialogs
  (`alert`, file pickers, DevTools). Open in your browser for those.
- The App half hasn't been run on this build's computer (no simulators there);
  it's Herdr Simulator's code behind this bar.
- Not on Windows yet, beyond finding Chrome.

## Done when

- `herdr-app check` passes for `mods/over9k-preview` and
  `mods/over9k-preview-screen`, and `herdr-app status` shows no errors.
- With a dev server on port 5173: `5173`, Enter shows the page within a few
  seconds. A click on a link follows it and the address changes; typing in a
  field types; the wheel scrolls.
- Stopping the server and reloading shows "Can't reach…"; starting it again
  shows the page without touching anything.
- App with a simulator booted shows its screen; a click taps.
- Closing the last Preview ends the `preview-chrome` Chrome.
