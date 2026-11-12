// The pipeline board: every ticket Miguel has in flight, from Todo to shipped. Tracked tickets
// come from the ledger (~/.claude/pipeline/tickets/*.json, written by agents with `pipe`);
// Linear adds his assigned Todo tickets, the definitive status of each, and anything in flight
// that no agent has reported yet ("untracked"). Tickets waiting on him sit in a strip on top.
// Clicking a card opens its agent's session; a Slack draft opens in an editor to copy.
// Start hands a Todo ticket to a new shepherd (its own tab, `/shepherd <ID>`). A ticket at
// "Review alpha PR" opens a review window: the builder's session beside the PR diff, with the
// merge (or markets-engine alpha deploy) button. Release comes with the release leads.
import { View, div, svg, image } from "gpui-kit";
import { O, SANS, MONO, COLUMN_COLOR, statusColor } from "./look.js";
import { v_flex, h_flex, TextareaState, Textarea, TextView } from "gpui-base";
import { exec, home, agents, terminals, panes, run, theme, props, openOverlay, closeOverlay, watchFolder, shared, setShared, notify, playSound } from "herdr";
import * as fs from "fs/promises";

const ROOT = `${home()}/.claude/pipeline`;
const TICKETS = `${ROOT}/tickets`;
const PIPE = `${ROOT}/bin/pipe`;
const SHIP = `${ROOT}/bin/ship`;
const CONFIRM_MS = 4000;
const REMIND_MS = 30 * 60 * 1000; // re-announce a need nobody has answered
const QUIET = 999999; // a herdr.seen turn no bot reaches: every finish counts as seen
const RELEASE_PHASES = new Set(["ready", "preparing", "ship", "releasing"]);
// What a ✋ stage asks, in the Needs you strip (the bot's note is context, shown in the ticket).
// Repos that deploy alpha from the branch (repos.json alpha: "action") have no alpha PR.
const STAGE_ASK = { "review-alpha-pr": "Review the alpha PR", "ready-to-ship": "Ready to release" };
const DEPLOY_ASK = { "review-alpha-pr": "Review the changes, then deploy to alpha" };
const DEPLOY_LABEL = { "review-alpha-pr": "Review + deploy to alpha" };
// Stages whose card opens a review window instead of the session.
const REVIEW = new Set(["review-alpha-pr", "ready-to-ship"]);
// Bots run in auto mode: a permission prompt would stall them with nobody watching.
const BOT = ["claude", "--permission-mode", "auto"];
const LINEAR_EVERY = 60 * 1000;
// Keychain item holding a Linear personal API key (linear.app → Settings → Security & access).
const LINEAR_KEYCHAIN = "linear-api-key";
const COLUMNS = ["todo", "build", "alpha", "beta", "ready", "preparing", "ship", "releasing", "shipped"];
// Where a Linear status puts a ticket no agent has reported on.
const BY_LINEAR = { Todo: "todo", "In Progress": "build", "Code Review": "alpha", "In QA": "beta", "Ready for Production": "ready" };
const PHASE_COLOR = { todo: "#9aa0aa", build: "#5b8def", alpha: "#8b7cf6", beta: "#22a99a", ready: "#3fae6a", preparing: "#c9a227", ship: "#e3814f", releasing: "#e05c8c", shipped: "#7d8590" };
const CHANNEL = { sports: "#sports, today's Daily PR Review thread", "eng-release": "#eng-release" };

function ago(iso) {
  if (!iso) return "";
  const m = Math.floor((Date.now() - Date.parse(iso)) / 60000);
  if (m < 1) return "now";
  if (m < 60) return `${m}m`;
  const h = Math.floor(m / 60);
  return h < 24 ? `${h}h` : `${Math.floor(h / 24)}d`;
}

const open = (url) => url && exec("open", [url]);
// A robot's headshot file (robots/build.py): its name lowercased, non-alphanumerics as "-".
const slug = (name) => name.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
// Two lines of a card title, cut at a word with an ellipsis: the kit has no line clamp, so this
// counts characters (about 34 per line at the card's width and 12.5px).
const TITLE_CHARS = 66;
function twoLines(text = "") {
  if (text.length <= TITLE_CHARS) return text;
  const cut = text.slice(0, TITLE_CHARS - 1);
  const word = cut.lastIndexOf(" ");
  return `${(word > TITLE_CHARS * 0.6 ? cut.slice(0, word) : cut).replace(/[\s,.;:–-]+$/, "")}…`;
}
const prLabel = (url) => `#${url.split("/").pop()}`;

export default class PipelineBoard extends View {
  init(_props, cx) {
    // The draft editor: this mod opened as a dialog over itself.
    if (props()?.draft) {
      const d = props().draft;
      this.editor = TextareaState.new({ value: d.text, rows: 12 });
      return;
    }
    this.tickets = [];
    this.stages = { phases: [], stages: {} };
    this.linear = null; // { issues, at } once fetched
    this.linearError = null;
    this.repos = {};
    this.starting = new Set();
    this.releasing = new Set();
    this.reload(cx);
    // pipe is a node script: make sure Herdr's environment can run it before Start relies on it.
    cx.spawn(async (cx) => {
      const r = await exec(PIPE, ["stages"]).catch((e) => ({ code: 1, stderr: String(e) }));
      this.pipeError = r.code === 0 ? null : (r.stderr || "pipe failed").trim().split("\n")[0];
      cx.notify();
    });
    this.refreshLinear(cx);
    cx.timer.every(LINEAR_EVERY, (cx) => this.refreshLinear(cx));
    cx.timer.every(60000, (cx) => { this.announceNeeds(); cx.notify(); }); // "time in stage", reminders
    // The board may be hidden behind the dashboard, where it doesn't render: keep bots quiet anyway.
    this.quietBots();
    cx.timer.every(10000, () => this.quietBots());
    cx.spawn(async (cx) => {
      for (;;) {
        try { await watchFolder(TICKETS); } catch { return; }
        await this.load();
        cx.notify();
      }
    });
  }

  reload(cx) {
    cx.spawn(async (cx) => { await this.load(); cx.notify(); });
  }

  async load() {
    try {
      this.stages = JSON.parse(await fs.readFile(`${ROOT}/stages.json`, "utf8"));
      this.repos = JSON.parse(await fs.readFile(`${ROOT}/repos.json`, "utf8"));
      const names = (await fs.readdir(TICKETS)).filter((n) => n.endsWith(".json"));
      const out = [];
      for (const n of names) {
        try { out.push(JSON.parse(await fs.readFile(`${TICKETS}/${n}`, "utf8"))); } catch {}
      }
      this.tickets = out;
      this.ledgerError = null;
      this.announceNeeds();
    } catch (e) {
      this.ledgerError = String(e?.message ?? e);
    }
  }

  // Bots' routine turn endings aren't news: keep each bot terminal marked seen (Herdr's
  // herdr.seen label) so it shows no done dot and Herdr doesn't notify. Needs are announced by the
  // board itself. Exception: when Miguel typed into a bot (pipe.attend, set by the attend hook),
  // its answer stays unseen until he has looked; then it goes quiet again.
  quietBots() {
    this.quieted ??= new Map();
    for (const k of terminals()) {
      const l = k.labels ?? {};
      if (k.state !== "live" || !l["pipe.role"]) continue;
      const seen = Number(l["herdr.seen"] ?? 0), attend = Number(l["pipe.attend"] ?? 0);
      if (seen >= QUIET || (attend > seen)) continue;
      if (this.quieted.get(k.address) === seen) continue; // asked already for this state
      this.quieted.set(k.address, seen);
      exec("hc", ["label", k.address, `herdr.seen=${QUIET}`]);
    }
  }

  // Every new need is announced once (a Herdr toast, the "needs you" sound, and a macOS
  // notification for when Herdr isn't in front), and again every REMIND_MS while unanswered.
  // What was announced is kept per need in localStorage, so a reload doesn't repeat it.
  announceNeeds() {
    let seen = {};
    try { seen = JSON.parse(localStorage.getItem("announced") ?? "{}"); } catch {}
    const now = Date.now();
    const open = new Set();
    for (const t of this.tickets) {
      if (!t.needs) continue;
      const key = `${t.id}@${t.needs.at}`;
      open.add(key);
      if (seen[key] && now - seen[key] < REMIND_MS) continue;
      const again = Boolean(seen[key]);
      seen[key] = now;
      const title = `${t.id} needs you${again ? " (still)" : ""}`;
      const body = this.stageAsk(t) ?? t.needs.text;
      notify({ title, body, level: "warning", timeout: 60000, action: { name: "layout.select", args: { stack: "work-stack", child: "board" } } });
      playSound("blocked");
      exec("osascript", ["-e", `display notification ${JSON.stringify(body)} with title ${JSON.stringify(title)}`]);
    }
    for (const k of Object.keys(seen)) if (!open.has(k)) delete seen[k];
    try { localStorage.setItem("announced", JSON.stringify(seen)); } catch {}
  }

  refreshLinear(cx) {
    cx.spawn(async (cx) => {
      try {
        if (!this.key) {
          const r = await exec("security", ["find-generic-password", "-s", LINEAR_KEYCHAIN, "-w"]);
          this.key = r.stdout?.trim();
          if (!this.key) throw new Error("no key");
        }
        const query = `{ viewer { assignedIssues(first: 100, filter: { state: { name: { in: ["Todo", "In Progress", "Code Review", "In QA", "Ready for Production"] } } }) {
          nodes { identifier title url priority state { name } updatedAt } } } }`;
        const res = await fetch("https://api.linear.app/graphql", {
          method: "POST",
          headers: { "Content-Type": "application/json", Authorization: this.key },
          body: JSON.stringify({ query }),
        });
        const j = await res.json();
        if (j.errors) throw new Error(j.errors[0]?.message ?? "Linear error");
        this.linear = { issues: j.data.viewer.assignedIssues.nodes, at: Date.now() };
        this.linearError = null;
      } catch (e) {
        this.key = this.linearError === "no key" ? null : this.key;
        this.linearError = String(e?.message ?? e) === "no key" ? "no key" : String(e?.message ?? e);
      }
      cx.notify();
    });
  }

  // The service a ticket title names ("market-fetcher: …" → markets-engine), from repos.json aliases.
  serviceOf(title = "") {
    const lower = title.toLowerCase();
    for (const [repo, r] of Object.entries(this.repos)) {
      if (repo.startsWith("_")) continue;
      for (const name of [repo, r.service, ...(r.aliases ?? [])].filter(Boolean)) {
        if (lower.startsWith(`${name}:`) || lower.startsWith(`${name} `) || lower.includes(` ${name}:`)) return r.service;
      }
    }
    return null;
  }

  // Ledger tickets and Linear issues as one list of cards, each placed in a column.
  cards() {
    const { stages } = this.stages;
    const linear = new Map((this.linear?.issues ?? []).map((i) => [i.identifier, i]));
    const live = new Set(terminals().filter((t) => t.state === "live").map((t) => t.address));
    // Herdr's own status per session: a bot in "error" (e.g. its reply died on an API error) or
    // "blocked" (waiting on a prompt) can't raise a flag itself, so the board raises one for it.
    const statusOf = new Map([...terminals().map((k) => [k.address, k.status]), ...agents().map((a) => [a.address, a.status])]);
    const cards = this.tickets.map((t) => {
      const st = stages[t.stage] ?? {};
      // Paused, blocked and waiting-game (alpha or beta QA) keep the column of the last real stage.
      const phase = st.phase ?? [...(t.history ?? [])].reverse().map((h) => stages[h.stage]?.phase).find(Boolean) ?? "build";
      const since = [...(t.history ?? [])].reverse().find((h) => h.stage === t.stage)?.at ?? t.updated;
      const agents = Object.values(t.agents ?? {});
      // The bot doing the current stage first: QA stages open the QA bot, the rest the builder.
      const order = phase === "shipped" || t.stage === "escalated" ? ["monitor", "release", "shepherd", "builder", "qa"]
        : RELEASE_PHASES.has(phase) ? ["release", "monitor", "shepherd", "builder", "qa"]
        : String(t.stage).startsWith("qa-") || t.stage === "waiting-game" ? ["qa", "builder", "release", "shepherd"] : ["builder", "release", "qa", "shepherd"];
      const agent = order.map((r) => t.agents?.[r]).find((a) => a && live.has(a)) ?? null;
      const issue = linear.get(t.id);
      return {
        id: t.id, title: t.title ?? issue?.title ?? "", url: t.url ?? issue?.url, phase, stage: t.stage,
        label: (this.deploysAlpha(t) ? DEPLOY_LABEL[t.stage] : null) ?? st.label ?? t.stage, you: Boolean(t.needs), needs: t.needs?.text, note: t.note, since,
        service: t.service ?? t.repo, prs: t.prs ?? [], draft: t.draft, linearStatus: issue?.state?.name,
        agent, botDown: agents.length > 0 && !agent && t.stage !== "released", tracked: true,
        flag: t.stage === "paused" || t.stage === "blocked" ? t.stage : null,
        robot: t.robots?.shepherd, raw: t, live,
        stuck: t.stage === "released" ? null : Object.entries(t.agents ?? {})
          .map(([role, addr]) => ({ role, addr, robot: t.robots?.[role], status: statusOf.get(addr) }))
          .find((b) => live.has(b.addr) && (b.status === "error" || b.status === "blocked")) ?? null,
      };
    });
    const tracked = new Set(cards.map((c) => c.id));
    for (const i of this.linear?.issues ?? []) {
      if (tracked.has(i.identifier)) continue;
      cards.push({
        id: i.identifier, title: i.title, url: i.url, phase: BY_LINEAR[i.state.name] ?? "todo", linearStatus: i.state.name,
        label: i.state.name === "Todo" ? null : "Untracked", since: i.updatedAt, prs: [], tracked: false, priority: i.priority,
        service: this.serviceOf(i.title), linearState: i.state.name,
      });
    }
    return cards;
  }

  render(cx) {
    const t = theme();
    if (props()?.draft) return this.draftView(t);
    // "Open in dashboard" in a ticket window asks through shared state: this copy stays alive.
    const ask = shared("pipeline.focus");
    if (ask) { setShared("pipeline.focus", null); this.focus(ask); }
    this.quietBots();
    const reopen = shared("pipeline.openTicket");
    if (reopen) {
      setShared("pipeline.openTicket", null);
      const card = this.cards().find((x) => x.id === reopen.id);
      if (card) this.openTicket(card, reopen);
    }
    if (this.pendingFocus && panes().some((p) => p.terminal === this.pendingFocus)) {
      run("pane.focus", { terminal: this.pendingFocus });
      this.pendingFocus = null;
    }
    const cards = this.cards();
    const mine = cards.filter((c) => c.you || c.stuck);
    const inFlight = cards.filter((c) => c.phase !== "todo" && c.phase !== "shipped").length;
    const phases = new Map((this.stages.phases ?? []).map((p) => [p.key, p.label]));
    return v_flex()
      .size_full()
      .min_h(0)
      .bg(O.bg)
      .font_family(SANS)
      .text_size(12.5)
      .text_color(O.fg)
      .child(this.header(t, inFlight, mine.length))
      .when(mine.length > 0, (el) => el.child(this.needsStrip(t, mine)))
      .child(
        h_flex().id("columns").flex_1().min_h(0).gap(12).px(16).pb(14).overflow_x_scrollbar()
          .children(COLUMNS.map((col) => this.column(t, col, phases.get(col) ?? col, cards.filter((c) => c.phase === col)))),
      );
  }

  header(t, inFlight, waiting) {
    const sync = this.linearError === "no key"
      ? `Linear not connected: add a key to the keychain as "${LINEAR_KEYCHAIN}"`
      : this.linearError ? `Linear: ${this.linearError}` : this.linear ? `Linear synced ${ago(new Date(this.linear.at).toISOString())} ago` : "Linear: loading…";
    const problem = this.error ?? (this.pipeError ? `pipe can't run here: ${this.pipeError}` : this.ledgerError ? `Ledger: ${this.ledgerError}` : null);
    return h_flex().h(44).px(16).flex_none().items_center().gap(10).border_b(1).border_color(O.border)
      .child(div().text_size(13).font_semibold().child("Pipeline"))
      .child(div().text_size(12).text_color(O.mutedFg).child(`${inFlight} in flight`))
      .when(waiting > 0, (el) => el.child(h_flex().h(20).px(8).gap(5).rounded_full().bg(O.needs + "1f").items_center()
        .child(div().size(6).rounded_full().bg(O.needs))
        .child(div().text_size(11.5).font_medium().text_color(O.needs).child(`${waiting} need${waiting === 1 ? "s" : ""} you`))))
      .child(div().flex_1())
      .when(Boolean(problem), (el) => el.child(div().max_w(420).truncate().text_size(11.5).text_color(O.failed).child(problem)))
      .child(div().font_family(MONO).text_size(10.5).text_color(this.linearError ? O.failed : O.passive).child(sync))
      .child(div().id("refresh").size(26).rounded(6).flex().items_center().justify_center().text_color(O.mutedFg).cursor_pointer()
        .hover((s) => s.bg(O.hover).text_color(O.fg))
        .tooltip("Refresh").on_click((_e, cx) => { this.reload(cx); this.refreshLinear(cx); })
        .child(svg("mods/claude-chat/refresh.svg").size(13)));
  }

  // Each item says what's asked and offers the answers: a stage's own actions (review, release),
  // the bot's options as buttons, Reply for anything else, Done for a plain to-do.
  needsStrip(t, list) {
    return v_flex().px(16).pt(12).pb(14).gap(8).flex_none().border_b(1).border_color(O.border)
      .child(h_flex().gap(6).items_center()
        .child(div().size(8).rounded(2).bg(O.needs))
        .child(div().text_size(12).font_medium().text_color(O.needs).child("Needs you"))
        .child(div().text_size(12).text_color(O.passive).child(String(list.length))))
      .child(h_flex().gap(8).flex_wrap().children(list.map((c) => {
        if (c.stuck && !c.you) return this.stuckItem(t, c);
        const need = c.raw?.needs ?? {};
        const options = need.options ?? [];
        return this.needItem(`need-${c.id}`, c, this.stageAsk(c.raw) ?? need.text ?? c.label, () => this.openTicket(c))
          .when(c.stage === "review-alpha-pr", (el) => el.child(this.button(t, `rev-${c.id}`, "Review changes", () => this.openTicket(c, { diff: true, session: true }), null, "primary")))
          .when(c.stage === "ready-to-ship", (el) => el
            .child(this.button(t, `rev-${c.id}`, "Review", () => this.openTicket(c, { diff: true })))
            .child(this.button(t, `ship-n-${c.id}`, Date.now() < (this.armed?.[c.id] ?? 0) ? "Click again to release" : "Release", (cx) => this.ship(c, cx), null, Date.now() < (this.armed?.[c.id] ?? 0) ? "danger" : "primary")))
          .children(options.slice(0, 3).map((o, i) => this.button(t, `opt-${c.id}-${i}`, o, (cx) => this.answer(c, o, cx), null, i === 0 ? "primary" : null)))
          .when(Boolean(c.draft), (el) => el.child(this.button(t, `draft-${c.id}`, "Slack draft", () => this.openDraft(c))))
          .when(!REVIEW.has(c.stage), (el) => el.child(this.button(t, `reply-${c.id}`, "Reply", () => this.openTicket(c))))
          .when(!REVIEW.has(c.stage) && !need.auto && !options.length, (el) => el.child(this.button(t, `done-${c.id}`, "Done", (cx) => this.needDone(c, cx))));
      })));
  }

  // One Needs you item: a card with a status edge, the ticket in mono, then what's asked.
  needItem(id, c, text, onClick) {
    return h_flex().id(id).gap(10).pl(12).pr(8).h(40).rounded(8).bg(O.card).border(1).border_color(O.border).items_center().max_w(760)
      .cursor_pointer().hover((s) => s.bg(O.cardHover)).on_click(onClick)
      .child(div().w(3).h(18).rounded_full().flex_none().bg(O.needs))
      .when(Boolean(c.robot), (el) => el.child(image(`mods/pipeline-board/robots/${slug(c.robot.replace(/ \d+$/, ""))}.svg`).w(16).h(16).flex_none()))
      .child(div().flex_none().font_family(MONO).text_size(11).text_color(O.mutedFg).child(c.id))
      .child(div().min_w(0).truncate().text_size(13).font_medium().child(text));
  }

  column(t, key, label, list) {
    const color = COLUMN_COLOR[key] ?? O.passive;
    const body = key === "ready" || key === "preparing" || key === "ship" ? this.byService(t, list, key) : list.sort((a, b) => (b.you - a.you) || String(b.since).localeCompare(String(a.since))).map((c) => this.card(t, c));
    return v_flex().w(276).flex_none().h_full().min_h(0).gap(10).pt(14)
      .child(h_flex().h(20).gap(8).items_center().px(2)
        .child(div().size(8).rounded(2).bg(color))
        .child(div().text_size(12).font_medium().text_color(color === O.passive ? O.mutedFg : color).child(label))
        .child(div().flex_1())
        .child(div().text_size(12).text_color(O.passive).child(String(list.length))))
      .child(v_flex().id(`col-${key}`).flex_1().gap(10).min_h(0).overflow_y_scrollbar().children(body));
  }

  // Releases go out per service, so these columns group that way. Ready for Production's button hands
  // the group to a release captain; a later group whose captain isn't running gets Resume release.
  byService(t, list, key) {
    const groups = new Map();
    for (const c of list) {
      const k = c.service ?? "Unknown service";
      groups.set(k, [...(groups.get(k) ?? []), c]);
    }
    return [...groups].map(([service, cs]) => v_flex().gap(8).p(8).rounded(12).border(1).border_color(O.border).bg("#ffffff05")
      .child(h_flex().h(26).items_center().gap(8).px(4)
        .child(svg("mods/pr-review/icons/service.svg").size(12).flex_none().text_color(O.mutedFg))
        .child(div().flex_1().min_w(0).truncate().font_family(MONO).text_size(11).text_color(O.mutedFg).child(service))
        .children([...new Set(cs.map((c) => c.raw?.version).filter(Boolean))].map((v) => this.chip(t, v)))
        .when(key === "ready" || cs.some((c) => !c.raw?.agents?.release || !c.live?.has(c.raw.agents.release)), (el) => el.child(this.releasing.has(service)
          ? div().text_size(11).text_color(O.passive).child("Starting a captain…")
          : this.button(t, `rel-${service}`, key === "ready" ? "Start release" : "Resume release", this.pipeError ? null : (cx) => this.release(service, cs, cx), "pipe can't run from Herdr", "primary"))))
      .children(cs.map((c) => this.card(t, c))));
  }

  // A card, as Orchestrator draws them: the bot (or the ticket's state) and the title; a mono line
  // of what it is; and a footer with the status in its color, what's happening, and how long.
  deploysAlpha(t) { return this.repos[t?.repo]?.alpha === "action"; }
  stageAsk(t) { return (this.deploysAlpha(t) ? DEPLOY_ASK[t?.stage] : null) ?? STAGE_ASK[t?.stage]; }

  card(t, c) {
    const color = statusColor(c);
    const working = c.tracked && color === O.working && Boolean(c.agent);
    const meta = [c.id, c.service, ...c.prs.map((p) => prLabel(p.url))].filter(Boolean);
    const detail = c.you ? (this.stageAsk(c.raw) ?? c.needs) : c.stuck
      ? (c.stuck.status === "error" ? `${c.stuck.robot ?? c.stuck.role} stopped on an error` : `${c.stuck.robot ?? c.stuck.role} is waiting in its session`)
      : c.botDown ? "bot not running" : c.note;
    const armed = Date.now() < (this.armed?.[c.id] ?? 0);
    const action = c.stage === "ready-to-ship"
      ? this.button(t, `ship-${c.id}`, armed ? "Click again to release" : "Release", (cx) => this.ship(c, cx), null, armed ? "danger" : "primary")
      : !c.tracked && c.linearState === "In Progress"
        ? (this.starting.has(c.id) ? null : this.button(t, `adopt-${c.id}`, "Adopt", this.pipeError ? null : (cx) => this.start(c, cx, true), "pipe can't run from Herdr"))
        : c.phase === "todo"
          ? (this.starting.has(c.id) ? null : this.button(t, `start-${c.id}`, "Start", this.pipeError ? null : (cx) => this.start(c, cx), "pipe can't run from Herdr", "primary"))
          : null;
    const icon = c.robot
      ? image(`mods/pipeline-board/robots/${slug(c.robot.replace(/ \d+$/, ""))}.svg`).w(16).h(16).flex_none()
      : svg(`mods/pr-review/icons/${c.phase === "todo" ? "status-unstarted" : "status-started"}.svg`).size(14).flex_none().text_color(O.passive);
    return v_flex().id(`card-${c.id}`).flex_none().rounded(8).bg(O.card).border(1).border_color(c.you ? O.needs + "66" : O.border)
      .cursor_pointer().hover((s) => s.bg(O.cardHover))
      .on_click(() => this.openTicket(c))
      .child(v_flex().px(12).pt(10).pb(9).gap(6)
        .child(h_flex().gap(10).items_start()
          .child(div().pt(1).flex_none().child(icon))
          .child(div().flex_1().min_w(0).text_size(13).font_semibold().line_height(1.3).max_h(34).overflow_hidden().child(twoLines(c.title))))
        .child(h_flex().gap(6).min_w(0).items_center().font_family(MONO).text_size(10.5).text_color(O.mutedFg)
          .child(div().min_w(0).truncate().child(meta.join(" · ")))
          .child(div().flex_1())
          .when(Boolean(c.linearStatus), (el) => el.child(div().flex_none().text_color(O.passive).child(c.linearStatus)))))
      .when(Boolean(c.label) || Boolean(action) || this.starting.has(c.id), (el) => el.child(h_flex().px(12).py(7).gap(8).min_h(34).items_center().border_t(1).border_color(O.border).text_size(10.5)
        .when(c.stage === "shipping", (el) => el.child(svg("mods/pipeline-board/siren.svg").size(12).flex_none().text_color(O.failed).spin(700)))
        .when(Boolean(c.label) && c.stage !== "shipping", (el) => el.child(working
          ? svg("mods/workspace-chrome/spinner.svg").size(10).flex_none().text_color(color).spin(900)
          : div().size(6).rounded_full().flex_none().bg(color)))
        .when(Boolean(c.label), (el) => el.child(div().flex_none().font_medium().text_color(color).child(c.label)))
        .when(Boolean(detail) && !action, (el) => el.child(div().flex_1().min_w(0).truncate().text_color(O.mutedFg).child(detail)))
        .when(this.starting.has(c.id), (el) => el.child(div().text_color(O.passive).child("Starting a shepherd…")))
        .when(Boolean(action), (el) => el.child(div().flex_1()).child(action))
        .when(!action && Boolean(c.since) && c.tracked, (el) => el.child(div().flex_none().font_family(MONO).text_color(O.passive).child(ago(c.since))))));
  }

  chip(t, text, url) {
    return div().id(url ? `chip-${url}` : `chip-${text}`).px(6).h(18).rounded_full().bg(O.muted).font_family(MONO).text_size(10).text_color(O.mutedFg).flex().items_center()
      .when(Boolean(url), (el) => el.cursor_pointer().hover((s) => s.text_color(O.fg))
        .on_click((_e, cx) => { cx.stop_propagation(); open(url); }))
      .child(text);
  }

  // A pill button. kind: "primary" (light), "danger" (armed), or plain; without an action it
  // shows disabled, with why in its tooltip.
  button(t, id, label, action, why, kind) {
    const look = kind === "primary" ? [O.primary, O.primaryFg, O.primary] : kind === "danger" ? [O.failed, "#ffffff", O.failed] : [O.muted, O.fg, O.border];
    return div().id(id).flex_none().px(10).h(24).rounded_full().flex().items_center().text_size(11.5).font_medium().border(1)
      .when(Boolean(action), (el) => el.bg(look[0]).text_color(look[1]).border_color(look[2]).cursor_pointer().hover((s) => s.opacity(0.88))
        .on_click((_e, cx) => { cx.stop_propagation(); action(cx); }))
      .when(!action, (el) => el.bg(O.muted).text_color(O.passive).border_color(O.border).tooltip(why ?? ""))
      .child(label);
  }

  // A bot that stopped on an error, or is waiting on a prompt in its session.
  stuckItem(t, c) {
    const b = c.stuck;
    const who = b.robot ?? b.role;
    const error = b.status === "error";
    return this.needItem(`stuck-${c.id}`, c, error ? `${who} stopped with an error` : `${who} is waiting for input in its session`, () => this.focus(b.addr))
      .when(error, (el) => el.child(this.button(t, `resume-${c.id}`, "Resume", (cx) => cx.spawn(async (cx) => {
        await exec("hc", ["send", b.addr, "Your last response stopped on an error. Check how far you got (git, the PRs, workflow runs, the ledger) and carry on from there."]);
        cx.notify();
      }), null, "primary")))
      .child(this.button(t, `stuck-open-${c.id}`, "Open session", () => this.focus(b.addr)));
  }

  // Miguel picked an answer: it goes to the bot that asked, and the flag clears.
  answer(c, text, cx) {
    const need = c.raw?.needs?.text ?? "";
    cx.spawn(async (cx) => {
      if (c.agent) await exec("hc", ["send", c.agent, `Miguel's answer to "${need}": ${text}`]);
      await exec(PIPE, ["clear", c.id]);
      cx.notify();
    });
  }

  // Miguel did what the ticket asked: clear the flag and tell the bot that raised it, so it carries
  // on now instead of at its next check. (A ✋ stage, e.g. Ready to ship, isn't a flag: its own
  // action moves it on.)
  needDone(c, cx) {
    const need = c.raw?.needs?.text ?? "";
    cx.spawn(async (cx) => {
      await exec(PIPE, ["clear", c.id]);
      if (c.agent) await exec("hc", ["send", c.agent, `Miguel marked this done on the board: "${need}". Carry on from there (check it yourself if you need to).`]);
      cx.notify();
    });
  }

  // Hand a Todo ticket to a new shepherd: track it, then start the shepherd in its own tab.
  // adopt: the ticket is already under way; a session already working it (its tab or title names
  // the ticket) becomes the builder.
  start(c, cx, adopt = false) {
    this.starting.add(c.id);
    cx.notify();
    cx.spawn(async (cx) => {
      const r = await exec(PIPE, ["start", c.id, "--title", c.title ?? "", "--url", c.url ?? ""]);
      if (r.code !== 0) {
        this.starting.delete(c.id);
        this.pipeError = (r.stderr || "pipe start failed").trim();
      } else {
        const re = new RegExp(`\\b${c.id}\\b`, "i");
        const session = adopt ? agents().find((a) => !a.address.includes("/") && (re.test(a.tab_name ?? "") || re.test(a.title ?? ""))) : null;
        const task = adopt ? `/shepherd ${c.id} adopt${session ? ` session ${session.address}` : ""}` : `/shepherd ${c.id}`;
        run("tab.new", { name: c.id, folder: home(), argv: BOT, task });
        this.starting.delete(c.id);
      }
      cx.notify();
    });
  }

  // Hand a service's Ready for Production tickets to a release lead in its own tab.
  release(service, cards, cx) {
    this.releasing.add(service);
    cx.notify();
    cx.spawn(async (cx) => {
      for (const c of cards) {
        if (c.tracked) continue;
        const r = await exec(PIPE, ["start", c.id, "--title", c.title ?? "", "--url", c.url ?? "", ...(c.service ? ["--service", c.service] : [])]);
        const s = r.code === 0 ? await exec(PIPE, ["set", c.id, "ready-for-prod"]) : r;
        if (s.code !== 0) { this.pipeError = (s.stderr || "pipe failed").trim(); this.releasing.delete(service); cx.notify(); return; }
      }
      const svc = service === "Unknown service" ? "unknown" : service;
      const resume = cards.some((c) => c.phase !== "ready");
      run("tab.new", { name: `Release ${svc}`, folder: home(), argv: BOT, task: `/release-lead ${svc} ${cards.map((c) => c.id).join(" ")}${resume ? " resume" : ""}` });
      this.releasing.delete(service);
      cx.notify();
    });
  }

  // The ticket window: the ticket's overview, the live session of the bot on its current stage,
  // and its changes (the code diff, or the release PR once it's releasing) with the action that's
  // Miguel's at this stage (merge or deploy at review-alpha-pr, Release at ready-to-ship).
  // Opens on just the ticket; the ticket's Actions reopen it (same key, same place) with the session
  // and changes panes added or removed.
  openTicket(c, { session = false, diff: showDiff = false } = {}) {
    const t = c.raw;
    const rules = this.repos[t?.repo] ?? {};
    const prs = t?.prs ?? [];
    const prod = [...prs].reverse().find((p) => p.base === "master" || (p.base === "main" && p.url.includes("infra-application")));
    const mainPr = [...prs].reverse().find((p) => p.base === "main" || p.base === "master");
    let diff = null;
    if (RELEASE_PHASES.has(c.phase) && c.phase !== "ready" && prod) {
      diff = { ticket: c.id, tickets: this.shipGroup(c), pr: prod.url, terminal: t.agents?.release, action: c.stage === "ready-to-ship" ? "ship" : null };
    } else if (rules.alpha === "alpha-pr" && prs.some((p) => p.base === "alpha")) {
      diff = { ticket: c.id, pr: prs.find((p) => p.base === "alpha").url, terminal: t.agents?.builder, action: c.stage === "review-alpha-pr" ? "merge" : null };
    } else if (mainPr && c.stage !== "review-alpha-pr") {
      // Once the PR to main is open, its diff is the truth: GitHub follows a retarget, the ledger's base doesn't.
      diff = { ticket: c.id, pr: mainPr.url, terminal: t.agents?.builder, action: null };
    } else if (t?.worktree && t?.branch) {
      diff = { ticket: c.id, terminal: t.agents?.builder, action: c.stage === "review-alpha-pr" ? "deploy" : null, repo: t.repo, branch: t.branch, workflow: rules.alphaWorkflow, worktree: t.worktree,
        base: t.base ? `origin/${t.base}` : undefined };
    }
    session = session && Boolean(c.agent);
    showDiff = showDiff && Boolean(diff);
    const extra = session || showDiff;
    const overview = { part: "overview", ticket: c.id, title: c.title, url: c.url, linearStatus: c.linearStatus, tracked: c.tracked,
      agent: c.agent, hasSession: Boolean(c.agent), hasDiff: Boolean(diff), session, diff: showDiff };
    const panes = [{ type: "block", size: extra ? { px: 460 } : { weight: 1 }, content: { mod: "pr-review", props: overview } }];
    if (session) panes.push({ type: "block", size: { weight: 1 }, content: { terminal: c.agent } });
    if (showDiff) panes.push({ type: "block", size: { weight: 1 }, content: { mod: "pr-review", props: diff } });
    openOverlay({
      kind: "window", key: `ticket-${c.id}`, width: extra ? 0.96 : 0.72, height: 0.9,
      layout: { type: "column", children: [
        { type: "block", size: { px: 30 }, content: { mod: "pr-review", props: { bar: true } } },
        { type: "row", divider: { width: 1, color: "border" }, children: panes },
      ] },
    });
  }

  // The tickets that ship together with this one: same captain, all ready to ship.
  shipGroup(c) {
    const lead = c.raw?.agents?.release;
    return this.tickets.filter((x) => x.id === c.id || (lead && x.agents?.release === lead && x.stage === "ready-to-ship")).map((x) => x.id);
  }

  // The card's Release button: two clicks, then the same `ship` the review window runs.
  ship(c, cx) {
    if (Date.now() > (this.armed?.[c.id] ?? 0)) {
      this.armed = { ...this.armed, [c.id]: Date.now() + CONFIRM_MS };
      cx.timer.after(CONFIRM_MS + 50, (cx) => cx.notify());
      cx.notify();
      return;
    }
    this.armed[c.id] = 0;
    const pr = [...(c.raw?.prs ?? [])].reverse().find((p) => p.base === "master" || p.base === "main");
    if (!pr) { this.error = `${c.id}: no prod PR recorded`; return; }
    const lead = c.raw?.agents?.release;
    cx.spawn(async (cx) => {
      const r = await exec(SHIP, ["--pr", pr.url, ...(lead ? ["--lead", lead] : []), ...this.shipGroup(c)], { timeout: 180000 });
      this.error = r.code === 0 ? null : `${c.id}: ${(r.stdout || r.stderr).trim()}`;
      cx.notify();
    });
  }

  // To the dashboard, on that agent's terminal. A bot without a pane (a builder or QA bot) gets
  // its own tab first; render focuses it once the pane exists.
  focus(address) {
    run("layout.select", { stack: "work-stack", child: "dash" });
    if (panes().some((p) => p.terminal === address)) return run("pane.focus", { terminal: address });
    run("terminal.keep", { terminal: address });
    this.pendingFocus = address;
  }

  openDraft(c) {
    openOverlay({ mod: "pipeline-board", kind: "dialog", width: 560, height: 420, props: { draft: { id: c.id, ...c.draft } } });
  }

  // The draft as it will read in Slack (HTML drafts carry their links; others are Markdown),
  // with Edit for the raw text. Copy saves any edit to the ledger, then `pipe copy` puts it on the
  // clipboard as HTML plus plain text, so the links survive the paste.
  draftView(t) {
    const d = props().draft;
    const html = /<(a|br|b|strong|i|em|p|meta)\b/i.test(this.text ?? d.text);
    const text = this.text ?? d.text;
    const copy = (cx) => cx.spawn(async (cx) => {
      if (this.editing) this.text = this.editor.value();
      if (this.text != null && this.text !== d.text) {
        await exec(PIPE, ["draft", d.id, "--channel", d.channel, ...(d.thread ? ["--thread-of", d.thread] : []), "--text", this.text]);
      }
      const r = await exec(PIPE, ["copy", d.id]);
      if (r.code === 0) closeOverlay(props().overlay);
      else { this.copyError = (r.stderr || r.stdout).trim(); cx.notify(); }
    });
    return v_flex().size_full().p(16).gap(10).bg(t.popover).text_size(12.5).text_color(t.foreground)
      .child(h_flex().items_center().gap(8)
        .child(div().font_semibold().child(`${d.id} · Slack draft`))
        .child(div().flex_1())
        .child(div().text_size(11).text_color(t.dim).child(d.thread ? `${CHANNEL[d.channel] ?? `#${d.channel}`}, in the thread` : CHANNEL[d.channel] ?? `#${d.channel}`)))
      .child(div().id("draft-body").flex_1().min_h(0).p(12).rounded(6).border(1).border_color(t.input).bg(t.background).overflow_y_scrollbar()
        .child(this.editing
          ? Textarea.new(this.editor).size_full().text_size(12.5)
          : html ? TextView.html("draft-preview", text).selectable(true).text_size(14) : TextView.markdown("draft-preview", text).selectable(true).text_size(14)))
      .when(Boolean(this.copyError), (el) => el.child(div().text_size(11).text_color(t.blocked).child(this.copyError)))
      .child(h_flex().gap(8).justify_end()
        .child(this.button(t, "post", "Post", null, "Needs the Slack app; copy it for now"))
        .child(this.button(t, "edit", this.editing ? "Preview" : "Edit", (cx) => {
          if (this.editing) this.text = this.editor.value();
          else this.editor.set_value(text);
          this.editing = !this.editing;
          cx.notify();
        }))
        .child(this.button(t, "close", "Close", () => closeOverlay(props().overlay)))
        .child(div().id("copy").px(10).h(24).rounded(6).flex().items_center().text_size(11.5).font_semibold().cursor_pointer()
          .bg(t.solid ?? t.foreground).text_color(t.solid_foreground ?? t.background)
          .on_click((_e, cx) => copy(cx))
          .child("Copy")));
  }
}
