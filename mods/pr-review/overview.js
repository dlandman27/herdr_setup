// The ticket window's ticket, laid out like Linear's issue view: title, description and activity in
// the main column; Properties, Needs you, Actions, Links and Bots in a sidebar. Narrow (when the
// session or changes panes are open beside it), everything stacks in one column, sidebar first.
// The pipeline part is read live from the ledger; the description and comments come from Linear.
import { div, image, svg } from "gpui-kit";
import { v_flex, h_flex, TextView, InputState, Input } from "gpui-base";
import { exec, home, run, terminals, openOverlay, closeOverlay, setShared, watchFolder } from "herdr";
import * as fs from "fs/promises";
import { threads, historyLine, relationRows, resourceRows } from "./issue-view.js";
// The board's look (a copy of pipeline-board/look.js; tests/look-sync.test.mjs keeps them the same):
// the ticket window draws with the board's colours and type scale, not Herdr's theme.
import { O, T, R } from "./look.js";
const BOARD = { dim: O.passive, muted: O.mutedFg, foreground: O.fg, border: O.border, blocked: O.needs, hover: O.hover,
  surface: O.card, accent: O.gold, background: O.bg, input: O.input };

const ROOT = `${home()}/.claude/pipeline`;
const LINEAR_KEYCHAIN = "herdr-linear";
const ROLES = { shepherd: "Shepherd", builder: "Builder", qa: "QA", release: "Release captain", monitor: "Prod monitor" };
const NARROW = 760;
const slug = (name) => name.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
const prName = (url) => {
  const m = /github\.com\/[^/]+\/([^/]+)\/pull\/(\d+)/.exec(url);
  return m ? `${m[1]} #${m[2]}` : url;
};
function ago(iso) {
  const m = Math.floor((Date.now() - Date.parse(iso)) / 60000);
  if (m < 1) return "now";
  if (m < 60) return `${m}m ago`;
  const h = Math.floor(m / 60);
  return h < 24 ? `${h}h ago` : `${Math.floor(h / 24)}d ago`;
}

export class Overview {
  constructor(props, cx) {
    this.id = props.ticket;
    this.props = props;
    this.ticket = null;
    this.issue = null;
    this.stages = {};
    this.repos = {};
    this.width = 1000;
    // The ticket takes the keyboard when the window opens and whenever it's clicked, so Escape closes
    // the window. In the session pane Escape stays the agent's (cmd-escape closes from anywhere).
    this.keys = cx.focus_handle();
    this.keys.focus();
    this.reply = InputState.new({ placeholder: "Reply to the bot…" });
    this.reply.on("submit", () => this.sendReply());
    // While the reply box has the keyboard, s and c are typing, not shortcuts.
    this.typing = false;
    this.reply.on("focus", () => { this.typing = true; });
    this.reply.on("blur", () => { this.typing = false; });
    cx.spawn(async (cx) => { await this.read(); cx.notify(); this.fetchPrs(cx); });
    this.fetchLinear(cx);
    this.prInfo = {}; // url -> { headRefName, state, isDraft }
    cx.timer.every(60000, (cx) => this.fetchPrs(cx));
    cx.timer.every(30000, (cx) => cx.notify());
    cx.spawn(async (cx) => {
      for (;;) {
        try { await watchFolder(`${ROOT}/tickets`); } catch { return; }
        await this.read();
        cx.notify();
      }
    });
  }

  async read() {
    try { this.stages = JSON.parse(await fs.readFile(`${ROOT}/stages.json`, "utf8")).stages; } catch {}
    try { this.repos = JSON.parse(await fs.readFile(`${ROOT}/repos.json`, "utf8")); } catch {}
    try { this.ticket = JSON.parse(await fs.readFile(`${ROOT}/tickets/${this.id}.json`, "utf8")); } catch { this.ticket = null; }
  }

  fetchPrs(cx) {
    cx.spawn(async (cx) => {
      for (const x of this.ticket?.prs ?? []) {
        const r = await exec("gh", ["pr", "view", x.url, "--json", "headRefName,state,isDraft"]).catch(() => null);
        if (r?.code === 0) this.prInfo[x.url] = JSON.parse(r.stdout);
      }
      cx.notify();
    });
  }

  fetchLinear(cx) {
    cx.spawn(async (cx) => {
      try {
        const key = (await exec("security", ["find-generic-password", "-s", LINEAR_KEYCHAIN, "-w"])).stdout.trim();
        const query = `query($id: String!) { issue(id: $id) { identifier title description url priorityLabel estimate
          priority state { name color type } assignee { name } cycle { number } project { name } projectMilestone { name } team { name }
          labels(first: 12) { nodes { name color } }
          attachments(first: 20) { nodes { title subtitle url sourceType createdAt } }
          children(first: 30) { nodes { identifier title state { name type color } } }
          relations(first: 20) { nodes { type relatedIssue { identifier title state { name type color } } } }
          inverseRelations(first: 20) { nodes { type issue { identifier title state { name type color } } } }
          comments(first: 50) { nodes { id body createdAt parent { id } user { name } botActor { name } externalUser { name } } }
          history(first: 30) { nodes { createdAt actor { name } botActor { name } fromState { name } toState { name }
            addedLabels { name } removedLabels { name } fromCycle { number } toCycle { number } } } } }`;
        const res = await fetch("https://api.linear.app/graphql", {
          method: "POST",
          headers: { "Content-Type": "application/json", Authorization: key },
          body: JSON.stringify({ query, variables: { id: this.id } }),
        });
        const j = await res.json();
        this.issue = j.data?.issue ?? null;
        this.linearError = j.errors?.[0]?.message ?? null;
      } catch (e) {
        this.linearError = String(e?.message ?? e);
      }
      cx.notify();
    });
  }

  // The bot that asked: the one on the ticket's current stage.
  asker(k) {
    const live = new Set(terminals().filter((x) => x.state === "live").map((x) => x.address));
    const first = this.props.agent && live.has(this.props.agent) ? [this.props.agent] : [];
    return [...first, ...["release", "qa", "builder", "shepherd"].map((r) => k.agents?.[r])].find((a) => a && live.has(a));
  }

  // Dylan did what's asked: clear the flag and tell the bot that raised it, so it carries on now.
  needDone(k) {
    const bot = this.asker(k);
    exec(`${ROOT}/bin/pipe`, ["clear", k.id]);
    if (bot) exec("hc", ["send", bot, `Dylan marked this done on the board: "${k.needs.text}". Carry on from there (check it yourself if you need to).`]);
  }

  // An answer (an option button, or the reply box) goes to the asking bot; the flag clears.
  answer(k, text) {
    const bot = this.asker(k);
    if (bot) exec("hc", ["send", bot, `Dylan's answer to "${k.needs?.text ?? ""}": ${text}`]);
    exec(`${ROOT}/bin/pipe`, ["clear", k.id]);
  }

  sendReply() {
    const text = this.reply.value().trim();
    if (!text || !this.ticket) return;
    const bot = this.asker(this.ticket);
    if (bot) exec("hc", ["send", bot, this.ticket.needs ? `Dylan's answer to "${this.ticket.needs.text}": ${text}` : `Dylan: ${text}`]);
    if (this.ticket.needs && !this.ticket.needs.auto) exec(`${ROOT}/bin/pipe`, ["clear", this.ticket.id]);
    this.reply.set_value("");
  }

  // Asks the board (alive behind the window) to reopen this window with panes added or removed.
  panes(session, diff) {
    setShared("pipeline.openTicket", { id: this.id, session, diff, at: Date.now() });
  }

  // Keys (also ⌥S / ⌥C from anywhere in the window, via keys.json): s shows or hides the session,
  // c the changes.
  toggleSession() { if (this.props.hasSession) this.panes(!this.props.session, this.props.diff); }
  toggleChanges() { if (this.props.hasDiff) this.panes(this.props.session, !this.props.diff); }


  heading(t, text) {
    return div().text_size(T.sm).font_medium().text_color(t.dim).child(text);
  }

  // A property row as Linear draws them: its icon, then the value. Hover shows what it is.
  prop(t, id, label, icon, value, color) {
    // Fixed-height row; the icon sits in its own centered box and the value fills the row's
    // height, centered, so both line up on the row's middle.
    return h_flex().id(`prop-${id}`).h(30).gap(10).items_center().tooltip(label)
      .child(div().size(16).flex_none().flex().items_center().justify_center()
        .child(svg(`mods/pr-review/icons/${icon}.svg`).size(15).text_color(color ?? t.muted)))
      .child(h_flex().flex_1().min_w(0).h_full().items_center().line_height(1).child(typeof value === "string" ? div().truncate().child(value) : value));
  }

  // Linear's status circle: dashed (backlog), empty (todo), half (in progress), three quarters
  // (review and QA), checked (done), crossed (canceled), in the state's own color.
  statusIcon(state) {
    const type = state?.type;
    if (type === "completed") return "status-completed";
    if (type === "canceled") return "status-canceled";
    if (type === "backlog" || type === "triage") return "status-backlog";
    if (type === "unstarted") return "status-unstarted";
    return /review|qa/i.test(state?.name ?? "") ? "status-review" : "status-started";
  }

  // A PR link whose icon says its state, as GitHub and Linear draw it: green open, grey draft,
  // purple merged, red crossed closed. Its head branch sits underneath.
  prLink(t, id, label, url) {
    const info = this.prInfo[url];
    const state = info ? (info.isDraft && info.state === "OPEN" ? "draft" : info.state.toLowerCase()) : null;
    const color = { open: "#3fb950", draft: t.dim, merged: "#a371f7", closed: "#f85149" }[state] ?? t.dim;
    return v_flex().gap(1)
      .child(this.link(t, id, label, url, state === "closed" ? "pr-closed" : "pr", color, state ? `${state[0].toUpperCase()}${state.slice(1)} PR` : null))
      .when(Boolean(info), (el) => el.child(div().pl(22).min_w(0).truncate().text_size(T.xs).text_color(t.dim).child(info.headRefName)));
  }

  link(t, id, label, url, icon, color, tip) {
    return h_flex().id(id).gap(8).items_center().min_h(26).cursor_pointer().text_color(t.foreground).hover((s) => s.text_color(t.accent ?? t.foreground))
      .on_click((_e, cx) => { cx.stop_propagation(); cx.open_url(url); })
      .when(Boolean(tip), (el) => el.tooltip(tip))
      .child(svg(icon ? `mods/pr-review/icons/${icon}.svg` : "mods/workspace-chrome/git-compare.svg").size(14).flex_none().text_color(color ?? t.dim))
      .child(div().truncate().child(label));
  }

  // Opens the ticket in the Linear desktop app (linear://<workspace>/issue/<ID>), else the browser.
  linearLink(t, url) {
    const m = /linear\.app\/([^/]+)\/issue\/([A-Z]+-\d+)/.exec(url);
    const app = m ? `linear://${m[1]}/issue/${m[2]}` : null;
    return h_flex().id("l-linear").gap(8).items_center().min_h(28).px(8).rounded(R.sm).border(1).border_color(t.border).bg(t.surface)
      .cursor_pointer().hover((s) => s.bg(t.hover))
      .on_click((_e, cx) => {
        cx.stop_propagation();
        if (!app) return cx.open_url(url);
        exec("open", [app]).then((r) => { if (r.code !== 0) exec("open", [url]); }).catch(() => exec("open", [url]));
      })
      .child(svg("mods/pr-review/icons/linear.svg").size(14).flex_none().text_color("#5E6AD2"))
      .child(div().flex_1().child("Open in Linear"))
      .child(div().text_size(T.xs).text_color(t.dim).child(m ? m[2] : ""));
  }

  action(t, id, label, icon, onClick) {
    return h_flex().id(id).gap(8).items_center().h(30).px(10).rounded(R.sm).border(1).border_color(t.border).bg(t.surface)
      .cursor_pointer().hover((s) => s.bg(t.hover))
      .on_click((_e, cx) => { cx.stop_propagation(); onClick(cx); })
      .child(svg(`mods/workspace-chrome/${icon}.svg`).size(13).flex_none().text_color(t.muted))
      .child(div().truncate().child(label));
  }

  sidebar(t) {
    const p = this.props;
    const k = this.ticket;
    const st = k ? this.stages[k.stage] ?? {} : {};
    const live = new Set(terminals().filter((x) => x.state === "live").map((x) => x.address));
    const prs = k?.prs ?? [];
    const release = prs.filter((x) => x.url.includes("infra-application"));
    const code = prs.filter((x) => !x.url.includes("infra-application"));
    const issue = this.issue;
    const sections = [];

    sections.push(v_flex().gap(2)
      .child(this.heading(t, "Properties"))
      .child(this.prop(t, "pipeline", "Pipeline stage", "pipeline", k
        ? div().px(7).h(20).rounded(R.lg).flex().items_center().text_size(T.sm).font_medium()
          .bg((st.you ? t.blocked : t.accent ?? t.foreground) + "26").text_color(st.you ? t.blocked : t.foreground).child(`${st.you ? "✋ " : ""}${(k.stage === "review-alpha-pr" && this.repos[k.repo]?.alpha === "action" ? "Review + deploy to alpha" : null) ?? st.label ?? k.stage}`)
        : div().text_color(t.dim).child("Not tracked"), st.you ? t.blocked : null))
      .child(this.prop(t, "status", "Status", this.statusIcon(issue?.state), issue?.state?.name ?? p.linearStatus ?? "—", issue?.state?.color))
      .when(issue?.priority != null, (el) => el.child(this.prop(t, "priority", "Priority", `priority-${issue.priority}`, issue.priorityLabel, issue.priority === 1 ? "#fc7840" : null)))
      .when(Boolean(issue), (el) => el.child(issue.estimate != null
        ? this.prop(t, "estimate", "Estimate", "estimate", `${issue.estimate} Point${issue.estimate === 1 ? "" : "s"}`)
        : this.prop(t, "estimate", "Estimate", "estimate-none", div().text_color(t.dim).child("No estimate"))))
      .when(Boolean(issue?.cycle), (el) => el.child(this.prop(t, "cycle", "Cycle", "cycle", `Cycle ${issue.cycle.number}`)))
      .when(Boolean(issue?.project), (el) => el.child(this.prop(t, "project", "Project", "project", issue.project.name)))
      .when(Boolean(issue?.projectMilestone), (el) => el.child(this.prop(t, "milestone", "Milestone", "project", issue.projectMilestone.name)))
      .when(Boolean(issue?.assignee), (el) => el.child(this.prop(t, "assignee", "Assignee", "service", issue.assignee.name)))
      .when(Boolean(k?.service), (el) => el.child(this.prop(t, "service", "Service", "service", k.service)))
      .when(Boolean(k?.version), (el) => el.child(this.prop(t, "version", "Version", "version", k.version)))
      .when(Boolean(k?.branch), (el) => el.child(this.prop(t, "branch", `Branch${k.base ? ` (on ${k.base})` : ""}`, "branch", div().truncate().text_size(T.sm).font_family("JetBrains Mono").child(k.branch))))
      .when(Boolean(k?.note), (el) => el.child(div().pt(4).text_size(T.sm).text_color(t.muted).child(k.note))));

    const labels = issue?.labels?.nodes ?? [];
    if (labels.length) sections.push(v_flex().gap(6).child(this.heading(t, "Labels")).child(h_flex().gap(6).flex_wrap()
      .children(labels.map((l) => h_flex().id(`label-${l.name}`).gap(5).items_center().px(8).h(22).rounded_full().border(1).border_color(t.border).text_size(T.sm)
        .child(div().size(8).rounded_full().bg(l.color)).child(l.name)))));

    const resources = resourceRows(issue?.attachments);
    if (resources.length) sections.push(v_flex().gap(4).child(this.heading(t, "Resources"))
      .children(resources.map((r, i) => this.link(t, `res-${i}`, r.title, r.url, null, t.dim, r.source))));

    const rel = relationRows(issue);
    if (rel.length) sections.push(v_flex().gap(4).child(this.heading(t, "Relations")).children(rel.map((r) =>
      h_flex().id(`rel-${r.kind}-${r.id}`).gap(8).items_center().min_h(26).cursor_pointer().hover((s) => s.text_color(t.accent ?? t.foreground))
        .tooltip(`${r.kind} · ${r.state}`)
        .on_click((_e, cx) => { cx.stop_propagation(); setShared("pipeline.openTicket", { id: r.id }); })
        .child(div().w(76).flex_none().text_size(T.xs).text_color(t.dim).child(r.kind))
        .child(div().flex_none().text_size(T.sm).font_family("JetBrains Mono").text_color(t.muted).child(r.id))
        .child(div().flex_1().min_w(0).truncate().child(r.title)))));

    // What's asked: the question, its context, the answers as buttons, and a reply box. A ✋ stage
    // (review, release) says so; its own action lives under Actions or on the changes pane.
    const deploys = this.repos[k?.repo]?.alpha === "action"; // alpha deploys from the branch: no alpha PR
    const ask = { "review-alpha-pr": deploys ? "Review the changes, then deploy to alpha (or ask for changes)" : "Review the alpha PR, then merge it (or ask for changes)",
      "ready-to-ship": "Final check, then Release" }[k?.stage];
    if (k?.needs || ask) {
      const need = k.needs ?? {};
      sections.push(v_flex().gap(8).p(12).rounded(R.md).bg(t.blocked + "14").border(1).border_color(t.blocked + "55")
        .child(div().text_size(T.xs).font_semibold().text_color(t.blocked).child("NEEDS YOU"))
        .child(div().text_size(T.base).font_medium().child(ask ?? need.text))
        .when(Boolean(ask) && Boolean(k.note), (el) => el.child(div().text_size(T.sm).text_color(t.muted).child(k.note)))
        .when(Boolean(need.detail), (el) => el.child(div().text_size(T.sm).text_color(t.muted).child(need.detail)))
        .when((need.options ?? []).length > 0, (el) => el.child(v_flex().gap(6).children(need.options.map((o, i) =>
          this.action(t, `opt-${i}`, o, "chevron-right", () => this.answer(k, o))))))
        .when(Boolean(ask) && p.hasDiff && !p.diff, (el) => el.child(this.action(t, "need-review", "Show changes", "git-compare", () => this.panes(true, true))))
        .when(Boolean(k.draft), (el) => el.child(h_flex().gap(6)
          .child(this.action(t, "copy-draft", "Copy Slack draft", "file-text", () => exec(`${ROOT}/bin/pipe`, ["copy", k.id])))
          .child(this.action(t, "edit-draft", "View", "square-pen", () => openOverlay({ mod: "pipeline-board", kind: "dialog", width: 560, height: 420, props: { draft: { id: k.id, ...k.draft } } })))))
        .when(!ask, (el) => el.child(h_flex().gap(6).items_center()
          .child(div().id("reply-box").flex_1().h(30).px(8).rounded(R.sm).border(1).border_color(t.input).bg(t.background).flex().items_center()
            .on_mouse_down("left", (_e, cx) => cx.stop_propagation())
            .child(Input.new(this.reply).w_full().text_size(T.base)))
          .child(this.action(t, "send-reply", "Send", "chevron-right", () => this.sendReply()))))
        .when(!ask && !need.auto && !(need.options ?? []).length, (el) => el.child(h_flex().child(this.action(t, "need-done", "Done", "check", () => this.needDone(k))))));
    }

    // Name the bot these open: the one on the ticket's current stage (the board picks it).
    const activeRole = Object.entries(k?.agents ?? {}).find(([, a]) => a === p.agent)?.[0];
    const who = (activeRole && (k.robots?.[activeRole] ?? ROLES[activeRole])) || "the bot";
    const acts = [];
    if (p.hasSession) acts.push(this.action(t, "t-session", p.session ? `Hide ${who}'s session` : `Show ${who}'s session`, "terminal", () => this.panes(!p.session, p.diff)));
    if (p.hasDiff) acts.push(this.action(t, "t-diff", p.diff ? "Hide changes" : "Show changes", "git-compare", () => this.panes(p.session, !p.diff)));
    if (p.agent && live.has(p.agent)) acts.push(this.action(t, "t-dash", `Open ${who}'s session in dashboard`, "monitor", () => setShared("pipeline.focus", p.agent)));
    if (acts.length) sections.push(v_flex().gap(6).child(this.heading(t, "Actions")).children(acts));

    const links = [];
    if (issue?.url ?? k?.url ?? p.url) links.push(this.linearLink(t, issue?.url ?? k?.url ?? p.url));
    code.forEach((x, i) => links.push(this.prLink(t, `l-pr-${i}`, `${prName(x.url)}${x.base ? ` → ${x.base}` : ""}`, x.url)));
    release.forEach((x, i) => links.push(this.prLink(t, `l-rel-${i}`, `Release PR · ${prName(x.url)}`, x.url)));
    if (links.length) sections.push(v_flex().gap(4).child(this.heading(t, "Links")).children(links));

    // Retired bots: the session ids `pipe retire` kept. A click resumes one in a new tab.
    const retired = Object.entries(k?.sessions ?? {}).filter(([role, s]) => s.id && !k.agents?.[role]);
    const bots = Object.entries(k?.agents ?? {});
    if (bots.length || retired.length) sections.push(v_flex().gap(6).child(this.heading(t, "Bots")).children(retired.map(([role, s]) =>
      h_flex().id(`old-${role}`).gap(8).items_center().min_h(30).rounded(R.sm).px(4)
        .cursor_pointer().hover((st) => st.bg(t.hover)).tooltip(`Resume in a new tab (claude --resume ${s.id})`)
        .on_click(() => run("tab.new", { name: `${s.robot ?? ROLES[role] ?? role} · ${k.id}`, folder: s.cwd ?? home(), argv: ["claude", "--settings", `${home()}/.claude/pipeline/bot-settings.json`, "--resume", s.id] }))
        .child(s.robot ? image(`mods/pipeline-board/robots/${slug(s.robot.replace(/ \d+$/, ""))}.svg`).w(20).h(20).flex_none().opacity(0.5) : div().w(20).flex_none())
        .child(v_flex().flex_1().min_w(0)
          .child(div().truncate().text_color(t.dim).child(s.robot ?? ROLES[role] ?? role))
          .child(div().text_size(T.xs).text_color(t.dim).child(`${ROLES[role] ?? role} · retired · Resume`)))
    )).children(bots.map(([role, addr]) => {
      const robot = k.robots?.[role];
      const up = live.has(addr);
      return h_flex().id(`bot-${role}`).gap(8).items_center().min_h(30).rounded(R.sm).px(4)
        .when(up, (el) => el.cursor_pointer().hover((s) => s.bg(t.hover)).tooltip("Open in dashboard").on_click(() => setShared("pipeline.focus", addr)))
        .child(robot ? image(`mods/pipeline-board/robots/${slug(robot.replace(/ \d+$/, ""))}.svg`).w(20).h(20).flex_none() : div().w(20).flex_none())
        .child(v_flex().flex_1().min_w(0)
          .child(div().truncate().child(robot ? `${robot}` : ROLES[role] ?? role))
          .child(div().text_size(T.xs).text_color(up ? t.dim : t.blocked).child(`${ROLES[role] ?? role} · ${up ? addr : "not running"}`)));
    })));

    return sections;
  }

  main(t) {
    const p = this.props;
    const k = this.ticket;
    const issue = this.issue;
    const crumbs = [issue?.team?.name, issue?.cycle ? `Cycle ${issue.cycle.number}` : null, p.ticket].filter(Boolean).join("  ›  ");
    const subs = issue?.children?.nodes ?? [];
    // Activity, oldest first like Linear: comment threads, Linear's history, the pipeline's stages.
    const items = [
      ...threads(issue?.comments?.nodes).map((c) => ({ at: c.at, thread: c })),
      ...(issue?.history?.nodes ?? []).map((h) => ({ at: h.createdAt, line: historyLine(h) })).filter((x) => x.line),
      ...(k?.history ?? []).map((h) => ({ at: h.at, line: `Pipeline: ${this.stages[h.stage]?.label ?? h.stage}${h.note ? ` · ${h.note}` : ""}` })),
    ].sort((a, b) => a.at.localeCompare(b.at));
    const bubble = (c, key) => v_flex().gap(4).p(10).rounded(R.md).border(1).border_color(t.border).bg(t.surface)
      .child(h_flex().gap(6).text_size(T.sm).child(div().font_medium().child(c.who)).child(div().text_color(t.dim).child(ago(c.at)))
        .when(Boolean(c.via), (el) => el.child(div().text_color(t.dim).child(`via ${c.via}`))))
      .child(TextView.markdown(key, c.body).selectable(true).text_size(T.base));
    return [
      div().text_size(T.sm).text_color(t.dim).child(crumbs),
      div().text_size(T.xl).font_semibold().line_height(1.3).child(issue?.title ?? k?.title ?? p.title ?? ""),
      issue?.description
        ? TextView.markdown(`desc-${p.ticket}`, issue.description).selectable(true).text_size(T.base).text_color(t.foreground)
        : div().text_color(t.dim).child(this.linearError ? `Linear: ${this.linearError}` : issue ? "No description" : "Loading from Linear…"),
      ...(subs.length ? [v_flex().gap(4).child(div().text_size(T.base).font_semibold().child(`Sub-issues · ${subs.length}`)).children(subs.map((x) =>
        h_flex().id(`sub-${x.identifier}`).gap(8).items_center().h(28).px(8).rounded(R.sm).cursor_pointer().hover((st) => st.bg(t.hover))
          .on_click((_e, cx) => { cx.stop_propagation(); setShared("pipeline.openTicket", { id: x.identifier }); })
          .child(svg(`mods/pr-review/icons/${this.statusIcon(x.state)}.svg`).size(14).flex_none().text_color(x.state?.color ?? t.dim))
          .child(div().flex_none().text_size(T.sm).text_color(t.muted).child(x.identifier))
          .child(div().flex_1().min_w(0).truncate().child(x.title))))] : []),
      div().h(1).bg(t.border).my(8),
      div().text_size(T.md).font_semibold().child("Activity"),
      ...items.map((a, i) => a.thread
        ? v_flex().gap(6)
          .child(bubble(a.thread, `c-${p.ticket}-${i}`))
          .when(a.thread.replies.length > 0, (el) => el.child(v_flex().pl(18).gap(6).border_l(2).border_color(t.border).ml(10)
            .children(a.thread.replies.map((r, j) => bubble(r, `c-${p.ticket}-${i}-${j}`)))))
        : h_flex().gap(8).items_start().text_size(T.sm).text_color(t.muted)
          .child(div().size(6).mt(6).flex_none().rounded_full().bg(t.dim))
          .child(div().flex_1().min_w(0).child(a.line))
          .child(div().flex_none().text_color(t.dim).child(ago(a.at)))),
    ];
  }

  render(t) {
    t = { ...t, ...BOARD };
    const narrow = this.width < NARROW;
    const root = (narrow ? v_flex() : h_flex()).id("ticket").size_full().min_h(0).bg(t.background).text_size(T.base).text_color(t.foreground)
      .track_focus(this.keys)
      .on_mouse_down("left", () => this.keys.focus())
      .on_key_down((e, cx) => {
        const k = e.keystroke;
        if (k === "escape") { cx.stop_propagation(); if (this.props.overlay) closeOverlay(this.props.overlay); return; }
        if (k === "alt-s" || (k === "s" && !this.typing)) { cx.stop_propagation(); this.toggleSession(); return; }
        if (k === "alt-c" || (k === "c" && !this.typing)) { cx.stop_propagation(); this.toggleChanges(); return; }
      })
      .on_size_change((size, cx) => { this.width = size.width; cx.notify(); });
    if (narrow) {
      const main = this.main(t);
      return root.overflow_y_scrollbar().child(v_flex().p(18).gap(16).children([...main.slice(0, 2), ...this.sidebar(t), ...main.slice(2)]));
    }
    return root
      .child(v_flex().id("ticket-main").flex_1().min_w(0).h_full().overflow_y_scrollbar().px(40).py(28).gap(12).children(this.main(t)))
      .child(v_flex().id("ticket-side").w(300).flex_none().h_full().overflow_y_scrollbar().px(20).py(28).gap(22).border_l(1).border_color(t.border).children(this.sidebar(t)));
  }
}
