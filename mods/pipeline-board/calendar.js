// The Calendar tab (New tab → Calendar): one day as a timeline, Hive's look. Meetings come from `cal`
// (Claude's Google Calendar connector, read in the background every 15 minutes: yesterday to a week
// ahead), so it's read-only: a click opens the meeting in Google Calendar, Join opens the call.
import { div, svg } from "gpui-kit";
import { h_flex, v_flex } from "gpui-base";
import { exec, home, shared } from "herdr";
import { O, T, R, MONO, N as NEUTRAL } from "./look.js";
import { openLink } from "./links.js";

const CAL = `${home()}/.claude/pipeline/bin/cal`;
const EVERY = 60000; // cal only reads its cache: cheap to ask every minute
const HOUR = 56, GUTTER = 52;
const DAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
const pad = (n) => String(n).padStart(2, "0");
const ymdOf = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
// QuickJS ignores toLocale* options: by hand, in the clock Dylan picked (Settings → Clock).
const hm = (d) => (shared("pipeline.clock24") ? `${d.getHours()}:${pad(d.getMinutes())}`
  : `${d.getHours() % 12 || 12}${d.getMinutes() ? `:${pad(d.getMinutes())}` : ""}${d.getHours() < 12 ? "am" : "pm"}`);
const hourLabel = (h) => (shared("pipeline.clock24") ? `${pad(h)}:00` : `${h % 12 || 12} ${h < 12 ? "AM" : "PM"}`);
const TINTS = ["#38a3e0", "#a78bfa", "#34d3c4", "#f08a4b", "#e87a9a", "#6fbf73"];
const tintOf = (title) => { let h = 0; for (const ch of String(title)) h = (h * 31 + ch.charCodeAt(0)) >>> 0; return TINTS[h % TINTS.length]; };

export const calendarMethods = {
  calRead(cx, force = false) {
    if (!cx || this.calBusy || (!force && this.cal && Date.now() - this.calAt < (this.cal.loading ? 15000 : EVERY))) return;
    this.calBusy = true;
    cx.spawn(async (cx) => {
      const r = await exec(CAL, [], { timeout: 20000 }).catch(() => null);
      let d = null;
      try { d = JSON.parse(r?.stdout ?? ""); } catch {}
      this.cal = d ?? { connected: true, error: "Couldn't read the calendar." };
      this.calAt = Date.now(); this.calBusy = false;
      cx.notify();
    });
  },

  calendarPage(cx) {
    this.calRead(cx);
    // Redraw each minute so the "now" line moves.
    if (!this.calTick && cx) this.calTick = cx.timer.every(60000, (cx) => cx.notify());
    const now = new Date();
    const day = this.calDay ? new Date(this.calDay) : new Date(now.getFullYear(), now.getMonth(), now.getDate());
    const key = ymdOf(day), isToday = key === ymdOf(now);
    const shift = (n) => (cx2) => { const d = new Date(day); d.setDate(d.getDate() + n); this.calDay = n === 0 ? null : d.getTime(); this.calScrolled = false; cx2.notify(); };
    const navBtn = (id, icon, tip, onClick) => this.pageItem(id, onClick, div().id(id).size(28).rounded(R.md).flex().items_center().justify_center().cursor_pointer()
      .hover((st) => st.bg(O.fg + "14")).tooltip(tip).on_click((_e, cx2) => onClick(cx2))
      .child(svg(`mods/workspace-chrome/${icon}.svg`).size(14).text_color(O.mutedFg)));
    const c = this.cal;
    const head = h_flex().flex_none().h(52).px(14).gap(6).items_center().border_b(1).border_color(O.border)
      .child(v_flex().flex_1().min_w(0)
        .child(div().text_size(T.md).font_semibold().text_color(O.fg).child(isToday ? "Today" : DAYS[day.getDay()]))
        .child(div().text_size(T.xs).text_color(O.mutedFg).child(`${DAYS[day.getDay()]}, ${MONTHS[day.getMonth()]} ${day.getDate()}`)))
      .when(!isToday, (el) => el.child(this.pageItem("cal-today", (cx2) => shift(0)(cx2), div().id("cal-today").h(28).px(10).rounded(R.md).flex().items_center().cursor_pointer()
        .text_size(T.sm).text_color(O.fg).border(1).border_color(O.border).hover((st) => st.bg(O.fg + "14"))
        .on_click((_e, cx2) => shift(0)(cx2)).child("Today"))))
      .child(navBtn("cal-prev", "chevron-left", "Previous day", shift(-1)))
      .child(navBtn("cal-next", "chevron-right", "Next day", shift(1)));
    const note = (text, color = O.passive) => div().px(16).py(14).text_size(T.sm).text_color(color).child(text);
    const shell = (body) => v_flex().id("cal-page").size_full().min_h(0).bg(NEUTRAL[900]).text_color(O.fg).child(head).child(body);
    if (!c || c.loading) return shell(note("Reading your calendar… (the first time takes a minute)"));
    if (c.connected === false) return shell(note("No calendar connected."));
    // This day's meetings: all-day ones as chips, timed ones as blocks.
    const dayStart = day.getTime(), dayEnd = dayStart + 86400000;
    const evs = c.events ?? [];
    const allDay = evs.filter((e) => e.allDay && String(e.start).slice(0, 10) <= key && String(e.end).slice(0, 10) > key);
    const timed = evs.filter((e) => !e.allDay).map((e) => ({ ...e, s: new Date(e.start).getTime(), e: new Date(e.end).getTime() }))
      .filter((e) => e.e > dayStart && e.s < dayEnd).sort((a, b) => a.s - b.s || b.e - a.e);
    // Side by side where they overlap: each takes the first free column of its cluster.
    const cols = [];
    let cluster = [], clusterEnd = 0;
    const close = () => { const n = Math.max(...cluster.map((x) => x.col)) + 1; cluster.forEach((x) => { x.n = n; }); cluster = []; };
    for (const e of timed) {
      if (cluster.length && e.s >= clusterEnd) close();
      let col = 0;
      while (cluster.some((x) => x.col === col && x.e > e.s)) col++;
      e.col = col; cluster.push(e); cols.push(e); clusterEnd = Math.max(clusterEnd, e.e);
    }
    if (cluster.length) close();
    // The hours shown: 7am-9pm, stretched to fit what's on.
    const hourOf = (t) => (t - dayStart) / 3600000;
    const first = Math.max(0, Math.min(7, ...timed.map((e) => Math.floor(hourOf(e.s)))));
    const last = Math.min(24, Math.max(21, ...timed.map((e) => Math.ceil(hourOf(e.e)))));
    const yOf = (t) => (Math.max(first, Math.min(last, hourOf(t))) - first) * HOUR;
    const width = this.calW ?? 320, lane = Math.max(40, width - GUTTER - 10);
    const block = (e, i) => {
      const top = yOf(e.s), h = Math.max(22, yOf(e.e) - top - 2), w = lane / e.n;
      const tint = tintOf(e.title), past = e.e < now.getTime(), on = e.s <= now.getTime() && e.e > now.getTime();
      const joinNow = e.join && e.e > now.getTime() && e.s - now.getTime() < 10 * 60000;
      return this.pageItem(`cal-ev-${i}`, () => (joinNow ? exec("open", [e.join]) : e.link && openLink(e.link)), v_flex().id(`cal-ev-${i}`).absolute().top(top).left(GUTTER + e.col * w).w(w - 3).h(h).px(8).py(4).gap(2).overflow_hidden()
        .rounded(R.md).bg(tint + (past ? "1f" : "33")).border_l(3).border_color(tint).cursor_pointer()
        .hover((st) => st.bg(tint + "4d")).tooltip(e.location ? `${e.title} · ${e.location}` : e.title || "Busy")
        .on_click((_e, cx2) => { if (e.link) openLink(e.link); cx2.notify(); })
        .child(h_flex().gap(6).items_center()
          .child(div().flex_1().min_w(0).truncate().text_size(T.sm).font_medium().text_color(past ? O.fg + "99" : O.fg).child(e.title || "Busy"))
          .when(Boolean(joinNow), (el) => el.child(div().id(`cal-join-${i}`).h(20).px(8).flex_none().rounded_full().flex().items_center()
            .bg(O.ready + (on ? "" : "cc")).text_size(T.xs).font_semibold().text_color("#0b0b0b").cursor_pointer()
            .on_click((_e, cx2) => { cx2.stop_propagation(); exec("open", [e.join]); }).child("Join"))))
        .when(h >= 36, (el) => el.child(div().truncate().font_family(MONO).text_size(T.xs).text_color(O.fg + "99")
          .child(`${hm(new Date(e.s))} – ${hm(new Date(e.e))}`))));
    };
    const hours = Array.from({ length: last - first + 1 }, (_, i) => first + i);
    const grid = div().id("cal-grid").relative().w_full().h((last - first) * HOUR + 12)
      .on_size_change((size, cx2) => { const w = Math.round(size.width); if (w && w !== this.calW) { this.calW = w; cx2.notify(); } })
      .children(hours.map((h) => div().absolute().top((h - first) * HOUR).left(0).right(0).h(1)
        .child(div().absolute().top(-7).left(0).w(GUTTER - 8).text_size(T.xs).font_family(MONO).text_color(O.passive).child(h < 24 ? hourLabel(h) : ""))
        .child(div().absolute().top(0).left(GUTTER).right(0).h(1).bg(O.border))))
      .children(cols.map(block))
      .when(isToday && hourOf(now.getTime()) >= first && hourOf(now.getTime()) <= last, (el) => el.child(div().absolute().top(yOf(now.getTime()) - 1).left(GUTTER - 6).right(0).h(2)
        .child(div().absolute().top(-3).left(0).size(8).rounded_full().bg(O.failed))
        .child(div().absolute().top(0).left(6).right(0).h(2).bg(O.failed))));
    const body = v_flex().id("cal-scroll").flex_1().min_h(0).overflow_y_scrollbar()
      .when(Boolean(c.error), (el) => el.child(note(c.error, O.failed)))
      .when(allDay.length > 0, (el) => el.child(h_flex().px(14).pt(10).gap(6).flex_wrap().children(allDay.map((e, i) =>
        div().id(`cal-ad-${i}`).h(24).px(10).rounded_full().flex().items_center().cursor_pointer().bg(tintOf(e.title) + "33")
          .text_size(T.xs).text_color(O.fg).on_click((_e, cx2) => { if (e.link) openLink(e.link); cx2.notify(); }).child(e.title || "All day")))))
      .when(!timed.length && !c.error, (el) => el.child(note(isToday ? "Nothing on today." : "Nothing on this day.")))
      .child(div().px(10).pt(14).pb(10).child(grid));
    return shell(body);
  },
};
