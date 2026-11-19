---
name: herdr-mod-dev
description: Writing or changing UI in a Herdr mod (gpui-kit JS, e.g. mods/pipeline-board, mods/pr-review, claude-chat patches) - the render, layout, panel and layout.set rules that herdr-app check can't catch. Use before editing any mod's view code.
---

# Herdr mod UI: the rules that bite

`herdr-app check <mod dir>` only typechecks and renders the default view. These crash or misdraw at
runtime instead, so follow them up front. API reference: `~/.config/herdr-app/mods/claude-chat/gpui-kit.d.ts`
(grep it; check each style method's signature, e.g. `flex_shrink(n)` needs a number).

## Render
- Never call `cx.notify()` or `setShared()` during render ("cx.notify() is not allowed during render").
  Do it in handlers, `cx.spawn` bodies or timers. A loader called from render takes a flag
  (`drawing`) and skips its notify.
- Don't start work on every render: guard with a busy flag / "last loaded at", or kick it from
  render with a timer kept in a variable (`view.t = cx.timer.after(0, (cx) => load(view, cx))`).
  **A timer whose handle isn't kept is cancelled.**
- Work that has to wake the view later: `cx.spawn(async (cx) => { ...; cx.notify(); })`.

## Layout
- A scroll region (`overflow_y_scrollbar`) collapses to 0 unless its parent has a definite height:
  `flex_1().min_h(0)` down the chain.
- Text that must wrap or shrink inside a row needs `min_w(0)` (and `flex_1`/`flex_shrink(1)`).
- `bg()` takes hex colours; gradients are PNGs. `image()` keeps its aspect ratio: measure the box
  with `on_size_change` (stable id) and size it yourself.
- **Dropdowns go in a `Popup`** (gpui-base): `Popup.new(id, trigger).anchor("top_right")
  .when(open, el => el.content(menu.on_mouse_down_out(close)))`. It paints in a layer above the whole
  window. An `absolute()` menu is painted in tree order, so anything after it (a list below) covers it.
- **A block can't draw outside its own bounds.** An `absolute()` menu inside a 52px header block is
  clipped. Draw it in the body, or open it as an overlay (`openOverlay({ kind: "popup", ... })`).
- Menus over content: a full-size cover with `.occlude()` (custom Herdr build) under the menu, so
  nothing beneath hovers or takes the click; the cover's mouse-down closes the menu.
- Rounded cards with a scrollbar: put `overflow_hidden()` on the rounded frame so corners aren't cut.

## Panels and copies
- Each side panel / header is a **separate copy** of the mod (`props().part`, `props().paneBar`,
  `props().chatBar`). Copies talk through `shared()` / `setShared()`; the main copy (`part === "main"`)
  owns layout edits and file watchers. Keep big content out of shared state (it's saved to
  shared.json and sent to every copy): share ids/metadata, let the panel read the file itself.
- Long text inputs: `TextareaState` with `set_soft_wrap(true)` and `set_auto_grow(min, max)`;
  `InputState` is one line and scrolls sideways.

## Changing the layout at runtime (`herdr-app do layout.set`)
- Edit via the board's `editLayout(tree => ...)`, which carries on-screen widths and live stack
  `active`/`hidden` from `layouts/.state/pipeline.json` into the tree first. An absent `hidden`
  means shown, so set it explicitly or a hidden panel reopens.
- Never edit from a copy inside the block being replaced: ask the main copy (`pipeline.sideOp`).
- For a quick show/hide or resize, prefer `layout.hide` / `layout.resize` over a full `layout.set`
  (a full set can flash open-then-closed).
- Queue edits one at a time; `run()` rejects args nested over 16 deep.

## Verify
`rsync -a mods/<mod>/ ~/.config/herdr-app/mods/<mod>/ && herdr-app check ~/.config/herdr-app/mods/<mod>`.
Then ask Dylan to look: don't take screenshots (`herdr-app shot`) without asking.
