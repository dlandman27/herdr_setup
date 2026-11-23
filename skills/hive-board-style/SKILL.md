---
name: hive-board-style
description: Adding or restyling a page, card, list, menu or panel on Dylan's Hive board (mods/pipeline-board) - the look it already has (tokens, components, backdrops, squiggles, light mode) so new UI matches without being told.
---

# Hive's look

The full system is `docs/ui-system.md` (tokens, places and backdrops, light mode, squiggles,
components, patterns): read it before designing anything. In short: use what exists before inventing,
`look.js`, `ui.js` and `squiggle.js` in mods/pipeline-board.

- **Tokens** (`look.js`): colours `O.*` (fg, mutedFg, passive, card, cardEdge, border, muted, hover,
  needs, ready, working, failed, gold, ...), neutrals `N[950|900|800|700]`, text sizes `T.xs..T.xl`
  (11-22), radii `R.sm|md|lg|card`, fonts `SANS` (Geist) / `MONO` (Geist Mono). Never hard-code a
  colour that has a token: light mode swaps the token values (`applyMode`), not your hex.
- **Components** (`ui.js`): `button(id, label, {variant, size, onClick})`, `badge`, `card`, `label`
  (small caps headings), `tabs`, `progress`, `dot`, `row`, `separator`, `meta`, `emptyState`, `avatar`.
  Markdown: `markdown(md, id)` from md.js (never show raw `#`s).
- **Surfaces**: cards are `NEUTRAL[900]` (+ alpha) with a 1px `O.cardEdge` border, `R.lg` corners,
  `shadow_sm`; menus are `O.card`, `R.card`, `shadow_lg`, 6px padding, 36px rows with `O.hover`. Search
  boxes look like search boxes: icon, field, clear ×.
- **Squiggles** (`squiggle.js`, palette `SQ` in look.js: you / quiet / more / move) mark selection,
  what's yours and chips you can poke; content (Claude's replies, cards, lists) stays plain.
- **Places have colours**: each nav place has a backdrop (Inbox ocean, PRs plum, Projects forest,
  Agents ember, boards volcano) and a matching tint (`BACKDROP_TINT`). Selection is a wavy outline
  (squiggle) drawn as a path in the place's tint, not a filled pill.
- **Light mode**: backdrops stay coloured; only cards/panels go light. Text on backdrops stays white.
- **Layout habits Dylan asked for**: no page title headers (the nav says where you are); no bottom
  bar on Inbox/Agents; full-height content; long text wraps (never sideways-scrolling inputs);
  times on hover; counts as small badges.
- **Nav rules**: every place is a plain link, one click to its page (no dropdowns of chats, projects
  or filters in the nav); it shows the squiggle selection while you're on it. Lists and filters live on
  the page (tabs). The only accordion is Favorites, and its heading only opens or shuts it.
  Nav icons are neutral; only the selected item's icon takes its place's colour (⌘K's rows too).
- **One background everywhere** (Settings → Background); places and projects keep their own tint
  only for accents (icons, selection squiggles, project circles/strips).
- Icons are SVGs under `mods/pipeline-board/icons/`, `mods/pr-review/icons/`, `mods/workspace-chrome/`.

Pair with the herdr-mod-dev skill for the render/layout rules.
