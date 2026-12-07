# Moving round the screen from the keyboard (the remote)

Dylan works across three areas in Hive: the left nav, the main page and the right panel. Like a TV
remote, ⌘⌥ + the arrows move round the screen: ←/→ between the areas, ↑/↓ through what's in the one
he's in. It shows clearly where he is and puts the keyboard where he'd type. Optional: the mouse works
as before, and the keys do nothing until pressed.

## Keys

`layout:pipeline` in keys.json:

| Key | Command | Does |
|---|---|---|
| ⌘⌥← | `pipeline-board.zone-left` | right panel → main page → left nav |
| ⌘⌥→ | `pipeline-board.zone-right` | left nav → main page → right panel |
| ⌘⌥↑ / ⌘⌥↓ | `pipeline-board.zone-up` / `zone-down` | through the current area (below) |

They replace Herdr's `pane.go` on these four keys in the Hive layout only (that layout has no terminal
panes side by side). At the end of the row a press does nothing. A shut area on the way opens first: ⌘⌥→ into
a closed right panel opens it, ⌘⌥← into a hidden nav shows it.

⌘⌥↑/↓ in each area (they work while typing, since they carry the modifiers):

- **Left nav:** the highlight moves through its rows (places, then the chats or projects under them);
  Enter opens the highlighted one (plain ↑/↓ work too while the nav has the keyboard).
- **Main page:** a chat filling it: the previous / next chat in the Chats list, opened in its place.
  Other pages: nothing yet (lists are a later pass).
- **Right panel:** the previous / next tab (wrapping), as ⌃1…⌃9 pick them by number.

## Where the keyboard goes

The main copy hears the command and sets shared `pipeline.zone = { zone, at }` (`nav` | `main` |
`right`). The copy drawing that area takes the keyboard when `at` is newer than what it last took:

- **Right panel**
  - Chat tab (`part: "session"` copy): its message box is focused, ready to type.
  - Web tab: the page gets the keyboard (`web.focus {id}`, a new fork command: makeFirstResponder on the
    page's view).
  - Code tab, show tab and others: the copy's own focus handle, so ↑/↓ / Page keys scroll it.
- **Main page:** a chat filling it: its message box. Anything else: the board's own focus handle
  (the page's keys as today).
- **Left nav** (the sidebar copy): a focus handle on the nav; ↑/↓ moves a highlight through its rows
  (places, then the chats or projects listed under them), Enter opens the highlighted one, Esc gives
  the keyboard back to the main page.

Leaving a web page for another area hands the keyboard back to Herdr first (the fork's
`release_keyboard`).

## Where you are

The area with the keyboard keeps a highlight while it has it: a thin wavy outline in the place's tint
round that area's frame (the squiggle style used for selection), drawn by the copy that owns the area.
It moves with the next ⌘⌥←/→ and also follows a click (clicking into an area makes it the current one).
When Herdr isn't the front app no outline shows.

## Risks

- A web page with the keyboard may swallow ⌘⌥←/→. Herdr's menu bar carries keys.json's string actions,
  so the menu's key equivalent should still fire. Tested first; if it doesn't, the keys change to ones
  the page leaves alone.
- `web.focus` needs a fork build and a Herdr restart (web tabs work without it: the page just isn't
  focused).

## Left out

- ↑/↓ through the main page's other lists (tickets, projects): a later pass.

## Testing

- `herdr-app check` for the mod; the fork's tests (including the guide naming `web.focus`).
- By hand: from a chat in the right panel, ⌘⌥← twice reaches the nav (outline moves each time), ↓/Enter
  opens a place, ⌘⌥→ twice lands in the chat with the box focused; ⌘⌥↓ in the panel moves to the next
  tab; with a chat filling the main page ⌘⌥↓ opens the next chat. Same with a web tab (the page scrolls
  with the arrows) and with the right panel shut.

## The top bar (added)

⌘⌥↑ from any area goes up to the top bar; ⌘⌥↓ or Esc goes back down to the area you came from.
On the top bar ←/→ (or ⌘⌥←/→) step a ring through its tools and tabs (sidebar toggle, back,
forward, each tab, Needs you, the right panel's button); Enter presses the ringed one and goes back
down. ⌘⌥↓ in an area still steps to its next row, tab or chat; ⌘⌥↑ no longer steps back.

## Moving with plain keys (added)

Two modes. Typing: a message box, terminal or web page has the keyboard and gets the arrows. Moving:
an area itself has it (after ⌘⌥ + an arrow, or a click on it outside a box): plain ←/→ move between
the nav, the page and the right panel, ↑ goes to the top bar (from the nav's first row too), Enter goes
in (a chat's box, a web page). The area moved to keeps a soft outline while moving.
