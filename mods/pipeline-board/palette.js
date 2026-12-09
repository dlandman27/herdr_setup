// ⌘K: a menu over the whole window to jump anywhere in Hive. Type to find a place (a nav page or a
// project's page), a ticket, a PR, a Claude session or a running bot; ↑↓ and Enter (or a click) go
// there. Tab cycles the filter chips. Opened as a dialog (props.palette) by whichever copy hears
// the key; it reads what to list from shared state and asks the main board to go (goScope,
// openTicket, prSel, sideOp), the way the nav does.
import { div, svg } from "gpui-kit";
import { v_flex, h_flex, Input, InputState, ScrollHandle } from "gpui-base";
import { shared, setShared, props, closeOverlay, exec } from "herdr";
import { O, T, R, SANS, MONO, N as NEUTRAL, isLight } from "./look.js";
import { squiggled } from "./squiggle.js";
import { openSession } from "./sessions.js";
import { projectSlug } from "./hive.js";
import { rank, flat, remember, FILTERS } from "./palette-match.js";

// Each kind's colour: its place's backdrop tint (Tickets volcano, PRs plum, Agents ember).
const BASE_TINT = { inbox: "#38a3e0", needs: "#e0703f", tickets: "#e0703f", prs: "#c084fc", projects: "#6fbf73", agents: "#f59e0b", settings: "#94a3b8",
  ticket: "#e0703f", pr: "#c084fc", session: "#f59e0b", bot: "#f59e0b", place: "#38a3e0" };
// Light mode: deeper shades, so tints read on white.
const DEEP = { "#38a3e0": "#0369a1", "#e0703f": "#c2410c", "#c084fc": "#7e22ce", "#6fbf73": "#15803d", "#f59e0b": "#b45309", "#94a3b8": "#475569" };
const tint = (c) => (isLight() ? DEEP[c] ?? c : c);
const icon = (p) => `mods/${p}.svg`;

// The keys the menu takes from its search box (a binding beats on_key_down, so they're bound).
export const PALETTE_KEYS = ["up", "down", "tab", "shift-tab", "escape", "ctrl-n", "ctrl-p"]
  .map((k) => ({ keystroke: k, action: `hive_pal_${k.replace("-", "_")}`, context: "HivePalette > Input" }));

const PROJECT_PAGES = [["board", "Board"], ["agents", "Agents"], ["prs", "PRs"], ["releases", "Releases"], ["docs", "Docs"]];
const ROLE = (r) => (r ? r[0].toUpperCase() + r.slice(1) : "Bot");

// What the menu can reach, from what the board and nav share.
export function paletteItems() {
  const sd = shared("pipeline.side") ?? {};
  // The nav's colours (the board shares them); TINT only until it has.
  const pt = sd.tints ?? {};
  const TINT = { ...BASE_TINT, ...pt, ticket: pt.tickets ?? BASE_TINT.ticket, pr: pt.prs ?? BASE_TINT.pr, session: pt.agents ?? BASE_TINT.session, bot: pt.agents ?? BASE_TINT.bot };
  const items = [];
  const place = (key, title, scope, page, ic, color, extra = {}) =>
    items.push({ key: `place:${key}`, kind: "place", title, icon: ic, tint: color, go: { scope, page }, ...extra });
  const sessNeeds = (shared("pipeline.sessNeeds") ?? []).length;
  place("needs", "Needs you", "needs", "needs", "pr-review/icons/status-review", TINT.needs, { count: (sd.needCount ?? 0) + sessNeeds, keywords: "waiting blocked questions" });
  place("tickets", "My issues", "all", "board", "pipeline-board/icons/ticket", TINT.tickets, { keywords: "tickets board kanban" });
  place("prs", "Reviews", "prs", "review", "pr-review/icons/pr", TINT.prs, { count: (shared("pipeline.deskPrs") ?? []).length, keywords: "prs pull requests review" });
  place("projects", "Projects", "projects", "projects", "pr-review/icons/project", TINT.projects, { keywords: "hives" });
  place("agents", "Chats", "agents", "running", "pipeline-board/icons/chat", TINT.agents, { keywords: "agents sessions claude bots chat" });
  place("assistants", "Assistants", "all", "assistants", "pipeline-board/icons/bot", TINT.assistants ?? "#f08a4b", { keywords: "standup scheduled helpers" });
  place("system", "System", "settings", "settings", "workspace-chrome/monitor", "#94a3b8", { keywords: "ram memory cpu disk battery activity monitor processes" });
  place("settings", "Settings", "settings", "settings", "workspace-chrome/settings", TINT.settings, { keywords: "preferences" });
  for (const p of sd.projects ?? []) {
    const slug = projectSlug(p.name);
    const ptint = pt.byProject?.[p.name] ?? TINT.projects;
    place(`p:${slug}`, p.name, p.name, "overview", "pr-review/icons/project", ptint,
      { sub: p.total ? `Project · ${p.done}/${p.total} done` : "Project", keywords: "project hive overview", count: p.needs ?? 0 });
    for (const [k, l] of PROJECT_PAGES) place(`p:${slug}:${k}`, `${p.name} · ${l}`, p.name, k, "pr-review/icons/project", ptint, { deep: true, sub: "Project page" });
  }
  // Tickets: what needs you or is stuck first, then in flight, then the rest (the board's order).
  const order = (t) => (t.you ? 0 : t.stuck ? 1 : t.phase === "todo" ? 3 : t.phase === "shipped" ? 4 : 2);
  for (const t of [...(shared("pipeline.paletteTickets") ?? [])].sort((a, b) => order(a) - order(b)))
    items.push({ key: `ticket:${t.id}`, kind: "ticket", id: t.id, title: t.title || t.id, sub: [t.label, t.project].filter(Boolean).join(" · "),
      icon: "pipeline-board/icons/ticket", tint: TINT.ticket, flag: t.you ? "needs" : t.stuck ? "stuck" : null, open: { ticket: t.id },
      boost: t.phase === "shipped" ? -40 : 0 });
  for (const p of shared("pipeline.deskPrs") ?? [])
    items.push({ key: `pr:${p.id}`, kind: "pr", title: p.title, sub: [p.where, p.who].filter(Boolean).join(" · "), keywords: p.meta?.repo,
      icon: "pr-review/icons/pr", tint: TINT.pr, flag: p.urgent ? "needs" : null, open: { pr: p.id } });
  // Sessions: pinned, the open tabs, then the recent ones.
  const live = new Set((shared("pipeline.sessions") ?? []).filter((x) => x.active).map((x) => x.id));
  const seen = new Set();
  for (const [list, ic] of [[shared("pipeline.sessPinned") ?? [], "workspace-chrome/pin"], [shared("pipeline.sessOpen") ?? [], "workspace-chrome/terminal"], [shared("pipeline.sessions") ?? [], "workspace-chrome/terminal"]])
    for (const s of list) {
      if (!s?.id || seen.has(s.id)) continue;
      seen.add(s.id);
      items.push({ key: `session:${s.id}`, kind: "session", title: s.title || "Claude session", sub: live.has(s.id) ? "Running" : "Session",
        keywords: "claude chat", icon: ic, tint: TINT.session, live: live.has(s.id), open: { session: { id: s.id, title: s.title } } });
    }
  // Running bots: the job, not the character's name (Builder · PLAT-1099).
  for (const a of sd.agents ?? [])
    items.push({ key: `bot:${a.key}`, kind: "bot", title: a.role === "queen" ? `Queen · ${a.project ?? a.queen ?? ""}` : `${ROLE(a.role)} · ${a.ticket ?? ""}`,
      sub: [a.who, a.status === "blocked" ? "waiting on you" : a.status].filter(Boolean).join(" · "), keywords: `${a.ticket ?? ""} ${a.project ?? ""} bot`,
      icon: "pipeline-board/icons/bot", tint: TINT.bot, flag: a.status === "blocked" ? "needs" : null, live: a.status === "working", open: { agent: a } });
  return items;
}

// Any ticket in Linear: what you type (2+ letters, after a pause) is searched there too, and a ticket
// number on its own (PLAT-1234) is looked up exactly, closed or anyone's. The matches join the board's.
const LINEAR_KEYCHAIN = "herdr-linear"; // (main.js's)
const ISSUE = "identifier title state { name type } project { name } assignee { name }";
function searchLinear(view, cx) {
  const q = (view.palQ?.value() ?? "").trim();
  if (q.length < 2) { view.palLin = null; cx.notify(); return; }
  if (view.palLin?.q === q) return;
  view.palLin = { q, items: view.palLin?.items ?? [], busy: true };
  cx.notify();
  cx.spawn(async (cx) => {
    let items = [], error = null;
    try {
      if (!view.linKey) view.linKey = (await exec("security", ["find-generic-password", "-s", LINEAR_KEYCHAIN, "-w"])).stdout?.trim();
      const ask = (query, variables) => fetch("https://api.linear.app/graphql", { method: "POST",
        headers: { "Content-Type": "application/json", Authorization: view.linKey }, body: JSON.stringify({ query, variables }) }).then((r) => r.json());
      const exact = /^[a-z]+-\d+$/i.test(q);
      const [found, one] = await Promise.all([
        ask(`query($q: String!) { searchIssues(term: $q, first: 25) { nodes { ${ISSUE} } } }`, { q }),
        exact ? ask(`query($id: String!) { issue(id: $id) { ${ISSUE} } }`, { id: q.toUpperCase() }).catch(() => null) : null,
      ]);
      if (found?.errors && !found?.data) throw new Error(found.errors[0]?.message ?? "Linear said no");
      const nodes = [one?.data?.issue, ...(found?.data?.searchIssues?.nodes ?? [])].filter(Boolean);
      const seen = new Set();
      items = nodes.filter((n) => !seen.has(n.identifier) && seen.add(n.identifier)).map((n) => ({
        id: n.identifier, title: n.title, state: n.state?.name, done: ["completed", "canceled"].includes(n.state?.type),
        project: n.project?.name, who: n.assignee?.name, exact: n === one?.data?.issue,
      }));
    } catch (e) { error = "Couldn't reach Linear"; }
    // A slower answer to an older query is dropped.
    if ((view.palQ?.value() ?? "").trim() !== q) return;
    view.palLin = { q, items, busy: false, error };
    cx.notify();
  });
}

const readRecent = () => { try { return JSON.parse(localStorage.getItem("paletteRecent") || "[]"); } catch { return []; } };

// Go to the item (ask the main board, as the nav does) and close the menu.
export function pick(item) {
  if (!item) return;
  try { localStorage.setItem("paletteRecent", JSON.stringify(remember(readRecent(), item.key))); } catch {}
  const go = (scope, page) => setShared("pipeline.goScope", { scope, page, at: Date.now() });
  const o = item.open ?? {};
  if (item.go) go(item.go.scope, item.go.page);
  else if (o.ticket) setShared("pipeline.openTicket", { id: o.ticket });
  else if (o.pr) { setShared("pipeline.prSel", o.pr); go("prs", "review"); }
  // A chat: the Chats page, with it open as a click in the Chats list opens it (the whole session,
  // so a live one opens live, with its folder).
  else if (o.session) {
    const full = (shared("pipeline.sessions") ?? []).find((x) => x.id === o.session.id);
    go("agents", "running");
    openSession({ ...(full ?? {}), ...o.session, title: o.session.title || full?.title, active: Boolean(full?.active) });
  }
  else if (o.agent) setShared("pipeline.sideOp", { op: "center", view: { agent: o.agent }, at: Date.now() });
  setShared("pipeline.palette", null);
  try { closeOverlay(props().overlay); } catch {}
}

// The view's state (made in init: an input can't be created while rendering).
export function paletteInit(view, cx) {
  view.palQ = InputState.new({ placeholder: "Search places, tickets, PRs, sessions…" });
  view.palSel = 0;
  view.palFilter = "all";
  view.palSz = {};
  view.palScroll = ScrollHandle.new();
  view.palQ.on("change", (_e, cx) => { view.palSel = 0; view.palLinT = cx.timer.after(250, (cx) => searchLinear(view, cx)); cx.notify(); });
  view.palQ.on("submit", () => pick(view.palRows?.[view.palSel]));
  cx.bind_keys(PALETTE_KEYS);
  // Focus once it's on screen (the timer is kept, or it's cancelled).
  view.palFocus = cx.timer.after(30, () => view.palQ.focus());
  view.palReveal = cx.timer.after(16, (cx) => { view.palShown = true; cx.notify(); });
}

function key(view, k, cx) {
  const n = view.palRows?.length ?? 0;
  if (k === "escape") { setShared("pipeline.palette", null); try { closeOverlay(props().overlay); } catch {} return; }
  if (k === "down" || k === "ctrl_n") view.palSel = n ? (view.palSel + 1) % n : 0;
  else if (k === "up" || k === "ctrl_p") view.palSel = n ? (view.palSel - 1 + n) % n : 0;
  else if (k === "tab" || k === "shift_tab") {
    const i = FILTERS.findIndex(([f]) => f === view.palFilter);
    view.palFilter = FILTERS[(i + (k === "tab" ? 1 : FILTERS.length - 1)) % FILTERS.length][0];
    view.palSel = 0;
  }
  // The list's children are group labels and rows: reveal the row's index among them.
  const at = view.palIndex?.[view.palSel];
  if (at != null) view.palScroll.scroll_to_item(at);
  cx.notify();
}

const kbd = (text) => div().flex_none().h(20).min_w(20).px(5).rounded(R.sm).bg(O.fg + "10").border(1).border_color(O.border)
  .flex().items_center().justify_center().font_family(MONO).text_size(T.xs).text_color(O.mutedFg).child(text);

export function palettePage(view) {
  const items = paletteItems();
  // Linear's matches for what's typed, the ones not already on the board.
  const lin = view.palLin;
  const typedNow = (view.palQ?.value() ?? "").trim();
  if (lin?.q && lin.q === typedNow) {
    const have = new Set(items.map((x) => x.key));
    const tk = items.find((x) => x.kind === "ticket")?.tint ?? BASE_TINT.ticket;
    for (const t of lin.items)
      if (!have.has(`ticket:${t.id}`))
        items.push({ key: `ticket:${t.id}`, kind: "ticket", id: t.id, title: t.title || t.id, sub: [t.state, t.project, t.who].filter(Boolean).join(" · "),
          keywords: lin.q, icon: "pipeline-board/icons/ticket", tint: tk, open: { ticket: t.id }, boost: t.exact ? 2000 : t.done ? -40 : 0 });
  }
  const query = view.palQ?.value() ?? "";
  const groups = rank(items, query, { filter: view.palFilter, recent: readRecent() });
  const rows = flat(groups);
  view.palRows = rows;
  if (view.palSel >= rows.length) view.palSel = Math.max(0, rows.length - 1);
  const sel = rows[view.palSel];
  const counts = Object.fromEntries(FILTERS.map(([f]) => [f, f === "all" ? items.length : items.filter((x) => x.kind === f).length]));

  // Filter chips: the chosen one in its kind's colour with a wavy outline.
  const chips = h_flex().id("pal-chips").flex_none().px(14).pt(10).pb(6).gap(6).items_center()
    .children(FILTERS.filter(([f]) => f === "all" || counts[f] > 0).map(([f, label]) => {
      const pt = (shared("pipeline.side") ?? {}).tints ?? {};
      const KIND = { place: O.fg, ticket: pt.tickets, pr: pt.prs, session: pt.agents, bot: pt.agents };
      const on = view.palFilter === f, c = tint(f === "all" ? O.fg : KIND[f] ?? BASE_TINT[f] ?? O.fg);
      const chip = h_flex().id(`pal-f-${f}`).h(26).px(11).gap(6).items_center().rounded_full().cursor_pointer().text_size(T.xs).font_medium()
        .text_color(on ? c : O.mutedFg)
        .when(on, (el) => el.bg(c + "1f"))
        .when(!on, (el) => el.hover((st) => st.bg(O.hover).text_color(O.fg)))
        .on_click((_e, cx) => { view.palFilter = f; view.palSel = 0; view.palQ.focus(); cx.notify(); })
        .child(div().child(label))
        .when(f !== "all", (el) => el.child(div().text_color(on ? c + "b3" : O.passive).child(String(counts[f]))));
      return on ? squiggled(chip, `chip-${f}`, view.palSz, c + "b3", { r: 13, amp: 0.9, period: 10, width: 1.2 }) : chip;
    }));

  // The list: group labels and rows, as direct children (so ↑↓ can scroll a row into view).
  const kids = [];
  view.palIndex = [];
  let n = 0;
  for (const g of groups) {
    kids.push(div().id(`pal-g-${g.key}`).flex_none().h(30).px(12).pt(12).text_size(T.xs).font_semibold().text_color(O.passive).child(g.label.toUpperCase()));
    for (const it of g.items) {
      const i = n++, on = i === view.palSel, c = tint(it.tint ?? O.fg);
      view.palIndex[i] = kids.length;
      const row = h_flex().id(`pal-r-${it.key}`).flex_none().h(46).px(10).gap(12).items_center().rounded(R.md).cursor_pointer()
        .when(on, (el) => el.bg(c + (isLight() ? "14" : "1a")))
        .when(!on, (el) => el.hover((st) => st.bg(O.hover)))
        .on_mouse_move((_e, cx) => { if (view.palSel !== i) { view.palSel = i; cx.notify(); } })
        .on_click(() => pick(it))
        // The kind's tile: its icon on a wash of its colour, a dot when it's live or needs you.
        // Neutral like the nav's icons; the highlighted row takes its place's colour.
        .child(div().relative().flex_none().size(30).rounded(R.md).bg(on ? c + "33" : O.fg + "0f").flex().items_center().justify_center()
          .child(svg(icon(it.icon)).size(15).text_color(on ? c : O.fg + "b3"))
          .when(Boolean(it.flag || it.live), (el) => el.child(div().absolute().top(-2).right(-2).size(9).rounded_full()
            .border(2).border_color(O.card).bg(it.flag === "needs" ? O.needs : it.flag === "stuck" ? O.failed : O.ready))))
        .child(v_flex().flex_1().min_w(0).gap(1)
          .child(h_flex().min_w(0).gap(8).items_center()
            .when(Boolean(it.id), (el) => el.child(div().flex_none().font_family(MONO).text_size(T.xs).text_color(on ? c : O.mutedFg).child(it.id)))
            .child(div().flex_1().min_w(0).overflow_hidden().whitespace_nowrap().text_ellipsis().text_size(T.sm).font_medium().text_color(O.fg).child(it.title)))
          .when(Boolean(it.sub), (el) => el.child(div().min_w(0).overflow_hidden().whitespace_nowrap().text_ellipsis().text_size(T.xs).text_color(O.mutedFg).child(it.sub))))
        .when(Boolean(it.count) && !on, (el) => el.child(div().flex_none().min_w(20).h(20).px(6).rounded_full().flex().items_center().justify_center()
          .bg(it.flag === "needs" || it.key === "place:needs" ? O.needs : O.fg + "14").text_size(T.xs).font_semibold()
          .text_color(it.key === "place:needs" ? "#ffffff" : O.mutedFg).child(String(it.count))))
        .when(on, (el) => el.child(h_flex().flex_none().gap(6).items_center().text_size(T.xs).text_color(c)
          .child(div().child(it.kind === "place" ? "Go to" : "Open")).child(kbd("↵"))));
      kids.push(on ? squiggled(row, `row-${it.key}`, view.palSz, c + "a6", { r: 10, amp: 1, period: 14, width: 1.3 }) : row);
    }
  }
  const empty = !rows.length && v_flex().flex_1().items_center().justify_center().gap(6).pb(30)
    .child(svg(icon("workspace-chrome/search")).size(22).text_color(O.passive))
    .child(div().text_size(T.sm).text_color(O.fg).child(`Nothing matches “${query.trim()}”`))
    .child(div().text_size(T.xs).text_color(O.mutedFg).child(view.palFilter === "all" ? "Try a ticket number, a project or a PR's repo" : "Tab to search everything"));

  const card = v_flex().id("pal").size_full().relative().rounded(R.card).overflow_hidden().font_family(SANS).text_color(O.fg)
    .bg(isLight() ? O.card : NEUTRAL[900] + "fa").border(1).border_color(O.cardEdge).shadow_lg()
    .key_context("HivePalette")
    // The search: big, with what it's looking in and how to leave.
    .child(h_flex().id("pal-search").flex_none().h(58).px(18).gap(12).items_center().border_b(1).border_color(O.border)
      .child(svg(icon("workspace-chrome/search")).size(18).flex_none().text_color(sel ? tint(sel.tint) : O.mutedFg))
      .child(div().flex_1().min_w(0).text_size(T.lg).child(Input.new(view.palQ).w_full()))
      .child(kbd("esc")))
    .child(chips)
    .child(empty || v_flex().id("pal-list").flex_1().min_h(0).px(8).pb(8).overflow_y_scrollbar().track_scroll(view.palScroll).children(kids))
    // What the keys do, and where Enter goes.
    .child(h_flex().id("pal-foot").flex_none().h(36).px(14).gap(14).items_center().border_t(1).border_color(O.border).text_size(T.xs).text_color(O.mutedFg)
      .child(h_flex().gap(5).items_center().child(kbd("↑")).child(kbd("↓")).child(div().child("Move")))
      .child(h_flex().gap(5).items_center().child(kbd("↵")).child(div().child("Open")))
      .child(h_flex().gap(5).items_center().child(kbd("tab")).child(div().child("Filter")))
      .child(div().flex_1())
      .when(Boolean(lin?.busy || lin?.error) && typedNow.length >= 2, (el) => el.child(div().text_color(O.passive).child(lin.error ?? "Searching Linear…")))
      .child(div().text_color(O.passive).child(`${rows.length} ${rows.length === 1 ? "result" : "results"}`)));
  const keyed = ["up", "down", "tab", "shift_tab", "escape", "ctrl_n", "ctrl_p"].reduce((el, k) => el.on_action(`hive_pal_${k}`, (_e, cx) => key(view, k, cx)), card);
  // Fades up as it opens, like the board's dialogs.
  return div().size_full().relative().opacity(view.palShown ? 1 : 0).top(view.palShown ? 0 : 12)
    .transition("opacity", { duration: 160, easing: "ease-out" }).transition("top", { duration: 200, easing: "ease-out" })
    .child(keyed);
}
