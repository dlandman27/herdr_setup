// My issues → All: every open ticket of your Linear team(s), not just yours, as a list grouped by
// status, with a search box. A click opens the ticket in the main panel. Mixed into PipelineBoard.
import { div, svg } from "gpui-kit";
import { v_flex, h_flex, Input, InputState, Popup } from "gpui-base";
import { exec, setShared, shared } from "herdr";
import { O, T, R, MONO, N as NEUTRAL } from "./look.js";
import { LINEAR_KEYCHAIN } from "./main.js";

const FRESH_MS = 120000; // read again after two minutes
const MAX = 750; // tickets read (250 a page)
const GROUPS = [["started", "In progress"], ["unstarted", "Todo"], ["triage", "Triage"], ["backlog", "Backlog"]];
const PRIO = ["No priority", "Urgent", "High", "Medium", "Low"];

export const allTicketsMethods = {
  // The search box (made in init: an input can't be created while rendering).
  allTicketsInit() {
    this.allQ = InputState.new({ placeholder: "Search all tickets" });
    this.allQ.on("change", (_e, cx) => cx.notify());
  },

  // Your teams' open tickets, read in pages; kept a couple of minutes.
  loadAllTickets(cx) {
    const have = this.allT;
    if (have?.busy || (have && Date.now() - have.at < FRESH_MS)) return;
    this.allT = { ...(have ?? { items: [] }), busy: true, at: have?.at ?? 0 };
    cx.spawn(async (cx) => {
      try {
        if (!this.key) this.key = (await exec("security", ["find-generic-password", "-s", LINEAR_KEYCHAIN, "-w"])).stdout?.trim();
        const ask = async (query, variables) => {
          const j = await (await fetch("https://api.linear.app/graphql", { method: "POST",
            headers: { "Content-Type": "application/json", Authorization: this.key }, body: JSON.stringify({ query, variables }) })).json();
          if (j.errors) throw new Error(j.errors[0]?.message ?? "Linear said no");
          return j.data;
        };
        const me = (await ask("{ viewer { name teams { nodes { id key } } } }")).viewer;
        const teams = me.teams.nodes.map((t) => t.id);
        const items = [];
        let after = null;
        while (items.length < MAX) {
          const d = await ask(`query($teams: [ID!], $after: String) { issues(first: 250, after: $after, orderBy: updatedAt,
            filter: { team: { id: { in: $teams } }, state: { type: { nin: ["completed", "canceled"] } } }) {
            nodes { identifier title url priority updatedAt state { name type color } project { name } projectMilestone { name } assignee { name } }
            pageInfo { hasNextPage endCursor } } }`, { teams, after });
          items.push(...d.issues.nodes);
          if (!d.issues.pageInfo.hasNextPage) break;
          after = d.issues.pageInfo.endCursor;
        }
        this.allT = { items, me: me.name, at: Date.now(), busy: false, error: null };
      } catch (e) {
        this.allT = { items: this.allT?.items ?? [], at: Date.now(), busy: false, error: String(e?.message ?? e) };
      }
      cx.notify();
    });
  },

  // My issues in the sidebar: a search box, whose tickets (Mine / Everyone, a dropdown), the active
  // ones (in progress), then every open ticket. The search narrows both; a click opens the ticket.
  ticketsNav() {
    this.loadAllTickets(this.renderCx);
    const all = this.allT?.items ?? [];
    let who = "mine";
    try { who = localStorage.getItem("ticketsNavWho") || "mine"; } catch {}
    const mine = (t) => Boolean(this.allT?.me) && t.assignee?.name === this.allT.me;
    const q = (this.allQ?.value() ?? "").trim().toLowerCase();
    const words = q.split(/\s+/).filter(Boolean);
    const hay = (t) => `${t.identifier} ${t.title} ${t.project?.name ?? ""} ${t.assignee?.name ?? ""} ${t.state?.name ?? ""}`.toLowerCase();
    const shown = all.filter((t) => (who === "all" || mine(t)) && words.every((w) => hay(t).includes(w)))
      .sort((a, b) => ((a.priority || 9) - (b.priority || 9)) || String(b.updatedAt).localeCompare(String(a.updatedAt)));
    const active = shown.filter((t) => t.state?.type === "started"), rest = shown.filter((t) => t.state?.type !== "started");
    const openId = shared("pipeline.ticketOpen")?.ticket?.id;
    const row = (t) => h_flex().id(`tn-${t.identifier}`).flex_none().h(30).px(8).gap(8).items_center().rounded(R.md).cursor_pointer()
      .when(t.identifier === openId, (el) => el.bg(O.fg + "14"))
      .hover((st) => st.bg(O.fg + "0f")).tooltip(`${t.identifier} · ${t.title}${t.state?.name ? ` · ${t.state.name}` : ""}`)
      .on_click(() => setShared("pipeline.openTicket", { id: t.identifier, title: t.title, url: t.url }))
      .child(div().flex_none().size(8).rounded_full().bg(t.state?.color ?? O.passive))
      .child(div().flex_none().font_family(MONO).text_size(T.xs).text_color(O.mutedFg).child(t.identifier))
      .child(div().flex_1().min_w(0).truncate().text_size(T.sm).text_color(O.fg + "cc").child(t.title));
    const head = (id, label, n) => h_flex().id(id).flex_none().px(8).pt(12).pb(4).gap(6).items_center()
      .child(div().text_size(T.xs).font_semibold().text_color(O.passive).child(label))
      .child(div().text_size(T.xs).text_color(O.passive).child(String(n)));
    // Whose tickets: a dropdown (a popup over the list).
    const open = Boolean(this.tnWhoOpen), WHO = [["mine", "Mine"], ["all", "Everyone"]];
    const pick = Popup.new("tn-who-pop", h_flex().id("tn-who").h(26).px(8).gap(4).flex_none().items_center().rounded(R.md).cursor_pointer()
      .bg(O.fg + "0a").hover((st) => st.bg(O.fg + "14")).text_size(T.xs).text_color(O.fg + "cc")
      .on_click((_e, cx) => { this.tnWhoOpen = !open; cx.notify(); })
      .child((WHO.find(([k]) => k === who) ?? WHO[0])[1])
      .child(svg("mods/workspace-chrome/chevron-down.svg").size(10).text_color(O.mutedFg))).anchor("top_right")
      .when(open, (el) => el.content(v_flex().id("tn-who-menu").mt(4).w(140).p(6).gap(2).rounded(R.card).bg(O.card).border(1).border_color(O.cardEdge).shadow_lg()
        .on_mouse_down_out((_e, cx) => { this.tnWhoOpen = false; cx.notify(); })
        .children(WHO.map(([k, l]) => h_flex().id(`tn-who-${k}`).h(32).px(8).items_center().rounded(R.md).cursor_pointer().hover((st) => st.bg(O.hover))
          .on_click((_e, cx) => { try { localStorage.setItem("ticketsNavWho", k); } catch {} this.tnWhoOpen = false; cx.notify(); })
          .child(div().flex_1().text_size(T.sm).text_color(O.fg).child(l))
          .when(k === who, (e2) => e2.child(div().text_size(T.sm).text_color(O.fg).child("✓")))))));
    const status = this.allT?.error ? `Couldn't read Linear: ${this.allT.error}` : this.allT?.busy && !all.length ? "Reading tickets…" : !shown.length ? (q ? "Nothing matches." : "No open tickets.") : null;
    return v_flex().id("tickets-nav").flex_1().min_h(0)
      .child(h_flex().flex_none().mx(6).mb(4).gap(6).items_center()
        .child(h_flex().flex_1().min_w(0).h(32).px(8).gap(6).items_center().rounded(R.md).bg(O.fg + "0a")
          .child(svg("mods/workspace-chrome/search.svg").size(13).flex_none().text_color(O.mutedFg))
          .child(this.allQ ? div().flex_1().min_w(0).child(Input.new(this.allQ).w_full().text_size(T.sm).text_color(O.fg)) : div().flex_1()))
        .child(pick))
      .child(v_flex().id("tickets-nav-list").flex_1().min_h(0).px(4).pb(8).overflow_y_scrollbar()
        .when(Boolean(status), (el) => el.child(div().px(8).py(10).text_size(T.sm).text_color(O.mutedFg).child(status)))
        .when(active.length > 0, (el) => el.child(head("tn-h-active", "ACTIVE", active.length)).children(active.map(row)))
        .when(rest.length > 0, (el) => el.child(head("tn-h-all", who === "all" ? "ALL TICKETS" : "MY TICKETS", rest.length)).children(rest.slice(0, 300).map(row)))
        .when(rest.length > 300, (el) => el.child(div().px(8).py(6).text_size(T.xs).text_color(O.mutedFg).child(`and ${rest.length - 300} more: search to narrow it`))));
  },

  allTicketsView() {
    this.loadAllTickets(this.renderCx);
    const all = this.allT?.items ?? [];
    const q = (this.allQ?.value() ?? "").trim().toLowerCase();
    const words = q.split(/\s+/).filter(Boolean);
    const hay = (t) => `${t.identifier} ${t.title} ${t.project?.name ?? ""} ${t.assignee?.name ?? ""} ${t.state?.name ?? ""}`.toLowerCase();
    const shown = all.filter((t) => words.every((w) => hay(t).includes(w)));
    const sort = this.sortBy ?? "priority";
    const order = (a, b) => sort === "recent" ? String(b.updatedAt).localeCompare(String(a.updatedAt))
      : sort === "milestone" ? String(a.projectMilestone?.name ?? "~").localeCompare(String(b.projectMilestone?.name ?? "~"), undefined, { numeric: true })
      : ((a.priority || 9) - (b.priority || 9)) || String(b.updatedAt).localeCompare(String(a.updatedAt));
    const row = (t) => h_flex().id(`at-${t.identifier}`).flex_none().h(36).px(10).gap(10).items_center().rounded(R.md).cursor_pointer()
      .hover((st) => st.bg(O.hover))
      .on_click(() => setShared("pipeline.openTicket", { id: t.identifier, title: t.title, url: t.url }))
      .child(div().flex_none().size(9).rounded_full().bg(t.state?.color ?? O.passive).tooltip(t.state?.name ?? ""))
      .child(div().flex_none().w(84).font_family(MONO).text_size(T.xs).text_color(O.mutedFg).child(t.identifier))
      .child(div().flex_1().min_w(0).overflow_hidden().whitespace_nowrap().text_ellipsis().text_size(T.sm).text_color(O.fg).child(t.title))
      .when(t.priority > 0 && t.priority <= 2, (el) => el.child(div().flex_none().text_size(T.xs).text_color(t.priority === 1 ? O.failed : O.mutedFg).child(PRIO[t.priority])))
      .when(Boolean(t.project), (el) => el.child(div().flex_none().max_w(180).overflow_hidden().whitespace_nowrap().text_ellipsis().text_size(T.xs).text_color(O.mutedFg).child(t.project.name)))
      .child(div().flex_none().w(110).overflow_hidden().whitespace_nowrap().text_ellipsis().text_size(T.xs).text_color(t.assignee ? O.mutedFg : O.passive)
        .child(t.assignee?.name ?? "Unassigned"));
    const kids = [];
    for (const [type, label] of GROUPS) {
      const list = shown.filter((t) => (t.state?.type ?? "backlog") === type).sort(order);
      if (!list.length) continue;
      kids.push(h_flex().id(`atg-${type}`).flex_none().px(10).pt(14).pb(6).gap(8).items_center()
        .child(div().text_size(T.xs).font_semibold().text_color(O.passive).child(label.toUpperCase()))
        .child(div().text_size(T.xs).text_color(O.passive).child(String(list.length))));
      kids.push(...list.slice(0, 200).map(row));
      if (list.length > 200) kids.push(div().px(10).py(6).text_size(T.xs).text_color(O.mutedFg).child(`and ${list.length - 200} more: search to narrow it`));
    }
    const status = this.allT?.error ? `Couldn't read Linear: ${this.allT.error}` : this.allT?.busy && !all.length ? "Reading your teams' tickets…" : null;
    return v_flex().id("all-tickets").flex_1().min_h(0).px(12).py(4)
      .child(v_flex().flex_1().min_h(0).rounded(R.box).bg(NEUTRAL[900]).border(1).border_color(O.cardEdge).overflow_hidden()
        .child(h_flex().flex_none().h(52).px(16).gap(10).items_center().border_b(1).border_color(O.border)
          .child(svg("mods/workspace-chrome/search.svg").size(15).flex_none().text_color(O.mutedFg))
          .child(div().flex_1().min_w(0).child(Input.new(this.allQ).w_full()))
          .child(div().flex_none().text_size(T.xs).text_color(O.passive).child(`${shown.length} of ${all.length}`)))
        .child(status ? div().px(16).py(14).text_size(T.sm).text_color(O.mutedFg).child(status)
          : v_flex().id("all-list").flex_1().min_h(0).px(6).pb(8).overflow_y_scrollbar().children(kids)));
  },
};
