// The ticket window's ticket, drawn like a Trello card back: a cover in the stage's colour, the title
// "in list <stage>", the details as chips, then Pipeline, What changed, Description, Sub-issues and
// Activity; Needs you, Actions, Links and Bots in a sidebar of grey buttons. Narrow (when the session
// or changes panes are open beside it), everything stacks in one column.
// The pipeline part is read live from the ledger; the description and comments come from Linear.
import { div, image, svg } from "gpui-kit";
import { v_flex, h_flex, TextView, InputState, Input } from "gpui-base";
import { exec, home, run, terminals, openOverlay, closeOverlay, setShared, watchFolder, layout } from "herdr";
import * as fs from "fs/promises";
import { threads, historyLine, relationRows, resourceRows } from "./issue-view.js";
// The board's look (a copy of pipeline-board/look.js; tests/look-sync.test.mjs keeps them the same):
// the ticket window draws with the board's colours and type scale, not Herdr's theme.
import { O, T, R, JOB_COLOR, COLUMN_COLOR } from "./look.js";
// Tailwind's neutrals, as the board's lists and cards use them: the window on 900, chips and buttons 800.
// A modal's entrance: drawn transparent and a little low, then (once it's on screen) faded in as it
// rises. GPUI animates the change; shown flips one frame after the modal opens.
const fadeUp = (el, shown) => el.relative().opacity(shown ? 1 : 0).top(shown ? 0 : 18)
  .transition("opacity", { duration: 200, easing: "ease-out" }).transition("top", { duration: 260, easing: "ease-out" });
const RADIUS = 18; // the ticket window's corners (pipeline-board's openTicket uses the same)
const N = { 950: "#0a0a0a", 900: "#171717", 800: "#262626", 700: "#404040" };
const BOARD = { dim: O.passive, muted: O.mutedFg, foreground: O.fg, border: O.border, blocked: O.needs, hover: O.hover,
  surface: N[800], accent: O.gold, background: N[900], input: O.input };

const ROOT = `${home()}/.claude/pipeline`;
const LINEAR_KEYCHAIN = "herdr-linear";
const ROLES = { shepherd: "Shepherd", builder: "Builder", qa: "QA", mobile: "Mobile QA", release: "Release captain", monitor: "Prod monitor" };
const NARROW = 760;
const slug = (name) => name.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
const prName = (url) => {
  const m = /github\.com\/[^/]+\/([^/]+)\/pull\/(\d+)/.exec(url);
  return m ? `${m[1]} #${m[2]}` : url;
};
// The ticket's journey, left to right. Release folds Ready, Preparing, Ship and Releasing together.
const TRACK = [
  { key: "build", label: "Build", phases: ["build"], crew: ["builder"] },
  { key: "alpha", label: "Alpha", phases: ["alpha"], crew: ["qa", "mobile", "builder"] },
  { key: "approval", label: "Approval", phases: ["approval"], crew: ["shepherd"] },
  { key: "beta", label: "Main · beta", phases: ["beta"], crew: ["qa", "mobile"] },
  { key: "release", label: "Release", phases: ["ready", "preparing", "ship", "releasing"], crew: ["release"] },
  { key: "shipped", label: "Shipped", phases: ["shipped"], crew: ["monitor"] },
];
// A character's face: the same Mochi the board shows (mochi/<name>-<state>.png).
const mochi = (name, state = "working") => `mods/pipeline-board/mochi/${slug(String(name).replace(/ \d+$/, ""))}-${state}.png`;
function span(ms) {
  const m = Math.round(ms / 60000);
  if (m < 60) return `${Math.max(1, m)}m`;
  const h = Math.round(m / 60);
  return h < 48 ? `${h}h` : `${Math.round(h / 24)}d`;
}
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
    this.reveal = cx.timer.after(16, (cx) => { this.shown = true; cx.notify(); });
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
    // The window has no title bar of its own now, so the ticket closes it when the board switches to a
    // session (as the bar did). Polled: a layout select doesn't re-render a window's mods.
    const find = (n, id) => (n?.id === id ? n : (n?.children ?? []).map((c) => find(c, id)).find(Boolean) ?? null);
    cx.timer.every(500, () => { if (this.props.overlay && find(layout(), "work-stack")?.active === "dash") closeOverlay(this.props.overlay); });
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
    try { this.explain = JSON.parse(await fs.readFile(`${ROOT}/explain/${this.id}.json`, "utf8")); } catch { this.explain = null; }
    // What it waits on that isn't released (it mustn't merge or ship before them).
    const b = await exec(`${ROOT}/bin/pipe`, ["blockers", this.id]).catch(() => null);
    try { this.blockers = b?.code === 0 ? JSON.parse(b.stdout) : []; } catch { this.blockers = []; }
  }

  // The PR breakdown (pipe explain): written by Claude from the diff, saved until the PRs change.
  explainNow(cx, fresh) {
    if (this.explaining) return;
    this.explaining = true;
    cx.notify();
    cx.spawn(async (cx) => {
      const r = await exec(`${ROOT}/bin/pipe`, ["explain", this.id, ...(fresh ? ["--fresh"] : [])], { timeout: 300000 }).catch((e) => ({ code: 1, stderr: String(e) }));
      try { this.explain = JSON.parse(r.stdout); } catch { this.explain = { error: (r.stderr || "pipe explain failed").trim().split("\n")[0] }; }
      this.explaining = false;
      cx.notify();
    });
  }

  // What changed: the summary, the changes by area, risks and how to verify.
  changed(t, k) {
    const e = this.explain;
    const PURPLE = "#a371f7";
    const add = (e?.prs ?? []).reduce((n, p) => n + (p.add ?? 0), 0), del = (e?.prs ?? []).reduce((n, p) => n + (p.del ?? 0), 0);
    const list = (title, items, mark, color) => (items ?? []).length ? v_flex().gap(5)
      .child(div().text_size(T.xs).font_semibold().text_color(t.dim).child(title))
      .children(items.map((x, i) => h_flex().id(`${title}-${i}`).gap(8).items_start()
        .child(div().flex_none().w(14).text_size(T.sm).text_color(color).child(mark))
        .child(div().flex_1().min_w(0).text_size(T.sm).line_height(1.5).text_color(t.foreground).child(x)))) : div();
    return v_flex().id("changed").gap(12).p(16).rounded(R.lg).border(1).border_color(PURPLE + "40").bg(PURPLE + "0d")
      .child(h_flex().gap(8).items_center()
        .child(div().text_size(T.sm).font_semibold().text_color(t.dim).child("WHAT CHANGED"))
        .when(Boolean(e?.risk?.level) && !e?.error, (el) => {
          const rc = { low: O.ready, medium: O.review, high: O.failed }[e.risk.level] ?? t.muted;
          return el.child(div().id("risk-pill").px(8).h(20).rounded_full().flex().items_center().bg(rc + "26").text_size(T.xs).font_semibold().text_color(rc)
            .tooltip(e.risk.why ?? "").child(`${e.risk.level[0].toUpperCase()}${e.risk.level.slice(1)} risk`));
        })
        .when(Boolean(e?.size) && !e?.error, (el) => el.child(div().px(7).h(18).rounded_full().flex().items_center().bg(t.hover).text_size(T.xs).text_color(t.muted).child(e.size)))
        .when(Boolean(e?.prs) && !e?.error, (el) => el
          .child(div().font_family("JetBrains Mono").text_size(T.xs).text_color("#3fb950").child(`+${add}`))
          .child(div().font_family("JetBrains Mono").text_size(T.xs).text_color("#f85149").child(`−${del}`)))
        .child(div().flex_1())
        .when(Boolean(e?.at), (el) => el.child(div().text_size(T.xs).text_color(t.dim).child(`written ${ago(e.at)}`)))
        .child(h_flex().id("explain-btn").gap(6).items_center().px(10).h(26).rounded_full().bg(PURPLE + "26").cursor_pointer()
          .hover((st) => st.bg(PURPLE + "40"))
          .on_click((_e, cx) => { cx.stop_propagation(); this.explainNow(cx, Boolean(e)); })
          .child(div().text_size(T.sm).font_medium().text_color(PURPLE)
            .child(this.explaining ? "Reading the PRs…" : e ? "Explain again" : "Explain the PRs"))))
      .when(!e && !this.explaining, (el) => el.child(div().text_size(T.sm).text_color(t.dim)
        .child("A plain breakdown of what the PRs change, the risks and how to check it. Takes about 20 seconds.")))
      .when(Boolean(e?.error), (el) => el.child(div().text_size(T.sm).text_color(O.failed).child(e.error)))
      .when(Boolean(e?.summary), (el) => el.child(div().text_size(T.base).line_height(1.55).child(e.summary)))
      .when(Boolean(e?.risk?.why), (el) => el.child(h_flex().gap(8).items_start()
        .child(div().flex_none().text_size(T.xs).font_semibold().text_color({ low: O.ready, medium: O.review, high: O.failed }[e.risk.level] ?? t.muted).child(`${e.risk.level.toUpperCase()} RISK`))
        .child(div().flex_1().min_w(0).text_size(T.sm).text_color(t.muted).line_height(1.5).child(e.risk.why))))
      .when((e?.changes ?? []).length > 0, (el) => el.child(v_flex().gap(6).children(e.changes.map((c, i) =>
        h_flex().id(`chg-${i}`).gap(12).items_start()
          .child(div().w(190).flex_none().text_size(T.sm).font_medium().text_color("#5ab0ff").line_height(1.5).child(c.area))
          .child(div().flex_1().min_w(0).text_size(T.sm).line_height(1.5).child(c.what))))))
      .child(list("RISKS", e?.risks, "!", O.review))
      .child(list("TO VERIFY", e?.verify, "✓", O.ready));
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
    return [...first, ...["release", "mobile", "qa", "builder", "shepherd"].map((r) => k.agents?.[r])].find((a) => a && live.has(a));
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
    // Panes swap the dialog for a window: close this one (a window would just be replaced).
    if (this.alone() && this.props.overlay) closeOverlay(this.props.overlay);
  }

  // Keys (also ⌥S / ⌥C from anywhere in the window, via keys.json): s shows or hides the session,
  // c the changes.
  toggleSession() { if (this.props.hasSession) this.panes(!this.props.session, this.props.diff); }
  toggleChanges() { if (this.props.hasDiff) this.panes(this.props.session, !this.props.diff); }


  heading(t, text) {
    return div().text_size(T.xs).font_semibold().text_color(t.muted).child(text);
  }

  // A card-back section: an icon in the gutter, the title (and anything on its right), the body indented under it.
  section(t, id, icon, title, right, body) {
    return v_flex().id(id).gap(10)
      .child(h_flex().gap(12).items_center().min_h(28)
        .child(svg(icon).size(18).flex_none().text_color(t.muted))
        .child(div().flex_1().text_size(T.md).font_semibold().child(title))
        .when(Boolean(right), (el) => el.child(right)))
      .child(v_flex().pl(30).gap(8).child(body));
  }

  // A detail as Trello shows them under the title: a small grey label over a grey chip.
  field(t, id, label, content) {
    return v_flex().id(`field-${id}`).gap(6).max_w(260)
      .child(div().text_size(T.xs).font_semibold().text_color(t.muted).child(label))
      .child(content);
  }

  chip(t, icon, value, color) {
    return h_flex().h(32).px(10).gap(8).items_center().rounded(R.sm).bg(N[800]).min_w(0)
      .when(Boolean(icon), (el) => el.child(svg(`mods/pr-review/icons/${icon}.svg`).size(14).flex_none().text_color(color ?? t.muted)))
      .child(typeof value === "string" ? div().truncate().text_size(T.base).font_medium().child(value) : value);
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
    return h_flex().id("l-linear").gap(8).items_center().h(32).px(10).rounded(R.sm).bg(N[800])
      .cursor_pointer().hover((s) => s.bg(N[700]))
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
    return h_flex().id(id).w_full().gap(8).items_center().h(32).px(10).rounded(R.sm).bg(N[800])
      .cursor_pointer().hover((s) => s.bg(N[700]))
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
          .child(this.action(t, "edit-draft", "View", "square-pen", () => openOverlay({ mod: "pipeline-board", kind: "dialog", frame: "none", width: 560, height: 420, props: { draft: { id: k.id, ...k.draft } } })))))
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
    // Get a bot fixing the PRs' problems: failing checks, review changes, conflicts (pipe fix).
    if ((k?.prs ?? []).length) acts.push(this.action(t, "t-fix", this.fixing ? "Reading the PRs…" : "Fix PR issues (checks, reviews, conflicts)", "settings", (cx) => {
      if (this.fixing) return;
      this.fixing = true; this.fixNote = null; cx.notify();
      cx.spawn(async (cx) => {
        const r = await exec(`${ROOT}/bin/pipe`, ["fix", k.id], { timeout: 180000 }).catch((e) => ({ code: 1, stderr: String(e) }));
        let d = {};
        try { d = JSON.parse(r.stdout); } catch {}
        this.fixNote = r.code !== 0 ? `Couldn't start a fix: ${(r.stderr || r.stdout || "").trim().split("\n")[0]}`
          : d.message ?? `${d.problems} problem${d.problems === 1 ? "" : "s"} → ${d.sent_to?.how === "started a builder" ? `started ${d.sent_to?.robot ?? "a builder"}` : `sent to ${d.sent_to?.role ?? "its bot"}`}`;
        this.fixing = false;
        cx.notify();
      });
    }));
    if (this.fixNote) acts.push(div().text_size(T.sm).text_color(t.muted).child(this.fixNote));
    // App tickets: a mobile tester tries it in the iOS simulator (pipe mobile-test), against alpha
    // (the branch) or beta (main, once merged).
    if ((k?.prs ?? []).some((x) => String(x.url).includes("taild-mobile"))) {
      const merged = ["beta", "ready", "preparing", "ship", "shipped"].includes(this.stages[k.stage === "paused" ? k.paused_from : k.stage]?.phase);
      const testOn = (env) => this.action(t, `t-mob-${env}`, this.mobTesting === env ? "Sending a tester…" : `Test on simulator · ${env}${(env === "beta") === merged ? "" : env === "beta" ? " (main)" : " (branch)"}`, "monitor", (cx) => {
        if (this.mobTesting) return;
        this.mobTesting = env; this.mobNote = null; cx.notify();
        cx.spawn(async (cx) => {
          const r = await exec(`${ROOT}/bin/pipe`, ["mobile-test", k.id, env], { timeout: 120000 }).catch((e) => ({ code: 1, stderr: String(e) }));
          let d = {};
          try { d = JSON.parse(r.stdout); } catch {}
          this.mobNote = r.code !== 0 ? `Couldn't send a tester: ${(r.stderr || r.stdout || "").trim().split("\n")[0]}`
            : d.sent_to?.how === "started a mobile tester" ? `${d.sent_to?.robot ?? "A tester"} is testing ${env} in the simulator.` : `Sent to its mobile tester (${env}).`;
          this.mobTesting = null;
          cx.notify();
        });
      });
      acts.push(testOn(merged ? "beta" : "alpha"));
      if (merged) acts.push(testOn("alpha"));
      if (this.mobNote) acts.push(div().text_size(T.sm).text_color(t.muted).child(this.mobNote));
    }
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
        .child(s.robot ? image(mochi(s.robot, "off")).w(22).h(22).flex_none() : div().w(20).flex_none())
        .child(v_flex().flex_1().min_w(0)
          .child(div().truncate().text_color(t.dim).child(s.robot ?? ROLES[role] ?? role))
          .child(div().text_size(T.xs).text_color(t.dim).child(`${ROLES[role] ?? role} · retired · Resume`)))
    )).children(bots.map(([role, addr]) => {
      const robot = k.robots?.[role];
      const up = live.has(addr);
      return h_flex().id(`bot-${role}`).gap(8).items_center().min_h(30).rounded(R.sm).px(4)
        .when(up, (el) => el.cursor_pointer().hover((s) => s.bg(t.hover)).tooltip("Open in dashboard").on_click(() => setShared("pipeline.focus", addr)))
        .child(robot ? image(mochi(robot, up ? "working" : "off")).w(22).h(22).flex_none() : div().w(20).flex_none())
        .child(v_flex().flex_1().min_w(0)
          .child(div().truncate().child(robot ? `${robot}` : ROLES[role] ?? role))
          .child(div().text_size(T.xs).text_color(up ? t.dim : t.blocked).child(`${ROLES[role] ?? role} · ${up ? addr : "not running"}`)));
    })));

    return sections;
  }

  // Where the ticket is in the pipeline: each step done, current or to come, how long it took, if
  // it went round again (rework), and who worked it; then what it's on now and what's holding it.
  journey(k) {
    const hist = (k.history ?? []).filter((h) => h.at);
    const now = Date.now();
    const stage = k.stage === "paused" ? k.paused_from : k.stage;
    const phaseOf = (s) => this.stages[s]?.phase;
    const stepOf = (ph) => TRACK.findIndex((x) => x.phases.includes(ph));
    const steps = TRACK.map(() => ({ ms: 0, visits: 0, from: null }));
    let prev = -1;
    hist.forEach((h, i) => {
      const at = Date.parse(h.at), end = i + 1 < hist.length ? Date.parse(hist[i + 1].at) : now;
      const s = stepOf(phaseOf(h.stage === "paused" ? (hist[i - 1]?.stage ?? h.stage) : h.stage));
      if (s < 0) { prev = -1; return; }
      if (h.stage !== "paused") steps[s].ms += Math.max(0, end - at);
      if (s !== prev) { steps[s].visits += 1; steps[s].from ??= h.at; }
      prev = s;
    });
    const cur = stepOf(phaseOf(stage));
    const since = [...hist].reverse().find((h) => phaseOf(h.stage) && stepOf(phaseOf(h.stage)) === cur)?.at;
    const inStage = [...hist].reverse().find((h) => h.stage === stage)?.at;
    return { steps, cur, stage, since, inStage };
  }

  pipeline(t, k) {
    const j = this.journey(k);
    const live = new Set(terminals().filter((x) => x.state === "live").map((x) => x.address));
    const st = this.stages[j.stage] ?? {};
    const color = (i) => COLUMN_COLOR[TRACK[i].phases[0]] ?? t.foreground;
    const paused = k.stage === "paused";
    const stuckH = st.stuck_hours;
    const inMs = j.inStage ? Date.now() - Date.parse(j.inStage) : 0;
    const stuck = !paused && stuckH && inMs > stuckH * 3600000;

    // Each step: a node on the line, its name, the time it took, and the face of who worked it.
    const step = (x, i) => {
      const s = j.steps[i];
      const done = j.cur >= 0 ? i < j.cur : s.visits > 0;
      const here = i === j.cur;
      const c = color(i);
      const role = x.crew.find((r) => k.robots?.[r]);
      const who = role ? k.robots[role] : null;
      const addr = role ? k.agents?.[role] : null;
      const up = addr && live.has(addr);
      const node = div().size(here ? 16 : 12).flex_none().rounded_full()
        .when(done, (el) => el.bg(c))
        .when(here, (el) => el.border(3).border_color(c).bg(c + "33"))
        .when(!done && !here, (el) => el.border(2).border_color(t.border));
      const line = (on) => div().flex_1().h(2).rounded_full().bg(on ? c : t.border);
      return v_flex().id(`step-${x.key}`).flex_1().min_w(0).gap(6).items_center()
        .child(h_flex().w_full().h(16).items_center()
          .child(i === 0 ? div().flex_1() : line(done || here))
          .child(node)
          .child(i === TRACK.length - 1 ? div().flex_1() : line(done)))
        .child(div().text_size(T.sm).font_medium().text_color(here ? t.foreground : done ? t.muted : t.dim).child(x.label))
        .child(div().h(14).text_size(T.xs).text_color(t.dim)
          .child(s.ms ? `${span(s.ms)}${s.visits > 1 ? ` · ${s.visits} rounds` : ""}` : here ? "now" : ""))
        .child(who
          ? h_flex().id(`crew-${x.key}`).gap(4).items_center().px(6).h(24).rounded_full().max_w_full()
            .bg(up ? (JOB_COLOR[role] ?? t.foreground) + "1f" : "#00000000")
            .when(Boolean(up), (el) => el.cursor_pointer().hover((h) => h.bg((JOB_COLOR[role] ?? t.foreground) + "38"))
              .tooltip(`Chat with ${who}`)
              .on_click((_e, cx) => {
                cx.stop_propagation();
                if (this.props.overlay) closeOverlay(this.props.overlay);
                setShared("pipeline.openChat", { addr, role, ticket: k.id, name: who, at: Date.now() });
              }))
            .child(image(mochi(who, up ? "working" : "off")).w(20).h(20).flex_none())
            .child(div().truncate().text_size(T.xs).font_medium().text_color(up ? JOB_COLOR[role] ?? t.foreground : t.dim).child(who))
          : div().h(24));
    };

    // Now: the stage, how long it's been there, and what's holding it.
    const waits = ["approval", "beta", "ready", "preparing", "ship"].includes(st.phase) ? (this.blockers ?? []) : [];
    const hold = k.needs ? { text: `Waiting on you: ${k.needs.text}`, color: t.blocked }
      : waits.length ? { text: `Blocked until ${waits.slice(0, 3).map((b) => `${b.id} (${b.label})`).join(", ")} release`, color: O.needs }
      : paused ? { text: `Paused${k.note ? ` · ${k.note}` : ""}`, color: t.dim }
      : stuck ? { text: `Stuck: over ${stuckH}h in this stage`, color: O.failed }
      : st.you ? { text: "Your move", color: t.blocked }
      : null;
    const nowLine = h_flex().gap(8).items_center().flex_wrap()
      .child(div().size(8).rounded_full().bg(j.cur >= 0 ? color(j.cur) : t.dim))
      .child(div().text_size(T.base).font_medium().child(st.label ?? j.stage ?? "Not started"))
      .when(Boolean(j.inStage), (el) => el.child(div().text_size(T.sm).text_color(t.dim).child(`for ${span(inMs)}`)))
      .when(Boolean(hold), (el) => el.child(div().px(8).h(22).rounded_full().flex().items_center().text_size(T.sm)
        .bg(hold.color + "1f").text_color(hold.color).child(hold.text)));

    return this.section(t, "pipeline", "mods/pr-review/icons/pipeline.svg", "Pipeline", nowLine,
      h_flex().w_full().items_start().p(14).rounded(R.lg).bg(N[800]).children(TRACK.map(step)));
  }

  // Alone in its window (no session or changes pane beside it): every corner is the window's.
  alone() { return !this.props.session && !this.props.diff; }

  // The top of the card back: the cover in the stage's colour, then the title and the list it's in.
  header(t) {
    const p = this.props;
    const k = this.ticket;
    const issue = this.issue;
    const st = k ? this.stages[k.stage === "paused" ? k.paused_from : k.stage] ?? {} : {};
    const cover = COLUMN_COLOR[st.phase] ?? N[700];
    const crumbs = [issue?.team?.name, issue?.cycle ? `Cycle ${issue.cycle.number}` : null, p.ticket].filter(Boolean).join("  ›  ");
    return [
      // The cover: drag the window by it; × closes (Esc too).
      // Rounded with the window: GPUI doesn't clip a child to its parent's corners.
      h_flex().id("cover").h(48).flex_none().pl(24).pr(10).items_center().bg(cover + "cc")
        .when(this.alone(), (el) => el.rounded_t(RADIUS)).when(!this.alone(), (el) => el.rounded_tl(RADIUS))
        .child(div().flex_1().min_w(0).truncate().text_size(T.sm).font_semibold().text_color("#ffffffd9").child(crumbs))
        .when(Boolean(p.overlay), (el) => el.child(div().id("close").size(30).rounded_full().flex().items_center().justify_center().cursor_pointer()
          .bg("#00000033").text_color("#ffffffcc").hover((s) => s.bg("#00000059").text_color("#ffffff")).tooltip("Close (Esc)")
          .on_mouse_down("left", (_e, cx) => { cx.stop_propagation(); closeOverlay(p.overlay); })
          .child(svg("mods/workspace-chrome/x.svg").size(14)))),
      h_flex().id("title").px(24).pt(20).pb(4).gap(12).items_start()
        .child(svg(`mods/pr-review/icons/${this.statusIcon(issue?.state)}.svg`).mt(5).size(18).flex_none().text_color(issue?.state?.color ?? t.muted))
        .child(v_flex().flex_1().min_w(0).gap(4)
          .child(div().text_size(T.xl).font_semibold().line_height(1.3).child(issue?.title ?? k?.title ?? p.title ?? ""))
          .child(h_flex().gap(4).text_size(T.sm).text_color(t.muted)
            .child("in list")
            .child(div().font_medium().text_color(t.foreground).child(k ? (st.label ?? k.stage) : "Not tracked")))),
    ];
  }

  // The details under the title, as Trello's Members / Labels / Dates: grey chips with a label over each.
  fields(t) {
    const p = this.props;
    const k = this.ticket;
    const issue = this.issue;
    const st = k ? this.stages[k.stage] ?? {} : {};
    const live = new Set(terminals().filter((x) => x.state === "live").map((x) => x.address));
    const out = [];
    const bots = Object.entries(k?.agents ?? {}).filter(([role]) => k.robots?.[role]);
    if (bots.length) out.push(this.field(t, "members", "Bots", h_flex().gap(4).children(bots.map(([role, addr]) => {
      const up = live.has(addr);
      return div().id(`member-${role}`).size(32).rounded_full().bg(N[800]).flex().items_center().justify_center()
        .tooltip(`${k.robots[role]} · ${ROLES[role] ?? role}${up ? "" : " · not running"}`)
        .when(up, (el) => el.cursor_pointer().hover((s) => s.bg(N[700])).on_click(() => setShared("pipeline.focus", addr)))
        .child(image(mochi(k.robots[role], up ? "working" : "off")).w(26).h(26));
    }))));
    if (k) out.push(this.field(t, "stage", "Pipeline stage", this.chip(t, "pipeline",
      `${st.you ? "✋ " : ""}${(k.stage === "review-alpha-pr" && this.repos[k.repo]?.alpha === "action" ? "Review + deploy to alpha" : null) ?? st.label ?? k.stage}`, st.you ? t.blocked : null)
      .when(Boolean(st.you), (el) => el.bg(t.blocked + "26").text_color(t.blocked))));
    out.push(this.field(t, "status", "Status", this.chip(t, this.statusIcon(issue?.state), issue?.state?.name ?? p.linearStatus ?? "—", issue?.state?.color)));
    if (issue?.priority != null) out.push(this.field(t, "priority", "Priority", this.chip(t, `priority-${issue.priority}`, issue.priorityLabel, issue.priority === 1 ? "#fc7840" : null)));
    if (issue) out.push(this.field(t, "estimate", "Estimate", issue.estimate != null
      ? this.chip(t, "estimate", `${issue.estimate} Point${issue.estimate === 1 ? "" : "s"}`)
      : this.chip(t, "estimate-none", div().text_color(t.dim).child("None"))));
    const labels = issue?.labels?.nodes ?? [];
    if (labels.length) out.push(this.field(t, "labels", "Labels", h_flex().gap(4).flex_wrap().children(labels.map((l) =>
      div().id(`label-${l.name}`).h(32).px(12).rounded(R.sm).flex().items_center().bg(l.color + "40").text_size(T.base).font_medium().text_color(t.foreground).child(l.name)))));
    if (issue?.cycle) out.push(this.field(t, "cycle", "Cycle", this.chip(t, "cycle", `Cycle ${issue.cycle.number}`)));
    if (issue?.project) out.push(this.field(t, "project", "Project", this.chip(t, "project", issue.project.name)));
    if (issue?.projectMilestone) out.push(this.field(t, "milestone", "Milestone", this.chip(t, "project", issue.projectMilestone.name)));
    if (issue?.assignee) out.push(this.field(t, "assignee", "Assignee", this.chip(t, "service", issue.assignee.name)));
    if (k?.service) out.push(this.field(t, "service", "Service", this.chip(t, "service", k.service)));
    if (k?.version) out.push(this.field(t, "version", "Version", this.chip(t, "version", k.version)));
    if (k?.branch) out.push(this.field(t, "branch", `Branch${k.base ? ` (on ${k.base})` : ""}`, this.chip(t, "branch", div().truncate().text_size(T.sm).font_family("JetBrains Mono").child(k.branch))));
    return v_flex().gap(8).pl(30)
      .child(h_flex().flex_wrap().gap(16).items_start().children(out))
      .when(Boolean(k?.note), (el) => el.child(div().text_size(T.sm).text_color(t.muted).child(k.note)));
  }

  main(t) {
    const p = this.props;
    const k = this.ticket;
    const issue = this.issue;
    const subs = issue?.children?.nodes ?? [];
    const subsDone = subs.filter((x) => x.state?.type === "completed" || x.state?.type === "canceled").length;
    // Activity, oldest first like Linear: comment threads, Linear's history, the pipeline's stages.
    const items = [
      ...threads(issue?.comments?.nodes).map((c) => ({ at: c.at, thread: c })),
      ...(issue?.history?.nodes ?? []).map((h) => ({ at: h.createdAt, line: historyLine(h) })).filter((x) => x.line),
      ...(k?.history ?? []).map((h) => ({ at: h.at, line: `Pipeline: ${this.stages[h.stage]?.label ?? h.stage}${h.note ? ` · ${h.note}` : ""}` })),
    ].sort((a, b) => a.at.localeCompare(b.at));
    // A comment as Trello draws it: a round initial, the name and time, the text in a grey bubble.
    const HUES = ["#2563eb", "#7c3aed", "#db2777", "#ea580c", "#16a34a", "#0891b2"];
    const hue = (name) => HUES[[...String(name)].reduce((h, ch) => (h * 31 + ch.charCodeAt(0)) >>> 0, 0) % HUES.length];
    const bubble = (c, key) => h_flex().gap(10).items_start()
      .child(div().size(28).flex_none().rounded_full().bg(hue(c.who)).flex().items_center().justify_center()
        .text_size(T.sm).font_semibold().text_color("#ffffff").child(String(c.who ?? "?").slice(0, 1).toUpperCase()))
      .child(v_flex().flex_1().min_w(0).gap(4)
        .child(h_flex().gap(6).text_size(T.sm).child(div().font_semibold().child(c.who)).child(div().text_color(t.dim).child(ago(c.at)))
          .when(Boolean(c.via), (el) => el.child(div().text_color(t.dim).child(`via ${c.via}`))))
        .child(div().px(12).py(8).rounded(R.md).bg(N[800]).child(TextView.markdown(key, c.body).selectable(true).text_size(T.base))));
    return [
      this.fields(t),
      ...(k ? [this.pipeline(t, k)] : []),
      ...((k?.prs ?? []).length ? [this.section(t, "what-changed", "mods/workspace-chrome/git-compare.svg", "What changed", null, this.changed(t, k))] : []),
      this.section(t, "description", "mods/workspace-chrome/file-text.svg", "Description", null, issue?.description
        ? TextView.markdown(`desc-${p.ticket}`, issue.description).selectable(true).text_size(T.base).text_color(t.foreground)
        : div().text_color(t.dim).child(this.linearError ? `Linear: ${this.linearError}` : issue ? "No description" : "Loading from Linear…")),
      ...(subs.length ? [this.section(t, "subs", "mods/workspace-chrome/circle-check.svg", "Sub-issues", null, v_flex().gap(4)
        .child(h_flex().gap(10).items_center().pb(4)
          .child(div().w(30).flex_none().text_size(T.xs).text_color(t.muted).child(`${Math.round(100 * subsDone / subs.length)}%`))
          // The bar: a done share and the rest, split by flex weights.
          .child(h_flex().flex_1().h(8).rounded_full().bg(N[800]).overflow_hidden()
            .when(subsDone > 0, (el) => el.child(div().h_full().flex_grow(subsDone).flex_basis(0).bg(subsDone === subs.length ? O.ready : "#579dff")))
            .when(subsDone < subs.length, (el) => el.child(div().h_full().flex_grow(subs.length - subsDone).flex_basis(0)))))
        .children(subs.map((x) =>
          h_flex().id(`sub-${x.identifier}`).gap(8).items_center().h(32).px(8).rounded(R.sm).cursor_pointer().hover((st) => st.bg(N[800]))
            .on_click((_e, cx) => { cx.stop_propagation(); setShared("pipeline.openTicket", { id: x.identifier }); })
            .child(svg(`mods/pr-review/icons/${this.statusIcon(x.state)}.svg`).size(14).flex_none().text_color(x.state?.color ?? t.dim))
            .child(div().flex_none().text_size(T.sm).text_color(t.muted).child(x.identifier))
            .child(div().flex_1().min_w(0).truncate().child(x.title)))))] : []),
      this.section(t, "activity", "mods/workspace-chrome/layers.svg", "Activity", null, v_flex().gap(12).children(items.map((a, i) => a.thread
        ? v_flex().gap(8)
          .child(bubble(a.thread, `c-${p.ticket}-${i}`))
          .when(a.thread.replies.length > 0, (el) => el.child(v_flex().pl(38).gap(8)
            .children(a.thread.replies.map((r, j) => bubble(r, `c-${p.ticket}-${i}-${j}`)))))
        : h_flex().gap(10).items_start().text_size(T.sm).text_color(t.muted)
          .child(div().w(28).flex_none().flex().justify_center().child(div().size(6).mt(6).rounded_full().bg(t.dim)))
          .child(div().flex_1().min_w(0).child(a.line))
          .child(div().flex_none().text_color(t.dim).child(ago(a.at)))))),
    ];
  }

  render(t) {
    t = { ...t, ...BOARD };
    const narrow = this.width < NARROW;
    const root = fadeUp(v_flex().id("ticket").size_full().min_h(0), this.shown).bg(t.background)
      .when(this.alone(), (el) => el.rounded(RADIUS)).when(!this.alone(), (el) => el.rounded_l(RADIUS)).text_size(T.base).text_color(t.foreground)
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
      const n = 1 + (this.ticket ? 1 : 0) + ((this.ticket?.prs ?? []).length ? 1 : 0);
      return root.overflow_y_scrollbar().child(v_flex().w_full()
        .children(this.header(t))
        .child(v_flex().px(24).py(18).gap(22).children([...main.slice(0, n), ...this.sidebar(t), ...main.slice(n)])));
    }
    return root
      .children(this.header(t))
      .child(h_flex().flex_1().min_h(0)
        .child(v_flex().id("ticket-main").flex_1().min_w(0).h_full().overflow_y_scrollbar().pl(24).pr(16).py(16).gap(24).children(this.main(t)))
        .child(v_flex().id("ticket-side").w(260).flex_none().h_full().overflow_y_scrollbar().pl(8).pr(24).py(16).gap(20).children(this.sidebar(t))));
  }
}
