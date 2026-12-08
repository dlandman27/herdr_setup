// Home: a bento of boxes Dylan picks, the page Hive opens on (docs/superpowers/specs/2026-12-08-home-bento-design.md).
// One layout for now (Focus, 4 columns); each slot holds a box from the catalogue, as a Hive card or in
// its colour. Choices live in shared "pipeline.home" = { layout, slots: { [slot]: { box, look } }, pin }.
// Edit (top right) makes every box pokeable: a click opens a menu of boxes and Card / Colour. Mixed into
// PipelineBoard.
import { div, svg } from "gpui-kit";
import { v_flex, h_flex, Input, InputState, Popup } from "gpui-base";
import { shared, setShared, home } from "herdr";
import { O, T, R, MONO, SQ, N as NEUTRAL } from "./look.js";
import * as ui from "./ui.js";
import { sessionNeeds, openIt } from "./needs.js";
import { recentList, reopen } from "./recent.js";
import { newChat } from "./sessions.js";
import { clock24 } from "./island.js";
import { weatherSky, weatherIsLight } from "./weather.js";
import { describe } from "./weather-sky.js";

const GAP = 10, MIN_ROW = 110, NARROW = 700;
const go = (scope, page) => setShared("pipeline.goScope", { scope, page, at: Date.now() });
const DAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];

// The Focus layout: slot → place and size on a 4-column grid, and the box it starts with.
const FOCUS = [
  { id: "a", col: 0, row: 0, w: 2, h: 2, box: "needs" },
  { id: "b", col: 2, row: 0, w: 2, h: 1, box: "ticket" },
  { id: "c", col: 2, row: 1, w: 1, h: 1, box: "clock" },
  { id: "d", col: 3, row: 1, w: 1, h: 1, box: "weather" },
  { id: "e", col: 0, row: 2, w: 2, h: 1, box: "prs" },
  { id: "f", col: 2, row: 2, w: 1, h: 1, box: "pomodoro" },
  { id: "g", col: 3, row: 2, w: 1, h: 1, box: "continue" },
  { id: "h", col: 0, row: 3, w: 4, h: 1, box: "quick" },
];

// What can go in a box (in the Edit menu's order), with its colour when it's in colour.
const BOXES = [
  ["needs", "Needs you", "pipeline-board/icons/inbox"],
  ["ticket", "Current ticket", "pipeline-board/icons/ticket"],
  ["prs", "PRs to review", "pr-review/icons/pr"],
  ["continue", "Continue", "pipeline-board/icons/chat"],
  ["clock", "Clock", "pipeline-board/icons/calendar"],
  ["weather", "Weather", "pipeline-board/icons/sun"],
  ["pomodoro", "Pomodoro", "pipeline-board/icons/timer"],
  ["quick", "Quick chat", "pipeline-board/icons/plus"],
];
const COLOURED = new Set(["needs", "clock", "weather"]);
const CLOCK_BG = "#ece6da", CLOCK_INK = "#1c1b19";

// 2 columns when narrow: each slot at most 2 wide, packed in order into the first row it fits.
function pack(slots, cols) {
  if (cols >= 4) return slots;
  const used = [];
  const free = (c, r, w, h) => { for (let y = r; y < r + h; y++) for (let x = c; x < c + w; x++) if (used[y]?.[x]) return false; return true; };
  return slots.map((s) => {
    const w = Math.min(s.w, cols);
    for (let r = 0; ; r++) for (let c = 0; c + w <= cols; c++) if (free(c, r, w, s.h)) {
      for (let y = r; y < r + s.h; y++) for (let x = c; x < c + w; x++) (used[y] ??= [])[x] = true;
      return { ...s, col: c, row: r, w };
    }
  });
}

const ago = (iso) => {
  const m = Math.floor((Date.now() - Date.parse(iso ?? "")) / 60000);
  if (!(m >= 0)) return "";
  return m < 60 ? `${Math.max(1, m)}m` : m < 1440 ? `${Math.floor(m / 60)}h` : `${Math.floor(m / 1440)}d`;
};

export const bentoMethods = {
  // The Quick chat box (made in init: an input can't be created while rendering).
  bentoInit() {
    this.homeChat = InputState.new({ placeholder: "Ask Claude anything…" });
    this.homeChat.on("change", (_e, cx) => cx.notify());
    this.homeChat.on("submit", (_e, cx) => {
      const text = (this.homeChat.value?.() ?? "").trim();
      if (!text || this.sessBusy === "new") return;
      this.homeChat.set_value?.("");
      newChat(this, cx, shared("pipeline.chatCwd") ?? home(), text);
      go("agents", "running");
    });
  },

  homeConf() {
    const c = shared("pipeline.home") ?? {};
    return { layout: "focus", slots: {}, pin: null, ...c };
  },
  homeSet(patch) { setShared("pipeline.home", { ...this.homeConf(), ...patch }); },
  homeSlot(s) {
    const pick = this.homeConf().slots[s.id] ?? {};
    const box = BOXES.some(([k]) => k === pick.box) ? pick.box : s.box;
    return { box, look: pick.look ?? (COLOURED.has(box) ? "colour" : "card") };
  },

  // ── The boxes' contents ──────────────────────────────────────────────────────────────────────

  // What's waiting on Dylan: chats asking something, then tickets with a ✋.
  homeNeeds() {
    const out = sessionNeeds().map((n) => ({ key: `s-${n.id}`, title: n.title ?? "A Claude chat", text: n.text, open: () => openIt(this, n) }));
    for (const t of this.tickets ?? []) if (t.needs) out.push({ key: `t-${t.id}`, title: `${t.id}${t.title ? ` · ${t.title}` : ""}`, text: t.needs.text,
      open: () => setShared("pipeline.openTicket", { id: t.id }) });
    return out;
  },

  // The ticket Dylan's on: the pinned one, else the newest recent spot that's a ticket or a chat on one.
  homeTicketId() {
    const pin = this.homeConf().pin;
    if (pin) return pin;
    for (const e of recentList()) {
      if (e.open?.ticket) return e.open.ticket;
      if (e.open?.agent?.ticket) return e.open.agent.ticket;
    }
    return null;
  },

  // tone: "card" (Hive's words), "colour" (white words) or "light" (a pale colour: dark words).
  homeBox(key, size, tone) {
    const on = tone !== "card";
    const base = tone === "light" ? CLOCK_INK : "#ffffff";
    const ink = on ? base : O.fg, sub = on ? base + "bf" : O.mutedFg, faint = on ? base + "8c" : O.passive;
    const head = (label, n = null) => h_flex().gap(8).items_center().flex_none()
      .child(div().text_size(T.xs).font_semibold().text_color(sub).child(label.toUpperCase()))
      .when(n != null, (el) => el.child(div().font_family(MONO).text_size(T.xs).text_color(faint).child(String(n))));
    const line = (id, title, meta, onClick, lead = null) => h_flex().id(id).h(34).px(8).gap(10).items_center().rounded(R.md).cursor_pointer()
      .hover((st) => st.bg(on ? base + "1f" : O.hover)).on_click((_e, cx) => { if (!this.homeEditing) { onClick(); cx.notify(); } })
      .when(Boolean(lead), (el) => el.child(lead))
      .child(div().flex_1().min_w(0).truncate().text_size(T.sm).font_medium().text_color(ink).child(title))
      .when(Boolean(meta), (el) => el.child(div().flex_none().max_w(160).truncate().text_size(T.xs).text_color(faint).child(meta)));
    const quiet = (text) => div().text_size(T.sm).text_color(sub).child(text);
    const rows = Math.max(1, Math.floor((size.h - 56) / 36));

    if (key === "needs") {
      const list = this.homeNeeds();
      return v_flex().size_full().gap(8)
        .child(head("Needs you", list.length || null))
        .when(!list.length, (el) => el.child(v_flex().flex_1().justify_center().gap(4)
          .child(div().text_size(T.xl).font_semibold().text_color(ink).child("All clear"))
          .child(quiet("Nothing's waiting on you."))))
        .children(list.slice(0, rows).map((n) => line(`hn-${n.key}`, n.title, n.text, n.open)))
        .when(list.length > rows, (el) => el.child(div().text_size(T.xs).text_color(faint).child(`and ${list.length - rows} more`)));
    }

    if (key === "ticket") {
      const id = this.homeTicketId(), pinned = Boolean(this.homeConf().pin);
      let c = null;
      try { c = id ? this.cards().find((x) => x.id === id) : null; } catch {}
      const t = (this.tickets ?? []).find((x) => x.id === id);
      if (!id) return v_flex().size_full().gap(8).child(head("Current ticket"))
        .child(quiet("Nothing in progress."))
        .child(div().id("ht-issues").text_size(T.sm).text_color(ink).cursor_pointer().hover((st) => st.text_color(sub))
          .on_click((_e, cx) => { if (!this.homeEditing) { go("all", "board"); cx.notify(); } }).child("Open My issues →"));
      const stage = t ? this.stages?.stages?.[t.stage]?.label ?? t.stage : c?.linearStatus ?? c?.label ?? null;
      const pr = (c?.prs ?? t?.prs ?? [])[0];
      const bot = Object.values(t?.agents ?? {})[0];
      return v_flex().id("ht-open").size_full().gap(6).cursor_pointer()
        .on_click((_e, cx) => { if (!this.homeEditing) { setShared("pipeline.openTicket", { id }); cx.notify(); } })
        .child(head(pinned ? "Pinned ticket" : "Current ticket"))
        .child(h_flex().gap(8).items_center().min_w(0)
          .child(div().flex_none().font_family(MONO).text_size(T.sm).text_color(sub).child(id))
          .child(div().flex_1().min_w(0).truncate().text_size(T.md).font_semibold().text_color(ink).child(c?.title ?? t?.title ?? "")))
        .child(h_flex().gap(10).items_center().text_size(T.sm).text_color(sub)
          .when(Boolean(stage), (el) => el.child(div().child(stage)))
          .when(Boolean(pr?.url), (el) => el.child(div().child(`PR #${String(pr.url).split("/").pop()}`)))
          .child(div().flex_1())
          .when(Boolean(bot), (el) => el.child(div().id("ht-chat").h(26).px(10).rounded_full().flex().items_center().cursor_pointer()
            .bg(on ? base + "26" : O.fg + "14").hover((st) => st.bg(on ? base + "40" : O.fg + "24")).text_size(T.xs).text_color(ink)
            .on_click((_e, cx) => { cx.stop_propagation(); if (!this.homeEditing) { setShared("pipeline.sideOp", { op: "chat", side: "right", view: { agent: { addr: bot, ticket: id, who: id, key: `${id}-${bot}`, role: "assistant" } }, at: Date.now() }); cx.notify(); } })
            .child("Chat"))));
    }

    if (key === "prs") {
      const list = shared("pipeline.deskPrs") ?? [];
      return v_flex().size_full().gap(6)
        .child(head("PRs to review", list.length || null))
        .when(!list.length, (el) => el.child(quiet("Nothing to review.")))
        .children(list.slice(0, rows).map((p, i) => line(`hp-${i}`, p.title ?? `#${p.number}`, ago(p.at ?? p.updated) || p.repo,
          () => { setShared("pipeline.prSel", p.id); go("prs", "review"); },
          svg("mods/pr-review/icons/pr.svg").size(14).flex_none().text_color(on ? ink : "#22c55e"))));
    }

    if (key === "continue") {
      const list = recentList().filter((e) => e.open?.session || e.open?.agent);
      return v_flex().size_full().gap(6)
        .child(head("Continue"))
        .when(!list.length, (el) => el.child(quiet("No chats yet.")))
        .children(list.slice(0, rows).map((e, i) => line(`hc-${i}`, e.title ?? "Chat", null, () => reopen(e),
          svg("mods/pipeline-board/icons/chat.svg").size(14).flex_none().text_color(sub))));
    }

    if (key === "clock") {
      const d = new Date(), h = d.getHours(), h24 = clock24();
      const big = Math.max(28, Math.min(72, Math.round(size.h * 0.34)));
      return v_flex().size_full().justify_center().gap(2)
        .child(h_flex().items_end().gap(6)
          .child(div().font_family(MONO).text_size(big).font_semibold().text_color(ink)
            .child(`${h24 ? String(h).padStart(2, "0") : String(h % 12 || 12)}:${String(d.getMinutes()).padStart(2, "0")}`))
          .when(!h24, (el) => el.child(div().pb(Math.round(big * 0.18)).text_size(T.sm).font_semibold().text_color(sub).child(h < 12 ? "AM" : "PM"))))
        .child(div().text_size(T.sm).text_color(sub).child(`${DAYS[d.getDay()]} ${d.getDate()} ${MONTHS[d.getMonth()]}`));
    }

    if (key === "weather") {
      const p = shared("pipeline.weatherPlace"), w = shared("pipeline.weatherNow");
      const fresh = p && w && w.place === p.name;
      if (!fresh) return v_flex().id("hw-set").size_full().justify_center().gap(4).cursor_pointer()
        .on_click((_e, cx) => { if (!this.homeEditing) { go("settings", "settings"); cx.notify(); } })
        .child(head("Weather")).child(quiet(p ? "Fetching the weather…" : "Set your city in Settings →"));
      return v_flex().size_full().justify_center().gap(2)
        .child(div().text_size(Math.max(28, Math.min(64, Math.round(size.h * 0.32)))).font_semibold().text_color(ink).child(w.temp != null ? `${Math.round(w.temp)}°` : "–"))
        .child(div().text_size(T.sm).text_color(sub).child(describe(w.code)))
        .child(div().text_size(T.xs).text_color(faint).child(p.name));
    }

    if (key === "pomodoro") return v_flex().size_full().justify_center().child(this.liveArea(false) ?? div());

    if (key === "quick") {
      return v_flex().size_full().gap(8).justify_center()
        .child(head("Quick chat"))
        .child(h_flex().h(40).px(12).gap(10).items_center().rounded(R.md).bg(on ? base + "1a" : O.fg + "0d").border(1).border_color(on ? base + "33" : O.cardEdge)
          .child(svg("mods/pipeline-board/icons/chat.svg").size(14).flex_none().text_color(sub))
          .child(this.homeChat ? Input.new(this.homeChat).flex_1().h_full().text_size(T.sm).text_color(ink) : div().flex_1())
          .child(div().flex_none().text_size(T.xs).text_color(faint).child(this.sessBusy === "new" ? "Starting…" : "↵ to start")));
    }
    return div();
  },

  // The colour a box takes in its "Colour" look.
  homeColour(key) {
    const tint = (k) => this.placeTint?.(k) ?? O.fg;
    return { needs: O.needs, clock: CLOCK_BG, weather: weatherSky().hex, ticket: tint("board"), prs: tint("prs"),
      continue: tint("agents"), pomodoro: "#c75592", quick: tint("agents") }[key] ?? O.fg;
  },

  // The Edit menu for one slot: every box, then Card / Colour (and Pin for the ticket box).
  homeMenu(s, cur) {
    const set = (patch) => this.homeSet({ slots: { ...this.homeConf().slots, [s.id]: { ...cur, ...patch } } });
    const item = (id, label, on, onClick, icon = null) => h_flex().id(id).h(32).px(8).gap(10).items_center().rounded(R.md).cursor_pointer()
      .hover((st) => st.bg(O.hover)).on_click((_e, cx) => { cx.stop_propagation(); onClick(); cx.notify(); })
      .when(Boolean(icon), (el) => el.child(svg(`mods/${icon}.svg`).size(14).flex_none().text_color(O.mutedFg)))
      .child(div().flex_1().text_size(T.sm).text_color(O.fg).child(label))
      .when(on, (el) => el.child(div().text_size(T.sm).text_color(O.fg).child("✓")));
    const pin = this.homeConf().pin, here = this.homeTicketId();
    return v_flex().id(`hm-menu-${s.id}`).mt(6).w(230).p(6).gap(2).rounded(R.card).bg(O.card).border(1).border_color(O.cardEdge).shadow_lg()
      .on_mouse_down_out((_e, cx) => { this.homeMenuOpen = null; cx.notify(); })
      .child(div().px(8).pt(4).pb(2).child(ui.label("SHOW")))
      .children(BOXES.map(([k, l, icon]) => item(`hm-${s.id}-${k}`, l, cur.box === k, () => set({ box: k, look: COLOURED.has(k) ? "colour" : "card" }), icon)))
      .child(div().my(4).h(1).bg(O.border))
      .child(div().px(8).pt(2).pb(2).child(ui.label("LOOK")))
      .child(item(`hm-${s.id}-card`, "Card", cur.look === "card", () => set({ look: "card" })))
      .child(item(`hm-${s.id}-colour`, "Colour", cur.look === "colour", () => set({ look: "colour" })))
      .when(cur.box === "ticket" && Boolean(pin || here), (el) => el.child(div().my(4).h(1).bg(O.border))
        .child(item(`hm-${s.id}-pin`, pin ? `Unpin ${pin}` : `Pin ${here}`, false, () => this.homeSet({ pin: pin ? null : here }))));
  },

  homeView() {
    const W = this.homeSz?.w ?? 0, H = this.homeSz?.h ?? 0;
    const cols = W && W < NARROW ? 2 : 4;
    const slots = pack(FOCUS, cols);
    const nRows = Math.max(...slots.map((s) => s.row + s.h));
    const rowH = Math.max(MIN_ROW, Math.floor((H - GAP * (nRows - 1)) / nRows));
    const colW = (W - GAP * (cols - 1)) / cols;
    const editing = Boolean(this.homeEditing);
    this.homeSzs ??= {};

    const boxes = !W ? [] : slots.map((s) => {
      const cur = this.homeSlot(s);
      const w = colW * s.w + GAP * (s.w - 1), h = rowH * s.h + GAP * (s.h - 1);
      // Needs you is only in colour while something waits (an orange "All clear" would cry wolf).
      const on = cur.look === "colour" && !(cur.box === "needs" && !this.homeNeeds().length);
      const bg = on ? this.homeColour(cur.box) : null;
      const light = on && (cur.box === "clock" || (cur.box === "weather" && weatherIsLight()));
      const menuOpen = this.homeMenuOpen === s.id;
      // (Placed by a frame at the slot's spot, so the Edit menu's popup can hang off the box.)
      const at = (el) => div().absolute().left(s.col * (colW + GAP)).top(s.row * (rowH + GAP)).w(w).h(h).child(el);
      let box = div().id(`hb-${s.id}`).relative().w(w).h(h)
        .p(16).rounded(R.lg).overflow_hidden()
        .when(!on, (el) => el.bg(NEUTRAL[900] + "e6").border(1).border_color(O.cardEdge).shadow_sm())
        .when(on, (el) => el.bg(bg).shadow_sm())
        // A light coloured box (the clock, a pale sky) takes dark words.
        .child(this.homeBox(cur.box, { w, h }, !on ? "card" : light ? "light" : "colour"));
      if (!editing) return at(box);
      // Editing: each box can be poked (a dashed edge, a gentle pulse); a click opens its menu.
      box = box.cursor_pointer()
        .on_click((_e, cx) => { this.homeMenuOpen = menuOpen ? null : s.id; cx.notify(); })
        .child(div().absolute().top(0).left(0).size_full().bg(O.fg + "0a"))
        // (A dashed edge, not a squiggle: eight big squiggles at once blow a frame's 50ms.)
        .child(div().absolute().top(0).left(0).size_full().rounded(R.lg).border(2).border_dashed().border_color(SQ.move + "d9"))
        .loop("opacity", { from: 1, to: 0.8, period: 1800 });
      return at(Popup.new(`hb-pop-${s.id}`, box).anchor("top_left").when(menuOpen, (el) => el.content(this.homeMenu(s, cur))));
    });

    const btn = (id, label, onClick, primary = false) => div().id(id).h(30).px(12).rounded(R.md).flex().items_center().cursor_pointer()
      .text_size(T.sm).font_medium()
      .when(primary, (el) => el.bg(O.fg).text_color(NEUTRAL[950]).hover((st) => st.opacity(0.9)))
      .when(!primary, (el) => el.bg(NEUTRAL[900] + "cc").border(1).border_color(O.cardEdge).text_color(O.fg).hover((st) => st.bg(O.hover)))
      .on_click((_e, cx) => { onClick(); cx.notify(); }).child(label);

    return v_flex().id("home").size_full().min_h(0).px(24).pt(16).pb(24).gap(12)
      .on_key_down((e, cx) => { if (e.key === "escape" && editing) { this.homeEditing = false; this.homeMenuOpen = null; cx.notify(); } })
      .child(h_flex().flex_none().gap(8).items_center().justify_end()
        .when(editing, (el) => el.child(btn("home-reset", "Reset layout", () => { this.homeSet({ slots: {}, pin: null }); this.homeMenuOpen = null; })))
        .child(btn("home-edit", editing ? "Done" : "Edit", () => { this.homeEditing = !editing; this.homeMenuOpen = null; }, editing)))
      .child(div().id("home-scroll").flex_1().min_h(0).overflow_y_scrollbar()
        .child(div().id("home-grid").relative().w_full()
          .when(Boolean(W), (el) => el.h(Math.max(H, nRows * rowH + GAP * (nRows - 1)))).when(!W, (el) => el.h_full())
          .on_size_change((size, cx) => {
            const o = this.homeSz;
            // (Width from the grid; the height it may fill comes from the scroll area, measured once per resize.)
            if (!o || Math.abs(o.w - size.width) > 0.5) { this.homeSz = { w: size.width, h: o?.h ?? size.height }; cx.notify(); }
          })
          .children(boxes))
        .on_size_change((size, cx) => {
          const o = this.homeSz;
          if (!o || Math.abs((o.h ?? 0) - size.height) > 0.5) { this.homeSz = { w: o?.w ?? size.width, h: size.height }; cx.notify(); }
        }));
  },
};
