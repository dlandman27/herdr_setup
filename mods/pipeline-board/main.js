// The pipeline board: every ticket Dylan has in flight, from Todo to shipped. Tracked tickets
// come from the ledger (~/.claude/pipeline/tickets/*.json, written by agents with `pipe`);
// Linear adds his assigned Todo tickets, the definitive status of each, and anything in flight
// that no agent has reported yet ("untracked"). Tickets waiting on him sit in a strip on top.
// Clicking a card opens its agent's session; a Slack draft opens in an editor to copy.
// Start hands a Todo ticket to a new shepherd (its own tab, `/shepherd <ID>`). A ticket at
// "Review alpha PR" opens a review window: the builder's session beside the PR diff, with the
// merge (or markets-engine alpha deploy) button. Release comes with the release leads.
import { View, div, svg, image } from "gpui-kit";
import { O, T, R, SANS, MONO, COLUMN_COLOR, statusColor } from "./look.js";
import { v_flex, h_flex, TextareaState, Textarea, TextView, InputState, Input } from "gpui-base";
import { exec, home, agents, terminals, panes, spaces, focused, layout as herdrLayout, run, theme, props, openOverlay, closeOverlay, watchFolder, shared, setShared, notify, playSound } from "herdr";
import * as fs from "fs/promises";
import { layout, phaseOf, fillAsset, projectsOf, projectSlug, milestoneShort, ledgerPhase } from "./hive.js";
import { layoutGraph, chain, CARD } from "./graph.js";
import * as ui from "./ui.js";

const ROOT = `${home()}/.claude/pipeline`;
const TICKETS = `${ROOT}/tickets`;
const PIPE = `${ROOT}/bin/pipe`;
const SHIP = `${ROOT}/bin/ship`;
const CONFIRM_MS = 4000;
// Bots start here: Claude Code already trusts it, so they don't stop on the folder-trust prompt.
const WORK = `${home()}/Documents/projects/chalkboard`;
const QUEEN_TICK_MS = 10 * 60 * 1000;
const PROJECT_CARD_H = 262;
// The work area is one stack: the board, or the dashboard (tabs and terminals). The Hive sidebar
// and the agent strip on top stay put and switch it.
const STACK = "work-stack";
const SIDEBAR_W = 248, STRIP_H = 44, HEADER_H = 44; // the pipeline layout's Hive sidebar and strip, and the board's header
const findNode = (n, id) => (n?.id === id ? n : (n?.children ?? []).map((c) => findNode(c, id)).find(Boolean) ?? null);
const showing = () => (findNode(herdrLayout(), STACK)?.active === "dash" ? "dash" : "board");
const showBoard = () => run("layout.select", { stack: STACK, child: "board" });
const showDash = () => run("layout.select", { stack: STACK, child: "dash" });
const queenIcon = (queen, size) => (queen ? image(`mods/pipeline-board/queens/${slug(queen.replace(/ \d+$/, ""))}.svg`).w(size).h(size).flex_none()
  : svg("mods/pipeline-board/hive/crown.svg").size(size - 2).flex_none().text_color(HIVE.honey));
// Herdr's confirm dialog (mods/confirm): Enter or Confirm runs the command, Esc cancels.
const confirmClose = (title, detail, command) => openOverlay({ mod: "confirm", kind: "dialog", width: 420, height: 170, props: { title, detail, command } });
// What the board calls each agent: its job.
const JOB = (role) => (role === "queen" ? "Queen" : ROLES_SHORT[role] ?? role);
const ROLE_ORDER = ["shepherd", "builder", "qa", "release", "monitor"];
const BOT_STATUS = { working: ["working", O.working], blocked: ["waiting on you", O.review], error: ["error", O.failed], done: ["done", O.ready], idle: ["idle", O.passive] };
// Herdr's space avatar colours (the spaces mod).
const SPACE_MARK = { ansi6: "#22a99a", ansi3: "#e3814f", ansi4: "#5b8def", ansi5: "#8b7cf6", ansi2: "#3fae6a", ansi1: "#d9649a" };
const ROLES_SHORT = { shepherd: "Shepherd", builder: "Builder", qa: "QA", release: "Release", monitor: "Monitor" };
const PHASE_RANK = (p) => ["todo", "build", "alpha", "beta", "ready", "preparing", "ship", "releasing", "shipped"].indexOf(p);
const BOARD_H = 620; // the Board section under My projects: columns scroll inside it // every My projects card, whatever it holds
const STEPS = ["Idea", "PRD", "Tech plan", "Breakdown", "Tickets", "Build", "Done"];
const STEP_OF = { idea: 0, prd: 1, "prd-review": 1, "prd-approval": 1, tech: 2, "tech-review": 2, "tech-approval": 2,
  breakdown: 3, "breakdown-approval": 3, creating: 4, building: 5, done: 6 };
const PHASE_LABEL = { prd: "Writing the PRD", "prd-review": "A critic is reviewing the PRD", "prd-approval": "The PRD is waiting for you",
  tech: "Writing the tech plan", "tech-review": "A critic is reviewing the tech plan", "tech-approval": "The tech plan is waiting for you",
  breakdown: "Breaking it into milestones and tickets", "breakdown-approval": "The breakdown is waiting for you",
  creating: "Creating the tickets in Linear", building: "Building", done: "Done" };
const HIVE = { comb: "#2b261c", honey: O.gold, honeyDeep: O.goldDeep, wax: "#f7d68a" };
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
// Bots skip Dylan's personal Claude mods (CLAUDE_CODE_PLUGIN_DIRS: helix spinner, dashboard, notepad…).
const BOT_SETTINGS = `${home()}/.claude/pipeline/bot-settings.json`;
const BOT = ["claude", "--permission-mode", "auto", "--settings", BOT_SETTINGS];
const LINEAR_EVERY = 60 * 1000;
const DIGEST_HOUR = 9; // the morning digest is made from 9:00 local, once a day
// Keychain item holding a Linear personal API key (linear.app → Settings → Security & access).
const LINEAR_KEYCHAIN = "herdr-linear";
const COLUMNS = ["todo", "build", "alpha", "beta", "ready", "preparing", "ship", "releasing", "shipped"];
// Where a Linear status puts a ticket no agent has reported on.
const BY_LINEAR = { Backlog: "todo", "Ready for QA": "beta", "in Release": "releasing", Todo: "todo", "In Progress": "build", "Code Review": "alpha", "In QA": "beta", "Ready for Production": "ready" };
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
    // The Hive sidebar and the agent strip: drawn from what the board copy shares ("pipeline.side").
    if (props()?.part === "strip" || props()?.queenBar) {
      try { this.tab = shared("pipeline.view") || localStorage.getItem("tab") || "inbox"; } catch { this.tab = "inbox"; }
      this.plans = {};
      this.planErrors = {};
      this.queenStarted = new Set();
      return;
    }
    // The draft editor: this mod opened as a dialog over itself.
    // The queen window's right-hand panel: this mod opened beside her session.
    if (props()?.queen) {
      this.queenOnly = props().queen;
      this.plans = {};
      this.planErrors = {};
      this.queenStarted = new Set();
      this.tickets = [];
      this.stages = { phases: [], stages: {} };
      const file = `${ROOT}/projects/${projectSlug(this.queenOnly)}.json`;
      const load = async () => {
        try { this.plans[this.queenOnly] = JSON.parse(await fs.readFile(file, "utf8")); } catch {}
        try { this.stages = JSON.parse(await fs.readFile(`${ROOT}/stages.json`, "utf8")); } catch {}
      };
      cx.spawn(async (cx) => {
        await load(); cx.notify();
        for (;;) {
          try { await watchFolder(`${ROOT}/projects`); } catch { return; }
          await load(); cx.notify();
        }
      });
      cx.timer.every(30000, (cx) => cx.notify());
      return;
    }
    // The New hive dialog: this mod opened as a dialog over itself.
    if (props()?.newHive) {
      this.nameInput = InputState.new({ placeholder: "Project name, e.g. Referral Rewards" });
      this.ideaInput = TextareaState.new({ value: "", rows: 9 });
      this.queenStarted = new Set();
    this.hives = []; // `pipe hive ls`: every hive, including new ones with no Linear project yet
      this.planErrors = {};
      return;
    }
    if (props()?.draft) {
      const d = props().draft;
      this.editor = TextareaState.new({ value: d.text, rows: 12 });
      return;
    }
    // One copy does the pipeline's chores (waking queens, quieting bots, notifications, starting
    // queens) and shares the sidebar's data: the sidebar when the layout has one (always shown, so
    // always started), else this board. The board beside it only reads and draws.
    this.owner = props()?.part !== "main";
    this.tickets = [];
    this.stages = { phases: [], stages: {} };
    this.linear = null; // { issues, at } once fetched
    this.linearError = null;
    this.repos = {};
    this.starting = new Set();
    this.releasing = new Set();
    // Hives: one tab per Linear project, plus All hives, Unsorted and the stage Board.
    try { this.tab = localStorage.getItem("tab") || "inbox"; } catch { this.tab = "inbox"; }
    try { this.sortBy = localStorage.getItem("sortBy") || "recent"; } catch { this.sortBy = "recent"; }
    this.plans = {}; // project name -> `pipe project` plan
    this.planErrors = {};
    this.queenStarted = new Set();
    this.reload(cx);
    // pipe is a node script: make sure Herdr's environment can run it before Start relies on it.
    cx.spawn(async (cx) => {
      const r = await exec(PIPE, ["stages"]).catch((e) => ({ code: 1, stderr: String(e) }));
      this.pipeError = r.code === 0 ? null : (r.stderr || "pipe failed").trim().split("\n")[0];
      cx.notify();
    });
    this.refreshLinear(cx);
    cx.timer.every(LINEAR_EVERY, (cx) => this.refreshLinear(cx));
    // The morning digest: made once a day from 9:00 (by the copy doing the chores), read by all.
    this.readDigest(cx);
    cx.timer.every(5 * 60 * 1000, (cx) => this.readDigest(cx));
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

  async loadDigest() {
    try { this.digest = JSON.parse(await fs.readFile(`${ROOT}/digest.json`, "utf8")); } catch { this.digest = null; }
  }

  readDigest(cx, force = false) {
    cx.spawn(async (cx) => {
      await this.loadDigest();
      const day = (iso) => (iso ? new Date(iso).toDateString() : null);
      const due = new Date().getHours() >= DIGEST_HOUR && day(this.digest?.at) !== new Date().toDateString();
      if (force || (this.owner && due)) {
        this.digestBusy = true; cx.notify();
        await exec(PIPE, ["digest"]).catch(() => null);
        await this.loadDigest();
        this.digestBusy = false;
      }
      cx.notify();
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
  // board itself. Exception: when Dylan typed into a bot (pipe.attend, set by the attend hook),
  // its answer stays unseen until he has looked; then it goes quiet again.
  quietBots() {
    if (!this.owner) return;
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
    if (!this.owner) return;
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
        const query = `{ viewer { assignedIssues(first: 100, filter: { state: { name: { in: ["Backlog", "Todo", "In Progress", "Code Review", "Ready for QA", "In QA", "Ready for Production", "in Release"] } } }) {
          nodes { identifier title url priority state { name } updatedAt project { name } projectMilestone { name } } } } }`;
        const res = await fetch("https://api.linear.app/graphql", {
          method: "POST",
          headers: { "Content-Type": "application/json", Authorization: this.key },
          body: JSON.stringify({ query }),
        });
        const j = await res.json();
        if (j.errors) throw new Error(j.errors[0]?.message ?? "Linear error");
        this.linear = { issues: j.data.viewer.assignedIssues.nodes, at: Date.now() };
        this.linearError = null;
        this.refreshPlans(cx);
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
      // Sent back to rework after alpha or later: stays in the furthest column it reached.
      const stagePhase = Object.fromEntries(Object.entries(stages).map(([k, v]) => [k, v.phase]));
      const again = st.phase === "build" ? ledgerPhase(t, stagePhase) : { phase, rework: false };
      const since = [...(t.history ?? [])].reverse().find((h) => h.stage === t.stage)?.at ?? t.updated;
      const agents = Object.values(t.agents ?? {});
      // The bot doing the current stage first: QA stages open the QA bot, the rest the builder.
      const order = phase === "shipped" || t.stage === "escalated" ? ["monitor", "release", "shepherd", "builder", "qa"]
        : RELEASE_PHASES.has(phase) ? ["release", "monitor", "shepherd", "builder", "qa"]
        : String(t.stage).startsWith("qa-") || t.stage === "waiting-game" ? ["qa", "builder", "release", "shepherd"] : ["builder", "release", "qa", "shepherd"];
      const agent = order.map((r) => t.agents?.[r]).find((a) => a && live.has(a)) ?? null;
      const issue = linear.get(t.id);
      return {
        id: t.id, title: t.title ?? issue?.title ?? "", url: t.url ?? issue?.url, phase: again.phase ?? phase, stage: t.stage,
        label: `${(this.deploysAlpha(t) ? DEPLOY_LABEL[t.stage] : null) ?? st.label ?? t.stage}${again.rework ? " · rework" : ""}`, you: Boolean(t.needs), needs: t.needs?.text, note: t.note, since,
        service: t.service ?? t.repo, prs: t.prs ?? [], draft: t.draft, linearStatus: issue?.state?.name,
        agent, botDown: agents.length > 0 && !agent && t.stage !== "released", tracked: true,
        flag: t.stage === "paused" || t.stage === "blocked" ? t.stage : null,
        robot: t.robots?.shepherd, raw: t, live, project: issue?.project?.name ?? null, milestone: issue?.projectMilestone?.name ?? null,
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
        service: this.serviceOf(i.title), linearState: i.state.name, project: i.project?.name ?? null, milestone: i.projectMilestone?.name ?? null,
      });
    }
    return cards;
  }

  render(cx) {
    this.renderCx = cx;
    const t = theme();
    const sv = shared("pipeline.view");
    if (sv && sv !== this.tab) { this.tab = sv; this.ensureQueen(sv); }
    if (props()?.part === "sidebar" || props()?.part === "strip") {
      this.finishQueenTab();
      if (this.pendingFocus && panes().some((p) => p.terminal === this.pendingFocus)) { run("pane.focus", { terminal: this.pendingFocus }); this.pendingFocus = null; }
    }
    if (props()?.queenBar) return this.queenBar(props().queenBar);
    const full = shared("pipeline.openQueen");
    if (props()?.part === "sidebar" && full && full.at !== this.fullAt) {
      this.fullAt = full.at;
      if (Date.now() - full.at < 10000) this.openQueen(full.name, cx, full.lead, full.queen);
    }
    if (props()?.part === "sidebar") {
      const cards = this.cards();
      const waiting = cards.filter((c) => c.you || c.stuck).length + this.hiveNames().filter((n) => this.plans[n]?.needs).length;
      const side = this.sideData(cards, waiting, cards.filter((c) => c.phase !== "todo" && c.phase !== "shipped").length);
      const packed = JSON.stringify(side);
      if (packed !== this.packedSide) { this.packedSide = packed; setShared("pipeline.side", side); }
      return v_flex().size_full().min_h(0).pt(30).bg(O.rail).font_family(SANS).text_size(T.base).text_color(O.fg).child(this.sidebar(t, side));
    }
    if (props()?.part === "strip") return this.strip(t, shared("pipeline.side") ?? {});
    if (props()?.queen) {
      const name = this.queenOnly, plan = this.plans[name];
      return v_flex().size_full().min_h(0).bg(O.bg).font_family(SANS).text_size(T.base).text_color(O.fg).px(14).py(14).gap(14).overflow_y_scrollbar()
        .children(plan ? this.queenPanel(t, name, plan, this.queenState(plan), true) : [div().text_color(O.passive).child("Reading the project…")]);
    }
    if (props()?.newHive) return this.newHiveView(t);
    if (props()?.draft) return this.draftView(t);
    // "Open in dashboard" in a ticket window asks through shared state: this copy stays alive.
    const ask = shared("pipeline.focus");
    if (ask) { setShared("pipeline.focus", null); this.focus(ask); }
    this.quietBots();
    const born = shared("pipeline.newHive");
    if (born) { setShared("pipeline.newHive", null); this.pickTab(born); this.refreshPlans(cx); }
    const reopen = shared("pipeline.openTicket");
    if (reopen) {
      setShared("pipeline.openTicket", null);
      // A relation or sub-issue from the ticket window may not be on the board: open it anyway.
      const card = this.cards().find((x) => x.id === reopen.id) ?? { id: reopen.id, title: "", phase: "todo", prs: [], tracked: false };
      this.openTicket(card, reopen);
    }
    this.finishQueenTab();
    if (this.pendingFocus && panes().some((p) => p.terminal === this.pendingFocus)) {
      run("pane.focus", { terminal: this.pendingFocus });
      this.pendingFocus = null;
    }
    const cards = this.cards();
    const mine = cards.filter((c) => c.you || c.stuck);
    const hiveNeeds = this.hiveNames().map((n) => [n, this.plans[n]?.needs]).filter(([, nd]) => nd);
    const inFlight = cards.filter((c) => c.phase !== "todo" && c.phase !== "shipped").length;
    const phases = new Map((this.stages.phases ?? []).map((p) => [p.key, p.label]));
    const side = this.sideData(cards, mine.length + hiveNeeds.length, inFlight);
    // The sidebar and agent strip are their own copies: hand them what they draw.
    const packed = JSON.stringify(side);
    if (this.owner && packed !== this.packedSide) { this.packedSide = packed; setShared("pipeline.side", side); }
    return v_flex()
      .size_full()
      .min_h(0)
      .bg(O.bg)
      .font_family(SANS)
      .text_size(T.base)
      .text_color(O.fg)
      .child(this.header(t, inFlight, mine.length + hiveNeeds.length))
      .child(h_flex().flex_1().min_h(0).items_start()
        .when(props()?.part !== "main", (el) => el.child(this.sidebar(t, side)))
        .child(v_flex().id("main-area").flex_1().min_w(0).h_full().min_h(0).relative()
          .on_size_change((size) => { this.mainSize = size; })
          .child(this.mainView(t, cards, mine, hiveNeeds, phases))
          .children(this.queenFab())));
  }

  // ── Sidebar ─────────────────────────────────────────────────────────────
  // Needs you, Board, Bots; then each project (with its progress and queen); No project; and the
  // bots running now. The picked one fills the right.
  // Every bot of the pipeline, live or not: queens, then each ticket's bots by role.
  agentData(cards) {
    const live = new Set(terminals().filter((x) => x.state === "live").map((x) => x.address));
    const statusOf = new Map([...terminals().map((k) => [k.address, k.status]), ...agents().map((a) => [a.address, a.status])]);
    const out = [];
    for (const name of this.hiveNames()) {
      const plan = this.plans[name];
      if (plan?.lead) out.push({ key: `q-${projectSlug(name)}`, project: name, ticket: null, title: null, role: "queen", who: plan.queen ?? "Queen", robot: null, queen: plan.queen ?? null,
        addr: plan.lead, live: live.has(plan.lead), status: statusOf.get(plan.lead) ?? null, doing: this.queenLine(plan, this.queenState(plan)) });
    }
    for (const c of cards.filter((x) => x.tracked)) {
      const k = c.raw;
      for (const role of [...ROLE_ORDER, ...Object.keys(k.agents ?? {}).filter((r) => !ROLE_ORDER.includes(r))]) {
        const addr = k.agents?.[role];
        if (!addr) continue;
        out.push({ key: `${k.id}-${role}`, project: c.project, ticket: k.id, title: c.title, role, who: k.robots?.[role] ?? ROLES_SHORT[role] ?? role, robot: k.robots?.[role] ?? null,
          addr, live: live.has(addr), status: statusOf.get(addr) ?? null, doing: c.label, phase: c.phase });
      }
    }
    return out;
  }

  sideData(cards, needCount, inFlight) {
    const agentsAll = this.agentData(cards);
    let seen = null;
    try { seen = localStorage.getItem("digestSeen"); } catch {}
    return {
      needCount, inFlight, digestNew: Boolean(this.digest?.at) && this.digest.at !== seen && this.tab !== "digest",
      loose: cards.filter((c) => !c.project && c.phase !== "shipped").length,
      projects: this.hiveNames().map((name) => {
        const plan = this.plans[name];
        const tickets = plan?.tickets ?? [];
        return { name, done: tickets.filter((x) => x.done).length, total: tickets.length, finished: plan?.phase === "done",
          needs: (plan?.needs ? 1 : 0) + tickets.filter((x) => this.tickets.find((k) => k.id === x.id)?.needs).length,
          state: this.queenState(plan), lead: plan?.lead ?? null, queen: plan?.queen ?? null };
      }),
      agents: agentsAll.filter((a) => a.live).map(({ key, project, ticket, role, who, addr, status, queen, robot }) => ({ key, project, ticket, role, who, addr, status, queen, robot })),
    };
  }

  sidebar(t, side) {
    const view = this.currentView(side.projects?.map((p) => p.name));
    const needCount = side.needCount ?? 0;
    const nav = (id, icon, label, count, alert = false, extra = null) => h_flex().id(`nav-${projectSlug(id)}`).h(30).px(8).gap(9).items_center().rounded(R.sm).cursor_pointer().min_w(0)
      .when(view === id, (el) => el.bg(O.muted).text_color(O.fg))
      .when(view !== id, (el) => el.text_color(O.mutedFg).hover((s) => s.bg(O.hover).text_color(O.fg)))
      .on_click((_e, cx) => { this.pickTab(id); cx.notify(); })
      .child(icon)
      .child(div().flex_1().min_w(0).truncate().text_size(T.base).child(label))
      .when(Boolean(extra), (el) => el.child(extra))
      .when(count != null && count !== 0, (el) => el.child(div().flex_none().font_family(MONO).text_size(T.xs).text_color(alert ? O.needs : O.passive).child(String(count))));
    const glyph = (path, color) => svg(path).size(14).flex_none().text_color(color ?? O.mutedFg);
    const group = (label, right) => h_flex().px(8).pt(16).pb(6).items_center().child(div().flex_1().text_size(T.xs).text_color(O.passive).child(label)).when(Boolean(right), (el) => el.child(right));
    // A project's done share as a little honey cell filling up.
    const cell = (done, total, finished) => div().size(14).flex_none().rounded(R.sm).bg(HIVE.comb).relative().overflow_hidden()
      .child(div().absolute().left(0).bottom(0).w(14).h(Math.max(1, Math.round(14 * (total ? done / total : 0)))).bg(finished ? O.ready : HIVE.honey));
    const running = (side.agents ?? []).filter((a) => a.role !== "shepherd");
    const loose = side.loose ?? 0;
    const inFlight = side.inFlight ?? 0;
    return v_flex().id("sidebar").w(248).on_mouse_up("left", (_e, cx) => { if (this.drag) { this.drag = null; this.dragOver = null; cx.notify(); } }).flex_none().h_full().bg(O.rail).border_r(1).border_color(O.border).px(8).py(10).gap(2).overflow_y_scrollbar()
      .child(this.spaceMark())
      .children(this.ordered("top", {
        inbox: () => nav("inbox", glyph("mods/pr-review/icons/status-review.svg", needCount ? O.needs : null), "Needs you", needCount, true),
        digest: () => nav("digest", glyph("mods/pr-review/icons/cycle.svg"), "Digest", null, false,
          side.digestNew ? ui.dot(HIVE.honey, 6) : null),
        board: () => nav("board", glyph("mods/pr-review/icons/pipeline.svg"), "Board", inFlight),
        bots: () => nav("bots", glyph("mods/pr-review/icons/service.svg"), "Agents", running.length || null),
      }))
      .child(group("Projects", div().id("nav-new").size(18).rounded(R.sm).flex().items_center().justify_center().text_size(T.lg).text_color(O.passive).cursor_pointer()
        .hover((s) => s.bg(O.muted).text_color(O.fg)).tooltip("New project")
        .on_click(() => openOverlay({ mod: "pipeline-board", kind: "dialog", width: 560, height: 440, props: { newHive: true } }))
        .child("+")))
      .children(this.ordered("projects", Object.fromEntries((side.projects ?? []).map((p) => [p.name, () => nav(p.name, cell(p.done, p.total, p.finished), p.name, p.needs || null, true,
        p.needs ? null : ui.dot(p.state === "leading" ? O.ready : p.state === "paused" ? O.validating : O.passive, 6))]))))
      .child(nav("unsorted", glyph("mods/pr-review/icons/status-backlog.svg"), "No project", loose || null))
      .child(div().flex_1().min_h(16))
      .when(running.length > 0 && !props()?.part, (el) => el.child(v_flex().gap(1).pt(8).border_t(1).border_color(O.border)
        .child(group("Running", null).pt(2))
        .children(running.slice(0, 10).map((r) => h_flex().id(`run-${r.key}`).gap(8).items_center().px(8).h(24).rounded(R.sm).cursor_pointer().min_w(0)
          .hover((s) => s.bg(O.hover)).on_click((_e, cx) => this.openAgent(r, side, cx))
          .child(ui.dot(r.role === "queen" ? HIVE.honey : r.role === "qa" ? O.violet : O.working, 7))
          .child(div().flex_none().text_size(T.sm).font_medium().child(r.who))
          .child(div().min_w(0).truncate().text_size(T.sm).text_color(O.mutedFg).child(`${ROLES_SHORT[r.role] ?? r.role} · ${r.ticket ?? r.project}`))))));
  }

  // Sidebar items in Dylan's order (shared "pipeline.navOrder"; new ones go last), each draggable
  // within its group: press on one, release over another, and it moves to that spot.
  ordered(group, items) {
    const saved = (shared("pipeline.navOrder") ?? {})[group] ?? [];
    const keys = [...saved.filter((k) => k in items), ...Object.keys(items).filter((k) => !saved.includes(k))];
    return keys.map((k) => {
      const dragging = this.drag?.group === group && this.drag.key === k;
      const over = this.drag?.group === group && this.dragOver === k && !dragging;
      const below = over && keys.indexOf(this.drag.key) < keys.indexOf(k);
      return div().id(`sort-${group}-${projectSlug(k)}`).w_full()
        .border_t(2).border_b(2).border_color(O.rail) // the sidebar's own colour: room for the drop line
        .when(over && !below, (el) => el.border_t(2).border_color(HIVE.honey))
        .when(below, (el) => el.border_b(2).border_color(HIVE.honey))
        .when(dragging, (el) => el.opacity(0.45))
        .on_mouse_down("left", (_e, cx) => { this.drag = { group, key: k }; this.dragOver = k; cx.notify(); })
        .on_hover((hovered, cx) => { if (hovered && this.drag?.group === group && this.dragOver !== k) { this.dragOver = k; cx.notify(); } })
        .on_mouse_up("left", (_e, cx) => {
          const d = this.drag;
          if (d?.group === group && d.key !== k) {
            const next = keys.filter((x) => x !== d.key);
            next.splice(next.indexOf(k) + (keys.indexOf(d.key) < keys.indexOf(k) ? 1 : 0), 0, d.key);
            setShared("pipeline.navOrder", { ...(shared("pipeline.navOrder") ?? {}), [group]: next });
          }
          this.drag = null; this.dragOver = null; cx.notify();
        })
        .child(items[k]());
    });
  }

  // An agent's headshot: a queen's (queens/), a robot's (robots/), else none.
  face(a, size) {
    if (a.role === "queen") return queenIcon(a.queen, size);
    if (a.robot) return image(`mods/pipeline-board/robots/${slug(a.robot.replace(/ \d+$/, ""))}.svg`).w(size).h(size).flex_none();
    return null;
  }

  // The strip's ×: what ending this agent means, then Herdr's confirm dialog runs terminal.kill.
  askClose(a) {
    const what = a.role === "queen"
      ? [`Close the queen of ${a.project}?`, `Ends ${a.who}'s session and any critics she started. Tickets keep going; opening the project starts a new queen.`]
      : [`Close the ${JOB(a.role)} on ${a.ticket}?`, `Ends ${a.who}'s session${a.role === "shepherd" ? " and the bots it started" : ""}. The ticket stays where it is; its card shows the bot isn't running.`];
    confirmClose(what[0], what[1], { name: "terminal.kill", args: { terminal: a.addr } });
  }

  // An agent from the sidebar or strip: a queen opens in her tab (with her panel), a bot's session on the dashboard.
  openAgent(a, side, cx) {
    if (a.role === "queen") return this.openQueen(a.project, cx, side?.projects?.find((p) => p.name === a.project)?.lead ?? a.addr, a.queen);
    this.focus(a.addr);
  }

  // The strip across the top: Board, then every agent running, by project, then the space's other tabs.
  strip(t, side) {
    const on = showing();
    const focusedTerm = focused()?.terminal;
    const live = side.agents ?? [];
    const botAddrs = new Set(live.map((a) => a.addr));
    const chip = (id, active, dot, label, sub, onClick, face = null, tip = null, onClose = null) => h_flex().id(id).h(28).px(face ? 6 : 10).pr(10).gap(7).flex_none().items_center().rounded(R.sm).cursor_pointer()
      .when(active, (el) => el.bg(O.muted).border(1).border_color(O.input))
      .when(!active, (el) => el.hover((s) => s.bg(O.hover)))
      .on_mouse_down("left", (_e, cx) => { cx.stop_propagation(); onClick(cx); cx.notify(); })
      .when(Boolean(tip), (el) => el.tooltip(tip))
      // A face with its status as a dot on the corner, or just the dot.
      .when(Boolean(face), (el) => el.child(div().size(20).flex_none().relative().child(face)
        .when(Boolean(dot), (f) => f.child(div().absolute().right(-2).bottom(-2).size(8).rounded_full().border(1).border_color(O.bg).bg(dot)))))
      .when(!face && Boolean(dot), (el) => el.child(ui.dot(dot, 7)))
      .child(div().flex_none().text_size(T.sm).font_medium().text_color(active ? O.fg : O.mutedFg).child(label))
      .when(Boolean(sub), (el) => el.child(div().flex_none().font_family(MONO).text_size(T.xs).text_color(O.passive).child(sub)))
      // ×: close it, after Herdr's confirm dialog.
      .when(Boolean(onClose), (el) => el.child(h_flex().id(`${id}-x`).size(16).flex_none().items_center().justify_center().rounded(R.sm)
        .text_size(T.sm).text_color(O.passive).cursor_pointer().hover((st) => st.bg(O.hover).text_color(O.fg)).tooltip("Close this session…")
        .on_mouse_down("left", (_e, cx) => { cx.stop_propagation(); onClose(); })
        .child("×")));
    const sep = () => div().w(1).h(18).mx(4).flex_none().bg(O.border);
    const groupLabel = (text) => div().flex_none().px(4).text_size(T.xs).text_color(O.passive).child(text);
    const dotOf = (a) => (a.status === "blocked" ? BOT_STATUS.blocked[1] : a.status === "error" ? BOT_STATUS.error[1] : a.role === "queen" ? HIVE.honey : a.status === "working" ? O.working : O.passive);
    const byProject = new Map();
    for (const a of live.filter((x) => x.role !== "shepherd")) {
      const k = a.project ?? "No project";
      if (!byProject.has(k)) byProject.set(k, []);
      byProject.get(k).push(a);
    }
    const tabs = (spaces().find((x) => x.active)?.tabs ?? []).filter((tb) => !tb.settled);
    const paneTerms = panes();
    const queenChats = new Set(Object.values(shared("pipeline.queenChats") ?? {}));
    const other = tabs.filter((tb) => !queenChats.has(tb.id) && !paneTerms.some((p) => p.tab === tb.id && p.terminal && botAddrs.has(p.terminal)));
    const items = [chip("s-board", on === "board", null, "Board", null, () => showBoard())];
    for (const [proj, list] of byProject) {
      items.push(sep(), groupLabel(proj.split(":")[0]));
      const shownTab = tabs.find((tb) => tb.active)?.id;
      for (const a of list) items.push(chip(`s-${a.key}`, on === "dash" && (focusedTerm === a.addr || (a.role === "queen" && shownTab === (shared("pipeline.queenChats") ?? {})[a.project])), dotOf(a), JOB(a.role), a.ticket, (cx) => this.openAgent(a, side, cx), this.face(a, 20), a.who, () => this.askClose(a)));
    }
    if (other.length) {
      items.push(sep(), groupLabel("Other"));
      for (const tb of other) items.push(chip(`s-tab-${tb.id}`, on === "dash" && tb.active, null, tb.name, null, () => { showDash(); run("tab.select", { id: tb.id }); }, null, null,
        () => confirmClose(`Close "${tb.name}"?`, "Closes this tab and ends the terminals in it.", { name: "tab.close", args: { id: tb.id, confirmed: true } })));
    }
    return h_flex().id("strip").size_full().items_center().gap(4).px(10).bg(O.bg).border_b(1).border_color(O.border).overflow_x_scrollbar()
      .font_family(SANS).text_color(O.fg).children(items);
  }

  // The queen floating bottom right: on a project page, that project's queen (Start her if she isn't
  // running); elsewhere, one button per running queen. A tap opens her thread in her tab.
  queenFab() {
    const view = this.currentView();
    const names = this.hiveNames().includes(view) ? [view]
      : this.hiveNames().filter((n) => this.queenState(this.plans[n]) !== "idle");
    if (!names.length) return [];
    const fab = (name, i) => {
      const plan = this.plans[name];
      const live = this.queenState(plan) !== "idle";
      const queen = plan?.queen;
      const waiting = Boolean(plan?.needs);
      return h_flex().id(`fab-${projectSlug(name)}`).h(48).pl(6).pr(16).gap(10).items_center().rounded_full().cursor_pointer()
        .bg(live ? HIVE.honey : O.card).border(1).border_color(live ? O.goldHover : O.input)
        .shadow_lg().hover((st) => st.bg(live ? O.goldHover : O.cardHover))
        .tooltip(live ? `Open ${queen ?? "the queen"}'s thread` : `Start ${queen ?? "a queen"} for ${name}`)
        .on_click((_e, cx) => { cx.stop_propagation(); live ? this.popQueen(name) : this.startQueen(name); cx.notify(); })
        .child(ui.dot(live ? O.goldSoft : O.muted, 36).flex().items_center().justify_center().relative()
          .child(queenIcon(queen, 26))
          .when(waiting, (el) => el.child(div().absolute().right(-1).top(-1).size(11).rounded_full().border(2).border_color(live ? HIVE.honey : O.card).bg(O.needs))))
        .child(v_flex()
          .child(div().text_size(T.base).font_semibold().text_color(live ? O.goldFg : O.fg).child(queen ?? "Queen"))
          .child(div().text_size(T.xs).text_color(live ? O.goldMutedFg : O.mutedFg).child(live ? (names.length > 1 ? name.split(":")[0] : waiting ? "has a question" : "Open thread") : "Start queen")));
    };
    return [v_flex().absolute().right(24).bottom(24).gap(10).items_end().children(names.map(fab))];
  }

  // Her chat as a small window over the bottom right (above this button): a header with her face,
  // Full screen and close, then Miguel's chat view on her session. Drag it anywhere; it reopens there.
  popQueen(name) {
    const plan = this.plans[name];
    if (!plan?.lead) return;
    const W = 440, H = 600, m = this.mainSize;
    const at = m ? { x: Math.max(0, SIDEBAR_W + m.width - W - 24), y: Math.max(0, STRIP_H + HEADER_H + m.height - H - 88) } : undefined;
    openOverlay({
      // frame "none": the window is drawn by its layout, a rounded card with a border and shadow.
      kind: "window", frame: "none", key: `queen-chat-${projectSlug(name)}`, width: W, height: H, ...(at ? { at } : {}),
      layout: { type: "column", radius: 16, border: { width: 1, color: "border" }, shadow: "lg", background: "background", padding: [0, 0], children: [
        { type: "block", size: { px: 44 }, content: { mod: "pipeline-board", props: { queenBar: { name, lead: plan.lead, queen: plan.queen ?? null } } } },
        { type: "block", size: { weight: 1 }, radius: 16, content: { mod: "claude-chat", props: { terminal: plan.lead } } },
      ] },
    });
  }

  // The popout's header: her face and name, Full screen (her tab, with her panel) and close.
  queenBar({ name, lead, queen }) {
    const btn = (id, label, onClick) => h_flex().id(id).h(26).px(9).items_center().rounded(R.sm).text_size(T.sm).font_medium().text_color(O.goldMutedFg)
      .cursor_pointer().hover((st) => st.bg(O.goldHover)).on_mouse_down("left", (_e, cx) => { cx.stop_propagation(); onClick(cx); }).child(label);
    return h_flex().size_full().px(10).gap(8).items_center().rounded_t(R.lg + 4).bg(HIVE.honey).font_family(SANS).text_color(O.goldFg)
      .child(ui.dot(O.goldSoft, 30).flex().items_center().justify_center().child(queenIcon(queen, 22)))
      .child(v_flex().flex_1().min_w(0)
        .child(div().text_size(T.base).font_semibold().child(queen ?? "Queen"))
        .child(div().truncate().text_size(T.xs).text_color(O.goldMutedFg).child(name)))
      .child(btn("qb-full", "⤢ Full screen", () => {
        closeOverlay(props().overlay);
        setShared("pipeline.openQueen", { name, lead, queen, at: Date.now() });
      }))
      .child(btn("qb-close", "✕", () => closeOverlay(props().overlay)));
  }

  // The space this board is in, with its avatar as Herdr's spaces list draws it (same colour).
  spaceMark() {
    const all = spaces();
    const w = all.find((x) => x.active) ?? all[0];
    const name = w?.name ?? "Hive";
    const color = (shared("space.colors") ?? {})[w?.id] ?? "ansi6";
    const fill = color.startsWith("#") ? color : SPACE_MARK[color] ?? SPACE_MARK.ansi6;
    return h_flex().gap(9).items_center().px(6).pt(2).pb(10).min_w(0)
      .child(h_flex().size(22).flex_none().rounded(R.sm).bg(fill).items_center().justify_center()
        .text_size(T.sm).font_bold().text_color("#ffffff").child([...name][0]?.toUpperCase() ?? "?"))
      .child(div().min_w(0).truncate().text_size(T.md).font_semibold().child(name));
  }

  // Which view is showing: a saved tab that no longer exists falls back to Needs you.
  currentView(names = null) {
    const v = this.tab;
    if (["inbox", "digest", "board", "bots", "unsorted"].includes(v) || (names ?? this.hiveNames()).includes(v)) return v;
    return "inbox";
  }

  // The top of each view: its title, a line under it, and controls on the right.
  viewHead(title, description, right = null, badge = null) {
    return h_flex().flex_none().gap(10).items_center().flex_wrap().px(20).py(12).border_b(1).border_color(O.border)
      .child(div().text_size(T.lg).font_semibold().child(title))
      .when(Boolean(badge), (el) => el.child(badge))
      .when(Boolean(description), (el) => el.child(div().text_size(T.base).text_color(O.mutedFg).child(description)))
      .child(div().flex_1())
      .when(Boolean(right), (el) => el.child(right));
  }

  columns(t, list, phases) {
    return h_flex().id("columns").flex_1().min_h(0).gap(12).px(20).pb(14).overflow_x_scrollbar()
      .children(COLUMNS.map((col) => this.column(t, col, phases.get(col) ?? col, this.sorted(list.filter((c) => c.phase === col)))));
  }

  sortControl() {
    return h_flex().gap(8).items_center().child(ui.label("Sort"))
      .child(ui.tabs("sort-tabs", [["recent", "Newest"], ["milestone", "Milestone"]], this.sortBy ?? "recent",
        (key, cx) => { this.sortBy = key; try { localStorage.setItem("sortBy", key); } catch {} cx.notify(); }, { size: "xs" }));
  }

  mainView(t, cards, mine, hiveNeeds, phases) {
    const view = this.currentView();
    if (view === "board") return v_flex().flex_1().min_h(0)
      .child(this.viewHead("Board", "Every ticket in flight, by stage", this.sortControl()))
      .child(this.columns(t, cards, phases));
    if (view === "unsorted") return v_flex().flex_1().min_h(0)
      .child(this.viewHead("No project", "Tickets that aren't in a Linear project", this.sortControl()))
      .child(this.columns(t, cards.filter((c) => !c.project), phases));
    if (view === "bots") return this.botsView(t);
    if (view === "digest") return this.digestView();
    if (this.hiveNames().includes(view)) return this.projectView(t, view, cards);
    // Needs you
    const count = mine.length + hiveNeeds.length;
    return v_flex().flex_1().min_h(0)
      .child(this.viewHead("Needs you", count ? "Everything waiting on you" : null))
      .child(v_flex().flex_1().min_h(0).px(20).py(16).gap(14).overflow_y_scrollbar()
        .child(count ? this.needsStrip(t, mine, hiveNeeds)
          : ui.emptyState("inbox-empty", "Nothing needs you", "Questions from bots and queens land here.")));
  }

  digestView() {
    if (this.digest?.at) { try { localStorage.setItem("digestSeen", this.digest.at); } catch {} }
    return v_flex().flex_1().min_h(0)
      .child(this.viewHead("Digest", `Made each morning at ${DIGEST_HOUR}:00 from the last 24 hours`))
      .child(v_flex().flex_1().min_h(0).px(20).py(16).gap(14).overflow_y_scrollbar()
        .children(this.digest ? this.digestCard(true) : [ui.emptyState("digest-none", "No digest yet", `The first one comes at ${DIGEST_HOUR}:00.`, ui.button("dg-make", this.digestBusy ? "Making…" : "Make one now", { variant: "default", onClick: this.digestBusy ? null : (cx) => this.readDigest(cx, true) }))]));
  }

  // This morning's digest: shipped, moved, stuck, waiting on you, and each queen's day. Hide hides it
  // until tomorrow's; Refresh makes it again now.
  digestCard(page = false) {
    const d = this.digest;
    let hidden = null;
    try { hidden = localStorage.getItem("digestHidden"); } catch {}
    if (!d || (!page && hidden === d.at)) return [];
    const row = (id, left, right, color) => h_flex().id(id).gap(10).items_center().min_h(24)
      .child(div().w(84).flex_none().font_family(MONO).text_size(T.xs).text_color(O.mutedFg).child(left))
      .child(div().flex_1().min_w(0).truncate().text_size(T.base).text_color(color ?? O.fg).child(right));
    const open = (id) => (_e, cx) => { const c = this.cards().find((x) => x.id === id); if (c) this.openTicket(c); };
    const sec = (key, title, rows) => (rows.length ? [v_flex().gap(2).child(ui.label(title)).children(rows)] : []);
    const when = new Date(d.at);
    return [ui.card("digest").p(16).gap(12)
      .child(h_flex().gap(8).items_center()
        .child(ui.cardTitle(when.toDateString() === new Date().toDateString() && when.getHours() < 12 ? "This morning" : "Digest"))
        .child(div().text_size(T.sm).text_color(O.mutedFg).child(`last ${d.hours}h · made ${when.toLocaleTimeString([], { hour: "numeric", minute: "2-digit" })}`))
        .child(div().flex_1())
        .child(ui.button("dg-refresh", this.digestBusy ? "Making…" : "Refresh", { variant: "ghost", size: "xs", onClick: this.digestBusy ? null : (cx) => this.readDigest(cx, true) }))
        .when(!page, (el) => el.child(ui.button("dg-hide", "Hide", { variant: "ghost", size: "xs", onClick: (cx) => { try { localStorage.setItem("digestHidden", d.at); } catch {} cx.notify(); } }))))
      .child(h_flex().gap(8)
        .child(ui.badge(`${d.shipped.length} shipped`, d.shipped.length ? "success" : "outline"))
        .child(ui.badge(`${d.moved.length} moved`, d.moved.length ? "info" : "outline"))
        .child(ui.badge(`${d.stuck.length} stuck`, d.stuck.length ? "warning" : "outline"))
        .child(ui.badge(`${d.needs.length} waiting on you`, d.needs.length ? "needs" : "outline")))
      .children(sec("sh", "SHIPPED", d.shipped.map((x) => row(`dg-s-${x.id}`, x.id, x.title, O.ready).cursor_pointer().on_click(open(x.id)))))
      .children(sec("mv", "MOVED", d.moved.map((x) => row(`dg-m-${x.id}`, x.id, `${x.from} → ${x.to}${x.steps > 1 ? `  (${x.steps} steps)` : ""}`).cursor_pointer().on_click(open(x.id)))))
      .children(sec("st", "STUCK", d.stuck.map((x) => row(`dg-k-${x.id}`, x.id, `${x.stage} for ${x.days} days · ${x.title}`, O.validating).cursor_pointer().on_click(open(x.id)))))
      .children(sec("q", "QUEENS", d.queens.map((q, i) => h_flex().id(`dg-q-${i}`).gap(10).items_start().min_h(24)
        .child(queenIcon(q.queen, 18))
        .child(v_flex().flex_1().min_w(0)
          .child(div().text_size(T.base).child(`${q.queen ?? "Queen"} · ${q.project}`))
          .child(div().text_size(T.sm).text_color(O.mutedFg).truncate().child(q.count ? `${q.count} things · last: ${q.did[q.did.length - 1]}` : `quiet · ${q.phase}`))))))];
  }

  // Every agent, by project: the same dashboard each project's Agents tab shows.
  botsView(t) {
    const cards = this.cards();
    return v_flex().flex_1().min_h(0)
      .child(this.viewHead("Agents", "Every queen, shepherd, builder and QA bot, by project and ticket"))
      .child(v_flex().flex_1().min_h(0).px(20).py(16).overflow_y_scrollbar().child(this.agentsDashboard(t, this.agentData(cards), cards, true)));
  }

  // A dashboard of agents: counts, then the queen(s), then each ticket with its bots by role.
  // Live ones open their session; ended ones stay listed, dimmed, so a ticket's whole crew shows.
  agentsDashboard(t, list, cards, byProject) {
    const stat = (a) => (!a.live ? ["ended", O.passive] : BOT_STATUS[a.status] ?? (a.status ? [a.status, O.mutedFg] : ["running", O.working]));
    const live = list.filter((a) => a.live);
    const count = (pred) => live.filter(pred).length;
    const tile = (id, n, label, color) => ui.card(id).flex_1().min_w(0).p(14).gap(2)
      .child(div().text_size(T.xl).font_semibold().text_color(n && color ? color : O.fg).child(String(n)))
      .child(div().text_size(T.sm).text_color(O.mutedFg).child(label));
    const head = (a) => (a.robot ? image(`mods/pipeline-board/robots/${slug(a.robot.replace(/ \d+$/, ""))}.svg`).w(20).h(20).flex_none()
      : a.role === "queen" ? queenIcon(a.queen, 20)
      : ui.dot(O.muted, 20));
    const botRow = (a, i) => {
      const [label, color] = stat(a);
      return h_flex().id(`ag-${a.key}`).gap(10).items_center().h(38).px(6).rounded(R.sm)
        .when(i > 0, (el) => el.border_t(1).border_color(O.border))
        .when(a.live, (el) => el.cursor_pointer().hover((st) => st.bg(O.hover)).on_click((_e, cx) => (a.role === "queen" ? this.openQueen(a.project, cx) : this.focus(a.addr))))
        .when(!a.live, (el) => el.opacity(0.55))
        .child(head(a))
        .child(div().w(90).flex_none().truncate().text_size(T.base).font_medium().child(JOB(a.role)))
        .child(div().w(120).flex_none().truncate().text_size(T.sm).text_color(O.mutedFg).child(a.who))
        .child(div().flex_1().min_w(0).truncate().text_size(T.sm).text_color(O.mutedFg).child(a.doing ?? ""))
        .child(h_flex().w(120).flex_none().gap(6).items_center().justify_end()
          .child(ui.dot(color, 7))
          .child(div().text_size(T.sm).text_color(color).child(label)));
    };
    const ticketCard = (id, bots) => {
      const c = cards.find((x) => x.id === id);
      const liveN = bots.filter((b) => b.live).length;
      return ui.card(`agt-${id}`).p(14).gap(4)
        .child(h_flex().gap(8).items_center().pb(6)
          .child(div().flex_none().font_family(MONO).text_size(T.xs).text_color(O.mutedFg).child(id))
          .child(div().flex_1().min_w(0).truncate().text_size(T.base).font_medium().id(`agt-open-${id}`).cursor_pointer()
            .on_click(() => c && this.openTicket(c)).child(c?.title ?? bots[0]?.title ?? ""))
          .when(Boolean(c), (el) => el.child(div().flex_none().text_size(T.sm).text_color(COLUMN_COLOR[c.phase] ?? O.mutedFg).child(c.label)))
          .child(ui.badge(liveN ? `${liveN} running` : "idle", liveN ? "success" : "outline")))
        .children(bots.map(botRow));
    };
    const section = (key, title, items) => {
      const queens = items.filter((a) => a.role === "queen");
      const byTicket = new Map();
      for (const a of items.filter((x) => x.ticket)) { if (!byTicket.has(a.ticket)) byTicket.set(a.ticket, []); byTicket.get(a.ticket).push(a); }
      // Tickets with a bot running first, then by number.
      const order = [...byTicket].sort(([a, xa], [b, xb]) => (xb.some((x) => x.live) - xa.some((x) => x.live)) || a.localeCompare(b, undefined, { numeric: true }));
      return v_flex().gap(10)
        .when(Boolean(title), (el) => el.child(h_flex().gap(8).items_center().pt(6)
          .child(div().text_size(T.md).font_semibold().child(title))
          .child(div().font_family(MONO).text_size(T.xs).text_color(O.mutedFg).child(`${items.filter((a) => a.live).length} running`))))
        .when(queens.length > 0, (el) => el.child(ui.card(`agq-${key}`).p(14).gap(4).child(ui.label("QUEEN")).children(queens.map(botRow))))
        .children(order.map(([id, bots]) => ticketCard(id, bots)));
    };
    const groups = new Map();
    for (const a of list) { const k = byProject ? a.project ?? "No project" : "_"; if (!groups.has(k)) groups.set(k, []); groups.get(k).push(a); }
    return v_flex().w_full().gap(14)
      .child(h_flex().gap(12)
        .child(tile("agt-run", live.length, "running", null))
        .child(tile("agt-work", count((a) => a.status === "working"), "working", O.working))
        .child(tile("agt-wait", count((a) => a.status === "blocked"), "waiting on you", BOT_STATUS.blocked[1]))
        .child(tile("agt-err", count((a) => a.status === "error"), "errored", BOT_STATUS.error[1])))
      .when(!list.length, (el) => el.child(ui.emptyState("agt-none", "No agents yet", "Bots show here once a ticket starts.")))
      .children([...groups].sort(([a], [b]) => (a === "No project") - (b === "No project")).map(([k, items]) => section(projectSlug(k), byProject ? k : null, items)));
  }

  // A project: Overview (track, in flight, milestones, queen), Graph, Tickets, Docs.
  projectView(t, name, cards) {
    const plan = this.plans[name];
    const state = this.queenState(plan);
    this.projTab ??= {};
    const tab = this.projTab[name] ?? "overview";
    const live = state !== "idle";
    const right = h_flex().gap(8).items_center()
      .child(ui.tabs(`ptabs-${projectSlug(name)}`, [["overview", "Overview"], ["agents", "Agents"], ["board", "Board"], ["graph", "Graph"], ["tickets", "Tickets"], ["prs", "PRs"], ["docs", "Docs"], ["queen", "Queen"]], tab,
        (v, cx) => { if (v === "queen" && live) { this.openQueen(name, cx); return; } this.projTab[name] = v; cx.notify(); }, { size: "xs" }))
      .child(live ? ui.button("p-open-queen", `Open ${plan?.queen ?? "queen"}`, { variant: "gold", onClick: (cx) => this.openQueen(name, cx), children: plan?.queen ? [queenIcon(plan.queen, 16)] : null })
        : ui.button("p-start-queen", `Start ${plan?.queen ?? "queen"}`, { variant: "gold", onClick: () => this.startQueen(name) }));
    const badge = ui.badge(state === "idle" ? "no queen" : `${plan?.queen ?? "queen"} ${state}`, state === "leading" ? "success" : state === "paused" ? "warning" : "outline");
    const head = this.viewHead(name, null, right, badge);
    if (!plan) return v_flex().flex_1().min_h(0).child(head).child(div().p(40).text_color(O.passive).child(this.planErrors[name] ?? "Reading the project…"));
    let body;
    if (tab === "board") {
      const phases = new Map((this.stages.phases ?? []).map((p) => [p.key, p.label]));
      const mine = cards.filter((c) => c.project === name);
      body = v_flex().flex_1().min_h(0)
        .child(h_flex().px(20).pt(12).pb(2).gap(10).items_center()
          .child(div().text_size(T.base).text_color(O.mutedFg).child(`${mine.filter((c) => c.phase !== "todo" && c.phase !== "shipped").length} in flight · ${mine.length} of your tickets in this project`))
          .child(div().flex_1()).child(this.sortControl()))
        .child(this.columns(t, mine, phases));
    } else if (tab === "queen") body = v_flex().flex_1().min_h(0).px(20).py(16).overflow_y_scrollbar()
      .child(v_flex().w_full().max_w(760).gap(14).children(this.queenPanel(t, name, plan, state)));
    else if (tab === "graph") body = this.graphPane(t, name, cards);
    else if (tab === "prs") body = this.prsPane(t, name, cards, this.renderCx);
    else if (tab === "agents") body = v_flex().flex_1().min_h(0).px(20).py(16).overflow_y_scrollbar()
      .child(this.agentsDashboard(t, this.agentData(cards).filter((a) => a.project === name), cards, false));
    else if (tab === "tickets") body = v_flex().flex_1().min_h(0).px(20).py(16).overflow_y_scrollbar().child(ui.card("ptickets").p(16).child(this.ticketsByMilestone(plan)));
    else if (tab === "docs") body = v_flex().flex_1().min_h(0).px(20).py(16).gap(12).overflow_y_scrollbar()
      .children([[0, "Idea"], [1, "PRD"], [2, "Tech plan"], [3, "Breakdown"]].map(([i]) => this.stepDetail(t, plan, i, { 1: plan.docs?.prd, 2: plan.docs?.tech, 3: plan.docs?.breakdown }, false)));
    else {
      const open = (plan.tickets ?? []).filter((x) => !x.done);
      const ledger = Object.fromEntries(this.tickets.map((x) => [x.id, x]));
      const stagePhase = Object.fromEntries(Object.entries(this.stages.stages ?? {}).map(([k, v]) => [k, v.phase]));
      const rows = open.map((x) => ({ x, phase: phaseOf(x, ledger, stagePhase, BY_LINEAR), led: ledger[x.id] }))
        .sort((a, b) => PHASE_RANK(b.phase) - PHASE_RANK(a.phase) || a.x.id.localeCompare(b.x.id, undefined, { numeric: true }));
      body = v_flex().flex_1().min_h(0).overflow_y_scrollbar()
        .child(this.lifecycle(t, plan))
        .child(h_flex().gap(14).items_start().px(20).py(16)
          .child(ui.card("pinflight").flex_1().min_w(0).p(16).gap(4).child(ui.label("IN FLIGHT AND NEXT"))
            .when(!rows.length, (el) => el.child(div().text_size(T.base).text_color(O.mutedFg).child("Nothing open.")))
            .children(rows.map(({ x, phase, led }, i) => h_flex().id(`pf-${x.id}`).gap(10).items_center().h(34).px(4).rounded(R.sm).cursor_pointer()
              .when(i > 0, (el) => el.border_t(1).border_color(O.border)).hover((s) => s.bg(O.hover))
              .on_click(() => this.openTicket(cards.find((c) => c.id === x.id) ?? { id: x.id, title: x.title, url: x.url, phase, prs: [], tracked: false }))
              .child(div().w(76).flex_none().font_family(MONO).text_size(T.xs).text_color(O.mutedFg).child(x.id))
              .child(div().flex_1().min_w(0).truncate().text_size(T.base).child(x.title))
              .when(Boolean(led?.needs), (el) => el.child(ui.badge("needs you", "needs")))
              .when((x.blockedBy ?? []).length > 0 && phase === "todo", (el) => el.child(ui.badge(`blocked by ${x.blockedBy.join(", ")}`, "outline")))
              .child(div().flex_none().text_size(T.sm).text_color(COLUMN_COLOR[phase] ?? O.mutedFg).child(led ? this.stages.stages?.[led.stage]?.label ?? led.stage : x.state)))))
          .child(v_flex().w(320).flex_none().gap(14)
            .child(ui.card("pms").p(16).gap(8).child(ui.label("MILESTONES"))
              .children((plan.milestones ?? []).filter((m) => /^M\d+/.test(m.name)).map((m) => h_flex().id(`pm-${projectSlug(m.name)}`).gap(10).items_center().text_size(T.sm).tooltip(m.name)
                .child(div().w(28).flex_none().font_medium().child(milestoneShort(m.name)))
                .child(div().flex_1().child(ui.progress(`pmp-${projectSlug(m.name)}`, 100 * m.done / Math.max(1, m.total), { color: m.done === m.total ? O.ready : HIVE.honey, h: 5 })))
                .child(div().w(36).flex_none().font_family(MONO).text_size(T.xs).text_color(O.mutedFg).child(`${m.done}/${m.total}`)))))
            .children(this.queenPanel(t, name, plan, state))));
    }
    return v_flex().flex_1().min_h(0).child(head).child(body);
  }

  // The queen in her own Herdr tab, as a chat: Miguel's claude-chat view on her session (bubbles, a
  // message box; her terminal keeps running underneath), with her panel split beside it. If her chat
  // tab is already open, switch to it. (Herdr's splits start even; drag the divider to make her wider.)
  openQueen(name, cx, lead = null, queen = null) {
    const plan = this.plans[name] ?? (lead ? { lead, queen } : null);
    if (!plan?.lead || this.queenState(plan) === "idle") return this.startQueen(name);
    showDash();
    const space = spaces().find((x) => x.active);
    const open = space?.tabs.find((tb) => tb.id === (shared("pipeline.queenChats") ?? {})[name]);
    if (open) return run("tab.select", { id: open.id });
    const title = `${plan.queen ?? queen ?? "Queen"} · ${name.split(":")[0]}`;
    this.queenTab = { name, title, before: new Set((space?.tabs ?? []).map((tb) => tb.id)), at: Date.now() };
    run("tab.new", { name: title, mod: "claude-chat", props: { terminal: plan.lead } });
    // tab.new finishes in the background: look again shortly to add the panel beside her.
    // Keep the tasks: GPUI cancels a timer whose Task is dropped.
    this.queenTimers = cx ? [100, 400, 900, 1600, 3000, 6000].map((ms) => cx.timer.after(ms, () => this.finishQueenTab())) : [];
  }

  // Once her chat tab exists, split her panel to the right of it and remember the tab.
  finishQueenTab() {
    const q = this.queenTab;
    if (!q) return;
    if (Date.now() - q.at > 15000) { this.queenTab = null; return; }
    const tab = (spaces().find((x) => x.active)?.tabs ?? []).find((tb) => !q.before.has(tb.id) && tb.name === q.title);
    const chat = tab && panes().find((p) => p.tab === tab.id);
    if (!chat) return;
    this.queenTab = null;
    run("pane.split", { pane: chat.pane, direction: "right", mod: "pipeline-board", props: { queen: q.name } });
    run("pane.focus", { pane: chat.pane });
    setShared("pipeline.queenChats", { ...(shared("pipeline.queenChats") ?? {}), [q.name]: tab.id });
  }

  // The project's pull requests: every PR its bots opened (the ledger), with GitHub's live state.
  // The project's PRs: what its bots recorded, and for tickets with none recorded (untracked, or
  // worked by hand), GitHub's PRs with the ticket ID in the title.
  prsOf(name, cards) {
    const rows = [];
    for (const c of cards.filter((x) => x.project === name)) {
      const own = c.raw?.prs ?? [];
      const found = own.length ? [] : this.prFound?.[c.id]?.urls ?? [];
      for (const pr of [...own, ...found.map((url) => ({ url, found: true }))]) rows.push({ c, pr, gh: this.prState?.[pr.url] });
    }
    return rows;
  }

  // gh search for each ticket here without recorded PRs: titles naming the ticket, in Chalkboard's orgs.
  findPrs(name, cards, cx) {
    this.prFound ??= {};
    const want = cards.filter((x) => x.project === name && !(x.raw?.prs ?? []).length && x.phase !== "todo")
      .filter((x) => !this.prFound[x.id] || Date.now() - this.prFound[x.id].at > 600000).map((x) => x.id);
    if (!want.length || this.prFinding) return;
    this.prFinding = true;
    cx.spawn(async (cx) => {
      for (const id of want) {
        const r = await exec("gh", ["search", "prs", id, "--match", "title", "--owner", "ChalkboardHQ", "--owner", "cb-libs", "--json", "url,title", "--limit", "20"], { timeout: 30000 });
        let urls = [];
        try { urls = JSON.parse(r.stdout).filter((x) => new RegExp(`\\b${id}\\b`).test(x.title)).map((x) => x.url); } catch {}
        this.prFound[id] = { urls, at: Date.now() };
      }
      this.prFinding = false;
      cx.notify();
    });
  }

  prsPane(t, name, cards, cx) {
    const rows = this.prsOf(name, cards);
    const stale = rows.filter((r) => !r.gh || Date.now() - r.gh.at > 120000).map((r) => r.pr.url);
    if (stale.length && !this.prLoading && cx) this.loadPrs(stale, cx);
    if (cx) this.findPrs(name, cards, cx);
    const order = { OPEN: 0, DRAFT: 1, MERGED: 2, CLOSED: 3 };
    const state = (r) => (r.gh?.isDraft && r.gh.state === "OPEN" ? "DRAFT" : r.gh?.state);
    rows.sort((a, b) => (order[state(a)] ?? 0) - (order[state(b)] ?? 0) || a.c.id.localeCompare(b.c.id, undefined, { numeric: true }));
    const tone = { OPEN: "success", DRAFT: "outline", MERGED: "info", CLOSED: "secondary" };
    const checks = (g) => {
      const runs = g?.statusCheckRollup ?? [];
      if (!runs.length) return null;
      const bad = runs.filter((x) => ["FAILURE", "ERROR", "TIMED_OUT", "CANCELLED"].includes(x.conclusion ?? x.state)).length;
      const wait = runs.filter((x) => !(x.conclusion ?? x.state) || ["PENDING", "IN_PROGRESS", "QUEUED"].includes(x.status ?? x.state)).length;
      return bad ? ["checks failing", O.blocked ?? O.failed] : wait ? ["checks running", O.mutedFg] : ["checks pass", O.ready];
    };
    const review = { APPROVED: "approved", CHANGES_REQUESTED: "changes asked", REVIEW_REQUIRED: "review needed" };
    const open = rows.filter((r) => state(r) === "OPEN").length;
    return v_flex().flex_1().min_h(0).px(20).py(16).overflow_y_scrollbar()
      .child(ui.card("pprs").p(16).gap(2)
        .child(h_flex().gap(8).items_center().pb(8).child(ui.label("PULL REQUESTS"))
          .child(div().font_family(MONO).text_size(T.xs).text_color(O.mutedFg).child(`${open} open · ${rows.length}`))
          .child(div().flex_1())
          .when(Boolean(this.prLoading || this.prFinding), (el) => el.child(div().text_size(T.sm).text_color(O.passive).child(this.prFinding ? "Searching GitHub for tickets without PRs…" : "Checking GitHub…"))))
        .when(!rows.length, (el) => el.child(div().text_size(T.base).text_color(O.mutedFg).child("No PRs yet. They show here once a bot opens one.")))
        .children(rows.map(({ c, pr, gh }, i) => {
          const ck = checks(gh);
          const repo = pr.url.split("/")[4];
          return h_flex().id(`pr-${i}`).gap(10).items_center().h(40).px(6).rounded(R.sm).cursor_pointer()
            .when(i > 0, (el) => el.border_t(1).border_color(O.border)).hover((s) => s.bg(O.hover))
            .on_click(() => this.openPr(c, pr))
            .child(div().w(84).flex_none().child(ui.badge(state({ gh }) ? state({ gh }).toLowerCase() : "…", tone[state({ gh })] ?? "outline")))
            .child(v_flex().flex_1().min_w(0)
              .child(div().truncate().text_size(T.base).child(gh?.title ?? c.title))
              .child(div().truncate().font_family(MONO).text_size(T.xs).text_color(O.mutedFg)
                .child([c.id, pr.found ? "found on GitHub" : null, `${repo} ${prLabel(pr.url)}`, `→ ${gh?.baseRefName ?? pr.base ?? "?"}`, gh ? `+${gh.additions} −${gh.deletions}` : null].filter(Boolean).join(" · "))))
            .when(Boolean(gh && review[gh.reviewDecision] && gh.state === "OPEN"), (el) => el.child(div().flex_none().text_size(T.sm).text_color(gh.reviewDecision === "APPROVED" ? O.ready : O.mutedFg).child(review[gh.reviewDecision])))
            .when(Boolean(ck && gh?.state === "OPEN"), (el) => el.child(div().flex_none().text_size(T.sm).text_color(ck[1]).child(ck[0])));
        })));
  }

  // GitHub's state for these PRs, a few at a time (gh pr view per PR).
  loadPrs(urls, cx) {
    this.prLoading = true;
    this.prState ??= {};
    const fields = "state,isDraft,title,reviewDecision,statusCheckRollup,additions,deletions,baseRefName,mergedAt";
    cx.spawn(async (cx) => {
      for (let i = 0; i < urls.length; i += 4) {
        await Promise.all(urls.slice(i, i + 4).map(async (url) => {
          const r = await exec("gh", ["pr", "view", url, "--json", fields], { timeout: 30000 });
          try { this.prState[url] = { ...JSON.parse(r.stdout), at: Date.now() }; }
          catch { this.prState[url] = { state: null, title: null, at: Date.now(), error: (r.stderr || "").trim() }; }
        }));
      }
      this.prLoading = false;
      cx.notify();
    });
  }

  // A PR in the ticket window's diff view (no action: merges and releases stay on the ticket).
  openPr(c, pr) {
    openOverlay({
      kind: "window", key: `pr-${pr.url}`, width: 0.9, height: 0.9,
      layout: { type: "column", children: [
        { type: "block", size: { px: 30 }, content: { mod: "pr-review", props: { bar: true } } },
        { type: "block", size: { weight: 1 }, content: { mod: "pr-review", props: { ticket: c.id, pr: pr.url, terminal: c.raw?.agents?.builder, action: null } } },
      ] },
    });
  }

  // Tickets grouped by milestone, each with its state; click opens it.
  ticketsByMilestone(plan) {
    const byMs = new Map();
    for (const x of plan.tickets ?? []) { const k = x.milestone ?? "No milestone"; if (!byMs.has(k)) byMs.set(k, []); byMs.get(k).push(x); }
    return v_flex().gap(14).children([...byMs].map(([ms, xs]) => v_flex().gap(2)
      .child(h_flex().gap(8).items_center().pb(4).child(div().text_size(T.base).font_semibold().child(ms))
        .child(div().font_family(MONO).text_size(T.xs).text_color(O.mutedFg).child(`${xs.filter((x) => x.done).length}/${xs.length}`)))
      .children(xs.map((x) => h_flex().id(`tm-${x.id}`).gap(8).items_center().h(28).px(6).rounded(R.sm).cursor_pointer().hover((st) => st.bg(O.hover))
        .on_click((_e, cx) => { cx.stop_propagation(); setShared("pipeline.openTicket", { id: x.id }); })
        .child(ui.dot(x.done ? O.ready : (x.blockedBy ?? []).length ? O.needs : x.type === "started" ? O.working : O.passive, 7))
        .child(div().w(80).flex_none().font_family(MONO).text_size(T.xs).text_color(O.mutedFg).child(x.id))
        .child(div().flex_1().min_w(0).truncate().text_size(T.base).text_color(x.done ? O.mutedFg : O.fg).child(x.title))
        .child(div().flex_none().text_size(T.sm).text_color(O.passive).child(x.mine ? x.state : `${x.state} · teammate`))))));
  }

  // Board order: as the ledger and Linear give them, or grouped by milestone (M0 first, then project).
  sorted(list) {
    if (this.sortBy !== "milestone") return list;
    const rank = (c) => { const m = /^M(\d+)\b/.exec(c.milestone ?? ""); return m ? Number(m[1]) : c.milestone ? 900 : 999; };
    return [...list].sort((a, b) => rank(a) - rank(b) || (a.project ?? "~").localeCompare(b.project ?? "~") || a.id.localeCompare(b.id, undefined, { numeric: true }));
  }

  // ── Hives ─────────────────────────────────────────────────────────────────
  // Each project's plan from `pipe project` (the same one its queen acts on).
  refreshPlans(cx) {
    cx.spawn(async (cx) => {
      const r = await exec(PIPE, ["hive", "ls"]).catch(() => ({ code: 1 }));
      if (r.code === 0) { try { this.hives = JSON.parse(r.stdout); } catch {} }
      for (const name of this.hiveNames()) this.refreshPlan(name, cx);
      this.wakeQueens();
      cx.notify();
    });
  }

  // Queens end their turn when nothing is running under them; every 10 minutes the board wakes the
  // idle ones for their round. (Dylan's answers and shepherds' news wake them at once anyway.)
  wakeQueens() {
    if (!this.owner) return;
    const status = new Map([...terminals().map((k) => [k.address, k.status]), ...agents().map((a) => [a.address, a.status])]);
    const live = new Set(terminals().filter((x) => x.state === "live").map((x) => x.address));
    this.woke ??= {};
    for (const plan of Object.values(this.plans)) {
      const lead = plan?.lead;
      if (!lead || !live.has(lead) || ["working", "blocked"].includes(status.get(lead))) continue;
      if (Date.now() - (this.woke[lead] ?? 0) < QUEEN_TICK_MS) continue;
      this.woke[lead] = Date.now();
      exec("hc", ["send", lead, "Board check-in: run your round."]);
    }
  }

  // Projects with Linear tickets of Dylan's, then hives still being planned (no tickets yet).
  hiveNames() {
    const linear = projectsOf(this.linear?.issues);
    const planned = (this.hives ?? []).filter((h) => h.phase && h.phase !== "done" && !linear.includes(h.linear ?? h.project)).map((h) => h.project);
    return [...linear, ...planned.filter((n) => !linear.includes(n))];
  }

  refreshPlan(name, cx) {
    {
      cx.spawn(async (cx) => {
        const r = await exec(PIPE, ["project", name]).catch((e) => ({ code: 1, stderr: String(e) }));
        if (r.code === 0) {
          try { this.plans[name] = JSON.parse(r.stdout); delete this.planErrors[name]; } catch { this.planErrors[name] = "unreadable plan"; }
        } else this.planErrors[name] = (r.stderr || "pipe project failed").trim().split("\n")[0];
        if (this.tab === name) this.ensureQueen(name);
        cx.notify();
      });
    }
  }

  pickTab(id) {
    this.tab = id;
    try { localStorage.setItem("tab", id); } catch {}
    setShared("pipeline.view", id);
    showBoard();
    if (!props()?.part || props().part === "main") this.ensureQueen(id);
  }

  queenState(plan) {
    const live = new Set(terminals().filter((x) => x.state === "live").map((x) => x.address));
    if (!plan?.lead || !live.has(plan.lead)) return "idle";
    return plan.paused ? "paused" : "leading";
  }

  // A project's queen is always open: opening its hive starts one if none is running. She runs
  // in the background (no tab steals focus); Open session brings her up.
  ensureQueen(name) {
    if (!this.owner) return;
    const plan = this.plans[name];
    if (!plan || this.queenStarted.has(name) || this.queenState(plan) !== "idle") return;
    this.startQueen(name);
  }

  startQueen(name) {
    this.queenStarted.add(name);
    const shell = ["zsh", "-lic", 'exec "$@"', "zsh"];
    exec("hc", ["run", "--bg", "--json", "--outlive-parent", "--name", `queen-${projectSlug(name)}`.slice(0, 32).replace(/-+$/, ""), "--cwd", WORK, ...shell, ...BOT, `/project-lead "${name}"`])
      .then((r) => { if (r.code !== 0) { this.queenStarted.delete(name); this.planErrors[name] = `Queen didn't start: ${(r.stderr || r.stdout || "hc run failed").trim().split("\n")[0]}`; } });
  }

  tabsRow(t, cards) {
    const names = this.hiveNames();
    const needs = (id) => Boolean(this.plans[id]?.needs) || cards.some((c) => c.you && (id === "unsorted" ? !c.project : c.project === id));
    const items = [["apiary", "My projects"], ...names.map((n) => [n, n]), ["unsorted", "No project"]]
      .map(([id, text]) => [id, text, { dot: needs(id) ? O.needs : null }]);
    const current = ["apiary", "unsorted", ...names].includes(this.tab) ? this.tab : "apiary";
    return h_flex().px(16).pt(12).pb(2).gap(10).flex_wrap().flex_none().items_center()
      .child(ui.tabs("project-tabs", items, current, (id, cx) => { this.pickTab(id); cx.notify(); }));
  }

  robotOf(t) {
    const r = t?.robots ?? {};
    return r.builder ?? r.qa ?? r.release ?? r.shepherd ?? null;
  }

  // The cells of a project's hive, in the plan's order (earliest milestone first).
  projectCells(name, cards, withDone = false) {
    const plan = this.plans[name];
    if (!plan) return null;
    const ledger = Object.fromEntries(this.tickets.map((x) => [x.id, x]));
    const stagePhase = Object.fromEntries(Object.entries(this.stages.stages ?? {}).map(([k, v]) => [k, v.phase]));
    const byId = new Map(cards.map((c) => [c.id, c]));
    // Open tickets only: finished ones are counted (capped) but would bury the live work.
    return plan.tickets.filter((x) => withDone || !x.done).map((x) => ({
      id: x.id, title: x.title, url: x.url, milestone: x.milestone, blockedBy: x.blockedBy ?? [], mate: !x.mine, done: x.done,
      status: byId.get(x.id)?.label ?? (ledger[x.id] ? this.stages.stages?.[ledger[x.id].stage]?.label : null) ?? x.state,
      phase: phaseOf(x, ledger, stagePhase, BY_LINEAR), robot: this.robotOf(ledger[x.id]), needs: Boolean(ledger[x.id]?.needs), card: byId.get(x.id),
    }));
  }

  unsortedCells(cards) {
    return cards.filter((c) => !c.project && c.phase !== "shipped").map((c) => ({
      id: c.id, title: c.title, url: c.url, milestone: null, blockedBy: [], mate: false,
      phase: c.phase, robot: this.robotOf(c.raw), needs: c.you, card: c, status: c.label ?? c.linearStatus,
    }));
  }

  // A hive: the queen in the middle, each ticket a cell spiralling out. size = a cell's height.
  hive(t, cells, queen, size) {
    const L = layout(cells.length, size);
    const big = size >= 50;
    const full = (path, color, op = 1) => svg(path).absolute().left(0).top(0).w(L.w).h(L.h).text_color(color).opacity(op);
    const cell = (c, pos) => {
      const blocked = c.blockedBy.length > 0;
      const fill = c.mate ? null : fillAsset(c.phase);
      const capped = c.phase === "shipped";
      const ink = capped ? O.goldFg : c.mate ? O.mutedFg : O.fg;
      const sub = c.mate ? "teammate" : blocked ? "blocked" : capped ? "capped" : milestoneShort(c.milestone);
      return div().id(`cell-${c.id}`).absolute().left(pos.x).top(pos.y).w(L.w).h(L.h)
        .when(big, (el) => el.cursor_pointer()
          .tooltip(`${c.id} · ${c.title}${blocked ? ` · blocked by ${c.blockedBy.join(", ")}` : ""}`)
          .on_click((_e, cx) => { cx.stop_propagation(); this.openTicket(c.card ?? { id: c.id, title: c.title, url: c.url, phase: c.phase, prs: [], tracked: false }); }))
        .when(!c.mate, (el) => el.child(full("mods/pipeline-board/hive/hex.svg", HIVE.comb, blocked ? 0.55 : 1)))
        .when(Boolean(fill), (el) => el.child(full(`mods/pipeline-board/hive/${fill}.svg`, capped ? HIVE.honey : HIVE.honeyDeep, capped ? 1 : 0.6)))
        .child(full(`mods/pipeline-board/hive/${c.mate ? "rim-dashed" : "rim"}.svg`, c.needs ? O.needs : c.mate ? O.passive : COLUMN_COLOR[c.phase] ?? O.passive))
        .when(big, (el) => el.child(v_flex().absolute().left(0).top(0).w(L.w).h(L.h).items_center().justify_center().gap(2)
          .child(div().font_family(MONO).text_size(Math.round(size / 5.5)).font_medium().text_color(ink).child(c.id.replace(/^[A-Z]+-/, "")))
          .child(c.robot
            ? image(`mods/pipeline-board/robots/${slug(c.robot.replace(/ \d+$/, ""))}.svg`).w(18).h(18)
            : div().text_size(T.xs).text_color(capped ? O.goldFg : blocked ? O.passive : O.mutedFg).child(sub))))
        .when(big && blocked, (el) => el.child(svg("mods/pipeline-board/hive/lock.svg").absolute().left(Math.round(L.w * 0.66)).top(Math.round(L.h * 0.17)).size(11).text_color(O.mutedFg)))
        .when(c.needs, (el) => el.child(div().absolute().left(Math.round(L.w * 0.64)).top(Math.round(L.h * 0.1)).size(big ? 13 : 7).rounded_full().bg(O.needs)));
    };
    const q = queen ?? { state: "none" };
    const qcol = q.state === "leading" ? HIVE.honeyDeep : q.state === "paused" ? O.muted : O.card;
    const queenEl = div().id("queen").absolute().left(L.queen.x).top(L.queen.y).w(L.w).h(L.h)
      .child(full("mods/pipeline-board/hive/hex.svg", qcol))
      .child(full("mods/pipeline-board/hive/rim.svg", q.state === "leading" ? HIVE.wax : O.passive))
      .when(q.state !== "none", (el) => el.child(v_flex().absolute().left(0).top(0).w(L.w).h(L.h).items_center().justify_center().gap(1)
        .child(svg("mods/pipeline-board/hive/crown.svg").size(big ? 20 : 11).text_color(q.state === "leading" ? O.goldFg : O.mutedFg))
        .when(big, (el) => el.child(div().text_size(T.xs).font_semibold().text_color(q.state === "leading" ? O.goldFg : O.mutedFg).child(q.state === "leading" ? "Queen" : q.state)))));
    return div().relative().w(L.width).h(L.height).flex_none().child(queenEl).children(cells.map((c, i) => cell(c, L.cells[i])));
  }

  queenLine(plan, state) {
    if (!plan) return "Reading the project…";
    if (plan.phase && plan.phase !== "building" && plan.phase !== "done") {
      return `${state === "idle" ? "No queen running" : state === "paused" ? "Paused" : "Leading"} · ${PHASE_LABEL[plan.phase] ?? plan.phase}`;
    }
    const parts = [`${plan.active.length} in flight`];
    if (plan.next) parts.push(`next ${plan.next.id}`);
    if (plan.blocked.length) parts.push(`${plan.blocked.length} blocked`);
    if (plan.stuck.length) parts.push(`${plan.stuck.length} stuck`);
    return `${state === "idle" ? "No queen running" : state === "paused" ? "Paused" : "Leading"} · ${parts.join(" · ")}`;
  }

  // All hives side by side; click one to open it.
  apiary(t, cards, phases) {
    const names = this.hiveNames();
    // A step strip like the project tab's track, small: green done, honey now, grey later.
    const steps = (plan) => {
      const at = plan.phase === "done" ? STEPS.length : STEP_OF[plan.phase ?? "building"] ?? 5;
      const total = (plan.tickets ?? []).length, capped = (plan.tickets ?? []).filter((x) => x.done).length;
      return h_flex().w_full().gap(3).children(STEPS.map((label, i) => div().id(`ms-${i}`).flex_1().tooltip(label)
        .child(ui.progress(`msb-${i}`, i < at ? 100 : i === at ? (i === 5 && total ? 100 * capped / total : 50) : 0, { color: i < at ? O.ready : HIVE.honey, h: 5 }))));
    };
    const stat = (n, label, color) => h_flex().gap(4).items_baseline()
      .child(div().text_size(T.lg).font_semibold().text_color(n ? color ?? O.fg : O.passive).child(String(n)))
      .child(div().text_size(T.xs).text_color(O.mutedFg).child(label));
    const card = (name) => {
      const plan = this.plans[name];
      const state = this.queenState(plan);
      const open = plan ? plan.tickets.filter((x) => !x.done) : [];
      const needs = open.filter((x) => this.tickets.find((k) => k.id === x.id)?.needs).length + (plan?.needs ? 1 : 0);
      return ui.card(`proj-${projectSlug(name)}`).w(340).h(PROJECT_CARD_H).flex_none().gap(12).p(18).overflow_hidden()
        .when(needs > 0, (el) => el.border_color(O.needs + "66")).cursor_pointer().hover((s) => s.bg(O.cardHover))
        .on_click((_e, cx) => { this.pickTab(name); cx.notify(); })
        .child(h_flex().gap(8).items_start()
          .child(div().flex_1().min_w(0).truncate().text_size(T.md).font_semibold().child(name))
          .child(ui.badge(state === "idle" ? "no queen" : `queen ${state}`, state === "leading" ? "success" : state === "paused" ? "warning" : "outline")))
        .child(plan ? steps(plan) : div().h(5))
        .child(div().h(34).flex_none().overflow_hidden().text_size(T.sm).text_color(O.mutedFg).line_height(1.4).child(plan
          ? (plan.phase && plan.phase !== "building" && plan.phase !== "done" ? PHASE_LABEL[plan.phase] ?? plan.phase
            : plan.phase === "done" ? "Done" : plan.next ? `Next: ${plan.next.id} ${plan.next.title}` : "Nothing startable right now")
          : this.planErrors[name] ?? "Reading the project…"))
        .when(Boolean(plan) && (plan.tickets ?? []).length > 0, (el) => el.child(h_flex().gap(16)
          .child(stat((plan.active ?? []).length, "in flight", O.working))
          .child(stat((plan.blocked ?? []).length, "blocked"))
          .child(stat(needs, "need you", O.needs))
          .child(div().flex_1())
          .child(div().text_size(T.xs).font_family(MONO).text_color(O.passive).child(`${plan.tickets.length - open.length}/${plan.tickets.length} done`))))
        .when(Boolean(plan) && (plan.milestones ?? []).length > 0, (el) => el.child(v_flex().gap(5).children(plan.milestones.filter((m) => /^M\d+/.test(m.name)).slice(0, 5).map((m) =>
          h_flex().id(`pm-${projectSlug(name)}-${projectSlug(m.name)}`).gap(8).items_center().text_size(T.xs)
            .child(div().w(26).flex_none().font_medium().child(milestoneShort(m.name)))
            .child(div().flex_1().child(ui.progress(`pmb-${projectSlug(m.name)}`, 100 * m.done / Math.max(1, m.total), { color: m.done === m.total ? O.ready : HIVE.honey, h: 4 })))
            .child(div().w(34).flex_none().font_family(MONO).text_size(T.xs).text_color(O.mutedFg).child(`${m.done}/${m.total}`))))));
    };
    const loose = this.unsortedCells(cards);
    const sectionHead = (title, description, right) => h_flex().gap(10).items_end().pt(4)
      .child(v_flex().gap(2).child(div().text_size(T.lg).font_semibold().child(title)).child(ui.cardDescription(description)))
      .child(div().flex_1()).when(Boolean(right), (el) => el.child(right));
    const board = v_flex().gap(10)
      .child(sectionHead("Board", "Every ticket you have in flight, by stage, across all projects.", h_flex().gap(8).items_center()
        .child(ui.label("Sort"))
        .child(ui.tabs("sort-tabs", [["recent", "Newest"], ["milestone", "Milestone"]], this.sortBy ?? "recent",
          (key, cx) => { this.sortBy = key; try { localStorage.setItem("sortBy", key); } catch {} cx.notify(); }, { size: "xs" }))))
      .child(h_flex().id("columns").h(BOARD_H).flex_none().gap(12).overflow_x_scrollbar()
        .children(COLUMNS.map((col) => this.column(t, col, phases.get(col) ?? col, this.sorted(cards.filter((c) => c.phase === col))))));
    return v_flex().id("projects").flex_1().min_h(0).gap(14).px(16).py(14).overflow_y_scrollbar()
      .child(sectionHead("My projects", "Each project with its queen, where it is, and what's next.", null))
      .child(h_flex().flex_wrap().items_start().gap(12)
        .children(names.map(card))
        .child(v_flex().id("new-project").w(340).h(PROJECT_CARD_H).flex_none().items_center().justify_center().gap(6).rounded(R.lg)
          .border(1).border_color(O.input).border_dashed().cursor_pointer().hover((s) => s.bg(O.card))
          .on_click(() => openOverlay({ mod: "pipeline-board", kind: "dialog", width: 560, height: 440, props: { newHive: true } }))
          .child(div().text_size(T.xl).text_color(HIVE.honey).child("+"))
          .child(div().text_size(T.base).font_semibold().child("New project"))
          .child(div().text_size(T.sm).text_color(O.mutedFg).child("An idea → PRD → tech plan → tickets → build"))))
      .when(loose.length > 0, (el) => el.child(h_flex().id("loose").gap(8).items_center().px(14).h(38).rounded(R.md).border(1).border_color(O.border)
        .cursor_pointer().hover((s) => s.bg(O.card)).on_click((_e, cx) => { this.pickTab("unsorted"); cx.notify(); })
        .child(div().text_size(T.base).font_medium().child(`${loose.length} ticket${loose.length === 1 ? "" : "s"} in no project`))
        .when(loose.some((c) => c.needs), (el) => el.child(div().text_size(T.sm).text_color(O.needs).child(`${loose.filter((c) => c.needs).length} need you`)))
        .child(div().flex_1()).child(div().text_size(T.sm).text_color(O.mutedFg).child("Open →"))))
      .child(ui.separator())
      .child(board);
  }

  // One hive, big, with the queen's panel beside it.
  // The project's dependency graph, with the Open work / Include shipped switch and a legend.
  graphPane(t, name, cards) {
    const plan = name ? this.plans[name] : null;
    const cells = name ? this.projectCells(name, cards) : this.unsortedCells(cards);
    const key = name ?? "unsorted";
    const withDone = Boolean(this.showDone?.[key]);
    const shown = name ? this.projectCells(name, cards, withDone) : cells;
    return v_flex().flex_1().min_w(0).min_h(0).gap(10).px(16).py(12).overflow_y_scrollbar()
      .child(h_flex().gap(10).items_center().flex_wrap()
        .child(ui.tabs(`show-${projectSlug(key)}`, [[false, "Open work"], [true, "Include shipped"]], withDone,
          (v, cx) => { this.showDone ??= {}; this.showDone[key] = v; cx.notify(); }, { size: "xs" }))
        .child(div().flex_1())
        .children([["todo", "Not started"], ["build", "Build"], ["alpha", "Alpha"], ["beta", "Beta"], ["ready", "Ready / shipped"]].map(([k, l]) =>
          h_flex().id(`key-${k}`).gap(5).items_center().text_size(T.xs).text_color(O.mutedFg).child(div().size(9).rounded(R.xs).bg(COLUMN_COLOR[k])).child(l)))
        .child(h_flex().gap(5).items_center().text_size(T.xs).text_color(O.mutedFg).child(div().size(9).rounded(R.xs).bg(O.needs)).child("Needs you")))
      .child(shown ? this.graph(t, key, shown, plan) : div().p(40).text_color(O.passive).child(this.planErrors[name] ?? "Reading the project…"))
      .when(Boolean(shown) && Boolean(this.graphSel?.[key]), (el) => el.child(this.graphDetail(t, key, shown)));
  }

  // The queen: who she is, Start/Open/Pause, what's next, what's stuck, what she's done.
  queenPanel(t, name, plan, state, beside = false) {
    const live = state !== "idle";
    const sec = (id, title, body) => ui.card(id).p(14).gap(8).child(ui.label(title)).child(body);
    const parts = [];
    parts.push(ui.card("queen-card").p(16).gap(10)
      .child(h_flex().gap(8).items_center()
        .child(div().size(36).flex_none().rounded(R.md).bg(state === "leading" ? HIVE.honey + "2b" : O.muted).flex().items_center().justify_center()
          .child(queenIcon(plan?.queen, 28)))
        .child(v_flex().flex_1().min_w(0).gap(2).child(ui.cardTitle(plan?.queen ? `Queen ${plan.queen}` : "Queen")).child(div().truncate().text_size(T.sm).text_color(O.mutedFg).child(name))))
      .child(ui.cardDescription(this.queenLine(plan, state)))
      .when(Boolean(this.planErrors[name]), (el) => el.child(div().text_size(T.sm).text_color(O.failed).child(this.planErrors[name])))
      .child(h_flex().gap(6).flex_wrap()
        .when(!live, (el) => el.child(ui.button("q-start", "Start queen", { variant: "default", onClick: () => this.startQueen(name) })))
        .when(live && !beside, (el) => el.child(ui.button("q-open", "Open session", { variant: "secondary", onClick: (cx) => this.openQueen(name, cx) })))
        .when(state === "leading", (el) => el.child(ui.button("q-pause", "Pause", { variant: "outline", onClick: (cx) => this.setPaused(name, true, cx) })))
        .when(state === "paused", (el) => el.child(ui.button("q-resume", "Resume", { variant: "outline", onClick: (cx) => this.setPaused(name, false, cx) })))));
    if (plan?.next) parts.push(sec("q-next", "NEXT UP", v_flex().gap(4)
      .child(div().text_size(T.base).line_height(1.4).child(`${plan.next.id} ${plan.next.title}`))
      .when(plan.next.unblocks.length > 0, (el) => el.child(h_flex().gap(4).flex_wrap().child(div().text_size(T.sm).text_color(O.mutedFg).child("unblocks"))
        .children(plan.next.unblocks.map((u) => ui.badge(u, "outline")))))));
    if ((plan?.stuck ?? []).length) parts.push(sec("q-stuck", "STUCK", v_flex().gap(4)
      .children(plan.stuck.map((x) => h_flex().id(`st-${x.id}`).gap(6).items_center().text_size(T.sm)
        .child(ui.badge(`${x.days}d`, "needs")).child(div().font_family(MONO).text_size(T.xs).child(x.id)).child(div().truncate().text_color(O.mutedFg).child(x.stage))))));
    parts.push(sec("q-log", "WHAT SHE'S DONE", v_flex().gap(8)
      .children([...(plan?.log ?? [])].reverse().slice(0, 12).map((x, i) => h_flex().id(`log-${i}`).gap(8).items_start().text_size(T.sm)
        .child(div().flex_1().min_w(0).line_height(1.45).child(x.text)).child(div().flex_none().font_family(MONO).text_size(T.xs).text_color(O.passive).child(ago(x.at)))))
      .when(!(plan?.log ?? []).length, (el) => el.child(div().text_size(T.sm).text_color(O.passive).child("Nothing yet.")))));
    return parts;
  }

  // The project as a graph: milestone lanes down the page, each ticket right of what it waits on,
  // elbow lines between them. Clicking a card lights up its whole chain.
  graph(t, key, cells, plan) {
    const items = cells.map((c) => ({ id: c.id, milestone: c.milestone, by: c.blockedBy }));
    const G = layoutGraph(items);
    const sel = this.graphSel?.[key];
    const { up, down } = sel ? chain(items, sel) : { up: new Set(), down: new Set() };
    const lit = (id) => !sel || id === sel || up.has(id) || down.has(id);
    const hotEdge = (e) => sel && lit(e.from) && lit(e.to);
    const msOf = new Map((plan?.milestones ?? []).map((m) => [m.name, m]));
    const box = div().id(`graph-${projectSlug(key)}`).relative().w(G.width).h(G.height).flex_none();
    const lanes = G.lanes.map((l, i) => {
      const m = msOf.get(l.name);
      return div().id(`lane-${i}`).absolute().left(0).top(l.top).w(G.width).h(l.h).when(i > 0, (el) => el.border_t(1).border_color(O.border))
        .child(v_flex().absolute().left(14).top(10).w(150).gap(4)
          .child(div().text_size(T.base).font_semibold().child(l.name ? milestoneShort(l.name) : "No milestone"))
          .when(Boolean(l.name) && milestoneShort(l.name) !== l.name, (el) => el.child(div().text_size(T.xs).text_color(O.mutedFg).child(l.name.replace(/^M\d+:\s*/, ""))))
          .when(Boolean(m), (el) => el
            .child(div().w(110).child(ui.progress(`lane-bar-${i}`, 100 * m.done / Math.max(1, m.total), { color: m.done === m.total ? O.ready : HIVE.honey, h: 4 })))
            .child(div().text_size(T.xs).text_color(O.mutedFg).child(`${m.done}/${m.total} done`))));
    });
    const heads = G.heads.map((h) => div().absolute().left(h.x).top(12).text_size(T.xs).text_color(O.passive)
      .child(h.col === 0 ? "NOT WAITING ON ANYTHING" : `WAITS ON ${h.col} STEP${h.col > 1 ? "S" : ""}`));
    const edges = G.edges.flatMap((e, i) => e.segs.map((sg, j) => div().absolute().left(sg.x).top(sg.y).w(sg.w).h(sg.h)
      .bg(hotEdge(e) ? HIVE.honey : O.borderStrong)));
    const cardsEl = cells.map((c) => {
      const p = G.cards[c.id];
      const color = c.needs ? O.needs : c.mate ? O.passive : COLUMN_COLOR[c.phase] ?? O.passive;
      const warn = !c.done && (c.blockedBy ?? []).length > 0 && c.phase !== "todo";
      return v_flex().id(`gc-${c.id}`).absolute().left(p.x).top(p.y).w(CARD.w).h(CARD.h).rounded(R.lg).overflow_hidden()
        .bg(sel === c.id ? O.cardHover : O.card).border(1).border_color(sel === c.id ? O.borderStrong : O.border)
        .opacity(lit(c.id) ? 1 : 0.35)
        .cursor_pointer().hover((st) => st.bg(O.cardHover))
        .on_click((_e, cx) => { this.graphSel ??= {}; this.graphSel[key] = this.graphSel[key] === c.id ? null : c.id; cx.notify(); })
        .child(div().absolute().left(0).top(0).w(4).h(CARD.h).bg(color))
        .child(v_flex().pl(13).pr(10).py(8).gap(3).h_full()
          .child(h_flex().gap(6).items_center().font_family(MONO).text_size(T.xs).text_color(O.mutedFg)
            .child(c.id).child(div().flex_1())
            .when(c.needs, (el) => el.child(ui.badge("needs you", "needs")))
            .when(warn, (el) => el.child(ui.badge("started while blocked", "warning")))
            .when(c.mate, (el) => el.child(ui.badge("teammate", "outline"))))
          .child(div().text_size(T.sm).font_medium().line_height(1.3).max_h(32).overflow_hidden().child(twoLines(c.title)))
          .child(div().flex_1())
          .child(h_flex().gap(6).items_center().text_size(T.xs).min_w(0)
            .child(div().min_w(0).truncate().text_color(color).child(c.status ?? ""))
            .child(div().flex_1())
            .when(Boolean(c.robot), (el) => el.child(image(`mods/pipeline-board/robots/${slug(c.robot.replace(/ \d+$/, ""))}.svg`).w(14).h(14).flex_none())
              .child(div().flex_none().text_color(O.mutedFg).child(c.robot)))));
    });
    return div().id(`graph-wrap-${projectSlug(key)}`).w_full().rounded(R.lg).border(1).border_color(O.border).bg(O.bg).overflow_x_scrollbar()
      .child(box.children(lanes).children(heads).children(edges).children(cardsEl));
  }

  // Under the graph: the picked ticket, what it waits on and what it unblocks, and Open.
  graphDetail(t, key, cells) {
    const sel = this.graphSel[key];
    const c = cells.find((x) => x.id === sel);
    if (!c) return div();
    const items = cells.map((x) => ({ id: x.id, by: x.blockedBy }));
    const { up, down } = chain(items, sel);
    const list = (ids) => ids.size ? v_flex().gap(2).children([...ids].map((id) => {
      const x = cells.find((y) => y.id === id);
      return h_flex().id(`gd-${id}`).gap(8).text_size(T.sm).child(div().w(72).flex_none().font_family(MONO).text_size(T.xs).text_color(O.mutedFg).child(id)).child(div().min_w(0).truncate().child(x?.title ?? ""));
    })) : div().text_size(T.sm).text_color(O.passive).child("Nothing");
    return ui.card("graph-detail").gap(12).p(16)
      .child(h_flex().gap(10).items_center()
        .child(div().font_family(MONO).text_size(T.sm).text_color(O.mutedFg).child(c.id))
        .child(div().flex_1().min_w(0).truncate().text_size(T.base).font_semibold().child(c.title))
        .child(this.button(t, "gd-open", "Open ticket", () => this.openTicket(c.card ?? { id: c.id, title: c.title, url: c.url, phase: c.phase, prs: [], tracked: false }), null, "primary")))
      .child(h_flex().gap(20).items_start()
        .child(v_flex().flex_1().min_w(0).gap(4).child(div().text_size(T.xs).text_color(O.passive).child("WAITS ON")).child(list(up)))
        .child(v_flex().flex_1().min_w(0).gap(4).child(div().text_size(T.xs).text_color(O.passive).child("UNBLOCKS")).child(list(down))));
  }

  // Idea → PRD → Tech plan → Breakdown → Tickets → Build → Done, with the docs as links.
  lifecycle(t, plan) {
    // A finished project has every step done (Done included), so nothing is "in progress".
    const at = plan.phase === "done" ? STEPS.length : STEP_OF[plan.phase ?? "building"] ?? 5;
    const doc = { 1: plan.docs?.prd, 2: plan.docs?.tech, 3: plan.docs?.breakdown };
    const total = (plan.tickets ?? []).length, capped = (plan.tickets ?? []).filter((x) => x.done).length;
    // What each step says under its name: done, what's happening now, or nothing yet.
    const note = (i) => i < at ? ""
      : i === at ? (i === 5 ? `${capped}/${total} capped · ${(plan.active ?? []).length} in flight` : PHASE_LABEL[plan.phase] ?? plan.phase)
      : "";
    return v_flex().w_full().flex_none().gap(10).px(16).pt(14).pb(12).border_b(1).border_color(O.border)
      .child(h_flex().w_full().gap(6).children(STEPS.map((label, i) => {
        const done = i < at, now = i === at;
        // The build step fills with the share of tickets capped; the others are all or nothing.
        const fill = done ? 1 : now && i === 5 && total ? capped / total : now ? 0.5 : 0;
        return v_flex().id(`step-${i}`).flex_1().min_w(0).gap(6)
          .cursor_pointer().rounded(R.sm).p(4).hover((st) => st.bg(O.hover))
          .when(this.step?.[plan.project] === i, (el) => el.bg(O.hover))
          .on_click((_e, cx) => { cx.stop_propagation(); this.step ??= {}; this.step[plan.project] = this.step[plan.project] === i ? null : i; cx.notify(); })
          .child(ui.progress(`stepbar-${i}`, fill * 100, { color: HIVE.honey }))
          .child(h_flex().gap(6).items_center().min_w(0)
            .child(div().size(18).flex_none().rounded_full().flex().items_center().justify_center().text_size(T.xs).font_semibold()
              .when(done, (el) => el.bg(O.ready).text_color(O.primaryFg).child("✓"))
              .when(now, (el) => el.bg(HIVE.honey).text_color(O.goldFg).child(String(i + 1)))
              .when(!done && !now, (el) => el.border(1).border_color(O.border).text_color(O.passive).child(String(i + 1))))
            .child(div().truncate().text_size(T.base).font_medium().text_color(now ? HIVE.wax : done ? O.fg : O.passive).child(label))
            .when(Boolean(doc[i]), (el) => el.child(div().flex_none().text_size(T.xs).text_color(O.mutedFg).child("↗"))))
          .child(div().h(16).truncate().text_size(T.xs).text_color(done ? O.ready : now ? O.fg : O.passive).child(note(i)));
      })))
      .when(this.step?.[plan.project] != null, (el) => el.child(this.stepDetail(t, plan, this.step[plan.project], doc)));
  }

  // What a step did: its doc, what the queen logged during it, and for Tickets and Build the work itself.
  stepDetail(t, plan, i, doc, closable = true) {
    const log = (plan.log ?? []).filter((e) => (STEP_OF[e.phase ?? "building"] ?? 5) === i);
    const tickets = plan.tickets ?? [];
    const row = (x) => h_flex().id(`sd-${x.id}`).gap(8).items_center().h(26).px(6).rounded(R.sm).cursor_pointer().hover((st) => st.bg(O.hover))
      .on_click((_e, cx) => { cx.stop_propagation(); setShared("pipeline.openTicket", { id: x.id }); })
      .child(ui.dot(x.done ? O.ready : (x.blockedBy ?? []).length ? O.needs : x.type === "started" ? O.working : O.passive, 7))
      .child(div().w(76).flex_none().font_family(MONO).text_size(T.xs).text_color(O.mutedFg).child(x.id))
      .child(div().flex_1().min_w(0).truncate().text_size(T.sm).child(x.title))
      .child(div().flex_none().text_size(T.xs).text_color(O.passive).child(x.mine ? x.state : `${x.state} · teammate`));
    let body = null;
    if (i === 0) {
      body = div().text_size(T.base).line_height(1.5).text_color(plan.idea ? O.fg : O.passive)
        .child(plan.idea ?? "This project started in Linear before it had a queen, so there's no idea on record.");
    } else if (i === 4) {
      const byMs = new Map();
      for (const x of tickets) { const k = x.milestone ?? "No milestone"; if (!byMs.has(k)) byMs.set(k, []); byMs.get(k).push(x); }
      body = v_flex().gap(10).children([...byMs].map(([ms, xs]) => v_flex().gap(2)
        .child(h_flex().gap(8).items_center().text_size(T.sm).font_medium()
          .child(div().child(ms))
          .child(div().font_family(MONO).text_size(T.xs).text_color(O.mutedFg).child(`${xs.filter((x) => x.done).length}/${xs.length}`)))
        .children(xs.map(row))));
    } else if (i === 5) {
      const pick = (ids) => tickets.filter((x) => ids.includes(x.id));
      const group = (label, xs, color) => xs.length ? v_flex().gap(2).child(div().text_size(T.xs).text_color(color ?? O.passive).child(`${label} · ${xs.length}`)).children(xs.map(row)) : null;
      body = v_flex().gap(10)
        .children([group("In flight", pick(plan.active ?? []), O.working), group("Stuck", pick((plan.stuck ?? []).map((x) => x.id)), O.needs),
          group("Blocked", pick((plan.blocked ?? []).map((x) => x.id))), group("Up next", pick((plan.startable ?? []).slice(0, 5)))].filter(Boolean));
    }
    return ui.card(`step-detail-${i}`).w_full().gap(10).p(16).max_h(380).overflow_y_scrollbar()
      .child(h_flex().gap(10).items_center()
        .child(div().text_size(T.base).font_semibold().child(STEPS[i]))
        .child(div().flex_1())
        .when(Boolean(doc[i]), (el) => el.child(this.button(t, `sd-doc-${i}`, "Open in Notion", (cx) => cx.open_url(doc[i]), null, "primary")))
        .when(closable, (el) => el.child(this.button(t, `sd-close`, "Close", (cx) => { this.step[plan.project] = null; cx.notify(); }))))
      .when(Boolean(body), (el) => el.child(body))
      .child(v_flex().gap(5)
        .child(div().text_size(T.xs).text_color(O.passive).child("WHAT THE QUEEN DID"))
        .when(log.length === 0, (el) => el.child(div().text_size(T.sm).text_color(O.passive).child(
          i === 0 ? "Nothing logged." : "Nothing logged for this step. Projects that started in Linear before their queen have no record of their planning steps.")))
        .children(log.map((e, j) => h_flex().id(`sdl-${j}`).gap(10).items_start().text_size(T.sm)
          .child(div().flex_1().min_w(0).line_height(1.45).child(e.text))
          .child(div().flex_none().font_family(MONO).text_size(T.xs).text_color(O.passive).child(ago(e.at))))));
  }

  // The New hive dialog: a name and the idea; Create starts the hive and its queen.
  newHiveView(t) {
    const create = (cx) => cx.spawn(async (cx) => {
      const name = this.nameInput.value().trim();
      const idea = this.ideaInput.value().trim();
      if (!name || !idea) { this.createError = "Give it a name and say what it should do."; cx.notify(); return; }
      const r = await exec(PIPE, ["hive", "new", name, "--idea", idea]);
      if (r.code !== 0) { this.createError = (r.stderr || r.stdout).trim(); cx.notify(); return; }
      this.startQueen(name);
      setShared("pipeline.newHive", name);
      closeOverlay(props().overlay);
    });
    return v_flex().size_full().p(16).gap(10).bg(t.popover).text_size(T.base).text_color(t.foreground)
      .child(div().font_semibold().text_size(T.md).child("New project"))
      .child(div().text_size(T.sm).text_color(t.dim).child("Its queen writes the PRD in Notion first, has a critic review it, then brings it to you."))
      .child(div().id("hive-name").h(32).px(10).rounded(R.sm).border(1).border_color(t.input).bg(t.background).flex().items_center()
        .child(Input.new(this.nameInput).w_full().text_size(T.base)))
      .child(div().text_size(T.sm).text_color(t.dim).child("The idea: what it should do, for whom, and any links (Slack threads, tickets, docs)."))
      .child(div().id("hive-idea").flex_1().min_h(0).p(10).rounded(R.sm).border(1).border_color(t.input).bg(t.background)
        .child(Textarea.new(this.ideaInput).size_full().text_size(T.base)))
      .when(Boolean(this.createError), (el) => el.child(div().text_size(T.sm).text_color(t.blocked).child(this.createError)))
      .child(h_flex().gap(8).justify_end()
        .child(this.button(t, "cancel", "Cancel", () => closeOverlay(props().overlay)))
        .child(this.button(t, "create", "Create project", create, null, "primary")));
  }

  setPaused(name, paused, cx) {
    cx.spawn(async (cx) => {
      const r = await exec(PIPE, ["project", name, paused ? "--pause" : "--resume"]);
      if (r.code === 0) { try { this.plans[name] = JSON.parse(r.stdout); } catch {} }
      const lead = this.plans[name]?.lead;
      if (lead) exec("hc", ["send", lead, paused ? "Dylan: pause. Start nothing new until I say resume." : "Dylan: resume."]);
      cx.notify();
    });
  }

  header(t, inFlight, waiting) {
    const sync = this.linearError === "no key"
      ? `Linear not connected: add a key to the keychain as "${LINEAR_KEYCHAIN}"`
      : this.linearError ? `Linear: ${this.linearError}` : this.linear ? `Linear synced ${ago(new Date(this.linear.at).toISOString())} ago` : "Linear: loading…";
    const problem = this.error ?? (this.pipeError ? `pipe can't run here: ${this.pipeError}` : this.ledgerError ? `Ledger: ${this.ledgerError}` : null);
    return h_flex().h(44).px(16).flex_none().items_center().gap(10).border_b(1).border_color(O.border)
      .child(div().text_size(T.base).font_semibold().child("Pipeline"))
      .child(div().text_size(T.sm).text_color(O.mutedFg).child(`${inFlight} in flight`))
      .when(waiting > 0, (el) => el.child(h_flex().h(20).px(8).gap(5).rounded_full().bg(O.needs + "1f").items_center()
        .child(ui.dot(O.needs, 6))
        .child(div().text_size(T.sm).font_medium().text_color(O.needs).child(`${waiting} need${waiting === 1 ? "s" : ""} you`))))
      .child(div().flex_1())
      .when(Boolean(problem), (el) => el.child(div().max_w(420).truncate().text_size(T.sm).text_color(O.failed).child(problem)))
      .child(div().font_family(MONO).text_size(T.xs).text_color(this.linearError ? O.failed : O.passive).child(sync))
      .child(div().id("refresh").size(26).rounded(R.sm).flex().items_center().justify_center().text_color(O.mutedFg).cursor_pointer()
        .hover((s) => s.bg(O.hover).text_color(O.fg))
        .tooltip("Refresh").on_click((_e, cx) => { this.reload(cx); this.refreshLinear(cx); })
        .child(svg("mods/claude-chat/refresh.svg").size(13)));
  }

  // Each item says what's asked and offers the answers: a stage's own actions (review, release),
  // the bot's options as buttons, Reply for anything else, Done for a plain to-do.
  needsStrip(t, list, hiveNeeds = []) {
    const armed = (c) => Date.now() < (this.armed?.[c.id] ?? 0);
    return v_flex().gap(10).w_full()
      .children(hiveNeeds.map(([name, need]) => {
        const k = projectSlug(name);
        const queen = this.plans[name]?.queen;
        return this.needItem(`hneed-${k}`, {
          edge: HIVE.honey, face: queenIcon(queen, 22), who: "Queen", where: name, title: queen ?? null, since: need.at, text: need.text,
          onClick: (cx) => { this.pickTab(name); cx.notify(); },
          choices: (need.options ?? []).map((o) => [o, (cx) => this.answerHive(name, need, o, cx)]),
          tools: [ui.button(`hsess-${k}`, "Open chat", { variant: "outline", size: "xs", onClick: (cx) => (need.from ? this.focus(need.from) : this.openQueen(name, cx)) })],
        });
      }))
      .children(list.map((c) => {
        if (c.stuck && !c.you) return this.stuckItem(t, c);
        const need = c.raw?.needs ?? {};
        const options = need.options ?? [];
        // The chat to open: the bot that asked, else the ticket's current bot, else its shepherd.
        const chat = need.from ?? c.agent ?? c.raw?.agents?.shepherd ?? null;
        const actions = [];
        if (c.stage === "review-alpha-pr") actions.push(ui.button(`rev-${c.id}`, "Review changes", { variant: "default", onClick: () => this.openTicket(c, { diff: true, session: true }) }));
        if (c.stage === "ready-to-ship") actions.push(
          ui.button(`rev-${c.id}`, "Review", { variant: "secondary", onClick: () => this.openTicket(c, { diff: true }) }),
          ui.button(`ship-n-${c.id}`, armed(c) ? "Click again to release" : "Release", { variant: armed(c) ? "destructive" : "default", onClick: (cx) => this.ship(c, cx) }));
        if (!REVIEW.has(c.stage) && !need.auto && !options.length) actions.push(ui.button(`done-${c.id}`, "Mark done", { variant: "secondary", onClick: (cx) => this.needDone(c, cx) }));
        return this.needItem(`need-${c.id}`, {
          edge: O.needs, face: this.face({ role: this.askerRole(c), robot: this.askerRobot(c) }, 22), who: JOB(this.askerRole(c)), where: c.id, title: c.title,
          since: need.at ?? c.since, text: this.stageAsk(c.raw) ?? need.text ?? c.label, onClick: () => this.openTicket(c),
          choices: options.map((o) => [o, (cx) => this.answer(c, o, cx)]), actions,
          tools: [
            chat ? ui.button(`sess-${c.id}`, "Open chat", { variant: "outline", size: "xs", onClick: () => this.focus(chat) }) : null,
            c.draft ? ui.button(`draft-${c.id}`, "Slack draft", { variant: "ghost", size: "xs", onClick: () => this.openDraft(c) }) : null,
            !REVIEW.has(c.stage) ? ui.button(`reply-${c.id}`, "Reply", { variant: "ghost", size: "xs", onClick: () => this.openTicket(c) }) : null,
          ],
        });
      }));
  }

  // Which bot is asking: the one named in needs.from, else the one on the ticket's current stage.
  askerRole(c) {
    const from = c.raw?.needs?.from;
    const hit = Object.entries(c.raw?.agents ?? {}).find(([, a]) => a === (from ?? c.agent));
    return hit?.[0] ?? "shepherd";
  }
  askerRobot(c) { return c.raw?.robots?.[this.askerRole(c)] ?? c.robot ?? null; }

  // One Needs you item. A header (who's asking, on what, how long ago, and small tools on the right),
  // the question at a readable width, then the answers: numbered rows, one per option, and any stage
  // actions (Review, Release, Mark done) under them.
  needItem(id, { edge, face, who, where, title, since, text, onClick, choices = [], actions = [], tools = [] }) {
    const tl = tools.filter(Boolean);
    const choice = ([label, fn], i) => h_flex().id(`${id}-c${i}`).w_full().min_h(36).py(7).px(10).gap(10).items_center().rounded(R.md)
      .border(1).border_color(O.input).bg(O.bg).cursor_pointer().hover((st) => st.bg(O.muted).border_color(O.borderStrong))
      .on_click((_e, cx) => { cx.stop_propagation(); fn(cx); })
      .child(div().size(20).flex_none().rounded(R.sm).bg(O.muted).flex().items_center().justify_center().font_family(MONO).text_size(T.xs).text_color(O.mutedFg).child(String(i + 1)))
      .child(div().flex_1().min_w(0).text_size(T.base).font_medium().line_height(1.35).child(label));
    return v_flex().id(id).w_full().rounded(R.lg).bg(O.card).border(1).border_color(O.border).overflow_hidden()
      .child(h_flex().w_full()
        .child(div().w(3).flex_none().bg(edge))
        .child(v_flex().flex_1().min_w(0).px(16).py(12).gap(10)
          .child(h_flex().gap(8).items_center().min_w(0).cursor_pointer().on_click((_e, cx) => onClick(cx))
            .when(Boolean(face), (el) => el.child(face))
            .child(div().flex_none().text_size(T.base).font_semibold().child(who))
            .child(div().flex_none().font_family(MONO).text_size(T.xs).text_color(O.mutedFg).child(where))
            .when(Boolean(title), (el) => el.child(div().flex_1().min_w(0).truncate().text_size(T.sm).text_color(O.mutedFg).child(title)))
            .when(!title, (el) => el.child(div().flex_1()))
            .when(Boolean(since), (el) => el.child(div().flex_none().text_size(T.xs).text_color(O.passive).child(`${ago(since)} ago`)))
            .children(tl))
          .child(div().max_w(860).text_size(T.base).line_height(1.55).text_color(O.fg).child(text))
          .when(choices.length > 0, (el) => el.child(v_flex().w_full().max_w(720).gap(6).children(choices.map(choice))))
          .when(actions.length > 0, (el) => el.child(h_flex().gap(8).flex_wrap().children(actions)))));
  }

  column(t, key, label, list) {
    const color = COLUMN_COLOR[key] ?? O.passive;
    const ordered = this.sortBy === "milestone" ? list : list.sort((a, b) => (b.you - a.you) || String(b.since).localeCompare(String(a.since)));
    const body = key === "ready" || key === "preparing" || key === "ship" ? this.byService(t, ordered, key) : ordered.map((c) => this.card(t, c));
    return v_flex().w(276).flex_none().h_full().min_h(0).gap(10).pt(14)
      .child(h_flex().h(20).gap(8).items_center().px(2)
        .child(div().size(8).rounded(R.xs).bg(color))
        .child(div().text_size(T.sm).font_medium().text_color(color === O.passive ? O.mutedFg : color).child(label))
        .child(div().flex_1())
        .child(div().text_size(T.sm).text_color(O.passive).child(String(list.length))))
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
    return [...groups].map(([service, cs]) => v_flex().gap(8).p(8).rounded(R.lg).border(1).border_color(O.border).bg(O.hover)
      .child(h_flex().h(26).items_center().gap(8).px(4)
        .child(svg("mods/pr-review/icons/service.svg").size(12).flex_none().text_color(O.mutedFg))
        .child(div().flex_1().min_w(0).truncate().font_family(MONO).text_size(T.xs).text_color(O.mutedFg).child(service))
        .children([...new Set(cs.map((c) => c.raw?.version).filter(Boolean))].map((v) => this.chip(t, v)))
        .when(key === "ready" || cs.some((c) => !c.raw?.agents?.release || !c.live?.has(c.raw.agents.release)), (el) => el.child(this.releasing.has(service)
          ? div().text_size(T.xs).text_color(O.passive).child("Starting a captain…")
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
    const meta = [c.id, c.milestone ? milestoneShort(c.milestone) : null, c.service, ...c.prs.map((p) => prLabel(p.url))].filter(Boolean);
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
    // One tap into the chat of the bot on this stage (the one that asked, if it's asking).
    const chat = c.stuck?.addr ?? c.raw?.needs?.from ?? c.agent ?? null;
    const icon = c.robot
      ? image(`mods/pipeline-board/robots/${slug(c.robot.replace(/ \d+$/, ""))}.svg`).w(16).h(16).flex_none()
      : svg(`mods/pr-review/icons/${c.phase === "todo" ? "status-unstarted" : "status-started"}.svg`).size(14).flex_none().text_color(O.passive);
    return v_flex().id(`card-${c.id}`).flex_none().rounded(R.md).bg(O.card).border(1).border_color(c.you ? O.needs + "66" : O.border)
      .cursor_pointer().hover((s) => s.bg(O.cardHover))
      .on_click(() => this.openTicket(c))
      .child(v_flex().px(12).pt(10).pb(9).gap(6)
        .child(h_flex().gap(10).items_start()
          .child(div().pt(1).flex_none().child(icon))
          .child(div().flex_1().min_w(0).text_size(T.base).font_semibold().line_height(1.3).max_h(34).overflow_hidden().child(twoLines(c.title)))
          .when(Boolean(chat), (el) => el.child(h_flex().id(`chat-${c.id}`).flex_none().h(22).px(7).gap(4).items_center().rounded(R.sm)
            .border(1).border_color(O.input).bg(O.bg).text_size(T.xs).font_medium().text_color(O.mutedFg)
            .hover((st) => st.bg(O.muted).text_color(O.fg)).tooltip("Open this bot's chat")
            .on_click((_e, cx) => { cx.stop_propagation(); this.focus(chat); })
            .child(div().font_family(MONO).text_size(T.xs).child(">_"))
            .child("Chat"))))
        .child(h_flex().gap(6).min_w(0).items_center().font_family(MONO).text_size(T.xs).text_color(O.mutedFg)
          .child(div().min_w(0).truncate().child(meta.join(" · ")))
          .child(div().flex_1())
          .when(Boolean(c.linearStatus), (el) => el.child(div().flex_none().text_color(O.passive).child(c.linearStatus)))))
      .when(Boolean(c.label) || Boolean(action) || this.starting.has(c.id), (el) => el.child(h_flex().px(12).py(7).gap(8).min_h(34).items_center().border_t(1).border_color(O.border).text_size(T.xs)
        .when(c.stage === "shipping", (el) => el.child(svg("mods/pipeline-board/siren.svg").size(12).flex_none().text_color(O.failed).spin(700)))
        .when(Boolean(c.label) && c.stage !== "shipping", (el) => el.child(working
          ? svg("mods/workspace-chrome/spinner.svg").size(10).flex_none().text_color(color).spin(900)
          : ui.dot(color, 6)))
        .when(Boolean(c.label), (el) => el.child(div().flex_none().font_medium().text_color(color).child(c.label)))
        .when(Boolean(detail) && !action, (el) => el.child(div().flex_1().min_w(0).truncate().text_color(O.mutedFg).child(detail)))
        .when(this.starting.has(c.id), (el) => el.child(div().text_color(O.passive).child("Starting a shepherd…")))
        .when(Boolean(action), (el) => el.child(div().flex_1()).child(action))
        .when(!action && Boolean(c.since) && c.tracked, (el) => el.child(div().flex_none().font_family(MONO).text_color(O.passive).child(ago(c.since))))));
  }

  chip(t, text, url) {
    return div().id(url ? `chip-${url}` : `chip-${text}`).px(6).h(18).rounded_full().bg(O.muted).font_family(MONO).text_size(T.xs).text_color(O.mutedFg).flex().items_center()
      .when(Boolean(url), (el) => el.cursor_pointer().hover((s) => s.text_color(O.fg))
        .on_click((_e, cx) => { cx.stop_propagation(); open(url); }))
      .child(text);
  }

  // A pill button. kind: "primary" (light), "danger" (armed), or plain; without an action it
  // shows disabled, with why in its tooltip.
  button(t, id, label, action, why, kind) {
    return ui.button(id, label, { variant: kind === "primary" ? "default" : kind === "danger" ? "destructive" : "secondary", size: "xs", onClick: action ?? null, why });
  }

  // A bot that stopped on an error, or is waiting on a prompt in its session.
  stuckItem(t, c) {
    const b = c.stuck;
    const error = b.status === "error";
    return this.needItem(`stuck-${c.id}`, {
      edge: error ? O.failed : O.validating, face: this.face({ role: b.role, robot: b.robot }, 22), who: JOB(b.role), where: c.id, title: c.title,
      text: error ? `${b.robot ?? JOB(b.role)} stopped with an error.` : `${b.robot ?? JOB(b.role)} is waiting for input in its session.`,
      onClick: () => this.focus(b.addr),
      actions: [
        error ? ui.button(`resume-${c.id}`, "Resume", { variant: "default", onClick: (cx) => cx.spawn(async (cx) => {
          await exec("hc", ["send", b.addr, "Your last response stopped on an error. Check how far you got (git, the PRs, workflow runs, the ledger) and carry on from there."]);
          cx.notify();
        }) }) : null,
        ui.button(`stuck-open-${c.id}`, "Open chat", { variant: error ? "secondary" : "default", onClick: () => this.focus(b.addr) }),
      ].filter(Boolean),
    });
  }

  // Dylan picked an answer: it goes to the bot that asked, and the flag clears.
  answer(c, text, cx) {
    const need = c.raw?.needs?.text ?? "";
    cx.spawn(async (cx) => {
      const to = c.raw?.needs?.from ?? c.agent;
      if (to) await exec("hc", ["send", to, `Dylan's answer to "${need}": ${text}`]);
      await exec(PIPE, ["clear", c.id]);
      cx.notify();
    });
  }

  // Dylan did what the ticket asked: clear the flag and tell the bot that raised it, so it carries
  // on now instead of at its next check. (A ✋ stage, e.g. Ready to ship, isn't a flag: its own
  // action moves it on.)
  // An answer to a queen's project question (approve the PRD, the tech plan, the breakdown, …).
  answerHive(name, need, text, cx) {
    cx.spawn(async (cx) => {
      if (need.from) await exec("hc", ["send", need.from, `Dylan's answer to "${need.text}": ${text}`]);
      await exec(PIPE, ["hive", "clear", name]);
      await exec(PIPE, ["hive", "log", name, `Dylan: ${text} (${need.text})`]);
      this.refreshPlan(name, cx);
      cx.notify();
    });
  }

  needDone(c, cx) {
    const need = c.raw?.needs?.text ?? "";
    cx.spawn(async (cx) => {
      await exec(PIPE, ["clear", c.id]);
      if (c.agent) await exec("hc", ["send", c.agent, `Dylan marked this done on the board: "${need}". Carry on from there (check it yourself if you need to).`]);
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
        run("tab.new", { name: c.id, folder: WORK, argv: BOT, task });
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
  // Dylan's at this stage (merge or deploy at review-alpha-pr, Release at ready-to-ship).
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
    showDash();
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
    return v_flex().size_full().p(16).gap(10).bg(t.popover).text_size(T.base).text_color(t.foreground)
      .child(h_flex().items_center().gap(8)
        .child(div().font_semibold().child(`${d.id} · Slack draft`))
        .child(div().flex_1())
        .child(div().text_size(T.xs).text_color(t.dim).child(d.thread ? `${CHANNEL[d.channel] ?? `#${d.channel}`}, in the thread` : CHANNEL[d.channel] ?? `#${d.channel}`)))
      .child(div().id("draft-body").flex_1().min_h(0).p(12).rounded(R.sm).border(1).border_color(t.input).bg(t.background).overflow_y_scrollbar()
        .child(this.editing
          ? Textarea.new(this.editor).size_full().text_size(T.base)
          : html ? TextView.html("draft-preview", text).selectable(true).text_size(T.md) : TextView.markdown("draft-preview", text).selectable(true).text_size(T.md)))
      .when(Boolean(this.copyError), (el) => el.child(div().text_size(T.xs).text_color(t.blocked).child(this.copyError)))
      .child(h_flex().gap(8).justify_end()
        .child(this.button(t, "post", "Post", null, "Needs the Slack app; copy it for now"))
        .child(this.button(t, "edit", this.editing ? "Preview" : "Edit", (cx) => {
          if (this.editing) this.text = this.editor.value();
          else this.editor.set_value(text);
          this.editing = !this.editing;
          cx.notify();
        }))
        .child(this.button(t, "close", "Close", () => closeOverlay(props().overlay)))
        .child(div().id("copy").px(10).h(24).rounded(R.sm).flex().items_center().text_size(T.sm).font_semibold().cursor_pointer()
          .bg(t.solid ?? t.foreground).text_color(t.solid_foreground ?? t.background)
          .on_click((_e, cx) => copy(cx))
          .child("Copy")));
  }
}
