# Hive UI system

Hive is the board (`mods/pipeline-board`) and the ticket window (`mods/pr-review/overview.js`). It's
built on shadcn/ui's neutral theme: quiet dark surfaces, one type scale, one component kit. Three
things are Hive's own on top of that:
- every place has a colourful backdrop;
- **squiggles**, hand-drawn wavy outlines, mark what's selected, what's yours and what you can poke;
- one colour per pipeline stage and per job.

The base stays calm so the squiggles and backdrops can be playful.

- **Tokens:** `mods/pipeline-board/look.js`. The ticket window carries a copy, and
  `tests/look-sync.test.mjs` fails if they drift. Edit the board's copy, then `cp` it over.
- **Components:** `mods/pipeline-board/ui.js`.
- **Squiggles:** `mods/pipeline-board/squiggle.js`.
- **Markdown:** `mods/pipeline-board/md.js`. Never show raw `#`s.

## Tokens

**Colour (`O`)**: never write a hex in a view. Pick by role:

| Role | Token |
|---|---|
| Page, panes | `bg` |
| Cards, panels | `card` (hovered: `cardHover`); hairline `cardEdge` |
| Neutral ramp (lists, chat, nav surfaces) | `N[950 / 900 / 800 / 700]` |
| Sidebar | `rail` |
| Controls, rails, tracks; a selected row's wash | `muted` |
| Hairlines | `border`; a hovered control's edge: `borderStrong`; inputs: `input` |
| Row hover wash | `hover` |
| Text | `fg`; secondary `mutedFg`; disabled and meta-light `passive` |
| Text straight on a backdrop | `ink` (white in both modes) |
| Primary button | `primary` / `primaryFg` |
| Queens, the queen button, project progress | `gold`, `goldHover`, `goldFg` (text on gold), `goldMutedFg`, `goldSoft` |
| Status | `working` blue, `needs` red-orange (Dylan's turn), `validating` yellow (checking), `review` amber, `ready` green, `failed` red, `violet` (QA, alpha) |
| Squiggles | `SQ.you`, `SQ.quiet`, `SQ.more`, `SQ.move` (see Squiggles) |

- **Stage colours:** a pipeline stage's colour is `COLUMN_COLOR[phase]` everywhere: columns, graph, hive. Don't make a second palette.
- **Job colours:** a job's colour (who) is `JOB_COLOR[role]`, on bee hats and wherever the job is named. Keep it apart from status colours (how it's going).
- **Raw colours:**
  - Other brands only: GitHub PR states, Linear's purple, Linear project colours, Herdr's space avatars.
  - Backdrop tints (`BACKDROP_TINT`): see Places and backdrops.
  - The live chat's skin (`patch-chat`'s `hive-skin.js`): it can't import `look.js`.

**Type (`T`)**: six sizes, nothing in between.

| Token | px | For |
|---|---|---|
| `T.xs` | 11 | meta lines, mono IDs, labels, badges, timestamps |
| `T.sm` | 12 | secondary text, buttons, chips |
| `T.base` | 13 | body text, rows, chat |
| `T.md` | 14 | card titles, panel headers |
| `T.lg` | 16 | big titles (project cards, modals) |
| `T.xl` | 22 | big numbers (dashboard tiles) |

- **Weights:** `font_medium` for controls and names, `font_semibold` for titles.
- **Fonts:** `SANS` is Geist; `MONO` is Geist Mono, used only for IDs, branches, versions, counts, commands and tool calls.

**Radius (`R`)**:
- `R.xs` 2: swatches.
- `R.sm` 6: chips, small controls, rows.
- `R.md` 8: buttons, inputs, choice rows.
- `R.lg` 12: cards, panels, chat bubbles.
- `R.card` 20: menus and popovers.
- Round things (avatars, pills, squiggle chips) use `rounded_full()`.

**Spacing:** multiples of 2 and 4. Cards pad 14–20, page gutters 20 (12 when narrow), gaps between
cards 10–16, inside a row 8–10.

## Places and backdrops

The nav has five places: My issues, Reviews, Projects, Chats and Assistants, plus Settings (Needs you is
the top bar's island and its dropdown, not a place). One **backdrop** sits behind every page (Settings →
Background, one for light mode and one for dark); places and projects keep a colour of their own for accents.
The backdrops:
- 12 gradients: volcano, ocean, dusk, forest, sunset, aurora, midnight, rose, lagoon, ember, plum, sky.
- 9 solids: none, slate, blue, teal, green, purple, pink, red, orange.

Defaults until Dylan picks another in the switcher's swatches:

| Place | Default backdrop |
|---|---|
| Inbox | ocean |
| PRs | plum |
| Projects | forest |
| Agents | ember |
| Tickets / board | volcano |
| A project | picked from its name |

- **Tint:** each backdrop has a tint (`BACKDROP_TINT`), its bright end. `placeTint(key)` gives a place's tint. The nav's place icons (their selection squiggle), its icons and the rail menu use it.
- **Pale backdrops:** slate and none have pale tints. Don't use a place tint where it has to read as a colour; use `SQ` instead. This is why chat bubbles are always `SQ.you`, not the Agents tint.
- **Project circles:** a project's circle shows its backdrop with its initial, or its Linear icon (emoji) on its Linear colour.

## Light mode

- **Settings:** Settings › Appearance has System, Light and Dark. `applyMode(light)` swaps `O`, `N` and `SQ` in place, so views that use tokens need no changes. `isLight()` tells you which mode you're in.
- **Backdrops stay coloured.** Only cards, panels and text go light, and text on a backdrop stays `ink` (white).
- **Switching mode cross-fades** (`themeFade`). GPUI animates opacity, not colours.
- **Check both modes:** any colour written outside the tokens must be checked in light mode. That's why `SQ` has deeper light shades.

## Squiggles

Squiggles are Hive's signature: a rounded rectangle whose edge is a gentle sine wave, drawn as a path
(`squiggle.js`). They mark three things:

1. **Selection.** The place and page you're in: nav rows, rail buttons, the page switcher, project and agent pickers. The fill is the tint at `1f`, the squiggle the tint at `d9`.
   The nav's place icons keep the squiggle in their tint; the rows under them (the place rows and the lists under a place) are a plain soft white box (`fg` at `1f`), no squiggle. The lists under a place (Chats, Reviews, My issues) share one look from `navlist.js`: `navTop` (`navSearch` with one `navAction` beside it, then `navTabs` pills), `navHeading` (folding, small caps, a count), `navRow` (36px, 48px with a second line, a 22px lead slot), `navTitle`, `navMeta`, `navNote`.
2. **Yours.** Your chat messages, your pictures, the message box while you type, Send. Colour: `SQ.you`.
3. **Something you can poke that isn't the content.**
   - Chips: tool calls, show more, ↓ Latest, load earlier, subagents.
   - Picture frames.
   - Working dots.
   - A board card that's waiting on you (rocking, in `needs`).

Not squiggled: Claude's replies, ordinary cards, lists, tables and buttons in forms. The content stays
plain so the squiggles mean something.

### The squiggle palette (`SQ`)

| Token | Dark | Light | For |
|---|---|---|---|
| `SQ.you` | `#f59e0b` ember | `#d97706` | your messages and pictures, the box while you type, Send |
| `SQ.quiet` | `#7f9e9b` faded teal | `#5b7a77` | tool calls, picture frames: present but never competing |
| `SQ.more` | `#7dd3fc` sky | `#0284c7` | show more, ↓ Latest, working dots, Claude's pictures |
| `SQ.move` | `#c084fc` plum | `#9333ea` | going somewhere: load earlier, subagents, ↑ parent session |

Selection squiggles use the place's tint (`placeTint`); a job's squiggle uses `JOB_COLOR`.

### Alpha recipe

| Part | Alpha | Example |
|---|---|---|
| Fill | `14`–`1f` | `color + "1f"` |
| Hover fill | `2b` | |
| Squiggle line | `d9` for selection and yours; `b3` for chips; `80`–`99` for quiet things | |
| Text on a chip | the colour itself | `SQ.more` |

### Shape

| Use | Size | `r` | `amp` | `period` | Notes |
|---|---|---|---|---|---|
| Chips (26–32px tall) | measured | 13–16 | 1.0 | 10–14 | `rounded_full()` box |
| Nav rows, rail buttons | measured / 46 | 8–9 | 1.1 | 10 | |
| Chat bubbles, picture frames, message box | measured | 12–14 | 1.0–1.2 | 12–16 | |
| Working dots | 16 | 8 | 0.9 | 6 | each sways on its own beat |
| Big cards (waiting on you) | measured | 14 | 1.5 | 12 | `sway: 1600` rocks it |

- **Bigger boxes, longer waves:** a short wave on a big box looks like a postage stamp. Keep `amp` at about 1–1.5px: a squiggle, not a zigzag.
- **Width:** 1.5px; 1.8 at most for emphasis.
- **Sway:** `sway: ms` cross-fades the outline with its half-wave twin, so it rocks without redrawing. Use it only for things that should feel alive: waiting on you, working.

### Helpers (`squiggle.js`)

- `squiggled(el, key, sizes, color, opts)`: gives `el` a squiggle sized to itself.
  - It measures `el` into `sizes[key]` (a plain object on the view) and draws once it knows its size.
  - The first frame has the fill only.
  - Use one stable `key` per element, even when its colour changes.
- `wavyOutline(w, h, color, opts)`: the outline at a known size (fixed-size buttons).
- `railed(el, key, sizes, color)`: a wavy line down the left of a list hanging off a chip, for example opened tool calls.
- `wavyLine(len, color, opts)`: a wavy line, vertical by default (the panel edge you drag).
- `squiggleDots(color)`: "working…", three dots in wavy rings.

## Components (`ui.*`)

- `button(id, label, {variant, size, onClick, why, children})`
  - Variants: `default` (the one main action), `secondary`, `outline` (a tool you'll use often), `ghost` (small header tools), `gold` (queen actions), `destructive`.
  - With no `onClick` it's disabled, and `why` becomes its tooltip.
- `badge(text, variant)`
  - For a state, not an action.
  - Variants: `outline`, `secondary`, `success`, `info`, `warning`, `needs`.
- `card(id)`, `cardTitle`, `cardDescription`, `label` (section labels, uppercase).
- `tabs(id, items, selected, onPick)`: view switchers.
- `progress(id, pct, {color, h})`.
- `row(id, i)`: a list row inside a card.
- `meta(text)`: the mono fact line under a title.
- `dot(color, size)`: status dots.
- `avatar(face, size)`: a queen's or bee's face.
- `emptyState(id, title, description, action)`: every "nothing here" view, in a faint wavy box.
- `separator()`.
- **Squiggle chips**: built with `squiggled` (see Squiggles), not `ui.button`.
- **Icon buttons**: round, 30–32px, `mutedFg`, with a hover wash and a tooltip.
  - Use them for tools next to an input: attach, terminal, open beside, pin.
  - An icon plus its tooltip beats a text label.

## Patterns

- **No page titles.** The nav says where you are, so Inbox, Projects and Agents open straight on their content.
  - Board, Needs you, Digest, PRs, Settings and Assistants still use `viewHead` and are next to drop it.
  - Panels have a header with the title and round tools.
- **Full height.**
  - Content runs to the bottom.
  - Inbox and Agents have no bottom bar.
  - Long lists scroll inside a rounded frame with a 6px inset, so scrolled content never squares off the corners.
- **Text wraps.**
  - Inputs that take more than a word are `Textarea`s with soft wrap and auto-grow (`wrapBox`).
  - Nothing scrolls sideways.
  - Long messages clip with **Show more**.
- **Times on hover**, not inline, in conversations.
- **Counts** are small badges: `needs` when it's Dylan's turn, otherwise neutral.
- **Menus and dropdowns** go in a `Popup` (gpui-base), which paints above the whole window.
  - A menu built as an `absolute()` box is painted in page order, so whatever comes after it covers it.
  - Close on `on_mouse_down_out`.
  - Menus are `O.card`, `R.card`, `shadow_lg`, 6px padding, with 36px rows washing `O.hover`.
- **Modals** are centred cards over a dim cover (`#00000080`, `occlude()`). Search goes at the top.
- **Search fields look like search fields**: a search icon, the field, and a clear ×, on a rounded card.
- **Conversations:**
  - Yours: right-aligned `SQ.you` squiggle bubbles.
  - Claude's: plain markdown.
  - Tool calls fold into a `SQ.quiet` chip showing each tool's icon. Opened, the calls hang off a wavy rail.
  - Slash commands show as chips and their output as a mono block.
  - What you send shows at once, faded, until the transcript has it.
- **Asking Dylan (Needs you card):**
  - The header: the bot's face, its job, the ticket, how long ago, and tools.
  - Then the question, at most 860 wide.
  - Then numbered choice rows, then the stage actions.
- **Agents are named by their job** (Queen, Builder, QA, Shepherd, Release), with the ticket. The bee's name goes in the tooltip.
- **Every bot is one tap away**:
  - Open chat on Needs you cards.
  - Chat on board cards.
  - The agent strip.
  - Agents.
  - A session opens as a conversation on Agents, or beside the page in the right panel.
- **Destructive actions** (closing a session) go through Herdr's confirm dialog.
