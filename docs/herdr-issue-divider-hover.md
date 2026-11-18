# Divider hover: show where a resizable divider is as the pointer comes near

**What I'm trying to do**

My layout has resizable dividers between a sidebar, the main view and a chat panel. With a 1px
divider (or none, when panels are inset cards on a background) it's hard to see where to grab.
I want the divider to light up as the pointer gets close, and ideally use a more distinctive mark
than a straight line.

**Why a mod can't do it today**

- A divider is drawn by the app, between two blocks, and has no hover look (`divider` takes only
  `width` and `color`).
- A mod can only draw inside its own block, so a mod's edge line sits beside the divider, not on
  it, and the pointer misses the handle when it aims at the line.
- A mod only sees the pointer while it's over that mod. Coming from the other side (a terminal,
  another mod such as `claude-chat`) it sees nothing, so a mod can't fade a line in "as the
  pointer comes near" from both sides.

**Proposal**

An optional `hover` on `divider`:

```json
"divider": { "width": 1, "color": "border",
             "hover": { "color": "foreground", "width": 2, "reach": 48, "style": "line" } }
```

- `reach`: px from the divider where the line starts to show; fully shown on it and while dragging.
- `style`: `"line"` (default) or `"wave"` (a wavy line that sways while it shows).
- Drawn over the panes on both sides, so neither covers it.

I have a working implementation on top of v0.1.16 (about 120 lines: `LineHover` in `layout.rs`, and a
`divider_glow` canvas in `window.rs` that listens to `MouseMoveEvent` window-wide, paints with
`deferred`, and uses `PathBuilder::stroke` for the wave). Happy to open a PR if you'd take it.
