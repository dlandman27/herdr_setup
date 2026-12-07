// The Live area: what's happening right now, pinned to the bottom of the nav. For now one activity,
// a focus timer (Pomodoro): 25 minutes of focus, then a 5-minute break (3× as long after every fourth).
// The lengths are yours to pick ("pipeline.pomodoroLen" = { focus, brk } in minutes): the idle row's
// time opens a picker.
// Its state is shared (persisted), so it survives restarts and every copy shows the same clock:
//   "pipeline.pomodoro" = { phase: "focus" | "break", ends: ms | null, left: ms | null, round: n, len: ms }
// (len: the running phase's length, fixed when it starts, so a new pick doesn't move a running clock.)
// running: ends set; paused: left set; idle: neither.

import { div, svg } from "gpui-kit";
import { v_flex, h_flex } from "gpui-base";
import { shared, setShared, props, notify, playSound } from "herdr";
import { O, T, R, MONO, N as NEUTRAL } from "./look.js";
import { squiggled } from "./squiggle.js";

const MIN = 60000;
const FOCUS_PICKS = [15, 25, 45, 60, 90], BREAK_PICKS = [5, 10, 15];
const TOMATO = "#f97362";
const ICON = "mods/pipeline-board/icons";

const state = () => shared("pipeline.pomodoro") ?? { phase: "focus", ends: null, left: null, round: 0 };
const save = (f) => setShared("pipeline.pomodoro", f);
const prefs = () => ({ focus: 25, brk: 5, ...(shared("pipeline.pomodoroLen") ?? {}) });
const setPref = (k, v) => setShared("pipeline.pomodoroLen", { ...prefs(), [k]: v });
const length = (f) => f.len ?? (f.phase === "focus" ? prefs().focus * MIN : prefs().brk * MIN * (f.round > 0 && f.round % 4 === 0 ? 3 : 1));
const leftOf = (f) => f.ends ? Math.max(0, f.ends - Date.now()) : (f.left ?? length(f));
const clock = (ms) => { const s = Math.ceil(ms / 1000); return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`; };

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
    } else {
      save({ phase: "focus", round: f.round ?? 0, ends: null, left: null });
      ring("Break's over", "Start the next focus when you're ready.");
    }
  },

  liveToggle() {
    const f = state();
    if (f.ends) save({ ...f, ends: null, left: Math.max(0, f.ends - Date.now()) });
    else { const len = length(f); save({ ...f, len, ends: Date.now() + (f.left ?? len), left: null }); }
  },
  // Focus and break lengths: presets, and − / + by 5 (focus) or 1 (break) minute for anything else.
  livePicker(p) {
    const chip = (id, n, on, pick) => div().id(id).h(24).min_w(30).px(6).rounded(R.md).flex().items_center().justify_center().cursor_pointer()
      .font_family(MONO).text_size(T.xs).text_color(on ? O.fg : O.mutedFg).bg(on ? O.fg + "1f" : O.fg + "0a")
      .hover((st) => st.bg(O.fg + "1f").text_color(O.fg))
      .on_click((_e, cx) => { cx.stop_propagation(); pick(); cx.notify(); }).child(String(n));
    const step = (id, label, pick) => div().id(id).size(22).flex_none().rounded(R.sm).flex().items_center().justify_center().cursor_pointer()
      .text_size(T.sm).text_color(O.mutedFg).hover((st) => st.bg(O.fg + "1f").text_color(O.fg))
      .on_click((_e, cx) => { cx.stop_propagation(); pick(); cx.notify(); }).child(label);
    const part = (k, label, picks, by, lo, hi, tint) => v_flex().gap(6)
      .child(h_flex().gap(4).items_center()
        .child(div().flex_1().text_size(T.xs).font_semibold().text_color(tint).child(label))
        .child(step(`live-${k}-dn`, "−", () => setPref(k, Math.max(lo, p[k] - by))))
        .child(div().w(46).text_center().font_family(MONO).text_size(T.sm).text_color(O.fg).child(`${p[k]} min`))
        .child(step(`live-${k}-up`, "+", () => setPref(k, Math.min(hi, p[k] + by)))))
      .child(h_flex().gap(4).flex_wrap().children(picks.map((n) => chip(`live-${k}-${n}`, n, p[k] === n, () => setPref(k, n)))));
    return v_flex().id("live-picker").p(10).gap(12).rounded(R.lg).bg(NEUTRAL[900] + "cc").border(1).border_color(O.cardEdge)
      .on_click((_e, cx) => cx.stop_propagation())
      .child(part("focus", "FOCUS", FOCUS_PICKS, 5, 5, 180, TOMATO))
      .child(part("brk", "BREAK", BREAK_PICKS, 1, 1, 60, O.ready))
      .child(div().text_size(T.xs).text_color(O.mutedFg).child(`Every fourth break is ${p.brk * 3} min.`));
  },

  liveReset() { save({ phase: "focus", round: 0, ends: null, left: null }); },
  liveSkip() { this.liveDone(state(), true); },

  // The area itself. "rail": the icon rail's 46px column; otherwise the nav's full width.
  liveArea(rail = false) {
    this.liveDrawn = true;
    this.liveTick(this.renderCx);
    this.liveSz ??= {};
    const f = state(), running = Boolean(f.ends), paused = !running && f.left != null, idle = !running && !paused;
    const tint = f.phase === "focus" ? TOMATO : O.ready, left = leftOf(f), pct = 100 * (1 - left / length(f));
    const what = f.phase === "focus" ? "Focus" : "Break";
    const iconBtn = (id, icon, tip, onClick, size = 26) => div().id(id).size(size).flex_none().rounded(R.md).flex().items_center().justify_center().cursor_pointer()
      .hover((st) => st.bg(O.fg + "14")).tooltip(tip)
      .on_click((_e, cx) => { cx.stop_propagation(); onClick(); cx.notify(); })
      .child(svg(`${ICON}/${icon}.svg`).size(13).text_color(O.fg + "cc"));

    if (rail) {
      return div().id("live-rail").size(46).flex_none().relative().rounded(R.md).flex().flex_col().items_center().justify_center().gap(2).cursor_pointer()
        .tooltip(idle ? `Start focus (${prefs().focus} min)` : `${what} · ${clock(left)} left · click to ${running ? "pause" : "resume"}`)
        .when(!idle, (el) => el.bg(tint + "1f"))
        .hover((st) => st.bg(O.fg + "12"))
        .on_click((_e, cx) => { this.liveToggle(); cx.notify(); })
        .child(svg(`${ICON}/timer.svg`).size(idle ? 18 : 13).text_color(idle ? O.fg + "b3" : tint))
        .when(!idle, (el) => el.child(div().font_family(MONO).text_size(10).text_color(running ? O.fg : O.mutedFg).child(clock(left))));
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
        .child(row);
    }

    // Running or paused: a card with the clock, a bar that fills as it runs and the controls.
    const card = v_flex().id("live-focus").flex_none().p(10).gap(8).rounded(R.lg).bg(NEUTRAL[900] + "cc")
      .child(h_flex().gap(8).items_center()
        .child(svg(`${ICON}/timer.svg`).size(15).text_color(tint))
        .child(div().flex_1().text_size(T.sm).font_semibold().text_color(O.fg).child(what))
        .child(div().font_family(MONO).text_size(T.lg).text_color(running ? O.fg : O.mutedFg).child(clock(left))))
      .child(div().w_full().h(4).rounded_full().bg(O.fg + "14").overflow_hidden()
        .child(div().h_full().rounded_full().bg(tint).w(`${Math.max(0, Math.min(100, pct)).toFixed(1)}%`)))
      .child(h_flex().gap(2).items_center()
        .child(iconBtn("live-toggle", running ? "pause" : "play", running ? "Pause" : "Resume", () => this.liveToggle()))
        .child(iconBtn("live-reset", "reload", "Reset", () => this.liveReset()))
        .child(div().flex_1())
        .child(div().id("live-skip").h(24).px(8).rounded(R.md).flex().items_center().cursor_pointer()
          .text_size(T.xs).text_color(O.mutedFg).hover((st) => st.bg(O.fg + "14").text_color(O.fg))
          .tooltip(f.phase === "focus" ? "End focus now and take the break" : "End the break")
          .on_click((_e, cx) => { cx.stop_propagation(); this.liveSkip(); cx.notify(); })
          .child(f.phase === "focus" ? "Break →" : "Done")));
    return div().flex_none().mx(2).child(squiggled(card, "focus", this.liveSz, tint + (running ? "b3" : "59"), { r: 11, inset: 1.5, amp: 1, period: 10 }));
  },
};
