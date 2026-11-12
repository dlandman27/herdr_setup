# Hive UI system

The board (`mods/pipeline-board`) and the ticket window (`mods/pr-review/overview.js`) draw with one
set of tokens and one component kit. It's shadcn/ui's neutral dark theme, plus the hive's gold and
one colour per pipeline stage.

- Tokens: `mods/pipeline-board/look.js`. The ticket window carries a copy; `tests/look-sync.test.mjs`
  fails if they drift. Edit the board's copy, then `cp` it over.
- Components: `mods/pipeline-board/ui.js`.

## Tokens

**Colour (`O`)**: never write a hex in a view. Pick by role:

| Role | Token |
|---|---|
| Page, panes | `bg` |
| Cards, panels | `card` (hovered: `cardHover`) |
| Sidebar | `rail` |
| Controls, rails, tracks | `muted` |
| Hairlines | `border`; a hovered control's edge: `borderStrong`; inputs: `input` |
| Row hover wash | `hover` |
| Text | `fg`; secondary `mutedFg`; disabled and meta-light `passive` |
| Primary button | `primary` / `primaryFg` |
| Queens, the queen button, project progress | `gold`, `goldHover`, `goldFg` (text on gold), `goldMutedFg`, `goldSoft` |
| Status | `working` blue, `needs` red-orange (Dylan's turn), `validating` yellow (checking), `review` amber, `ready` green, `failed` red, `violet` (QA, alpha) |

A pipeline stage's colour is `COLUMN_COLOR[phase]`, everywhere: columns, graph, hive. Don't make a second palette.

Raw colours are allowed for other brands only: GitHub PR states, Linear's purple, Herdr's space avatars.

**Type (`T`)**: six sizes, nothing in between.

| Token | px | For |
|---|---|---|
| `T.xs` | 11 | meta lines, mono IDs, labels, badges, timestamps |
| `T.sm` | 12 | secondary text, buttons, chips |
| `T.base` | 13 | body text, rows, questions |
| `T.md` | 14 | card titles |
| `T.lg` | 16 | page titles |
| `T.xl` | 22 | big numbers (dashboard tiles) |

Weights: `font_medium` for controls and names, `font_semibold` for titles. Use `MONO` only for IDs,
branches, versions and counts.

**Radius (`R`)**: `R.xs` 2 (swatches), `R.sm` 6 (chips, small controls, rows), `R.md` 8 (buttons,
inputs, choice rows), `R.lg` 12 (cards, panels, windows). Round things use `rounded_full()`.

**Spacing**: multiples of 2 and 4. Cards pad 14–16, page gutters 20, gaps between cards 10–14,
inside a row 8–10.

## Components (`ui.*`)

- `button(id, label, {variant, size, onClick, why, children})`
  - Variants: `default` (the one main action), `secondary`, `outline` (a tool you'll use often,
    e.g. Open chat), `ghost` (small header tools), `gold` (queen actions), `destructive`.
  - With no `onClick` it's disabled, and `why` becomes its tooltip.
- `badge(text, variant)`
  - For a state, not an action.
  - Variants: `outline`, `secondary`, `success`, `info`, `warning`, `needs`.
- `card(id)`, `cardTitle`, `cardDescription`, `label` (section labels, uppercase text).
- `tabs(id, items, selected, onPick)`: view switchers (project tabs, sort).
- `progress(id, pct, {color})`.
- `row(id, i)`: a list row inside a card.
- `meta(text)`: the mono fact line under a title.
- `dot(color, size)`: status dots.
- `avatar(face, size, bg)`: a queen's or bee's face on a round tile.
- `emptyState(id, title, description, action)`: every "nothing here" view.
- `separator()`.

## Patterns

- **Page:** `viewHead(title, description, right)`, then a scroll area with 20px gutters.
- **Asking Dylan (Needs you card):**
  - The header: the bot's face, its job, the ticket, how long ago, and tools.
  - Then the question, at most 860 wide.
  - Then numbered choice rows, then the stage actions.
- **Agents are named by their job** (Queen, Builder, QA, Shepherd, Release), with the ticket. The
  bee's name goes in the tooltip.
- **Every bot is one tap away:**
  - Open chat on Needs you cards.
  - Chat on board cards.
  - The agent strip.
  - The queen button.
- **Destructive actions** (closing a session) go through Herdr's confirm dialog.
