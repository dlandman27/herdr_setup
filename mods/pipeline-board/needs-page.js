// The Needs you page: bots' and queens' questions as items with their answers, All clear when
// nothing waits. (Other Claude sessions' needs are needs.js.) Mixed into PipelineBoard by main.js.
import { div, image, svg } from "gpui-kit";
import { JOB_COLOR, MONO, N as NEUTRAL, O, R, SANS, T } from "./look.js";
import { Textarea, h_flex, v_flex } from "gpui-base";
import { closeOverlay, exec, openOverlay, props, setShared, shared, home } from "herdr";
import { projectSlug } from "./hive.js";
import * as ui from "./ui.js";
import { sessionNeedItem, sessionNeeds } from "./needs.js";
import { CURL } from "./island.js";
import { HIVE, JOB, PIPE, REVIEW, ago, linkify, queenIcon, SOLIDS } from "./main.js";
import { openLink } from "./links.js";
// hc by its full path: Herdr can start without the shell's PATH (~/.local/bin isn't on it).
const HC = `${home()}/.local/bin/hc`;

export const needsPageMethods = {
  // Needs you with nothing waiting: the sleeping ram, a still squiggle under it, and what's going on
  // meanwhile.
  allClear() {
    const scope = this.scopeOf();
    const agents = (shared("pipeline.side")?.agents ?? []).filter((a) => a.role !== "shepherd" && (scope === "all" || scope === "needs" || a.project === scope));
    const working = agents.filter((a) => a.status === "working").length;
    // The sleeping ram (hive/all-clear.png) and the words, filling the page's big box.
    return v_flex().id("all-clear").flex_1().min_h(0).items_center().justify_center().gap(8).px(28).py(24)
      .child(image("mods/pipeline-board/hive/all-clear.png").w(this.narrow() ? 220 : 300).h(this.narrow() ? 133 : 182))
      .child(div().text_size(T.xl).font_semibold().text_color(O.fg).child("All clear"))
      .child(div().text_size(T.base).text_color(O.mutedFg).child("Nothing needs you right now."))
      .child(div().max_w(360).text_size(T.sm).text_color(O.passive).text_center()
        .child(agents.length ? `${working ? `${working} of ${agents.length}` : `${agents.length}`} agent${agents.length === 1 ? "" : "s"} ${working ? "working" : "running"} on their own. Questions land here.` : "Questions from bots and queens land here."));
  },

  // Needs you (the place): every board's ✋s and queens' questions, then any other Claude session waiting
  // on Dylan (needs.js), filtered by the tabs at the top. No title: the nav says where you are.
  needsPage(t, mine, hiveNeeds) {
    const filter = shared("pipeline.needsFilter") ?? "";
    const allSess = sessionNeeds(), botN = mine.length + hiveNeeds.length;
    const bots = filter !== "sessions", sess = filter !== "bots" ? allSess : [];
    const count = (bots ? botN : 0) + sess.length;
    const tab = (k, label, n) => [k, label, { count: n, alert: n > 0 }];
    // One bento box, like a project's Overview: the filter tabs in its top bar; under them what's waiting
    // (or All clear), and on the right lighter boxes inside it for what's going on meanwhile (agents,
    // reviews, issues in flight), each a click to its page.
    const sd = shared("pipeline.side") ?? {}, narrow = this.narrow();
    const box = (id) => v_flex().id(id).rounded(R.box).bg(NEUTRAL[900] + "e6").border(1).border_color(O.cardEdge).shadow_sm().overflow_hidden();
    const go = (scope, page) => setShared("pipeline.goScope", { scope, page, at: Date.now() });
    const agents = (sd.agents ?? []).filter((a) => a.role !== "shepherd"), working = agents.filter((a) => a.status === "working").length;
    const prs = (shared("pipeline.deskPrs") ?? []).length;
    const stat = (id, icon, label, n, sub, color, onClick, extra = null) => v_flex().id(id).flex_none().rounded(R.lg).bg(NEUTRAL[800]).border(1).border_color(O.cardEdge).p(16).gap(6).cursor_pointer()
      .hover((st) => st.border_color(color + "66")).on_click((_e, cx) => { onClick(); cx.notify(); })
      .child(h_flex().gap(8).items_center()
        .child(svg(`mods/${icon}.svg`).size(14).text_color(color))
        .child(div().flex_1().text_size(T.xs).font_semibold().text_color(O.mutedFg).child(label.toUpperCase()))
        .child(div().text_size(T.xs).text_color(O.passive).child("→")))
      .child(div().text_size(28).font_semibold().text_color(O.fg).child(String(n)))
      .child(div().text_size(T.sm).text_color(O.mutedFg).child(sub))
      .when(Boolean(extra), (el) => el.child(extra));
    const tints = sd.tints ?? {};
    const side = v_flex().id("needs-side").p(12).gap(8).when(!narrow, (el) => el.w(324).flex_none().h_full().min_h(0).overflow_y_scrollbar())
      .child(stat("nd-agents", "pipeline-board/icons/chat", "Agents", agents.length, working ? `${working} working right now` : agents.length ? "all quiet" : "none running",
        tints.agents ?? O.fg, () => go("agents", "running"),
        agents.length ? h_flex().gap(4).pt(2).children(agents.slice(0, 8).map((a) => div().size(22).rounded_full().overflow_hidden().child(this.face(a, 22) ?? div()))) : null))
      .child(stat("nd-reviews", "pr-review/icons/pr", "Reviews", prs, prs ? `PR${prs === 1 ? "" : "s"} waiting on your review` : "nothing to review", tints.prs ?? O.fg, () => go("prs", "review")))
      .child(stat("nd-flight", "pipeline-board/icons/ticket", "In flight", sd.inFlight ?? 0, "issues being built, tested or shipped", tints.tickets ?? O.fg, () => go("all", "board")));
    const list = (count ? v_flex().id("needs-page").flex_1().min_w(0).min_h(0).p(12).gap(10).overflow_y_scrollbar()
          .when(bots && mine.length + hiveNeeds.length > 0, (el) => el.child(this.needsStrip(t, mine, hiveNeeds)))
          .children(sess.map((n) => sessionNeedItem(this, n)))
        : v_flex().flex_1().min_w(0).child(this.allClear()));
    const bar = h_flex().flex_none().h(44).px(12).items_center().border_b(1).border_color(O.border)
      .child(ui.tabs("needs-tabs", [tab("", "Everything", botN + allSess.length), tab("bots", "Bots & queens", botN), tab("sessions", "Claude sessions", allSess.length)],
        filter, (k, cx) => { setShared("pipeline.needsFilter", k); cx.notify(); }));
    return v_flex().flex_1().min_h(0).px(12).py(4)
      .child(box("needs-main").flex_1().min_h(0).w_full()
        // (The filter tabs are in the sidebar while it shows Needs you's list.)
        .when(!this.listInNav?.(), (el) => el.child(bar))
        .child((narrow ? v_flex().overflow_y_scrollbar() : h_flex()).id("needs-body").flex_1().min_h(0).w_full()
          .child(narrow ? side : list).child(narrow ? list : side)));
  },

  // Needs you as a dropdown under the top bar's pill: what's waiting, each with its answers. Opened by
  // the copy that's asked (a pane copy, so it loads the tickets and plans itself).
  // Opened from the top bar's island, it sits over the island (as if the island grew into it, like a
  // live activity): centred on the bar, its top on the island's.
  openNeedsMenu() {
    const n = ((shared("pipeline.side") ?? {}).needCount ?? 0) + sessionNeeds().length;
    if (this.needsMenuId != null) closeOverlay(this.needsMenuId);
    // Lined up on the island (top bar: 4px gap, then the pill 30 tall in the middle of the 40px bar), so the
    // menu can grow out of the pill: it starts at the pill's size and spot (fromW) and morphs to its own.
    // (Hung from the header's bottom edge, 44px down; 14px wider each side for the curled corners.)
    const W = 540, at = this.topW ? { x: Math.round(this.topW / 2 - W / 2 - CURL), y: 44 } : undefined;
    const H = Math.min(600, 64 + Math.max(1, n) * 260);
    this.needsMenuId = openOverlay({ mod: "pipeline-board", kind: "popup", frame: "none", width: W + 2 * CURL, height: H, linger: 280,
      ...(at ? { at } : {}), props: { part: "pane", scope: "needs", page: "needs", needsMenu: true, maxH: H, fromW: Math.round((this.islW ?? 160) + 20) } });
  },

  // The dropdown by keyboard: it takes the keys as it opens, on its first stop; ↑/↓ step through each
  // item's header, links and answers, Enter picks, Esc shuts it (Herdr's own Esc for popups).
  walkNeedsMenu(t, mine, hiveNeeds) {
    const el = this.walkPage(() => this.needsMenu(t, mine, hiveNeeds));
    if (!this.nmKeys && this.zoneFocus && this.renderCx) {
      this.nmKeys = true;
      this.renderCx.timer.after(0, (cx) => { try { this.zoneFocus.focus(); } catch {} this.pageOn = true; this.pageCur = this.pageRows?.[0]?.id ?? null; cx.notify(); });
    }
    if (!this.zoneFocus) return el;
    return el.track_focus(this.zoneFocus).on_key_down((e, cx) => {
      if (e.key === "escape") { cx.stop_propagation(); return closeOverlay(props().overlay); }
      const rows = this.pageRows ?? [];
      if ((e.key === "up" || e.key === "left") && rows[0]?.id === this.pageCur) return cx.stop_propagation();
      if (this.pageKeyDown(e, cx)) { cx.stop_propagation(); cx.notify(); }
    });
  },

  // The island grown: its own line on top (centred, as in the bar), then what's waiting, compact,
  // with the answers right there. It fades in as it opens.
  needsMenu(t, mine, hiveNeeds) {
    const sess = sessionNeeds(), n = mine.length + hiveNeeds.length + sess.length;
    this.compactNeeds = true;
    // Everything answered: shut the dropdown a moment after (the ✓ shows first).
    const open = mine.filter((c) => !this.wasAnswered(c.id)).length + hiveNeeds.filter(([nm]) => !this.wasAnswered(`h:${nm}`)).length + sess.length;
    if (n > 0 && open === 0 && props()?.overlay != null && !this.nmShutT) this.nmShutT = this.renderCx?.timer.after(900, (cx) => this.shrinkClose(cx));
    if (!this.nmShown && !this.nmT) this.nmT = this.renderCx?.timer.after(16, (cx) => { this.nmShown = true; cx.notify(); });
    // (Sized by what's in it, not by the popup: a list that flexes to fill an unsized box collapses.)
    // (No taller than the popup it's in: past that its list scrolls.)
    const maxH = (props()?.maxH ?? 600) - 2;
    // The morph: the box starts as the island pill (its width, 30 tall, round) and grows to the menu's width and
    // its content's height (measured: nmH), its words fading in; the content keeps its full width inside,
    // centred, so nothing reflows as it grows.
    // Closing (a click beside it: Herdr shares herdr.closing and waits; or shut from here): it shrinks back into the pill.
    const closing = this.nmClosing || (props()?.overlay != null && shared("herdr.closing") === props().overlay);
    const W = 540, fromW = Math.min(W, props()?.fromW ?? 180), on = Boolean(this.nmShown) && !closing;
    const h = on && this.nmH ? Math.min(maxH, this.nmH) : 30;
    const content = v_flex().id("needs-menu").w(W).max_h(maxH).flex_none()
      .on_size_change((size, cx) => { if (Math.abs((this.nmH ?? 0) - size.height) > 0.5) { this.nmH = size.height; cx.notify(); } })
      .child(h_flex().flex_none().h(38).px(14).gap(8).items_center().justify_center()
        .child(div().size(7).rounded_full().bg(n ? O.needs : O.passive))
        .child(div().text_size(T.sm).font_medium().text_color(n ? O.needs : O.mutedFg).child(n ? `${n} need${n === 1 ? "s" : ""} you` : "All clear"))
        // The full Asks page (grouped, the Queen's recommendations, keys, batches, rules).
        .child(div().id("nm-open-asks").ml(8).px(8).h(22).rounded(R.sm).flex().items_center().cursor_pointer().text_size(T.xs).text_color(O.mutedFg)
          .hover((st) => st.bg(O.hover).text_color(O.fg))
          .on_click((_e, cx) => { setShared("pipeline.goScope", { scope: "all", page: "asks", at: Date.now() }); this.shrinkClose(cx); })
          .child("Open all →")))
      // (A scroll area needs a definite height: the list is measured (nmLH) and the area set to it, up to the
      // drawer's room; with only a max height it never scrolled.)
      .child(n ? v_flex().id("needs-menu-list").w_full().h(Math.max(40, Math.min(this.nmLH ?? 200, maxH - 40))).overflow_y_scrollbar()
          .child(v_flex().id("needs-menu-inner").w_full().flex_none().px(8).pb(8).gap(6)
            .on_size_change((size, cx) => { if (Math.abs((this.nmLH ?? 0) - size.height) > 0.5) { this.nmLH = size.height; cx.notify(); } })
            .when(mine.length + hiveNeeds.length > 0, (el) => el.child(this.needsStrip(t, mine, hiveNeeds)))
            .children(sess.map((x) => sessionNeedItem(this, x))))
        : v_flex().w_full().items_center().justify_center().gap(4).p(20)
          .child(div().font_semibold().child("All clear"))
          .child(div().text_size(T.sm).text_color(O.mutedFg).child("Nothing needs you right now.")));
    return this.islandDrawer("needs-morph", { W, fromW, h: Math.min(maxH, this.nmH ?? 0), on: on && Boolean(this.nmH), content });
  },

  // Shut the dropdown from here: shrink it back into the pill, then close it.
  shrinkClose(cx) {
    if (this.nmClosing || props()?.overlay == null) return;
    this.nmClosing = true;
    cx?.notify();
    this.nmCloseT = this.renderCx?.timer.after(260, () => closeOverlay(props().overlay));
  },

  // In the island: a flat row (no card or edge bar), the asker's line, the question, then the answers
  // and the buttons in one row under it, so nothing runs off the side.
  needItemCompact(id, { edge, face, who, tint, where, title, since, linked, onClick, choices, actions, tools }) {
    const choice = ([label, fn], i) => this.pageItem(`${id}-c${i}`, (cx) => fn(cx), h_flex().id(`${id}-c${i}`).w_full().min_h(32).py(6).px(10).gap(10).items_center().rounded(R.md)
      .bg(O.fg + "0d").cursor_pointer().hover((st) => st.bg(O.fg + "1a"))
      .on_click((_e, cx) => { cx.stop_propagation(); fn(cx); })
      .child(div().size(18).flex_none().rounded(R.sm).bg(O.fg + "14").flex().items_center().justify_center().font_family(MONO).text_size(T.xs).text_color(O.mutedFg).child(String(i + 1)))
      .child(div().flex_1().min_w(0).text_size(T.sm).font_medium().line_height(1.35).child(label)));
    return v_flex().id(id).w_full().px(10).py(10).gap(8).rounded(16).bg(O.fg + "08")
      .child(this.pageItem(`${id}-head`, (cx) => onClick(cx), h_flex().id(`${id}-head`).gap(8).items_center().min_w(0).cursor_pointer().on_click((_e, cx) => onClick(cx))
        .child(div().size(6).flex_none().rounded_full().bg(edge))
        .when(Boolean(face), (el) => el.child(face))
        .child(div().flex_none().text_size(T.sm).font_semibold().text_color(tint ?? O.fg).child(who))
        .child(div().flex_1().min_w(0).truncate().text_size(T.xs).text_color(O.mutedFg).child(title ? `${where} · ${title}` : where))
        .when(Boolean(since), (el) => el.child(div().flex_none().text_size(T.xs).text_color(O.passive).child(ago(since))))))
      .child(div().text_size(T.sm).line_height(1.5).text_color(O.fg).child(linked.text))
      .when(linked.links.length > 0, (el) => el.child(h_flex().gap(6).flex_wrap().children(linked.links.map((l, i) =>
        this.pageItem(`${id}-link-${i}`, () => openLink(l.url), h_flex().id(`${id}-link-${i}`).h(24).px(9).gap(6).items_center().rounded_full().cursor_pointer()
          .bg(O.working + "1f").text_size(T.xs).font_medium().text_color(O.working).hover((st) => st.bg(O.working + "33"))
          .on_click((_e, cx) => { cx.stop_propagation(); openLink(l.url); })
          .child(l.label).child("↗"))))))
      .when(choices.length > 0, (el) => el.child(v_flex().w_full().gap(4).children(choices.map(choice))))
      .when(actions.length + tools.length > 0, (el) => el.child(h_flex().gap(6).flex_wrap().items_center().children([...actions, ...tools])));
  },

  // An answered item, until the ask clears: who and what, and what you sent, quiet.
  sentItem(id, who, where, text) {
    return h_flex().id(`${id}-sent`).w_full().px(12).py(10).gap(8).items_center().rounded(16).bg(O.fg + "05")
      .child(svg("mods/workspace-chrome/check.svg").size(13).flex_none().text_color(O.ready))
      .child(div().flex_none().text_size(T.sm).font_medium().text_color(O.mutedFg).child(who))
      .child(div().flex_none().text_size(T.xs).text_color(O.passive).child(where))
      .child(div().flex_1().min_w(0).truncate().text_size(T.sm).text_color(O.fg).child(`Sent: ${text}`));
  },

  needReplyEl() { return Textarea.new(this.needReply).w_full().text_size(T.base); },

  // Each item says what's asked and offers the answers: a stage's own actions (review, release),
  // the bot's options as buttons, Reply for anything else, Done for a plain to-do.
  needsStrip(t, list, hiveNeeds = []) {
    const armed = (c) => Date.now() < (this.armed?.[c.id] ?? 0);
    // In the top bar's dropdown, a button that opens something (a chat, the ticket) shuts the dropdown, or
    // what it opened sits hidden behind it and the click seems to do nothing.
    const shut = (fn) => (cx) => { fn(cx); if (props()?.needsMenu && props()?.overlay != null) this.shrinkClose(cx); };
    return v_flex().gap(10).w_full()
      .children(hiveNeeds.map(([name, need]) => {
        const k = projectSlug(name);
        const sent = this.wasAnswered(`h:${name}`);
        if (sent) return this.sentItem(`hneed-${k}`, this.plans[name]?.queen ?? "Queen", name, sent.text);
        const queen = this.plans[name]?.queen;
        return this.needItem(`hneed-${k}`, {
          edge: HIVE.honey, face: queenIcon(queen, 30, "waiting"), who: queen ?? "Queen", tint: JOB_COLOR.queen, where: name, title: queen ?? null, since: need.at, text: need.text,
          onClick: (cx) => { this.pickTab(name); cx.notify(); },
          choices: (need.options ?? []).map((o) => [o, (cx) => this.answerHive(name, need, o, cx)]),
          tools: [ui.button(`hsess-${k}`, "Open chat", { variant: "outline", size: "xs", onClick: shut((cx) => (this.queenAgent(name) ? this.popQueen(name) : this.openQueen(name, cx))) })],
          // A note with nothing to choose (e.g. "Project done"): Dismiss clears it.
          actions: (need.options ?? []).length ? [] : [ui.button(`hdismiss-${k}`, "Dismiss", { variant: "secondary", onClick: (cx) => this.answerHive(name, need, "Seen", cx) })],
        });
      }))
      .children(list.map((c) => {
        if (c.stuck && !c.you) return this.stuckItem(t, c);
        const sent = this.wasAnswered(c.id);
        if (sent) return this.sentItem(`need-${c.id}`, this.askerRobot(c) ?? JOB(this.askerRole(c)), c.id, sent.text);
        const need = c.raw?.needs ?? {};
        // A ✋ merge stage asks without options of its own: give it the two answers.
        const options = need.options?.length ? need.options : c.stage === "ready-to-merge" ? ["Merge", "Not yet"] : [];
        if (need.kind === "permission" && need.from) return this.permissionItem(c, need);
        // The chat to open: the bot that asked, else the ticket's current bot, else its shepherd.
        const chat = need.from ?? c.agent ?? c.raw?.agents?.shepherd ?? null;
        const actions = [];
        if (c.stage === "review-alpha-pr") actions.push(ui.button(`rev-${c.id}`, "Review changes", { variant: "default", onClick: () => this.openTicket(c, { diff: true, session: true }) }));
        if (c.stage === "ready-to-ship") actions.push(
          ui.button(`rev-${c.id}`, "Review", { variant: "secondary", onClick: () => this.openTicket(c, { diff: true }) }),
          ui.button(`ship-n-${c.id}`, armed(c) ? "Click again to release" : "Release", { variant: armed(c) ? "destructive" : "default", onClick: (cx) => this.ship(c, cx) }));
        if (!REVIEW.has(c.stage) && !need.auto && !options.length) actions.push(ui.button(`done-${c.id}`, "Mark done", { variant: "secondary", onClick: (cx) => this.needDone(c, cx) }));
        return this.needItem(`need-${c.id}`, {
          edge: O.needs, face: this.face({ role: this.askerRole(c), robot: this.askerRobot(c), waiting: true }, 30), who: this.askerRobot(c) ?? JOB(this.askerRole(c)), tint: JOB_COLOR[this.askerRole(c)], where: c.id, title: c.title,
          since: need.at ?? c.since, text: this.stageAsk(c.raw) ?? need.text ?? c.label, onClick: () => this.openTicket(c),
          choices: options.map((o) => [o, (cx) => this.answer(c, o, cx)]), actions,
          tools: [
            chat ? ui.button(`sess-${c.id}`, "Open chat", { variant: "outline", size: "xs", onClick: shut(() => this.popChat(this.agentOf(c, chat))) }) : null,
            c.draft ? ui.button(`draft-${c.id}`, "Slack draft", { variant: "ghost", size: "xs", onClick: shut(() => this.openDraft(c)) }) : null,
            !REVIEW.has(c.stage) ? ui.button(`reply-${c.id}`, "Reply", { variant: "ghost", size: "xs", onClick: shut(() => this.openTicket(c)) }) : null,
          ],
        });
      }));
  },

  // A bot stopped at a permission prompt: what it wants to run, and Allow / Deny, which press the key
  // in its session (a message can't answer a permission dialog).
  permissionItem(c, need) {
    const role = this.askerRole(c);
    const press = (keys, cx) => cx.spawn(async (cx) => {
      await exec(HC, ["keys", need.from, ...keys]);
      await exec(PIPE, ["clear", c.id]);
      await this.load();
      cx.notify();
    });
    return this.needItem(`perm-${c.id}`, {
      edge: O.review, face: this.face({ role, robot: this.askerRobot(c), waiting: true }, 30), who: this.askerRobot(c) ?? JOB(role), tint: JOB_COLOR[role],
      where: c.id, title: c.title, since: need.at, onClick: () => this.popChat(this.agentOf(c, need.from)),
      text: need.text,
      actions: [
        ...(need.detail ? [div().w_full().max_w(860).px(10).py(8).rounded(R.md).bg(O.bg).border(1).border_color(O.border)
          .font_family(MONO).text_size(T.xs).text_color(O.fg).line_height(1.5).child(need.detail)] : []),
        ui.button(`perm-yes-${c.id}`, "Allow once", { variant: "default", onClick: (cx) => press(["enter"], cx) }),
        ui.button(`perm-no-${c.id}`, "Deny", { variant: "destructive", onClick: (cx) => press(["esc"], cx) }),
      ],
      tools: [ui.button(`perm-chat-${c.id}`, "Open chat", { variant: "outline", size: "xs", onClick: () => this.popChat(this.agentOf(c, need.from)) })],
    });
  },

  // Which bot is asking: the one named in needs.from, else the one on the ticket's current stage.
  askerRole(c) {
    const from = c.raw?.needs?.from;
    const hit = Object.entries(c.raw?.agents ?? {}).find(([, a]) => a === (from ?? c.agent));
    return hit?.[0] ?? "shepherd";
  },

  askerRobot(c) { return c.raw?.robots?.[this.askerRole(c)] ?? c.robot ?? null; },

  // One Needs you item. A header (who's asking, on what, how long ago, and small tools on the right),
  // the question at a readable width, then the answers: numbered rows, one per option, and any stage
  // actions (Review, Release, Mark done) under them.
  needItem(id, { edge, face, who, tint = null, where, title, since, text, onClick, choices = [], actions = [], tools = [] }) {
    const linked = linkify(text);
    const tl = tools.filter(Boolean);
    if (this.compactNeeds) return this.needItemCompact(id, { edge, face, who, tint, where, title, since, linked, onClick, choices, actions, tools: tl });
    const choice = ([label, fn], i) => this.pageItem(`${id}-c${i}`, (cx) => fn(cx), h_flex().id(`${id}-c${i}`).w_full().min_h(36).py(7).px(10).gap(10).items_center().rounded(R.md)
      .border(1).border_color(O.input).bg(O.bg).cursor_pointer().hover((st) => st.bg(O.muted).border_color(O.borderStrong))
      .on_click((_e, cx) => { cx.stop_propagation(); fn(cx); })
      .child(div().size(20).flex_none().rounded(R.sm).bg(O.muted).flex().items_center().justify_center().font_family(MONO).text_size(T.xs).text_color(O.mutedFg).child(String(i + 1)))
      .child(div().flex_1().min_w(0).text_size(T.base).font_medium().line_height(1.35).child(label)));
    return ui.card(id, { wash: edge }).w_full()
      .child(h_flex().w_full()
        .child(div().w(3).flex_none().bg(edge))
        .child(v_flex().flex_1().min_w(0).px(16).py(12).gap(10)
          .child(this.pageItem(`${id}-head`, (cx) => onClick(cx), h_flex().gap(8).items_center().min_w(0).cursor_pointer().on_click((_e, cx) => onClick(cx))
            .when(Boolean(face), (el) => el.child(face))
            .child(div().flex_none().text_size(T.base).font_semibold().text_color(tint ?? O.fg).child(who))
            .child(div().flex_none().font_family(MONO).text_size(T.xs).text_color(O.mutedFg).child(where))
            .when(Boolean(title), (el) => el.child(div().flex_1().min_w(0).truncate().text_size(T.sm).text_color(O.mutedFg).child(title)))
            .when(!title, (el) => el.child(div().flex_1()))
            .when(Boolean(since), (el) => el.child(div().flex_none().text_size(T.xs).text_color(O.passive).child(`${ago(since)} ago`)))
            .children(tl)))
          .child(div().max_w(860).text_size(T.base).line_height(1.55).text_color(O.fg).child(linked.text))
          .when(linked.links.length > 0, (el) => el.child(h_flex().gap(6).flex_wrap().pt(2).children(linked.links.map((l, i) =>
            this.pageItem(`${id}-link-${i}`, () => openLink(l.url), h_flex().id(`${id}-link-${i}`).h(26).px(10).gap(6).items_center().rounded_full().cursor_pointer()
              .bg(O.working + "1f").border(1).border_color(O.working + "4d").text_size(T.sm).font_medium().text_color(O.working)
              .hover((st) => st.bg(O.working + "33"))
              .on_click((_e, cx) => { cx.stop_propagation(); openLink(l.url); })
              .child(l.label).child(div().text_size(T.xs).child("↗")))))))
          .when(choices.length > 0, (el) => el.child(v_flex().w_full().max_w(720).gap(6).children(choices.map(choice))))
          .when(actions.length > 0, (el) => el.child(h_flex().gap(8).flex_wrap().children(actions)))));
  },
};
