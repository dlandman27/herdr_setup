// The ticket window's ticket: a header (the stage as a pill, where it lives, ×) and the title; the
// main column holds Pipeline, What changed, Description, Sub-issues and Activity; a darker sidebar
// lists the details (label and value, no boxes), then Needs you, Actions, Links and Bots. Narrow (when
// the session or changes panes are open beside it), everything stacks in one column.
// The pipeline part is read live from the ledger; the description and comments come from Linear.
import { div, image, svg } from "gpui-kit";
import { v_flex, h_flex, TextView, InputState, Input } from "gpui-base";
import { exec, home, run, terminals, openOverlay, closeOverlay, setShared, shared, watchFolder, layout } from "herdr";
import * as fs from "fs/promises";
import { threads, historyLine, relationRows, resourceRows } from "./issue-view.js";
// The board's look (a copy of pipeline-board/look.js; tests/look-sync.test.mjs keeps them the same):
// the ticket window draws with the board's colours and type scale, not Herdr's theme.
import { O, T, R, MONO, JOB_COLOR, COLUMN_COLOR, N, applyMode, themeIsLight } from "./look.js";
// hc by its full path: Herdr can start without the shell's PATH (~/.local/bin isn't on it).
const HC = `${home()}/.local/bin/hc`;
// gh by its full path: Herdr can start without the shell's PATH (Homebrew isn't on it).
const GH = "/opt/homebrew/bin/gh";
// Tailwind's neutrals, as the board's lists and cards use them: the window on 900, chips and buttons 800.
// A modal's entrance: drawn transparent and a little low, then (once it's on screen) faded in as it
// rises. GPUI animates the change; shown flips one frame after the modal opens.
const fadeUp = (el, shown) => el.relative().opacity(shown ? 1 : 0).top(shown ? 0 : 18)
  .transition("opacity", { duration: 200, easing: "ease-out" }).transition("top", { duration: 260, easing: "ease-out" });
// Closes this window and drops it from the board's list of open modals (Back closes the newest).
// Web links open in the app: a browser tab in Hive's right panel (pipeline-board's links.js does the same).
const openLink = (url) => (/^https?:\/\//i.test(url ?? "") ? setShared("pipeline.sideOp", { op: "open", side: "right", view: { kind: "web", url, n: Date.now() }, at: Date.now() }) : url && exec("open", [url]));
const closeModal = (id) => { setShared("pipeline.modals", (shared("pipeline.modals") ?? []).filter((x) => x !== id)); closeOverlay(id); };
const RADIUS = 18; // the ticket window's corners (pipeline-board's openTicket uses the same)
// The board's colours for this view, read when it draws (light or dark).
const BOARD = () => ({ dim: O.passive, muted: O.mutedFg, foreground: O.fg, border: O.border, blocked: O.needs, hover: O.hover,
  surface: N[800], accent: O.gold, background: N[900], input: O.input });

const ROOT = `${home()}/.claude/pipeline`;
const LINEAR_KEYCHAIN = "herdr-linear";

// Tickets read from Linear, kept for the session: a ticket opens at once with what was read last (or
// when the pointer rested on it: prefetchIssue), then refreshes. The key is read from the keychain once.
const ISSUES = new Map(), INFLIGHT = new Map();
let linearKey = null;
const ISSUE_QUERY = `query($id: String!) { issue(id: $id) { identifier title description url priorityLabel estimate
  priority state { name color type } assignee { name } cycle { number } project { name } projectMilestone { name } team { name }
  labels(first: 12) { nodes { name color } }
  attachments(first: 20) { nodes { title subtitle url sourceType createdAt } }
  children(first: 30) { nodes { identifier title state { name type color } } }
  relations(first: 20) { nodes { type relatedIssue { identifier title state { name type color } } } }
  inverseRelations(first: 20) { nodes { type issue { identifier title state { name type color } } } }
  comments(first: 50) { nodes { id body createdAt parent { id } user { name } botActor { name } externalUser { name } } }
  history(first: 30) { nodes { createdAt actor { name } botActor { name } fromState { name } toState { name }
    addedLabels { name } removedLabels { name } fromCycle { number } toCycle { number } } } } }`;
// A text box's focus ring (as pipeline-board's ui.focusRing): a white edge fading in while you type in it.
// (Its focus is noted where the box is made: Hive's patch does it for every box, into this shared map.)
const RING_ON = (globalThis.__hiveRing ??= new WeakMap());
function focusRing(state, r = R.md) {
  return div().absolute().top(0).left(0).right(0).bottom(0).rounded(r).border(1).border_color(O.fg + "66")
    .opacity(RING_ON.get(state) ? 1 : 0).transition("opacity", { duration: 220, easing: "ease-out" });
}

export function linearIssue(id, fresh = false) {
  if (!fresh && ISSUES.has(id)) return Promise.resolve({ issue: ISSUES.get(id) });
  if (INFLIGHT.has(id)) return INFLIGHT.get(id);
  const p = (async () => {
    try {
      if (!linearKey) linearKey = (await exec("security", ["find-generic-password", "-s", LINEAR_KEYCHAIN, "-w"])).stdout.trim();
      const res = await fetch("https://api.linear.app/graphql", { method: "POST", headers: { "Content-Type": "application/json", Authorization: linearKey },
        body: JSON.stringify({ query: ISSUE_QUERY, variables: { id } }) });
      const j = await res.json();
      const issue = j.data?.issue ?? null;
      if (issue) ISSUES.set(id, issue);
      return { issue, error: j.errors?.[0]?.message ?? null };
    } catch (e) {
      return { issue: ISSUES.get(id), error: ISSUES.has(id) ? null : String(e?.message ?? e) };
    } finally { INFLIGHT.delete(id); }
  })();
  INFLIGHT.set(id, p);
  return p;
}
// Read a ticket ahead (the pointer's on it), so opening it shows it straight away.
export const prefetchIssue = (id) => { if (id && !ISSUES.has(id) && !INFLIGHT.has(id)) linearIssue(id).catch(() => {}); };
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
// A bot's question for the page: one short sentence on top, the rest laid out under it. A long question
// with no detail (asked before pipe split them) is split here the same way; the detail gets a paragraph
// per lettered option (A), (B), per step (B1:, B2:) and per Undo / Caveat / Code path.
function splitAsk(text, detail) {
  text = String(text ?? "").trim();
  let more = String(detail ?? "").replace(/\\n/g, "\n").trim();
  if (text.length > 220 && !more) {
    const m = /^(.{20,200}?[.?!:])\s/.exec(text);
    const cut = m ? m[1].length : Math.max(text.lastIndexOf(" ", 180), 80);
    more = text.slice(cut).trim();
    text = text.slice(0, cut).trim();
  }
  more = more.replace(/\s+(?=\([A-Z]\)\s)/g, "\n\n").replace(/\s+(?=[A-Z]\d:\s)/g, "\n\n")
    .replace(/\s+(?=(Undo|Caveat|Code path|Before|After|Why|Risk|Note):\s)/g, "\n\n");
  return [text, more];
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
    this.issue = ISSUES.get(props.ticket) ?? null; // (read before: shown at once, refreshed below)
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
    cx.timer.every(500, () => { if (this.props.overlay && find(layout(), "work-stack")?.active === "dash") closeModal(this.props.overlay); });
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
    // A clock while it reads: how long it's been at it, ticking each second (kept, or it's cancelled).
    this.explainAt = Date.now();
    this.explainTick = cx.timer.every(1000, (cx) => { if (this.explaining) cx.notify(); });
    cx.notify();
    cx.spawn(async (cx) => {
      const r = await exec(`${ROOT}/bin/pipe`, ["explain", this.id, ...(fresh ? ["--fresh"] : [])], { timeout: 300000 }).catch((e) => ({ code: 1, stderr: String(e) }));
      try { this.explain = JSON.parse(r.stdout); } catch { this.explain = { error: (r.stderr || "pipe explain failed").trim().split("\n")[0] }; }
      this.explaining = false;
      this.explainTick = null;
      cx.notify();
    });
  }

  // While Claude reads the PRs: the shape of what's coming (a summary's lines and two areas) breathing
  // softly, each line at its own pace, under a small spinner and what it's doing. Linear's quiet loading:
  // native loops, so render doesn't run for them, and they stop when the breakdown arrives.
  reading() {
    const bone = (i, w, h = 10) => div().id(`rd-${i}`).w(w).h(h).flex_none().rounded(R.sm).bg(O.fg + "1a")
      .loop("opacity", { from: 0.35, to: 1, period: 1400 + (i % 3) * 260, easing: "ease-in-out" });
    return v_flex().id("reading").w_full().gap(16).py(4)
      .child(h_flex().gap(8).items_center()
        .child(svg("mods/workspace-chrome/spinner.svg").size(13).flex_none().text_color(O.mutedFg).spin(900))
        .child(div().text_size(T.sm).font_medium().text_color(O.mutedFg).child("Reading the PRs…"))
        .child(div().flex_1())
        .child(div().font_family(MONO).text_size(T.sm).text_color(O.passive).child((() => {
          const s = Math.max(0, Math.floor((Date.now() - (this.explainAt ?? Date.now())) / 1000));
          return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
        })())))
      .child(v_flex().gap(9).child(bone(0, "92%")).child(bone(1, "84%")).child(bone(2, "58%")))
      .child(h_flex().gap(12)
        .child(v_flex().flex_1().gap(9).p(12).rounded(R.md).border(1).border_color(O.cardEdge).child(bone(3, "40%", 12)).child(bone(4, "86%")).child(bone(5, "70%")))
        .child(v_flex().flex_1().gap(9).p(12).rounded(R.md).border(1).border_color(O.cardEdge).child(bone(6, "46%", 12)).child(bone(7, "80%")).child(bone(8, "64%"))));
  }

  // What changed: the summary, the changes by area, risks and how to verify.
  // What changed, Linear style: a quiet line of facts (risk, size, lines, when) with Explain again as an icon,
  // the summary as plain prose, the risk's reason in a soft callout, the changes as a ruled list (area, then
  // what), and Risks / To verify side by side.
  changed(t, k) {
    const e = this.explain;
    const page = this.props.page;
    const ok = Boolean(e) && !e.error && !this.explaining;
    const add = (e?.prs ?? []).reduce((n, p) => n + (p.add ?? 0), 0), del = (e?.prs ?? []).reduce((n, p) => n + (p.del ?? 0), 0);
    const riskColor = { low: O.ready, medium: O.review, high: O.failed }[e?.risk?.level] ?? O.mutedFg;
    const label = (text) => div().text_size(T.xs).font_semibold().text_color(O.mutedFg).child(text.toUpperCase());
    const chip = (id, kids, tip = null) => h_flex().id(id).h(22).px(8).gap(5).items_center().rounded(R.sm).border(1).border_color(O.border)
      .text_size(T.xs).text_color(O.mutedFg).when(Boolean(tip), (el) => el.tooltip(tip)).children(kids);
    // (mark makes each row's own mark: an element can only be placed once.)
    const items = (title, list, mark) => v_flex().flex_1().min_w(0).gap(8)
      .child(label(title))
      .children((list ?? []).map((x, i) => h_flex().id(`${title}-${i}`).gap(10).items_start()
        .child(div().pt(6).flex_none().child(mark()))
        .child(div().flex_1().min_w(0).text_size(T.sm).line_height(1.55).text_color(O.fg).child(x))));
    const head = h_flex().gap(6).items_center().flex_wrap()
      .when(ok && Boolean(e.risk?.level), (el) => el.child(chip("risk-pill", [div().size(6).rounded_full().bg(riskColor),
        div().text_color(O.fg).child(`${e.risk.level[0].toUpperCase()}${e.risk.level.slice(1)} risk`)], e.risk.why ?? null)))
      .when(ok && Boolean(e.size), (el) => el.child(chip("size-pill", [div().child(e.size)])))
      .when(ok && Boolean(e.prs), (el) => el.child(chip("lines-pill", [div().font_family(MONO).text_color(O.ready).child(`+${add}`), div().font_family(MONO).text_color(O.failed).child(`−${del}`)])))
      .child(div().flex_1())
      .when(Boolean(e?.at) && !this.explaining, (el) => el.child(div().text_size(T.xs).text_color(O.passive).child(`Written ${ago(e.at)}`)))
      .when(!this.explaining && Boolean(e), (el) => el.child(div().id("explain-btn").size(26).flex_none().rounded(R.md).flex().items_center().justify_center()
        .cursor_pointer().hover((st) => st.bg(O.hover)).tooltip("Explain again")
        .on_click((_e, cx) => { cx.stop_propagation(); this.explainNow(cx, true); })
        .child(svg("mods/pr-review/icons/refresh.svg").size(13).text_color(O.mutedFg))));
    return v_flex().id("changed").gap(16).p(page ? 20 : 16).rounded(R.lg).bg(page ? O.page : "#ffffff08").when(page, (el) => el.border(1).border_color(O.cardEdge))
      .child(head)
      .when(Boolean(this.explaining), (el) => el.child(this.reading()))
      // Not explained yet: what it'll do, and the button to start.
      .when(!e && !this.explaining, (el) => el.child(h_flex().gap(12).items_center()
        .child(div().flex_1().min_w(0).text_size(T.sm).line_height(1.5).text_color(O.mutedFg)
          .child("A plain breakdown of what the PRs change, the risks and how to check it."))
        .child(h_flex().id("explain-start").flex_none().h(28).px(12).gap(6).items_center().rounded(R.md).cursor_pointer()
          .bg(O.primary).hover((st) => st.opacity(0.85))
          .on_click((_e, cx) => { cx.stop_propagation(); this.explainNow(cx, false); })
          .child(div().text_size(T.sm).font_medium().text_color(O.primaryFg).child("Explain the PRs")))))
      .when(!this.explaining && Boolean(e?.error), (el) => el.child(div().text_size(T.sm).text_color(O.failed).child(e.error)))
      .when(ok && Boolean(e.summary), (el) => el.child(div().text_size(T.base).line_height(1.65).text_color(O.fg).child(e.summary)))
      // Why it's that risky: a soft callout in the risk's colour.
      .when(ok && Boolean(e.risk?.why), (el) => el.child(div().px(12).py(10).rounded(R.md).bg(riskColor + "12").border_l(2).border_color(riskColor)
        .text_size(T.sm).line_height(1.55).text_color(O.fg).child(e.risk.why)))
      .when(ok && (e.changes ?? []).length > 0, (el) => el.child(v_flex().gap(8)
        .child(label("Changes"))
        .child(v_flex().rounded(R.md).border(1).border_color(O.border).overflow_hidden()
          .children(e.changes.map((c, i) => h_flex().id(`chg-${i}`).gap(16).items_start().px(12).py(10)
            .when(i > 0, (r) => r.border_t(1).border_color(O.border))
            .child(div().w(170).flex_none().text_size(T.sm).font_medium().line_height(1.5).text_color(O.fg).child(c.area))
            .child(div().flex_1().min_w(0).text_size(T.sm).line_height(1.5).text_color(O.mutedFg).child(c.what)))))))
      .when(ok && ((e.risks ?? []).length > 0 || (e.verify ?? []).length > 0), (el) => el.child(h_flex().gap(20).items_start()
        .when((e.risks ?? []).length > 0, (r) => r.child(items("Risks", e.risks, () => div().size(6).rounded_full().bg(O.review))))
        .when((e.verify ?? []).length > 0, (r) => r.child(items("To verify", e.verify, () => div().size(10).rounded(R.xs).border(1).border_color(O.mutedFg).mt(-2))))));
  }

  fetchPrs(cx) {
    cx.spawn(async (cx) => {
      for (const x of this.ticket?.prs ?? []) {
        const r = await exec(GH, ["pr", "view", x.url, "--json", "headRefName,state,isDraft"]).catch(() => null);
        if (r?.code === 0) this.prInfo[x.url] = JSON.parse(r.stdout);
      }
      cx.notify();
    });
  }

  fetchLinear(cx) {
    cx.spawn(async (cx) => {
      const r = await linearIssue(this.id, true);
      if (r.issue !== undefined) this.issue = r.issue;
      this.linearError = r.error ?? null;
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
    if (bot) exec(HC, ["send", bot, `Dylan marked this done on the board: "${k.needs.text}". Carry on from there (check it yourself if you need to).`]);
  }

  // An answer (an option button, or the reply box) goes to the asking bot; the flag clears.
  answer(k, text) {
    const bot = this.asker(k);
    if (bot) exec(HC, ["send", bot, `Dylan's answer to "${k.needs?.text ?? ""}": ${text}`]);
    exec(`${ROOT}/bin/pipe`, ["clear", k.id]);
  }

  sendReply() {
    const text = this.reply.value().trim();
    if (!text || !this.ticket) return;
    const bot = this.asker(this.ticket);
    const msg = this.ticket.needs ? `Dylan's answer to "${this.ticket.needs.text}": ${text}` : `Dylan: ${text}`;
    // Parked (its bots put away while it waited): wake its shepherd with the reply.
    if (this.ticket.parked) exec(`${ROOT}/bin/pipe`, ["wake", this.ticket.id, msg]);
    else if (bot) exec(HC, ["send", bot, msg]);
    if (this.ticket.needs && !this.ticket.needs.auto) exec(`${ROOT}/bin/pipe`, ["clear", this.ticket.id]);
    this.reply.set_value("");
  }

  // Asks the board (alive behind the window) to reopen this window with panes added or removed.
  panes(session, diff) {
    setShared("pipeline.openTicket", { id: this.id, session, diff, at: Date.now() });
    // Panes swap the dialog for a window: close this one (a window would just be replaced).
    if (this.alone() && this.props.overlay) closeModal(this.props.overlay);
  }

  // Keys (also ⌥S / ⌥C from anywhere in the window, via keys.json): s shows or hides the session,
  // c the changes.
  toggleSession() { if (this.props.hasSession) this.panes(!this.props.session, this.props.diff); }
  toggleChanges() { if (this.props.hasDiff) this.panes(this.props.session, !this.props.diff); }


  heading(t, text) {
    if (this.props.page) return div().pt(6).text_size(T.sm).font_medium().text_color(t.muted).child(String(text));
    return div().text_size(T.xs).font_semibold().text_color(t.dim).child(String(text).toUpperCase());
  }

  // A section of the main column: its title (and anything on its right) over its content.
  section(t, id, _icon, title, right, body) {
    // As a page (inside Hive's My issues), sections read like Linear's: a heading and its content,
    // a thin rule between them, no boxes.
    if (this.props.page) return v_flex().id(id).gap(10).pt(18).pb(6).border_t(1).border_color(O.border)
      .child(h_flex().gap(10).items_center().min_h(20)
        .child(div().flex_1().text_size(T.sm).font_semibold().text_color(t.foreground).child(String(title)))
        .when(Boolean(right), (el) => el.child(right)))
      .child(body);
    // (On the page, black boxes on its grey, as the board's lanes; in a panel, grey on black.)
    return v_flex().id(id).gap(12).p(16).rounded(R.lg).bg(this.props.page ? O.page : N[900]).border(1).border_color(O.cardEdge)
      .child(h_flex().gap(10).items_center().min_h(20)
        .child(div().flex_1().text_size(T.xs).font_semibold().text_color(t.dim).child(String(title).toUpperCase()))
        .when(Boolean(right), (el) => el.child(right)))
      .child(body);
  }

  // A detail in the sidebar: its label, then the value (an icon and text, or anything), no box.
  detail(t, id, label, value, icon = null, color = null) {
    if (this.props.page) return h_flex().id(`detail-${id}`).min_h(32).gap(10).items_center().text_size(T.base).tooltip(label)
      .child(icon ? svg(icon.includes("/") ? `mods/${icon}.svg` : `mods/pr-review/icons/${icon}.svg`).size(15).flex_none().text_color(color ?? t.muted) : div().size(15).flex_none())
      .child(typeof value === "string" ? div().flex_1().min_w(0).truncate().text_color(t.foreground).child(value) : value);
    return h_flex().id(`detail-${id}`).min_h(30).gap(10).items_center()
      .child(div().w(84).flex_none().text_size(T.sm).text_color(t.dim).child(label))
      .child(h_flex().flex_1().min_w(0).gap(7).items_center().text_size(T.sm)
        .when(Boolean(icon), (el) => el.child(svg(`mods/pr-review/icons/${icon}.svg`).size(14).flex_none().text_color(color ?? t.muted)))
        .child(typeof value === "string" ? div().truncate().child(value) : value));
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
  // Linear's state as a pie ring (pipeline-board/icons/pie-*): empty to start, half in progress, three-quarters
  // in review, a check when done; backlog and canceled keep their own icons. A path under mods/, without .svg.
  statusIcon(state) {
    const type = state?.type;
    if (type === "completed") return "pipeline-board/icons/pie-done";
    if (type === "canceled") return "pr-review/icons/status-canceled";
    if (type === "backlog" || type === "triage") return "pr-review/icons/status-backlog";
    if (type === "unstarted") return "pipeline-board/icons/pie-0";
    return /review|qa/i.test(state?.name ?? "") ? "pipeline-board/icons/pie-75" : "pipeline-board/icons/pie-50";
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
      .on_click((_e, cx) => { cx.stop_propagation(); openLink(url); })
      .when(Boolean(tip), (el) => el.tooltip(tip))
      .child(svg(icon ? `mods/pr-review/icons/${icon}.svg` : "mods/workspace-chrome/git-compare.svg").size(14).flex_none().text_color(color ?? t.dim))
      .child(div().truncate().child(label));
  }

  // Opens the ticket in the Linear desktop app (linear://<workspace>/issue/<ID>), else the browser.
  linearLink(t, url) {
    const m = /linear\.app\/([^/]+)\/issue\/([A-Z]+-\d+)/.exec(url);
    const app = m ? `linear://${m[1]}/issue/${m[2]}` : null;
    return h_flex().id("l-linear").gap(8).items_center().h(32).px(10).rounded(R.md).bg(N[800]).text_size(T.sm)
      .cursor_pointer().hover((s) => s.bg(N[700]))
      .on_click((_e, cx) => {
        cx.stop_propagation();
        openLink(url);
      })
      .child(svg("mods/pr-review/icons/linear.svg").size(14).flex_none().text_color("#5E6AD2"))
      .child(div().flex_1().child("Open in Linear"))
      .child(div().text_size(T.xs).text_color(t.dim).child(m ? m[2] : ""));
  }

  action(t, id, label, icon, onClick) {
    return h_flex().id(id).w_full().gap(10).items_center().h(30).px(8).rounded(R.sm)
      .cursor_pointer().text_size(T.sm).hover((s) => s.bg(N[800]))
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
    const sections = [v_flex().gap(8).child(this.heading(t, p.page ? "Properties" : "Details")).child(this.details(t))];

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
    if ((k?.needs || ask) && !p.page) {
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
          .child(this.action(t, "edit-draft", "View", "square-pen", () => { const id = openOverlay({ mod: "pipeline-board", kind: "dialog", frame: "none", width: 560, height: 420, props: { draft: { id: k.id, ...k.draft } } }); setShared("pipeline.modals", [...(shared("pipeline.modals") ?? []), id]); }))))
        .when(!ask, (el) => el.child(h_flex().gap(6).items_center()
          .child(div().id("reply-box").relative().flex_1().h(30).px(8).rounded(R.sm).border(1).border_color(t.input).bg(t.background).flex().items_center().child(focusRing(this.reply, R.sm))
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
    if (p.agent && live.has(p.agent)) acts.push(this.action(t, "t-dash", `Open ${who}'s terminal beside`, "monitor", () => setShared("pipeline.focus", p.agent)));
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
        .when(up, (el) => el.cursor_pointer().hover((s) => s.bg(t.hover)).tooltip("Open its terminal beside").on_click(() => setShared("pipeline.focus", addr)))
        .child(robot ? image(mochi(robot, up ? "working" : "off")).w(22).h(22).flex_none() : div().w(20).flex_none())
        .child(v_flex().flex_1().min_w(0)
          .child(div().truncate().child(robot ? `${robot}` : ROLES[role] ?? role))
          .child(div().text_size(T.xs).text_color(up ? t.dim : t.blocked).child(`${ROLES[role] ?? role} · ${up ? addr : "not running"}`)));
    })));

    return sections;
  }

  // The page's top card: what's waiting on Dylan (the bot's question, its answers, a reply box), or,
  // when nothing is, what's holding the ticket (blocked, paused, stuck). Wraps; never runs sideways.
  waiting(t, k) {
    if (!k) return null;
    const st = this.stages[k.stage] ?? {};
    const deploys = this.repos[k.repo]?.alpha === "action";
    const ask = { "review-alpha-pr": deploys ? "Review the changes, then deploy to alpha (or ask for changes)" : "Review the alpha PR, then merge it (or ask for changes)",
      "ready-to-ship": "Final check, then Release" }[k.stage];
    const pill = (id, label, onClick, strong) => h_flex().id(id).flex_none().h(28).px(12).items_center().rounded_full().cursor_pointer()
      .text_size(T.sm).font_medium()
      .when(strong, (el) => el.bg(O.primary).text_color(O.primaryFg).hover((s) => s.opacity(0.85)))
      .when(!strong, (el) => el.border(1).border_color(O.input).text_color(O.fg).hover((s) => s.bg(O.muted)))
      .on_click((_e, cx) => { cx.stop_propagation(); onClick(cx); }).child(label);
    if (!k.needs && !ask) {
      const phase = st.phase, paused = k.stage === "paused";
      const waits = ["approval", "beta", "ready", "preparing", "ship"].includes(phase) ? (this.blockers ?? []) : [];
      const inStage = [...(k.history ?? [])].reverse().find((h) => h.stage === k.stage)?.at;
      const stuck = !paused && st.stuck_hours && inStage && Date.now() - Date.parse(inStage) > st.stuck_hours * 3600000;
      const hold = waits.length ? [`Blocked until ${waits.slice(0, 3).map((b) => `${b.id} (${b.label})`).join(", ")} release`, O.needs]
        : paused ? [`Paused${k.note ? ` · ${k.note}` : ""}`, O.mutedFg]
        : stuck ? [`Stuck: over ${st.stuck_hours}h in this stage`, O.failed] : null;
      return hold ? h_flex().id("hold").gap(10).items_start().px(14).py(10).rounded(R.lg).bg(hold[1] + "14").border(1).border_color(hold[1] + "40")
        .child(div().size(8).mt(6).flex_none().rounded_full().bg(hold[1]))
        .child(div().flex_1().min_w(0).text_size(T.sm).line_height(1.5).text_color(O.fg).child(hold[0])) : null;
    }
    const need = k.needs ?? {};
    const since = need.at ? ago(need.at) : null;
    const [question, more] = ask ? [ask, need.detail ?? ""] : splitAsk(need.text, need.detail);
    const long = more.length > 420, open = this.askOpen === need.at;
    const options = need.options ?? [];
    return v_flex().id("waiting").w_full().rounded(R.lg).border(1).border_color(O.needs + "66").bg(O.needs + "0d").overflow_hidden()
      .child(h_flex().h(40).px(14).gap(8).items_center()
        .child(div().size(8).flex_none().rounded_full().bg(O.needs))
        .child(div().text_size(T.sm).font_semibold().text_color(O.needs).child("Waiting on you"))
        .child(div().flex_1())
        .when(Boolean(since), (el) => el.child(div().text_size(T.xs).text_color(O.passive).child(since))))
      .child(v_flex().px(14).pb(14).gap(10)
        .child(div().w_full().min_w(0).text_size(T.md).font_semibold().line_height(1.4).text_color(O.fg).child(question))
        .when(Boolean(ask) && Boolean(k.note), (el) => el.child(div().text_size(T.sm).line_height(1.5).text_color(O.mutedFg).child(k.note)))
        .when(Boolean(more), (el) => el.child(v_flex().id("ask-more").w_full().min_w(0).gap(4)
          .child(div().w_full().when(long && !open, (d) => d.max_h(132).overflow_hidden())
            .child(TextView.markdown(`ask-${k.id}-${need.at}`, more).selectable(true).on_link_click((url) => openLink(url)).text_size(T.sm).text_color(O.mutedFg)))
          .when(long, (d) => d.child(div().id("ask-toggle").text_size(T.sm).font_medium().text_color(O.fg).cursor_pointer().hover((s) => s.text_color(O.mutedFg))
            .on_click((_e, cx) => { cx.stop_propagation(); this.askOpen = open ? null : need.at; cx.notify(); })
            .child(open ? "Show less" : "Show all")))))
        .when(options.length > 0 || (Boolean(ask) && this.props.hasDiff) || Boolean(k.draft) || (!ask && !need.auto && !options.length), (el) => el.child(h_flex().gap(8).flex_wrap()
          .children(options.map((o, i) => pill(`opt-${i}`, o, () => this.answer(k, o), i === 0)))
          .when(Boolean(ask) && this.props.hasDiff && !this.props.diff, (e2) => e2.child(pill("need-review", "Show changes", () => this.panes(true, true), true)))
          .when(Boolean(k.draft), (e2) => e2.child(pill("copy-draft", "Copy Slack draft", () => exec(`${ROOT}/bin/pipe`, ["copy", k.id])))
            .child(pill("edit-draft", "View draft", () => { const id = openOverlay({ mod: "pipeline-board", kind: "dialog", frame: "none", width: 560, height: 420, props: { draft: { id: k.id, ...k.draft } } }); setShared("pipeline.modals", [...(shared("pipeline.modals") ?? []), id]); })))
          .when(!ask && !need.auto && !options.length, (e2) => e2.child(pill("need-done", "Done", () => this.needDone(k), true)))))
        .when(!ask, (el) => el.child(h_flex().gap(8).items_center()
          .child(div().id("reply-box").relative().flex_1().min_w(0).h(34).px(12).rounded_full().border(1).border_color(O.input).bg(N[900]).flex().items_center().child(focusRing(this.reply, 17))
            .on_mouse_down("left", (_e, cx) => cx.stop_propagation())
            .child(Input.new(this.reply).w_full().text_size(T.sm)))
          .child(pill("send-reply", "Send", () => this.sendReply(), false)))));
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
      h_flex().w_full().items_start().pt(4).children(TRACK.map(step)));
  }

  // Alone in its window (no session or changes pane beside it): every corner is the window's.
  alone() { return !this.props.session && !this.props.diff; }

  // The top: the stage as a coloured pill, where the ticket lives, and ×; then the title. Drag the
  // window by it.
  header(t) {
    const p = this.props;
    const k = this.ticket;
    const issue = this.issue;
    const st = k ? this.stages[k.stage === "paused" ? k.paused_from : k.stage] ?? {} : {};
    const color = COLUMN_COLOR[st.phase] ?? t.muted;
    const where = [issue?.team?.name, issue?.cycle ? `Cycle ${issue.cycle.number}` : null].filter(Boolean).join(" · ");
    // The bot on its current stage (its face), else the Linear status circle.
    const role = Object.entries(k?.agents ?? {}).find(([, a]) => a === p.agent)?.[0];
    const robot = role ? k.robots?.[role] : Object.values(k?.robots ?? {})[0];
    const face = robot ? image(mochi(robot, "working")).w(40).h(40).flex_none()
      : div().size(40).flex_none().rounded(R.md).bg(N[800]).flex().items_center().justify_center()
        .child(svg(`mods/${this.statusIcon(issue?.state)}.svg`).size(20).text_color(issue?.state?.color ?? t.muted));
    const tab = this.tab ?? "overview";
    const meta = [issue?.project?.name?.split(":")[0], issue?.projectMilestone?.name?.split(":")[0], where].filter(Boolean);
    if (p.page) return [v_flex().id("head").flex_none().pt(56).pb(14)
      .child(div().max_w(860).text_size(26).font_semibold().line_height(1.25).text_color(O.fg).child(issue?.title ?? k?.title ?? p.title ?? ""))];
    return [
      v_flex().id("head").flex_none().px(24).pt(20).pb(12).gap(14)
        .child(h_flex().gap(14).items_start()
          .child(face)
          .child(v_flex().flex_1().min_w(0).gap(8)
            .child(div().text_size(T.xl).font_semibold().line_height(1.3).text_color(O.fg).child(issue?.title ?? k?.title ?? p.title ?? ""))
            .child(h_flex().gap(8).flex_wrap().items_center().text_size(T.sm).text_color(t.muted)
              .child(h_flex().h(22).px(9).gap(6).items_center().rounded_full().bg(color + "26")
                .child(div().size(6).rounded_full().bg(color))
                .child(div().font_semibold().text_color(color).child(k ? (st.label ?? k.stage) : "Not tracked")))
              .child(div().font_family("JetBrains Mono").child(p.ticket ?? ""))
              .when(Boolean(issue?.state?.name), (el) => el.child(h_flex().gap(5).items_center()
                .child(svg(`mods/${this.statusIcon(issue.state)}.svg`).size(12).text_color(issue.state.color ?? t.muted))
                .child(div().child(issue.state.name))))
              .children(meta.map((m, i) => div().id(`hm-${i}`).text_color(t.dim).child(m)))))
          .when(Boolean(p.overlay), (el) => el.child(div().id("close").size(30).flex_none().rounded_full().flex().items_center().justify_center().cursor_pointer()
            .text_color(t.muted).hover((s) => s.bg(N[800]).text_color(t.foreground)).tooltip("Close (Esc)")
            .on_mouse_down("left", (_e, cx) => { cx.stop_propagation(); closeModal(p.overlay); })
            .child(svg("mods/workspace-chrome/x.svg").size(15)))))
        .when(!p.page, (hd) => hd.child(h_flex().gap(2).children([["overview", "Overview"], ["activity", "Activity"]].map(([key, label]) =>
          h_flex().id(`tt-${key}`).h(32).px(12).items_center().rounded(R.md).cursor_pointer().text_size(T.base).font_medium()
            .when(tab === key, (el) => el.bg(N[800]).text_color(t.foreground)).when(tab !== key, (el) => el.text_color(t.muted).hover((st) => st.bg(t.hover)))
            .on_click((_e, cx) => { this.tab = key; cx.notify(); }).child(label)))
          .child(div().flex_1())
          .when(Boolean(p.hasDiff), (el) => el.child(h_flex().id("tt-changes").h(32).px(12).gap(6).items_center().rounded(R.md).cursor_pointer().text_size(T.base)
            .font_medium().text_color(p.diff ? t.foreground : t.muted).when(Boolean(p.diff), (e2) => e2.bg(N[800])).hover((st) => st.bg(t.hover))
            .on_click(() => this.panes(p.session, !p.diff))
            .child(svg("mods/workspace-chrome/git-compare.svg").size(13)).child(p.diff ? "Hide changes" : "Changes")))
          .when(Boolean(p.hasSession), (el) => el.child(h_flex().id("tt-session").h(32).px(12).gap(6).items_center().rounded(R.md).cursor_pointer().text_size(T.base)
            .font_medium().text_color(p.session ? t.foreground : t.muted).when(Boolean(p.session), (e2) => e2.bg(N[800])).hover((st) => st.bg(t.hover))
            .on_click(() => this.panes(!p.session, p.diff))
            .child(svg("mods/workspace-chrome/terminal.svg").size(13)).child(p.session ? "Hide session" : "Session"))))),
    ];
  }

  // The details, as the sidebar's first section: label and value rows.
  details(t) {
    const p = this.props;
    const k = this.ticket;
    const issue = this.issue;
    const st = k ? this.stages[k.stage] ?? {} : {};
    const live = new Set(terminals().filter((x) => x.state === "live").map((x) => x.address));
    const rows = [];
    const bots = Object.entries(k?.agents ?? {}).filter(([role]) => k.robots?.[role]);
    if (k) rows.push(this.detail(t, "stage", "Stage",
      `${st.you ? "✋ " : ""}${(k.stage === "review-alpha-pr" && this.repos[k.repo]?.alpha === "action" ? "Review + deploy to alpha" : null) ?? st.label ?? k.stage}`, "pipeline", st.you ? t.blocked : null));
    rows.push(this.detail(t, "status", "Status", issue?.state?.name ?? p.linearStatus ?? "—", this.statusIcon(issue?.state), issue?.state?.color));
    if (issue?.priority != null) rows.push(this.detail(t, "priority", "Priority", issue.priorityLabel, `priority-${issue.priority}`, issue.priority === 1 ? "#fc7840" : null));
    if (issue) rows.push(this.detail(t, "estimate", "Estimate", issue.estimate != null ? `${issue.estimate} point${issue.estimate === 1 ? "" : "s"}` : div().text_color(t.dim).child("None"), issue.estimate != null ? "estimate" : "estimate-none"));
    if (issue?.assignee) rows.push(this.detail(t, "assignee", "Assignee", issue.assignee.name, "service"));
    if (bots.length) rows.push(this.detail(t, "bots", "Bots", h_flex().gap(2).children(bots.map(([role, addr]) => {
      const up = live.has(addr);
      return div().id(`member-${role}`).size(26).rounded_full().flex().items_center().justify_center()
        .tooltip(`${k.robots[role]} · ${ROLES[role] ?? role}${up ? "" : " · not running"}`)
        .when(up, (el) => el.cursor_pointer().hover((s) => s.bg(N[800])).on_click(() => setShared("pipeline.focus", addr)))
        .child(image(mochi(k.robots[role], up ? "working" : "off")).w(22).h(22));
    })), p.page ? "pipeline-board/icons/bot" : null));
    if (issue?.project) rows.push(this.detail(t, "project", "Project", issue.project.name, "project"));
    if (issue?.projectMilestone) rows.push(this.detail(t, "milestone", "Milestone", issue.projectMilestone.name, "project"));
    if (issue?.cycle) rows.push(this.detail(t, "cycle", "Cycle", `Cycle ${issue.cycle.number}`, "cycle"));
    if (k?.service) rows.push(this.detail(t, "service", "Service", k.service, "service"));
    if (k?.version) rows.push(this.detail(t, "version", "Version", k.version, "version"));
    if (k?.branch) rows.push(this.detail(t, "branch", "Branch", div().truncate().font_family("JetBrains Mono").text_size(T.xs).child(k.branch), "branch").tooltip(k.base ? `on ${k.base}` : k.branch));
    const labels = issue?.labels?.nodes ?? [];
    if (labels.length) rows.push(this.detail(t, "labels", "Labels", h_flex().gap(4).flex_wrap().py(4).children(labels.map((l) =>
      h_flex().id(`label-${l.name}`).h(22).px(8).gap(5).rounded_full().items_center().bg(l.color + "26").text_size(T.xs).font_medium()
        .child(div().size(6).rounded_full().bg(l.color)).child(l.name)))));
    return v_flex().gap(2).children(rows)
      .when(Boolean(k?.note), (el) => el.child(div().pt(8).text_size(T.sm).line_height(1.5).text_color(t.muted).child(k.note)));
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
        .child(div().px(12).py(9).rounded(R.lg).bg("#ffffff0a").child(TextView.markdown(key, c.body).selectable(true).on_link_click((url) => openLink(url)).text_size(T.base))));
    const activity = this.section(t, "activity", "mods/workspace-chrome/layers.svg", "Activity", null, v_flex().gap(12).children(items.map((a, i) => a.thread
        ? v_flex().gap(8)
          .child(bubble(a.thread, `c-${p.ticket}-${i}`))
          .when(a.thread.replies.length > 0, (el) => el.child(v_flex().pl(38).gap(8)
            .children(a.thread.replies.map((r, j) => bubble(r, `c-${p.ticket}-${i}-${j}`)))))
        : h_flex().gap(10).items_start().text_size(T.sm).text_color(t.muted)
          .child(div().w(28).flex_none().flex().justify_center().child(div().size(6).mt(6).rounded_full().bg(t.dim)))
          .child(div().flex_1().min_w(0).child(a.line))
          .child(div().flex_none().text_color(t.dim).child(ago(a.at))))));
    if ((this.tab ?? "overview") === "activity" && !p.page) return [activity];
    if (p.page) {
      // As a page: the description straight under the title (as Linear has it), then each section.
      const wait = this.waiting(t, k);
      const head = (title) => div().pt(8).text_size(T.sm).font_semibold().text_color(O.mutedFg).child(title);
      return [
        ...(wait ? [wait] : []),
        ...((k?.prs ?? []).length ? [v_flex().id("what-changed").gap(10).child(head("What changed")).child(this.changed(t, k))] : []),
        ...(wait || (k?.prs ?? []).length ? [div().h(6)] : []),
        issue?.description
          ? TextView.markdown(`desc-${p.ticket}`, issue.description).selectable(true).on_link_click((url) => openLink(url)).text_size(T.base).text_color(t.foreground)
          : div().pb(8).text_color(t.dim).child(this.linearError ? `Linear: ${this.linearError}` : issue ? "No description" : "Loading from Linear…"),
        ...(subs.length ? [this.section(t, "subs", null, `Sub-issues · ${subsDone}/${subs.length}`, null, v_flex().gap(2)
          .children(subs.map((x) =>
            h_flex().id(`sub-${x.identifier}`).gap(8).items_center().h(32).px(8).rounded(R.sm).cursor_pointer().hover((st) => st.bg(t.hover))
              .on_click((_e, cx) => { cx.stop_propagation(); setShared("pipeline.openTicket", { id: x.identifier }); })
              .child(svg(`mods/${this.statusIcon(x.state)}.svg`).size(14).flex_none().text_color(x.state?.color ?? t.dim))
              .child(div().flex_none().text_size(T.sm).text_color(t.muted).child(x.identifier))
              .child(div().flex_1().min_w(0).truncate().child(x.title)))))] : []),
        activity,
      ];
    }
    return [
      ...(k ? [this.pipeline(t, k)] : []),
      ...((k?.prs ?? []).length ? [this.section(t, "what-changed", "mods/workspace-chrome/git-compare.svg", "What changed", null, this.changed(t, k))] : []),
      this.section(t, "description", "mods/workspace-chrome/file-text.svg", "Description", null, issue?.description
        ? TextView.markdown(`desc-${p.ticket}`, issue.description).selectable(true).on_link_click((url) => openLink(url)).text_size(T.base).text_color(t.foreground)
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
            .child(svg(`mods/${this.statusIcon(x.state)}.svg`).size(14).flex_none().text_color(x.state?.color ?? t.dim))
            .child(div().flex_none().text_size(T.sm).text_color(t.muted).child(x.identifier))
            .child(div().flex_1().min_w(0).truncate().child(x.title)))))] : []),
    ];
  }

  render(t) {
    applyMode(themeIsLight(t));
    t = { ...t, ...BOARD() };
    const narrow = this.width < NARROW;
    const root = fadeUp(v_flex().id("ticket").size_full().min_h(0), this.shown).when(!this.props.page, (el) => el.bg(N[950]))
      .when(this.alone(), (el) => el.rounded(RADIUS)).when(!this.alone(), (el) => el.rounded_l(RADIUS)).text_size(T.base).text_color(t.foreground)
      .track_focus(this.keys)
      .on_mouse_down("left", () => this.keys.focus())
      .on_key_down((e, cx) => {
        const k = e.keystroke;
        if (k === "escape") { cx.stop_propagation(); if (this.props.overlay) closeModal(this.props.overlay); return; }
        if (k === "alt-s" || (k === "s" && !this.typing)) { cx.stop_propagation(); this.toggleSession(); return; }
        if (k === "alt-c" || (k === "c" && !this.typing)) { cx.stop_propagation(); this.toggleChanges(); return; }
      })
      .on_size_change((size, cx) => { this.width = size.width; cx.notify(); });
    if (narrow) {
      const main = this.main(t);
      const n = (this.ticket ? 1 : 0) + ((this.ticket?.prs ?? []).length ? 1 : 0);
      return root.overflow_y_scrollbar().child(v_flex().w_full()
        .children(this.header(t))
        .child(v_flex().px(16).py(12).gap(14).children([...main.slice(0, n),
          v_flex().p(16).gap(20).rounded(R.lg).bg(this.props.page ? O.page : N[900]).border(1).border_color(O.cardEdge).children(this.sidebar(t)), ...main.slice(n)])));
    }
    // As a page, the title goes in the main column, which is centred (Linear's issue page).
    return root
      .children(this.props.page ? [] : this.header(t))
      .child(h_flex().flex_1().min_h(0)
        .child(v_flex().id("ticket-main").flex_1().min_w(0).h_full().overflow_y_scrollbar().pl(20).pr(10).pt(4).pb(20).gap(14)
          .when(Boolean(this.props.page), (el) => el.px(32).gap(10).items_center().child(v_flex().w_full().max_w(860).gap(10).children(this.header(t)).children(this.main(t))))
          .when(!this.props.page, (el) => el.children(this.main(t))))
        // The sidebar: one rounded card beside the main column, as the PR page and Overview draw theirs.
        .child(v_flex().id("ticket-side").w(320).flex_none().h_full().pl(10).pr(20).pt(4).pb(20)
          .child(v_flex().id("ticket-side-card").flex_1().min_h(0).overflow_y_scrollbar().p(16).gap(22)
            // (As a page, flat like Linear's: no card round it.)
            .when(!this.props.page, (el) => el.rounded(R.lg).bg(N[900]).border(1).border_color(O.cardEdge))
            .children(this.sidebar(t)))));
  }
}
