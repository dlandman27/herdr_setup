# Keyboard remote Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** ⌘⌥ + arrows move round Hive (nav ↔ main page ↔ right panel, and through what's in each), highlight
the area you're in, and put the keyboard where you'd type.

**Architecture:** A new mixin `remote.js` (`remoteMethods`) holds the whole feature: `zoneKey(c)` runs the four
commands (heard by the main copy, or the drag strip while the board is hidden), `zoneBorder(zone)` edits the
layout's frame borders, and `zoneTake(cx)` runs in every copy's render and takes the keyboard when the shared
`pipeline.zone` is newer than what that copy last took. The fork gains `web.focus {id}` / `web.blur` so a web
page can take and give back the keyboard.

**Tech Stack:** Herdr GPUI mods (JS), herdr-app fork (Rust, objc2), keys.json.

## Global Constraints

- Keys only in `layout:pipeline`: `cmd-alt-left|right|up|down` → `pipeline-board.zone-left|right|up|down`.
- Shared state: `pipeline.zone = { zone: "nav" | "main" | "right", at: <ms> }`.
- The highlight is the layout nodes' `border` (`hive-card`, `work-stack`, `dock-card`), width 2, Hive gold
  `#f2b33d`; others back to their own (`dock-card` `{width:1,color:"#ffffff0a"}`, the rest none). It shows on
  a zone key and clears 4 s after the last one (a stale outline after a click is worse than none).
  (Deviation from the spec's wavy outline: a native border is the only thing drawn over a web page.)
- Safe-edit rule for mod files (`.new`, `node --check` via `/tmp/claude-501/chk.mjs`, `mv`), install by copying to
  `~/.config/herdr-app/mods/pipeline-board/` and `herdr-app check`.
- Fork: never push `origin`; commits only.

---

### Task 1: Fork `web.focus` / `web.blur`

**Files:** `~/Documents/projects/herdr-app/src/web.rs`, `src/commands.rs`, `src/window.rs`, `defaults/AGENTS.md`

- [ ] In `web::run`, before the page lookup:
  ```rust
  if name == "web.blur" {
      for p in h.pages.values() { p.release_keyboard(); }
      return Ok(());
  }
  ```
  and in the match: `"web.focus" => page.focus(),`.
- [ ] `Page::focus` (mac): `if let Some(w) = self.clip.window() { w.makeFirstResponder(Some(&self.web)); }`
  (stub: empty).
- [ ] commands.rs: `cmd("web.focus", &[req("id")], "Give a web block's page the keyboard.")`,
  `cmd("web.blur", &[], "Take the keyboard back from any web page.")`. window.rs: add both to the web arm.
- [ ] AGENTS.md: one line for each beside `web.eval`.
- [ ] `cargo build --release --locked`, `cargo test --release --locked` (guide test passes), install (backup, copy
  over `Herdr`, codesign), commit.

### Task 2: `remote.js` + keys

**Files:** Create `mods/pipeline-board/remote.js`; modify `main.js` (import + mixin, both command loops, render
hook), `keys.json` (live and repo copy if tracked).

- [ ] `zoneKey(c)`:
  - `zone-left/right`: order `["nav","main","right"]`, from `shared("pipeline.zone")?.zone ?? "main"`; stop at the
    ends. Into `nav` while `hiveHidden()`: `toggleHive()`. Into `right` while `!this.dockIsOpen()`:
    `setShared("pipeline.sideOp", {op:"toggle-right", at})`. Leaving `right`: `run("web.blur")`. Then
    `setShared("pipeline.zone", {zone, at: Date.now()})` and `this.zoneBorder(zone)`.
  - `zone-up/down` (d = ∓1): `nav` → `setShared("pipeline.navKey", {d, at})`; `right` → next/previous tab, wrapping
    (`this.selectTabN`); `main` → when a chat is showing (`shared("pipeline.sessSel")`), the previous/next of
    `pipeline.sessOpen` (or of `this.sessions` when fewer than two are open), via `openSession`. Each also
    re-shows the border.
- [ ] `zoneBorder(zone)`: `editLayout` setting the three nodes' borders (`work-stack` also `radius: 18`), then a
  4 s timer that clears them back (cancelled by the next key).
- [ ] `zoneTake(cx)` (every copy, from `render`): if `z.at > (this.zoneAt ?? bornAt)`:
  - `right`: `part === "session" && side === "right"` → `this.sessReply?.focus?.()`; main copy with an active web
    tab → `run("web.focus", {id: activeWeb()})`.
  - `main`: main copy → chat showing: `this.sessReply?.focus?.()`; else `this.mainFocus.focus()`.
  - `nav`: sidebar copy → `this.navFocus.focus()`.
  and sets `this.zoneAt = z.at`.
- [ ] Wire: `main.js` `render` wraps the sidebar / main copies' element with `track_focus` of their handle
  (created lazily with `cx.focus_handle()`), and calls `this.zoneTake(cx)`. Both command loops: `zone-*` →
  `this.zoneKey(c)` (drag strip only while `dash()`).
- [ ] keys.json `layout:pipeline`: the four bindings.
- [ ] check, install, commit.

### Task 3: Nav highlight and ↑/↓/Enter

**Files:** `main.js` `sidebar()`.

- [ ] Build `rows` in order: the places (`[key, go]`), the open favorites (`fav-i`, `reopen(f)`), Settings.
  Keep `this.navRows = rows`.
- [ ] `this.navKeyAt`/`this.navCur` (row id): `pipeline.navKey` newer → move `navCur` by `d` (clamped; starts at
  the selected place). Plain ↑/↓ while `navFocus` is focused do the same; Enter runs the row's `go`; Esc →
  `setShared("pipeline.zone", {zone:"main", at})`.
- [ ] The row with `navCur` (only while `navFocus.is_focused()`) gets `.border(1).border_color(O.fg + "66")`.
- [ ] check, install, commit.

### Task 4: Try it

- [ ] Restart Herdr (Dylan) for `web.focus`. Then by hand per the spec's Testing; ask Dylan, no screenshots.
