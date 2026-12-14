// The top bar's recent chips: what's on screen as a recent entry, its tint, and the chips you
// click, close and drag. Mixed into PipelineBoard by main.js.
import { div, svg } from "gpui-kit";
import { wavyOutline } from "./squiggle.js";
import { blob, libFace, statusOf as faceStatus } from "./blob.js";
import { O, R, T, N as NEUTRAL } from "./look.js";
import { h_flex } from "gpui-base";
import { layout as herdrLayout, shared, setShared } from "herdr";
import { closeCurrent, forget, navRecord, recentCurrent, recentList, remember, reopen } from "./recent.js";
import { BACKDROP_TINT, PROJECT_PAGES, STACK, findNode } from "./main.js";

const RC_GAP = 4;

export const topbarMethods = {
  // Recent (the top bar): what's on screen right now, as a recent entry. A chat in the centre, a chat on
  // the Chats page, a PR on Reviews, else the place and page you're on. (Tickets are recorded as they open.)
  currentRecent() {
    const center = shared("pipeline.center");
    // A ticket open as a page of My issues.
    const to = shared("pipeline.ticketOpen");
    if (to?.ticket && this.scopeOf() === "all") {
      const t = to.ticket;
      return { key: `ticket:${t.id}`, kind: "ticket", title: t.title ? `${t.id} · ${t.title}` : t.id, icon: "pipeline-board/icons/ticket", open: { ticket: t.id } };
    }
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
    const title = scope === "all" && page === "assistants" ? "Assistants" : scope === "all" && page === "system" ? "System" : scope === "all" && page === "bots" ? "Agents"
      : proj && page !== "overview" && page !== "board" ? `${this.scopeName(scope)} · ${(PROJECT_PAGES.find(([k]) => k === page) ?? [0, page])[1]}` : this.scopeName(scope);
    const icon = scope === "all" ? (page === "system" ? "workspace-chrome/monitor" : page === "assistants" || page === "bots" ? "pipeline-board/icons/bot" : "pipeline-board/icons/ticket") : ICON[scope] ?? "pr-review/icons/project";
    return { key: `place:${scope}:${page}`, kind: "place", title, icon, open: { place: { scope, page } } };
  },

  // A recent entry's colour: its place's tint, as the nav uses (a chat → Chats, a ticket → My issues, a PR → Reviews).
  recentTint(e) {
    const o = e.open ?? {};
    const key = o.place ? (o.place.scope === "all" ? (o.place.page === "assistants" || o.place.page === "system" ? o.place.page : "board") : o.place.scope)
      : o.ticket ? "board" : o.pr ? "prs" : "agents";
    return key === "settings" ? O.fg : BACKDROP_TINT[this.backdropOf(key)] ?? O.fg;
  },

  // A chat's bot: the running agent whose session it is, a queen (her session's terminal is her project's
  // lead), else the bot desk's records say it was (pipeline.sessBots). One that isn't running counts as
  // live while its chat is (`live`, or the chat list's "active").
  sessionBot(id, live = null) {
    const agents = (shared("pipeline.side") ?? {}).agents ?? [];
    const run = agents.find((x) => x.session === id);
    if (run) return run;
    const addr = (shared("pipeline.sessAddr") ?? {})[id];
    const q = addr && Object.keys(this.plans ?? {}).find((k) => this.plans[k]?.lead === addr);
    const was = (shared("pipeline.sessBots") ?? {})[id];
    if (!q && !was) return null;
    const on = live ?? Boolean([...(shared("pipeline.sessions") ?? []), ...(shared("pipeline.sessOpen") ?? [])].find((x) => x.id === id)?.active);
    return { ...(q ? this.queenAgent(q) : was), running: on };
  },
  // A chat's face: the one picked for it (pipeline.chatFaces), its bot's, else a steel robot picked by the chat.
  sessionFace(id, size, live = null) {
    const a = this.sessionBot(id, live), pick = (shared("pipeline.chatFaces") ?? {})[id];
    if (pick) return libFace(pick, a ? faceStatus({ running: a.live ?? a.running ?? true, waiting: a.waiting, status: a.status, stage: a.stage }) : "working", size);
    return a ? this.face(a, size) : blob(id, "working", size);
  },
  // A recent chip's face: a chat's (as above), a bot's terminal's, else none (the place's icon).
  recentFace(e) {
    const o = e.open ?? {}, agents = (shared("pipeline.side") ?? {}).agents ?? [];
    if (o.session) return this.sessionFace(o.session.id, 16);
    if (!o.agent) return null;
    return this.face(agents.find((x) => (o.agent.key && x.key === o.agent.key) || (o.agent.addr && x.addr === o.agent.addr)) ?? o.agent, 16);
  },

  trackRecent() {
    try { const e = this.currentRecent(); remember(e); navRecord(e); } catch {}
  },

  // The chips: newest first; the one you're on is lit. A click reopens it; × (on hover) drops it.
  // Dragging one (as the right panel's tabs): press and move 5px, the chip floats under the pointer and the
  // others slide out of its way; letting go glides it into its spot and keeps that order.
  rcWidth(k) { return this.rcW?.[k] ?? 140; },

  // The drag follows the pointer anywhere on the bar (main.js puts this on the strip).
  chipDragMove(ev, cx) {
    const d = this.rcDrag;
    if (!d || (!d.moving && Math.abs(ev.position.x - d.x0) < 5)) return;
    d.moving = true;
    d.x = d.left + (ev.position.x - d.x0);
    cx.notify();
  },

  endChipDrag(cx) {
    const d = this.rcDrag;
    this.rcDrag = null;
    if (!d?.moving) return;
    this.rcDragJust = true;
    this.rcDragT = cx.timer.after(60, () => { this.rcDragJust = false; });
    if (!d.order) return cx.notify();
    let toX = 0;
    for (const k of d.order) { if (k === d.key) break; toX += this.rcWidth(k) + RC_GAP; }
    this.rcSettle = { key: d.key, order: d.order, fromX: d.x, toX, go: false };
    const save = () => {
      this.rcSettle = null;
      // (A drag stays within its side of the island: its slice of the list is reordered in place.)
      const now = recentList(), from = d.from ?? 0, mid = d.order.map((k) => now.find((x) => x.key === k)).filter(Boolean);
      const list = [...now.slice(0, from), ...mid, ...now.slice(from + mid.length)];
      if (list.length === now.length) setShared("pipeline.recent", list);
    };
    this.rcSettleT = [cx.timer.after(16, (cx) => { if (this.rcSettle) this.rcSettle.go = true; cx.notify(); }),
      cx.timer.after(220, (cx) => { save(); cx.notify(); })];
    cx.notify();
  },

  // The tabs from..to of the list (the top bar puts some each side of the dynamic island).
  recentChips(from = 0, to = Infinity) {
    const list = recentList().slice(from, to), cur = recentCurrent(), wOf = (k) => this.rcWidth(k);
    const mine = (k) => list.some((e) => e.key === k);
    const d = this.rcDrag && mine(this.rcDrag.key) ? this.rcDrag : null;
    const xs = (l) => { const at = {}; let x = 0; for (const e of l) { at[e.key] = x; x += wOf(e.key) + RC_GAP; } return at; };
    let shown = list;
    if (d?.moving) {
      const me = list.find((e) => e.key === d.key), others = list.filter((e) => e.key !== d.key);
      const mid = d.x + wOf(d.key) / 2;
      let x = 0, at = others.length;
      for (let j = 0; j < others.length; j++) { if (mid < x + wOf(others[j].key) / 2) { at = j; break; } x += wOf(others[j].key) + RC_GAP; }
      shown = me ? [...others.slice(0, at), me, ...others.slice(at)] : list;
      d.order = shown.map((e) => e.key);
    }
    const settle = !d?.moving && this.rcSettle && mine(this.rcSettle.key) ? this.rcSettle : null;
    if (settle) shown = settle.order.map((k) => list.find((e) => e.key === k)).filter(Boolean);
    const live = d?.moving ? d : settle;
    const shift = {};
    if (live) { const from = xs(list), to = xs(shown); for (const e of list) shift[e.key] = to[e.key] - from[e.key]; }
    const chipOf = (e, j, float = false) => {
      const i = j + from;
      const on = e.key === cur, held = Boolean(live) && live.key === e.key;
      if (held && !float) return div().id(`rc-gap-${i}`).flex_none().w(wOf(e.key)).h(28);
      const tint = this.recentTint(e), sz = this.rcW?.[e.key] ? { w: this.rcW[e.key], h: 28 } : null, hov = !float && !held && this.rcHover === e.key;
      // The one you're on looks like the nav's selected row: its place's colour as a soft box, a still
      // wavy outline (gentler, for the smaller chip) and a coloured icon. The others just hover.
      let chip = h_flex().id(`rc-${i}${float ? "-float" : ""}`).relative().flex_shrink(1).min_w(0).max_w(200).h(28).pl(12).pr(5).gap(7).items_center().rounded_full().cursor_pointer()
        .text_size(T.sm).font_medium().text_color(on || float ? O.fg : O.fg + "a6")
        // The page's chips (ui.tabs, List / Kanban): the one you're on a lighter pill with a faint outline.
        .when(on, (el) => el.bg(O.fg + "24").border(1).border_color(O.fg + "33").font_semibold())
        .when(!on, (el) => el.border(1).border_color("#00000000"))
        .on_size_change((size, cx) => {
          if (float) return;
          let changed = false;
          if (!held && Math.abs(wOf(e.key) - size.width) > 0.5) { (this.rcW ??= {})[e.key] = size.width; changed = true; }
          if (changed) cx.notify();
        })
        .when(!on && !float, (el) => el.hover((st) => st.bg(O.fg + "0f").text_color(O.fg)))
        .tooltip(e.title)
        // × only on the one you point at.
        .on_hover((over, cx) => { if (float) return; if (over) this.rcHover = e.key; else if (this.rcHover === e.key) this.rcHover = null; cx.notify(); })
        // Pressing doesn't drag the window: it may start a chip drag; a click (no drag) reopens it.
        .on_mouse_down("left", (ev, cx) => { cx.stop_propagation(); this.rcDrag = { from, key: e.key, x0: ev.position.x, left: xs(list)[e.key] ?? 0, moving: false }; })
        .on_mouse_up("left", (_e, cx) => this.endChipDrag(cx))
        .on_click((_e, cx) => { if (this.rcDragJust || this.rcDrag?.moving) return; if (!on) reopen(e); cx.notify(); })
        .child(this.recentFace(e) ?? svg(`mods/${e.icon}.svg`).size(14).flex_none().text_color(on ? O.fg : O.fg + "99"))
        .child(div().flex_1().min_w(0).truncate().child(e.title))
        // The tab you're on closes too (as ctrl-W: you land on the one to its left).
        .when(on && hov, (el) => el.child(div().id("rc-close").size(18).flex_none().rounded(R.sm).flex().items_center().justify_center()
          .text_color(O.fg + "80").hover((st) => st.bg(O.fg + "1f").text_color(O.fg)).tooltip("Close tab (ctrl-W)")
          .on_mouse_down("left", (_e, cx) => { cx.stop_propagation(); closeCurrent(); cx.notify(); })
          .on_click((_e, cx) => cx.stop_propagation())
          .child("×")))
        .when(!on && hov, (el) => el.child(div().id(`rcx-${i}`).size(18).flex_none().rounded(R.sm).flex().items_center().justify_center()
          .text_color(O.fg + "80").hover((st) => st.bg(O.fg + "1f").text_color(O.fg))
          .on_mouse_down("left", (_e, cx) => { cx.stop_propagation(); forget(e.key); cx.notify(); })
          .on_click((_e, cx) => cx.stop_propagation())
          .child("×")));
      // The dragged chip itself: solid, lifted, drawn last (over the others) where the pointer has it.
      if (float) return chip.absolute().top(0).left(d?.moving ? d.x : settle.go ? settle.toX : settle.fromX)
        .when(Boolean(settle), (el) => el.transition("left", { duration: 180, easing: "ease-out" }))
        .w(wOf(e.key)).flex_none().bg(NEUTRAL[700]).border(1).border_color("#ffffff26").shadow_lg().hover((st) => st.bg(NEUTRAL[700]));
      // (Its × keeps its room while hidden, so pointing at a tab doesn't shift the others.)
      if (!hov) chip = chip.child(div().size(18).flex_none());
      // (The keyboard remote can step onto it: Enter opens it.)
      chip = this.topItem?.(`rc-${e.key}`, () => { if (!on) reopen(e); }, chip) ?? chip;
      return live ? chip.left(shift[e.key] ?? 0).transition("left", { duration: 160, easing: "ease-out" }) : chip;
    };
    const fi = live ? list.findIndex((e) => e.key === live.key) : -1;
    return h_flex().id(`rc-row-${from}`).relative().flex_shrink(1).min_w(0).h(28).gap(RC_GAP).items_center()
      .children(list.map((e, i) => chipOf(e, i)))
      .when(fi >= 0, (el) => el.child(chipOf(list[fi], fi, true)));
  },
};
