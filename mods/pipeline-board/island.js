// The dynamic island: one pill in the middle of the top bar that shows what's live and changes shape
// with it. In order: something waiting on you (stays until it's dealt with), something that just
// happened (an agent finished, a focus ended: a few seconds, then it goes), agents working (while
// they are). Nothing going on: nothing there. The focus timer itself stays in the nav.
// "Just happened" moments from elsewhere arrive in shared "pipeline.islandEvent" = { kind, text, at }.

import { div, svg } from "gpui-kit";
import { h_flex } from "gpui-base";
import { agents, shared, setShared } from "herdr";
import { O, T, R, MONO, SANS } from "./look.js";
import { activityMark } from "./activity.js";
import { sessionNeeds, openIt } from "./needs.js";

const SHOW_MS = 8000;
const AMBER = "#f5a524", GREEN = "#4ade80", TOMATO = "#f97362";
const short = (s, n) => { s = String(s ?? "").replace(/\s+/g, " ").trim(); return s.length > n ? `${s.slice(0, n - 1)}…` : s; };
// Roughly how wide a label is at T.sm (the pill eases between widths, so it needs a number).
const textW = (s) => Math.ceil(String(s).length * 6.9);

// The clock: 24-hour unless Settings says 12 ("pipeline.clock24" false).
export const clock24 = () => shared("pipeline.clock24") !== false;
const DAYS = ["SUN", "MON", "TUE", "WED", "THU", "FRI", "SAT"];
const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
const LONG_DAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
// The idle island: the day and date in small caps, then the time, its colon breathing once a second
// (AM/PM small beside it on a 12-hour clock).
function clockFace() {
  const d = new Date(), h24 = clock24(), h = d.getHours();
  const hh = h24 ? String(h).padStart(2, "0") : String(h % 12 || 12), mm = String(d.getMinutes()).padStart(2, "0");
  return h_flex().id("isl-clock").gap(8).items_center().tooltip(`${LONG_DAYS[d.getDay()]} ${d.getDate()} ${MONTHS[d.getMonth()]}`)
    .child(div().text_size(T.xs).font_semibold().text_color(O.mutedFg).child(`${DAYS[d.getDay()]} ${d.getDate()}`))
    .child(div().w(1).h(12).bg(O.fg + "1f"))
    .child(h_flex().items_center().font_family(MONO).text_size(T.base).font_semibold().text_color(O.fg)
      .child(div().child(hh))
      .child(div().loop("opacity", { from: 1, to: 0.15, period: 1000, easing: "ease-in-out" }).child(":"))
      .child(div().child(mm))
      .when(!h24, (el) => el.child(div().ml(4).font_family(SANS).text_size(10).font_semibold().text_color(O.mutedFg).child(h < 12 ? "AM" : "PM"))));
}

export const islandEvent = (kind, text) => setShared("pipeline.islandEvent", { kind, text, at: Date.now() });

export const islandMethods = {
  // Agents that went from working to done/idle since the last look: a "finished" moment each.
  islandWatch() {
    const now = agents();
    const prev = this.islPrev ?? null;
    this.islPrev = Object.fromEntries(now.map((a) => [a.address, a.status]));
    if (!prev) return;
    for (const a of now) {
      if (prev[a.address] === "working" && (a.status === "done" || a.status === "idle")) {
        this.islLocal = { kind: "done", text: `${short(a.title || a.tab_name || "Agent", 34)} finished`, at: Date.now() };
      }
    }
  },

  // What the island shows now: { main, side } (side: a second little bubble, agents working while
  // something else has the main spot).
  islandState() {
    this.islandWatch();
    const sess = sessionNeeds(), board = (shared("pipeline.side") ?? {}).needCount ?? 0, waiting = sess.length + board;
    const working = agents().filter((a) => a.status === "working");
    const ev = [shared("pipeline.islandEvent"), this.islLocal].filter((e) => e && Date.now() - e.at < SHOW_MS).sort((a, b) => b.at - a.at)[0] ?? null;
    let main = null;
    if (waiting > 0) {
      const one = waiting === 1 && sess[0];
      const q = one ? (sess[0].questions?.[0]?.question ?? sess[0].question ?? "") : "";
      main = { kind: "needs", text: one ? short(`${sess[0].title ?? "Claude"}${q ? `: ${q}` : " needs you"}`, 52) : `${waiting} need${waiting === 1 ? "s" : ""} you` };
    } else if (ev) main = { kind: ev.kind, text: short(ev.text, 52), at: ev.at };
    const work = working.length ? { kind: "working", text: working.length === 1 ? short(`${working[0].title || working[0].tab_name || "Agent"} · working`, 44) : `${working.length} agents working` } : null;
    // Nothing going on: the island stays, quiet, with the time.
    if (!main && !work) { const d = new Date(); return { main: { kind: "idle", text: `${d.getDay()} ${d.getHours()}:${d.getMinutes()} ${clock24()}` }, side: null }; }
    if (!main) return { main: work, side: null };
    return { main, side: work };
  },

  dynIsland() {
    const { main, side } = this.islandState();
    // Redraw when a moment's time is up (and every couple of seconds while anything shows, so a
    // finished agent's moment appears without waiting for something else to redraw the bar).
    if (!this.islT && this.renderCx) this.islT = this.renderCx.timer.every(2000, (cx) => {
      const s = JSON.stringify(this.islandState());
      if (s !== this.islLast) { this.islLast = s; cx.notify(); }
    });
    const mark = (kind) => kind === "idle" ? div().size(6).flex_none().rounded_full().bg(GREEN + "99")
      : kind === "needs" ? activityMark("waiting", AMBER)
      : kind === "working" ? activityMark("delegating", O.mutedFg)
      : kind === "focus" ? svg("mods/pipeline-board/icons/timer.svg").size(14).flex_none().text_color(TOMATO)
      : svg("mods/pipeline-board/icons/check.svg").size(14).flex_none().text_color(GREEN);
    const markW = (kind) => (kind === "needs" || kind === "working" ? 44 : kind === "idle" ? 6 : 14);
    const w = !main ? 0 : main.kind === "idle" ? (clock24() ? 128 : 146) : Math.min(460, 28 + markW(main.kind) + 8 + textW(main.text));
    this.islW = w + (side ? 34 : 0);
    const go = (kind) => {
      // One waiting chat: straight to it. Several (or the board's): the Needs you list.
      if (kind === "needs") {
        const sess = sessionNeeds(), board = (shared("pipeline.side") ?? {}).needCount ?? 0;
        return sess.length === 1 && !board ? openIt(this, sess[0]) : this.openNeedsMenu();
      }
      if (kind === "working" || kind === "done") return setShared("pipeline.goScope", { scope: "agents", page: "running", at: Date.now() });
    };
    // No box: a status line in the bar (its mark and words), a soft box only under the pointer.
    // Waiting on you reads in amber; idle, just the time, faint.
    const pill = h_flex().id("isl-main").h(28).w(w).flex_none().overflow_hidden().rounded(R.md).justify_center()
      .when(Boolean(main) && main.kind !== "idle", (el) => el.hover((st) => st.bg(O.fg + "12")))
      .opacity(main ? 1 : 0)
      .transition("width", { duration: 320, easing: "ease-out" }).transition("opacity", { duration: 220, easing: "ease-out" })
      .when(Boolean(main), (el) => el.when(main.kind !== "idle", (c) => c.cursor_pointer()).px(14).gap(8).items_center()
        .on_mouse_down("left", (_e, cx) => cx.stop_propagation())
        .on_click((_e, cx) => { cx.stop_propagation(); go(main.kind); cx.notify(); })
        .when(main.kind === "idle", (c) => c.child(clockFace()))
        .when(main.kind !== "idle", (c) => c.child(mark(main.kind)).child(div().flex_shrink(1).min_w(0).truncate().text_size(T.sm).font_medium()
          .when(main.kind === "idle", (t) => t.font_family(MONO).text_center())
          .text_color(main.kind === "needs" ? AMBER : main.kind === "working" ? O.fg + "b3" : O.fg).child(main.text))));
    // The second bubble: agents working while the main spot shows something else.
    const bubble = side ? div().id("isl-side").size(28).flex_none().rounded(R.md).hover((st) => st.bg(O.fg + "12"))
      .flex().items_center().justify_center().overflow_hidden().cursor_pointer().tooltip(side.text)
      .on_mouse_down("left", (_e, cx) => cx.stop_propagation())
      .on_click((_e, cx) => { cx.stop_propagation(); go("working"); cx.notify(); })
      .child(div().w(20).h(16).overflow_hidden().child(activityMark("delegating", O.mutedFg))) : null;
    return h_flex().id("isl").gap(6).items_center().child(pill).when(Boolean(bubble), (el) => el.child(bubble));
  },
};
