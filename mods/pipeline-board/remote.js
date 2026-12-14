// The keyboard remote (keys.json, layout:pipeline): ⌘⌥←/→ move between the nav, the main page and the right
// panel, ⌘⌥↑/↓ through what's in the one you're in. The area you land on is outlined for a moment and takes the
// keyboard (a chat's message box, a web page, the nav's rows). Mixed into PipelineBoard by main.js.
// The copy hearing the key (the main board, or the drag strip while the board is hidden) sets shared
// "pipeline.zone"; each copy, drawing, takes the keyboard when that's newer than what it last took.
import { run, shared, setShared, props, home } from "herdr";
import { readFile } from "fs/promises";
import { div } from "gpui-kit";
import { O, R, isLight } from "./look.js";
import { squiggled } from "./squiggle.js";
import { setPageKb, trackFocus } from "./ui.js";
import { editLayout, hiveHidden, toggleHive } from "./main.js";
import { rightTabs, activeWeb } from "./righttabs.js";
import { openSession, archived } from "./sessions.js";

const ZONES = ["nav", "main", "right"];
// How long the outline stays before it fades (over 500 ms).
const GLOW_MS = 1000;
// Each area's frame in the layout (for its shadow).
const FRAMES = { nav: "hive-card", main: "work-stack", right: "dock-card" };
// Whether this Herdr has layout.style (its herdr.d.ts, rewritten on every start, names it).
let styleOk = null;
const canStyle = () => {
  if (styleOk === null) { styleOk = false; readFile(`${home()}/.config/herdr-app/herdr.d.ts`, "utf8").then((t) => { styleOk = /layout\.style/.test(String(t)); }).catch(() => {}); }
  return styleOk;
};

export const zoneNow = () => shared("pipeline.zone")?.zone ?? "main";

// A press inside a text box (Input / Textarea): noted, so the area's own click doesn't take the keyboard
// back from it. Every text box made through gpui-base notes it (patched once, in main.js).
let typingAt = 0;
export const markTyping = () => { typingAt = Date.now(); };
export function patchTextBoxes(base) {
  // Every text box's state starts listening for focus as it's made (the focus ring, ui.js, shows it).
  for (const name of ["InputState", "TextareaState"]) {
    const S = base?.[name];
    if (!S?.new || S.new.__hive) continue;
    const made = S.new;
    try {
      const wrapped = (...a) => trackFocus(made.apply(S, a));
      wrapped.__hive = true;
      S.new = wrapped;
    } catch {}
  }
  for (const name of ["Input", "Textarea"]) {
    const C = base?.[name];
    if (!C?.new || C.new.__hive) continue;
    const made = C.new;
    try {
      const wrapped = (...a) => { const el = made.apply(C, a); return el?.on_mouse_down ? el.on_mouse_down("left", () => markTyping()) : el; };
      wrapped.__hive = true;
      C.new = wrapped;
    } catch {}
  }
}

export const remoteMethods = {
  zoneKey(c) {
    const at = Date.now(), now = zoneNow();
    // The top bar: ⌘⌥↑ goes up to it from anywhere, ⌘⌥↓ (or Esc) back down to where you were;
    // while on it, ⌘⌥←/→ step through its tools and tabs (as plain ←/→ do) and Enter presses one.
    if (c === "zone-up") {
      if (now !== "top") setShared("pipeline.zonePrev", now);
      setShared("pipeline.zone", { zone: "top", at });
      return this.zoneBorder("top");
    }
    if (now === "top") {
      if (c === "zone-down") return this.topLeave();
      setShared("pipeline.topKey", { d: c === "zone-left" ? -1 : 1, at });
      return this.zoneBorder("top");
    }
    if (c === "zone-left" || c === "zone-right") {
      const zone = ZONES[Math.max(0, Math.min(ZONES.length - 1, ZONES.indexOf(now) + (c === "zone-left" ? -1 : 1)))];
      if (zone === "nav" && hiveHidden()) toggleHive();
      if (zone === "right" && !this.dockIsOpen()) setShared("pipeline.sideOp", { op: "toggle-right", at });
      // Leaving a web page: it gives the keyboard back to Herdr first.
      if (now === "right" && zone !== "right" && activeWeb()) { try { run("web.blur"); } catch {} }
      setShared("pipeline.zone", { zone, at });
      return this.zoneBorder(zone);
    }
    // ⌘⌥↓ in an area: the next row (nav), tab (right panel) or chat (main).
    const d = 1;
    if (now === "nav") setShared("pipeline.navKey", { d, at });
    else if (now === "right") {
      const st = rightTabs(), n = st.tabs.length;
      if (n) this.selectTabN(((st.tabs.findIndex((t) => t.key === st.active) + d + n) % n) + 1);
      setShared("pipeline.zone", { zone: "right", at });
    } else if (now === "main" && shared("pipeline.sessSel")) {
      // The previous / next chat: the open ones (its tabs), or the Chats list when fewer are open.
      const open = shared("pipeline.sessOpen") ?? [];
      const list = open.length > 1 ? open : (this.sessions ?? []).filter((s) => !archived().has(s.id));
      const i = list.findIndex((s) => s.id === shared("pipeline.sessSel"));
      const next = list[i < 0 ? 0 : Math.max(0, Math.min(list.length - 1, i + d))];
      if (next) openSession(next);
      setShared("pipeline.zone", { zone: "main", at });
    }
    this.zoneBorder(now);
  },

  // The area lights up: each copy drawing it lays a thin soft outline over itself (zoneGlow), which fades.
  // (Not the layout's border: that takes room, so the page moved, and every change rebuilt the views.)
  zoneBorder(zone) {
    setShared("pipeline.zoneLit", { zone, at: Date.now() });
    // And a shadow round it from Herdr (layout.style: drawn in the gap, so it lifts the area without
    // taking room or dimming the others), gone with the edge.
    if (!canStyle()) return;
    const style = (id, shadow) => { try { run("layout.style", shadow ? { id, shadow } : { id }); } catch {} };
    for (const [z, id] of Object.entries(FRAMES)) style(id, z === zone ? "2xl" : null);
    this.zoneShadowT = this.renderCx?.timer.after(GLOW_MS + 500, () => style(FRAMES[zone], null));
  },

  // (Once, by the board: the gold borders an older remote put in the layout come out.)
  zoneCleanup() {
    if (this.zoneCleaned || props()?.part !== "main") return;
    this.zoneCleaned = true;
    editLayout((tree) => {
      const find = (n, id) => (n?.id === id ? n : (n?.children ?? []).map((c) => find(c, id)).find(Boolean) ?? null);
      let changed = false;
      for (const id of ["hive-card", "work-stack", "dock-card"]) {
        const n = find(tree, id);
        if (!String(n?.border?.color ?? "").startsWith("#f2b33d")) continue;
        if (id === "dock-card") n.border = { width: 1, color: isLight() ? "#00000012" : "#ffffff0a" }; else delete n.border;
        changed = true;
      }
      return changed ? undefined : false;
    }).catch(() => null);
  },

  // This copy's outline, when the lit area is the one it draws: over `el`, taking no room; fades out.
  zoneGlow(el, area) {
    // While moving (the keys hold an area, not a box), that area keeps a softer outline.
    const z = shared("pipeline.zone");
    // (Wavy, like every selection in Hive: the area the keys are on is outlined with a squiggle.)
    const wavy = (color) => squiggled(el, `zone-${area}`, (this.zoneSz ??= {}), color, { r: 18, inset: 2, amp: 1.3, period: 14 });
    if (z && z.zone === area && !z.quiet && !z.into && el?.child) return wavy(O.fg + "80");
    const lit = shared("pipeline.zoneLit");
    if (!lit || lit.zone !== area || !el?.child) return el;
    const age = Date.now() - lit.at;
    if (age > GLOW_MS + 600) return el;
    if (this.glowAt !== lit.at) {
      this.glowAt = lit.at;
      this.glowT = [this.renderCx?.timer.after(GLOW_MS, (cx) => cx.notify()), this.renderCx?.timer.after(GLOW_MS + 650, (cx) => cx.notify())];
    }
    // A soft white edge (the theme's own text colour), not a coloured one; gone once the moment's over.
    return age < GLOW_MS ? wavy(O.fg + "bf") : el;
  },

  // The nav's keyboard row (the sidebar copy): `this.navRows` ([{ id, go }], built by sidebar()), `this.navCur`
  // (the highlighted row's id; starts on the place you're in).
  navMove(d) {
    const rows = this.navRows ?? [];
    if (!rows.length) return;
    let i = rows.findIndex((r) => r.id === this.navCur);
    if (i < 0) i = Math.max(0, rows.findIndex((r) => r.on));
    else i = Math.max(0, Math.min(rows.length - 1, i + d));
    this.navCur = rows[i].id;
  },
  // Moving with plain keys: whichever area holds the keyboard (its plain handle, not a box) hears them.
  // ←/→ between the nav, the page and the right panel, ↑ up to the top bar; Enter goes in (a chat's box,
  // a web page); the nav and the top bar step through their own rows first.
  zoneKeyDown(e, cx, area) {
    if (area === "top") return this.topKeyDown(e, cx);
    if (area === "nav") {
      // On the row of place icons ←/→ walk along it; anywhere else → goes over to the page.
      const icons = (this.navRows ?? []).filter((r) => r.id.startsWith("navi-") && r.id !== "navi-settings");
      const ii = icons.findIndex((r) => r.id === this.navCur);
      if ((e.key === "left" || e.key === "right") && ii >= 0 && this.zoneFocus?.is_focused()) {
        const ni = ii + (e.key === "left" ? -1 : 1);
        if (ni >= 0 && ni < icons.length) { this.navCur = icons[ni].id; cx.stop_propagation(); return cx.notify(); }
      }
      if (e.key === "right" && this.zoneFocus?.is_focused()) { this.zoneKey("zone-right"); cx.stop_propagation(); return cx.notify(); }
      // ↓ from the icons drops to the list under them (not along the icons).
      if (e.key === "down" && ii >= 0 && this.zoneFocus?.is_focused()) {
        const rows = this.navRows ?? [], first = rows.findIndex((r) => !r.id.startsWith("navi-") || r.id === "navi-settings");
        if (first >= 0) { this.navCur = rows[first].id; cx.stop_propagation(); return cx.notify(); }
      }
      // ↑ from the list's first row goes back to the place you're on in the icons.
      if (e.key === "up" && this.zoneFocus?.is_focused() && ii < 0 && icons.length) {
        const rows = this.navRows ?? [], i = rows.findIndex((r) => r.id === this.navCur);
        if (i > 0 && rows[i - 1].id.startsWith("navi-")) { this.navCur = (icons.find((r) => r.on) ?? icons[0]).id; cx.stop_propagation(); return cx.notify(); }
      }
      return this.navKeyDown(e, cx);
    }
    if (!this.zoneFocus?.is_focused()) return;
    // On a board, the keys can go into it and walk its tickets (boardKeys); on any other page, through
    // its tabs, buttons and rows (pageKeyDown).
    if (area === "main" && (this.boardKeyDown(e, cx) || this.pageKeyDown(e, cx))) { cx.stop_propagation(); return cx.notify(); }
    // A page in the right panel (New tab, Calendar) walks the same way.
    if (area === "right" && this.pageRows && this.pageKeyDown(e, cx)) { cx.stop_propagation(); return cx.notify(); }
    if (e.key === "left") this.zoneKey("zone-left");
    else if (e.key === "right") this.zoneKey("zone-right");
    else if (e.key === "up") this.zoneKey("zone-up");
    else if (e.key === "enter") setShared("pipeline.zone", { zone: area, at: Date.now(), into: true });
    else return;
    cx.stop_propagation();
    cx.notify();
  },

  // The board's tickets by keyboard. Each draw records the cards in order, a list per column (kbPush);
  // with the page holding the keyboard, Enter or ↓ goes into the board (the first card is ringed), then
  // ←/→ move between columns, ↑/↓ within one, Enter opens the ticket; Esc, or going past an edge, steps
  // back out to the board as a whole.
  kbPush(c, col) {
    const cols = (this.kbCols ??= []);
    let l = cols.find((x) => x.col === col);
    if (!l) { l = { col, cards: [] }; cols.push(l); }
    l.cards.push(c);
  },
  kbRing(c) { return Boolean(this.kbOn && this.kbCard === c.id && props()?.part === "main"); },
  boardKeyDown(e, cx) {
    const cols = (this.kbCols ?? []).filter((l) => l.cards.length);
    const onBoard = this.onBoard?.() && this.kbScope === this.scopeOf() && this.boardViewOf(this.scopeOf()) !== "graph" && !shared("pipeline.ticketOpen");
    if (!onBoard || !cols.length) { this.kbOn = false; return false; }
    // On the board's own controls (view, sort, milestone…): the page walk has them, and ↓ past the last
    // comes back down onto the tickets.
    if (!this.kbOn && this.pageOn) {
      const rows = this.pageRows ?? [], last = rows.length && rows[rows.length - 1].id === this.pageCur;
      if (!(e.key === "down" && last)) return false;
      this.pageOn = false; this.kbOn = true;
      return true;
    }
    const where = () => { for (let i = 0; i < cols.length; i++) { const j = cols[i].cards.findIndex((c) => c.id === this.kbCard); if (j >= 0) return [i, j]; } return null; };
    if (!this.kbOn) {
      if (e.key !== "enter" && e.key !== "down") return false;
      this.kbOn = true;
      if (!where()) this.kbCard = cols[0].cards[0].id;
      return true;
    }
    const at = where() ?? [0, 0];
    let [i, j] = at;
    // Stepping out (Esc, or past an edge) lands on the board as a whole: the page lit, the keys back to
    // moving between areas. It never jumps straight to the next area.
    const out = () => { this.kbOn = false; this.zoneBorder("main"); return true; };
    if (e.key === "escape") return out();
    // (Opening it: the ticket page's own stops take the keys; Esc comes back here.)
    if (e.key === "enter" || e.key === "space") { const c = cols[i]?.cards[j]; if (c) this.openTicket(c); this.kbOn = false; this.pageOn = true; this.pageCur = null; return true; }
    // ↑ from a column's top ticket: up onto the board's controls (the last one), still inside the board.
    if (e.key === "up" && j === 0 && (this.pageRows ?? []).length) { this.kbOn = false; this.pageOn = true; this.pageCur = this.pageRows[this.pageRows.length - 1].id; return true; }
    if (e.key === "up") { if (j === 0) return out(); j -= 1; }
    else if (e.key === "down") j = Math.min(cols[i].cards.length - 1, j + 1);
    else if (e.key === "left" || e.key === "right") {
      const ni = i + (e.key === "left" ? -1 : 1);
      if (ni < 0 || ni >= cols.length) return out();
      i = ni; j = Math.min(j, cols[i].cards.length - 1);
    } else return true;
    this.kbCard = cols[i].cards[j].id;
    return true;
  },

  // Any page: Enter or ↓ goes in (the first stop ringed), ↑/↓ (and ←/→) step through its stops in the
  // order drawn, Enter presses one; Esc, or ↑ from the first, steps back out to the page as a whole.
  pageKeyDown(e, cx) {
    if (this.kbOn) return false; // (the board's tickets have the keys)
    // A ticket open over the board: Esc (from anywhere on it) goes back, onto the ticket you opened.
    if (e.key === "escape" && props()?.part === "main" && shared("pipeline.ticketOpen")) {
      // One step back: the ticket before (a stack), else the page it was opened on.
      this.ticketBack();
      if (shared("pipeline.ticketOpen")) { this.pageCur = null; return true; }
      this.pageOn = false; this.kbOn = Boolean(this.kbCard);
      return true;
    }
    const rows = this.pageRows ?? [];
    if (!rows.length) { this.pageOn = false; return false; }
    const out = () => { this.pageOn = false; this.zoneBorder(props()?.part === "main" ? "main" : "right"); return true; };
    if (!this.pageOn) {
      if (e.key !== "enter" && e.key !== "down") return false;
      this.pageOn = true;
      if (!rows.some((r) => r.id === this.pageCur)) this.pageCur = rows[0].id;
      return true;
    }
    let i = rows.findIndex((r) => r.id === this.pageCur);
    if (i < 0) { this.pageCur = rows[0].id; return true; }
    // An open menu (a project property's): Esc shuts it, back on what opened it.
    // A PR open on a project's PRs page: Esc goes back to the list.
    if (e.key === "escape" && this.projPrSel?.[this.scopeOf?.()] && props()?.part === "main") { delete this.projPrSel[this.scopeOf()]; this.pageCur = null; return true; }
    if (e.key === "escape" && this.ovEdit) { this.pageCur = `ovt-${this.ovEdit}`; this.ovEdit = null; return true; }
    if (e.key === "escape") return out();
    if (e.key === "enter" || e.key === "space") { rows[i].go(cx); return true; }
    if (e.key === "up" || e.key === "left") { if (i === 0) return out(); i -= 1; }
    else if (e.key === "down" || e.key === "right") i = Math.min(rows.length - 1, i + 1);
    else return true;
    this.pageCur = rows[i].id;
    return true;
  },

  // Draws a page whose tabs, buttons and rows join the keyboard walk (the right panel's pages; the main
  // page does the same around mainView).
  walkPage(build) {
    this.pageNext = [];
    setPageKb((id, go, el) => this.pageItem(id, go, el));
    try { return build(); } finally { setPageKb(null); this.pageRows = this.pageNext; this.pageNext = null; }
  },

  // Plain ↑/↓, Enter and Esc while the nav has the keyboard.
  navKeyDown(e, cx) {
    if (props()?.part !== "sidebar" || !this.zoneFocus?.is_focused()) return;
    // (↑ on the first row goes up to the top bar.)
    if (e.key === "up" && (this.navRows ?? []).findIndex((r) => r.id === this.navCur) <= 0) this.zoneKey("zone-up");
    else if (e.key === "up" || e.key === "down") this.navMove(e.key === "up" ? -1 : 1);
    else if (e.key === "enter") (this.navRows ?? []).find((r) => r.id === this.navCur)?.go();
    else if (e.key === "escape") setShared("pipeline.zone", { zone: "main", at: Date.now() });
    else return;
    cx.stop_propagation();
    cx.notify();
  },

  // The top bar's keyboard row (its copy): `this.topRows` ([{ id, go }], in the order drawn), `this.topCur`.
  // topStart begins a drawing (and applies ⌘⌥←/→ heard by another copy); topItem registers one and rings it.
  topStart() {
    this.topRows = this.topNext ?? this.topRows ?? [];
    this.topNext = [];
    const k = shared("pipeline.topKey");
    if (k && k.at > (this.topKeyAt ?? this.bornAt ?? 0)) { this.topKeyAt = k.at; this.topMove(k.d); }
  },
  topItem(id, go, el) {
    if (props()?.where !== "title") return el;
    (this.topNext ??= []).push({ id, go });
    if (!(this.topCur === id && this.zoneFocus?.is_focused())) return el;
    // A ring drawn over it (taking no room).
    return el.relative().child(div().absolute().top(0).left(0).size_full().rounded(R.md).border(1.5).border_color(O.fg + "b3"));
  },
  topMove(d) {
    const rows = this.topRows ?? [];
    if (!rows.length) return;
    const i = rows.findIndex((r) => r.id === this.topCur);
    this.topCur = rows[i < 0 ? 0 : Math.max(0, Math.min(rows.length - 1, i + d))].id;
  },
  topLeave() {
    setShared("pipeline.zone", { zone: shared("pipeline.zonePrev") ?? "main", at: Date.now() });
  },
  // Plain ←/→, Enter and Esc while the top bar has the keyboard. Enter presses it and goes back down
  // (to where it opened, or where you were).
  topKeyDown(e, cx) {
    if (!this.zoneFocus?.is_focused()) return;
    if (e.key === "left" || e.key === "right") this.topMove(e.key === "left" ? -1 : 1);
    else if (e.key === "enter" || e.key === "space") { (this.topRows ?? []).find((r) => r.id === this.topCur)?.go(); this.topLeave(); }
    else if (e.key === "escape" || e.key === "down") this.topLeave();
    else return;
    cx.stop_propagation();
    cx.notify();
  },

  // Clicking into a chat's box counts as being in that area (quietly: nothing lights up or moves).
  zoneHere() {
    const part = props()?.part;
    const zone = part === "session" && props()?.side === "right" ? "right" : part === "main" ? "main" : null;
    if (zone && zoneNow() !== zone) setShared("pipeline.zone", { zone, at: Date.now(), quiet: true });
  },

  // A click into an area: it's the selected one now (no outline: that's only for the keys).
  zoneClick(zone) {
    if (zoneNow() !== zone) setShared("pipeline.zone", { zone, at: Date.now(), quiet: true });
    // The click also gives the area the keys (so plain arrows move straight away), unless it landed in a
    // text box (that just took the keyboard itself: its press comes first, see markTyping).
    if ((zone === "main" || zone === "nav") && Date.now() - typingAt > 80) { try { this.zoneFocus?.focus(); } catch {} }
  },

  // Each copy, drawing: take the keyboard if the zone moved to the area this copy draws.
  zoneTake(cx) {
    this.zoneCleanup();
    const z = shared("pipeline.zone");
    if (!z || z.at <= (this.zoneAt ?? this.bornAt ?? 0)) return;
    this.zoneAt = z.at;
    if (z.quiet) return;
    // Moving the keyboard isn't allowed while drawing (it threw, and the view showed "could not be
    // rendered"): it's done just after, from a timer, which then draws again (the nav's ring follows).
    this.zoneTakeT = cx.timer.after(0, (cx) => {
      const part = props()?.part;
      try {
        // Landing on an area (moving): its copy holds a plain handle, so ←/→/↑ keep moving and Enter goes in.
        // Going in (z.into): a chat's message box, or a web page, takes the keyboard (typing again).
        if (z.zone === "right") {
          if (!z.into) { if (props()?.tabsBar) this.zoneFocus?.focus(); }
          else if (part === "session" && props()?.side === "right") this.sessReply?.focus?.();
          // A web tab: the panel's header copy (always drawn) hands the page the keyboard.
          else if (props()?.tabsBar && activeWeb()) run("web.focus", { id: activeWeb() });
          // A page (New tab, Calendar): its own handle takes the keys, on its first stop.
          else if ((part === "newtab" || part === "calendar" || part === "pr") && props()?.side === "right") {
            this.zoneFocus?.focus(); this.pageOn = true; this.pageCur = this.pageRows?.[0]?.id ?? null;
          }
        } else if (z.zone === "main" && part === "main") {
          if (z.into && this.currentView?.() === "bots" && shared("pipeline.sessSel") && this.sessReply?.focus) this.sessReply.focus();
          else this.zoneFocus?.focus();
        } else if (z.zone === "top" && part === "drag" && props()?.where === "title") {
          this.zoneFocus?.focus();
          // (Starts on the tab you're on, else the first tool.)
          this.topCur = (this.topRows ?? []).find((r) => r.id === `rc-${shared("pipeline.recentCur")}`)?.id ?? this.topRows?.[0]?.id ?? null;
        } else if (z.zone === "nav" && part === "sidebar") { this.zoneFocus?.focus(); this.navCur = null; this.navMove(0); }
      } catch (e) { console.log(`[remote] ${e?.message ?? e}`); }
      cx.notify();
    });
  },
};
