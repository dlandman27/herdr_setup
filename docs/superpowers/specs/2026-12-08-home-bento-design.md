# Home: a bento page Hive opens on

Dylan usually has one project going and a few chats. Home answers "what now?" in one screen: a grid of
boxes ("bento") whose contents he picks. It's the first place in the nav and where Hive opens.

## Place

- New nav place **Home** (house icon), first in the nav whatever the saved order; `go("home", "home")`.
- Hive opens on it (the main copy starts on Home, not the last tab).
- ‹ with no history left lands on Home.
- No list in the sidebar; the page is the grid. Its tint: lagoon.

## Grid (`bento.js`)

One layout to start, **Focus**, on 4 columns:

| Slot | Col, row | Size | Default box |
|---|---|---|---|
| a | 0, 0 | 2×2 | Needs you |
| b | 2, 0 | 2×1 | Current ticket |
| c | 2, 1 | 1×1 | Clock |
| d | 3, 1 | 1×1 | Weather |
| e | 0, 2 | 2×1 | PRs to review |
| f | 2, 2 | 1×1 | Pomodoro |
| g | 3, 2 | 1×1 | Continue |
| h | 0, 3 | 4×1 | Quick chat |

- Boxes are placed absolutely from the measured page size: row height `max(110, fill)`, 10px gaps.
- Under ~700px wide the grid packs into 2 columns (each slot at most 2 wide, in order) and scrolls.
- Choices persist in shared `pipeline.home = { layout: "focus", slots: { [slot]: { box, look } }, pin }`;
  anything missing falls back to the default.

## Boxes

A catalogue `{ key, name, icon, draw(view, size) }`. A box in a small slot shows less.

| Box | Shows | Click |
|---|---|---|
| Needs you | Waiting chats (sessionNeeds) and tickets with a ✋, up to 3 (more in a 2×2), "All clear" when none | Opens that one |
| Current ticket | The pinned ticket, else the newest recent entry that's a ticket or a chat with a ticket: ID, title, stage, PR | Ticket page; Chat opens its bot |
| PRs to review | deskPrs, up to 3, with age | That PR in Reviews |
| Continue | The last 3 chats from Recent | Reopens it |
| Clock | Big time and date (12/24h setting) | – |
| Weather | Temperature, condition, place on the weather sky | Settings |
| Pomodoro | The sidebar's timer, bigger: start, pause, time left | Start / pause |
| Quick chat | A message box | Enter starts a chat in the default folder and opens it |

## Look

- Default: Hive cards (`NEUTRAL[900]` + alpha, 1px `O.cardEdge`, `R.lg`).
- "Colour" look: the box's own colour (Needs you: `O.needs`, only while something waits; Clock: a light
  card with dark text; Weather: its sky; the rest: their place's tint). White text on colour.
- Default looks: Needs you, Clock and Weather in colour; the rest cards.

## Edit mode

- An Edit button top-right of Home. While editing: each box pulses gently and has a dashed outline
  (a dashed edge: eight big squiggles blow a frame); clicking a box opens a menu of all boxes, then Card / Colour;
  Done or Esc ends it; Reset layout restores the defaults. Current ticket's menu also has Pin / Unpin.

## Build

1. `bento.js`: catalogue, Focus layout, packing, `homeView`, edit mode and menu.
2. `main.js`: the place (PLACES, rank first, scopeOf/pageOf/currentView/go/mainView, start on Home,
   back() fallback, scopeName/backdrop), mixin, Quick chat input in init.
3. `sessions.js`: export `newChat`. `topbar.js`: Home's icon for the current chip.
4. Install, `herdr-app check`, `status` errors `[]`; by hand: opens on Home, each box opens the right
   place, Edit changes a box and survives a restart, Reset, light mode, narrow.
