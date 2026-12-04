// The top bar's recent chips: what's on screen as a recent entry, its tint, and the chips you
// click, close and drag. Mixed into PipelineBoard by main.js.
import { div, svg } from "gpui-kit";
import { wavyOutline } from "./squiggle.js";
import { O, R, T } from "./look.js";
import { h_flex } from "gpui-base";
import { layout as herdrLayout, shared } from "herdr";
import { closeCurrent, forget, moveRecent, navRecord, recentCurrent, recentList, remember, reopen } from "./recent.js";
import { BACKDROP_TINT, PROJECT_PAGES, STACK, findNode } from "./main.js";

export const topbarMethods = {
  // Recent (the top bar): what's on screen right now, as a recent entry. A chat in the centre, a chat on
  // the Chats page, a PR on Reviews, else the place and page you're on. (Tickets are recorded as they open.)
  currentRecent() {
    const center = shared("pipeline.center");
    if (findNode(herdrLayout(), STACK)?.active === "agent" && center?.agent) {
      const a = center.agent;
      return { key: `agent:${a.key ?? a.addr}`, kind: "chat", title: a.who ?? "Chat", icon: "pipeline-board/icons/chat", open: { agent: a } };
    }
    if (findNode(herdrLayout(), STACK)?.active === "agent" && center?.kind === "ticket") {
      const t = center.ticket;
      return { key: `ticket:${t.id}`, kind: "ticket", title: t.title ? `${t.id} · ${t.title}` : t.id, icon: "pipeline-board/icons/ticket", open: { ticket: t.id } };
    }
    const scope = this.scopeOf(), page = this.pageOf();
    if (scope === "agents" && shared("pipeline.sessSel")) {
      const id = shared("pipeline.sessSel");
      const s = [...(shared("pipeline.sessOpen") ?? []), ...(shared("pipeline.sessions") ?? [])].find((x) => x.id === id);
      const title = (shared("pipeline.sessTitles") ?? {})[id] ?? s?.title ?? "Chat";
      return { key: `session:${id}`, kind: "chat", title, icon: "pipeline-board/icons/chat", open: { session: { id, title } } };
    }
    if (scope === "prs" && shared("pipeline.prSel")) {
      const pr = (shared("pipeline.deskPrs") ?? []).find((x) => x.id === shared("pipeline.prSel"));
      if (pr) return { key: `pr:${pr.id}`, kind: "pr", title: pr.title, icon: "pr-review/icons/pr", open: { pr: pr.id } };
    }
    const ICON = { needs: "pr-review/icons/status-review", prs: "pr-review/icons/pr", projects: "pr-review/icons/project", agents: "pipeline-board/icons/chat",
      settings: "workspace-chrome/settings" };
    const proj = this.hiveNames().includes(scope);
    const title = scope === "all" && page === "assistants" ? "Assistants" : scope === "all" && page === "bots" ? "Agents"
      : proj && page !== "overview" && page !== "board" ? `${this.scopeName(scope)} · ${(PROJECT_PAGES.find(([k]) => k === page) ?? [0, page])[1]}` : this.scopeName(scope);
    const icon = scope === "all" ? (page === "assistants" || page === "bots" ? "pipeline-board/icons/bot" : "pipeline-board/icons/ticket") : ICON[scope] ?? "pr-review/icons/project";
    return { key: `place:${scope}:${page}`, kind: "place", title, icon, open: { place: { scope, page } } };
  },

  // A recent entry's colour: its place's tint, as the nav uses (a chat → Chats, a ticket → My issues, a PR → Reviews).
  recentTint(e) {
    const o = e.open ?? {};
    const key = o.place ? (o.place.scope === "all" ? (o.place.page === "assistants" ? "assistants" : "board") : o.place.scope)
      : o.ticket ? "board" : o.pr ? "prs" : "agents";
    return key === "settings" ? O.fg : BACKDROP_TINT[this.backdropOf(key)] ?? O.fg;
  },

  trackRecent() {
    try { const e = this.currentRecent(); remember(e); navRecord(e); } catch {}
  },

  // The chips: newest first; the one you're on is lit. A click reopens it; × (on hover) drops it.
  // Dragging a chip: press, move 5px, and a line shows where it lands; let go to drop it there.
  endChipDrag(cx) {
    const d = this.rcDrag;
    this.rcDrag = null;
    if (!d?.moving) return;
    this.rcDragJust = true;
    this.rcDragT = cx.timer.after(60, () => { this.rcDragJust = false; });
    if (d.over && d.over !== d.key) moveRecent(d.key, d.over, d.after);
    cx.notify();
  },

  recentChips() {
    const list = recentList(), cur = recentCurrent(), d = this.rcDrag;
    const line = (key, after) => (d?.moving && d.over === key && d.after === after && d.key !== key
      ? div().w(2).h(20).flex_none().rounded_full().bg(O.fg + "cc") : null);
    return list.flatMap((e, i) => {
      const on = e.key === cur;
      const tint = this.recentTint(e), sz = this.rcSz;
      // The one you're on looks like the nav's selected row: its place's colour as a soft box, a still
      // wavy outline (gentler, for the smaller chip) and a coloured icon. The others just hover.
      const chip = h_flex().id(`rc-${i}`).relative().flex_shrink(1).min_w(0).max_w(200).h(28).pl(10).pr(5).gap(7).items_center().rounded(R.md).cursor_pointer()
        .text_size(T.sm).text_color(on ? O.fg : O.fg + "a6")
        .when(on, (el) => el.bg(tint + "1f").on_size_change((size, cx) => {
          const o = this.rcSz;
          if (!o || Math.abs(o.w - size.width) > 0.5 || Math.abs(o.h - size.height) > 0.5) { this.rcSz = { w: size.width, h: size.height }; cx.notify(); }
        }))
        .when(on && Boolean(sz), (el) => el.child(wavyOutline(sz.w, sz.h, tint + "d9", { r: 7, inset: 1.5, amp: 0.8, period: 8 })))
        .when(!on, (el) => el.hover((st) => st.bg(O.fg + "12").text_color(O.fg)))
        .tooltip(e.title)
        .when(d?.moving && d.key === e.key, (el) => el.opacity(0.4))
        // Pressing doesn't drag the window: it may start a chip drag; a click (no drag) reopens it.
        .on_mouse_down("left", (ev, cx) => { cx.stop_propagation(); this.rcDrag = { key: e.key, x0: ev.position.x, moving: false, over: null, after: false }; })
        .on_mouse_move((ev, cx) => {
          const dr = this.rcDrag;
          if (!dr) return;
          if (!dr.moving && Math.abs(ev.position.x - dr.x0) < 5) return;
          const after = (ev.local_position?.x ?? 0) > (ev.bounds?.width ?? 0) / 2;
          if (dr.moving && dr.over === e.key && dr.after === after) return;
          dr.moving = true; dr.over = e.key; dr.after = after;
          cx.notify();
        })
        .on_click((_e, cx) => { if (this.rcDragJust || this.rcDrag?.moving) return; if (!on) reopen(e); cx.notify(); })
        .child(svg(`mods/${e.icon}.svg`).size(14).flex_none().text_color(on ? tint : O.fg + "99"))
        .child(div().flex_1().min_w(0).truncate().child(e.title))
        // The tab you're on closes too (as ctrl-W: you land on the one to its left).
        .when(on, (el) => el.child(div().id("rc-close").size(18).flex_none().rounded(R.sm).flex().items_center().justify_center()
          .text_color(O.fg + "80").hover((st) => st.bg(O.fg + "1f").text_color(O.fg)).tooltip("Close tab (ctrl-W)")
          .on_mouse_down("left", (_e, cx) => { cx.stop_propagation(); closeCurrent(); cx.notify(); })
          .on_click((_e, cx) => cx.stop_propagation())
          .child("×")))
        .when(!on, (el) => el.child(div().id(`rcx-${i}`).size(18).flex_none().rounded(R.sm).flex().items_center().justify_center()
          .text_color(O.fg + "80").hover((st) => st.bg(O.fg + "1f").text_color(O.fg))
          .on_mouse_down("left", (_e, cx) => { cx.stop_propagation(); forget(e.key); cx.notify(); })
          .on_click((_e, cx) => cx.stop_propagation())
          .child("×")));
      return [line(e.key, false), chip, line(e.key, true)].filter(Boolean);
    });
  },
};
