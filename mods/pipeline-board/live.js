// The Live area: what's happening right now, pinned to the bottom of the nav. For now one activity,
// a focus timer (Pomodoro): 25 minutes of focus, then a 5-minute break (3× as long after every fourth).
// The lengths are yours to pick ("pipeline.pomodoroLen" = { focus, brk } in minutes): the idle row's
// time opens a clock to set them on. The running timer is the same clock, its wedge running down.
// Its state is shared (persisted), so it survives restarts and every copy shows the same clock:
//   "pipeline.pomodoro" = { phase: "focus" | "break", ends: ms | null, left: ms | null, round: n, len: ms }
// (len: the running phase's length, fixed when it starts, so a new pick doesn't move a running clock.)
// running: ends set; paused: left set; idle: neither.

import { div, svg, PathBuilder } from "gpui-kit";
import { v_flex, h_flex, HoverCard } from "gpui-base";
import { shared, setShared, props, notify, playSound, run } from "herdr";
import { O, T, R, MONO, N as NEUTRAL } from "./look.js";
import { squiggled } from "./squiggle.js";
import { navKb } from "./navlist.js";

const MIN = 60000;
const TOMATO = "#f97362";
const ICON = "mods/pipeline-board/icons";

const state = () => shared("pipeline.pomodoro") ?? { phase: "focus", ends: null, left: null, round: 0 };
const save = (f) => setShared("pipeline.pomodoro", f);
const prefs = () => ({ focus: 25, brk: 5, ...(shared("pipeline.pomodoroLen") ?? {}) });
const setPref = (k, v) => setShared("pipeline.pomodoroLen", { ...prefs(), [k]: v });
const length = (f) => f.len ?? (f.phase === "focus" ? prefs().focus * MIN : prefs().brk * MIN * (f.round > 0 && f.round % 4 === 0 ? 3 : 1));
const leftOf = (f) => f.ends ? Math.max(0, f.ends - Date.now()) : (f.left ?? length(f));
const clock = (ms) => { const s = Math.ceil(ms / 1000); return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`; };

// A clock face size px: a faint disc, the hour's 12 ticks and a wedge from 12 o'clock clockwise
// covering frac of the turn (a ring when `ring`: a disc in the middle leaves room for the time).
function wedge(S, frac) {
  // (A polygon along the arc rather than arc_to: GPUI's arcs drew with glitches.)
  const c = S / 2, r = c - 1, n = Math.max(2, Math.ceil(frac * 120)), pts = frac >= 0.999 ? [] : [[c, c]];
  for (let i = 0; i <= n; i++) { const a = (i / n) * frac * 2 * Math.PI; pts.push([c + r * Math.sin(a), c - r * Math.cos(a)]); }
  return PathBuilder.fill().add_polygon(pts, true).build();
}
const TICKS = new Map();
function ticks(S) {
  if (TICKS.has(S)) return TICKS.get(S);
  const c = S / 2, b = PathBuilder.stroke(S > 60 ? 1.5 : 1);
  for (let i = 0; i < 12; i++) {
    const a = (i / 12) * 2 * Math.PI, r0 = c - (i % 3 === 0 ? S * 0.09 : S * 0.05), r1 = c - 2;
    b.move_to(c + r0 * Math.sin(a), c - r0 * Math.cos(a)).line_to(c + r1 * Math.sin(a), c - r1 * Math.cos(a));
  }
  const p = b.build(); TICKS.set(S, p); return p;
}
function clockFace(S, frac, tint, ring = false) {
  const layer = (path, color) => window.paint_path(path, color).absolute().top(0).left(0).w(S).h(S);
  const hole = Math.round(S * 0.62);
  return div().relative().size(S).flex_none().rounded_full().bg(O.fg + "0f")
    .when(frac > 0.002, (el) => el.child(layer(wedge(S, frac), tint + "d9")))
    .when(ring, (el) => el.child(div().absolute().top((S - hole) / 2).left((S - hole) / 2).size(hole).rounded_full().bg(NEUTRAL[900])))
    .child(layer(ticks(S), O.fg + "40"));
}

export const liveMethods = {
  // Started from every copy that draws a nav (and the main copy, which hears the time run out while the
  // nav is hidden): a one-second tick while the clock runs.
  liveTick(cx) {
    if (this.liveT || !cx) return;
    this.liveT = cx.timer.every(1000, (cx) => {
      const f = shared("pipeline.pomodoro");
      if (!f?.ends) return;
      if (Date.now() >= f.ends) this.liveDone(f);
      if (this.liveDrawn) cx.notify();
    });
  },

  // Time's up. Every copy ticks, so the first to see it moves the clock on (the shared value changes
  // before the next one looks) and rings.
  liveDone(f, quiet = false) {
    if (!quiet && shared("pipeline.pomodoro")?.ends !== f.ends) return;
    const ring = (title, body) => { if (quiet) return; playSound("done"); notify({ title, body, level: "info", timeout: 10000 }); };
    if (f.phase === "focus") {
      const round = (f.round ?? 0) + 1, next = { phase: "break", round, ends: null, left: null };
      next.len = length(next);
      save({ ...next, ends: Date.now() + next.len });
      ring("Focus done", `Take ${length(next) / MIN} minutes.`);
      if (!quiet) islandEvent("focus", `Focus done · take ${length(next) / MIN}`);
    } else {
      save({ phase: "focus", round: f.round ?? 0, ends: null, left: null });
      ring("Break's over", "Start the next focus when you're ready.");
      if (!quiet) islandEvent("focus", "Break's over");
    }
  },

  liveToggle() {
    const f = state();
    if (f.ends) save({ ...f, ends: null, left: Math.max(0, f.ends - Date.now()) });
    else { const len = length(f); save({ ...f, len, ends: Date.now() + (f.left ?? len), left: null }); }
  },
  // Focus and break lengths on a clock: drag (or click) round the face to set the minutes, as on a
  // kitchen timer. Focus moves in 5s, the break in 1s; a full turn is an hour.
  livePicker(p) {
    const k = this.liveDialK ?? "focus", step = k === "focus" ? 5 : 1, tint = k === "focus" ? TOMATO : O.ready;
    const val = this.liveDrag ? (this.liveDialV ?? p[k]) : p[k];
    const S = 132;
    const at = (pos, cx) => {
      if (!pos) return;
      const a = (Math.atan2(pos.x - S / 2, -(pos.y - S / 2)) + 2 * Math.PI) % (2 * Math.PI);
      let m = Math.round((a / (2 * Math.PI)) * 60 / step) * step;
      if (m <= 0) m = (this.liveDialV ?? val) > 30 ? 60 : step;
      if (m !== this.liveDialV) { this.liveDialV = m; setPref(k, m); cx.notify(); }
    };
    const tab = (key, label, n, c) => div().id(`live-tab-${key}`).h(24).px(10).rounded_full().flex().items_center().gap(5).cursor_pointer()
      .text_size(T.xs).text_color(k === key ? O.fg : O.mutedFg).when(k === key, (el) => el.bg(c + "2e"))
      .hover((st) => st.text_color(O.fg))
      .on_click((_e, cx) => { cx.stop_propagation(); this.liveDialK = key; cx.notify(); })
      .child(label).child(div().font_family(MONO).child(String(n)));
    const dial = clockFace(S, Math.min(1, val / 60), tint, true)
      .id("live-dial").cursor_pointer()
      .on_mouse_down("left", (e, cx) => { cx.stop_propagation(); this.liveDrag = true; this.liveDialV = val; at(e.local_position, cx); })
      .on_mouse_move((e, cx) => { if (this.liveDrag) at(e.local_position, cx); })
      .on_mouse_up("left", (_e, cx) => { this.liveDrag = false; cx.notify(); })
      .on_hover((h, cx) => { if (!h && this.liveDrag) { this.liveDrag = false; cx.notify(); } })
      .on_click((_e, cx) => cx.stop_propagation())
      .child(v_flex().absolute().top(0).left(0).size_full().items_center().justify_center()
        .child(div().font_family(MONO).text_size(T.xl).text_color(O.fg).child(String(val)))
        .child(div().text_size(T.xs).text_color(O.mutedFg).child("min")));
    return v_flex().id("live-picker").items_center().gap(10).pt(4).pb(6)
      .on_click((_e, cx) => cx.stop_propagation())
      .child(h_flex().gap(4).child(tab("focus", "Focus", p.focus, TOMATO)).child(tab("brk", "Break", p.brk, O.ready)))
      .child(dial);
  },

  liveReset() { save({ phase: "focus", round: 0, ends: null, left: null }); },
  liveSkip() { this.liveDone(state(), true); },

  // The area itself. "rail": the icon rail's 46px column; otherwise the nav's full width.
  liveArea(rail = false) {
    this.liveDrawn = true;
    this.liveTick(this.renderCx);
    this.liveSz ??= {};
    const f = state(), running = Boolean(f.ends), paused = !running && f.left != null, idle = !running && !paused;
    const tint = f.phase === "focus" ? TOMATO : O.ready, left = leftOf(f);
    const what = f.phase === "focus" ? "Focus" : "Break";
    const iconBtn = (id, icon, tip, onClick, size = 26) => div().id(id).size(size).flex_none().rounded(R.md).flex().items_center().justify_center().cursor_pointer()
      .hover((st) => st.bg(O.fg + "14")).tooltip(tip)
      .on_click((_e, cx) => { cx.stop_propagation(); onClick(); cx.notify(); })
      .child(svg(`${ICON}/${icon}.svg`).size(13).text_color(O.fg + "cc"));

    // The collapsed rail: while idle, the timer's icon (a click starts focus; hovering it shows the
    // start row and its lengths); while it runs, only the little clock running down, its time on hover.
    if (rail) {
      // Hovering it shows only the timer (its card, beside the rail), not the whole nav: it shuts the
      // nav's hover panel and cancels one on its way.
      const icon = div().id("live-rail").size(46).flex_none().rounded(R.md).flex().items_center().justify_center().cursor_pointer()
        .hover((st) => st.bg(O.fg + "12"))
        .on_hover((h) => { if (h) run("layout.peek_close"); })
        .on_click((_e, cx) => { this.liveToggle(); cx.notify(); })
        .child(idle ? svg(`${ICON}/timer.svg`).size(18).text_color(O.fg + "b3")
          : div().opacity(running ? 1 : 0.5).child(clockFace(26, Math.max(0, Math.min(1, left / length(f))), tint)));
      return HoverCard.new("live-rail-card").anchor("left_center").open_delay(120).close_delay(220)
        .trigger(icon)
        .content(div().ml(10).w(250).rounded(R.lg).bg(O.card).shadow_lg().child(this.liveArea(false)));
    }

    // Idle: one slim row, like a nav row. Its time opens the picker above it.
    if (idle && f.phase === "focus") {
      const p = prefs();
      const row = h_flex().id("live-start").flex_none().h(34).px(10).gap(9).items_center().rounded(R.md).cursor_pointer()
        .text_size(T.sm).text_color(O.fg + "b3").hover((st) => st.bg(O.fg + "12").text_color(O.fg))
        .on_click((_e, cx) => { this.livePick = false; this.liveToggle(); cx.notify(); })
        .child(svg(`${ICON}/timer.svg`).size(15).text_color(TOMATO))
        .child(div().flex_1().child("Start focus"))
        .child(h_flex().id("live-len").h(24).px(7).gap(4).items_center().rounded(R.md).cursor_pointer()
          .font_family(MONO).text_size(T.xs).text_color(this.livePick ? O.fg : O.mutedFg)
          .when(Boolean(this.livePick), (el) => el.bg(O.fg + "14"))
          .hover((st) => st.bg(O.fg + "1f").text_color(O.fg)).tooltip("Pick the lengths")
          .on_click((_e, cx) => { cx.stop_propagation(); this.livePick = !this.livePick; cx.notify(); })
          .child(`${p.focus} min`).child(svg("mods/workspace-chrome/chevron-down.svg").size(10)));
      return v_flex().flex_none().mx(2).gap(4)
        .when(Boolean(this.livePick), (el) => el.child(this.livePicker(p)))
        .child(navKb("live-start", () => { this.livePick = false; this.liveToggle(); }, row));
    }

    // Running or paused: a card with the clock, a bar that fills as it runs and the controls.
    const card = v_flex().id("live-focus").flex_none().p(10).gap(8).rounded(R.lg).bg(NEUTRAL[900] + "cc")
      // The clock runs down: its wedge is the time left.
      .child(h_flex().gap(10).items_center()
        .child(clockFace(40, Math.max(0, Math.min(1, left / length(f))), tint))
        .child(v_flex().flex_1()
          .child(div().text_size(T.xs).font_semibold().text_color(tint).child(what.toUpperCase()))
          .child(div().font_family(MONO).text_size(T.lg).text_color(running ? O.fg : O.mutedFg).child(clock(left)))))
      .child(h_flex().gap(2).items_center()
        .child(iconBtn("live-toggle", running ? "pause" : "play", running ? "Pause" : "Resume", () => this.liveToggle()))
        .child(iconBtn("live-reset", "reload", "Reset", () => this.liveReset()))
        .child(div().flex_1())
        .child(div().id("live-skip").h(24).px(8).rounded(R.md).flex().items_center().cursor_pointer()
          .text_size(T.xs).text_color(O.mutedFg).hover((st) => st.bg(O.fg + "14").text_color(O.fg))
          .tooltip(f.phase === "focus" ? "End focus now and take the break" : "End the break")
          .on_click((_e, cx) => { cx.stop_propagation(); this.liveSkip(); cx.notify(); })
          .child(f.phase === "focus" ? "Break →" : "Done")));
    // (The keys: Enter pauses or resumes it.)
    return div().flex_none().mx(2).child(navKb("live-focus", () => this.liveToggle(), squiggled(card, "focus", this.liveSz, tint + (running ? "b3" : "59"), { r: 11, inset: 1.5, amp: 1, period: 10 })));
  },
};
