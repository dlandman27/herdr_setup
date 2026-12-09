// Today, on the right panel's New tab page: today's meetings from Dylan's Google Calendar (`cal`: through
// Claude's Google Calendar connector, refreshed every 15 minutes, or a secret iCal address when one is set),
// the next one marked, a Join on calls about to start. With an address unset and no connector: a field to paste one.
import { div, svg } from "gpui-kit";
import { h_flex, v_flex, InputState, Input } from "gpui-base";
import { exec, home } from "herdr";
import { O, T, R, MONO, N as NEUTRAL } from "./look.js";

const CAL = `${home()}/.claude/pipeline/bin/cal`;
const EVERY = 5 * 60000;
const pad = (n) => String(n).padStart(2, "0");
// QuickJS ignores toLocale* options: format by hand ("9:30", "14:05" → 12-hour "2:05 pm").
const hm = (d) => `${d.getHours() % 12 || 12}:${pad(d.getMinutes())}${d.getHours() < 12 ? " am" : " pm"}`;
const ymdOf = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;

export const calendarMethods = {
  calRead(cx, force = false) {
    if (!cx || this.calBusy || (!force && this.cal && Date.now() - this.calAt < EVERY)) return;
    this.calBusy = true;
    cx.spawn(async (cx) => {
      const r = await exec(CAL, [], { timeout: 20000 }).catch(() => null);
      let d = null;
      try { d = JSON.parse(r?.stdout ?? ""); } catch {}
      this.cal = d ?? { connected: true, error: "Couldn't read the calendar." };
      // (Still reading through Claude: look again in 20 s rather than 5 min.)
      this.calAt = this.cal.loading ? Date.now() - EVERY + 20000 : Date.now(); this.calBusy = false;
      cx.notify();
    });
  },
  calConnect(url, cx) {
    this.calErr = null;
    cx.spawn(async (cx) => {
      const r = await exec(CAL, ["--set", String(url ?? "").trim()], { timeout: 10000 }).catch(() => null);
      let d = null;
      try { d = JSON.parse(r?.stdout ?? ""); } catch {}
      if (!d?.ok) { this.calErr = d?.error ?? "That doesn't look like an iCal address."; cx.notify(); return; }
      this.calInput?.set_value?.("");
      this.calRead(cx, true);
    });
  },

  // The section: "Today" and its meetings (still to come first; the next one marked).
  calendarSection(cx) {
    this.calRead(cx);
    const head = (extra = null) => h_flex().pt(6).gap(8).items_center()
      .child(div().text_size(T.sm).text_color(O.mutedFg).child("Today"))
      .child(div().flex_1()).when(Boolean(extra), (el) => el.child(extra));
    const c = this.cal;
    if (!c) return v_flex().gap(4).child(head()).child(div().px(10).py(6).text_size(T.sm).text_color(O.passive).child("Reading your calendar…"));
    if (c.connected === false) {
      if (!this.calInput) {
        this.calInput = InputState.new({ placeholder: "Paste the secret address in iCal format, then Enter" });
        this.calInput.on("submit", (_e, cx) => this.calConnect(this.calInput.value(), cx));
      }
      return v_flex().gap(6).child(head())
        .child(v_flex().p(12).gap(8).rounded(R.lg).bg(NEUTRAL[800]).border(1).border_color(O.cardEdge)
          .child(div().text_size(T.sm).line_height(1.45).text_color(O.mutedFg)
            .child("Google Calendar → Settings → your calendar → Integrate calendar → \"Secret address in iCal format\". Copy it and paste it here."))
          .child(h_flex().h(34).px(10).items_center().rounded(R.md).bg(NEUTRAL[900]).border(1).border_color(O.cardEdge)
            .child(Input.new(this.calInput).flex_1().h_full().text_size(T.sm).text_color(O.fg)))
          .when(Boolean(this.calErr), (el) => el.child(div().text_size(T.sm).text_color(O.failed).child(this.calErr))));
    }
    if (c.loading) return v_flex().gap(4).child(head()).child(div().px(10).py(6).text_size(T.sm).text_color(O.passive).child("Reading your calendar… (the first time takes a minute)"));
    const now = new Date(), today = ymdOf(now);
    const evs = (c.events ?? []).filter((e) => String(e.start).slice(0, 10) <= today && String(e.end).slice(0, 10) >= today);
    const allDay = evs.filter((e) => e.allDay);
    const timed = evs.filter((e) => !e.allDay).map((e) => ({ ...e, s: new Date(e.start), e: new Date(e.end) }))
      .filter((e) => e.e > now).sort((a, b) => a.s - b.s);
    const next = timed.find((e) => e.s > now) ?? null;
    const row = (e, i) => {
      const on = e.s <= now, soon = !on && e.s - now < 15 * 60000, mins = Math.max(0, Math.round((e.s - now) / 60000));
      const when = on ? "now" : soon ? `in ${mins} min` : hm(e.s);
      const join = e.join && (on || e.s - now < 10 * 60000);
      return h_flex().id(`cal-${i}`).h(40).px(10).gap(10).items_center().rounded(R.md)
        .when(e === next || on, (el) => el.bg(O.fg + "0f"))
        .child(div().w(3).h(20).flex_none().rounded_full().bg(on ? O.ready : e === next ? O.working : O.fg + "33"))
        .child(div().w(64).flex_none().font_family(MONO).text_size(T.xs).text_color(on || soon ? O.fg : O.mutedFg).child(when))
        .child(div().flex_1().min_w(0).truncate().text_size(T.sm).text_color(O.fg).child(e.title || "Busy"))
        .when(Boolean(join), (el) => el.child(div().id(`cal-join-${i}`).h(26).px(10).flex_none().rounded_full().flex().items_center().cursor_pointer()
          .bg(O.ready + "26").border(1).border_color(O.ready + "80").text_size(T.xs).font_medium().text_color(O.fg)
          .hover((st) => st.bg(O.ready + "40"))
          .on_click((_e, cx) => { cx.stop_propagation(); exec("open", [e.join]); })
          .child("Join")));
    };
    const refresh = div().id("cal-refresh").size(22).rounded(R.sm).flex().items_center().justify_center().cursor_pointer()
      .hover((st) => st.bg(O.fg + "14")).tooltip(c.stale ? "Couldn't refresh: showing the last copy" : "Refresh")
      .on_click((_e, cx) => this.calRead(cx, true))
      .child(svg("mods/pipeline-board/icons/reload.svg").size(12).text_color(c.stale ? O.validating : O.passive));
    return v_flex().gap(4).child(head(refresh))
      .when(Boolean(c.error), (el) => el.child(div().px(10).py(6).text_size(T.sm).text_color(O.failed).child(c.error)))
      .when(allDay.length > 0, (el) => el.child(h_flex().px(10).gap(6).flex_wrap().children(allDay.map((e, i) =>
        div().id(`cal-ad-${i}`).h(22).px(8).rounded_full().flex().items_center().bg(O.fg + "14").text_size(T.xs).text_color(O.fg + "cc").child(e.title || "All day")))))
      .when(!c.error && !timed.length, (el) => el.child(div().px(10).py(6).text_size(T.sm).text_color(O.passive).child("Nothing else today.")))
      .children(timed.slice(0, 8).map(row));
  },
};
