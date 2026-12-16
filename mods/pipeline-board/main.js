// The pipeline board: every ticket Dylan has in flight, from Todo to shipped. Tracked tickets
// come from the ledger (~/.claude/pipeline/tickets/*.json, written by agents with `pipe`);
// Linear adds his assigned Todo tickets, the definitive status of each, and anything in flight
// that no agent has reported yet ("untracked"). Tickets waiting on him sit in a strip on top.
// Clicking a card opens its agent's session; a Slack draft opens in an editor to copy.
// Start hands a Todo ticket to a new shepherd (its own tab, `/shepherd <ID>`). A ticket at
// "Review alpha PR" opens a review window: the builder's session beside the PR diff, with the
// merge (or markets-engine alpha deploy) button. Release comes with the release leads.
import { View, div, svg, image } from "gpui-kit";
import { wavyLine, wavyOutline, squiggled } from "./squiggle.js";
import { O, T, R, SANS, MONO, COLUMN_COLOR, JOB_COLOR, statusColor, N as NEUTRAL, applyMode, themeIsLight, isLight } from "./look.js";
import { ScrollHandle } from "gpui-base";
import { v_flex, h_flex, Scrollbar, HoverCard, TextareaState, Textarea, TextView, InputState, Input, Popup, Popover } from "gpui-base";
import * as gpuiBase from "gpui-base";
import { nextCommand, exec, home, agents, terminals, panes, spaces, focused, layout as herdrLayout, window as herdrWindow, run, theme, props, openOverlay, closeOverlay, watchFolder, shared, setShared, notify, playSound } from "herdr";
import * as fs from "fs/promises";
import { layout, phaseOf, fillAsset, projectsOf, projectSlug, milestoneShort, ledgerPhase } from "./hive.js";
import { layoutGraph, chain, CARD } from "./graph.js";
import * as ui from "./ui.js";
import { blob, statusOf as blobStatus } from "./blob.js";
import { loadDesk, HSEND } from "./home.js";
import { prList, prPage, prItems, reviewsPage, prPanel, prefetchPr } from "./prs.js";
import { linearEmoji } from "./linear-icons.js";
import { markdown } from "./md.js";
import { watchShows, showPage, showHead, SHOWS, ID_RE } from "./shows.js";
import { sessionsPage, loadSessions, openSession, transcriptPage, bindTerm, sessionTitle, titleOf, killChat, closeQuietChats, facePicker } from "./sessions.js";
import { sessionNeeds, pollSessionNeeds } from "./needs.js";
import { paletteInit, palettePage } from "./palette.js";
import { recentList, recentCurrent, remember, reopen, favorites, isFavorite, toggleFavorite, navHist, navGo, closeCurrent } from "./recent.js";
import { assistantsMethods } from "./assistants.js";
import { projectsMethods } from "./projects.js";
import { rightTabsMethods, rightTabs, webBlock, activeWeb, tabKey } from "./righttabs.js";
import { needsPageMethods } from "./needs-page.js";
import { topbarMethods } from "./topbar.js";
import { allTicketsMethods } from "./alltickets.js";
import { panelCtlMethods } from "./panelctl.js";
import { lookMethods } from "./point.js";
import { codeTabMethods } from "./codetab.js";
import { remoteMethods, patchTextBoxes } from "./remote.js";
import { liveMethods } from "./live.js";
import { systemMethods } from "./system.js";
import { quickLinksMethods } from "./quicklinks.js";
import { setNavKb, navSearch, navTop, navList, navNote, navRow, navTitle } from "./navlist.js";
import { asksPage, asksNav } from "./asks.js";
import { setPageKb } from "./ui.js";
import { calendarMethods } from "./calendar.js";
import { Overview as TicketOverview, prefetchIssue } from "./ticket/overview.js";
import { islandMethods, clock24 } from "./island.js";
import { weatherMethods, weatherHex, weatherTint, weatherIsLight } from "./weather.js";
import { openLink } from "./links.js";
// hc by its full path: Herdr can start without the shell's PATH (~/.local/bin isn't on it).
const HC = `${home()}/.local/bin/hc`;
// gh by its full path: Herdr can start without the shell's PATH (Homebrew isn't on it).
const GH = "/opt/homebrew/bin/gh";
// (Text boxes note a press in them, so an area's click doesn't take the keys back: remote.js.)
patchTextBoxes(gpuiBase);

export const ROOT = `${home()}/.claude/pipeline`;
const TICKETS = `${ROOT}/tickets`;
export const PIPE = `${ROOT}/bin/pipe`;
const SHIP = `${ROOT}/bin/ship`;
const CONFIRM_MS = 4000;
// Bots start here: Claude Code already trusts it, so they don't stop on the folder-trust prompt.
export const WORK = `${home()}/Documents/projects/chalkboard`;
const QUEEN_TICK_MS = 10 * 60 * 1000;
const PROJECT_CARD_H = 262;
// The work area is one stack: the board, or the dashboard (tabs and terminals). The Hive sidebar
// and the agent strip on top stay put and switch it.
export const STACK = "work-stack";
const HOME_SPACE = "Chalkboard"; // the nav's title: the space the pipeline lives in
const COLUMN_W = 340;
// Tailwind's neutral greys for the board: lists on neutral-950, cards neutral-800 (700 hovered).
// Board backdrops: gradients behind the lists, picked from the switcher.
// Gradients are PNGs from backdrops/build.py; solids are plain colors, like Trello's.
const GRADIENTS = ["volcano", "ocean", "dusk", "forest", "sunset", "aurora", "midnight", "rose", "lagoon", "ember", "plum", "sky"];
// Neutrals and muted tones first (the everyday ones), then the bright colours.
const NEUTRALS = { black: "#0a0a0b", charcoal: "#161618", graphite: "#232326", iron: "#2e2e33", none: NEUTRAL[700], zinc: "#52525b",
  stone: "#3a3633", espresso: "#2b231f", navy: "#151c2c", ink: "#1b2230", moss: "#2a3127", sage: "#3b463d" };
// Light ones, for light mode (text straight on them turns dark: O.ink follows the backdrop).
const LIGHTS = { paper: "#f4f3ef", cloud: "#eceef1", linen: "#efe7dc", sand: "#e8dcc4", mist: "#dfe7ee", powder: "#dbe8f7",
  mint: "#dcefe3", pistachio: "#e3ecd6", butter: "#f7f0d2", peach: "#f8e3d3", blush: "#f5e1e1", lilac: "#e9e3f5" };
export const SOLIDS = { ...NEUTRALS, ...LIGHTS, maroon: "#5c1a1a", lime: "#3f6212", grass: "#166534", slate: "#334155", blue: "#1d4ed8", teal: "#0f766e", green: "#15803d", purple: "#6d28d9", pink: "#be185d", red: "#b91c1c", orange: "#c2410c" };
// Each backdrop's colour as a line on the dark panels (a selection's wavy outline): a gradient's
// bright end, a solid's lighter shade.
export const BACKDROP_TINT = { volcano: "#e0703f", ocean: "#38a3e0", dusk: "#c75592", forest: "#6fbf73", sunset: "#f08a4b", aurora: "#a78bfa",
  midnight: "#6b7fd7", rose: "#e87a9a", lagoon: "#34d3c4", ember: "#f59e0b", plum: "#c084fc", sky: "#7dd3fc",
  black: "#a1a1aa", charcoal: "#a1a1aa", graphite: "#b4b4bb", iron: "#c4c4cb", zinc: "#d4d4d8", stone: "#c8beb6", espresso: "#c9a68c",
  navy: "#8fa3c8", ink: "#9db0cc", moss: "#9fb58f", sage: "#b3c4b0",
  paper: "#8a847c", cloud: "#64748b", linen: "#a8896a", sand: "#a1834f", mist: "#5b7a96", powder: "#3b82f6",
  mint: "#3f9a62", pistachio: "#6b8f3a", butter: "#c9a227", peach: "#e07a3f", blush: "#d0617a", lilac: "#8b6fd6",
  maroon: "#9c3b3b", lime: "#a3e635", grass: "#22c55e", none: "#d4d4d4", slate: "#94a3b8", blue: "#60a5fa", teal: "#2dd4bf", green: "#4ade80", purple: "#a78bfa", pink: "#f472b6", red: "#f87171", orange: "#fb923c" };
// "weather" (weather.js): a living colour, the weather where Dylan is and the time of day, in the showing
// mode's palette. A hidden getter on SOLIDS and BACKDROP_TINT, so everything that turns a backdrop into a
// colour (fills, the window's background, accents) takes it as a solid without knowing.
Object.defineProperty(SOLIDS, "weather", { get: () => weatherHex(), enumerable: false });
Object.defineProperty(BACKDROP_TINT, "weather", { get: () => weatherTint(), enumerable: false });
const BACKDROPS = [...Object.keys(NEUTRALS), ...Object.keys(LIGHTS), ...GRADIENTS, ...Object.keys(SOLIDS).filter((k) => !NEUTRALS[k] && !LIGHTS[k]), "weather"]; // a board column (and its cards): room for three-line titles
// A modal's entrance: drawn transparent and a little low, then (once it's on screen) faded in as it
// rises. GPUI animates the change; shown flips one frame after the modal opens.
const fadeUp = (el, shown) => el.relative().opacity(shown ? 1 : 0).top(shown ? 0 : 18)
  .transition("opacity", { duration: 200, easing: "ease-out" }).transition("top", { duration: 260, easing: "ease-out" });
// Today as YYYY-MM-DD in local time. Not toLocaleDateString("en-CA"): Herdr's JS ignores the locale
// and gives 11/18/2026, whose slashes Herdr rejects in a session name.
export const ymd = (d = new Date()) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
// Modals the board opened, newest last ("pipeline.modals"): Back (⌘[, the mouse's back button
// mapped to it) closes the newest. Ones closed some other way are dropped as they're found.
const trackModal = (id) => { if (id) setShared("pipeline.modals", [...(shared("pipeline.modals") ?? []), id]); return id; };
export const openModal = (spec) => trackModal(openOverlay(spec));
const closeModal = (id) => { setShared("pipeline.modals", (shared("pipeline.modals") ?? []).filter((x) => x !== id)); closeOverlay(id); };
// The chat dock: the layout's "dock" panel on the right (resizable; one-view.py adds it). Its bot,
// header and background are set with layout.set; hidden when no chat is open.
const HERDR_CLI = `${home()}/.local/bin/herdr-app`;
// Edits the shown layout's file and applies it. layout() isn't a tree layout.set takes back, so the
// file (the personal tree) is read instead. Returns the promise of the edit.
// One edit at a time: each reads the file, changes it and writes it back, so two at once would lose
// one (the later write carries the earlier tree). Edits queue behind each other.
let layoutQueue = Promise.resolve();
export const editLayout = (edit) => {
  const run = layoutQueue.then(() => editLayoutNow(edit));
  layoutQueue = run.catch(() => {});
  return run;
};
const editLayoutNow = async (edit) => {
  const path = `${home()}/.config/herdr-app/layouts/${shared("layout") || "pipeline"}.json`;
  const original = await fs.readFile(path, "utf8");
  const tree = JSON.parse(original);
  // The file doesn't have what's on screen now (which child a stack shows, what's shown or hidden: those
  // are clicks Herdr keeps apart), and setting it would undo them. Take them from the live layout first;
  // the edit then changes what it means to.
  const live = herdrLayout();
  const sync = (n) => {
    const l = n.id ? findNode(live, n.id) : null;
    if (l) {
      if (l.active !== undefined) n.active = l.active;
      // Herdr leaves `hidden` out when it's false: absent means shown (copying only booleans kept the
      // file's stale `hidden: true`, so opening one side panel shut the other).
      n.hidden = Boolean(l.hidden);
    }
    (n.children ?? []).forEach(sync);
  };
  sync(tree);
  if (edit(tree) === false) return;
  // layout.set starts every click over: the widths dragged or snapped to (the nav at its rail, the
  // right panel) would jump back to the file's for a frame. Herdr keeps them in layouts/.state/
  // <name>.json: write them into the tree first (unless the edit itself set that node's size), so the
  // new layout comes up at the widths on screen, with nothing to put back after.
  const name = shared("layout") || "pipeline";
  let clicks = {};
  try { clicks = JSON.parse(await fs.readFile(`${home()}/.config/herdr-app/layouts/.state/${name}.json`, "utf8")).nodes ?? {}; } catch {}
  const before = JSON.parse(original);
  for (const [id, n] of Object.entries(clicks)) {
    const node = findNode(tree, id);
    if (!node || !n?.size) continue;
    if (JSON.stringify(node.size) !== JSON.stringify(findNode(before, id)?.size)) continue; // the edit's own size wins
    node.size = n.size;
  }
  // Through the CLI: run() refuses arguments nested over 16 deep, and a layout tree is deeper.
  const r = await exec(HERDR_CLI, ["do", "layout.set", "--layout", JSON.stringify(tree)]);
  if (r?.code !== 0) throw new Error((r?.stderr || r?.stdout || "layout.set failed").trim().split("\n")[0]);
};

// The mouse's back button goes Back, as ⌘[ does. (Herdr before back/forward buttons throws on the name:
// then there's simply no listener.)
const mouseBack = (el, view) => { try { return el.on_mouse_down("back", (_e, cx) => { view.back(); cx.notify(); }); } catch { return el; } };
const dockOpen = () => { const n = findNode(herdrLayout(), "dock"); return Boolean(n) && !n.hidden; };
// A scope's extra pages (bottom row): a project's, and All's. Needs you and Board are every scope's.
// The Board page's views (the View dropdown): label and icon.
const BOARD_VIEWS = { kanban: ["Kanban", "pipeline-board/icons/board"], list: ["List", "pipeline-board/icons/list"], graph: ["Graph", "pr-review/icons/branch"] };
export const PROJECT_PAGES = [["overview", "Overview"], ["agents", "Agents"], ["prs", "PRs"], ["releases", "Releases"]];
// Each page's icon (the same set the bars, sidebar and ticket window use).
const PAGE_ICONS = { inbox: "pipeline-board/icons/inbox", needs: "pr-review/icons/status-review", board: "pipeline-board/icons/board", overview: "pr-review/icons/project",
  agents: "pipeline-board/icons/bot", prs: "pr-review/icons/pr", releases: "pr-review/icons/version", docs: "workspace-chrome/file-text",
  bots: "pipeline-board/icons/bot", assistants: "pipeline-board/icons/bot" };
const ALL_PAGES = []; // (Assistants is its own place in the nav now)
// Links in a bot's message: each URL in the text becomes a short name there (a PR: "repo #123"), and a
// chip under it opens it. Bots paste raw links, which wrap and can't be clicked in plain text.
export const linkify = (text) => {
  const links = [];
  const short = (url) => {
    const pr = /github\.com\/[^/]+\/([^/]+)\/pull\/(\d+)/.exec(url);
    if (pr) return { label: `Open PR #${pr[2]}`, inline: `${pr[1]} #${pr[2]}` };
    const issue = /linear\.app\/[^/]+\/issue\/([A-Z]+-\d+)/.exec(url);
    if (issue) return { label: `Open ${issue[1]}`, inline: issue[1] };
    let host = url;
    try { host = new URL(url).hostname.replace(/^www\./, ""); } catch {}
    return { label: `Open ${host}`, inline: host };
  };
  const out = String(text ?? "").replace(/https?:\/\/[^\s)>\]]+/g, (raw) => {
    const url = raw.replace(/[.,;:!?]+$/, "");
    const s = short(url);
    if (!links.some((l) => l.url === url)) links.push({ url, label: s.label });
    return s.inline + raw.slice(url.length);
  });
  return { text: out, links };
};
const SIDEBAR_W = 248;
// The Hive sidebar collapses all the way (the layout hides its block); ⌘\ or the bottom bar brings it back.
export const hiveHidden = () => Boolean(findNode(herdrLayout(), "hive")?.hidden);
// The sidebar is never shut, only collapsed to its rail (48) or open (268): ⌘\ and the top bar's button switch
// between the two (a hidden one, from before, comes back open).
// The right panel's set widths: 1 a third of the window, 2 half, 3 two-thirds. Opens it if shut.
// (The window's width comes from the top bar, which spans it: pipeline.winW.)
export const DOCK_WIDTHS = [[1, "Narrow", "⌘⌥1"], [2, "Half", "⌘⌥2"], [3, "Wide", "⌘⌥3"]];
export const dockTo = (n) => {
  const W = shared("pipeline.winW") ?? 1440;
  const px = Math.round(W * (n === 1 ? 1 / 3 : n === 2 ? 1 / 2 : 2 / 3));
  if (findNode(herdrLayout(), "dock")?.hidden) { run("layout.show", { id: "dock" }); run("layout.resize", { id: "dock", px }); return; }
  resizeNode("dock", px);
};
// A resize that eases there, on a Herdr that can (layout.resize animate: the fork, after a restart; the
// main copy asks `herdr-app commands` once and shares pipeline.animResize). Else it jumps, as before.
export const resizeNode = (id, px) => run("layout.resize", { id, px, ...(shared("pipeline.animResize") ? { animate: true } : {}) });
export const toggleHive = () => {
  if (hiveHidden()) { run("layout.show", { id: "hive" }); resizeNode("hive", 268); return; }
  // (By its width on screen, which the sidebar notes as it changes: pipeline.hiveW. Herdr's layout keeps the
  // file's size, not the one it was dragged or snapped to.)
  const w = shared("pipeline.hiveW");
  resizeNode("hive", (w ?? 268) > 100 ? 48 : 268);
};
// Herdr hands a key command to one copy of the board (not always the same one); a copy that hears it
// marks it, so if a second copy hears the same press it leaves it.
const firstToHear = (c) => {
  const l = shared("pipeline.lastCmd"), at = Date.now();
  if (l && l.c === c && at - l.at < 120) return false;
  setShared("pipeline.lastCmd", { c, at });
  return true;
};
// The rail hovered (the layout's "peek" on hive, the fork's Herdr): a copy with part "peek" draws
// the full nav in a panel beside the rail, over the page.
const peeking = () => shared("herdr.peek") === "hive";
const peekWidth = () => findNode(herdrLayout(), "hive")?.peek?.width ?? null;
// Dragged narrower, the sidebar card goes to a rail of icons under COMPACT_AT, then shuts under
// COLLAPSE_AT (the layout lets it be dragged down to 60px). Shut, a squiggle on the board's left edge
// brings it back: click it, or drag it out to the width you want.
const COMPACT_AT = 170, COLLAPSE_AT = 70, RAIL_MAX = 56; // the pipeline layout's Hive sidebar (nothing sits above the board now)
export const findNode = (n, id) => (n?.id === id ? n : (n?.children ?? []).map((c) => findNode(c, id)).find(Boolean) ?? null);
const showBoard = () => run("layout.select", { stack: STACK, child: "board" });
// ⌘K (keys.json: pipeline-board.palette): the jump-anywhere menu over the whole window. One at a time:
// a press while one is open replaces it.
const openPalette = () => {
  const old = shared("pipeline.palette");
  if (old) { setShared("pipeline.modals", (shared("pipeline.modals") ?? []).filter((x) => x !== old)); try { closeOverlay(old); } catch {} }
  setShared("pipeline.palette", openModal({ mod: "pipeline-board", kind: "dialog", frame: "none", width: 680, height: 500, props: { palette: true } }));
};
const showDash = () => run("layout.select", { stack: STACK, child: "dash" });
export const queenIcon = (queen, size, status = "working") => (queen ? blob(queen, status, size, "queen")
  : svg("mods/pipeline-board/hive/crown.svg").size(size - 2).flex_none().text_color(HIVE.honey));
// Herdr's confirm dialog (mods/confirm): Enter or Confirm runs the command, Esc cancels.
const confirmClose = (title, detail, command) => openOverlay({ mod: "confirm", kind: "dialog", width: 420, height: 170, props: { title, detail, command } });
// An agent's name as the board shows it, in its job's colour: Cleopatra, Buzz, Picard. The job
// is in the colour; the words say who.
const NAME = (a) => (a.role === "queen" ? a.queen ?? a.who ?? "Queen" : a.who ?? a.robot ?? JOB(a.role));
// Pause / resume a ticket's bots (pipe pause: the stop key now, the ticket held at "paused").
const pauseTicket = (id, note = null) => exec(`${home()}/.claude/pipeline/bin/pipe`, ["pause", id, ...(note ? ["--note", note] : [])]);
const resumeTicket = (id, note = null) => exec(`${home()}/.claude/pipeline/bin/pipe`, ["resume", id, ...(note ? ["--note", note] : [])]);
// Terminals that are live and actually running their bot. After Herdr restarts a bot's terminal can
// come back as a bare shell: live, nothing running. pipe alive finds those ("pipeline.down").
const liveBots = () => {
  const down = new Set(shared("pipeline.down") ?? []);
  return new Set(terminals().filter((x) => x.state === "live" && !down.has(x.address)).map((x) => x.address));
};
// A message into a bot's session, only when Claude is actually running there: typed into a bare
// shell (Herdr restarted, the bot not reopened yet) it runs as a command and can wedge the prompt.
const sendBot = (addr, text) => (addr && !(shared("pipeline.down") ?? []).includes(addr) ? exec(HSEND, [addr, text]) : Promise.resolve({ code: 1, stderr: "not running" }));
// What the board calls each agent: its job.
// (A project's "queen" bot is its queen again: the overseer was dropped on 2026-12-15.)
export const JOB = (role) => (role === "queen" || role === "overseer" ? "Queen" : ROLES_SHORT[role] ?? role);
// What each kind of agent does (from its prompt: claude/commands, pipeline/roles), for the Agents
// page's (i).
const JOB_ABOUT = {
  queen: "Leads one project from idea to shipped: writes the PRD and tech plan (with critics), breaks it into Linear tickets, starts them in order, and brings you every approval.",
  shepherd: "Owns one ticket end to end (build → alpha → main → ready for prod): runs its builder and QA bots and asks you when a decision is needed.",
  builder: "Writes the code for one ticket in its own branch and worktree, test first, and takes it to open, green PRs.",
  qa: "Checks one ticket's change on alpha or beta against its acceptance criteria and reports pass or fail with evidence. Writes no product code.",
  mobile: "Tests one ticket in the Chalkboard app in the iOS simulator, against alpha or beta, and reports pass or fail with screenshots.",
  release: "Release captain for one service: cuts the release, opens the prod PR, hands you the Release button, then follows the rollout.",
  monitor: "Watches production after a release for the services it touched and says whether it's healthy. Read-only.",
  captain: "Ships one milestone as a unit: an end-to-end check in beta, a release plan across repos, then the release captains in order.",
  scout: "Researches one question for a queen or captain, reports back with sources, then ends.",
  assistant: "Does work outside the ticket pipeline on a schedule (your standup draft).",
  "prd-critic": "Reviews a queen's PRD before you see it and says what would make the project go wrong.",
  "tech-critic": "Reviews a queen's tech plan before you see it and says what would break, stall or surprise the build.",
};
const ROLE_ORDER = ["shepherd", "builder", "qa", "mobile", "release", "monitor"];
const BOT_STATUS = { working: ["working", O.working], blocked: ["waiting on you", O.review], error: ["error", O.failed], done: ["done", O.ready], idle: ["idle", O.passive] };
// Herdr's space avatar colours (the spaces mod).
const SPACE_MARK = { ansi6: "#22a99a", ansi3: "#e3814f", ansi4: "#5b8def", ansi5: "#8b7cf6", ansi2: "#3fae6a", ansi1: "#d9649a" };
const ROLES_SHORT = { shepherd: "Shepherd", builder: "Builder", qa: "QA", release: "Release", monitor: "Monitor", captain: "Captain", assistant: "Assistant", scout: "Scout", mobile: "Mobile QA" };
const PHASE_RANK = (p) => ["todo", "build", "alpha", "approval", "beta", "ready", "preparing", "ship", "releasing", "shipped"].indexOf(p);
const BOARD_H = 620; // the Board section under My projects: columns scroll inside it // every My projects card, whatever it holds
const STEPS = ["Idea", "PRD", "Tech plan", "Breakdown", "Tickets", "Build", "Done"];
const STEP_OF = { idea: 0, prd: 1, "prd-review": 1, "prd-approval": 1, tech: 2, "tech-review": 2, "tech-approval": 2,
  breakdown: 3, "breakdown-approval": 3, creating: 4, building: 5, done: 6 };
const PHASE_LABEL = { prd: "Writing the PRD", "prd-review": "A critic is reviewing the PRD", "prd-approval": "The PRD is waiting for you",
  tech: "Writing the tech plan", "tech-review": "A critic is reviewing the tech plan", "tech-approval": "The tech plan is waiting for you",
  breakdown: "Breaking it into milestones and tickets", "breakdown-approval": "The breakdown is waiting for you",
  creating: "Creating the tickets in Linear", building: "Building", done: "Done" };
export const HIVE = { comb: "#2b261c", honey: O.gold, honeyDeep: O.goldDeep, wax: "#f7d68a" };
const REMIND_MS = 30 * 60 * 1000; // re-announce a need nobody has answered
const STUCK_REMIND_MS = 4 * 60 * 60 * 1000; // a stuck ticket pings again every 4 hours while it stays stuck
const QUIET = 999999; // a herdr.seen turn no bot reaches: every finish counts as seen
const RELEASE_PHASES = new Set(["ready", "preparing", "ship", "releasing"]);
// What a ✋ stage asks, in the Needs you strip (the bot's note is context, shown in the ticket).
// Repos that deploy alpha from the branch (repos.json alpha: "action") have no alpha PR.
const STAGE_ASK = { "review-alpha-pr": "Review the alpha PR", "ready-to-ship": "Ready to release", "design-qa": "Design QA" };
const DEPLOY_ASK = { "review-alpha-pr": "Review the changes, then deploy to alpha" };
const DEPLOY_LABEL = { "review-alpha-pr": "Review + deploy to alpha" };
// Stages whose card opens a review window instead of the session.
// What's happening on a ticket, whatever its column: someone writing code, something checking it,
// a deploy running, or it waiting (on a review, an approval, Dylan, its turn to ship).
const ACTIVITY = {
  building: { label: "Building", icon: "⚒", stages: ["starting", "scoping", "building", "self-review", "changes-requested"] },
  testing: { label: "Testing", icon: "✓", stages: ["testing-local", "design-qa", "ci-running", "ci-failing", "qa-alpha", "qa-alpha-failed", "qa-beta", "qa-beta-failed", "test-beta-build"] },
  deploying: { label: "Deploying", icon: "↗", stages: ["deploying-alpha", "deploying-beta", "shipping", "monitoring"] },
  waiting: { label: "Waiting", icon: "⏸", stages: [] },
};
const ACTIVITY_ORDER = ["building", "testing", "deploying", "waiting"];
const activityOf = (stage) => ACTIVITY_ORDER.find((k) => ACTIVITY[k].stages.includes(stage)) ?? "waiting";
export const REVIEW = new Set(["review-alpha-pr", "ready-to-ship"]);
// Bots run in auto mode: a permission prompt would stall them with nobody watching.
// Bots skip Dylan's personal Claude mods (CLAUDE_CODE_PLUGIN_DIRS: helix spinner, dashboard, notepad…).
const BOT_SETTINGS = `${home()}/.claude/pipeline/bot-settings.json`;
export const BOT = ["claude", "--permission-mode", "auto", "--settings", BOT_SETTINGS];
// The same, through a login shell: Herdr can start with a bare PATH, and claude lives in nvm's bin (the shell's
// PATH), so a tab started with BOT alone found nothing and closed (Start release did nothing).
export const BOT_SH = ["zsh", "-lic", 'exec "$@"', "zsh", ...BOT];
const LINEAR_EVERY = 60 * 1000;
// The #platform Async Standup posts at 10:00 on standup days: a few minutes later, a bot drafts
// Dylan's reply (skills/standup) as a Slack draft in the thread, once a day.
const STANDUP_AFTER = { h: 10, m: 3 }, STANDUP_UNTIL = 12;
// Keychain item holding a Linear personal API key (linear.app → Settings → Security & access).
export const LINEAR_KEYCHAIN = "herdr-linear";
// The board's columns: six, not one per pipeline phase (ten was too long to read). Each card still
// shows its exact stage; the pipeline's phases are unchanged. COLUMN_OF says where each phase goes.
// (2026-12-15) Review & QA split into QA and Waiting on review; Held (gated by a dependency not in prod)
// and Ready for prod (releasable now) get their own. Needs you and Blocked are states on the card.
const COLUMNS = ["todo", "build", "qa", "review", "held", "beta", "ready", "release", "shipped"];
const COLUMN_OF = { todo: "todo", build: "build", alpha: "qa", approval: "review", beta: "beta",
  ready: "ready", preparing: "release", ship: "release", releasing: "release", shipped: "shipped" };
// A tracked ticket's column by its exact stage (the phase alone lumps alpha QA with review, beta-verified with beta).
const STAGE_COLUMN = { "design-qa": "qa", "changes-requested": "build", "review-alpha-pr": "review", "awaiting-approvals": "review", "tested-awaiting-approval": "review",
  "ready-to-merge": "review", "blocked-by-release": "held", "deploying-alpha": "qa", "qa-alpha": "qa", "qa-alpha-failed": "qa", "alpha-verified": "qa",
  "beta-verified": "ready", "ready-for-prod": "ready" };
// A release's steps (release-lead.md; the captain sets them with pipe release-step): named, each pending /
// active / you (waiting on Dylan) / done / failed / skipped, with a link and when.
const RELEASE_STEPS = ["Safe to go out", "Only us", "Approval", "Announce", "Release run", "Prod rollout", "Deployed", "Watching", "Done"];
const STEP_LOOK = { done: [O.ready, "✓"], active: [O.working, "●"], you: [O.needs, "!"], failed: [O.failed, "✕"], skipped: [O.passive, "–"], pending: [O.border, ""] };
// The step it's on: the first not done or skipped (with its state), or null when none are set.
export const releaseNow = (steps) => {
  if (!steps || !Object.keys(steps).length) return null;
  for (let i = 0; i < RELEASE_STEPS.length; i++) {
    const s = steps[String(i)];
    if (!s || !["done", "skipped"].includes(s.state)) return { i, name: RELEASE_STEPS[i], ...(s ?? { state: "pending" }) };
  }
  return { i: RELEASE_STEPS.length - 1, name: "Done", state: "done" };
};
// Each stage as Linear draws a status: a ring filling up like a pie as the ticket moves along (empty at
// Todo, a quarter Building, half in Review & QA, three-quarters on beta, nearly full releasing, a check shipped).
const PIE = { todo: "0", build: "25", alpha: "50", qa: "50", approval: "50", review: "50", held: "75", beta: "75",
  ready: "88", preparing: "88", ship: "88", releasing: "88", release: "88", shipped: "done" };
// (Shipped's check is a still rainbow gradient: a picture, icons/pie-done-rainbow.png, as an svg takes one colour.)
const statusPie = (stage, size = 14, color = null) => stage === "shipped"
  ? image("mods/pipeline-board/icons/pie-done-rainbow.png").size(size).flex_none()
  : svg(`mods/pipeline-board/icons/pie-${PIE[stage] ?? "0"}.svg`).size(size).flex_none().text_color(color ?? COLUMN_COLOR[stage] ?? O.passive);
// Settings' sections, as its side list shows them: General (appearance, clock, background), System, Bots.
const SETTINGS_TABS = [["general", "General", "workspace-chrome/settings"], ["system", "System", "pipeline-board/icons/cpu"], ["bots", "Bots", "pipeline-board/icons/bot"]];
const COLUMN_LABEL = { todo: "Todo", build: "Building", qa: "QA", review: "Waiting on review", held: "Held", beta: "On beta", ready: "Ready for prod", release: "Releasing", shipped: "Shipped" };
// Where a Linear status puts a ticket no agent has reported on.
const BY_LINEAR = { Done: "shipped", Backlog: "todo", "Ready for QA": "beta", "in Release": "releasing", Todo: "todo", "In Progress": "build", "Code Review": "alpha", "In QA": "beta", "Ready for Production": "ready" };
const CHANNEL = { sports: "#sports, today's Daily PR Review thread", "eng-release": "#eng-release" };

export function ago(iso) {
  if (!iso) return "";
  const m = Math.floor((Date.now() - Date.parse(iso)) / 60000);
  if (m < 1) return "now";
  if (m < 60) return `${m}m`;
  const h = Math.floor(m / 60);
  return h < 24 ? `${h}h` : `${Math.floor(h / 24)}d`;
}

const open = (url) => openLink(url);
// A robot's headshot file (robots/build.py): its name lowercased, non-alphanumerics as "-".
const slug = (name) => name.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
// A title cut to a few lines at a word, with an ellipsis: the kit has no line clamp, so this counts
// characters (about 34 per line in a graph card, about 42 in a 340px board card at 13px).
const TITLE_CHARS = 66;
function twoLines(text = "", max = TITLE_CHARS) {
  const TITLE_CHARS = max;
  if (text.length <= TITLE_CHARS) return text;
  const cut = text.slice(0, TITLE_CHARS - 1);
  const word = cut.lastIndexOf(" ");
  return `${(word > TITLE_CHARS * 0.6 ? cut.slice(0, word) : cut).replace(/[\s,.;:–-]+$/, "")}…`;
}
const prLabel = (url) => `#${url.split("/").pop()}`;

// A text box that wraps long lines and grows with them (min..max rows); Enter in a box with onSend sends
// (Shift+Enter is a new line).
// The / menu's keys: a Textarea binds up, down, tab and escape itself and a binding beats on_key_down, so
// the menu adds its own bindings at the same depth (later wins), live only while the menu shows
// (the composer's key context is "HiveCmdList" then).
// With no menu open, Escape interrupts the session (like Esc in the Claude Code CLI).
const CMD_KEYS = [...["up", "down", "tab", "escape"].map((k) => ({ keystroke: k, action: `hive_cmd_${k}`, context: "HiveCmdList > Input" })),
  { keystroke: "escape", action: "hive_interrupt", context: "HiveCompose > Input" }];

// What's typed in a chat box outlives a reload (an update to the board): saved as you type, put back when
// the box is made again. A sent message clears the box, and so its draft.
// A box's saved draft, gone: a send that clears the box by hand (the Send button) calls this.
const DRAFT_KEY = new WeakMap();
export function dropDraft(box) { const k = box && DRAFT_KEY.get(box); if (k) { try { localStorage.removeItem(`draft:${k}`); } catch {} } }
function keepDraft(box, key) {
  DRAFT_KEY.set(box, key);
  const save = () => { try { const v = String(box.value() ?? "").trimEnd(); if (v.trim()) localStorage.setItem(`draft:${key}`, v); else localStorage.removeItem(`draft:${key}`); } catch {} };
  try { const saved = String(localStorage.getItem(`draft:${key}`) ?? "").trimEnd(); if (saved.trim()) box.set_value(saved); else localStorage.removeItem(`draft:${key}`); } catch {}
  // (Saved trimmed: Enter's line break was kept and came back as a blank line.)
  box.on("change", save);
  // Sent: the box was cleared by set_value, which fires no change, so the sent text stayed saved and came
  // back after a reload. (This runs after the box's own submit, which sends and clears it.)
  box.on("submit", () => { try { if (!String(box.value() ?? "").trim()) localStorage.removeItem(`draft:${key}`); else save(); } catch {} });
  return box;
}

function wrapBox(placeholder, min = 1, max = 8, onSend = null, onPasteImage = null, onFocus = null) {
  const box = TextareaState.new({ placeholder, rows: min });
  // Focus in and out (the composer shows it's selected).
  if (onFocus) { box.on("focus", (_e, cx) => onFocus(true, cx)); box.on("blur", (_e, cx) => onFocus(false, cx)); }
  box.set_auto_grow(min, max);
  box.set_soft_wrap(true);
  // Redraw as it changes (the / menu follows what's typed).
  box.on("change", (_e, cx) => cx.notify());
  // A paste with no text (an image on the clipboard).
  if (onPasteImage) box.on("paste_other", (_e, cx) => onPasteImage(cx));
  if (onSend) box.on("submit", (e, cx) => {
    if (e?.shift) return;
    box.set_value(box.value().replace(/\n$/, ""));
    onSend(cx);
  });
  return box;
}

export default class PipelineBoard extends View {
  init(_props, cx) {
    // The ⌘K menu (palette.js): its own state, nothing else.
    if (props()?.palette) return paletteInit(this, cx);
    // The top bar's remote handle (⌘⌥↑ takes it), before the drag strips return early below.
    if (props()?.part === "drag" && props()?.where === "title") this.zoneFocus = cx.focus_handle();
    // A session beside the page (the right panel): its reply box, before the copies that return early.
    // A chat in the right panel: a plain handle too, so a click on it (not its box) lets the arrows move.
    if (props()?.part === "session" && props()?.side === "right") this.zoneFocus = cx.focus_handle();
    // A page in the right panel (New tab, Calendar): a plain handle too, for walking it with the keys.
    if ((props()?.part === "newtab" || props()?.part === "calendar" || props()?.part === "pr") && props()?.side === "right") this.zoneFocus = cx.focus_handle();
    // The Needs you dropdown: its own handle, taken as it opens, so ↑/↓ walk it straight away.
    if (props()?.needsMenu) this.zoneFocus = cx.focus_handle();
    if (props()?.part === "session") { this.sessReply = keepDraft(wrapBox("Message this session (Enter to send)…", 1, 8, (cx) => this.sessSend?.(cx), (cx) => this.sessPaste?.(cx), (on, cx) => { this.sessFocus = on; if (on) this.zoneHere(); cx.notify(); }), `sess:${props().session}`); this.trScroll = ScrollHandle.new(); cx.bind_keys(CMD_KEYS);
      // Again once the / menu opens: the text box's own up/down bind to the same keys, and of two bindings
      // the one installed last wins, so the menu's keys go in after it.
      this.rebindCmdKeys = (cx) => cx.bind_keys(CMD_KEYS); }
    // A bot's side panel (beside its chat tab): its ticket, crew and history, from the ledger.
    if (props()?.agentPanel) {
      this.ap = props().agentPanel;
      this.apRedirect = InputState.new({ placeholder: "What it's doing wrong, and what to do instead…" });
      this.apLoad(cx);
      cx.spawn(async (cx) => { for (;;) { try { await watchFolder(TICKETS); } catch { return; } await this.apLoad(cx); } });
      cx.timer.every(15000, (cx) => this.apLoad(cx));
      return;
    }
    // A window drag strip (the layout's "hive-top" / "work-top"). While a session fills the view (the
    // board hidden), it shows "← Board", and takes Back (⌘[): only one strip is ever on screen, and the
    // board, hidden, doesn't hear keys.
    // The nav's own strip (where: "hive") only drags the window: the work side's strip does the rest.
    if (props()?.part === "drag" && props()?.where !== "hive" && props()?.where !== "gap") {
      const dash = () => ["dash", "agent"].includes(findNode(herdrLayout(), STACK)?.active);
      this.dashShown = dash();
      this.navShut = hiveHidden();
      cx.timer.every(400, (cx) => {
        const d = dash(), shut = hiveHidden();
        const rk = recentList().map((x) => `${x.key}|${x.title}`).join(",") + "/" + recentCurrent() + "/" + favorites().map((x) => x.key).join(",") + `/${navHist().i}:${navHist().list.length}/${dockOpen()}/${shared("pipeline.showsUnseen") ?? 0}`
          + `/${((shared("pipeline.side") ?? {}).needCount ?? 0) + sessionNeeds().length}/${shared("pipeline.needPing")?.at ?? 0}:${Date.now() - (shared("pipeline.needPing")?.at ?? 0) < 6000}`;
        if (d !== this.dashShown || shut !== this.navShut || rk !== this.recentKey) { this.dashShown = d; this.navShut = shut; this.recentKey = rk; cx.notify(); }
      });
      cx.spawn(async (cx) => {
        for (;;) {
          const c = await nextCommand();
          // Herdr hands a key to one copy, not always the same one: the first to hear it acts.
          if (!firstToHear(c)) continue;
          // ctrl-W: close the top bar's current tab, landing on the one to its left.
          if (c === "close-tab") { closeCurrent(); cx.notify(); }
          // While the board is hidden (a session fills the view), the strip does what it would.
          else if (c === "palette" && dash()) openPalette();
          else if (dash()) this.boardCmd(c);
          // Shown: the board does it (it may not be the copy Herdr picked).
          else setShared("pipeline.cmdFwd", { c, at: Date.now() });
        }
      });
      return;
    }
    // A chat's header (the dock's, or a popout's): drawn from what the board copy shares ("pipeline.side").
    // The dock's copy starts empty (docked, no chatBar) and gets its bot from layout.set.
    if (props()?.chatBar || props()?.paneBar || props()?.docked || props()?.part === "chats" || props()?.panelMenu) {
      try { this.tab = shared("pipeline.view") || localStorage.getItem("tab") || "board"; } catch { this.tab = "board"; }
      this.plans = {};
      this.planErrors = {};
      this.queenStarted = new Set();
      // The right panel's tab bar draws a web tab's address field.
      if (props()?.tabsBar) {
        // The right panel's plain handle for moving with the keys (remote.js).
        this.zoneFocus = cx.focus_handle();
        this.webAddr = InputState.new({ placeholder: "Search or enter an address" });
        this.webAddr.on("submit", (_e, cx) => this.webGo(cx));
        // A click in a half's terminal picks that half (Herdr's focus, checked a few times a second).
        this.paneFocusT = cx.timer.every(400, () => { try { this.followFocus(focused()?.terminal ?? null); } catch {} });
        this.webAddr.on("focus", () => { this.webAddrTyping = true; });
        this.webAddr.on("blur", (_e, cx) => { this.webAddrTyping = false; this.webAddrShown = null; cx.notify(); });
      }
      return;
    }
    // My issues: yours, or every open ticket of your teams (the All list and its search box).
    try { this.ticketScope = localStorage.getItem("ticketScope") || "mine"; } catch { this.ticketScope = "mine"; }
    // Windows a past run left listed (overlay ids start over each launch): back() would "close" those first.
    if (props()?.part === "main") setShared("pipeline.modals", []);
    this.allTicketsInit();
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
    if (props()?.newHive || props()?.draft) this.reveal = cx.timer.after(16, (cx) => { this.shown = true; cx.notify(); });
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
    // Only the sidebar (or a board with no part, in a layout without one): every other copy that
    // gets here (a panel chat, a drag strip, peek, a new tab, a code tab...) would ring the bell
    // again from its own localStorage.
    this.owner = props()?.part === "sidebar" || props()?.part == null;
    // What takes the keyboard when the remote lands on the nav or the main page (remote.js).
    if (props()?.part === "sidebar" || props()?.part === "main") this.zoneFocus = cx.focus_handle();
    // A pane shows one page of one board, set by its props (below); its navigation stays inside it.
    this.bornAt = Date.now();
    // A reload: a shared change redraws every copy (a light copy otherwise waits for its next event).
    if (props()?.part === "main") setShared("pipeline.reloaded", this.bornAt);
    // Back (keys.json: cmd-[ → pipeline-board.back): every copy hears it; the board on the right acts.
    // It closes the newest modal; with none open it leaves a session for the board, else goes back a view.
    if (props()?.part === "main") cx.spawn(async (cx) => {
      for (;;) {
        const c = await nextCommand();
        if (!firstToHear(c) || !this.boardCmd(c)) continue;
        cx.notify();
      }
    });
    // The queen panel's "Ask a scout" box (one panel shows at a time, so one box). Made here: an
    // input can't be created while rendering.
    this.scoutAsk = InputState.new({ placeholder: "Ask a scout: one specific question…" });
    this.deskReply = wrapBox("Reply in the thread…", 3, 10);
    // Needs you: the answer to a session's question (one box; it shows under the one being answered).
    this.needReply = wrapBox("Your answer (Enter to send)…", 1, 6, (cx) => this.needReplySend?.(cx));
    this.prBody = wrapBox("Leave a review (optional for Approve)…", 3, 10);
    this.prLineBody = wrapBox("Ask about this line, or comment on it…", 2, 8);
    this.impSearch = InputState.new({ placeholder: "Search Linear projects…" });
    this.impSearch.on("change", (_e, cx) => cx.notify());
    this.sessSearch = InputState.new({ placeholder: "Search chats" });
    this.prQ = InputState.new({ placeholder: "Search PRs" });
    this.prQ.on("change", (_e, cx) => cx.notify());
    this.ntSearch = InputState.new({ placeholder: "Search chats, bots, projects and PRs…" });
    this.ntSearch.on("change", (_e, cx) => cx.notify());
    // Enter: the first result, as a click on it (an address opens, words with no match search the web).
    this.ntSearch.on("submit", (_e, cx) => { const go = this.ntFirst; if (go) { go(); cx.notify(); } });
    // A web tab's address field (righttabs.js): Enter goes there; while you type it isn't overwritten.
    this.webAddr = InputState.new({ placeholder: "Search or enter an address" });
    this.webAddr.on("submit", (_e, cx) => this.webGo(cx));
    this.webAddr.on("focus", () => { this.webAddrTyping = true; });
    this.webAddr.on("blur", (_e, cx) => { this.webAddrTyping = false; this.webAddrShown = null; cx.notify(); });
    // The Weather background: Settings' city box, and (main copy) keeping the weather fresh.
    this.weatherInit(cx);
    // The Overview's property menus each open on a search field, as Linear's do.
    this.ovSearch = Object.fromEntries([["status", "Change status…"], ["priority", "Set priority…"], ["lead", "Set lead…"], ["members", "Add members…"]]
      .map(([k, ph]) => { const st = InputState.new({ placeholder: ph }); st.on("change", (_e, cx) => cx.notify()); return [k, st]; }));
    this.sessReply = wrapBox("Message this session (Enter to send)…", 1, 8, (cx) => this.sessSend?.(cx), (cx) => this.sessPaste?.(cx), (on, cx) => { this.sessFocus = on; if (on) this.zoneHere(); cx.notify(); });
    // (The centre's chat box keeps its draft; the side panel's chats keep theirs, per chat, above.)
    if (props()?.part === "main") keepDraft(this.sessReply, "main");
    else if (props()?.part === "session") keepDraft(this.sessReply, `sess:${props().session}`);
    // Each project's tab (Overview, Board, …) as it was: kept in shared state, so a reload (an update to the
    // board) opens the project where you were, not on its Overview.
    this.projTab = { ...(shared("pipeline.projTabs") ?? {}) };
    // The board's search (its toolbar's search button): narrows the lists to matching tickets.
    this.boardQ = InputState.new({ placeholder: "Find a ticket: ID, title, PR, service…" });
    this.boardQ.on("change", (_e, cx) => cx.notify());
    // The Asks page: its keyboard (↑/↓, 1–9, Enter, S, X) and the standing rule's words box.
    if (!props()?.part || props().part === "main") this.asksFocus = cx.focus_handle();
    this.asksRuleMatch = InputState.new({ placeholder: "Words it must mention (optional; blank: every ask of this kind)" });
    this.asksRuleMatch.on("change", (_e, cx) => cx.notify());
    // The nav's Projects list: its search (the head's search icon opens it).
    this.projQ = InputState.new({ placeholder: "Search projects" });
    this.projQ.on("change", (_e, cx) => cx.notify());
    // Chats with none open: the box that starts a new chat (sessions.js).
    this.newChatBox = wrapBox("Ask Ram anything… (Enter to start)", 2, 10, (cx) => this.newChatGo?.(cx), null, (on, cx) => { this.newChatFocus = on; cx.notify(); });
    if (props()?.part === "main") keepDraft(this.newChatBox, "newchat");
    cx.bind_keys(CMD_KEYS);
    this.trScroll ??= ScrollHandle.new();
    // The PRs for Reviews: the main board syncs them every couple of minutes (desk sync), then reads the list.
    if (props()?.part === "main") {
      cx.spawn(async (cx) => { await loadDesk(this); cx.notify(); await loadDesk(this, true); cx.notify(); });
      // Whether this Herdr can ease a resize (layout.resize animate): the sidebar and panel buttons use it.
      cx.spawn(async () => {
        const r = await exec(`${home()}/.local/bin/herdr-app`, ["commands"]).catch(() => null);
        try { const c = JSON.parse(r?.stdout ?? "[]").find((x) => x.name === "layout.resize"); setShared("pipeline.animResize", Boolean(c?.args?.some((a) => a.name === "animate"))); } catch {}
      });
      // Recent (the top bar's chips): where you are, checked a few times a second.
      this.recentTimer = cx.timer.every(700, () => this.trackRecent());
      // The sessions list for the nav (Agents), kept fresh every couple of minutes.
      loadSessions(this, cx, true);
      watchShows(this, cx);
      // `hive panel`: agents read and change the right panel.
      this.watchPanel(cx);
      this.sessTimer = cx.timer.every(120000, (cx) => loadSessions(this, cx, true));
      // What ⌘K lists as tickets (the menu is its own copy and can't see the board's cards).
      this.palTimer = cx.timer.every(8000, () => this.sharePaletteTickets());
      cx.timer.every(120000, (cx) => cx.spawn(async (cx) => { await loadDesk(this, true); cx.notify(); }));
    }
    this.tickets = [];
    this.stages = { phases: [], stages: {} };
    this.linear = null; // { issues, at } once fetched
    this.linearError = null;
    this.repos = {};
    this.starting = new Set();
    this.releasing = new Set();
    // Hives: one tab per Linear project, plus All hives, Unsorted and the stage Board.
    try { this.tab = localStorage.getItem("tab") || "board"; } catch { this.tab = "board"; }
    // A pane's page is its own (its props), not the main board's last one.
    if (props()?.part === "pane") this.showPane(props().scope ?? "all", props().page ?? "board");
    try { this.sortBy = localStorage.getItem("sortBy") || "priority"; } catch { this.sortBy = "priority"; }
    try { this.msFilter = localStorage.getItem("msFilter") || ""; } catch { this.msFilter = ""; }
    this.plans = {}; // project name -> `pipe project` plan
    this.planErrors = {};
    this.queenStarted = new Set();
    // The right panel's light pages (New tab, Calendar, a PR, a shown doc, code) draw from what the board
    // shares: they skip the board's chores (Linear every minute, the plans, health, the ticket watcher…),
    // which each copy ran, each step redrawing it.
    if (["newtab", "calendar", "pr", "show", "code"].includes(props()?.part)) return;
    this.reload(cx);
    // pipe is a node script: make sure Herdr's environment can run it before Start relies on it.
    cx.spawn(async (cx) => {
      const r = await exec(PIPE, ["stages"]).catch((e) => ({ code: 1, stderr: String(e) }));
      this.pipeError = r.code === 0 ? null : (r.stderr || "pipe failed").trim().split("\n")[0];
      cx.notify();
    });
    this.refreshLinear(cx);
    cx.timer.every(LINEAR_EVERY, (cx) => this.refreshLinear(cx));
    this.readStandup(cx);
    // The guard (pipeline/bin/guard): every 20s while the board runs, by the chores copy; its
    // health.json drives the light in the header. launchd can run it too, independent of Herdr.
    const checkHealth = (cx) => cx.spawn(async (cx) => {
      if (this.owner) await exec(`${ROOT}/bin/guard`, []).catch(() => null);
      let raw = null;
      try { raw = await fs.readFile(`${ROOT}/health.json`, "utf8"); } catch {}
      // (Only a change redraws: it's read every 20s by every copy.)
      if (raw === this.healthRaw) return;
      this.healthRaw = raw;
      try { this.health = JSON.parse(raw); } catch { this.health = null; }
      cx.notify();
    });
    checkHealth(cx);
    cx.timer.every(20000, (cx) => checkHealth(cx));
    const checkAlive = (cx) => cx.spawn(async (cx) => {
      if (!this.owner) return;
      const r = await exec(PIPE, ["alive"]).catch(() => null);
      let d = null;
      try { d = JSON.parse(r?.stdout ?? ""); } catch { return; }
      const down = [...Object.values(d.tickets ?? {}).flatMap((x) => Object.values(x)), ...Object.values(d.queens ?? {})]
        .filter((b) => !b.running).map((b) => b.addr);
      const packed = JSON.stringify(down.sort());
      if (packed !== JSON.stringify(shared("pipeline.down") ?? [])) setShared("pipeline.down", JSON.parse(packed));
      cx.notify();
    });
    checkAlive(cx);
    cx.timer.every(20000, (cx) => checkAlive(cx));
    cx.timer.every(2 * 60 * 1000, (cx) => this.readStandup(cx));
    cx.timer.every(60000, (cx) => cx.notify()); // "time in stage"
    cx.timer.every(15000, () => this.announceNeeds()); // the moment something waits on Dylan
    // Any Claude session waiting on Dylan (pipe-hook → desk needs), for the Needs you place.
    if (this.owner) { pollSessionNeeds(cx); cx.timer.every(5000, (cx) => pollSessionNeeds(cx)); }
    // Chats quiet for a day end (Chats still lists them): checked every 10 minutes.
    if (this.owner) {
      cx.spawn(async () => { await closeQuietChats(); });
      cx.timer.every(10 * 60 * 1000, (cx) => cx.spawn(async () => { await closeQuietChats(); }));
    }
    // A released ticket's bots are done: retire any still running (sessions kept, resumable).
    if (this.owner) cx.timer.every(120000, () => exec(PIPE, ["sweep"]).catch(() => null));
    // Merges, approvals and change requests done on GitHub by hand (not through pipe): the board catches
    // them up every 2 minutes (stage, Linear, and a word to the shepherd), so nobody has to say so.
    if (this.owner) cx.timer.every(120000, () => exec(PIPE, ["recheck"], { timeout: 110000 }).catch(() => null));
    // `pipe open ID` (the notch, a terminal): open that ticket's window here.
    if (this.owner) {
      let openedAt = Date.now();
      cx.timer.every(1500, async (cx) => {
        let want = null;
        try { want = JSON.parse(await fs.readFile(`${ROOT}/open.json`, "utf8")); } catch { return; }
        if (!want?.id || !(want.at > openedAt)) return;
        openedAt = want.at;
        setShared("pipeline.openTicket", { id: want.id });
        cx.notify();
      });
    }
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
      // Each open ticket's priority (pipe priority, refreshed by sweep): what it unblocks first.
      try { this.prio = JSON.parse(await fs.readFile(`${ROOT}/priority.json`, "utf8")).tickets ?? {}; } catch { this.prio = {}; }
      // The Queen (pipe overseer): her terminal and session, for the pinned row in Chats.
      try { const q = JSON.parse(await fs.readFile(`${ROOT}/queen.json`, "utf8")); const s = { addr: q.addr ?? null, session: q.session ?? null };
        if (JSON.stringify(s) !== JSON.stringify(shared("pipeline.overseer") ?? null)) setShared("pipeline.overseer", s); } catch {}
      // Standalone or contingent (pipe merge-kind, refreshed by sweep): the merge rule, on each card.
      try { this.mergeKinds = JSON.parse(await fs.readFile(`${ROOT}/merge.json`, "utf8")).tickets ?? {}; } catch { this.mergeKinds = {}; }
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
      exec(HC, ["label", k.address, `herdr.seen=${QUIET}`]);
    }
  }

  // Every new need is announced once (a Herdr toast, the "needs you" sound, and a macOS
  // notification for when Herdr isn't in front), and again every REMIND_MS while unanswered.
  // What was announced is kept per need in localStorage, so a reload doesn't repeat it.
  // Tell Dylan the moment something waits on him: a ticket's ✋, a queen's question, or a bot stuck
  // on a prompt or an error in its session. Each once (again after REMIND_MS if still open). In
  // Herdr: a toast and its sound. Away in another app: a macOS notification with a sound too.
  announceNeeds() {
    if (!this.owner) return;
    let seen = {};
    try { seen = JSON.parse(localStorage.getItem("announced") ?? "{}"); } catch {}
    const now = Date.now();
    const open = new Set();
    const alerts = [];
    for (const t of this.tickets) {
      if (t.needs) alerts.push({ key: `${t.id}@${t.needs.at}`, title: `${t.id} needs you`, body: this.stageAsk(t) ?? t.needs.text, view: "needs" });
    }
    for (const name of this.hiveNames()) {
      const plan = this.plans[name];
      if (plan?.needs) alerts.push({ key: `hive:${name}@${plan.needs.at}`, title: `${plan.queen ?? "Queen"} needs you`, body: `${name}: ${plan.needs.text}`, view: "needs" });
    }
    // One per chat, not per question: a chat asking three in a row is still one thing waiting.
    for (const n of sessionNeeds()) alerts.push({ key: `sess:${n.id}`, sess: n.id, title: `${n.title ?? "A Claude session"} needs you`, body: n.text, addr: n.addr ?? null, view: "needs" });
    const statusOf = new Map([...terminals().map((k) => [k.address, k.status]), ...agents().map((a) => [a.address, a.status])]);
    const live = liveBots();
    for (const t of this.tickets) for (const [role, addr] of Object.entries(t.agents ?? {})) {
      const st = live.has(addr) ? statusOf.get(addr) : null;
      if (st !== "blocked" && st !== "error") continue;
      // A bot with a ✋ open is already announced; this is one stopped in its session.
      if (t.needs && (t.needs.from ?? addr) === addr) continue;
      alerts.push({ key: `stuck:${addr}:${st}`, title: `${JOB(role)} on ${t.id} ${st === "error" ? "stopped on an error" : "is waiting on you"}`,
        body: st === "error" ? "Its last reply failed. Open its chat to resume it." : "It's waiting for an answer or a permission in its session.", addr });
    }
    // Sat in one stage past its stuck_hours (stages.json): ping, with how long and what's happening.
    for (const t of this.tickets) {
      const st = this.stages.stages?.[t.stage] ?? {};
      if (!st.stuck_hours || t.needs || ["paused", "released"].includes(t.stage)) continue;
      const since = [...(t.history ?? [])].reverse().find((h) => h.stage === t.stage)?.at ?? t.updated;
      const hours = since ? (now - Date.parse(since)) / 3600000 : 0;
      // A ticket others wait on (pipe priority) is stuck at half the time: it holds them up too.
      const unblocks = this.prio?.[t.id]?.unblocks ?? 0;
      if (hours < (unblocks ? st.stuck_hours / 2 : st.stuck_hours)) continue;
      const bot = Object.values(t.agents ?? {}).some((x) => live.has(x)) ? "" : " · no bot running (Revive on its card)";
      const holds = unblocks ? ` · ⚡ holds up ${unblocks} (${this.prio[t.id].unblocks_ids.slice(0, 4).join(", ")})` : "";
      alerts.push({ key: `slow:${t.id}:${t.stage}`, title: `${t.id} stuck at ${st.label ?? t.stage} for ${hours < 48 ? `${Math.floor(hours)}h` : `${Math.floor(hours / 24)}d`}`,
        body: `${t.title ?? ""}${holds}${t.note ? ` · ${t.note}` : ""}${bot}`.slice(0, 240), view: "board", every: STUCK_REMIND_MS });
    }
    const away = !herdrWindow()?.active;
    // What you're looking at right now (an open chat, a bot's chat in the centre) never pings you.
    const center = shared("pipeline.center")?.agent;
    const viewing = { sess: shared("pipeline.sessSel"), addr: findNode(herdrLayout(), STACK)?.active === "agent" ? center?.addr : null };
    let fresh = null;
    for (const a of alerts) {
      open.add(a.key);
      if (seen[a.key] && now - seen[a.key] < (a.every ?? REMIND_MS)) continue;
      const again = Boolean(seen[a.key]);
      seen[a.key] = now;
      if ((a.sess && a.sess === viewing.sess) || (a.addr && a.addr === viewing.addr)) continue;
      const title = `${a.title}${again ? " (still)" : ""}`;
      // No toast in Herdr (they stacked up at the bottom): the top bar's "need you" pill glows, and the sound.
      fresh = { title, at: now };
      if (away) exec("osascript", ["-e", `display notification ${JSON.stringify(a.body)} with title ${JSON.stringify(title)} sound name "Glass"`]);
    }
    if (fresh) { playSound("blocked"); setShared("pipeline.needPing", fresh); }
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
        // Open issues, and those finished in the last 30 days (so shipped tickets keep their project and
        // show in its Shipped list).
        const query = `{ viewer { assignedIssues(first: 150, filter: { or: [{ state: { name: { in: ["Backlog", "Todo", "In Progress", "Code Review", "Ready for QA", "In QA", "Ready for Production", "in Release"] } } }, { completedAt: { gt: "${new Date(Date.now() - 30 * 86400000).toISOString()}" } }] }) {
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
    // Kept a second while the tickets, Linear and stages are the same (it's asked for several times a
    // redraw, by several copies); bots' statuses show within the second.
    const m = this.cardsMemo;
    if (m && m.tickets === this.tickets && m.linear === this.linear && m.stages === this.stages && Date.now() - m.at < 1000) return m.cards;
    const out = this.cardsBuild();
    this.cardsMemo = { tickets: this.tickets, linear: this.linear, stages: this.stages, at: Date.now(), cards: out };
    return out;
  }

  cardsBuild() {
    const { stages } = this.stages;
    const live = liveBots();
    const stagePhase = Object.fromEntries(Object.entries(stages ?? {}).map(([k, v]) => [k, v.phase]));
    const linear = new Map((this.linear?.issues ?? []).map((i) => [i.identifier, i]));
    // Each project's own ticket list (its plan) says which project a ticket is in when Linear's list
    // doesn't (Done tickets drop out of it): without it a released ticket left its project's board.
    const inPlan = new Map();
    for (const [name, plan] of Object.entries(this.plans ?? {})) for (const x of plan?.tickets ?? []) if (!inPlan.has(x.id)) inPlan.set(x.id, { name, milestone: x.milestone ?? null });
    // Herdr's own status per session: a bot in "error" (e.g. its reply died on an API error) or
    // "blocked" (waiting on a prompt) can't raise a flag itself, so the board raises one for it.
    const statusOf = new Map([...terminals().map((k) => [k.address, k.status]), ...agents().map((a) => [a.address, a.status])]);
    const cards = this.tickets.map((t) => {
      const st = stages[t.stage] ?? {};
      // Paused, blocked and waiting-game (alpha or beta QA) keep the column of the last real stage.
      const phase = st.phase ?? [...(t.history ?? [])].reverse().map((h) => stages[h.stage]?.phase).find(Boolean) ?? "build";
      // Sent back to rework after alpha or later: stays in the furthest column it reached.
      const again = st.phase === "build" ? ledgerPhase(t, stagePhase) : { phase, rework: false };
      const since = [...(t.history ?? [])].reverse().find((h) => h.stage === t.stage)?.at ?? t.updated;
      const agents = Object.values(t.agents ?? {});
      // The bot doing the current stage first: QA stages open the QA bot, the rest the builder.
      const order = phase === "shipped" || t.stage === "escalated" ? ["monitor", "release", "shepherd", "builder", "qa", "mobile"]
        : RELEASE_PHASES.has(phase) ? ["release", "monitor", "shepherd", "builder", "qa", "mobile"]
        : String(t.stage).startsWith("qa-") || t.stage === "waiting-game" || t.stage === "test-beta-build" ? ["mobile", "qa", "builder", "release", "shepherd"] : ["builder", "mobile", "release", "qa", "shepherd"];
      const agent = order.map((r) => t.agents?.[r]).find((a) => a && live.has(a)) ?? null;
      const issue = linear.get(t.id);
      return {
        id: t.id, title: t.title ?? issue?.title ?? "", url: t.url ?? issue?.url, phase: again.phase ?? phase, stage: t.stage,
        label: `${(this.deploysAlpha(t) ? DEPLOY_LABEL[t.stage] : null) ?? st.label ?? t.stage}${again.rework ? " · rework" : ""}`, you: Boolean(t.needs), needs: t.needs?.text, note: t.note, since,
        service: t.service ?? t.repo, prs: t.prs ?? [], draft: t.draft, linearStatus: issue?.state?.name,
        // (Parked: its bots were put away on purpose while it waits on a person; not "down".)
        // Down: nobody running on a ticket that's had bots (still listed, or only a saved session left after they
        // were retired by hand), unless it's parked, paused or out. Then Revive brings its shepherd back.
        agent, botDown: (agents.length > 0 || Object.keys(t.sessions ?? {}).length > 0) && !agent && !t.parked
          && !["released", "in-app-release", "paused"].includes(t.stage), tracked: true,
        flag: t.stage === "paused" || t.stage === "blocked" ? t.stage : null,
        robot: t.robots?.shepherd, raw: t, live, project: issue?.project?.name ?? inPlan.get(t.id)?.name ?? null, milestone: issue?.projectMilestone?.name ?? inPlan.get(t.id)?.milestone ?? null,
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

  // A key command (keys.json: pipeline-board.<c>), done by whichever copy got it: the board, or the drag
  // strip while the board is hidden. False when it isn't one of these.
  boardCmd(c) {
    if (c === "sidebar") toggleHive();
    else if (c === "dock") setShared("pipeline.sideOp", { op: "toggle-right", at: Date.now() });
    // ⌘⌥1 / ⌘⌥2 / ⌘⌥3 (keys.json: pipeline-board.dock-w1…): the right panel a third, half or two-thirds of the window.
    else if (/^dock-w[123]$/.test(c)) dockTo(Number(c.slice(6)));
    // ⌘⌥ + arrows (keys.json: pipeline-board.zone-left…): the keyboard remote (remote.js).
    else if (c.startsWith("zone-")) this.zoneKey(c);
    else if (c === "back") this.back();
    else if (c === "forward") this.forward();
    // ⌃1…⌃9 (keys.json: pipeline-board.tab1…): the right panel's tabs.
    else if (/^tab[1-9]$/.test(c)) this.selectTabN(Number(c.slice(3)));
    // (While a session fills the view the board is hidden: the drag strip opens it then.)
    else if (c === "palette") { if (!["dash", "agent"].includes(findNode(herdrLayout(), STACK)?.active)) openPalette(); }
    else return false;
    return true;
  }

  // A trackpad pinch anywhere over this copy zooms the whole app, as ⌘+ / ⌘− do: the pinch adds up
  // and each 15% of it is one step of Herdr's zoom.
  render(cx) {
    let el = this.renderBody(cx);
    // A Hive page in one half of a split right panel: a click anywhere in it picks that half.
    const pane = props()?.pane;
    if (pane && el?.on_mouse_down && shared("pipeline.rtSplit")) el = el.on_mouse_down("left", () => { if ((shared("pipeline.rtFocus") ?? "a") !== pane) setShared("pipeline.rtFocus", pane); });
    if (!el?.on_pinch) return el;
    return el.on_pinch((e, cx) => {
      if (e.touch_phase === "started" || e.touch_phase === "ended" || e.touch_phase === "cancelled") { this.pinchAcc = 0; return; }
      this.pinchAcc = (this.pinchAcc ?? 0) + (e.delta ?? 0);
      if (Math.abs(this.pinchAcc) < 0.15) return;
      run(this.pinchAcc > 0 ? "app.zoom_in" : "app.zoom_out");
      this.pinchAcc = 0;
    });
  }

  renderBody(cx) {
    // A key the drag strip heard while the board shows: the board does it.
    const fwd = props()?.part === "main" ? shared("pipeline.cmdFwd") : null;
    if (fwd && fwd.at > (this.fwdAt ?? this.bornAt ?? 0)) { this.fwdAt = fwd.at; if (Date.now() - fwd.at < 3000) this.boardCmd(fwd.c); }
    const light = applyMode(themeIsLight(theme()));
    // The side panels' frames are layout nodes (Herdr paints them), not this mod's: the main copy
    // gives them the mode's colours when it changes.
    if ((!props()?.part || props().part === "main") && this.framesLight !== light) {
      this.framesLight = light;
      editLayout((tree) => {
        let changed = false;
        // (A split right panel: its frame is the screen's background, the halves are the cards.)
        const split = Boolean(shared("pipeline.rtSplit"));
        for (const [id, bg] of [["dock-card", split ? O.page : light ? "#ffffff" : "#171717"], ["agent-card", light ? "#ffffffe6" : "#171717e6"]]) {
          const n = findNode(tree, id);
          if (!n) continue;
          const border = { width: 1, color: id === "dock-card" && split ? O.page : light ? "#00000012" : "#ffffff0a" };
          if (n.background === bg && n.border?.color === border.color) continue;
          n.background = bg;
          if (!String(n.border?.color ?? "").startsWith("#f2b33d")) n.border = border;
          changed = true;
        }
        return changed ? undefined : false;
      }).catch(() => null);
    }
    // Text straight on the backdrop: dark on a light one, else white.
    const shownBd = this.appBackdrop();
    O.ink = LIGHTS[shownBd] || (shownBd === "weather" && weatherIsLight()) ? "#1c1917" : "#ffffff";
    // Light ⇄ dark: a layer in the old mode's colour covers this view and fades out, so the switch
    // cross-fades (GPUI animates opacity, not colours).
    if (this.wasLight !== undefined && this.wasLight !== light) {
      this.themeFade = { color: this.wasLight ? "#ffffff" : "#0a0a0a", go: false };
      this.themeTimers = [cx.timer.after(20, (cx) => { if (this.themeFade) this.themeFade.go = true; cx.notify(); }),
        cx.timer.after(700, (cx) => { this.themeFade = null; cx.notify(); })];
    }
    this.wasLight = light;
    // Side panel headers and menus: an error is written out in full (their strip is too short to show it).
    let out;
    if (props()?.chatBar || props()?.paneBar || props()?.docked || props()?.panelMenu) {
      try { out = this.renderView(cx); } catch (e) {
        return div().size_full().px(12).flex().items_center().text_size(T.xs).text_color(O.failed).child(String(e?.message ?? e).slice(0, 120));
      }
    }
    this.zoneTake(cx);
    out ??= this.renderView(cx);
    // The top bar's tabs follow the page straight away: the main copy notes where you are just after each
    // draw (not only on its 700 ms check, which left the bar half a second behind a click).
    if (props()?.part === "main") this.recentNowT = cx.timer.after(0, () => this.trackRecent());
    // The nav and the main page hold the remote's focus handle (and the nav its ↑/↓/Enter).
    // A click into an area selects it (the remote's next arrow goes from there).
    // (The right panel: its tab bar, and what's under it unless that's a web page, which draws itself.)
    // (The top bar: its tools and tabs, ←/→ through them, Enter to press one; not selected by a click.)
    const top = props()?.part === "drag" && props()?.where === "title";
    const area = props()?.part === "sidebar" ? "nav" : props()?.part === "main" ? "main" : props()?.side === "right" ? "right" : top ? "top" : null;
    const clicked = this.zoneGlow(area && !top && out?.on_mouse_down ? out.on_mouse_down("left", () => this.zoneClick(area)) : out, area);
    return this.zoneFocus && clicked?.track_focus ? clicked.track_focus(this.zoneFocus).on_key_down((e, cx) => this.zoneKeyDown(e, cx, area)) : clicked;
  }

  // The top bar: over the window's backdrop, the island in a pill between two unboxed sides. Left: the window buttons, the nav toggle,
  // back/forward and the tabs that fit. Middle: the dynamic island. Right: any tabs that didn't fit,
  // the weather and the right panel's button. The sides fill the width; the middle is its own
  // container, centred, as wide as the island.
  topBar() {
    // (The bar's own layout block drops its card colour once: the pills are the cards now.)
    if (!this.topBgDone) {
      this.topBgDone = true;
      editLayout((tree) => { const n = findNode(tree, "titlebar"); if (!n || n.background === undefined) return false; delete n.background; }).catch(() => null);
    }
    const W = this.topW ?? 0, mid = (this.islW ?? 0) + 20, GAP = 6;
    const side = W ? Math.max(160, W / 2 - mid / 2 - GAP) : 4000;
    // The tabs run left to right: as many as fit in the left pill, the rest carry on in the right one.
    const tabs = recentList(), n = tabs.length;
    let room = side - 88 - 3 * 32 - 14, half = 0;
    for (const e of tabs) { const w = this.rcWidth(e.key) + 4; if (w > room) break; room -= w; half++; }
    // The sides sit straight on the window's background (as the nav does); only the island keeps a box.
    const pill = (id, boxed = false) => h_flex().id(id).h_full().min_w(0).items_center().gap(4).transition("width", { duration: 320, easing: "ease-out" }).overflow_hidden()
      .when(boxed, (el) => el.rounded(18).bg(NEUTRAL[900] + "e6").border(1).border_color(O.cardEdge));
    const tool = (id, icon, tip, on, act, extra = null) => this.topItem(id, act, div().id(id).relative().size(28).flex_none().rounded(R.md).flex().items_center().justify_center()
      .when(on, (el) => el.cursor_pointer().hover((st) => st.bg(O.fg + "12")).tooltip(tip))
      .on_mouse_down("left", (_e, cx) => { cx.stop_propagation(); if (on) { act(); cx.notify(); } })
      .child(svg(`mods/workspace-chrome/${icon}.svg`).size(16).text_color(on ? O.fg + "b3" : O.fg + "40"))
      .when(Boolean(extra), (el) => el.child(extra)));
    const h = navHist();
    const left = pill("top-left").flex_none().w(side).pl(88).pr(6)
      .child(tool("top-nav-toggle", "panel-left", (shared("pipeline.hiveW") ?? 268) > 100 ? "Collapse the sidebar (⌘\\)" : "Expand the sidebar (⌘\\)", true, () => toggleHive()))
      .children([[-1, "chevron-left", "Back (⌘[)"], [1, "chevron-right", "Forward (⌘])"]].map(([step, ic, tip]) => {
        const can = Boolean(h.list[h.i + step]);
        return tool(`top-nav-${step < 0 ? "back" : "fwd"}`, ic, can ? `${tip}: ${h.list[h.i + step].title}` : tip, can, () => navGo(step));
      }))
      // (No "← Back" pill when a ticket or chat fills the page: ‹ beside it, ⌘[ and the page's own ‹ go back.)
      .when(half > 0, (el) => el.child(div().w(1).h(16).mx(4).flex_none().bg(O.fg + "1f"))
        .child(h_flex().id("top-tabs").flex_shrink(1).min_w(0).overflow_hidden().child(this.recentChips(0, half))));
    // (30 tall, centred in the bar: the full 40 read as too tall. Its dropdown grows out of it from the same spot.)
    // (Hidden while its drawer hangs open below: the drawer takes its place.)
    const middle = pill("top-mid", true).flex_none().h(30).px(10).justify_center().child(this.dynIsland())
      .opacity(this.islandDrawerUp() ? 0 : 1).transition("opacity", { duration: 160, easing: "ease-out" });
    const docked = dockOpen(), unseen = shared("pipeline.showsUnseen") ?? 0, wx = this.weatherChip();
    const right = pill("top-right").flex_none().w(side).pl(6).pr(6)
      .when(n > half, (el) => el.child(h_flex().id("top-tabs-r").flex_shrink(1).min_w(0).overflow_hidden().child(this.recentChips(half))))
      .child(div().flex_1().min_w(8))
      .when(Boolean(wx), (el) => el.child(wx))
      .child(tool("top-dock", "panel-right", docked ? "Close the right panel (])" : "Open the right panel (])", true, () => run("layout.toggle", { id: "dock" }),
        unseen > 0 ? div().absolute().top(1).right(1).min_w(14).h(14).px(3).rounded_full().bg(O.needs).flex().items_center().justify_center()
          .text_size(9).font_semibold().text_color("#ffffff").child(String(unseen)) : null));
    return div().id("top-bar").size_full().relative().font_family(SANS)
      .on_size_change((size, cx) => {
        if (Math.abs((this.topW ?? 0) - size.width) > 0.5) { this.topW = size.width; cx.notify(); }
        if (Math.abs((shared("pipeline.winW") ?? 0) - size.width) > 1) setShared("pipeline.winW", Math.round(size.width));
      })
      .on_mouse_move((e, cx) => this.chipDragMove(e, cx))
      .on_mouse_up("left", (_e, cx) => this.endChipDrag(cx)).on_hover((hv, cx) => { if (!hv && this.rcDrag) { this.rcDrag = null; cx.notify(); } })
      .child(div().absolute().top(0).bottom(0).left(0).flex().child(left))
      .child(div().absolute().top(0).bottom(0).left(0).right(0).flex().justify_center().items_center().child(middle))
      .child(div().absolute().top(0).bottom(0).right(0).flex().justify_end().child(right));
  }

  renderView(cx) {
    if (props()?.palette) return palettePage(this);
    // The work side's strip clears the window buttons only when the nav is shut (they're over the nav otherwise).
    if (props()?.part === "drag" && props()?.where === "title") this.topStart();
    if (props()?.part === "drag" && props()?.where === "title") return this.topBar();
    if (props()?.part === "drag") return h_flex().size_full().items_center().gap(4).min_w(0).overflow_hidden()
      .on_mouse_move((e, cx) => this.chipDragMove(e, cx))
      .on_mouse_up("left", (_e, cx) => this.endChipDrag(cx)).on_hover((h, cx) => { if (!h && this.rcDrag) { this.rcDrag = null; cx.notify(); } })
      // The top bar (where: "title") has the window buttons inside it: its chips start past them.
      .pl(props()?.where === "hive" ? 76 : props()?.where === "work" && !this.navShut ? 12 : props()?.where === "gap" ? 0 : 88).pr(8)
      .when(props()?.where === "work", (el) => el.child(this.recentChips()));

    this.renderCx = cx;
    if (!props()?.part || props().part === "main") this.liveTick(cx);
    const t = theme();
    const sv = shared("pipeline.view");
    // The panel the rail opens beside itself when hovered: the full nav, solid, over the page.
    // (Herdr places it level with the rail's block; the rail's card sits 4px inside that, so this does too.)
    // It slides in from the rail and fades up each time it opens. (This copy isn't drawn while shut, so
    // it can miss the shutting: the rail, always drawn, stamps each opening in "pipeline.peekOpenAt".)
    const openedAt = props()?.part === "peek" ? shared("pipeline.peekOpenAt") ?? 0 : 0;
    if (props()?.part === "peek" && openedAt !== this.peekSeenAt) {
      this.peekSeenAt = openedAt; this.peekIn = false;
      this.peekT = cx.timer.after(16, (cx) => { this.peekIn = true; cx.notify(); });
    }
    // (Square, in the window's own background, as the sidebar it slides out of: not a rounded card.)
    if (props()?.part === "peek") return v_flex().size_full().min_h(0).child(mouseBack(v_flex().id("hive-peek"), this).relative().flex_1().min_h(0).pt(12).overflow_hidden()
      // Shut, Herdr keeps it a moment (herdr.peek already null) while it slides back.
      .left(this.peekIn && peeking() ? 0 : -14).opacity(this.peekIn && peeking() ? 1 : 0)
      .transition("left", { duration: 220, easing: "ease-out" }).transition("opacity", { duration: 180, easing: "ease-out" })
      .bg(SOLIDS[this.appBackdrop()] ?? O.page).border_r(1).border_color(O.border).shadow_lg().font_family(SANS).text_size(T.base).text_color(O.fg)
      .child(this.sidebar(t, shared("pipeline.side") ?? {}, "full")));
    // Light copies (a header, a menu, a chat list) only draw: they don't follow the view or start queens.
    const light = Boolean(props()?.chatBar || props()?.paneBar || props()?.docked || props()?.panelMenu || props()?.part === "chats");
    if (!light && props()?.part !== "pane" && sv && sv !== this.tab) { this.tab = sv; this.ensureQueen(sv); }
    if (props()?.part === "sidebar") {
      this.finishQueenTab();
      if (this.pendingFocus && panes().some((p) => p.terminal === this.pendingFocus)) { run("pane.focus", { terminal: this.pendingFocus }); this.pendingFocus = null; }
    }
    // The right panel's header copy also draws its rail: narrow (the panel at its 76px stop), the chat
    // under it is hidden and the header becomes a column of chat faces.
    const railSide = props()?.side === "left" ? "left" : props()?.side === "center" ? null : "right";
    if (railSide && (props()?.chatBar || props()?.paneBar || props()?.docked)) {
      // The panel's width is the header's own (measured below): the layout's size is the file's, not
      // the width it's been dragged to.
      const inner = this.dockRailOn ? this.dockRail(railSide)
        : props()?.tabsBar ? this.tabsBar()
        : props()?.chatBar ? this.chatBar(props().chatBar)
        : props()?.paneBar ? this.paneBar(props().paneBar, railSide)
        : this.emptyPanel(railSide);
      return div().id("dock-head").size_full().on_size_change((size, cx) => this.dockWidth(size.width, railSide, cx)).child(inner);
    }
    if (props()?.panelMenu) return this.panelMenuView(props().panelMenu);
    if (props()?.part === "chats") return this.chatList(props().side ?? "right");
    if (props()?.part === "agents") return this.agentsList(props().side ?? "left");
    if (props()?.part === "prs") return prList(this);
    // The header over each half of a split right panel (righttabs.js).
    if (props()?.part === "paneHead") return this.paneHead(props().pane);
    if (props()?.part === "newtab") return this.walkPage(() => this.newTabPage(cx));
    if (props()?.part === "calendar") return this.walkPage(() => this.calendarPage(cx));
    if (props()?.part === "pr") return this.walkPage(() => prPanel(this, cx, props()));
    if (props()?.part === "show") return showPage(this, props().show, props().side);
    if (props()?.part === "code") return this.codePage(cx);
    if (props()?.part === "session") return v_flex().id("session-pane").size_full().min_h(0).bg(NEUTRAL[900]).rounded_b(18).font_family(SANS).text_color(O.fg)
      .child(transcriptPage(this, cx, props().session, { pane: true }));
    if (props()?.chatBar) return this.chatBar(props().chatBar);
    if (props()?.ticketBar) return this.ticketBar(props().ticketBar);
    if (props()?.paneBar) return this.paneBar(props().paneBar, props().side ?? "right");
    if (props()?.docked) return this.emptyPanel(props()?.side ?? "right");
    if (props()?.agentPanel) return this.agentPanelView();
    // A popout asked for its chat full screen (or its terminal). The popout closes as it asks, so the
    // sidebar copy (always alive) does it.
    const full = shared("pipeline.openChat");
    if (props()?.part === "sidebar" && full && full.at !== this.fullAt) {
      this.fullAt = full.at;
      if (Date.now() - full.at < 10000) {
        if (full.terminal) this.focus(full.addr);
        else if (full.role === "queen") this.openQueen(full.project, cx, full.addr, full.queen);
        else this.openChatTab(full, cx);
      }
    }
    if (props()?.part === "sidebar") {
      const cards = this.cards();
      // A ticket asked for from a panel or the ticket window: the board copy may be hidden, so open it here.
      const want = shared("pipeline.openTicket");
      if (want) {
        setShared("pipeline.openTicket", null);
        this.openTicket(cards.find((x) => x.id === want.id) ?? { id: want.id, title: want.title ?? "", url: want.url, phase: "todo", prs: [], tracked: false }, want);
      }
      const waiting = cards.filter((c) => c.you || c.stuck).length + this.hiveNames().filter((n) => this.plans[n]?.needs).length;
      const side = this.sideData(cards, waiting, cards.filter((c) => c.phase !== "todo" && c.phase !== "shipped").length);
      const packed = JSON.stringify(side);
      if (packed !== this.packedSide) { this.packedSide = packed; setShared("pipeline.side", side); }
      // Dragged narrower than COLLAPSE_AT: collapse it, and put its width back for when it returns.
      // The nav sits straight on the window's background (as Linear's does): no box, fill or border.
      const navCard = (id) => mouseBack(v_flex().id(id), this).relative().size_full().min_h(0).pt(8).overflow_hidden().font_family(SANS).text_size(T.base).text_color(O.fg);
      return navCard("hive-root")
        .on_size_change((size, cx) => {
          // Rail or full nav: the full one as soon as it's wider than the rail, so opening slides the list
          // out from behind the icons (the full nav keeps its width and is clipped meanwhile); the icons sit in
          // the same spot in both, so the switch doesn't move them.
          const compact = size.width < RAIL_MAX;
          if (Math.abs((shared("pipeline.hiveW") ?? -1) - size.width) > 1) setShared("pipeline.hiveW", Math.round(size.width));
          this.wantCompact = compact;
          if (compact !== this.compact) { this.compact = compact; cx.notify(); }
          // Herdr snaps the sidebar (layout snap) and closes it itself; this only catches a layout without snap.
          if (findNode(herdrLayout(), "hive")?.snap || size.width >= COLLAPSE_AT || this.collapsing || hiveHidden()) return;
          this.collapsing = true;
          toggleHive();
          run("layout.resize", { id: "hive", px: SIDEBAR_W });
          this.collapseDone = this.renderCx?.timer.after(400, () => { this.collapsing = false; });
        })
        .child(this.sidebar(t, side))
        .children([this.themeFadeEl()].filter(Boolean));
    }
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
    // A project removed or put back in another copy: read the projects again (the side list comes from here).
    const hivesAt = shared("pipeline.hivesAt") ?? 0;
    if (hivesAt !== (this.hivesSeen ?? 0)) { this.hivesSeen = hivesAt; this.refreshPlans(cx); }
    const reopen = shared("pipeline.openTicket");
    if (reopen) {
      setShared("pipeline.openTicket", null);
      // A relation or sub-issue from the ticket window may not be on the board: open it anyway.
      const card = this.cards().find((x) => x.id === reopen.id) ?? { id: reopen.id, title: reopen.title ?? "", url: reopen.url, phase: "todo", prs: [], tracked: false };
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
    if (props()?.part === "main") this.matchDock();
    // A queen started for a chat: dock her chat as soon as she's running.
    const wanted = this.queenChatWanted, qa = wanted && this.queenAgent(wanted);
    if (props()?.part === "main" && qa && liveBots().has(qa.addr)) { this.queenChatWanted = null; this.renderCx.timer.after(0, () => this.popQueen(wanted)); }
    // The boards as a page on the left: that's just the sidebar (put it back as itself).
    const leftView = shared("pipeline.side.left");
    if (props()?.part === "main" && leftView?.kind === "page" && leftView.page === "boards" && !this.healingLeft) {
      this.healingLeft = true;
      this.renderCx.timer.after(0, () => { Promise.resolve(this.closeSide("left")).finally(() => { this.healingLeft = false; }); });
    }
    if (props()?.part === "main") { this.tabOps(); this.publishPanel(); this.swapOps(); }
    const op = shared("pipeline.sideOp");
    if (props()?.part === "main" && op?.at && op.at > (this.opSeen ?? this.bornAt ?? 0)) {
      this.opSeen = op.at;
      this.renderCx.timer.after(0, () => {
        if (op.op === "open" && this.projectPr(op.view)) return;
        if (op.op === "open") this.openSide(op.side, op.view);
        else if (op.op === "close") this.closeSide(op.side);
        else if (op.op === "swap") this.swapSide(op.side, op.view);
        else if (op.op === "center") this.openCenter(op.view.agent, op.side);
        else if (op.op === "ticket") this.ticketCenter(op.view.ticket, op.view.overview);
        else if (op.op === "chat") this.popChat(op.view.agent, { wide: op.side === "wide" });
      });
    }
    // "Chat with the bot that did this ticket" (the PR view): its builder (else its latest bot), its
    // chat in the right panel; you stay on the page you're on.
    const chatAsk = shared("pipeline.chatTicket");
    if (props()?.part === "main" && chatAsk?.at && chatAsk.at > (this.chatTkSeen ?? this.bornAt ?? 0)) {
      this.chatTkSeen = chatAsk.at;
      this.renderCx.timer.after(0, (cx) => {
        const mine = this.agentData(this.cards()).filter((a) => a.ticket === chatAsk.id);
        const rank = (a) => (a.role === chatAsk.role ? 0 : a.role === "builder" ? 1 : 2) * 10 + (a.live ? 0 : 1);
        const a = mine.filter((x) => x.live || this.sessionOf(x)?.id).sort((x, y) => rank(x) - rank(y))[0];
        if (a) this.openAgent(a, shared("pipeline.side"), cx, { stay: true });
        else notify({ title: "No bot to talk to", body: `${chatAsk.id} has no bot with a chat yet.`, level: "info" });
      });
    }
    const pickAsk = shared("pipeline.pickSide");
    if (props()?.part === "main" && pickAsk?.at && pickAsk.at > (this.pickSeen ?? this.bornAt ?? 0)) { this.pickSeen = pickAsk.at; this.islandMenu = `pick-${pickAsk.side}`; }
    const swapAsk = shared("pipeline.swap");
    if (props()?.part === "main" && swapAsk?.at && swapAsk.at > (this.swapSeen ?? this.bornAt ?? 0)) {
      this.swapSeen = swapAsk.at;
      this.renderCx.timer.after(0, () => { this.swapSlots(swapAsk.from, swapAsk.to); });
    }
    const bAsk = shared("pipeline.boardAsk");
    if (props()?.part === "main" && bAsk?.at && bAsk.at > (this.bAskSeen ?? this.bornAt ?? 0)) {
      this.bAskSeen = bAsk.at;
      if (bAsk.scope) { this.ticketScope = bAsk.scope; try { localStorage.setItem("ticketScope", bAsk.scope); } catch {} }
      if (bAsk.view) this.setBoardView("all", bAsk.view);
      if (bAsk.sort) { this.sortBy = bAsk.sort; try { localStorage.setItem("sortBy", bAsk.sort); } catch {} }
      if (bAsk.ms !== undefined) { this.msFilter = bAsk.ms; try { localStorage.setItem("msFilter", bAsk.ms); } catch {} }
    }
    const goAsk = shared("pipeline.goScope");
    if (props()?.part === "main" && goAsk?.at && goAsk.at > (this.goSeen ?? this.bornAt ?? 0)) { this.goSeen = goAsk.at; this.go(goAsk.scope, goAsk.page ?? this.pageOf()); }
    const shut = props()?.part === "main" && hiveHidden();
    const shutRight = props()?.part === "main" && !dockOpen();
    // A side panel's list of chats.
    if (props()?.part === "chats") return this.chatList(props().side ?? "right");
    if (props()?.part === "agents") return this.agentsList(props().side ?? "left");
    if (props()?.part === "prs") return prList(this);
    // The header over each half of a split right panel (righttabs.js).
    if (props()?.part === "paneHead") return this.paneHead(props().pane);
    if (props()?.part === "newtab") return this.walkPage(() => this.newTabPage(cx));
    if (props()?.part === "calendar") return this.walkPage(() => this.calendarPage(cx));
    if (props()?.part === "pr") return this.walkPage(() => prPanel(this, cx, props()));
    if (props()?.part === "show") return showPage(this, props().show, props().side);
    if (props()?.part === "code") return this.codePage(cx);
    if (props()?.part === "session") return v_flex().id("session-pane").size_full().min_h(0).bg(NEUTRAL[900]).rounded_b(18).font_family(SANS).text_color(O.fg)
      .child(transcriptPage(this, cx, props().session, { pane: true }));
    // The bottom bar on its own (under an agent's session in the centre).
    if (props()?.part === "island") return div().id("island-root").size_full().relative().font_family(SANS).text_size(T.base).text_color(O.fg)
      .child(this.island(cards, mine.length + hiveNeeds.length, side));
    if (props()?.islandInfo) return this.islandInfo();
    if (props()?.needsMenu) return this.walkNeedsMenu(t, mine, hiveNeeds.length ? hiveNeeds : (shared("pipeline.side")?.hiveNeeds ?? []));
    // A side panel's page: just that page, on the panel's card.
    if (props()?.part === "pane" && (this.paneW ?? 999) < 170) return v_flex().id("pane-root").relative().size_full().min_h(0).rounded(18).bg(NEUTRAL[900])
      .on_size_change((size, cx) => { if (Math.abs((this.paneW ?? 0) - size.width) > 0.5) { this.paneW = size.width; cx.notify(); } })
      .on_mouse_down("right", (_e, cx) => { cx.stop_propagation(); this.panelMenu(props().side); })
      .child(this.dockRail(props().side));
    if (props()?.part === "pane") return v_flex().id("pane-root").relative().size_full().min_h(0).font_family(SANS).text_size(T.base).text_color(O.fg)
      .rounded(18).bg(NEUTRAL[900]).pt(14)
      .on_mouse_move((e, cx) => this.trackGrab(e, cx))
      .on_hover((h, cx) => { if (!h && this.grabNear) { this.grabNear = 0; cx.notify(); } })
      .child(this.grabHandle((PROJECT_PAGES.concat(ALL_PAGES).find(([k]) => k === props().page) ?? [0, props().page === "needs" ? "Needs you" : props().page === "boards" ? "Boards" : "Board"])[1]))
      .on_size_change((size, cx) => { if (Math.abs((this.paneW ?? 0) - size.width) > 0.5) { this.paneW = size.width; cx.notify(); } })
      .on_mouse_down("right", (_e, cx) => { cx.stop_propagation(); this.panelMenu(props().side); })
      .on_mouse_up("left", (_e, cx) => { if (this.dropHere()) cx.notify(); })
      .child(props().page === "boards" ? this.sidebar(t, side) : this.pageIn(this.mainView(t, cards, mine, hiveNeeds, phases)))
      .children([this.dropMark(), this.landedMark()].filter(Boolean));
    return mouseBack(v_flex().id("board-root"), this)
      .size_full()
      .when(shut || shutRight, (el) => el
        .on_mouse_move((e, cx) => {
          const x = e.local_position?.x ?? 999, w = e.bounds?.width ?? 0;
          if (this.reviving) {
            // Dragged out: open it at the pointer's width.
            const pulled = this.reviving === "left" ? x : w - x;
            if (pulled > 60) {
              const side = this.reviving;
              this.reviving = null;
              const px = Math.round(Math.max(side === "left" ? 268 : 380, pulled + 20));
              if (side === "left") { toggleHive(); run("layout.resize", { id: "hive", px: Math.min(600, px) }); }
              else this.reopenRight(Math.min(900, px));
              cx.notify();
            }
            return;
          }
          const near = (d) => Math.round(Math.max(0, Math.min(1, 1 - d / 48)) * 10) / 10;
          const l = shut ? near(x) : 0, r = shutRight && w > 0 ? near(w - x) : 0;
          if (l !== this.leftNear || r !== this.rightNear) { this.leftNear = l; this.rightNear = r; cx.notify(); }
        })
        .on_hover((hovered, cx) => { if (!hovered && (this.leftNear || this.rightNear)) { this.leftNear = 0; this.rightNear = 0; cx.notify(); } })
        .on_mouse_up("left", (_e, cx) => {
          // A press that didn't drag: a click, so open it at its last width.
          if (this.reviving === "left") toggleHive();
          else if (this.reviving === "right") this.reopenRight();
          this.reviving = null;
          cx.notify();
        }))
      .min_h(0)
      .relative()
      .font_family(SANS)
      .text_size(T.base)
      .text_color(O.fg)
      .child(h_flex().flex_1().min_h(0).items_start()
        .when(props()?.part !== "main", (el) => el.child(this.sidebar(t, side)))
        .child(v_flex().id("main-area").flex_1().min_w(0).h_full().min_h(0).relative()
          // Pages pad 12px each side (the clipped strip is only padding): pulled 12 toward an open panel,
          // which keeps its own 4px gap, and 8 toward the window edge when it's shut, so a page's boxes
          // sit 4px from whatever is beside them, as the panels do.
          .when(props()?.part === "main", (el) => el.ml(hiveHidden() ? -8 : -12).mr(dockOpen() ? -12 : -8))
          .on_size_change((size, cx) => {
            const was = this.mainSize?.width ?? 0;
            this.mainSize = size;
            if ((was < 720) !== (size.width < 720) || (was < 480) !== (size.width < 480)) cx.notify();
          })
          .on_click((_e, cx) => { if (this.islandMenu) { this.islandMenu = null; cx.notify(); } })
          .when(props()?.part === "main", (el) => el.children([this.backdropFade()].filter(Boolean)))
          .child(this.pageIn(this.mainView(t, cards, mine, hiveNeeds, phases)))
          .child(this.island(cards, mine.length + hiveNeeds.length, side))
          .children([this.boardsDrop()].filter(Boolean))
          .on_mouse_up("left", (_e, cx) => { if (this.dropHere()) cx.notify(); })
          .children([this.dropMark(), this.landedMark(), this.themeFadeEl()].filter(Boolean))
          // (Last, so it's over the page: the hidden nav's edge and the nav it slides out.)
          .children(props()?.part === "main" ? this.edgeNav(t, side) : []))
)
      .children(this.approvalDropdown(cards))
      .when(shut, (el) => el.child(this.reviveEdge("left")))
      .when(shutRight, (el) => el.child(this.reviveEdge("right")))
;
  }

  // ── Sidebar ─────────────────────────────────────────────────────────────
  // Needs you, Board, Bots; then each project (with its progress and queen); No project; and the
  // bots running now. The picked one fills the right.
  // Every bot of the pipeline, live or not: queens, then each ticket's bots by role.
  agentData(cards) {
    const live = liveBots();
    const statusOf = new Map([...terminals().map((k) => [k.address, k.status]), ...agents().map((a) => [a.address, a.status])]);
    const out = [];
    for (const name of this.hiveNames()) {
      const plan = this.plans[name];
      if (plan?.lead) out.push({ key: `q-${projectSlug(name)}`, project: name, ticket: null, title: null, role: "queen", who: plan.queen ?? "Queen", robot: null, queen: plan.queen ?? null,
        addr: plan.lead, live: live.has(plan.lead), status: statusOf.get(plan.lead) ?? null, doing: this.queenLine(plan, this.queenState(plan)) });
      for (const [ms, addr] of Object.entries(plan?.captains ?? {})) {
        const who = plan.captain_names?.[ms] ?? "Captain";
        out.push({ key: `cap-${projectSlug(name)}-${projectSlug(ms)}`, project: name, ticket: milestoneShort(ms), title: ms, role: "captain", who, robot: who,
          addr, live: live.has(addr), status: statusOf.get(addr) ?? null, doing: `Shipping ${ms}` });
      }
      // Scouts out on a question for this project (pipe scout): until they report and end.
      for (const r of (plan?.research ?? []).filter((x) => x.status === "running" && x.addr)) {
        out.push({ key: `scout-${r.id}`, project: name, ticket: r.ticket ?? null, title: r.question, role: "scout", who: r.scout, robot: r.scout,
          addr: r.addr, live: live.has(r.addr), status: statusOf.get(r.addr) ?? null, doing: `Researching · ${r.question}` });
      }
    }
    for (const c of cards.filter((x) => x.tracked)) {
      const k = c.raw;
      for (const role of [...ROLE_ORDER, ...Object.keys(k.agents ?? {}).filter((r) => !ROLE_ORDER.includes(r))]) {
        const addr = k.agents?.[role];
        if (!addr) continue;
        out.push({ key: `${k.id}-${role}`, project: c.project, ticket: k.id, title: c.title, role, who: k.robots?.[role] ?? ROLES_SHORT[role] ?? role, robot: k.robots?.[role] ?? null,
          prs: role === "builder" ? (k.prs ?? []).map((p) => ({ url: p.url, base: p.base })) : [],
          addr, live: live.has(addr), status: statusOf.get(addr) ?? null, doing: c.label, phase: c.phase, stage: c.stage });
      }
    }
    return out;
  }

  sideData(cards, needCount, inFlight) {
    const agentsAll = this.agentData(cards);
    return {
      needCount, inFlight,
      // The queens' questions counted in needCount, for the Needs you dropdown (a fresh copy, which
      // hasn't read the projects yet: it showed nothing while the bar said 1).
      hiveNeeds: this.hiveNames().map((n) => [n, this.plans[n]?.needs]).filter(([, nd]) => nd),
      // Each place's colour, as the nav shows it (for ⌘K, which can't read backdrops itself).
      tints: (() => {
        const tt = (k) => BACKDROP_TINT[this.backdropOf(k)] ?? O.fg;
        return { needs: tt("needs"), tickets: tt("board"), prs: tt("prs"), projects: tt("projects"), agents: tt("agents"), assistants: tt("assistants"),
          settings: O.fg, byProject: Object.fromEntries(this.hiveNames().map((n) => [n, tt(n)])) };
      })(),
      standupNew: this.standup?.status === "drafted" && this.standup?.date === ymd() && (() => { try { return localStorage.getItem("standupDone") !== this.standup.date; } catch { return true; } })(),
      loose: cards.filter((c) => !c.project && c.phase !== "shipped").length,
      projects: this.hiveNames().map((name) => {
        const plan = this.plans[name];
        const tickets = plan?.tickets ?? [];
        return { name, done: tickets.filter((x) => x.done).length, total: tickets.length, finished: plan?.phase === "done",
          // What its Needs you page lists: the queen's question, and its cards that need you or whose bot is stuck.
          needs: (plan?.needs ? 1 : 0) + cards.filter((c) => c.project === name && (c.you || c.stuck)).length,
          state: this.queenState(plan), lead: plan?.lead ?? null, queen: plan?.queen ?? null };
      }),
      // (Each with its Claude session's id, so Chats can show a bot's conversation as one of its chats.)
      agents: agentsAll.filter((a) => a.live).map(({ key, project, ticket, role, who, addr, status, queen, robot, waiting, stage }) => ({ key, project, ticket, role, who, addr, status, queen, robot, waiting, stage,
        session: (() => { try { const x = this.sessionOf({ role, project, ticket }); return typeof x === "string" ? x : x?.id ?? null; } catch { return null; } })() })),
    };
  }

  // The left panel: the app's navigation, flat on the backdrop. The five places (Home, Tickets, PRs,
  // Projects, Agents) with counts; the one you're in opens to what's inside it (Home's Inbox; Tickets'
  // pages; the PRs to review; the projects, the open one with its pages; the running agents). Collapsed
  // (the rail): the places' icons with badges. A click asks the main board to go there.
  sidebar(t, side, mode = null) {
    const sd = shared("pipeline.side") ?? {};
    const compact = mode ? mode === "rail" : props()?.part === "sidebar" && Boolean(this.compact);
    const scope = this.scopeOf(), page = this.pageOf();
    const names = this.hiveNames();
    const go = (sc, pg) => setShared("pipeline.goScope", { scope: sc, page: pg, at: Date.now() });
    const here = names.includes(scope) || scope === "unsorted" ? "projects" : scope === "all" ? (page === "assistants" || page === "system" || page === "asks" || page === "releases" ? page : "tickets") : scope;
    // The rail's hover panel lists the place whose icon the pointer is on ("pipeline.peekPlace").
    // (Shutting, it keeps the list it had while it slides away.)
    const place = props()?.part !== "peek" ? here : peeking() || !this.peekLast ? (this.peekLast = shared("pipeline.peekPlace") ?? here) : this.peekLast;
    const prs = shared("pipeline.deskPrs") ?? [];
    const agents = sd.agents ?? [];
    const waitingAgents = agents.filter((a) => a.status === "blocked").length;
    // Needs you counts the bots' ✋s (every board) and any Claude session waiting on Dylan.
    const sessNeeds = sessionNeeds().length;
    const PLACES = [
      // (Needs you isn't a place: the top bar's pill opens what's waiting as a dropdown.)
      ["tickets", "My issues", "pipeline-board/icons/ticket", 0, false, () => go("all", "board")],
      // Asks: everything waiting on you, on its own page (the top bar's drawer is the quick look).
      ["asks", "Asks", "pr-review/icons/status-review", sd.needCount ?? 0, (sd.needCount ?? 0) > 0, () => go("all", "asks")],
      // Releases: every release across projects, its named steps; a dot when one is waiting on you.
      ["releases", "Releases", "pr-review/icons/version", 0, false, () => go("all", "releases")],
      ["prs", "Reviews", "pr-review/icons/pr", prs.length, false, () => go("prs", "review")],
      ["projects", "Projects", "pr-review/icons/project", names.length, false, () => go("projects", "projects")],
      ["agents", "Chats", "pipeline-board/icons/chat", agents.length, waitingAgents > 0, () => { setShared("pipeline.sessSel", null); go("agents", "running"); }],
      // Assistants: scheduled helpers (the standup draft); a dot while today's draft is waiting.
      ["assistants", "Assistants", "pipeline-board/icons/bot", sd.standupNew ? 1 : 0, Boolean(sd.standupNew), () => go("all", "assistants")],
    ];
    // Dylan's order (dragged in the nav; shared, so it's saved and the rail follows). Places it doesn't
    // name yet keep their default spot after the ones it does.
    // ("pipeline.navOrder" is grouped: an older list keeps its order under "top", the places under "places".)
    const orders = shared("pipeline.navOrder");
    const saved = Array.isArray(orders?.places) ? orders.places : [];
    const home = Object.fromEntries(PLACES.map(([k], i) => [k, i]));
    const rank = (k) => (saved.indexOf(k) >= 0 ? saved.indexOf(k) : saved.length + home[k]);
    PLACES.sort((a, b) => rank(a[0]) - rank(b[0]));
    // The rows the remote walks (remote.js), in order; the one it's on is ringed while the nav has the keyboard.
    const mine = props()?.part === "sidebar";
    const rows = mine ? PLACES.map(([key, , , , , onClick]) => ({ id: `nav-${key}`, go: onClick, on: place === key })) : null;
    if (mine) {
      const nk = shared("pipeline.navKey");
      if (nk && nk.at > (this.navKeyAt ?? this.bornAt ?? 0)) { this.navKeyAt = nk.at; this.navPend = (this.navPend ?? 0) + nk.d; }
    }
    const kb = (id) => mine && this.navCur === id && Boolean(this.zoneFocus?.is_focused());
    // Dragging a place: a press on its heading (or rail icon) arms it; moving 5px picks it up, and the
    // place under the pointer shows a line where it will land; letting go there moves it.
    const drag = this.navDrag;
    const grab = (key) => (el) => el.on_mouse_down("left", (e) => { this.navDrag = { key, x0: e.position.x, y0: e.position.y, moving: false, over: null, after: false, t0: Date.now() }; });
    // { horizontal: true } for a row (the icon header): before/after and the 5px pick-up go by x, not y.
    const dropZone = (key, { horizontal = false } = {}) => (el) => el.on_mouse_move((e, cx) => {
      const d = this.navDrag;
      if (!d) return;
      if (!d.moving && Math.abs(horizontal ? e.position.x - (d.x0 ?? e.position.x) : e.position.y - d.y0) < 10) return;
      const after = horizontal ? (e.local_position?.x ?? 0) > (e.bounds?.width ?? 0) / 2
        : (e.local_position?.y ?? 0) > (e.bounds?.height ?? 0) / 2;
      if (d.moving && d.over === key && d.after === after) return;
      d.moving = true; d.over = key; d.after = after;
      cx.notify();
    });
    const dropLine = (key, after) => (drag?.moving && drag.over === key && drag.after === after && drag.key !== key
      ? div().h(2).mx(6).rounded_full().bg(tintOf(drag.key)) : null);
    // The same, for a row: a short upright line at the icon's left or right edge (absolute, so the row doesn't shift).
    const dropBar = (key, after) => (drag?.moving && drag.over === key && drag.after === after && drag.key !== key
      ? div().absolute().top(6).w(2).h(24).rounded_full().bg(tintOf(drag.key)).when(after, (el) => el.right(-2)).when(!after, (el) => el.left(-2)) : null);
    const endDrag = (cx) => {
      const d = this.navDrag;
      this.navDrag = null;
      if (!d?.moving) return;
      // Let go where it started: not a move, so the click goes through (a tap that wobbled was swallowed).
      if (!d.over || d.over === d.key) { cx.notify(); return; }
      // The click that ends a drag isn't a click on whatever it ended over.
      this.navDragJust = true;
      this.navDragT = cx.timer.after(60, () => { this.navDragJust = false; });
      if (d.over && d.over !== d.key) {
        const keys = PLACES.map(([k]) => k).filter((k) => k !== d.key);
        keys.splice(keys.indexOf(d.over) + (d.after ? 1 : 0), 0, d.key);
        const all = shared("pipeline.navOrder");
        setShared("pipeline.navOrder", { ...(all && !Array.isArray(all) ? all : {}), places: keys });
      }
      cx.notify();
    };
    // Only a real move (onto another place) holds clicks back; a drag that lost its let-go (it ended off the
    // nav) is dropped after 4s, so the icons never stay stuck.
    const dragging = () => {
      if (this.navDrag && Date.now() - (this.navDrag.t0 ?? 0) > 4000) this.navDrag = null;
      const d = this.navDrag;
      return Boolean((d?.moving && d.over && d.over !== d.key) || this.navDragJust);
    };
    const count = (n, alert) => (n ? div().flex_none().min_w(18).h(18).px(5).rounded_full().flex().items_center().justify_center()
      .bg(alert ? O.needs : O.fg + "14").text_size(T.xs).font_semibold().text_color(alert ? "#ffffff" : O.mutedFg).child(String(n)) : null);

    // A row under the open place. Selected: the nav lists' soft white box (navlist.js), no squiggle.
    const sub = (id, label, on, onClick, right = null, lead = null, tint = this.navTint ?? O.fg) => (this.navNext?.push({ id: `nav-${id}`, go: onClick, on }), h_flex()).id(`nav-${id}`).relative().h(30).pl(lead ? 30 : 36).pr(8).gap(8).items_center().rounded(R.md)
      .cursor_pointer().min_w(0)
      .when(on, (el) => el.bg(O.fg + "1f"))
      .when(!on, (el) => el.hover((st) => st.bg(O.hover)))
      .when(kb(`nav-${id}`), (el) => squiggled(el, `kb-nav-${id}`, (this.kbSz ??= {}), O.fg + "d9", { r: 9, inset: 1, amp: 1, period: 10 }))
      .on_click((_e, cx) => { if (this.navDrag?.moving || this.navDragJust) return; onClick(); cx.notify(); })
      .when(Boolean(lead), (el) => el.child(on ? lead.text_color(tint) : lead))
      .child(div().flex_1().min_w(0).truncate().text_size(T.sm).text_color(on ? O.fg : O.fg + "cc").child(label))
      .when(Boolean(right), (el) => el.child(right));
    // Each place's colour: its background's tint (Tickets → the All-tickets board). Projects keeps its
    // own, whichever project is open. Its selection squiggles and icons take it.
    const tintOf = (key) => BACKDROP_TINT[this.backdropOf(key === "tickets" ? "board" : key)] ?? O.fg;
    // Icons stay neutral; only the selected row's takes its place's colour (sub does that).
    const ico = (path) => svg(`mods/${path}.svg`).size(15).flex_none().text_color(O.fg + "b3");
    const inside = {
      // Needs you: just the place; its tabs (Everything / Bots & queens / Claude sessions) are on the page.
      needs: () => [],
      tickets: () => [["board", "Board"], ...ALL_PAGES].map(([k, l]) =>
        sub(`t-${k}`, l, scope === "all" && page === k, () => go("all", k), k === "needs" ? count(sd.needCount ?? 0, (sd.needCount ?? 0) > 0) : null,
          ico(PAGE_ICONS[k] ?? "pr-review/icons/project"))),
      // PRs: just the place; the PRs page has the lists (Created / To review).
      prs: () => [],
      assistants: () => [],
      system: () => [],
      // Projects: just the place; its page lists every project.
      projects: () => [],
      // Chats: just the place; the Chats page lists them (no list in the nav or the rail's hover menu).
      agents: () => [],
    };
    // What a place lists in the nav: Chats' chats, Reviews' PRs, the projects, Needs you's filters, Tickets' pages.
    const listOf = (place) => {
      this.navTint = tintOf(place);
        const listed = place === "agents" || place === "prs" || place === "tickets" || place === "projects" || place === "settings" || place === "assistants" || place === "asks" || place === "releases";
        const pq = (this.projQ?.value?.() ?? "").trim().toLowerCase();
        const rows = place === "projects" ? names.filter((n) => !pq || n.toLowerCase().includes(pq)).flatMap((n) => {
          // Each project is an accordion of its pages: the one you're in opens by itself (unless you shut
          // it); the chevron opens or shuts any of them; the name goes to its Overview.
          this.projOpen ??= new Set(); this.projShut ??= new Set();
          const slug = projectSlug(n), on = scope === n;
          const open = on ? !this.projShut.has(n) : this.projOpen.has(n);
          const chev = div().id(`npc-${slug}`).size(20).flex_none().rounded(R.sm).flex().items_center().justify_center()
            .hover((st) => st.bg(O.fg + "1f")).tooltip(open ? "Hide its pages" : "Show its pages")
            .on_click((_e, cx) => { cx.stop_propagation(); const set = on ? this.projShut : this.projOpen; if (set.has(n)) set.delete(n); else set.add(n); cx.notify(); })
            .child(svg(`mods/workspace-chrome/chevron-${open ? "down" : "right"}.svg`).size(12).text_color(O.fg + "80"));
          // Its name as in Linear (whole), and Linear's icon in Linear's colour when it has one.
          const head = sub(`np-${slug}`, n, false, () => { this.projShut.delete(n); go(n, "overview"); }, chev, this.linearMark(n, 16) ?? this.scopeCircle(16, n)).tooltip(n);
          const pages = [["overview", "Overview"], ["board", "Board"], ["agents", "Agents"], ["prs", "PRs"], ["releases", "Releases"]].map(([k, l]) =>
            sub(`np-${slug}-${k}`, l, on && ((shared("pipeline.projTabs") ?? {})[n] ?? "overview") === k, () => go(n, k), null, ico(PAGE_ICONS[k] ?? "pr-review/icons/project")).pl(46));
          // (Its pages fade in and down as it opens, out and up as it shuts.)
          return [head, ui.accordion(this, `proj-${slug}`, open, pages)].filter(Boolean);
        })
          : place === "needs" ? [["", "Everything"], ["bots", "Bots & queens"], ["sessions", "Claude sessions"]].map(([k, l]) =>
            sub(`nn-${k || "all"}`, l, (shared("pipeline.needsFilter") ?? "") === k, () => { setShared("pipeline.needsFilter", k); go("needs", "needs"); }))
          : place === "tickets" ? (() => {
            // My issues: how the board shows (Kanban / List), its order, its milestone, then its pages.
            const b = shared("pipeline.boardNow") ?? {};
            const ask = (o) => setShared("pipeline.boardAsk", { ...o, at: Date.now() });
            const head = (id, text) => div().id(id).px(12).pt(10).pb(4).child(ui.label(text));
            const msName = (k) => (k ? (k === "none" ? "No milestone" : this.msNames?.[k] ?? shared("pipeline.boardNow")?.msNames?.[k] ?? k) : "All milestones");
            const allOn = b.scope === "all";
            return [
              head("nt-h-show", "SHOW"),
              ...[["mine", "Mine"], ["all", "All tickets"]].map(([k, l]) => sub(`nsc-${k}`, l, (b.scope ?? "mine") === k, () => { ask({ scope: k }); go("all", "board"); })),
              ...(allOn ? [] : [head("nt-h-view", "VIEW"),
                ...(b.views ?? [["kanban", "Kanban"], ["list", "List"]]).map(([k, l]) => sub(`nv-${k}`, l, (b.view ?? "kanban") === k, () => { ask({ view: k }); go("all", "board"); }))]),
              ...(allOn || (b.view ?? "kanban") !== "graph" ? [head("nt-h-sort", "SORT"),
                ...[["priority", "Priority"], ["recent", "Newest"], ["milestone", "Milestone"]].map(([k, l]) => sub(`ns-${k}`, l, (b.sort ?? "priority") === k, () => { ask({ sort: k }); go("all", "board"); }))] : []),
              ...(!allOn && ((b.msKeys ?? []).length > 1 || b.ms) ? [head("nt-h-ms", "MILESTONE"),
                ...["", ...(b.msKeys ?? [])].map((k) => sub(`nm-${k || "all"}`, msName(k), (b.ms ?? "") === k, () => { ask({ ms: k }); go("all", "board"); }))] : []),
              head("nt-h-pages", "PAGES"),
              ...(inside.tickets?.() ?? []),
            ];
          })()
          : inside[place]?.() ?? [];
        const body = place === "agents" ? sessionsPage(this, this.renderCx, { mode: "list" })
          : place === "tickets" ? this.ticketsNav()
          : place === "prs" ? reviewsPage(this, this.renderCx, { mode: "list" })
          : place === "assistants" ? this.assistantsNav()
          // Asks: the list in the nav (grouped, batch picks); the picked one opens on the page.
          : place === "asks" ? asksNav(this, this.renderCx)
          : place === "releases" ? this.releasesNav()
          // Settings as the other side lists: its title, then its sections (the page shows the one picked).
          : place === "settings" ? v_flex().id("settings-nav").size_full().min_h(0)
            .child(h_flex().flex_none().h(32).mx(10).mt(10).mb(4).pl(4).items_center().text_size(T.lg).font_semibold().text_color(O.fg).child("Settings"))
            .child(navList("settings-list").children(SETTINGS_TABS.map(([k, l, ic]) => {
              const on = (shared("pipeline.settingsTab") ?? "general") === k;
              const pick = () => { setShared("pipeline.settingsTab", k); if (scope !== "settings") go("settings", "settings"); };
              return navRow(`st-${k}`, { on, lead: svg(`mods/${ic}.svg`).size(14).text_color(on ? O.fg : O.mutedFg), go: pick })
                .on_click((_e, cx) => { pick(); cx.notify(); }).child(navTitle(l, { on }));
            })))
          // Projects as the other side lists: its title and search at the top, the projects under it.
          : place === "projects" ? v_flex().id("proj-nav").size_full().min_h(0)
            .child(navTop(navSearch("proj-search", this.projQ, { title: "Projects" })))
            .child(navList("proj-list").children(rows.length ? rows : [navNote(pq ? "No project matches." : "No projects yet.")]))
          : v_flex().gap(2).children(rows.length ? rows : [div().px(12).py(8).text_size(T.sm).text_color(O.mutedFg).child("It's all on the page.")]);
      return { listed, body };
    };
    // Search, under the places on the rail (as Linear's nav has it): opens ⌘K's search.
    const searchIcon = (id) => div().id(id).size(32).flex_none().rounded(R.md).flex().items_center().justify_center().cursor_pointer()
      .tooltip("Search (⌘K)").hover((st) => st.bg(O.fg + "12"))
      .on_hover((h) => { if (h) run("layout.peek_close"); })
      .on_click((_e, cx) => { cx.stop_propagation(); openPalette(); })
      .child(svg("mods/workspace-chrome/search.svg").size(16).text_color(O.fg + "b3"));
    // The rail's icon (hovering the rail opens the whole nav over the page, so no menu of its own).
    const railIcon = (key, icon, n, alert, onClick) => div().id(`nav-${key}`).size(32).relative().rounded(R.md).flex().items_center().justify_center().cursor_pointer()
      // On an icon, the hover panel lists that place; on the rail between icons, the place you're on.
      // (Assistants has no list: hovering it shuts the hover panel rather than opening an empty one.)
      // (System has no list: hovering it shuts the hover panel rather than opening an empty one.)
      .when(key === "system", (el) => el.tooltip("System"))
      .on_hover((h, cx) => {
        if (h && key === "system") { this.iconOver = null; run("layout.peek_close"); return; }
        if (h) { this.iconOver = key; if (shared("pipeline.peekPlace") !== key) setShared("pipeline.peekPlace", key); return; }
        if (this.iconOver === key) this.iconOver = null;
        this.iconT = cx.timer.after(60, () => { if (!this.iconOver && this.railOver && shared("pipeline.peekPlace") != null) setShared("pipeline.peekPlace", null); });
      })
      .when(place === key, (el) => el.bg(O.fg + "26").border(1).border_color(O.fg + "2e"))
      .when(place !== key, (el) => el.hover((st) => st.bg(O.fg + "12")))
      .when(true, grab(key)).when(true, dropZone(key))
      .on_click((_e, cx) => { if (dragging()) return; onClick(); cx.notify(); })
      .child(svg(`mods/${icon}.svg`).size(16).text_color(place === key ? O.fg : O.fg + "b3"))
      .when(key === "asks" && n > 0, (el) => el.child(div().absolute().top(3).right(3).child(ui.dot(alert ? O.needs : O.fg + "aa", 7))));
    // Collapsed (the rail): each place's icon; hovering it opens a small menu of what's inside (the
    // same rows as the open nav), so a sub-page is one click away without opening the panel.
    // The rail has no list, unless hovering it opens the whole nav: then the lists live there and pages don't repeat them.
    const railLists = this.navIcons();
    if (compact && shared("pipeline.navWide") !== railLists) setShared("pipeline.navWide", railLists);
    // With the icon header, the rail's menu is the place's whole list (what the open nav shows),
    // beside the rail; it's only built while it's up.
    const railList = (key, label, n, alert) => {
      const up = (this.navUp ?? {})[key] || this.navIn === key;
      const { listed, body } = up ? listOf(key) : { listed: false, body: div() };
      return v_flex().id(`navmc-${key}`).relative().ml(8).w(300).h(560).max_h(560)
        .left(up ? 0 : -10).opacity(up ? 1 : 0)
        .transition("left", { duration: 200, easing: "ease-out" }).transition("opacity", { duration: 160, easing: "ease-out" })
        .on_hover((h, cx) => { this.navIn = h ? key : null; if (!h) { this.navUp ??= {}; this.navUp[key] = false; } cx.notify(); })
        .pt(10).rounded(R.box).bg(O.card).border(1).border_color(O.cardEdge).shadow_lg().overflow_hidden().text_color(O.fg)
        .child(h_flex().px(14).pb(8).gap(8).items_center()
          .child(div().flex_1().text_size(T.sm).font_semibold().child(label))
          .when(n > 0, (el) => el.child(count(n, alert))))
        .child(div().flex_none().h(1).mx(8).mb(6).bg(O.border))
        .child(listed ? v_flex().id(`navml-${key}`).flex_1().min_h(0).child(body)
          : v_flex().id(`navml-${key}`).flex_1().min_h(0).px(4).pb(8).overflow_y_scrollbar().child(body));
    };
    // The hover panel shut: it opens next time on the icon under the pointer (else where you are).
    // (Cleared as it shuts, not while it's shut: hovering an icon sets it just before it opens.)
    if (compact && peeking() !== Boolean(this.railPeek)) {
      this.railPeek = peeking();
      if (this.railPeek) setShared("pipeline.peekOpenAt", Date.now());
      else if (shared("pipeline.peekPlace") != null) setShared("pipeline.peekPlace", null);
    }
    if (compact) return v_flex().id("nav").w(40).flex_none().h_full().items_center().gap(4).pt(10)
      .on_mouse_up("left", (_e, cx) => endDrag(cx)).on_hover((h, cx) => { this.railOver = h; if (!h && this.navDrag) { this.navDrag = null; cx.notify(); } })
      .children(PLACES.flatMap(([key, label, icon, n, alert, onClick]) => [dropLine(key, false), (this.navIcons() && peekWidth()) ? railIcon(key, icon, n, alert, onClick) : HoverCard.new(`navm-${key}`).anchor("left_center").open_delay(120).close_delay(220)
        .trigger(div().id(`nav-${key}`).size(32).relative().rounded(R.md).flex().items_center().justify_center().cursor_pointer()
          // The menu slides out and fades in a frame after it opens; leaving (unless onto the menu),
          // it slides back and fades while the card waits out its close delay.
          .on_hover((h, cx) => {
            this.navUp ??= {};
            if (h) { this.navTimer = cx.timer.after(140, (cx) => { this.navUp[key] = true; cx.notify(); }); }
            else this.navTimer = cx.timer.after(60, (cx) => { if (this.navIn !== key) { this.navUp[key] = false; cx.notify(); } });
          })
          // The place you're in: the selection box with its still wavy outline, as in the open nav.
          .when(place === key, (el) => el.bg(O.fg + "26").border(1).border_color(O.fg + "2e"))
          .when(place !== key, (el) => el.hover((st) => st.bg(O.fg + "12")))
          .when(true, grab(key)).when(true, dropZone(key))
          .on_click((_e, cx) => { if (dragging()) return; onClick(); cx.notify(); })
          .child(svg(`mods/${icon}.svg`).size(16).text_color(place === key ? O.fg : O.fg + "b3"))
          .when(n > 0, (el) => el.child(div().absolute().top(2).right(2).child(ui.dot(alert ? O.needs : O.fg + "aa", 6)))))
        .content(this.navIcons() ? railList(key, label, n, alert) : v_flex().id(`navmc-${key}`).relative().ml(8).w(260)
          .left((this.navUp ?? {})[key] ? 0 : -10).opacity((this.navUp ?? {})[key] ? 1 : 0)
          .transition("left", { duration: 200, easing: "ease-out" }).transition("opacity", { duration: 160, easing: "ease-out" })
          .on_hover((h, cx) => { this.navIn = h ? key : null; if (!h) { this.navUp ??= {}; this.navUp[key] = false; } cx.notify(); }).max_h(420).p(6).gap(2).rounded(R.card).bg(O.card).border(1).border_color(O.cardEdge).shadow_lg().overflow_hidden()
          .child(h_flex().px(8).pt(4).pb(6).gap(8).items_center()
            .child(div().flex_1().text_size(T.sm).font_semibold().text_color(O.fg).child(label))
            .when(n > 0, (el) => el.child(count(n, alert))))
          // (A long list stops at 12 rows: the menu clips to its rounded shape instead of scrolling.)
          .children((this.navTint = tintOf(key), inside[key]().slice(0, 12).map((r) => r.pl(10))))
          .when(inside[key]().length > 12, (el) => el.child(div().px(10).py(4).text_size(T.xs).text_color(O.mutedFg)
            .child(`and ${inside[key]().length - 12} more: open the panel`)))), dropLine(key, true)].filter(Boolean)))
      .child(searchIcon("nav-search"))
      // Settings, at the bottom of the rail too.
      .child(div().flex_1().min_h(12))
      // The Live area (the focus timer), just above Settings.
      .children([this.liveArea(true)].filter(Boolean))
      // (Hovering Settings doesn't slide the whole nav out: it shuts it, and cancels one on its way.)
      // Hovering Settings: a small menu to switch Light / Dark / System (and open Settings).
      .child(this.settingsHover(div().id("nav-settings").size(32).relative().rounded(R.md).flex().items_center().justify_center().cursor_pointer()
        .on_hover((h) => { if (h) run("layout.peek_close"); })
        .when(scope === "settings", (el) => el.bg(O.fg + "26").border(1).border_color(O.fg + "2e"))
        .when(scope !== "settings", (el) => el.hover((st) => st.bg(O.fg + "12")))
        .on_click((_e, cx) => { go("settings", "settings"); cx.notify(); })
        .child(svg("mods/workspace-chrome/settings.svg").size(16).text_color(scope === "settings" ? O.fg : O.fg + "b3"))))
      .child(div().h(10));

    // The icon header ("pipeline.navStyle" not "list"): the places as a row of icons across the top
    // (no logo), and under it the list of the one you're on: Chats' chats, Reviews' PRs, the projects,
    // Tickets' pages. Its page fills the centre; Chats and Reviews show only the open one there.
    if (this.navIcons()) {
      const peek = peeking();
      // The keyboard's walk (remote.js navMove): every row in the order drawn, the place icons first,
      // then the list under them, then the timer and Settings. kbItem records one and rings it.
      this.navNext = mine ? [] : null;
      const kbItem = (id, goTo, el, on = false) => {
        if (!this.navNext) return el;
        this.navNext.push({ id, go: goTo, on });
        return kb(id) ? squiggled(el, `kb-${id}`, (this.kbSz ??= {}), O.fg + "d9", { r: 9, inset: 1, amp: 1, period: 10 }) : el;
      };
      setNavKb(kbItem);
      if (props()?.part === "sidebar" && shared("pipeline.navWide") !== true) setShared("pipeline.navWide", true);
      // The places as a column of icons down the left (the collapsed rail's, in the same spot, so opening
      // and shutting the sidebar doesn't move them); the place's list slides out beside it. Drag an icon
      // up or down to reorder the places.
      const head = v_flex().id("nav-icons").flex_none().w(40).h_full().pt(10).pb(10).gap(4).items_center()
        .on_mouse_up("left", (_e, cx) => endDrag(cx)).on_hover((h, cx) => { if (!h && this.navDrag) { this.navDrag = null; cx.notify(); } })
        .children(PLACES.map(([key, label, icon, n, alert, onClick]) => {
          const on = place === key;
          return kbItem(`navi-${key}`, onClick, div().id(`navi-${key}`).size(32).flex_none().relative().rounded(R.md).flex().items_center().justify_center().cursor_pointer().tooltip(label)
            .when(true, grab(key)).when(true, dropZone(key))
            .when(drag?.moving && drag.key === key, (el) => el.opacity(0.5))
            .when(on, (el) => el.bg(O.fg + "26").border(1).border_color(O.fg + "2e"))
            .when(!on, (el) => el.hover((st) => st.bg(O.fg + "12")))
            .on_click((_e, cx) => { if (dragging()) return; onClick(); cx.notify(); })
            .child(svg(`mods/${icon}.svg`).size(16).text_color(on ? O.fg : O.fg + "b3"))
            // Only Needs you carries a dot (something's waiting on you); the other places' counts are on their lists.
            .when(key === "asks" && n > 0, (el) => el.child(div().absolute().top(2).right(2).child(ui.dot(O.needs, 6))))
            .when(Boolean(dropBar(key, false)), (el) => el.child(dropBar(key, false)))
            .when(Boolean(dropBar(key, true)), (el) => el.child(dropBar(key, true))), on);
        }))
        .child(searchIcon("navi-search"))
        .child(div().flex_1().min_h(12))
        // Hovered open: a pin keeps it open (the nav at its full width).
        .when(peek, (el) => el.child(div().id("navi-pin").size(32).rounded(R.md).flex().items_center().justify_center().cursor_pointer().tooltip("Keep open")
          .hover((st) => st.bg(O.fg + "12"))
          .on_click(() => { run("layout.resize", { id: "hive", px: Math.max(...(findNode(herdrLayout(), "hive")?.snap?.stops ?? [268])) }); run("layout.peek_close"); })
          .child(svg("mods/pipeline-board/icons/expand.svg").size(15).text_color(O.fg + "b3"))));
      // Settings, at the bottom (under the Live area), as in the rail.
      const settingsLink = this.settingsHover(div().id("navi-settings").size(32).flex_none().relative().rounded(R.md).flex().items_center().justify_center().cursor_pointer()
        .when(scope === "settings", (el) => el.bg(O.fg + "26").border(1).border_color(O.fg + "2e"))
        .when(scope !== "settings", (el) => el.hover((st) => st.bg(O.fg + "12")))
        .on_click((_e, cx) => { go("settings", "settings"); cx.notify(); })
        .child(svg("mods/workspace-chrome/settings.svg").size(16).text_color(scope === "settings" ? O.fg : O.fg + "b3")));
      const settingsRow = (() => {
        // (Registered after the list and the timer, below: it's last.)
        this.navSettings = { id: "navi-settings", go: () => go("settings", "settings"), on: scope === "settings" };
        return kb("navi-settings") ? squiggled(settingsLink, "kb-navi-settings", (this.kbSz ??= {}), O.fg + "d9", { r: 9, inset: 1, amp: 1, period: 10 }) : settingsLink;
      })();
      const title = PLACES.find(([k]) => k === place)?.[1] ?? (scope === "settings" ? "Settings" : "");
      this.navTint = tintOf(place);
      const { listed, body } = listOf(place);
      const live = props()?.part !== "peek" ? this.liveArea(true) : null;
      setNavKb(null);
      if (this.navNext) {
        this.navNext.push(this.navSettings);
        this.navRows = this.navNext; this.navNext = null;
        // (A ⌘⌥↑/↓ heard above moves once every row is known.)
        if (this.navPend) { const d = this.navPend; this.navPend = 0; this.navMove(d); }
      }
      // The list: no heading (the lit icon says which list this is). The rail's hover panel is the list
      // alone: the rail beside it has the icons.
      const pane = (listed ? v_flex().id("nav-pane").flex_1().min_h(0).child(body)
        : v_flex().id("nav-pane").flex_1().min_h(0).px(4).pb(8).overflow_y_scrollbar().child(body))
        // Hovered open, picking something from the list shuts it.
        .when(peek, (el) => el.on_mouse_up("left", (_e, cx) => { this.peekT = cx.timer.after(120, () => run("layout.peek_close")); }));
      if (props()?.part === "peek") return v_flex().id("nav").size_full().min_w(220).pt(12).text_color(O.fg).child(pane);
      // The rail (places; the focus timer and Settings at its foot), a hairline, then the list.
      return h_flex().id("nav").h_full().w_full().min_w(260).flex_none().text_color(O.fg)
        .child(head.child(live ?? div()).child(settingsRow))
        .child(v_flex().flex_none().h_full().py(10).child(div().flex_1().w(1).bg(O.border)))
        // (Reviews, Chats and Tickets bring their own head, whose title lines up with the first icon.)
        .child(this.enter(`nav:${place}`, v_flex().flex_1().min_w(0).h_full().pt(listed ? 0 : 10).pl(4).child(pane), { slot: "nav", dy: 0 }));
    }
    if (props()?.part === "sidebar" && shared("pipeline.navWide") !== false) setShared("pipeline.navWide", false);
    return v_flex().id("nav").size_full().min_w(220).pl(8).pr(4).pt(10).pb(10).gap(2).overflow_y_scrollbar().text_color(O.fg)
      .on_mouse_up("left", (_e, cx) => endDrag(cx)).on_hover((h, cx) => { if (!h && this.navDrag) { this.navDrag = null; cx.notify(); } })
      .child(this.spaceMark(false))
      .child(div().h(8))
      // Each place is an accordion: its heading only opens or shuts its list; the rows inside go places.
      // The place you're in starts open. Headings never look selected: the row inside does.
      .children(PLACES.flatMap(([key, label, icon, n, alert, onClick]) => {
        this.navOpen ??= new Set([place]);
        if (this.navPlace !== place) { this.navPlace = place; this.navOpen.add(place); }
        // Every place is a plain link (its page has the lists/tabs), not an accordion: it looks selected while you're there.
        const leaf = true; // every place is one click to its page (Favorites, below, is the only list)
        const open = !leaf && this.navOpen.has(key);
        // A plain link you're on looks like a selected row: the nav's soft white box (navlist.js).
        const sel = leaf && place === key;
        const row = h_flex().id(`nav-${key}`).relative().h(34).px(10).gap(10).items_center().rounded(R.md).cursor_pointer()
          .when(sel, (el) => el.bg(O.fg + "1f"))
          .when(!sel, (el) => el.hover((st) => st.bg(O.hover)))
          .when(kb(`nav-${key}`), (el) => squiggled(el, `kb-nav-${key}`, (this.kbSz ??= {}), O.fg + "d9", { r: 9, inset: 1, amp: 1, period: 10 }))
          // An accordion's heading only opens or shuts it, never goes anywhere: a row inside does.
          .when(true, grab(key))
          .when(drag?.moving && drag.key === key, (el) => el.opacity(0.5))
          .on_click((_e, cx) => {
            if (dragging()) return;
            if (leaf) onClick();
            else if (open) this.navOpen.delete(key); else this.navOpen.add(key);
            cx.notify();
          })
          .child(svg(`mods/${icon}.svg`).size(16).flex_none().text_color(sel ? tintOf(key) : O.fg + "b3"))
          .child(div().flex_1().text_size(T.base).font_semibold().text_color(O.fg + "e6").child(label))
          .when(n > 0, (el) => el.child(count(n, alert)))
          .when(!leaf, (el) => el.child(div().w(12).flex_none().text_size(T.xs).text_color(O.fg + "80").child(open ? "▾" : "▸")));
        this.navTint = tintOf(key);
        // The place and what's open under it are one drop target.
        return [v_flex().id(`navb-${key}`).gap(2).when(true, dropZone(key))
          .when(Boolean(dropLine(key, false)), (el) => el.child(dropLine(key, false)))
          .child(row).when(open, (el) => el.children(inside[key]()).child(div().h(6)))
          .when(Boolean(dropLine(key, true)), (el) => el.child(dropLine(key, true)))];
      }))
      // Favorites: an accordion under the places; each starred spot is a row that drops you right back there.
      .when(favorites().length > 0, (el) => {
        const open = !this.navFavShut; // starts open
        const here = recentCurrent();
        this.navTint = O.gold;
        return el.child(div().h(6)).child(h_flex().id("nav-favorites").h(34).px(10).gap(10).items_center().rounded(R.md).cursor_pointer()
          .hover((st) => st.bg(O.fg + "0f"))
          .on_click((_e, cx) => { this.navFavShut = open; cx.notify(); })
          .child(div().w(16).flex_none().text_size(T.base).text_color(O.fg + "b3").child("★"))
          .child(div().flex_1().text_size(T.base).font_semibold().text_color(O.fg + "e6").child("Favorites"))
          .child(div().w(12).flex_none().text_size(T.xs).text_color(O.fg + "80").child(open ? "▾" : "▸")))
          .when(open && Boolean(rows), (el) => { favorites().forEach((f, i) => rows.push({ id: `nav-fav-${i}`, go: () => reopen(f), on: f.key === here })); return el; })
          .when(open, (el) => el.children(favorites().map((f, i) => sub(`fav-${i}`, f.title, f.key === here, () => reopen(f),
            div().id(`favx-${i}`).size(18).flex_none().rounded(R.sm).flex().items_center().justify_center().text_size(T.sm).text_color(O.fg + "66")
              .hover((st) => st.bg(O.fg + "1f").text_color(O.fg)).tooltip("Remove from Favorites")
              .on_click((_e, cx) => { cx.stop_propagation(); toggleFavorite(f); cx.notify(); }).child("×"),
            ico(f.icon), O.gold))));
      })
      .child(div().flex_1().min_h(16))
      // The Live area (the focus timer), above Settings.
      .child(this.liveArea()).child(div().flex_none().h(4))
      .when(Boolean(rows), (el) => { rows.push({ id: "nav-settings", go: () => go("settings", "settings"), on: scope === "settings" }); this.navRows = rows;
        // (A ⌘⌥↑/↓ heard above moves once every row is known.)
        if (this.navPend) { const d = this.navPend; this.navPend = 0; this.navMove(d); }
        return el; })
      // Settings, pinned at the bottom: appearance and each place's background.
      .child(this.settingsHover((this.navTint = O.fg, sub("settings", "Settings", scope === "settings", () => go("settings", "settings"), null,
        svg("mods/workspace-chrome/settings.svg").size(15).flex_none().text_color(O.fg + "cc"))).pl(10)));
  }

  // Light, dark or System (Herdr's settings.json "appearance"). Shared, so every copy (the nav's quick
  // menu, the Settings page) shows the same pick.
  appearanceNow() {
    if (shared("pipeline.appearance")) return shared("pipeline.appearance");
    if (this.appearance === undefined && this.renderCx) {
      this.appearance = null;
      this.renderCx.spawn(async (cx) => {
        try { this.appearance = JSON.parse(await fs.readFile(`${home()}/.config/herdr-app/settings.json`, "utf8")).appearance ?? "system"; } catch { this.appearance = "system"; }
        cx.notify();
      });
    }
    return this.appearance;
  }
  setAppearance(mode, cx) {
    this.appearance = mode;
    setShared("pipeline.appearance", mode);
    cx?.notify();
    const py = `import json,os;p=os.path.expanduser("~/.config/herdr-app/settings.json");d=json.load(open(p));d["appearance"]=${JSON.stringify(mode)};t=p+".tmp";json.dump(d,open(t,"w"),indent=2);os.replace(t,p)`;
    exec("python3", ["-c", py]).catch(() => null);
  }

  // Settings' hover menu: Light / Dark / System, then the Settings page. Drawn like the rail's other
  // hover panels (a card, its title over a rule, nav rows; the pick has the nav's squiggle).
  settingsHover(trigger) {
    const now = this.appearanceNow();
    this.qaSz ??= {};
    const row = (k, l, icon) => {
      const on = now === k;
      const r = h_flex().id(`qa-${k}`).h(30).px(10).gap(8).items_center().rounded(R.md).cursor_pointer()
        .when(on, (el) => el.bg(O.fg + "14")).when(!on, (el) => el.hover((st) => st.bg(O.fg + "0f")))
        .on_click((_e, cx) => { cx.stop_propagation(); this.setAppearance(k, cx); })
        .child(svg(icon).size(14).flex_none().text_color(on ? O.fg : O.fg + "99"))
        .child(div().flex_1().text_size(T.sm).text_color(on ? O.fg : O.fg + "cc").child(l));
      return on ? squiggled(r, `qa-${k}`, this.qaSz, O.fg + "b3", { r: 8, inset: 1.5, amp: 1.1, period: 10 }) : r;
    };
    return HoverCard.new("settings-quick").anchor("left_center").open_delay(200).close_delay(200)
      .trigger(trigger)
      .content(v_flex().id("settings-quick-menu").ml(8).w(220).pt(10).pb(6).rounded(R.box).bg(O.card).border(1).border_color(O.cardEdge).shadow_lg().text_color(O.fg)
        .child(div().px(14).pb(8).text_size(T.sm).font_semibold().child("Appearance"))
        .child(div().flex_none().h(1).mx(8).mb(6).bg(O.border))
        .child(v_flex().px(6).gap(2)
          .child(row("light", "Light", "mods/pipeline-board/icons/sun.svg"))
          .child(row("dark", "Dark", "mods/pipeline-board/icons/moon.svg"))
          .child(row("system", "System", "mods/workspace-chrome/monitor.svg")))
        .child(div().flex_none().h(1).mx(8).my(6).bg(O.border))
        .child(v_flex().px(6).child(h_flex().id("qa-open").h(30).px(10).gap(8).items_center().rounded(R.md).cursor_pointer()
          .hover((st) => st.bg(O.fg + "0f"))
          .on_click((_e, cx) => { cx.stop_propagation(); this.go("settings", "settings"); cx.notify(); })
          .child(svg("mods/workspace-chrome/settings.svg").size(14).flex_none().text_color(O.fg + "99"))
          .child(div().flex_1().text_size(T.sm).text_color(O.fg + "cc").child("All settings")))));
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

  // A builder's PRs as small chips: number and target, tinted by target (alpha violet, main amber,
  // prod green); a click opens it on GitHub.
  prChips(prs = [], max = 3) {
    const tint = (b) => (b === "alpha" ? COLUMN_COLOR.alpha : b === "master" ? O.ready : COLUMN_COLOR.approval ?? O.review);
    const list = prs.slice(-max);
    return list.map((p, i) => h_flex().id(`prc-${p.url.split("/").slice(-3).join("-")}-${i}`).flex_none().h(20).px(6).gap(4).items_center().rounded(R.sm)
      .border(1).border_color(tint(p.base) + "66").bg(tint(p.base) + "1a").cursor_pointer().hover((st) => st.bg(tint(p.base) + "33"))
      .tooltip(p.url.replace("https://github.com/", ""))
      .on_mouse_down("left", (_e, cx) => { cx.stop_propagation(); openLink(p.url); })
      .child(div().font_family(MONO).text_size(T.xs).text_color(tint(p.base)).child(`${prLabel(p.url)} → ${p.base ?? "?"}`)));
  }

  // An agent's face: its character's (pixel/), else a robot in its job's colour.
  face(a, size) {
    const st = blobStatus({ running: a.live ?? a.running ?? true, waiting: a.waiting, status: a.status, stage: a.stage });
    if (a.role === "queen") return queenIcon(a.queen, size, st);
    return blob(a.robot ?? a.who ?? a.key ?? a.addr, st, size, a.role);
  }

  // The strip's ×: what ending this agent means, then Herdr's confirm dialog runs terminal.kill.
  askClose(a) {
    const what = a.role === "queen"
      ? [`Close the queen of ${a.project}?`, `Ends ${a.who}'s session and any critics she started. Tickets keep going; opening the project starts a new queen.`]
      : [`Close the ${JOB(a.role)} on ${a.ticket}?`, `Ends ${a.who}'s session${a.role === "shepherd" ? " and the bots it started" : ""}. The ticket stays where it is; its card shows the bot isn't running.`];
    confirmClose(what[0], what[1], { name: "terminal.kill", args: { terminal: a.addr } });
  }

  // An agent from the sidebar or strip: a queen opens in her tab (with her panel), a bot's session on the dashboard.
  // A pipeline bot's Claude Code session: the ticket ledger keeps one per role, a project its queen's.
  sessionOf(a) {
    if (a.role === "queen") return this.plans[a.project]?.lead_session ?? null;
    return this.tickets.find((k) => k.id === a.ticket)?.sessions?.[a.role] ?? null;
  }

  // An agent opens like any Claude Code session (the Agents look): running, its live chat in the centre
  // under the session header; not running, its conversation on Agents. (A queen with no session yet is
  // started; a bot with none falls back to its chat tab.)
  openAgent(a, side, cx, { stay = false } = {}) {
    const addr = a.role === "queen" ? side?.projects?.find((p) => p.name === a.project)?.lead ?? a.addr : a.addr;
    const sess = this.sessionOf(a);
    const title = `${NAME(a)} · ${a.ticket ?? (a.project ?? "").split(":")[0] ?? JOB(a.role)}`;
    const as = sess?.id ? { ...a, addr, key: `sess-${sess.id}`, session: sess.id, who: title, cwd: sess.cwd } : { ...a, addr };
    // A project's bot (its queen, a builder…): you stay on the project (its page as it was, or its
    // Agents) and the bot's chat opens in the right panel, never off on Chats.
    const live = Boolean(addr && liveBots().has(addr));
    if (a.project && this.hiveNames().includes(a.project) && (sess?.id || live)) {
      if (sess?.id && live) bindTerm(sess.id, addr);
      if (this.scopeOf() !== a.project && !stay) this.go(a.project, "agents");
      return this.openSide("right", sess?.id ? { kind: "session", id: sess.id, title } : { kind: "chat", agent: as });
    }
    // With a session: its conversation on Agents, like any other session (the box talks to its terminal
    // while it runs).
    if (sess?.id) {
      if (addr && liveBots().has(addr)) bindTerm(sess.id, addr);
      openSession({ id: sess.id, title, active: Boolean(addr && liveBots().has(addr)) });
      return this.go("agents", "running");
    }
    if (addr && liveBots().has(addr)) {
      if (props()?.part === "pane" && props()?.side) return this.openSide(props().side, { kind: "chat", agent: as });
      return this.openCenter(as);
    }
    if (a.role === "queen") return this.openQueen(a.project, cx, addr, a.queen);
    this.openChatTab(a, cx);
  }

  // The bar floating bottom centre, like Trello's: Needs you, Board, Chat; the running bots as little
  // faces; then Switch boards, which lists every board (all tickets, each project, no project) with its
  // backdrop to pick one. On a board's lists, Milestone and Sort sit in it too.
  // The shut sidebar's handle: a swaying squiggle on the board's left edge, fading in as the pointer
  // comes near. Press it and drag right to pull the sidebar out, or click to bring it back.
  reviveEdge(side) {
    const near = this.reviving === side ? 1 : (side === "left" ? this.leftNear : this.rightNear) ?? 0;
    // Drawn the board's full height (a path, not the long squiggle picture, which didn't reach the bottom).
    const wave = wavyLine(this.mainSize?.height ?? 900, "#ffffff", { amp: 3.5, period: 24, sway: near > 0 ? 1800 : 0 }) ?? div();
    const edge = div().id(`revive-${side}`).absolute().top(0).bottom(0).w(16).cursor_pointer()
      .tooltip(side === "left" ? "Bring back the sidebar (⌘\\)" : "Bring back the right panel")
      .on_mouse_down("left", (_e, cx) => { cx.stop_propagation(); this.reviving = side; cx.notify(); })
      .child(div().absolute().top(0).bottom(0).w(12).overflow_hidden().opacity(0.9 * near)
        .when(side === "left", (el) => el.left(2)).when(side === "right", (el) => el.right(2))
        .transition("opacity", { duration: 140, easing: "ease-out" }).child(wave));
    return side === "left" ? edge.left(0) : edge.right(0);
  }

  // An agent's show (hive show), new to the board: into the right panel, unless Dylan hid it; then the
  // rail gets a dot (a count of distinct new shows).
  presentShow(s) {
    if (!dockOpen()) {
      (this.unseenShows ??= new Set()).add(s.id);
      setShared("pipeline.showsUnseen", this.unseenShows.size);
    }
    // A web page (a Claude doc, a Notion page, a PR): the page itself, live, in a browser tab up front.
    if (s.kind === "url" && /^https?:\/\//i.test(s.url ?? "")) return this.openSide("right", { kind: "web", url: s.url, n: Date.now() });
    // A tab with a dot; the panel stays on what you were looking at.
    this.openSide("right", { kind: "show", id: s.id, title: s.title }, { background: true });
  }

  // The right panel back: the newest show if one came in while it was hidden, else what it last showed
  // (a chat whose bot is gone doesn't count), at `px` wide; nothing to show yet, the picker of what to open.
  reopenRight(px = null) {
    // The tabs come back as they were (the active one shown); a show that came in meanwhile has its dot.
    this.unseenShows?.clear();
    setShared("pipeline.showsUnseen", 0);
    this.showRight();
    if (px) this.renderCx?.timer.after(250, () => run("layout.resize", { id: "dock", px }));
  }

  // For righttabs.js: edit the right panel's nodes (its top bar, body, the panel), and whether it's open.
  editRight(fn) {
    return editLayout((tree) => {
      const P = findNode(tree, "dock"), B = findNode(tree, "dock-bar");
      let C = findNode(tree, "dock-chat");
      // Herdr drops a block whose terminal ended (a terminal or chat tab's): put the panel's body back.
      const card = findNode(tree, "dock-card");
      if (!C && card) { C = { id: "dock-chat", type: "block", radius: 18, content: null }; card.children = [...(card.children ?? []), C]; }
      if (!P || !B || !C) { notify({ title: "No side panel", body: "Run install.sh: the pipeline layout needs its panels.", level: "warning" }); return false; }
      // The panes (the tab's body, its web pages, the split) sit in one row or column under the bar: laid flat
      // for the edit, wrapped again after, the way the split runs (below, or beside).
      // (Each half of a split is a column of its own: header, then its blocks. All laid flat here.)
      const flat = (n) => (["dock-panes", "dock-pa", "dock-pb"].includes(n.id) ? (n.children ?? []).flatMap(flat) : n.id.startsWith("dock-head-") ? [] : [n]);
      if (card) card.children = card.children.flatMap(flat);
      fn(B, C, P, card);
      // A web tab's block goes with its tab (and its page closes).
      const keep = new Set(rightTabs().tabs.map((t) => webBlock(t.view)).filter(Boolean));
      if (card) card.children = card.children.filter((n) => !n.id.startsWith("dock-web-") || keep.has(n.id));
      if (card) {
        const bar = card.children.filter((n) => n.id === "dock-bar"), rest = card.children.filter((n) => n.id !== "dock-bar");
        const split = rest.find((n) => n.id === "dock-split");
        const CARD = { background: isLight() ? "#ffffff" : "#171717", border: { width: 1, color: isLight() ? "#00000012" : "#ffffff0a" }, radius: 18, shadow: "sm" };
        const head = (w) => ({ id: `dock-head-${w}`, type: "block", size: { px: 34 }, content: { mod: "pipeline-board", props: { part: "paneHead", pane: w, side: "right" } } });
        if (split) {
          // Split: the panel's own card goes (the app's background shows), and the bar and each half are cards
          // of their own with a gap between: you see where it's split.
          // (The screen's own background, O.page, not see-through: the window's colour under it is lighter.)
          Object.assign(card, { background: O.page, border: { width: 1, color: O.page } });
          delete card.shadow;
          card.children = [...bar, { id: "dock-panes", type: shared("pipeline.rtSplitDir") === "right" ? "row" : "column", padding: [6, 0],
            // (The 6px line between the halves is the gap; drag it to resize.)
            divider: { width: 6, color: "#00000000", hover: { color: "#ffffff40", width: 2, reach: 12, style: "handle" } },
            // (swap: drag a half by its header onto the other: Herdr draws it and tells us, herdr.swap.)
            children: [{ id: "dock-pa", type: "column", resizable: false, swap: "dock-panes", grip: 34, ...CARD, children: [head("a"), ...rest.filter((n) => n.id !== "dock-split")] },
              { id: "dock-pb", type: "column", resizable: false, swap: "dock-panes", grip: 34, ...CARD, children: [head("b"), split] }] }];
        } else {
          Object.assign(card, { background: CARD.background, border: CARD.border, shadow: "sm" });
          card.children = [...bar, { id: "dock-panes", type: "column", resizable: false, children: rest }];
        }
      }
    });
  }
  dockIsOpen() { return dockOpen(); }
  // The left sidebar's style: the icon header with the place's list ("icons", the default), or the
  // older list of places ("list"). listInNav: the open, wide sidebar shows the list right now.
  navIcons() { return shared("pipeline.navStyle") !== "list"; }
  listInNav() { return this.navIcons() && !hiveHidden() && shared("pipeline.navWide") === true; }
  // Chats' and Reviews' lists belong to the nav: with it hidden they're hidden too (the page shows
  // only the open chat or PR), not drawn on the page as a second sidebar.
  listOffPage() { return this.navIcons() && (hiveHidden() || shared("pipeline.navWide") === true); }


  // Navigation is a scope (which board: "all", a project, or "unsorted") and a page (what's shown in it).
  // Both come from the view the board already keeps (this.tab, this.projTab); the one new piece is
  // which scope Needs you is filtered to ("pipeline.needsScope").
  scopeOf() {
    const v = this.currentView(), names = this.hiveNames();
    if (v === "needs") return "needs";
    if (v === "settings") return "settings";
    if (v === "projects") return "projects";
    if (v === "reviews") return "prs";
    if (v === "bots") return "agents";
    if (names.includes(v) || v === "unsorted") return v;
    if (v === "inbox") { const n = props()?.part === "pane" ? this.paneScope : shared("pipeline.needsScope"); return n === "unsorted" || names.includes(n) ? n : "all"; }
    return "all";
  }

  pageOf() {
    const v = this.currentView();
    if (v === "needs") return "needs";
    if (v === "settings") return "settings";
    if (v === "projects") return "projects";
    if (v === "reviews") return "review";
    if (v === "bots") return "running";
    if (v === "asks") return "asks";
    if (v === "releases") return "releases";
    if (v === "inbox") return "needs";
    if (v === "board" || v === "unsorted") return "board";
    if (this.hiveNames().includes(v)) return this.projTab?.[v] ?? "overview";
    return v; // bots, assistants
  }

  // The tickets ⌘K lists, slim, shared when they change (shipped last, capped).
  sharePaletteTickets() {
    let cards = [];
    try { cards = this.cards(); } catch { return; }
    const list = cards.filter((c) => c.id).sort((a, b) => (a.phase === "shipped") - (b.phase === "shipped")).slice(0, 300)
      .map((c) => ({ id: c.id, title: c.title, label: c.label ?? c.linearStatus ?? null, project: c.project ?? null, phase: c.phase, you: c.you || undefined, stuck: c.stuck ? true : undefined }));
    const packed = JSON.stringify(list);
    if (packed === this.palShared) return;
    this.palShared = packed;
    setShared("pipeline.paletteTickets", list);
  }

  // Shows `page` in `scope`; a page the scope doesn't have falls back to its Board.
  go(scope, page) {
    // Going anywhere from the nav leaves an open ticket page (My issues shows its board again).
    if (shared("pipeline.ticketOpen")) setShared("pipeline.ticketOpen", null);
    // Home: Dylan's own inbox (desk), outside the boards.
    // (The old Inbox: anything still asking for it lands on Needs you.)
    if (scope === "home") return this.go("all", "board");
    // Needs you: a dropdown from the top bar (no longer a page), and the page a past run was on
    // gives way to the board.
    if (scope === "needs") { this.islandMenu = null; this.openNeedsMenu(); return this.tab === "needs" ? this.go("all", "board") : undefined; }
    if (scope === "settings") { this.islandMenu = null; return this.pickTab("settings"); }
    // Projects: the list of projects (pick one to open its pages).
    if (scope === "projects") { this.islandMenu = null; return this.pickTab("projects"); }
    // PRs: the review list in the left panel, the whole PR in the centre.
    if (scope === "prs") {
      this.islandMenu = null;
      this.pickTab("reviews");
      return;
    }
    // Agents: the running and past agents in the left panel, the overview (then a session) in the centre.
    if (scope === "agents") {
      this.islandMenu = null;
      this.pickTab("bots");
      return;
    }
    const proj = this.hiveNames().includes(scope);
    // Pages under All besides its listed ones: Assistants (its own place in the nav) and the bots dashboard.
    const extras = proj ? PROJECT_PAGES.map(([k]) => k) : scope === "all" ? [...ALL_PAGES.map(([k]) => k), "assistants", "bots", "system", "asks", "releases"] : [];
    if (page !== "needs" && page !== "board" && !extras.includes(page)) page = "board";
    this.islandMenu = null;
    // (A project's "waiting on you": the Needs you dropdown, not the old page.)
    if (page === "needs") { this.openNeedsMenu(); return; }
    if (proj) {
      this.projTab ??= {}; this.projTab[scope] = page;
      // (The nav is its own copy: it lights the project's page from here.)
      if ((shared("pipeline.projTabs") ?? {})[scope] !== page) setShared("pipeline.projTabs", { ...(shared("pipeline.projTabs") ?? {}), [scope]: page });
      return this.pickTab(scope);
    }
    if (page === "board") return this.pickTab(scope === "unsorted" ? "unsorted" : "board");
    return this.pickTab(page);
  }

  // Switch board, keep the page. The sidebar is its own copy: it asks the board beside it to do it.
  goScope(scope) {
    if (props()?.part === "sidebar" || props()?.part === "peek") return setShared("pipeline.goScope", { scope, at: Date.now() });
    this.go(scope, this.pageOf());
  }

  // How a board's Board page shows its tickets: "kanban" (the lists), "list" or "graph" (what blocks
  // what). All boards has no graph. Remembered per board. (The plan's tickets by milestone live in Docs.)
  boardViews(scope) {
    return ["kanban", "list"]; // (no graph view: Dylan took it out)
  }

  boardViewOf(scope) {
    let v = "kanban";
    try { v = localStorage.getItem(`boardView:${scope}`) || "kanban"; } catch {}
    return this.boardViews(scope).includes(v) ? v : "kanban";
  }

  setBoardView(scope, v) {
    try { localStorage.setItem(`boardView:${scope}`, v); } catch {}
  }

  // A board's lists are showing (All tickets, No project, or a project's Board tab).
  onBoard() {
    const view = this.currentView();
    return view === "board" || view === "unsorted" || (this.hiveNames().includes(view) && this.projTab?.[view] === "board");
  }

  island(cards, needCount, side) {
    // Agents and the Inbox have no bottom bar (the nav and the session are all it needs).
    if (this.scopeOf() === "agents" || this.scopeOf() === "needs") return div();
    const view = this.currentView();
    const names = this.hiveNames();
    // Where we are: which board (scope) and what's showing in it (page). See go().
    const scope = this.scopeOf(), page = this.pageOf();
    // Needs you's dot counts this board's waiting things only.
    const scopedNeeds = cards.filter((c) => (c.you || c.stuck) && (scope === "all" || (scope === "unsorted" ? !c.project : c.project === scope))).length
      + names.filter((n) => (scope === "all" || n === scope) && this.plans[n]?.needs).length;
    // The backdrop's key for this board; a project highlights Projects in the menu.
    const scopeKey = scope === "all" ? "board" : this.hiveNames().includes(scope) || scope === "unsorted" ? "projects" : scope;
    const onBoard = true;
    const PLACE_ICON = { prs: "pr-review/icons/pr", home: "pipeline-board/icons/inbox", board: "pipeline-board/icons/ticket", projects: "pr-review/icons/project", agents: "pipeline-board/icons/chat" };
    const thumb = (board, w = 44, h = 28) => {
      const bd = this.backdropOf(board);
      return this.backdropFill(bd, div().relative().w(w).h(h).flex_none().rounded(R.sm).overflow_hidden())
        .when(Boolean(PLACE_ICON[board]), (el) => el.child(div().absolute().top(0).left(0).size_full().flex().items_center().justify_center()
          .child(svg(`mods/${PLACE_ICON[board]}.svg`).size(15).text_color("#ffffff"))));
    };
    // The four places: Home (you), Tickets (every ticket), Projects, Agents.
    const boards = [["board", "My issues", cards.filter((c) => c.phase !== "todo" && c.phase !== "shipped").length],
      ["prs", "Reviews", prItems(this).length], ["projects", "Projects", names.length], ["agents", "Chats", (shared("pipeline.side")?.agents ?? []).filter((a) => a.role !== "shepherd").length]];
    const open = (id) => this.go(id === "board" ? "all" : id, id === "board" ? "board" : page);
    const row = ([id, label, n]) => h_flex().id(`isl-b-${projectSlug(id)}`).h(44).px(8).gap(10).items_center().rounded(R.md).cursor_pointer()
      .when(scopeKey === id, (el) => el.bg(O.muted))
      .when(scopeKey !== id, (el) => el.hover((s) => s.bg(O.hover)))
      .on_click((_e, cx) => { cx.stop_propagation(); open(id); cx.notify(); })
      .on_mouse_down("right", (_e, cx) => { cx.stop_propagation(); this.sideAsk = { kind: "page", scope: id === "board" ? "all" : id, page: "board", label: `${label} board` }; this.islandMenu = "side"; cx.notify(); })
      .child(thumb(id))
      .child(div().flex_1().min_w(0).truncate().text_size(T.base).font_medium().child(label))
      .when(n > 0, (el) => el.child(div().font_family(MONO).text_size(T.xs).text_color(O.passive).child(String(n))));
    const current = scopeKey;
    const swatches = onBoard ? v_flex().gap(6).px(8).pt(8).pb(4).border_t(1).border_color(O.border)
      .child(ui.label("BACKGROUND"))
      .child(h_flex().flex_wrap().gap(6).children(BACKDROPS.map((bd) => {
        const on = this.appBackdrop() === bd;
        return this.backdropFill(bd, div().id(`isl-bd-${bd}`).w(44).h(30).rounded(R.sm).overflow_hidden().cursor_pointer()
          .border(2).border_color(on ? O.fg : O.cardEdge).tooltip(bd === "none" ? "grey" : bd)
          .on_click((_e, cx) => { cx.stop_propagation(); this.setBackdrop("app", bd); cx.notify(); }));
      }))) : null;
    const panel = v_flex().id("boards-list").w(340).max_h(460).p(6).gap(2).rounded(R.card).bg(O.card).border(1).border_color(O.cardEdge).shadow_lg().overflow_hidden()
      .on_click((_e, cx) => cx.stop_propagation())
      .child(div().px(8).pt(6).pb(4).child(ui.label("GO TO")))
      .children(boards.map(row))
      .when(Boolean(swatches), (el) => el.child(swatches));
    // The board list drops down from the page's header (see viewHead and boardsDrop), not from here.
    this.boardsPanel = panel;
    const boardCards = view === "board" ? cards : view === "unsorted" ? cards.filter((c) => !c.project) : cards.filter((c) => c.project === view);
    const msKeys = this.msKeys(boardCards);
    const msName = (k) => (k ? (k === "none" ? "No milestone" : this.msNames?.[k] ?? shared("pipeline.boardNow")?.msNames?.[k] ?? k) : "All milestones");
    const SORTS = [["priority", "Priority"], ["recent", "Newest"], ["milestone", "Milestone"]];
    const dropdown = (key, label, icon) => h_flex().id(`isl-${key}`).h(36).px(12).gap(6).items_center().rounded(R.md).cursor_pointer()
      .when(this.islandMenu === key, (el) => el.bg(O.muted).text_color(O.fg))
      .when(this.islandMenu !== key, (el) => el.text_color(O.mutedFg).hover((s) => s.bg(O.hover).text_color(O.fg)))
      .on_click((_e, cx) => { cx.stop_propagation(); this.islandMenu = this.islandMenu === key ? null : key; cx.notify(); })
      .when(Boolean(icon), (el) => el.child(svg(`mods/${icon}.svg`).size(14).flex_none()))
      .child(div().text_size(T.base).font_medium().child(label))
      .child(div().text_size(T.xs).child(this.islandMenu === key ? "▴" : "▾"));
    const menu = (title, items, selected, pick) => v_flex().id(`isl-menu-${title}`).w(220).max_h(360).p(6).gap(2).rounded(R.card).bg(O.card).border(1).border_color(O.cardEdge).shadow_lg().overflow_hidden()
      .on_click((_e, cx) => cx.stop_propagation())
      .child(div().px(8).pt(6).pb(4).child(ui.label(title)))
      .children(items.map(([k, label, n]) => h_flex().id(`isl-opt-${title}-${projectSlug(k || "all")}`).h(32).px(8).gap(8).items_center().rounded(R.md).cursor_pointer()
        .when(k === selected, (el) => el.bg(O.muted))
        .when(k !== selected, (el) => el.hover((st) => st.bg(O.hover)))
        .on_click((_e, cx) => { cx.stop_propagation(); this.islandMenu = null; pick(k); cx.notify(); })
        .child(div().flex_1().min_w(0).truncate().text_size(T.base).child(label))
        .when(n != null, (el) => el.child(div().font_family(MONO).text_size(T.xs).text_color(O.passive).child(String(n))))));
    const msMenu = menu("MILESTONE", [["", "All milestones", boardCards.length], ...msKeys.map((k) => [k, msName(k), boardCards.filter((c) => this.msKey(c) === k).length])],
      this.msFilter ?? "", (k) => { this.msFilter = k; try { localStorage.setItem("msFilter", k); } catch {} });
    const sortMenu = menu("SORT", SORTS.map(([k, l]) => [k, l, null]), this.sortBy ?? "priority",
      (k) => { this.sortBy = k; try { localStorage.setItem("sortBy", k); } catch {} });
    const viewMenu = menu("VIEW", this.boardViews(scope).map((k) => [k, BOARD_VIEWS[k][0], null]), this.boardViewOf(scope), (k) => this.setBoardView(scope, k));
    const sep = () => div().w(1).h(20).mx(4).bg(O.border);
    // Chat: the project's queen on a project (Start her if she isn't running); elsewhere, a list of queens.
    const onProject = names.includes(scope);
    // Always the chat dock: a queen that isn't running is started, and her chat docks once she's up.
    const chatQueen = (name) => {
      if (this.queenAgent(name) && liveBots().has(this.queenAgent(name).addr)) return this.popQueen(name);
      // Running under her own name though the plan hasn't caught up: chat with that one, never start a second.
      const named = terminals().find((x) => x.state === "live" && String(x.name ?? "").startsWith(`queen-${projectSlug(name)}`.slice(0, 32).replace(/-+$/, "")));
      if (named) return this.popChat({ addr: named.address, role: "queen", robot: null, queen: this.plans[name]?.queen ?? null, project: name, ticket: null, who: this.plans[name]?.queen ?? "Queen" });
      this.queenChatWanted = name;
      this.startQueen(name);
      notify({ title: `Starting ${this.plans[name]?.queen ?? "the queen"}…`, body: "Her chat opens on the right when she's ready.", level: "info", timeout: 6000 });
    };
    const chat = h_flex().id("isl-chat").h(36).px(12).gap(8).items_center().rounded(R.md).cursor_pointer()
      .when(this.islandMenu === "chat", (el) => el.bg(O.muted).text_color(O.fg))
      .when(this.islandMenu !== "chat", (el) => el.text_color(O.mutedFg).hover((st) => st.bg(O.hover).text_color(O.fg)))
      .on_click((_e, cx) => {
        cx.stop_propagation();
        if (onProject) { this.islandMenu = null; chatQueen(scope, cx); } else this.islandMenu = this.islandMenu === "chat" ? null : "chat";
        cx.notify();
      })
      .when(onProject, (el) => el.tooltip(`Chat with ${this.plans[scope]?.queen ?? "the queen"}`))
      .child(svg("mods/claude-chat/chat.svg").size(16).flex_none())
      .child(div().text_size(T.base).font_medium().child("Chat"));
    const chatMenu = v_flex().id("isl-menu-chat").w(260).max_h(360).p(6).gap(2).rounded(R.card).bg(O.card).border(1).border_color(O.cardEdge).shadow_lg().overflow_hidden()
      .on_click((_e, cx) => cx.stop_propagation())
      .child(div().px(8).pt(6).pb(4).child(ui.label("CHAT WITH A QUEEN")))
      .when(!names.length, (el) => el.child(div().px(8).py(6).text_size(T.sm).text_color(O.mutedFg).child("No projects yet.")))
      .children(names.map((n) => h_flex().id(`isl-q-${projectSlug(n)}`).h(40).px(8).gap(10).items_center().rounded(R.md).cursor_pointer().hover((st) => st.bg(O.hover))
        .on_click((_e, cx) => { cx.stop_propagation(); this.islandMenu = null; chatQueen(n, cx); cx.notify(); })
        .child(queenIcon(this.plans[n]?.queen, 26, this.queenAgent(n) ? "working" : "off"))
        .child(v_flex().flex_1().min_w(0)
          .child(div().truncate().text_size(T.base).font_medium().child(this.plans[n]?.queen ?? "Queen"))
          .child(div().truncate().text_size(T.xs).text_color(O.mutedFg).child(n)))
        .when(!this.queenAgent(n), (el) => el.child(div().text_size(T.xs).text_color(O.passive).child("Start")))));
    // The running bots as little faces (this project's on a project page); a tap pops its chat.
    const bots = (side?.agents ?? []).filter((a) => a.role !== "shepherd" && (!onProject || a.project === scope));
    const MAX_FACES = 6;
    const badge = (a) => div().id(`isl-bot-${a.key}`).size(32).flex_none().rounded_full().flex().items_center().justify_center().cursor_pointer()
      .border(2).border_color((a.status === "blocked" ? O.needs : a.status === "error" ? O.failed : JOB_COLOR[a.role] ?? O.border) + "99")
      .hover((st) => st.bg(O.hover))
      .tooltip(`${NAME(a)} · ${JOB(a.role)}${a.ticket ? ` · ${a.ticket}` : a.project ? ` · ${a.project.split(":")[0]}` : ""}`)
      .on_click((_e, cx) => { cx.stop_propagation(); this.islandMenu = null; this.popChat(a); cx.notify(); })
      .child(this.face(a, 24) ?? div());
    const faces = bots.length ? h_flex().gap(4).items_center().px(4)
      .children(bots.slice(0, MAX_FACES).map(badge))
      .when(bots.length > MAX_FACES, (el) => el.child(div().id("isl-more").h(32).px(8).rounded_full().flex().items_center().cursor_pointer()
        .bg(O.muted).text_size(T.xs).font_medium().text_color(O.mutedFg).hover((st) => st.text_color(O.fg)).tooltip("Every running agent")
        .on_click((_e, cx) => { cx.stop_propagation(); this.islandMenu = this.islandMenu === "agents" ? null : "agents"; cx.notify(); })
        .child(`+${bots.length - MAX_FACES}`))) : null;
    const agentsMenu = v_flex().id("isl-menu-agents").w(320).max_h(420).p(6).gap(2).rounded(R.card).bg(O.card).border(1).border_color(O.cardEdge).shadow_lg().overflow_hidden()
      .on_click((_e, cx) => cx.stop_propagation())
      .child(div().px(8).pt(6).pb(4).child(ui.label(onProject ? `AGENTS · ${scope.split(":")[0].toUpperCase()}` : "AGENTS")))
      .children(bots.map((a) => h_flex().id(`isl-ag-${a.key}`).h(44).px(8).gap(10).items_center().rounded(R.md).cursor_pointer().hover((st) => st.bg(O.hover))
        .on_click((_e, cx) => { cx.stop_propagation(); this.islandMenu = null; this.popChat(a); cx.notify(); })
        .child(this.face(a, 28) ?? div())
        .child(v_flex().flex_1().min_w(0)
          .child(div().truncate().text_size(T.base).font_medium().text_color(JOB_COLOR[a.role] ?? O.fg).child(NAME(a)))
          .child(div().truncate().text_size(T.xs).text_color(O.mutedFg).child(`${JOB(a.role)}${a.ticket ? ` · ${a.ticket}` : a.project ? ` · ${a.project.split(":")[0]}` : ""}`)))
        .child(ui.dot(a.status === "blocked" ? O.needs : a.status === "error" ? O.failed : a.status === "working" ? O.working : O.passive, 7))));
    const ask = this.sideAsk;
    const sideItem = (side, text) => h_flex().id(`isl-side-${side}`).h(34).px(10).gap(8).items_center().rounded(R.md).cursor_pointer().hover((st) => st.bg(O.hover))
      .on_click((_e, cx) => { cx.stop_propagation(); this.islandMenu = null; const { label: _l, ...view } = ask; this.openSide(side, view); cx.notify(); })
      .child(svg(`mods/workspace-chrome/panel-${side}.svg`).size(15).text_color(O.mutedFg))
      .child(div().text_size(T.base).child(text));
    const sideMenu = ask ? v_flex().id("isl-menu-side").w(240).p(6).gap(2).rounded(R.card).bg(O.card).border(1).border_color(O.cardEdge).shadow_lg()
      .on_click((_e, cx) => cx.stop_propagation())
      .child(div().px(10).pt(6).pb(4).child(ui.label(String(ask.label ?? "").toUpperCase())))
      .child(sideItem("right", "Open on the right")) : null;
    const pick = (side) => {
      const queen = onProject ? this.queenAgent(scope) : null;
      const where = scope === "all" ? "All boards" : scope === "unsorted" ? "No project" : scope.split(":")[0];
      const choice = (id, icon, text, onClick) => h_flex().id(`pick-${side}-${id}`).h(34).px(10).gap(8).items_center().rounded(R.md).cursor_pointer().hover((st) => st.bg(O.hover))
        .on_click((_e, cx) => { cx.stop_propagation(); this.islandMenu = null; onClick(cx); cx.notify(); })
        .child(svg(`mods/${icon}.svg`).size(15).text_color(O.mutedFg))
        .child(div().text_size(T.base).child(text));
      const page = (p, icon, text) => choice(p, icon, text, () => this.openSide(side, { kind: "page", scope, page: p }));
      return v_flex().id(`isl-menu-pick-${side}`).w(260).p(6).gap(2).rounded(R.card).bg(O.card).border(1).border_color(O.cardEdge).shadow_lg()
        .on_click((_e, cx) => cx.stop_propagation())
        .child(div().px(10).pt(6).pb(4).child(ui.label(`OPEN ON THE ${side.toUpperCase()}`)))
        .when(side === "left", (el) => el.child(choice("boards", "pr-review/icons/project", "Boards", () => { this.closeSide("left"); if (hiveHidden()) toggleHive(); })))
        .child(div().px(10).pt(8).pb(4).child(ui.label(where.toUpperCase())))
        .child(page("needs", "pr-review/icons/status-review", "Needs you"))
        .child(page("board", "pipeline-board/icons/board", "Board"))
        .when(onProject, (el) => el.child(page("overview", "pr-review/icons/project", "Overview")).child(page("agents", "pipeline-board/icons/bot", "Agents")).child(page("prs", "pr-review/icons/pr", "PRs")))
        .when(scope === "all", (el) => el.child(page("bots", "pipeline-board/icons/bot", "Agents")))
        .when(Boolean(queen), (el) => el.child(choice("queen", "workspace-chrome/terminal", `Chat with ${queen.who}`, (cx) => (side === "right" ? chatQueen(scope, cx) : this.openSide("left", { kind: "chat", agent: queen })))))
        .when(!onProject && names.length > 0, (el) => el.child(choice("queens", "workspace-chrome/terminal", "Chat with a queen…", () => { this.islandMenu = "chat"; })));
    };
    const typeMenu = menu("AGENT TYPE", [["", "All agents", null], ...this.agentTypes()], this.agentTypeOf(), (k) => this.setAgentType(k));
    const menus = { atype: typeMenu, ms: msMenu, sort: sortMenu, view: viewMenu, chat: chatMenu, agents: agentsMenu, side: sideMenu, "pick-left": pick("left"), "pick-right": pick("right") };
    const openMenu = menus[this.islandMenu];
    // What appears above the page bar (the filter bar, a menu) rises into place: drawn low and clear, then
    // (a frame later) moved up and faded in. Going away, it sinks and fades out before it's dropped.
    this.risen ??= {};
    this.riseTimers ??= {};
    const present = { menu: Boolean(openMenu) };
    const menuKey = openMenu ? this.islandMenu : this.leavingMenu;
    const stage = (key, here) => {
      const was = this.risen[key];
      if (here && (!was || was === "leaving")) {
        this.risen[key] = "low";
        this.riseTimers[key] = this.renderCx.timer.after(16, (cx) => { if (this.risen[key] === "low") this.risen[key] = "up"; cx.notify(); });
      } else if (!here && (was === "up" || was === "low")) {
        this.risen[key] = "leaving";
        this.riseTimers[key] = this.renderCx.timer.after(220, (cx) => { if (this.risen[key] === "leaving") { delete this.risen[key]; if (key === "menu") this.leavingMenu = null; } cx.notify(); });
      }
      return this.risen[key];
    };
    stage("bar", false);
    if (openMenu) this.leavingMenu = this.islandMenu;
    const menuStage = stage("menu", present.menu);
    const rise = (st, el) => {
      const up = st === "up";
      return div().relative().top(up ? 0 : 16).opacity(up ? 1 : 0)
        .transition("top", { duration: 220, easing: "ease-out" }).transition("opacity", { duration: 180, easing: "ease-out" })
        .child(el);
    };
    const menuEl = menuStage ? menus[menuKey] : null;
    // No bottom bar any more (its pages are in the nav, its filters in each board's controls row, the
    // right panel's button in the top bar); a menu something else opens still rises here.
    return v_flex().absolute().left(0).right(0).bottom(20).items_center().gap(8)
      .when(Boolean(menuEl), (el) => el.child(rise(menuStage, menuEl)));
  }

  // An agent as the popouts and chat tabs need it: { addr, role, robot, queen, project, ticket, who }.
  agentOf(c, addr) {
    const role = Object.entries(c.raw?.agents ?? {}).find(([, a]) => a === addr)?.[0] ?? "shepherd";
    const robot = c.raw?.robots?.[role] ?? null;
    return { addr, role, robot, queen: null, project: c.project ?? null, ticket: c.id, who: robot ?? JOB(role),
      prs: role === "builder" ? (c.raw?.prs ?? []).map((p) => ({ url: p.url, base: p.base })) : [] };
  }
  queenAgent(name) {
    const plan = this.plans[name];
    return plan?.lead ? { addr: plan.lead, role: "queen", robot: null, queen: plan.queen ?? null, project: name, ticket: null, who: plan.queen ?? "Queen" } : null;
  }
  // A queen's chat opens on her project: the project's page in the middle, her chat in the right panel.
  popQueen(name) { const a = this.queenAgent(name); if (!a) return; if (this.scopeOf() !== name) this.go(name, "overview"); this.popChat(a); }

  // A chat as a small window over the bottom right (above the queen button): a header with the face,
  // Full screen, Terminal and close, then Miguel's chat view on the session. Drag it anywhere; each
  // agent's reopens where it was dropped.
  // Right-click on a side panel (its header, its page, the boards): a pop-up at the pointer with what can
  // be done to the panel: close it, move it across, back to the boards.
  panelMenu(side) {
    const view = side ? shared(`pipeline.side.${side}`) : null;
    const items = 3;
    openOverlay({ mod: "pipeline-board", kind: "popup", frame: "none", width: 230, height: 24 + items * 36, props: { panelMenu: { side } } });
  }

  panelMenuView(m) {
    const side = m.side, view = shared(`pipeline.side.${side}`);
    const done = () => closeOverlay(props().overlay);
    const item = (id, icon, text, onClick, danger = false) => h_flex().id(`pm-${id}`).h(34).px(10).gap(9).items_center().rounded(R.md).cursor_pointer()
      .text_color(danger ? O.failed : O.fg).hover((st) => st.bg(O.hover))
      .on_mouse_down("left", (_e, cx) => { cx.stop_propagation(); onClick(); done(); })
      .child(svg(`mods/${icon}.svg`).size(14).text_color(danger ? O.failed : O.mutedFg))
      .child(div().text_size(T.base).child(text));
    return v_flex().size_full().p(6).gap(2).rounded(R.card).bg(O.card).border(1).border_color(O.cardEdge).font_family(SANS)
      .when(side === "left" && Boolean(view), (el) => el.child(item("boards", "pr-review/icons/project", "Show boards here", () => this.closeSide("left"))))
      .child(item("pick", side === "left" ? "workspace-chrome/panel-left" : "workspace-chrome/panel-right", "Show something else…", () => setShared("pipeline.pickSide", { side, at: Date.now() })))
      .child(div().h(1).mx(6).my(3).bg(O.border))
      .child(item("close", "workspace-chrome/x", "Close panel", () => (side === "left" ? (hiveHidden() ? null : toggleHive()) : this.closeDock()), true));
  }

  // A view for a side panel: a chat ({ kind: "chat", agent }) or a page of a board ({ kind: "page",
  // scope, page }). The left panel holds it in place of the sidebar; the right one is the chat dock.
  sideBlocks(view, side) {
    // The list of chats (a chat header's ←): pick one to open it in the same panel.
    if (view.kind === "chats") return {
      bar: { mod: "pipeline-board", props: { paneBar: view, docked: true, side } },
      body: { mod: "pipeline-board", props: { part: "chats", side } },
    };
    // PRs: the review list; a click shows the PR in the centre.
    // An agent's show (hive show): a markdown panel or a link card.
    if (view.kind === "show") return {
      bar: { mod: "pipeline-board", props: { paneBar: view, docked: true, side } },
      body: { mod: "pipeline-board", props: { part: "show", show: view.id, side } },
    };
    // A Claude Code session beside the page: the live chat when it runs in a Herdr terminal (resumed
    // there), else its conversation (read, with the reply box that resumes it).
    if (view.kind === "session") {
      return {
        bar: { mod: "pipeline-board", props: { paneBar: view, docked: true, side } },
        body: { mod: "pipeline-board", props: { part: "session", session: view.id, side } },
      };
    }
    if (view.kind === "prs") return {
      bar: { mod: "pipeline-board", props: { paneBar: view, docked: true, side } },
      body: { mod: "pipeline-board", props: { part: "prs", side } },
    };
    // Agents: running and past agents; a click opens the session in the centre.
    if (view.kind === "agents") return {
      bar: { mod: "pipeline-board", props: { paneBar: view, docked: true, side } },
      body: { mod: "pipeline-board", props: { part: "agents", side } },
    };
    // A bot's live terminal, under the same header as its chat (its button swaps back).
    if (view.kind === "terminal") return {
      bar: { mod: "pipeline-board", props: { chatBar: view.agent, docked: true, side, mode: "terminal" } },
      body: { terminal: view.agent.addr },
    };
    if (view.kind === "chat") return {
      bar: { mod: "pipeline-board", props: { chatBar: view.agent, docked: true, side } },
      body: { mod: "claude-chat", props: { terminal: view.agent.addr, skin: "hive", docked: true, side } },
    };
    // A page: just its content in the panel's card (no header; right-click it to move or close it).
    return {
      bar: null,
      body: { mod: "pipeline-board", props: { part: "pane", scope: view.scope, page: view.page, side } },
    };
  }

  // Opens `view` in the left or right panel (sliding it open when it was shut).
  // A copy inside a panel (its header, its page, a menu) asks the board to change the panels: its own
  // block is replaced by the change, which can cut its edit short. The board does it ("pipeline.sideOp").
  inPanel() {
    const p = props() ?? {};
    // (The bottom bar under a session in the centre isn't in a panel, and the board is hidden then: it acts itself.)
    return Boolean(p.chatBar || p.paneBar || p.docked || p.panelMenu || p.part === "chats" || p.part === "pane" || p.part === "sidebar" || p.part === "peek");
  }

  askBoard(op, side, view = null) {
    setShared("pipeline.sideOp", { op, side, view, at: Date.now() });
    return Promise.resolve();
  }

  openSide(side, view, opts = {}) {
    // The left panel is the nav: nothing else opens there.
    if (side === "left") return Promise.resolve();
    if (this.inPanel()) return this.askBoard("open", side, view);
    // The right panel is tabs (righttabs.js): opening adds a tab or focuses its own; `background` (a
    // bot's show) leaves you on the tab you're on, with a dot on the new one.
    if (side === "right") {
      if (view.kind === "chat") { setShared("pipeline.chatPopout", { addr: view.agent.addr, agent: view.agent }); setShared("pipeline.lastChat", view.agent); }
      this.addTab(view, opts);
      return opts.background ? Promise.resolve() : this.showRight().catch((e) => notify({ title: "Couldn't open it", body: String(e?.message ?? e), level: "error" }));
    }    const b = this.sideBlocks(view, side);
    let wasOpen = true;
    setShared(`pipeline.side.${side}`, view);
    return editLayout((tree) => {
      const [panel, bar, body] = side === "left" ? ["hive", "hive-bar", "hive-body"] : ["dock", "dock-bar", "dock-chat"];
      const P = findNode(tree, panel), B = findNode(tree, bar), C = findNode(tree, body);
      if (!P || !B || !C) { notify({ title: "No side panel", body: "Run install.sh: the pipeline layout needs its panels.", level: "warning" }); return false; }
      if (b.bar) B.content = b.bar;
      B.hidden = !b.bar;
      C.hidden = false;
      C.content = b.body;
      wasOpen = !P.hidden;
      // A view needs room: the sidebar's rail is too narrow for one.
      if (side === "left" && (P.size?.px ?? 0) < 360) P.size = { px: 420 };
    }).then(() => {
      if (!wasOpen) run("layout.show", { id: side === "left" ? "hive" : "dock" });
      else if ((shared(`pipeline.width.${side}`) ?? 999) < 200) run("layout.resize", { id: side === "left" ? "hive" : "dock", px: 420 });
    })
      .catch((e) => notify({ title: "Couldn't open it", body: String(e?.message ?? e), level: "error" }));
  }

  // Closes a side panel's view: the left goes back to the sidebar, the right slides shut.
  closeSide(side) {
    if (this.inPanel()) return this.askBoard("close", side);
    setShared(`pipeline.side.${side}`, null);
    if (side === "right") return Promise.resolve(this.closeDock());
    return editLayout((tree) => {
      const B = findNode(tree, "hive-bar"), C = findNode(tree, "hive-body");
      if (!B || !C) return false;
      B.hidden = true;
      B.size = { px: 52 };
      C.hidden = false; // a rail had hidden it
      C.content = { mod: "pipeline-board", props: { part: "sidebar" } };
    }).catch(() => {});
  }

  // Moves a side panel's view to the other side.
  swapSide(side, view) {
    if (this.inPanel()) return this.askBoard("swap", side, view);
    const other = side === "left" ? "right" : "left";
    this.closeSide(side);
    this.openSide(other, view);
  }

  // ── Drag to swap ──────────────────────────────────────────────────────────────
  // The three slots (left, center, right) each hold a view. Pressing a view's header starts a drag
  // ("pipeline.drag"); every other slot lights up; letting go over one asks the board to swap the two
  // ("pipeline.swap"). The board does it (it owns the centre's page), one layout edit at a time.
  slotOf() {
    const p = props() ?? {};
    if (p.part === "sidebar") return "left";
    if (p.part === "main" || p.part === "island") return "center";
    // The right panel's header copies made before they carried a side.
    return p.side ?? (p.docked ? "right" : null);
  }

  // A side panel with nothing in it: a click (either button) opens that side's picker.
  emptyPanel(side) {
    const pick = (_e, cx) => { cx.stop_propagation(); setShared("pipeline.pickSide", { side, at: Date.now() }); };
    return v_flex().id("empty-panel").size_full().rounded(18).bg(NEUTRAL[900]).items_center().justify_center().gap(8).cursor_pointer()
      .hover((st) => st.bg(NEUTRAL[800]))
      .on_mouse_down("left", pick).on_mouse_down("right", pick)
      .child(svg(`mods/workspace-chrome/panel-${side === "left" ? "left" : "right"}.svg`).size(18).text_color(O.passive))
      .child(div().text_size(T.sm).text_color(O.mutedFg).child("Nothing here, click to choose"));
  }

  // A side panel's grab handle: a short squiggle at the top centre that fades in as the pointer nears
  // the top (grabNear, from the panel's on_mouse_move); pressing it starts a drag.
  grabHandle(label) {
    const near = this.grabNear ?? 0;
    return div().id("grab-handle").absolute().top(2).left(0).right(0).h(16).flex().justify_center().cursor_grab()
      .on_mouse_down("left", (_e, cx) => { cx.stop_propagation(); this.startDrag(cx, label); })
      .child(div().w(64).h(8).mt(4).overflow_hidden().opacity(0.25 + 0.75 * near)
        .when(near === 0, (el) => el.opacity(0))
        .transition("opacity", { duration: 140, easing: "ease-out" })
        .child(svg("mods/pipeline-board/hive/squiggle-h.svg").absolute().top(0).left(0).w(3000).h(8).text_color(near > 0.7 ? HIVE.honey : "#ffffff")));
  }

  trackGrab(e, cx) {
    const y = e.local_position?.y ?? 999;
    const near = Math.round(Math.max(0, Math.min(1, 1 - y / 56)) * 10) / 10;
    if (near !== (this.grabNear ?? 0)) { this.grabNear = near; cx.notify(); }
  }

  startDrag(cx, label = null, color = null) {
    const slot = this.slotOf();
    if (!slot) return;
    setShared("pipeline.drag", { from: slot, at: Date.now() });
    // The card Herdr draws at the pointer while it moves (a mod can only draw in its own column).
    setShared("herdr.dragGhost", { label: label ?? "Moving", color: color ?? HIVE.honey });
    cx?.notify?.();
  }

  // A release over this slot: swap into it (back over its own slot, or nothing dragged: just clear).
  dropHere() {
    const drag = shared("pipeline.drag"), slot = this.slotOf();
    if (!drag) return false;
    setShared("pipeline.drag", null);
    setShared("herdr.dragGhost", null);
    this.dropHover = false;
    if (slot && drag.from !== slot && Date.now() - drag.at < 15000) setShared("pipeline.swap", { from: drag.from, to: slot, at: Date.now() });
    return true;
  }

  // A drop target's look while something else is being dragged: a dashed outline and "Swap here".
  dropMark() {
    const drag = shared("pipeline.drag");
    // A release that landed nowhere (a terminal, outside the window) leaves it set: it lapses.
    if (!drag || drag.from === this.slotOf() || Date.now() - drag.at > 8000) return null;
    this.dragLapse ??= this.renderCx?.timer.after(8100, (cx) => { this.dragLapse = null; if (shared("pipeline.drag")?.at === drag.at) { setShared("pipeline.drag", null); setShared("herdr.dragGhost", null); } cx.notify(); });
    const hot = Boolean(this.dropHover);
    const color = hot ? HIVE.honey : "#ffffffb3", period = hot ? 700 : 1600;
    const hEdge = (side) => div().absolute().left(8).right(8).h(8).overflow_hidden().when(side === "top", (el) => el.top(2)).when(side === "bottom", (el) => el.bottom(2))
      .child(svg("mods/pipeline-board/hive/squiggle-h.svg").absolute().top(0).w(3000).h(8).text_color(color).loop("left", { from: -12, to: 0, period }));
    const vEdge = (side) => div().absolute().top(8).bottom(8).w(12).overflow_hidden().when(side === "left", (el) => el.left(0)).when(side === "right", (el) => el.right(0))
      .child(svg("mods/pipeline-board/hive/squiggle.svg").absolute().left(0).w(12).h(3000).text_color(color).loop("top", { from: -24, to: 0, period }));
    return div().id("drop-zone").absolute().top(0).left(0).size_full().rounded(18).bg(hot ? HIVE.honey + "1f" : "#ffffff0a")
      .on_hover((h, cx) => { if (h !== Boolean(this.dropHover)) { this.dropHover = h; cx.notify(); } })
      .on_mouse_up("left", (_e, cx) => { if (this.dropHere()) cx.notify(); })
      .child(hEdge("top")).child(hEdge("bottom")).child(vEdge("left")).child(vEdge("right"))
      .child(div().absolute().top(0).left(0).size_full().flex().items_center().justify_center()
        .child(div().px(14).py(7).rounded_full().bg(NEUTRAL[900]).border(1).border_color(color)
          .text_size(T.sm).font_semibold().text_color(hot ? HIVE.honey : O.fg).child(hot ? "Drop to swap" : "Swap here")));
  }

  slotView(slot) {
    // The boards shown as a page (in a panel) are the boards.
    const norm = (v) => (v?.kind === "page" && v.page === "boards" ? { kind: "boards" } : v);
    if (slot === "left") return norm(shared("pipeline.side.left")) ?? { kind: "boards" };
    if (slot === "right") return dockOpen() ? norm(shared("pipeline.side.right")) : null;
    if (findNode(herdrLayout(), STACK)?.active === "agent") {
      // The agent in the centre: its header's props say who and how (chat or terminal).
      const hp = findNode(herdrLayout(), "agent-head")?.content?.props;
      if (hp?.chatBar) return { kind: hp.mode === "terminal" ? "terminal" : "chat", agent: hp.chatBar };
      return shared("pipeline.center");
    }
    return { kind: "page", scope: this.scopeOf(), page: this.pageOf() };
  }

  placeView(slot, view) {
    if (slot === "center") {
      if (!view || view.kind === "boards") return Promise.resolve();
      if (view.kind === "page") { this.go(view.scope, view.page); return Promise.resolve(); }
      if (view.kind === "ticket") { setShared("pipeline.openTicket", { id: view.ticket?.id }); return Promise.resolve(); }
      return this.openCenter(view.agent, view.kind === "terminal" ? "terminal" : "chat");
    }
    if (!view || (view.kind === "boards" && slot === "left")) return this.closeSide(slot);
    if (view.kind === "boards") return this.openSide(slot, { kind: "page", scope: "all", page: "boards" });
    return this.openSide(slot, view);
  }

  // Just swapped: both columns flash a gold squiggle outline that fades out (pipeline.landed).
  landedMark() {
    const l = shared("pipeline.landed"), slot = this.slotOf();
    if (!l || !l.slots.includes(slot) || Date.now() - l.at > 1200) return null;
    if (this.landedAt !== l.at) {
      this.landedAt = l.at;
      this.landedOn = true;
      this.landedTimer = this.renderCx?.timer.after(60, (cx) => { this.landedOn = false; cx.notify(); });
      this.landedEnd = this.renderCx?.timer.after(900, (cx) => cx.notify());
    }
    const hEdge = (side) => div().absolute().left(8).right(8).h(8).overflow_hidden().when(side === "top", (el) => el.top(2)).when(side === "bottom", (el) => el.bottom(2))
      .child(svg("mods/pipeline-board/hive/squiggle-h.svg").absolute().top(0).left(0).w(3000).h(8).text_color(HIVE.honey));
    const vEdge = (side) => div().absolute().top(8).bottom(8).w(12).overflow_hidden().when(side === "left", (el) => el.left(0)).when(side === "right", (el) => el.right(0))
      .child(svg("mods/pipeline-board/hive/squiggle.svg").absolute().top(0).left(0).w(12).h(3000).text_color(HIVE.honey));
    return div().absolute().top(0).left(0).size_full().rounded(18).bg(HIVE.honey + "14")
      .opacity(this.landedOn ? 1 : 0).transition("opacity", { duration: 700, easing: "ease-out" })
      .child(hEdge("top")).child(hEdge("bottom")).child(vEdge("left")).child(vEdge("right"));
  }

  async swapSlots(from, to) {
    if (from === "left" || to === "left") return; // the left panel is the nav
    let a = this.slotView(from), b = this.slotView(to);
    // The centre always shows something, and never the boards overview: what would land there instead
    // is this board's Board page (so the move still happens).
    const centerOk = (v) => v && v.kind !== "boards";
    const fallback = { kind: "page", scope: this.scopeOf(), page: "board" };
    if (to === "center" && !centerOk(a)) return notify({ title: "The boards list stays in a side panel", level: "info", timeout: 3000 });
    if (from === "center" && !centerOk(b)) b = fallback;
    await this.placeView(to, a);
    await this.placeView(from, b);
    setShared("pipeline.landed", { slots: [from, to], at: Date.now() });
  }

  // An agent's session in the centre: the layout's "agent" view (its header, its chat or terminal, and
  // the bottom bar), shown in place of the board. Any page or ⌘[ goes back to the board.
  // A bot with a known session draws with the session header wherever it opens.
  withSession(a) {
    if (!a || String(a.key ?? "").startsWith("sess-")) return a;
    const sess = this.tickets ? this.sessionOf(a) : null;
    if (!sess?.id) return a;
    return { ...a, key: `sess-${sess.id}`, session: sess.id, cwd: sess.cwd, who: `${NAME(a)} · ${a.ticket ?? (a.project ?? "").split(":")[0] ?? JOB(a.role)}` };
  }

  openCenter(a, mode = "chat") {
    if (this.inPanel()) return this.askBoard("center", mode, { agent: a });
    a = this.withSession(a);
    setShared("pipeline.center", { kind: mode === "terminal" ? "terminal" : "chat", agent: a });
    return editLayout((tree) => {
      const head = findNode(tree, "agent-head");
      // Herdr drops a block whose terminal ended (a chat restarted elsewhere): put the slot back under the head.
      let body = findNode(tree, "agent-chat");
      const card = findNode(tree, "agent-card");
      if (head && !body && card) { body = { id: "agent-chat", type: "block", radius: 18, content: null }; card.children = [...(card.children ?? []), body]; }
      if (!head || !body) { notify({ title: "No agent view", body: "Run install.sh: the pipeline layout needs it.", level: "warning" }); return false; }
      head.content = { mod: "pipeline-board", props: { chatBar: a, docked: true, side: "center", mode } };
      body.content = mode === "terminal" ? { terminal: a.addr } : { mod: "claude-chat", props: { terminal: a.addr, skin: "hive", docked: true, side: "center" } };
    }).then(() => run("layout.select", { stack: STACK, child: "agent" }))
      .catch((e) => notify({ title: "Couldn't open it", body: String(e?.message ?? e), level: "error" }));
  }

  // A ticket's page in the main panel: the agent slot's header becomes the ticket's bar (back, its
  // ID and title, Linear, its session and changes) and its body the ticket (pr-review's overview).
  ticketCenter(t, overview) {
    if (this.inPanel()) return this.askBoard("ticket", null, { ticket: t, overview });
    // A ticket opens on top of the page you're on (a project's page, My issues…), not by jumping to My
    // issues: the nav stays where it was, and ‹ steps back down the stack (the ticket you came from,
    // then the page). One stack per place: opening one from a ticket page stacks it on that one.
    const now = shared("pipeline.ticketOpen");
    const from = now?.from ?? this.currentView();
    const prev = now && now.ticket?.id !== t.id ? now : now?.prev ?? null;
    const fromTab = now?.fromTab ?? (this.hiveNames().includes(from) ? this.projTab?.[from] ?? "overview" : null);
    setShared("pipeline.ticketOpen", { ticket: t, overview, at: Date.now(), from, fromTab, prev: this.trimStack(prev) });
    if (from === "board" && this.tab !== "board") this.pickTab("board"); else showBoard(); // (the page, not a chat, in the centre)
    return Promise.resolve();
    setShared("pipeline.center", { kind: "ticket", ticket: t });
    return editLayout((tree) => {
      const head = findNode(tree, "agent-head");
      let body = findNode(tree, "agent-chat");
      const card = findNode(tree, "agent-card");
      if (head && !body && card) { body = { id: "agent-chat", type: "block", radius: 18, content: null }; card.children = [...(card.children ?? []), body]; }
      if (!head || !body) { notify({ title: "No agent view", body: "Run install.sh: the pipeline layout needs it.", level: "warning" }); return false; }
      head.content = { mod: "pipeline-board", props: { ticketBar: { ...t, hasSession: overview.hasSession, hasDiff: overview.hasDiff }, docked: true, side: "center" } };
      body.content = { mod: "pr-review", props: { ...overview, page: true } };
    }).then(() => run("layout.select", { stack: STACK, child: "agent" }))
      .catch((e) => notify({ title: "Couldn't open it", body: String(e?.message ?? e), level: "error" }));
  }

  // The sidebar hidden (not collapsed: hidden): pointing at the page's left edge slides the nav out over
  // the page; moving off it (or picking something) slides it away. Collapsed and open don't do this.
  edgeNav(t, side) {
    if (!hiveHidden()) { if (this.edgeNavUp) this.edgeNavUp = false; return []; }
    const up = Boolean(this.edgeNavUp);
    const hot = div().id("edge-nav-hot").absolute().top(0).bottom(0).left(0).w(10)
      .on_hover((h, cx) => {
        if (h) this.edgeNavT = cx.timer.after(140, (cx) => { this.edgeNavUp = true; cx.notify(); });
        else if (!this.edgeNavUp) this.edgeNavT = null;
      });
    if (!up) return [hot];
    const panel = v_flex().id("edge-nav").absolute().top(4).bottom(4).left(4).w(268).pt(8).rounded(18).overflow_hidden()
      .bg(NEUTRAL[900] + "f2").border(1).border_color(O.cardEdge).shadow_lg()
      .on_hover((h, cx) => {
        if (h) { this.edgeNavT = null; return; }
        this.edgeNavT = cx.timer.after(220, (cx) => { this.edgeNavUp = false; cx.notify(); });
      })
      // Picking something shuts it.
      .on_mouse_up("left", (_e, cx) => { this.edgeNavT = cx.timer.after(120, (cx) => { this.edgeNavUp = false; cx.notify(); }); })
      .child(this.sidebar(t, side));
    return [hot, panel];
  }

  // A ticket as a page of My issues: its bar over pr-review's ticket view (made outside render, as it
  // makes inputs: a timer makes it, then the page draws it).
  ticketPage(to) {
    if (this.ticketEntFor !== to.at && !this.ticketEntT && this.renderCx) {
      this.ticketEntT = this.renderCx.timer.after(0, (cx) => {
        this.ticketEntT = null;
        const now = shared("pipeline.ticketOpen");
        if (!now) return;
        // (As pr-review drives it: a plain object made with this view's context, drawn with the theme.)
        this.ticketEnt = new TicketOverview({ ...now.overview, page: true }, cx);
        this.ticketEntFor = now.at;
        cx.notify();
      });
    }
    const ready = this.ticketEntFor === to.at && this.ticketEnt;
    return v_flex().flex_1().min_h(0).px(12).pt(4).pb(12)
      .child(v_flex().id("ticket-page").flex_1().min_h(0).rounded(R.box).bg(isLight() ? O.cardHover : NEUTRAL[900]).border(1).border_color(O.cardEdge).overflow_hidden()
        .child(div().flex_none().h(44).border_b(1).border_color(O.border)
          .child(this.ticketBar({ ...to.ticket, hasSession: to.overview?.hasSession, hasDiff: to.overview?.hasDiff }, true)))
        .child(ready ? div().flex_1().min_h(0).child(this.ticketEnt.render(theme()))
          : this.ticketSkeleton()));
  }

  // The ticket page's shape while it opens (a frame or two; longer only the first time).
  ticketSkeleton() {
    const bone = (w, h = 12) => div().w(w).h(h).flex_none().rounded(R.sm).bg(O.fg + "12");
    return h_flex().flex_1().min_h(0).items_start()
      .child(v_flex().flex_1().min_w(0).items_center().px(32).pt(28)
        .child(v_flex().w_full().max_w(860).gap(14).child(bone("60%", 22)).child(div().h(6)).child(bone("92%")).child(bone("84%")).child(bone("70%"))
          .child(div().h(10)).child(bone(140, 14)).child(bone("88%")).child(bone("76%"))))
      .child(v_flex().w(320).flex_none().p(20).gap(14).children([0, 1, 2, 3, 4].map(() => h_flex().gap(10).child(bone(70)).child(bone(120)))));
  }

  // (The ticket stack, kept short: 20 deep.)
  trimStack(o, n = 0) { return !o ? null : n >= 20 ? null : { ...o, prev: this.trimStack(o.prev, n + 1) }; }

  // One step back down the ticket stack: the ticket before, else the page it was opened on.
  ticketBack() {
    const now = shared("pipeline.ticketOpen");
    setShared("pipeline.ticketOpen", now?.prev ? { ...now.prev, at: Date.now() } : null);
  }

  // The breadcrumb that stands in for a project's page tabs once something is open on top (a ticket, a
  // PR): Project › Page › what's open. Each earlier part is a chip that goes back to it.
  // parts: [[label, go?]…], the last is what's open (not a link).
  crumbParts(parts) {
    const out = [];
    parts.forEach(([label, go], i) => {
      if (i) out.push(svg("mods/workspace-chrome/chevron-right.svg").size(13).flex_none().text_color(O.passive));
      const last = i === parts.length - 1;
      out.push(last ? div().flex_1().min_w(0).truncate().text_size(T.base).font_semibold().text_color(O.fg).child(label)
        : this.pageItem(`crumb-${i}`, go, div().id(`crumb-${i}`).h(28).px(10).flex_none().rounded_full().flex().items_center().cursor_pointer()
          .text_size(T.sm).font_medium().text_color(O.mutedFg).hover((st) => st.bg(O.fg + "14").text_color(O.fg))
          .on_mouse_down("left", (_e, cx) => { cx.stop_propagation(); go(cx); cx.notify(); }).child(label)));
    });
    return out;
  }

  // The bar over a ticket in the main panel.
  ticketBar(t, crumb = false) {
    // (Each joins the page's keyboard walk: pageItem.)
    const btn = (id, icon, tip, onClick) => this.pageItem(id, onClick, div().id(id).size(28).flex_none().rounded_full().flex().items_center().justify_center()
      .cursor_pointer().hover((st) => st.bg(O.fg + "14")).tooltip(tip)
      .on_mouse_down("left", (_e, cx) => { cx.stop_propagation(); onClick(); cx.notify(); })
      .child(svg(icon).size(15).text_color(O.fg + "b3")));
    const pill = (id, label, onClick) => this.pageItem(id, onClick, div().id(id).h(28).px(10).flex_none().rounded_full().flex().items_center().cursor_pointer()
      .border(1).border_color(O.border).text_size(T.xs).text_color(O.fg).hover((st) => st.bg(O.fg + "10"))
      .on_mouse_down("left", (_e, cx) => { cx.stop_propagation(); onClick(); cx.notify(); }).child(label));
    return h_flex().id("ticket-head").size_full().pl(10).pr(8).gap(10).items_center().rounded_t(18).font_family(SANS).text_color(O.fg)
      // (Straight back to the page: back() would shut the right panel first.)
      .child(btn("tb-back", "mods/workspace-chrome/chevron-left.svg", "Back", () => (shared("pipeline.ticketOpen") ? this.ticketBack() : showBoard())))
      // The breadcrumb, where it was opened: Project › Board › ID title (or My issues › ID title).
      .when(crumb, (el) => el.children((() => {
        const to = shared("pipeline.ticketOpen") ?? {}, f = to.from;
        const shut = () => setShared("pipeline.ticketOpen", null);
        const here = `${t.id}  ${t.title || ""}`;
        if (f && this.hiveNames().includes(f)) {
          const pg = to.fromTab ?? "overview";
          return this.crumbParts([[f, () => { shut(); this.go(f, "overview"); }], [{ overview: "Overview", board: "Board", agents: "Agents", prs: "PRs", releases: "Releases" }[pg] ?? "Overview", () => { shut(); this.go(f, pg); }], [here]]);
        }
        return this.crumbParts([[f === "reviews" ? "Reviews" : f === "projects" ? "Projects" : "My issues", shut], [here]]);
      })()))
      .when(!crumb, (el) => el.child(div().flex_none().font_family(MONO).text_size(T.sm).text_color(O.mutedFg).child(t.id))
        .child(div().flex_1().min_w(0).overflow_hidden().whitespace_nowrap().text_ellipsis().text_size(T.base).font_semibold().child(t.title || "")))
      .when(Boolean(t.hasSession), (el) => el.child(pill("tb-sess", "Session", () => setShared("pipeline.openTicket", { id: t.id, session: true }))))
      .when(Boolean(t.hasDiff), (el) => el.child(pill("tb-diff", "Changes", () => setShared("pipeline.openTicket", { id: t.id, diff: true }))))
      .when(Boolean(t.url), (el) => el.child(pill("tb-linear", "Open in Linear", () => openLink(t.url))))
      .child(btn("tb-close", "mods/workspace-chrome/x.svg", "Close", () => { if (shared("pipeline.ticketOpen")) setShared("pipeline.ticketOpen", null); else showBoard(); }));
  }

  // A chat opens in the dock on the right: the layout is rewritten with that bot in the dock's chat
  // block, its header, and the board's backdrop behind it. Drag the dock's edge to resize it.
  popChat(a, { wide = false } = {}) {
    if (this.inPanel()) return this.askBoard("chat", wide ? "wide" : "right", { agent: a });
    a = this.withSession(a);
    // A plain Claude chat (not a pipeline bot) opens in the board's own chat view, as the Chats page does:
    // it shows a question or permission as a card you can answer, and what the agent is doing.
    if (a.role === "assistant" && a.session && !wide) return this.openSide("right", { kind: "session", id: a.session, title: a.who ?? "Chat" });
    // A bot's chat: a tab in the right panel (its live claude-chat under the tab strip).
    return this.openSide("right", { kind: "chat", agent: a });
  }

  // The right panel's width, from its header: under RAIL_AT it's the rail (the chat hidden, the header
  // filling the panel), over it the chat. Settled for a moment first, so a slide passing through
  // doesn't flip it twice.
  // (Its timer is the size callback's own context: one kept from the last render never fires.)
  dockWidth(w, side = "right", cx = this.renderCx) {
    if (Math.abs((shared(`pipeline.width.${side}`) ?? 0) - w) > 4) setShared(`pipeline.width.${side}`, Math.round(w));
    const rail = w < 170;
    const bodyOf = () => (side === "left" ? "hive-body" : activeWeb() ?? "dock-chat");
    const body = findNode(herdrLayout(), bodyOf());
    if (this.dockRailOn === undefined) this.dockRailOn = Boolean(body?.hidden);
    // A pending switch that never ran (a reload cancels timers but keeps state) is forgotten after a second.
    if ((rail === Boolean(this.dockRailOn) && rail === Boolean(body?.hidden)) || (this.railTimer && Date.now() - (this.railTimerAt ?? 0) < 1000)) return;
    this.railTimerAt = Date.now();
    this.railTimer = cx.timer.after(220, (cx) => {
      this.railTimer = null;
      if (side === "right" ? !dockOpen() : hiveHidden()) return;
      this.dockRailOn = rail;
      // Click-level commands, not layout.set: that rewrites the file and starts every click over, so
      // the width just dragged (the rail) snapped back open.
      const [barId, bodyId] = [side === "left" ? "hive-bar" : "dock-bar", bodyOf()];
      run(rail ? "layout.hide" : "layout.show", { id: bodyId });
      run("layout.resize", rail ? { id: barId, weight: 1 } : { id: barId, px: 52 });
      cx.notify();
    });
  }

  // A side panel at its rail stop: what it holds, compact (a chat or terminal: the bot's face; a page:
  // its icon over its board), and a click widens it back. On the right, the other running agents follow
  // (a click opens that chat, wide).
  dockRail(side = "right") {
    const view = shared(`pipeline.side.${side}`);
    const widen = () => run("layout.resize", { id: side === "left" ? "hive" : "dock", px: side === "left" ? 420 : 420 });
    const PAGE_ICON = { needs: "pr-review/icons/status-review", board: "pipeline-board/icons/board", overview: "pr-review/icons/project",
      agents: "pipeline-board/icons/bot", prs: "pr-review/icons/pr", releases: "pr-review/icons/version", docs: "workspace-chrome/file-text",
      bots: "pipeline-board/icons/bot", assistants: "pipeline-board/icons/bot", boards: "pr-review/icons/project" };
    const agents = (shared("pipeline.side")?.agents ?? []).filter((a) => a.role !== "shepherd");
    const live = (addr) => agents.find((x) => x.addr === addr);
    // The held thing.
    let held = null;
    if (view?.kind === "chat" || view?.kind === "terminal") {
      const a = live(view.agent?.addr) ?? view.agent;
      const tint = (a.role === "queen" ? HIVE.honey : JOB_COLOR[a.role]) ?? O.fg;
      held = div().id("rail-held").size(52).flex_none().relative().rounded_full().bg(NEUTRAL[800]).flex().items_center().justify_center().cursor_pointer()
        .border(2).border_color(tint).hover((st) => st.bg(NEUTRAL[700]))
        .tooltip(`${NAME(a)}${view.kind === "terminal" ? " · terminal" : ""} · click to widen`)
        .on_mouse_down("left", (_e, cx) => { cx.stop_propagation(); widen(); })
        .child(this.face(a, 38) ?? div())
        .when(a.status === "working", (el) => el.child(div().absolute().bottom(-9).left(12).child(this.thinking(a, 28, tint, true))))
        .when(a.status === "blocked", (el) => el.child(div().absolute().top(0).right(0).child(ui.dot(O.needs, 10))))
        .when(view.kind === "terminal", (el) => el.child(div().absolute().bottom(-2).right(-2).size(20).rounded_full().bg(NEUTRAL[900]).flex().items_center().justify_center()
          .child(svg("mods/workspace-chrome/terminal.svg").size(11).text_color(O.fg))));
    } else if (view?.kind === "page") {
      const bd = this.backdropOf(view.scope === "all" ? "board" : view.scope);
      const sd = shared("pipeline.side") ?? {};
      const waiting = view.scope === "all" ? (sd.needCount ?? 0) : view.scope === "unsorted" ? 0 : ((sd.projects ?? []).find((p) => p.name === view.scope)?.needs ?? 0);
      held = v_flex().id("rail-held").items_center().gap(6).cursor_pointer()
        .tooltip(`${(PROJECT_PAGES.concat(ALL_PAGES).find(([k]) => k === view.page) ?? [0, view.page === "needs" ? "Needs you" : "Board"])[1]} · click to widen`)
        .on_mouse_down("left", (_e, cx) => { cx.stop_propagation(); widen(); })
        .child(div().size(48).relative().rounded_full().bg(NEUTRAL[800]).border(2).border_color(O.border).flex().items_center().justify_center().hover((st) => st.bg(NEUTRAL[700]))
          .child(svg(`mods/${PAGE_ICON[view.page] ?? "pr-review/icons/project"}.svg`).size(20).text_color(O.fg))
          // Needs you: how many are waiting, in a red circle on the icon.
          // (Always shown: red with the count when something's waiting, a grey 0 when nothing is.)
          .when(view.page === "needs", (el) => el.child(h_flex().absolute().top(-6).right(-8).h(20).min_w(20).px(5).rounded_full().bg(waiting > 0 ? O.needs : NEUTRAL[700])
            .border(2).border_color(NEUTRAL[900]).items_center().justify_center().text_size(T.xs).font_bold().text_color("#ffffff").child(String(waiting)))))
        .child(div().size(18).rounded_full().when(Boolean(SOLIDS[bd]), (el) => el.bg(SOLIDS[bd]))
          .when(!SOLIDS[bd], (el) => el.child(image(`mods/pipeline-board/backdrops/${bd}-dot.png`).size_full())));
    }
    // Holding a chat: every open chat as a face, in one list (queens first), the one showing in the
    // selection box (grey, a still wavy outline, as the bottom bar's); a click on it widens the panel,
    // on another opens that chat. Holding a page: the page, then the chats.
    const chatHeld = view?.kind === "chat" || view?.kind === "terminal";
    const heldAddr = chatHeld ? view.agent?.addr : null;
    // The held chat is always one of the faces, in the selection box: added when the running bots
    // don't list it (a queen under another address, a bot that just ended), never the old big circle.
    const same = (a) => a.addr === heldAddr || (Boolean(view?.agent?.key) && a.key === view.agent.key);
    const heldAgent = chatHeld ? (agents.find(same) ?? { ...view.agent, key: view.agent?.key ?? `held-${heldAddr}` }) : null;
    if (heldAgent && !agents.includes(heldAgent)) agents.unshift(heldAgent);
    const inList = chatHeld;
    // Holding the Chats list: the same faces, none selected.
    const chatsList = view?.kind === "chats" || view?.kind === "agents";
    const others = chatHeld || chatsList ? agents.filter(() => true).sort((a, b) => (b.role === "queen") - (a.role === "queen")) : [];
    // Holding PRs: each PR's author, the open one in the selection box; a click opens it.
    if (view?.kind === "prs") {
      const sel = shared("pipeline.prSel");
      return v_flex().size_full().items_center().gap(6).pt(14).rounded(18).bg(NEUTRAL[900]).overflow_y_scrollbar()
        .children(prItems(this).map((it) => this.railHover(side, `pr-${it.id}`, `${it.title} · ${it.where}`, div().id(`rail-pr-${it.id}`).size(52).flex_none().relative()
          .rounded(R.md).flex().items_center().justify_center().cursor_pointer()
          .when(sel === it.id, (el) => el.bg(O.muted).child(wavyOutline(52, 52, "#a78bfad9", { r: 9, inset: 1.5, amp: 1.2, period: 10 })))
          .when(sel !== it.id, (el) => el.hover((st) => st.bg(NEUTRAL[800])))
          .on_mouse_down("left", (_e, cx) => { cx.stop_propagation(); setShared("pipeline.prSel", it.id); setShared("pipeline.goScope", { scope: "prs", at: Date.now() }); cx.notify(); })
          .child(it.meta?.avatar ? image(it.meta.avatar).size(30).rounded_full() : div().size(30).rounded_full().bg(NEUTRAL[700])))));
    }
    // Holding Boards: the boards as circles (the sidebar's rail), the one you're on in the selection box.
    if (view?.kind === "page" && view.page === "boards") {
      const sd = shared("pipeline.side") ?? {};
      const scope = this.scopeOf();
      const keys = [["all", "All boards", sd.needCount ?? 0], ...(sd.projects ?? []).map((p) => [p.name, p.name.split(":")[0], p.needs ?? 0]), ["unsorted", "No project", 0]];
      const dot = (key) => {
        const bd = this.backdropOf(key === "all" ? "board" : key);
        return div().size(32).flex_none().rounded_full().when(Boolean(SOLIDS[bd]), (el) => el.bg(SOLIDS[bd]))
          .when(!SOLIDS[bd], (el) => el.child(image(`mods/pipeline-board/backdrops/${bd}-dot.png`).size_full()));
      };
      return v_flex().size_full().items_center().gap(6).pt(14).rounded(18).bg(NEUTRAL[900]).overflow_y_scrollbar()
        .children(keys.map(([key, label, needs]) => this.railHover(side, `bd-${key}`, needs > 0 ? `${label} · ${needs} waiting on you` : label, div().id(`rail-bd-${projectSlug(key)}`).size(52).flex_none().relative().rounded(R.md)
          .flex().items_center().justify_center().cursor_pointer()
          .when(key === scope, (el) => el.bg(O.muted).child(wavyOutline(52, 52, (BACKDROP_TINT[this.backdropOf(key === "all" ? "board" : key)] ?? "#ffffff") + "d9", { r: 9, inset: 1.5, amp: 1.2, period: 10 })))
          .when(key !== scope, (el) => el.hover((st) => st.bg(NEUTRAL[800])))
          .on_mouse_down("left", (_e, cx) => { cx.stop_propagation(); setShared("pipeline.goScope", { scope: key, at: Date.now() }); cx.notify(); })
          .child(dot(key))
          .when(needs > 0, (el) => el.child(div().absolute().top(4).right(4).child(ui.dot(O.needs, 8)))))));
    }
    return v_flex().size_full().items_center().gap(6).pt(14).rounded(18).bg(NEUTRAL[900]).overflow_y_scrollbar()
      .when(Boolean(held) && !inList, (el) => el.child(held))
      .when(Boolean(held) && !inList && others.length > 0, (el) => el.child(div().w(28).h(1).my(4).bg(O.border)))
      .children(others.map((a) => a === heldAgent ? this.railHover(side, a.key, `${NAME(a)} · ${JOB(a.role)}${a.ticket ? ` · ${a.ticket}` : ""}${view.kind === "terminal" ? " · terminal" : ""} · click to widen`, div().id(`rail-${a.key}`).size(52).flex_none().relative().rounded(R.md).bg(O.muted)
        .flex().items_center().justify_center().cursor_pointer()
        .on_mouse_down("left", (_e, cx) => { cx.stop_propagation(); widen(); })
        .child(wavyOutline(52, 52, ((a.role === "queen" ? HIVE.honey : JOB_COLOR[a.role]) ?? "#ffffff") + "d9", { r: 9, inset: 1.5, amp: 1.2, period: 10 }))
        .child(this.face(a, 34) ?? div())
        .when(a.status === "working", (el) => el.child(div().absolute().bottom(-1).left(12).child(this.thinking(a, 28, (a.role === "queen" ? HIVE.honey : JOB_COLOR[a.role]) ?? O.fg, true))))
        .when(a.status === "blocked", (el) => el.child(div().absolute().top(3).right(3).child(ui.dot(O.needs, 8))))
        .when(view.kind === "terminal", (el) => el.child(div().absolute().bottom(-2).right(-2).size(20).rounded_full().bg(NEUTRAL[900]).flex().items_center().justify_center()
          .child(svg("mods/workspace-chrome/terminal.svg").size(11).text_color(O.fg)))))
      : this.railHover(side, a.key, `${NAME(a)} · ${JOB(a.role)}${a.ticket ? ` · ${a.ticket}` : ""}${a.status === "working" ? " · working" : a.status === "blocked" ? " · waiting on you" : ""}`, div().id(`rail-${a.key}`).size(52).flex_none().relative().rounded(R.md).flex().items_center().justify_center().cursor_pointer()
        .hover((st) => st.bg(NEUTRAL[800]))
        .on_mouse_down("left", (_e, cx) => { cx.stop_propagation(); if (side === "left") this.openSide("left", { kind: "chat", agent: a }); else this.popChat(a, { wide: true }); })
        .child(this.face(a, 30) ?? div())
        .when(a.status === "working", (el) => el.child(div().absolute().bottom(-5).left(9).child(this.thinking(a, 22, (a.role === "queen" ? HIVE.honey : JOB_COLOR[a.role]) ?? O.fg, true))))
        .when(a.status === "blocked", (el) => el.child(div().absolute().top(2).right(2).child(ui.dot(O.needs, 8)))))));
  }

  // A rail item's name on hover: a small label card beside it, opening toward the middle of the window
  // (a tooltip would be cut off at the narrow panel's edge).
  railHover(side, id, label, row) {
    const right = side !== "left";
    return HoverCard.new(`rt-${projectSlug(String(id))}`).anchor(right ? "right_center" : "left_center").open_delay(250).close_delay(0)
      .trigger(row)
      .content(div().when(right, (el) => el.mr(10)).when(!right, (el) => el.ml(10)).px(10).py(5).rounded(R.md).bg(NEUTRAL[800]).border(1).border_color(O.border).shadow_lg()
        .text_size(T.sm).font_medium().text_color(O.fg).child(label));
  }

  closeDock() {
    if (this.inPanel()) return this.askBoard("close", "right");
    setShared("pipeline.chatPopout", null);
    run("layout.hide", { id: "dock" });
  }

  // The board's backdrop behind the dock (a plain dark one off a board), so the board seems to run on.
  // The window's backdrop: the board's own on a board or any of a project's pages, else All tickets'.
  // The width a page has (container queries by hand: GPUI has none): a side panel's own width, or the
  // board's main area. Pages switch layouts on it: narrow (< 720) stacks columns and drops secondary
  // cells; tiny (< 480) shortens labels too.
  cw() { return (props()?.part === "pane" ? this.paneW : this.mainSize?.width) ?? 1200; }
  narrow() { return this.cw() < 720; }
  tiny() { return this.cw() < 480; }

  // A page's content, as it is (no easing in: pages switch straight over).
  // One stop on the page's keyboard walk: recorded in order, ringed while the keys are on it.
  pageItem(id, go, el) {
    if (!this.pageNext || !go) return el;
    this.pageNext.push({ id, go });
    if (!(this.pageOn && this.pageCur === id && this.zoneFocus?.is_focused())) return el;
    return squiggled(el, `kb-${id}`, (this.kbSz ??= {}), O.fg + "d9", { r: 9, inset: 1, amp: 1, period: 10 });
  }

  pageIn(content) {
    if (this.pageNext) { setPageKb(null); this.pageRows = this.pageNext; this.pageNext = null; }
    // Back on the board (not just redrawn while a session fills the centre): the centre holds a page again.
    if (props()?.part === "main" && shared("pipeline.center") && findNode(herdrLayout(), STACK)?.active === "board") setShared("pipeline.center", null);
    // A new page settles in: fades up from 6px below (not on every redraw: only when the page changes).
    const key = `${this.currentView?.() ?? ""}|${this.scopeOf?.() ?? ""}|${shared("pipeline.ticketOpen")?.at ?? ""}`;
    return this.enter(`page:${key}`, v_flex().flex_1().min_h(0).child(content));
  }

  // An entrance (subtle): drawn see-through and 6px low the first time `key` shows, then faded up to its
  // place a frame later; once in, it stays put until another key shows. `slot` keeps several apart (the page,
  // the nav's list).
  enter(key, el, { slot = "page", dy = 6 } = {}) {
    this.entered ??= {};
    const e = this.entered[slot];
    if (!e || e.key !== key) {
      this.entered[slot] = { key, on: false };
      (this.enterT ??= {})[slot] = this.renderCx?.timer.after(16, (cx) => { const n = this.entered[slot]; if (n?.key === key) { n.on = true; cx.notify(); } });
    }
    const on = this.entered[slot].on;
    return el.relative().opacity(on ? 1 : 0).top(on ? 0 : dy)
      .transition("opacity", { duration: 200, easing: "ease-out" }).transition("top", { duration: 260, easing: "ease-out" });
  }


  // One backdrop for the whole app, whatever place or board you're in: the one picked in Settings (or
  // the board switcher), else Tickets' old one. Places and projects keep their own colours for their
  // circles, thumbnails and accents (backdropOf), but the window's background doesn't change with them.
  // Light and dark mode each keep their own ("backdrop:app:light" / ":dark"; before that, one for both).
  backdropName() { return this.appBackdrop(); }
  appBackdrop(mode = isLight() ? "light" : "dark") {
    try { const saved = localStorage.getItem(`backdrop:app:${mode}`); if (saved && BACKDROPS.includes(saved)) return saved; } catch {}
    try { const saved = localStorage.getItem("backdrop:app"); if (saved && BACKDROPS.includes(saved)) return saved; } catch {}
    try { const old = localStorage.getItem("backdrop:board"); if (old && BACKDROPS.includes(old)) return old; } catch {}
    return "volcano";
  }

  dockBackground() {
    const name = this.backdropName();
    return SOLIDS[name] ?? { image: `mods/pipeline-board/backdrops/${name}.png`, fit: "cover" };
  }

  themeFadeEl() {
    const f = this.themeFade;
    if (!f) return null;
    return div().absolute().top(0).left(0).size_full().rounded(18).bg(f.color)
      .opacity(f.go ? 0 : 1).transition("opacity", { duration: 560, easing: "ease-in-out" });
  }

  // Swapping boards: the old backdrop stays over the board's area (behind the lists), then fades out
  // onto the new one the window now shows. The window's own background can't animate.
  backdropFade() {
    const name = this.backdropName();
    if (this.shownBackdrop && name !== this.shownBackdrop) {
      this.fade = { from: this.shownBackdrop, go: false };
      this.fadeTimers = [
        this.renderCx.timer.after(30, (cx) => { if (this.fade) this.fade.go = true; cx.notify(); }),
        this.renderCx.timer.after(900, (cx) => { this.fade = null; cx.notify(); }),
      ];
    }
    this.shownBackdrop = name;
    const f = this.fade;
    if (!f) return null;
    const { width: w = 0, height: h = 0 } = this.mainSize ?? {};
    const iw = Math.max(w, h * 1.6), ih = iw / 1.6; // the pictures are 320×200: cover the area
    return div().absolute().top(0).left(0).size_full().overflow_hidden()
      .opacity(f.go ? 0 : 1).transition("opacity", { duration: 520, delay: 140, easing: "ease-out" })
      .when(Boolean(SOLIDS[f.from]), (el) => el.bg(SOLIDS[f.from]))
      .when(!SOLIDS[f.from] && w > 0, (el) => el.child(image(`mods/pipeline-board/backdrops/${f.from}.png`).absolute().w(iw).h(ih).left((w - iw) / 2).top((h - ih) / 2)));
  }

  // One backdrop for the whole window, on the layout's root; the sidebar, the dock and the gaps between
  // them are see-through, so it runs on unbroken behind everything (not a copy per panel).
  matchDock() {
    const want = JSON.stringify(this.dockBackground());
    if (want === this.dockBg || this.matching) return;
    this.dockBg = want;
    this.matching = true;
    this.renderCx.timer.after(0, () => {
      this.matching = false;
      editLayout((tree) => {
        tree.background = JSON.parse(want);
        for (const id of ["dock", "hive"]) { const n = findNode(tree, id); if (n) delete n.background; }
      }).catch(() => {});
    });
  }

  // Every running agent you can chat with (queens first, then by project), for a side panel.
  // An empty state: its words centred in a box with a still, faint squiggle round it. A box without a
  // fixed width takes its container's and is measured for the outline.
  wavyEmpty(id, content, w, h) {
    const mw = w ?? this.emptySz?.[id];
    return div().id(`we-${id}`).relative().h(h).flex().items_center().justify_center()
      .when(w != null, (el) => el.w(w).flex_none()).when(w == null, (el) => el.w_full()
        .on_size_change((size, cx) => {
          this.emptySz ??= {};
          if (Math.abs((this.emptySz[id] ?? -1) - size.width) > 0.5) { this.emptySz[id] = size.width; cx.notify(); }
        }))
      .when(mw != null, (el) => el.child(wavyOutline(mw, h, O.fg + "33", { r: 14, inset: 3, amp: 1.6, period: 13 })))
      .child(content);
  }

  // A bot's "thinking" squiggle: rocking in its colour while it works, a faint flat line otherwise.
  thinking(a, w, color, quiet = false) {
    const live = (shared("pipeline.side")?.agents ?? []).find((x) => x.addr === a?.addr) ?? a;
    if (live?.status !== "working") return quiet ? null : div().w(w).h(1).mt(3).rounded_full().bg(O.border);
    return div().relative().w(w).h(6).overflow_hidden()
      // (Still: a loop per working bot woke the whole sidebar 30 times a second.)
      .child(svg("mods/pipeline-board/hive/squiggle-h.svg").absolute().top(-1).w(3000).h(8).text_color(color));
  }

  // The Agents panel: Running (waiting on you, working, idle) then History (ended, newest first). A
  // running one opens its Claude Code session in the centre; an ended one opens its ticket.
  agentsList(side) {
    const sd = shared("pipeline.side") ?? {};
    const live = sd.agents ?? [];
    const rank = (a) => (a.status === "blocked" ? 0 : a.status === "error" ? 1 : a.status === "working" ? 2 : 3);
    const running = [...live].sort((a, b) => rank(a) - rank(b) || (b.role === "queen") - (a.role === "queen"));
    const past = (this.agentData?.(this.cards()) ?? []).filter((a) => !a.live).slice(0, 40);
    const tint = (a) => (a.role === "queen" ? HIVE.honey : JOB_COLOR[a.role]) ?? O.fg;
    const STAT = { blocked: ["waiting on you", O.needs], error: ["error", O.failed], working: ["working", O.working] };
    const row = (a, ended) => h_flex().id(`al-${a.key}`).h(52).px(10).gap(10).items_center().rounded(R.md).cursor_pointer()
      .when(ended, (el) => el.opacity(0.7)).hover((st) => st.bg(O.hover))
      .on_click((_e, cx) => { cx.stop_propagation(); if (ended) { const c = this.cards().find((x) => x.id === a.ticket); if (c) this.openTicket(c); } else this.openCenter(a); })
      .child(div().size(36).flex_none().relative().rounded_full().bg(NEUTRAL[800]).flex().items_center().justify_center()
        .border(2).border_color(tint(a) + "99").child(this.face(a, 28) ?? div())
        .when(!ended && a.status === "working", (el) => el.child(div().absolute().bottom(-6).left(4).child(this.thinking(a, 26, tint(a), true)))))
      .child(v_flex().flex_1().min_w(0)
        .child(h_flex().gap(6).min_w(0)
          .child(div().flex_none().text_size(T.base).font_semibold().text_color(tint(a)).child(NAME(a)))
          .child(div().min_w(0).truncate().text_size(T.sm).text_color(O.mutedFg).child(a.ticket ?? (a.project ? a.project.split(":")[0] : JOB(a.role)))))
        .child(div().truncate().text_size(T.xs).text_color(ended ? O.passive : (STAT[a.status]?.[1] ?? O.passive))
          .child(ended ? `${JOB(a.role)} · ended` : `${JOB(a.role)} · ${STAT[a.status]?.[0] ?? "idle"}${a.doing ? ` · ${a.doing}` : ""}`)));
    return v_flex().id("agents-list").size_full().bg(NEUTRAL[900]).rounded_b(18).p(8).gap(2).overflow_y_scrollbar().font_family(SANS).text_color(O.fg)
      .child(h_flex().px(10).pt(8).pb(4).gap(8).child(ui.label("RUNNING")).child(div().font_family(MONO).text_size(T.xs).text_color(O.passive).child(String(running.length))))
      .when(!running.length, (el) => el.child(div().px(10).py(6).text_size(T.sm).text_color(O.mutedFg).child("No agents running.")))
      .children(running.map((a) => row(a, false)))
      .child(h_flex().px(10).pt(14).pb(4).gap(8).child(ui.label("HISTORY")).child(div().font_family(MONO).text_size(T.xs).text_color(O.passive).child(String(past.length))))
      .when(!past.length, (el) => el.child(div().px(10).py(6).text_size(T.sm).text_color(O.mutedFg).child("No ended sessions yet.")))
      .children(past.map((a) => row(a, true)));
  }

  chatList(side) {
    const agents = (shared("pipeline.side")?.agents ?? []).filter((a) => a.role !== "shepherd" && a.live !== false);
    const groups = new Map();
    for (const a of agents.sort((x, y) => (y.role === "queen") - (x.role === "queen"))) {
      const k = a.project ? a.project.split(":")[0] : "No project";
      if (!groups.has(k)) groups.set(k, []);
      groups.get(k).push(a);
    }
    const row = (a) => h_flex().id(`cl-${a.key}`).h(52).px(10).gap(10).items_center().rounded(R.md).cursor_pointer().hover((st) => st.bg(O.hover))
      .on_click((_e, cx) => { cx.stop_propagation(); this.openSide(side, { kind: "chat", agent: a }); })
      .child(div().size(36).flex_none().rounded_full().bg(NEUTRAL[800]).flex().items_center().justify_center()
        .border(2).border_color(((a.role === "queen" ? HIVE.honey : JOB_COLOR[a.role]) ?? O.border) + "99").child(this.face(a, 28) ?? div()))
      .child(v_flex().flex_1().min_w(0)
        .child(h_flex().gap(6).min_w(0)
          .child(div().flex_none().text_size(T.base).font_semibold().text_color((a.role === "queen" ? HIVE.honey : JOB_COLOR[a.role]) ?? O.fg).child(NAME(a)))
          .child(div().min_w(0).truncate().text_size(T.sm).text_color(O.mutedFg).child(a.ticket ?? JOB(a.role))))
        .child(div().truncate().text_size(T.xs).text_color(O.passive).child(`${JOB(a.role)}${a.doing ? ` · ${a.doing}` : ""}`)))
      .when(a.status === "blocked", (el) => el.child(ui.dot(O.needs, 8)));
    return v_flex().id("chat-list").size_full().bg(NEUTRAL[900]).rounded_b(18).p(8).gap(2).overflow_y_scrollbar().font_family(SANS).text_color(O.fg)
      .when(!agents.length, (el) => el.child(div().p(8).child(this.wavyEmpty("chats-none", div().text_size(T.sm).text_color(O.mutedFg).child("No agents are running."), null, 72))))
      .children([...groups].flatMap(([k, list]) => [div().px(10).pt(10).pb(4).child(ui.label(k.toUpperCase())), ...list.map(row)]));
  }

  paneBar(view, side) {
    if (view.kind === "show") return showHead(this, view.id, side, () => { if (ID_RE.test(view.id)) exec("rm", ["-f", `${SHOWS}/${view.id}.json`]); this.closeSide(side); });
    if (view.kind === "chats" || view.kind === "agents" || view.kind === "prs" || view.kind === "session") {
      const b = (id, icon, tip, onClick) => div().id(id).size(28).flex_none().rounded_full().flex().items_center().justify_center()
        .text_color(O.mutedFg).cursor_pointer().hover((st) => st.bg(NEUTRAL[800]).text_color(O.fg)).tooltip(tip)
        .on_mouse_down("left", (_e, cx) => { cx.stop_propagation(); onClick(); }).child(svg(icon).size(14));
      return h_flex().size_full().pl(14).pr(6).gap(8).items_center().rounded_t(18).font_family(SANS).text_color(O.fg)
        .bg(NEUTRAL[900]).border_b(1).border_color(O.border)
        // A chat's face (click to pick another) before its title.
        .when(view.kind === "session", (el) => el.child(facePicker(this, view.id, this.sessionFace(view.id, 22))))
        .child(div().flex_1().text_size(T.md).font_semibold().child(div().truncate().child(view.kind === "session" ? view.title ?? "Session" : view.kind === "agents" ? "Agents" : view.kind === "prs" ? "PRs to review" : "Chats")))
        .child(b("pb-close", "mods/workspace-chrome/x.svg", "Close", () => this.closeSide(side)));
    }
    const label = (PROJECT_PAGES.concat(ALL_PAGES).find(([k]) => k === view.page) ?? [null, view.page === "needs" ? "Needs you" : "Board"])[1];
    const where = view.scope === "all" ? "All boards" : view.scope === "unsorted" ? "No project" : view.scope.split(":")[0];
    const btn = (id, glyphPath, tip, onClick) => div().id(id).size(30).flex_none().rounded_full().flex().items_center().justify_center()
      .text_color(O.mutedFg).cursor_pointer().hover((st) => st.bg(NEUTRAL[800]).text_color(O.fg)).tooltip(tip)
      .on_mouse_down("left", (_e, cx) => { cx.stop_propagation(); onClick(cx); })
      .child(svg(glyphPath).size(15));
    return h_flex().id("page-head").relative().size_full().pl(14).pr(8).gap(8).items_center().rounded_t(18).font_family(SANS).text_color(O.fg)
      .bg(NEUTRAL[900]).border_b(1).border_color(O.border).cursor_grab()
      .on_mouse_down("left", (_e, cx) => { cx.stop_propagation(); this.startDrag(cx, `${label} · ${where}`); })
      .on_mouse_down("right", (_e, cx) => { cx.stop_propagation(); this.panelMenu(side); })
      // A drop here still lands, but the page under it draws the column's one drop zone.
      .on_mouse_up("left", (_e, cx) => { if (this.dropHere()) cx.notify(); })
      .child(v_flex().flex_1().min_w(0)
        .child(div().truncate().text_size(T.md).font_semibold().child(label))
        .child(div().truncate().text_size(T.xs).text_color(O.mutedFg).child(where)))
      .child(btn("pb-swap", "mods/workspace-chrome/chevron-left.svg", side === "left" ? "Move to the right" : "Move to the left", () => this.swapSide(side, view)))
      .child(btn("pb-close", "mods/workspace-chrome/x.svg", "Close", () => this.closeSide(side)));
  }

  // The popout's header, on the board's neutrals: the face, the name in its job's colour (a queen's
  // gold), the ticket and PRs, then round buttons. Drawn on neutral-900 like the chat under it.
  // A chat's header: the bot's face; its name and ticket over its job and PRs (shrinking, never
  // overlapping); then compact buttons. Switching bots is the right panel's rail, not faces here.
  // A Claude Code session's header in the centre (resumed in Herdr from Agents): the Agents look, not
  // a bot's: ‹ back to All sessions, the title with folder · branch, then Terminal and close.
  sessionBar(a) {
    const center = (props()?.side ?? "right") === "center";
    const btn = (id, icon, tip, onClick) => div().id(id).size(30).flex_none().rounded_full().flex().items_center().justify_center()
      .text_color(O.mutedFg).cursor_pointer().hover((st) => st.bg(O.hover).text_color(O.fg)).tooltip(tip)
      .on_mouse_down("left", (_e, cx) => { cx.stop_propagation(); onClick(); }).child(svg(icon).size(15));
    const back = () => { setShared("pipeline.sessSel", null); showBoard(); };
    const folder = String(a.cwd ?? "").split("/").filter(Boolean).pop() ?? "";
    return h_flex().id("sess-head").relative().size_full().pl(10).pr(8).gap(10).items_center().rounded_t(18).font_family(SANS).text_color(O.fg)
      .bg(NEUTRAL[900]).border_b(1).border_color(O.border)
      .when(center, (el) => el.child(btn("sb-back", "mods/workspace-chrome/chevron-left.svg", "All sessions", back)))
      .child(v_flex().flex_1().min_w(0).gap(1)
        .child(sessionTitle(this, a.key.slice(5), titleOf({ id: a.key.slice(5), title: a.who ?? "Session" }), (el) => el.text_size(T.md).font_semibold()))
        .child(h_flex().gap(6).items_center().min_w(0).text_size(T.xs).text_color(O.mutedFg)
          .child(div().size(6).flex_none().rounded_full().bg(O.ready))
          .child(div().truncate().tooltip(a.cwd ?? "").child(`${folder}${a.branch && a.branch !== "HEAD" ? ` · ${a.branch}` : ""} · live in Herdr`))))
      .child(props()?.mode === "terminal"
        ? btn("sb-chat", "mods/claude-chat/chat.svg", "Back to the chat", () => (center ? this.openCenter(a, "chat") : this.openSide(props().side, { kind: "chat", agent: a })))
        : btn("sb-term", "mods/workspace-chrome/terminal.svg", "Its terminal", () => (center ? this.openCenter(a, "terminal") : this.openSide(props().side, { kind: "terminal", agent: a }))))
      // End it (a chat, not a pipeline bot): its terminal stops and the panel closes; Chats still lists it.
      .when(!a.role || a.role === "assistant", (el) => el.child(btn("sb-kill", "mods/workspace-chrome/square.svg", "End chat (reopen it from Chats)", () => {
        killChat(a.key.slice(5), a.addr).then(() => (center ? back() : this.closeSide(props().side)));
      })))
      .child(btn("sb-close", "mods/workspace-chrome/x.svg", center ? "Back to All sessions" : "Close", () => (center ? back() : this.closeSide(props().side))))
      .children([this.dropMark(), this.landedMark()].filter(Boolean));
  }

  chatBar(a) {
    if (String(a?.key ?? "").startsWith("sess-")) return this.sessionBar(a);
    const queen = a.role === "queen";
    const tint = queen ? HIVE.honey : JOB_COLOR[a.role] ?? O.fg;
    const btn = (id, icon, tip, onClick) => div().id(id).size(28).flex_none().rounded_full().flex().items_center().justify_center()
      .text_size(T.sm).font_medium().text_color(O.mutedFg).cursor_pointer().hover((st) => st.bg(NEUTRAL[800]).text_color(O.fg)).tooltip(tip)
      .on_mouse_down("left", (_e, cx) => { cx.stop_propagation(); onClick(cx); })
      .child(icon.endsWith(".svg") ? svg(icon).size(14) : icon);
    const side = props()?.side ?? "right";
    const center = side === "center";
    const hand = (extra) => { if (props()?.docked) this.closeSide(side); else closeModal(props().overlay); setShared("pipeline.openChat", { ...a, ...extra, at: Date.now() }); };
    const title = queen ? (a.queen ?? "Queen") : NAME(a);
    const where = queen ? String(a.project ?? "").split(":")[0] : a.ticket ?? "";
    return h_flex().id("chat-head").relative().size_full().pl(props()?.docked && !center ? 6 : 12).pr(6).gap(10).items_center().rounded_t(18).font_family(SANS).text_color(O.fg)
      .bg(NEUTRAL[900]).border_b(1).border_color(O.border)
      .when(Boolean(props()?.docked), (el) => el.cursor_grab()
        .on_mouse_down("left", (_e, cx) => { cx.stop_propagation(); this.startDrag(cx, `${title}${props()?.mode === "terminal" ? " · terminal" : ""}`, tint); })
        .when(!center, (e2) => e2.on_mouse_down("right", (_e, cx) => { cx.stop_propagation(); this.panelMenu(side); }))
        .on_mouse_up("left", (_e, cx) => { if (this.dropHere()) cx.notify(); }))
      .when(Boolean(props()?.docked) && !center, (el) => el.child(btn("cb-back", "mods/workspace-chrome/chevron-left.svg", "All chats", () => this.openSide(side, { kind: "chats" }))))
      .child(div().size(34).flex_none().rounded_full().bg(NEUTRAL[800]).flex().items_center().justify_center()
        .border(2).border_color(tint + "99")
        .child(this.face(a, 26) ?? div()))
      .child(v_flex().flex_1().min_w(0).gap(1)
        .child(h_flex().gap(6).items_center().min_w(0)
          .child(div().flex_none().relative().text_size(T.base).font_semibold().text_color(tint).child(title)
            .child(div().absolute().left(0).right(0).bottom(-5).child(this.thinking(a, "100%", tint))))
          .when(Boolean(where), (el) => el.child(div().min_w(0).truncate().text_size(T.base).text_color(O.mutedFg).child(where))))
        .child(h_flex().gap(6).items_center().min_w(0).overflow_hidden()
          .child(div().flex_none().text_size(T.xs).text_color(O.passive).child(queen ? "Queen" : JOB(a.role)))
          .children(queen ? [] : this.prChips(a.prs, 2))))
      .child(h_flex().flex_none().gap(1).items_center()
        .when(Boolean(a.ticket) && a.role !== "captain", (el) => el.child(btn("cb-pause", "❚❚", `Pause ${a.ticket}'s bots (resume from the card)`, () => pauseTicket(a.ticket))))
        // In a side panel the terminal swaps with the chat in place; in a window it opens full size.
        .child(props()?.mode === "terminal"
          ? btn("cb-chat", "mods/claude-chat/chat.svg", "Back to the chat", () => (center ? this.openCenter(a, "chat") : this.openSide(side, { kind: "chat", agent: a })))
          : btn("cb-term", "mods/workspace-chrome/terminal.svg", "Its terminal", () => (center ? this.openCenter(a, "terminal") : props()?.docked ? this.openSide(side, { kind: "terminal", agent: a }) : hand({ terminal: true }))))
        // Moving it (to a side, across, to the centre) is a drag of this header now.
        .child(btn("cb-close", "mods/workspace-chrome/x.svg", center ? "Back to the board" : "Close", () => (center ? showBoard() : props()?.docked ? this.closeSide(side) : closeModal(props().overlay)))))
      .children([this.dropMark(), this.landedMark()].filter(Boolean));
  }

  // A bot's chat as its own tab (Miguel's chat view on its session). Open already: switch to it.
  openChatTab(a, cx) {
    // (Was its own Herdr tab in the terminal dashboard: now a chat tab in the right panel, like every chat.)
    return this.popChat(a);
    showDash();
    const space = spaces().find((x) => x.active);
    const open = space?.tabs.find((tb) => tb.id === (shared("pipeline.chatTabs") ?? {})[a.addr]);
    if (open) return run("tab.select", { id: open.id });
    const title = `${JOB(a.role)} · ${a.ticket ?? a.project ?? ""}`;
    const before = new Set((space?.tabs ?? []).map((tb) => tb.id));
    run("tab.new", { name: title, mod: "claude-chat", props: { terminal: a.addr, skin: "hive" } });
    // Remember the tab once it exists. Keep the tasks: GPUI cancels a timer whose Task is dropped.
    let split = false;
    const find = () => {
      const tab = (spaces().find((x) => x.active)?.tabs ?? []).find((tb) => !before.has(tb.id) && tb.name === title);
      if (!tab) return;
      if ((shared("pipeline.chatTabs") ?? {})[a.addr] !== tab.id) setShared("pipeline.chatTabs", { ...(shared("pipeline.chatTabs") ?? {}), [a.addr]: tab.id });
      // Its panel to the right, once: the ticket, the crew and where it came from.
      const chat = panes().find((p) => p.tab === tab.id);
      if (chat && !split) {
        split = true;
        run("pane.split", { pane: chat.pane, direction: "right", mod: "pipeline-board", props: { agentPanel: a } });
        run("pane.focus", { pane: chat.pane });
      }
    };
    this.chatTimers = cx ? [200, 800, 2000, 5000].map((ms) => cx.timer.after(ms, find)) : [];
  }

  // ── A bot's side panel ───────────────────────────────────────────────────
  async apLoad(cx) {
    const a = this.ap;
    try { this.stages = JSON.parse(await fs.readFile(`${ROOT}/stages.json`, "utf8")); } catch {}
    try { this.apTicket = a.ticket ? JSON.parse(await fs.readFile(`${TICKETS}/${a.ticket}.json`, "utf8")) : null; } catch { this.apTicket = null; }
    try {
      const plan = a.project ? JSON.parse(await fs.readFile(`${ROOT}/projects/${projectSlug(a.project)}.json`, "utf8")) : null;
      this.apPlan = plan;
    } catch { this.apPlan = null; }
    const r = await exec(HC, ["ls"]).catch(() => null);
    try { this.apTerms = JSON.parse(r?.stdout ?? "{}").terminals ?? []; } catch { this.apTerms = []; }
    cx.notify();
  }

  apControls(t) {
    const paused = t.stage === "paused";
    const send = (fn) => (cx) => {
      const note = this.apRedirect.value().trim() || null;
      fn(t.id, note).then(() => this.apLoad(cx));
      this.apRedirect.set_value?.("");
    };
    return ui.card("ap-ctl").p(14).gap(8).when(paused, (el) => el.border_l(3).border_color(O.validating))
      .child(h_flex().gap(8).items_center()
        .child(ui.label(paused ? "PAUSED" : "CONTROL"))
        .when(paused, (el) => el.child(div().text_size(T.xs).text_color(O.mutedFg).child(`was ${this.stages?.stages?.[t.paused_from]?.label ?? t.paused_from ?? "?"}`))))
      .child(Input.new(this.apRedirect).w_full())
      .child(h_flex().gap(8).flex_wrap()
        .when(!paused, (el) => el
          .child(ui.button("ap-pause", "❚❚ Pause", { variant: "secondary", onClick: send(pauseTicket) }))
          .child(ui.button("ap-redirect", "Redirect", { variant: "default", why: "Write what to change first",
            onClick: (cx) => { const note = this.apRedirect.value().trim(); if (!note) return; pauseTicket(t.id).then(() => resumeTicket(t.id, note)).then(() => this.apLoad(cx)); this.apRedirect.set_value?.(""); } })))
        .when(paused, (el) => el.child(ui.button("ap-resume", "▶ Resume", { variant: "default", onClick: send(resumeTicket) }))))
      .child(div().text_size(T.xs).text_color(O.passive).line_height(1.4).child(paused
        ? "Its bots are stopped. Resume sends them what you typed, if anything."
        : "Pause stops every bot on this ticket now. Redirect stops them and sends your correction straight away."));
  }

  // Who an address is, from this ticket's crew, the project's queen and captains.
  apWho(addr) {
    const t = this.apTicket, plan = this.apPlan;
    if (!addr) return null;
    if (plan?.lead === addr) return { role: "queen", who: plan.queen ?? "Queen", queen: plan.queen, addr };
    const ms = Object.entries(plan?.captains ?? {}).find(([, x]) => x === addr)?.[0];
    if (ms) return { role: "captain", who: plan.captain_names?.[ms] ?? "Captain", robot: plan.captain_names?.[ms], ticket: milestoneShort(ms), addr };
    const role = Object.entries(t?.agents ?? {}).find(([, x]) => x === addr)?.[0];
    if (role) return { role, who: t.robots?.[role] ?? JOB(role), robot: t.robots?.[role], ticket: t.id, addr };
    const term = this.apTerms?.find((x) => x.address === addr);
    return { role: null, who: term?.name ?? addr, addr };
  }

  agentPanelView() {
    const a = this.ap, t = this.apTicket, plan = this.apPlan;
    const st = this.stages?.stages ?? {};
    const live = new Set((this.apTerms ?? []).filter((x) => x.state === "live").map((x) => x.address));
    const statusOf = new Map([...terminals().map((k) => [k.address, k.status]), ...agents().map((x) => [x.address, x.status])]);
    const color = JOB_COLOR[a.role] ?? O.fg;
    const sec = (id, title, body) => ui.card(id).p(14).gap(8).child(ui.label(title)).child(body);
    const link = (id, label, onClick, sub = null) => h_flex().id(id).gap(8).items_center().min_h(26).px(6).rounded(R.sm).cursor_pointer()
      .hover((x) => x.bg(O.hover)).on_click((_e, cx) => { cx.stop_propagation(); onClick(cx); })
      .child(div().flex_1().min_w(0).truncate().text_size(T.sm).child(label))
      .when(Boolean(sub), (el) => el.child(div().flex_none().font_family(MONO).text_size(T.xs).text_color(O.mutedFg).child(sub)));
    const openUrl = (url) => openLink(url);
    const me = live.has(a.addr);
    const status = me ? statusOf.get(a.addr) ?? "running" : "ended";
    // Where it came from: its parent terminal in herdr-core, else who starts this kind of bot.
    const parentAddr = this.apTerms?.find((x) => x.address === a.addr)?.parent ?? null;
    const parent = parentAddr ? this.apWho(parentAddr)
      : a.role === "shepherd" && plan?.lead ? this.apWho(plan.lead)
      : a.role === "captain" && plan?.lead ? this.apWho(plan.lead) : null;
    const crewRow = (b, i, ended = false) => h_flex().id(`ap-crew-${i}`).gap(10).items_center().h(36).px(6).rounded(R.sm)
      .when(i > 0, (el) => el.border_t(1).border_color(O.border))
      .when(ended, (el) => el.opacity(0.55))
      .child(ui.avatar(this.face(b, 26) ?? div(), 26))
      .child(div().w(110).flex_none().truncate().text_size(T.sm).font_medium().text_color(JOB_COLOR[b.role] ?? O.fg).child(NAME(b)))
      .child(div().flex_1().min_w(0).truncate().text_size(T.sm).text_color(O.mutedFg).child(JOB(b.role) + (b.addr === a.addr ? " (this one)" : "")))
      .when(!ended && b.addr !== a.addr && live.has(b.addr), (el) => el.child(ui.button(`ap-chat-${i}`, "Open chat", { variant: "outline", size: "xs",
        onClick: (cx) => setShared("pipeline.openChat", { ...b, project: a.project, at: Date.now() }) })))
      .when(ended, (el) => el.child(div().text_size(T.xs).text_color(O.passive).child("ended")));
    const crew = [];
    if (plan?.lead) crew.push({ ...this.apWho(plan.lead) });
    for (const [ms, addr] of Object.entries(plan?.captains ?? {})) if (!t || (plan.tickets ?? []).find((x) => x.id === t.id)?.milestone === ms) crew.push(this.apWho(addr));
    for (const r of ROLE_ORDER) if (t?.agents?.[r]) crew.push(this.apWho(t.agents[r]));
    const past = Object.entries(t?.sessions ?? {}).filter(([r]) => !t?.agents?.[r]).map(([r, sx]) => ({ role: r, who: sx.robot ?? JOB(r), robot: sx.robot }));
    const history = [...(t?.history ?? [])].reverse().slice(0, 14);
    return v_flex().size_full().min_h(0).bg(O.bg).font_family(SANS).text_size(T.base).text_color(O.fg).px(14).py(14).gap(12).overflow_y_scrollbar()
      // Who: the bee, its job, its state, and who started it.
      .child(ui.card("ap-who", { wash: color }).p(14).gap(10)
        .child(h_flex().gap(10).items_center()
          .child(ui.avatar(this.face(a, 40) ?? div(), 40))
          .child(v_flex().flex_1().min_w(0)
            .child(h_flex().gap(6).child(div().text_size(T.md).font_semibold().text_color(color).child(NAME(a))).child(div().text_size(T.md).text_color(O.mutedFg).child(JOB(a.role))))
            .child(h_flex().gap(6).items_center().child(ui.dot(status === "ended" ? O.passive : status === "blocked" ? O.needs : status === "error" ? O.failed : O.working, 7))
              .child(div().text_size(T.sm).text_color(O.mutedFg).child(`${status} · ${a.addr}`)))))
        .when(Boolean(parent), (el) => el.child(h_flex().gap(8).items_center().text_size(T.sm).text_color(O.mutedFg)
          .child("Started by").child(this.face(parent, 16) ?? div())
          .child(div().text_color(JOB_COLOR[parent.role] ?? O.fg).font_medium().child(NAME(parent)))
          .child(div().child(parent.role ? `(${JOB(parent.role)})` : "")))))
      // Pause it, or tell it what it's doing wrong.
      .when(Boolean(t) && a.role !== "captain", (el) => el.child(this.apControls(t)))
      // What: the ticket and its links.
      .when(Boolean(t), (el) => el.child(sec("ap-ticket", "TICKET", v_flex().gap(6)
        .child(div().text_size(T.base).font_semibold().line_height(1.35).child(`${t.id} · ${t.title ?? ""}`))
        .child(div().text_size(T.xs).text_color(O.mutedFg).child([a.project, (plan?.tickets ?? []).find((x) => x.id === t.id)?.milestone].filter(Boolean).join(" › ")))
        .child(h_flex().gap(6).flex_wrap()
          .child(ui.badge(st[t.stage]?.label ?? t.stage, "secondary"))
          .when(Boolean(st[t.stage]?.linear), (b) => b.child(ui.badge(`Linear: ${st[t.stage].linear}`, "outline"))))
        .child(link("ap-open", "Open the ticket window", () => setShared("pipeline.openTicket", { id: t.id })))
        .when(Boolean(t.url), (b) => b.child(link("ap-linear", "Open in Linear", () => openUrl(t.url), t.id)))
        .children((t.prs ?? []).map((pr, i) => link(`ap-pr-${i}`, `${pr.url.split("/")[4]} ${prLabel(pr.url)} → ${pr.base}`, () => openUrl(pr.url), pr.kind ?? null)))
        .when(Boolean(t.branch), (b) => b.child(div().px(6).font_family(MONO).text_size(T.xs).text_color(O.mutedFg).truncate().child(`branch ${t.branch}`))))))
      // Waiting on Dylan?
      .when(Boolean(t?.needs), (el) => el.child(ui.card("ap-need").p(14).gap(6).border_l(3).border_color(O.needs)
        .child(ui.label("WAITING ON YOU")).child(div().text_size(T.sm).line_height(1.45).child(t.needs.text ?? ""))))
      // The crew: who's on this, and who was.
      .when(crew.length + past.length > 0, (el) => el.child(sec("ap-crew", "CREW", v_flex()
        .children(crew.map((b, i) => crewRow(b, i)))
        .children(past.map((b, i) => crewRow(b, crew.length + i, true))))))
      // How it got here.
      .when(history.length > 0, (el) => el.child(sec("ap-hist", "HISTORY", v_flex().gap(6).children(history.map((h, i) => h_flex().id(`ap-h-${i}`).gap(8).items_start()
        .child(statusPie(st[h.stage]?.phase, 12).mt(3))
        .child(v_flex().flex_1().min_w(0)
          .child(div().text_size(T.sm).font_medium().child(st[h.stage]?.label ?? h.stage))
          .when(Boolean(h.note), (b) => b.child(div().text_size(T.xs).text_color(O.mutedFg).line_height(1.4).child(h.note))))
        .child(div().flex_none().text_size(T.xs).text_color(O.passive).child(h.at ? `${ago(h.at)} ago` : "")))))))
      .when(!t, (el) => el.child(ui.emptyState("ap-none", a.role === "captain" ? `Captain of ${a.ticket}` : "No ticket", a.project ?? null)));
  }

  // The space this board is in, with its avatar as Herdr's spaces list draws it (same colour).
  spaceMark(compact = false) {
    // Always the home space (Chalkboard), not whichever space is active: a ticket's worktree space
    // (cb-backoffice-plat-1163) shouldn't rename the app.
    const all = spaces();
    const w = all.find((x) => x.name === HOME_SPACE) ?? all.find((x) => x.active) ?? all[0];
    const name = w?.name ?? HOME_SPACE;
    const color = (shared("space.colors") ?? {})[w?.id] ?? "ansi6";
    const fill = color.startsWith("#") ? color : SPACE_MARK[color] ?? SPACE_MARK.ansi6;
    // Chalkboard's own mark (icons/chalkboard.png, corners baked in); any other space, its letter tile.
    const tile = name === HOME_SPACE ? image("mods/pipeline-board/icons/chalkboard.png").size(compact ? 26 : 24).flex_none()
      : h_flex().size(22).flex_none().rounded(R.sm).bg(fill).items_center().justify_center()
        .text_size(T.sm).font_bold().text_color("#ffffff").child([...name][0]?.toUpperCase() ?? "?");
    const grab = (el) => (props()?.part === "sidebar" ? el.id("boards-grab").cursor_grab().tooltip("Drag to swap with another column")
      .on_mouse_down("left", (_e, cx) => { cx.stop_propagation(); this.startDrag(cx, "Boards"); }) : el);
    if (compact) return grab(h_flex().justify_center().pt(2).pb(10).child(tile));
    return grab(h_flex()).gap(9).items_center().px(6).pt(2).pb(10).min_w(0)
      .child(tile)
      .child(div().flex_1().min_w(0).truncate().text_size(T.md).font_semibold().child(name));
  }

  // Which view is showing: a saved tab that no longer exists falls back to Needs you.
  currentView(names = null) {
    const v = this.tab;
    // A pane's own project view counts before the projects have loaded (it would read as Needs you).
    if (props()?.part === "pane" && v === this.paneScope && v !== "all" && v !== "unsorted") return v;
    // (Needs you is a dropdown now, not a page: a stale "needs" / "inbox" view, or anything unknown, is the board.
    // The dropdown's own pane copy still draws it.)
    if (props()?.part === "pane" && (v === "needs" || v === "inbox")) return v;
    if (["settings", "projects", "reviews", "board", "bots", "assistants", "system", "unsorted", "asks", "releases"].includes(v) || (names ?? this.hiveNames()).includes(v)) return v;
    return "board";
  }

  // The top of each view: its title, a line under it, and controls on the right.
  // glass: over a board's backdrop, a see-through dark bar instead of a ruled one.
  // On a board's backdrop (glass) it's just the title, straight on the picture: no bar, rule or line.
  // It's also the page's handle: drag it onto a side panel to swap the two.
  // A page's header, on every page as on the board: the board you're in (its backdrop in a circle, its
  // name, ▾), which opens the board list (and its background) dropping down from here, then the page.
  viewHead(title, description, right = null, badge = null, glass = false) {
    // In a side panel the panel's own header names the page: a second one would only repeat it.
    if (props()?.part === "pane") return div();
    const scope = this.scopeOf(), page = this.pageOf();
    const open = this.islandMenu === "boards", pagesOpen = this.islandMenu === "pages", viewsOpen = this.islandMenu === "views";
    // In a project: Projects ▾ / <the project> ▾ / its page ▾.
    const proj = this.hiveNames().includes(scope) || scope === "unsorted", projOpen = this.islandMenu === "projlist";
    // On Board: how it shows (Kanban, List, Graph), a third dropdown after the page.
    const views = page === "board" ? this.boardViews(scope) : [];
    // On Agents: which type of agent, a third dropdown after the page.
    const typed = page === "agents" || page === "bots", typesOpen = this.islandMenu === "atypes";
    const bview = this.boardViewOf(scope);
    const pageName = page === "running" ? "Sessions" : page === "settings" ? "Appearance" : page === "inbox" ? "Needs you"
      : page === "review" ? "To review" : page === "projects" ? "All projects" : page === "running" ? "Running & history" : page === "inbox" ? "Inbox" : page === "needs" ? "Needs you" : page === "board" ? "Board"
      : (PROJECT_PAGES.concat(ALL_PAGES).find(([k]) => k === page) ?? [null, title])[1];
    const switcher = h_flex().id("vh-scope").flex_none().gap(10).items_center().pl(4).pr(10).py(4).rounded_full().cursor_pointer()
      .when(open, (el) => el.bg(O.muted)).when(!open, (el) => el.hover((st) => st.bg(O.hover)))
      .tooltip("Switch board · background")
      .on_mouse_down("left", (_e, cx) => cx.stop_propagation())
      .on_click((_e, cx) => { cx.stop_propagation(); this.islandMenu = open ? null : "boards"; cx.notify(); })
      .on_size_change((size, cx) => { if (Math.abs((this.switcherW ?? 0) - size.width) > 0.5) { this.switcherW = size.width; cx.notify(); } })
      .child(proj ? this.scopeCircle(32, "projects") : this.scopeCircle(32))
      .child(div().text_size(T.xl).font_semibold().text_color(O.ink).child(proj ? "Projects" : this.scopeName(scope)))
      .child(div().text_size(T.sm).text_color(O.ink).child(open ? "▴" : "▾"));
    return h_flex().id("view-head").flex_none().gap(10).items_center().flex_wrap().px(16).py(10)
      .when(props()?.part === "main", (el) => el.cursor_grab()
        .on_mouse_down("left", (_e, cx) => { cx.stop_propagation(); this.startDrag(cx, `${pageName} · ${this.scopeName(scope)}`); }))
      .child(switcher)
      .when(proj, (el) => el
        .child(div().text_size(T.xl).text_color(O.ink + "b3").child("/"))
        .child(h_flex().id("vh-proj").flex_none().gap(8).items_center().pl(4).pr(10).py(4).rounded_full().cursor_pointer()
          .when(projOpen, (e2) => e2.bg(O.muted)).when(!projOpen, (e2) => e2.hover((st) => st.bg(O.hover)))
          .on_size_change((size, cx) => { if (Math.abs((this.projPillW ?? 0) - size.width) > 0.5) { this.projPillW = size.width; cx.notify(); } })
          .on_mouse_down("left", (_e, cx) => cx.stop_propagation())
          .on_click((_e, cx) => { cx.stop_propagation(); this.islandMenu = projOpen ? null : "projlist"; cx.notify(); })
          .child(this.scopeCircle(26, scope))
          .child(div().text_size(T.xl).font_semibold().text_color(O.ink).child(this.scopeName(scope)))
          .child(div().text_size(T.sm).text_color(O.ink).child(projOpen ? "▴" : "▾"))))
      .child(div().text_size(T.xl).text_color(O.ink + "b3").child("/"))
      .child(h_flex().id("vh-page").flex_none().gap(8).items_center().px(10).py(4).rounded_full().cursor_pointer()
        .on_size_change((size, cx) => { if (Math.abs((this.pagePillW ?? 0) - size.width) > 0.5) { this.pagePillW = size.width; cx.notify(); } })
        .when(pagesOpen, (el) => el.bg(O.muted)).when(!pagesOpen, (el) => el.hover((st) => st.bg(O.hover)))
        .when(Boolean(description), (el) => el.tooltip(description))
        .on_mouse_down("left", (_e, cx) => cx.stop_propagation())
        .on_click((_e, cx) => { cx.stop_propagation(); this.islandMenu = pagesOpen ? null : "pages"; cx.notify(); })
        .when(Boolean(PAGE_ICONS[page]), (el) => el.child(svg(`mods/${PAGE_ICONS[page]}.svg`).size(18).flex_none().text_color(O.ink)))
        .child(div().text_size(T.xl).font_semibold().text_color(O.ink).child(pageName))
        .child(div().text_size(T.sm).text_color(O.ink).child(pagesOpen ? "▴" : "▾")))
      .when(views.length > 1, (el) => el
        .child(div().text_size(T.xl).text_color(O.ink + "b3").child("/"))
        .child(h_flex().id("vh-view").flex_none().gap(8).items_center().px(10).py(4).rounded_full().cursor_pointer()
          .when(viewsOpen, (e2) => e2.bg(O.muted)).when(!viewsOpen, (e2) => e2.hover((st) => st.bg(O.hover)))
          .tooltip("How this board shows")
          .on_mouse_down("left", (_e, cx) => cx.stop_propagation())
          .on_click((_e, cx) => { cx.stop_propagation(); this.islandMenu = viewsOpen ? null : "views"; cx.notify(); })
          .child(svg(`mods/${BOARD_VIEWS[bview][1]}.svg`).size(18).flex_none().text_color(O.ink))
          .child(div().text_size(T.xl).font_semibold().text_color(O.ink).child(BOARD_VIEWS[bview][0]))
          .child(div().text_size(T.sm).text_color(O.ink).child(viewsOpen ? "▴" : "▾"))))
      .when(typed, (el) => el
        .child(div().text_size(T.xl).text_color(O.ink + "b3").child("/"))
        .child(h_flex().id("vh-type").flex_none().gap(8).items_center().px(10).py(4).rounded_full().cursor_pointer()
          .when(typesOpen, (e2) => e2.bg(O.muted)).when(!typesOpen, (e2) => e2.hover((st) => st.bg(O.hover)))
          .tooltip("Which agents to show")
          .on_mouse_down("left", (_e, cx) => cx.stop_propagation())
          .on_click((_e, cx) => { cx.stop_propagation(); this.islandMenu = typesOpen ? null : "atypes"; cx.notify(); })
          .child(div().text_size(T.xl).font_semibold().text_color(O.ink).child(this.agentTypeName()))
          .child(div().text_size(T.sm).text_color(O.ink).child(typesOpen ? "▴" : "▾"))))
      .when(Boolean(badge), (el) => el.child(badge))
      .child(div().flex_1())
      .when(Boolean(right), (el) => el.child(right));
  }

  // A place's colour (its backdrop's tint), for squiggles and accents outside the nav.
  placeTint(key) { return BACKDROP_TINT[this.backdropOf(key)] ?? O.fg; }

  scopeName(scope) { return scope === "needs" ? "Needs you" : scope === "settings" ? "Settings" : scope === "prs" ? "Reviews" : scope === "projects" ? "Projects" : scope === "agents" ? "Chats" : scope === "all" ? "My issues" : scope === "unsorted" ? "No project" : scope.split(":")[0]; }

  // The board you're in, as a circle: its backdrop (the round -dot picture: Herdr clips to rectangles)
  // with its initial; All boards shows layers, No project the backlog circle.
  scopeCircle(size, scope = this.scopeOf()) {
    const bd = this.backdropOf(scope === "all" ? "board" : scope);
    const glyph = Math.round(size * 0.42);
    const special = ["needs", "settings", "prs", "projects", "agents", "all", "unsorted"].includes(scope);
    const lin = !special && linearEmoji(this.linearIcon(scope)?.icon) ? this.linearIcon(scope) : null;
    return div().size(size).flex_none().relative().rounded_full().border(2).border_color("#ffffff40")
      .when(Boolean(lin), (el) => el.bg(lin.color))
      .when(!lin && Boolean(SOLIDS[bd]), (el) => el.bg(SOLIDS[bd]))
      .when(!lin && !SOLIDS[bd], (el) => el.child(image(`mods/pipeline-board/backdrops/${bd}-dot.png`).absolute().top(0).left(0).size(size - 4)))
      .child(div().absolute().top(0).left(0).size_full().flex().items_center().justify_center()
        .text_size(size >= 40 ? T.lg : T.base).font_bold().text_color("#ffffff")
        .when(scope === "needs", (el) => el.child(svg("mods/pr-review/icons/status-review.svg").size(glyph).text_color("#ffffff")))
        .when(scope === "settings", (el) => el.child(svg("mods/workspace-chrome/settings.svg").size(glyph).text_color("#ffffff")))
        .when(scope === "prs", (el) => el.child(svg("mods/pr-review/icons/pr.svg").size(glyph).text_color("#ffffff")))
        .when(scope === "projects", (el) => el.child(svg("mods/pr-review/icons/project.svg").size(glyph).text_color("#ffffff")))
        .when(scope === "agents", (el) => el.child(svg("mods/pipeline-board/icons/chat.svg").size(glyph).text_color("#ffffff")))
        .when(scope === "all", (el) => el.child(svg("mods/pipeline-board/icons/ticket.svg").size(glyph).text_color("#ffffff")))
        .when(scope === "unsorted", (el) => el.child(svg("mods/pr-review/icons/status-backlog.svg").size(glyph).text_color("#ffffff")))
        .when(!["needs", "settings", "prs", "projects", "agents", "all", "unsorted"].includes(scope), (el) => {
          const li = this.linearIcon(scope), emoji = linearEmoji(li?.icon);
          return emoji ? el.child(div().text_size(Math.round(size * 0.5)).child(emoji))
            : li?.icon ? el.child(svg("mods/pr-review/icons/project.svg").size(glyph).text_color("#ffffff"))
            : el.child([...scope][0].toUpperCase());
        }));
  }

  // A project's mark as Linear draws it in its sidebar: its icon (as emoji; Linear's own artwork isn't
  // published) or, for one we can't match, the project glyph, in the project's colour. Null when Linear
  // has neither for it (then Hive's own circle).
  linearMark(name, size) {
    const li = this.linearIcon(name);
    if (!li?.icon && !li?.color) return null;
    const emoji = linearEmoji(li.icon);
    return div().size(size).flex_none().flex().items_center().justify_center()
      .child(emoji ? div().text_size(Math.round(size * 0.85)).line_height(1).child(emoji)
        : svg("mods/pr-review/icons/project.svg").size(size - 2).text_color(li.color ?? O.mutedFg));
  }

  // A project's icon and colour in Linear ({ icon, color } or null), for its circle. Every project's
  // in one query, refreshed every 10 minutes.
  linearIcon(name) {
    const have = this.linIcons;
    if ((!have || Date.now() - have.at > 600000) && !this.linIconsBusy && this.renderCx) {
      this.linIconsBusy = true;
      this.renderCx.spawn(async (cx) => {
        try {
          if (!this.key) this.key = (await exec("security", ["find-generic-password", "-s", LINEAR_KEYCHAIN, "-w"])).stdout?.trim();
          const res = await fetch("https://api.linear.app/graphql", { method: "POST", headers: { "Content-Type": "application/json", Authorization: this.key },
            body: JSON.stringify({ query: "{ projects(first: 250) { nodes { name icon color } } }" }) });
          const j = await res.json();
          this.linIcons = { at: Date.now(), by: Object.fromEntries((j.data?.projects?.nodes ?? []).map((p) => [p.name, p])) };
        } catch { this.linIcons = { at: Date.now(), by: this.linIcons?.by ?? {} }; }
        this.linIconsBusy = false;
        cx.notify();
      });
    }
    const linear = (this.hives ?? []).find((h) => h.project === name)?.linear ?? name;
    return have?.by?.[linear] ?? null;
  }

  // This board's pages, for the header's page dropdown: Needs you and Board, then the board's own.
  pagesPanel() {
    const scope = this.scopeOf(), page = this.pageOf();
    const onProject = scope !== "all" && scope !== "unsorted";
    const pages = scope === "prs" ? [["review", "To review"]] : scope === "needs" ? [["needs", "Needs you"]] : scope === "projects" ? [["projects", "All projects"]] : scope === "agents" ? [["running", "Running & history"]]
      : [["needs", "Needs you"], ["board", "Board"], ...(onProject ? PROJECT_PAGES : scope === "all" ? ALL_PAGES : [])];
    const need = this.cards().filter((c) => (c.you || c.stuck) && (scope === "all" || (scope === "unsorted" ? !c.project : c.project === scope))).length;
    return v_flex().id("pages-list").w(240).p(6).gap(2).rounded(R.card).bg(O.card).border(1).border_color(O.cardEdge).shadow_lg()
      .on_click((_e, cx) => cx.stop_propagation())
      .child(div().px(8).pt(6).pb(4).child(ui.label("PAGES")))
      .children(pages.map(([k, label]) => h_flex().id(`pg-${k}`).h(36).px(8).gap(10).items_center().rounded(R.md).cursor_pointer()
        .when(page === k, (el) => el.bg(O.muted)).when(page !== k, (el) => el.hover((st) => st.bg(O.hover)))
        .on_click((_e, cx) => { cx.stop_propagation(); this.islandMenu = null; this.go(scope, k); cx.notify(); })
        .child(svg(`mods/${PAGE_ICONS[k] ?? "pr-review/icons/project"}.svg`).size(15).flex_none().text_color(page === k ? O.fg : O.mutedFg))
        .child(div().flex_1().text_size(T.base).text_color(page === k ? O.fg : O.mutedFg).child(label))
        .when(k === "needs" && need > 0, (el) => el.child(h_flex().h(18).min_w(18).px(5).rounded_full().bg(O.needs).items_center().justify_center()
          .text_size(T.xs).font_semibold().text_color("#ffffff").child(String(need))))));
  }

  // Every project (and No project), for the header's project dropdown: pick one, keep the page.
  projectsPanel() {
    const names = this.hiveNames(), cur = this.scopeOf(), page = this.pageOf();
    const cards = this.cards();
    return v_flex().id("proj-list").w(300).max_h(460).p(6).gap(2).rounded(R.card).bg(O.card).border(1).border_color(O.cardEdge).shadow_lg().overflow_hidden()
      .on_click((_e, cx) => cx.stop_propagation())
      .child(div().px(8).pt(6).pb(4).child(ui.label("PROJECTS")))
      .children([...names, "unsorted"].map((n) => h_flex().id(`pl-${projectSlug(n)}`).h(40).px(8).gap(10).items_center().rounded(R.md).cursor_pointer()
        .when(cur === n, (el) => el.bg(O.muted)).when(cur !== n, (el) => el.hover((st) => st.bg(O.hover)))
        .on_click((_e, cx) => { cx.stop_propagation(); this.islandMenu = null; this.go(n, n === "unsorted" ? "board" : page); cx.notify(); })
        .child(this.scopeCircle(26, n))
        .child(div().flex_1().min_w(0).truncate().text_size(T.base).text_color(O.fg).child(this.scopeName(n)))
        .child(div().font_family(MONO).text_size(T.xs).text_color(O.passive)
          .child(String(cards.filter((c) => (n === "unsorted" ? !c.project : c.project === n) && c.phase !== "shipped").length)))));
  }

  // Settings: Appearance (System follows macOS; Light; Dark: Herdr's own setting, which the board
  // follows) and each place's background.
  settingsView() {
    const ap = this.appearanceNow();
    const setAppearance = (mode, cx) => this.setAppearance(mode, cx);
    const seg = h_flex().gap(4).p(4).rounded(R.lg).bg(NEUTRAL[800]).self_start()
      .children([["system", "System"], ["light", "Light"], ["dark", "Dark"]].map(([k, l]) => this.pageItem(`ap-${k}`, (cx) => setAppearance(k, cx), h_flex().id(`ap-${k}`).h(32).px(14).items_center().rounded(R.md).cursor_pointer()
        .text_size(T.base).font_medium()
        .when(ap === k, (el) => el.bg(O.card).text_color(O.fg).shadow_sm()).when(ap !== k, (el) => el.text_color(O.mutedFg).hover((st) => st.text_color(O.fg)))
        .on_click((_e, cx) => setAppearance(k, cx)).child(l))));
    // The app's one background (big preview tiles), then each project's colour (its card strip, circle and accents).
    // Backgrounds are dropdowns: a button with the pick's swatch and name; open, its menu (inline, under
    // it) has every backdrop in groups as small swatches. Light and dark mode each have one.
    const GROUPS = [["Living", ["weather"]], ["Dark", Object.keys(NEUTRALS)], ["Light", Object.keys(LIGHTS)], ["Gradients", GRADIENTS],
      ["Colours", Object.keys(SOLIDS).filter((k) => !NEUTRALS[k] && !LIGHTS[k])]];
    const nameOf = (bd) => (bd === "none" ? "grey" : bd);
    const picker = (id, current, pick, mode) => {
      const open = this.bgOpen === id;
      const btn = h_flex().id(`bgp-${id}`).h(32).pl(6).pr(10).gap(8).items_center().rounded(R.md).cursor_pointer()
        .border(1).border_color(open ? O.fg + "33" : O.border).bg(open ? O.fg + "14" : O.fg + "0a").hover((st) => st.bg(O.fg + "14"))
        .on_click((_e, cx) => { this.bgOpen = open ? null : id; cx.notify(); })
        .child(this.backdropFill(current, div().w(28).h(20).flex_none().rounded(R.sm).overflow_hidden().border(1).border_color(O.cardEdge), mode))
        .child(div().text_size(T.sm).text_color(O.fg).child(nameOf(current)))
        .child(svg("mods/workspace-chrome/chevron-down.svg").size(12).text_color(O.mutedFg));
      const menu = v_flex().id(`bgm-${id}`).mt(6).w(360).p(10).gap(10).rounded(R.card).bg(O.card).border(1).border_color(O.cardEdge).shadow_lg()
        .on_mouse_down_out((_e, cx) => { if (this.bgOpen === id) { this.bgOpen = null; cx.notify(); } })
        .children(GROUPS.map(([g, list]) => v_flex().gap(6)
          .child(div().text_size(T.xs).font_semibold().text_color(O.mutedFg).child(g))
          .child(h_flex().flex_wrap().gap(6).children(list.map((bd) => this.backdropFill(bd, div().id(`bgo-${id}-${bd}`).w(36).h(24).rounded(R.sm).overflow_hidden().cursor_pointer()
            .border(current === bd ? 2 : 1).border_color(current === bd ? O.fg : O.cardEdge).tooltip(bd === "weather" ? "weather: follows the sky where you are" : nameOf(bd))
            .on_click((_e, cx) => { pick(bd); this.bgOpen = null; cx.notify(); }), mode))))));
      // (A popup: it floats over the page under the button.)
      return Popup.new(`bgpop-${id}`, btn).anchor("top_left").when(open, (el) => el.content(menu));
    };
    const modeRow = (k, label) => h_flex().gap(12).items_start()
      .child(div().w(90).flex_none().h(32).flex().items_center().text_size(T.sm).text_color(O.mutedFg).child(label))
      .child(picker(`app-${k}`, this.appBackdrop(k), (bd) => this.setBackdrop("app", bd, k), k));
    // Weather picked for either mode: where you are (a city), and what it's doing there.
    const big = v_flex().w_full().gap(8).child(modeRow("light", "Light mode")).child(modeRow("dark", "Dark mode"))
      // (Always there: the city also gives the top bar its weather, whatever the background.)
      .child(this.weatherRow(90));
    // One section: its name and what it does on the left, its controls filling the rest.
    const narrow = this.narrow();
    // Which of Settings' sections shows (picked in its side list).
    const stab = shared("pipeline.settingsTab") ?? "general";
    const section = (sid, title, about, body) => (narrow ? v_flex().gap(10) : h_flex().gap(20).items_start())
      .id(`set-${sid}`).w_full().px(20).py(14).border_b(1).border_color(O.border)
      .child(v_flex().gap(2).when(!narrow, (el) => el.w(220).flex_none())
        .child(div().text_size(T.md).font_semibold().text_color(O.fg).child(title))
        .child(div().text_size(T.sm).line_height(1.5).text_color(O.mutedFg).child(about)))
      .child(div().flex_1().min_w(0).child(body));
    // A full-size panel, like the chats (no title header: the nav says where you are).
    // (The same frame as every other page: backdrop()'s 12px sides, 4px top and bottom.)
    return v_flex().flex_1().min_h(0).px(12).py(4)
      .child(v_flex().id("settings-frame").flex_1().min_h(0).rounded(R.box).bg(NEUTRAL[900] + "e6").border(1).border_color(O.cardEdge).overflow_hidden()
        .child(div().id("settings-scroll").flex_1().min_h(0).overflow_y_scrollbar()
          .child(v_flex().w_full()
            .when(stab === "general", (el) => el.child(section("appearance", "Appearance", "System follows your Mac's Light or Dark appearance.", seg))
            .child(section("clock", "Clock", "The time in the top bar's middle.", h_flex().gap(4).p(4).rounded(R.lg).bg(NEUTRAL[800]).self_start()
              .children([[true, "24-hour"], [false, "12-hour"]].map(([k, l]) => this.pageItem(`clk-${k ? 24 : 12}`, () => setShared("pipeline.clock24", k), h_flex().id(`clk-${k ? 24 : 12}`).h(32).px(14).items_center().rounded(R.md).cursor_pointer()
                .text_size(T.base).font_medium()
                .when(clock24() === k, (el) => el.bg(O.card).text_color(O.fg).shadow_sm()).when(clock24() !== k, (el) => el.text_color(O.mutedFg).hover((st) => st.text_color(O.fg)))
                .on_click((_e, cx) => { setShared("pipeline.clock24", k); cx.notify(); }).child(l))))))
            .child(section("background", "Background", "One background behind every place and board, one for each mode.", big)))
            .when(stab === "bots", (el) => el.child(section("bots", "Bots", "How much runs at once. The cap counts every pipeline bot; each project's auto-pull starts a ticket only while its building lane has room (and there's room for its shepherd and builder under the cap).", this.botsBody())))
            // The Mac's memory, CPU, disk and battery, and what's using them (system.js).
            .when(stab === "system", (el) => el.child(section("system", "System", "Your Mac right now, every 3 seconds while Settings is open. Quit asks first.", this.systemBody()))))));
  }

  // Settings → Bots: the bot cap and the pull lanes, each a − n + stepper (pipe config).
  botsBody() {
    if (!this.botCfg && !this.botCfgT && this.renderCx) this.botCfgT = this.renderCx.timer.after(0, (cx) => this.loadBotCfg(cx));
    const c = this.botCfg ?? {};
    const step = (key, label, about, lo, hi) => {
      const v = c[key];
      const btn = (id, txt, to) => div().id(id).size(28).flex_none().rounded(R.md).flex().items_center().justify_center()
        .when(v != null && to >= lo && to <= hi, (el) => el.cursor_pointer().hover((st) => st.bg(O.hover)).on_click((_e, cx) => this.setBotCfg(key, to, cx)))
        .when(v == null || to < lo || to > hi, (el) => el.opacity(0.35))
        .text_size(T.md).text_color(O.fg).child(txt);
      return h_flex().id(`bc-${key}`).gap(12).items_center().py(4)
        .child(v_flex().flex_1().min_w(0).child(div().text_size(T.sm).font_medium().text_color(O.fg).child(label)).child(div().text_size(T.xs).text_color(O.mutedFg).child(about)))
        .child(h_flex().gap(2).items_center().p(2).rounded(R.md).border(1).border_color(O.border)
          .child(btn(`bc-${key}-dn`, "−", (v ?? 0) - 1))
          .child(div().w(32).text_center().font_family(MONO).text_size(T.sm).text_color(O.fg).child(v == null ? "…" : String(v)))
          .child(btn(`bc-${key}-up`, "+", (v ?? 0) + 1)));
    };
    return v_flex().gap(4).max_w(520)
      .child(step("max_bots", "Bot cap", "Pipeline bots running at once, across every project", 1, 40))
      .child(step("lane_build", "Building, per project", "Tickets auto-pull keeps in build at once", 1, 10))
      .child(step("lane_qa", "Review & QA, per project", "Tickets in review and QA at once", 1, 10))
      // Allowed or not: shepherds posting a waiting PR's link in today's #platform PR review thread.
      .child(h_flex().id("bc-post_reviews").gap(12).items_center().py(4)
        .child(v_flex().flex_1().min_w(0)
          .child(div().text_size(T.sm).font_medium().text_color(O.fg).child("Post PRs to the review thread"))
          .child(div().text_size(T.xs).line_height(1.4).text_color(O.mutedFg).child("When a ticket is waiting for review, its shepherd replies with the PR link in today's :eyes: PR review thread in #platform (once a day per PR; never drafts or alpha PRs)")))
        .child((() => { const on = Boolean(c.post_reviews);
          return div().id("bc-post_reviews-sw").relative().w(30).h(18).flex_none().rounded_full().cursor_pointer().bg(on ? O.ready : O.fg + "26")
            .tooltip(on ? "Allowed. Click to stop it" : "Off: nothing is posted. Click to allow it")
            .when(c.post_reviews != null, (el) => el.on_click((_e, cx) => this.setBotCfg("post_reviews", on ? "off" : "on", cx)))
            .child(div().absolute().top(2).left(on ? 14 : 2).size(14).rounded_full().bg("#ffffff").shadow_sm().transition("left", { duration: 160, easing: "ease-out" })); })()))
      .when(Boolean(this.botCfgErr), (el) => el.child(div().text_size(T.xs).text_color(O.failed).child(this.botCfgErr)));
  }

  loadBotCfg(cx) {
    cx.spawn(async (cx) => {
      const out = {};
      for (const k of ["max_bots", "lane_build", "lane_qa"]) {
        const r = await exec(PIPE, ["config", k]).catch(() => null);
        if (r?.code === 0) out[k] = Number(r.stdout.trim());
      }
      const pr = await exec(PIPE, ["config", "post_reviews"]).catch(() => null);
      if (pr?.code === 0) out.post_reviews = pr.stdout.trim() === "on";
      this.botCfg = out;
      cx.notify();
    });
  }

  setBotCfg(key, n, cx) {
    this.botCfg = { ...(this.botCfg ?? {}), [key]: n === "on" ? true : n === "off" ? false : n };
    cx.notify();
    cx.spawn(async (cx) => {
      const r = await exec(PIPE, ["config", key, String(n)]).catch((e) => ({ code: 1, stderr: String(e) }));
      this.botCfgErr = r.code === 0 ? null : (r.stderr || "pipe config failed").trim().split("\n").pop();
      // A bigger cap or lane may let a project start its next ticket now.
      if (r.code === 0 && key !== "lane_qa" && key !== "post_reviews") exec(PIPE, ["pull", "--all"]).catch(() => null);
      cx.notify();
    });
  }

  // The Board page's views, for the header's view dropdown.
  viewsPanel() {
    const scope = this.scopeOf(), on = this.boardViewOf(scope);
    return v_flex().id("views-list").w(220).p(6).gap(2).rounded(R.card).bg(O.card).border(1).border_color(O.cardEdge).shadow_lg()
      .on_click((_e, cx) => cx.stop_propagation())
      .child(div().px(8).pt(6).pb(4).child(ui.label("VIEW")))
      .children(this.boardViews(scope).map((k) => h_flex().id(`vw-${k}`).h(36).px(8).gap(10).items_center().rounded(R.md).cursor_pointer()
        .when(on === k, (el) => el.bg(O.muted)).when(on !== k, (el) => el.hover((st) => st.bg(O.hover)))
        .on_click((_e, cx) => { cx.stop_propagation(); this.islandMenu = null; this.setBoardView(scope, k); cx.notify(); })
        .child(svg(`mods/${BOARD_VIEWS[k][1]}.svg`).size(15).flex_none().text_color(on === k ? O.fg : O.mutedFg))
        .child(div().flex_1().text_size(T.base).text_color(on === k ? O.fg : O.mutedFg).child(BOARD_VIEWS[k][0]))));
  }

  // The header's dropdowns (the board list under the switcher, the pages under the page name): drawn
  // a little high and clear, then dropped into place and faded in; closing, they lift and fade out.
  boardsDrop() {
    const key = this.islandMenu === "boards" && this.boardsPanel ? "boards" : ["pages", "views", "atypes", "projlist"].includes(this.islandMenu) ? this.islandMenu : null;
    if (key && (this.dropKey !== key || !this.dropSt || this.dropSt === "leaving")) {
      this.dropKey = key;
      this.dropSt = "low";
      this.renderCx?.timer.after(16, (cx) => { if (this.dropSt === "low") this.dropSt = "up"; cx.notify(); });
    } else if (!key && (this.dropSt === "up" || this.dropSt === "low")) {
      this.dropSt = "leaving";
      this.renderCx?.timer.after(200, (cx) => { if (this.dropSt === "leaving") { this.dropSt = null; this.dropKey = null; } cx.notify(); });
    }
    if (!this.dropSt || !this.dropKey) return null;
    const panel = this.dropKey === "boards" ? this.boardsPanel : this.dropKey === "projlist" ? this.projectsPanel() : this.dropKey === "views" ? this.viewsPanel() : this.dropKey === "atypes" ? this.typesPanel() : this.pagesPanel();
    if (!panel) return null;
    const up = this.dropSt === "up";
    // Under what opened it: the switcher at the header's left, the page name after it and the "/".
    // (Each "/" is about 10px, with the header's 10px gaps either side.)
    const inProj = this.hiveNames().includes(this.scopeOf()) || this.scopeOf() === "unsorted";
    const projX = 16 + (this.switcherW ?? 200) + 10 + 10 + 10;
    const pageX = projX + (inProj ? (this.projPillW ?? 200) + 10 + 10 + 10 : 0);
    const left = this.dropKey === "boards" ? 16 : this.dropKey === "projlist" ? projX : ["views", "atypes"].includes(this.dropKey) ? pageX + (this.pagePillW ?? 140) + 10 + 10 + 10 : pageX;
    const drop = div().id(`drop-${this.dropKey}`).absolute().left(left).top(up ? 60 : 46).opacity(up ? 1 : 0)
      .transition("top", { duration: 220, easing: "ease-out" }).transition("opacity", { duration: 180, easing: "ease-out" })
      .child(panel);
    // A clear cover over the page while it's open: nothing under the menu hovers or takes a click, and
    // a click on it closes the menu. (occlude() is the custom Herdr build's; older builds lack it.)
    const cover = div().id("drop-cover").absolute().top(0).left(0).size_full()
      .on_mouse_down("left", (_e, cx) => { cx.stop_propagation(); this.islandMenu = null; cx.notify(); });
    return div().absolute().top(0).left(0).size_full()
      .child(typeof cover.occlude === "function" ? cover.occlude() : cover)
      .child(drop);
  }

  // A board: its lists on the backdrop, with its header (head, a glass viewHead) laid over the top.
  columns(t, list, phases, head = null) {
    list = list.filter((c) => this.msMatch(c) && this.boardMatch(c));
    // The keyboard's map of the board (boardkeys): the cards as drawn, a list per column.
    this.kbCols = []; this.kbScope = this.scopeOf();
    this.freshenPrs(list);
    if (this.boardViewOf(this.scopeOf()) === "list") return this.backdrop(v_flex().flex_1().min_h(0).w_full()
      .when(Boolean(head), (el) => el.child(head))
      .child(this.listView(t, list, phases)));
    return this.backdrop(v_flex().flex_1().min_h(0).w_full()
      .when(Boolean(head), (el) => el.child(head))
      // The lists side by side, panned sideways by the board itself (a script can't move a scroll area): the
      // trackpad's left/right, or grab the page and drag (like a canvas). Up/down stays with each list.
      .child(this.panArea(div().id("columns").flex_1().min_h(0).w_full().relative().overflow_hidden()
        .on_size_change((size, cx) => {
          const ch = Math.abs((this.rowH ?? 0) - size.height) > 0.5 || Math.abs((this.colsW ?? 0) - size.width) > 0.5;
          this.rowH = size.height; this.colsW = size.width; if (ch) cx.notify(); }),
        h_flex().id("columns-in").absolute().top(0).bottom(0).left(-(this.panX ?? 0)).items_start().gap(6).px(20).pt(16).pb(16)
          .children(COLUMNS.map((col) => this.column(t, col, COLUMN_LABEL[col], this.sorted(list.filter((c) => this.colOf(c) === col))))))));
  }

  // Board as a list, Linear style: a group per stage (its dot, name and count; click to fold it), each
  // ticket a row: needs-you dot, ID, the stage and how long it's been there, the title, its PRs and
  // milestone, and when it moved. A click opens the ticket.
  listView(t, list, phases) {
    this.listShut ??= new Set();
    const narrow = this.narrow();
    const groups = COLUMNS.map((col) => [col, this.sorted(list.filter((c) => this.colOf(c) === col))]).filter(([, cs]) => cs.length);
    const head = (col, n) => {
      const shut = this.listShut.has(col);
      const color = COLUMN_COLOR[col] ?? O.mutedFg;
      return h_flex().id(`lg-${col}`).h(36).px(12).gap(10).items_center().cursor_pointer().rounded(R.md)
        .bg(color + "14").hover((st) => st.bg(color + "24"))
        .on_click((_e, cx) => { if (shut) this.listShut.delete(col); else this.listShut.add(col); cx.notify(); })
        .child(div().text_size(T.xs).text_color(O.mutedFg).w(10).child(shut ? "▸" : "▾"))
        .child(statusPie(col, 14, color))
        .child(div().text_size(T.base).font_semibold().child(COLUMN_LABEL[col] ?? col))
        .child(div().font_family(MONO).text_size(T.sm).text_color(O.passive).child(String(n)));
    };
    const row = (c) => (this.kbPush(c, "list"), h_flex()).id(`lr-${c.id}`).h(44).px(12).gap(10).items_center().rounded(R.md).cursor_pointer()
      .hover((st) => st.bg(O.hover))
      .when(this.kbRing(c), (el) => squiggled(el.bg(O.fg + "1f"), `kb-lr-${c.id}`, (this.kbSz ??= {}), O.fg + "d9", { r: 9, inset: 1, amp: 1, period: 10 }))
      .on_hover((h) => { if (h) prefetchIssue(c.id); })
      .on_click(() => this.openTicket(c))
      .child(div().w(10).flex_none().child(c.you ? ui.dot(O.needs, 7) : div()))
      .child(div().w(76).flex_none().font_family(MONO).text_size(T.sm).text_color(O.mutedFg).child(c.id))
      .when(!narrow, (el) => el.child(h_flex().w(170).flex_none().gap(6).items_center().min_w(0)
        .child(statusPie(c.phase, 12))
        .child(div().min_w(0).truncate().text_size(T.sm).text_color(O.mutedFg).child(c.label ?? c.linearStatus ?? ""))
        .when(Boolean(c.since), (e2) => e2.child(div().flex_none().text_size(T.xs).text_color(O.passive).child(ago(c.since))))))
      .child(div().flex_1().min_w(0).truncate().text_size(T.base).child(c.title))
      .when(!narrow && (c.prs ?? []).length > 0, (el) => el.child(h_flex().flex_none().h(22).px(8).gap(5).items_center().rounded_full().border(1).border_color(O.border)
        .child(svg("mods/pr-review/icons/pr.svg").size(12).text_color(O.mutedFg))
        .child(div().text_size(T.xs).text_color(O.mutedFg).child(String(c.prs.length)))))
      .when(!narrow && Boolean(c.milestone), (el) => el.child(div().flex_none().text_size(T.xs).font_medium().text_color(O.passive).max_w(200).truncate().child(c.milestone)))
      .child(div().w(60).flex_none().text_size(T.xs).text_color(O.passive).text_right().child(c.since ? ago(c.since) : ""));
    return v_flex().id("board-list").flex_1().min_h(0).px(narrow ? 10 : 20).pt(12).pb(132).overflow_y_scrollbar()
      .child(v_flex().w_full().p(6).gap(2).rounded(R.lg).bg(isLight() ? O.cardHover : NEUTRAL[900])
        .when(!groups.length, (el) => el.child(div().p(6).child(this.wavyEmpty("list-none", div().text_size(T.sm).text_color(O.mutedFg).child("No tickets on this board."), null, 72))))
        .children(groups.flatMap(([col, cs]) => [head(col, cs.length), ui.accordion(this, `lg-${col}`, !this.listShut.has(col), cs.map(row))].filter(Boolean))));
  }

  // The board's backdrop: a gradient image behind the lists, like a Trello board background.
  // The board's area: see-through, so the window's backdrop (one picture behind everything, set on the
  // layout's root by matchDock) shows behind the lists, the sidebar and the chat alike.
  // Now in a solid frame like the other pages (the lists were floating on the window's picture).
  backdrop(content) {
    return v_flex().id("backdrop").flex_1().min_h(0).px(12).py(4).child(v_flex().id("board-frame").flex_1().min_h(0).relative().overflow_hidden()
      .rounded(R.box).bg(isLight() ? O.cardHover : NEUTRAL[900]).border(1).border_color(O.cardEdge)
      .child(content)
      // The lists' bar, always shown along the board's bottom edge (below the switcher).
      .child(Scrollbar.horizontal("columns").mode("always").absolute().inset_0()));
  }

  // Each board keeps its own backdrop: the one picked for it, else one chosen from its name.
  backdropOf(board) {
    // Each place's colour is fixed now (accents only: the window has one background), so an old saved
    // pick doesn't recolour it. My issues is blue.
    const PLACE = { board: "ocean", assistants: "sunset", needs: "rose", prs: "plum", projects: "grass", agents: "lime", system: "slate" };
    if (PLACE[board]) return PLACE[board];
    try { const saved = localStorage.getItem(`backdrop:${board}`); if (saved && BACKDROPS.includes(saved)) return saved; } catch {}
    let h = 0;
    for (const ch of String(board)) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
    return GRADIENTS[h % GRADIENTS.length];
  }

  // A swatch or thumbnail of a backdrop: its color, or its gradient stretched over the box.
  backdropFill(name, el, mode) {
    if (name === "weather") return el.bg(weatherHex(mode));
    return SOLIDS[name] ? el.bg(SOLIDS[name]) : el.child(image(`mods/pipeline-board/backdrops/${name}.png`).size_full());
  }

  setBackdrop(board, name, mode = isLight() ? "light" : "dark") {
    try { localStorage.setItem(board === "app" ? `backdrop:app:${mode}` : `backdrop:${board}`, name); } catch {}
  }

  // A board's controls, in a row over its lists: how it shows (Kanban, List; Graph on a project), the
  // order (Priority, Newest, Milestone; not on the graph) and the milestone (a dropdown, when it has some).
  boardControls(scope, cards, { views = true } = {}) {
    const bview = this.boardViewOf(scope);
    const SORTS = [["priority", "Priority"], ["recent", "Newest"], ["milestone", "Milestone"]];
    const keys = this.msKeys(cards), open = this.msMenuOpen;
    const msName = (k) => (k ? (k === "none" ? "No milestone" : this.msNames?.[k] ?? shared("pipeline.boardNow")?.msNames?.[k] ?? k) : "All milestones");
    const ms = keys.length > 1 || this.msFilter ? Popup.new("bc-ms-pop", this.pageItem("bc-ms", () => { this.msMenuOpen = !open; }, h_flex().id("bc-ms").h(24).px(10).gap(6).items_center().rounded_full().cursor_pointer()
        .border(1).border_color(this.msFilter ? O.fg + "33" : O.border).bg(this.msFilter ? O.fg + "24" : O.fg + "0a")
        .text_size(T.sm).font_medium().text_color(O.fg).hover((st) => st.bg(O.fg + "14"))
        .on_click((_e, cx) => { this.msMenuOpen = !open; cx.notify(); })
        .child(div().max_w(300).truncate().child(msName(this.msFilter)))
        // What the filter hides, so a ticket in another milestone isn't "missing".
        .when(Boolean(this.msFilter), (el) => { const n = cards.filter((c) => !this.msMatch(c)).length;
          return n ? el.child(div().text_size(T.xs).text_color(O.mutedFg).child(`· ${n} hidden`)) : el; })
        .child(div().text_size(T.xs).text_color(O.mutedFg).child(open ? "▴" : "▾")))).anchor("top_left")
      .when(Boolean(open), (el) => el.content(v_flex().id("bc-ms-menu").mt(6).w(380).p(6).gap(2).rounded(R.card).bg(O.card).border(1).border_color(O.cardEdge).shadow_lg()
        .on_mouse_down_out((_e, cx) => { this.msMenuOpen = false; cx.notify(); })
        .children([["", "All milestones"], ...keys.map((k) => [k, msName(k)])].map(([k, l]) => this.pageItem(`bc-ms-${k || "all"}`, () => { this.msFilter = k; this.msMenuOpen = false; try { localStorage.setItem("msFilter", k); } catch {} }, h_flex().id(`bc-ms-${k || "all"}`).h(32).px(8).gap(8).items_center()
          .rounded(R.md).cursor_pointer().hover((st) => st.bg(O.hover))
          .on_click((_e, cx) => { this.msFilter = k; this.msMenuOpen = false; try { localStorage.setItem("msFilter", k); } catch {} cx.notify(); })
          .child(div().flex_1().min_w(0).truncate().text_size(T.sm).text_color(O.fg).tooltip(l).child(l))
          .when((this.msFilter ?? "") === k, (e2) => e2.child(div().text_size(T.sm).text_color(O.fg).child("✓"))))))))
      : null;
    const sep = () => div().w(1).h(16).mx(4).flex_none().bg(O.border);
    // Search: a button that opens a box (open while it has words in it).
    const typed = Boolean((this.boardQ?.value?.() ?? "").trim());
    const searchOpen = this.boardSearch || typed;
    const search = searchOpen
      ? h_flex().id("bc-search").relative().h(28).w(280).px(10).gap(8).items_center().rounded(R.md).bg(O.fg + "0d").border(1).border_color(O.border)
        .child(ui.focusRing(this.boardQ, R.md))
        .child(svg("mods/workspace-chrome/search.svg").size(13).flex_none().text_color(O.mutedFg))
        .child(div().flex_1().min_w(0).child(Input.new(this.boardQ).w_full().text_size(T.sm).text_color(O.fg)))
        .child(div().id("bc-search-x").size(18).flex_none().rounded(R.sm).flex().items_center().justify_center().cursor_pointer()
          .text_color(O.mutedFg).hover((st) => st.bg(O.hover).text_color(O.fg)).tooltip("Clear and close")
          .on_click((_e, cx) => { this.boardQ.set_value?.(""); this.boardSearch = false; cx.notify(); })
          .child(svg("mods/workspace-chrome/x.svg").size(11)))
      : div().id("bc-search-btn").size(28).flex_none().rounded(R.md).flex().items_center().justify_center().cursor_pointer()
        .hover((st) => st.bg(O.hover)).tooltip("Find a ticket")
        .on_click((_e, cx) => { this.boardSearch = true; this.boardSearchT = cx.timer.after(30, () => this.boardQ?.focus?.()); cx.notify(); })
        .child(svg("mods/workspace-chrome/search.svg").size(15).text_color(O.mutedFg));
    return h_flex().flex_none().flex_wrap().gap(6).items_center().px(20).pt(12)
      .child(search).child(sep())
      .when(views, (el) => el.child(ui.tabs(`bc-view-${projectSlug(scope)}`, this.boardViews(scope).map((k) => [k, BOARD_VIEWS[k][0]]), bview,
        (k, cx) => { this.setBoardView(scope, k); cx.notify(); })))
      .when(bview !== "graph", (el) => el.when(views, (e2) => e2.child(sep()))
        .child(ui.tabs(`bc-sort-${projectSlug(scope)}`, SORTS, this.sortBy ?? "priority",
          (k, cx) => { this.sortBy = k; try { localStorage.setItem("sortBy", k); } catch {} cx.notify(); })))
      .when(Boolean(ms), (el) => el.child(sep()).child(ms));
  }

  // The board's search: every word in the ticket's ID, title, milestone, service, stage or PR numbers.
  boardMatch(c) {
    const q = (this.boardQ?.value?.() ?? "").trim().toLowerCase();
    if (!q) return true;
    const hay = `${c.id} ${c.title ?? ""} ${c.milestone ?? ""} ${c.service ?? ""} ${c.label ?? ""} ${(c.prs ?? []).map((p) => p.url).join(" ")}`.toLowerCase();
    return q.split(/\s+/).every((w) => hay.includes(w));
  }

  // A card's column: its exact stage when tracked (STAGE_COLUMN), held when it's past review but gated by a
  // dependency not in prod (contingent on beta), else its phase's.
  colOf(c) {
    if (c.tracked) {
      // Releasable but gated by a dependency not in prod (a blocker, a release hold): held, not ready.
      if ((c.stage === "beta-verified" || c.stage === "ready-for-prod") && this.mergeKinds?.[c.id]?.kind === "contingent") return "held";
      const byStage = STAGE_COLUMN[c.stage] ?? STAGE_COLUMN[c.raw?.paused_from];
      if (byStage) return byStage;
    }
    return COLUMN_OF[c.phase] ?? "todo";
  }

  // The milestone filter: "" (all), a milestone's short name (M1…), or "none" (no milestone).
  msKey(c) { return c.milestone ? milestoneShort(c.milestone) : "none"; }
  msMatch(c) { return !this.msFilter || this.msKey(c) === this.msFilter; }

  // The milestones on a board's cards, for the bar's Milestone dropdown (No milestone last).
  msKeys(cards = []) {
    for (const c of cards) if (c.milestone) (this.msNames ??= {})[this.msKey(c)] = c.milestone;
    const keys = [...new Set(cards.map((c) => this.msKey(c)))]
      .sort((a, b) => (a === "none") - (b === "none") || a.localeCompare(b, undefined, { numeric: true }));
    if (this.msFilter && !keys.includes(this.msFilter)) keys.push(this.msFilter);
    return keys;
  }

  mainView(t, cards, mine, hiveNeeds, phases) {
    // The keyboard's walk through the page (remote.js pageKeyDown): tabs, buttons and rows register as
    // they're drawn (ui.pageKb, or pageItem here); pageIn closes the list.
    if (props()?.part === "main") {
      this.pageNext = [];
      setPageKb((id, go, el) => this.pageItem(id, go, el));
    }
    const view = this.currentView();
    if (view === "projects") return this.projectsView();
    if (view === "asks") return this.pageIn(asksPage(this, this.renderCx));
    if (view === "releases") return this.pageIn(this.releasesView());
    if (view === "settings") return this.settingsView();
    if (view === "reviews") return reviewsPage(this, this.renderCx, { mode: this.listOffPage() ? "detail" : "both" });
    // My issues: no title (the nav says where you are), just how it shows: Kanban or List.
    // A ticket opened on this page (its stack): it shows over the page, the nav staying put.
    const tOpen = shared("pipeline.ticketOpen");
    if (tOpen && (tOpen.from ?? "board") === view) return this.ticketPage(tOpen);
    if (view === "board") {
      // What's picked, for the sidebar's controls (a copy of its own: it asks back through "pipeline.boardAsk").
      const now = { scope: this.ticketScope ?? "mine", view: this.boardViewOf("all"), views: this.boardViews("all").map((k) => [k, BOARD_VIEWS[k][0]]), sort: this.sortBy ?? "priority",
        ms: this.msFilter ?? "", msKeys: this.msKeys(cards), msNames: this.msNames ?? {} };
      const packed = JSON.stringify(now);
      if (packed !== this.boardNowPacked) { this.boardNowPacked = packed; setShared("pipeline.boardNow", now); }
      // (Every open ticket is the nav's list now: the page is always your board.)
      // (The board's view, order and milestone sit over it, whatever the nav shows: the nav lists tickets.)
      return this.columns(t, cards, phases, this.boardControls("all", cards));
    }
    if (view === "unsorted") {
      const head = this.viewHead("No project", "Tickets that aren't in a Linear project", null, null, true);
      if (this.boardViewOf("unsorted") === "graph") return v_flex().flex_1().min_h(0).child(head).child(this.graphPane(t, null, cards));
      const loose = cards.filter((c) => !c.project);
      return this.columns(t, loose, phases, v_flex().flex_none().child(head).child(this.boardControls("unsorted", loose, { views: false })));
    }
    // Agents: every Claude Code session (this one too); a running bot opens from the nav.
    // (With the icon header, the open sidebar has the list: the centre shows just the open one.)
    if (view === "bots") return v_flex().flex_1().min_h(0).child(sessionsPage(this, this.renderCx, { mode: this.listOffPage() ? "detail" : "both" }));
    if (view === "assistants") return this.assistantsView();
    // (System lives in Settings now.)
    if (view === "system") return this.settingsView();
    if (this.hiveNames().includes(view)) return this.projectView(t, view, cards);
    if (view === "needs") return this.needsPage(t, mine, hiveNeeds);
    // Needs you, in its scope: everything (All), one project's, or tickets with no project.
    const scope = this.scopeOf();
    if (scope !== "all") {
      mine = mine.filter((c) => (scope === "unsorted" ? !c.project : c.project === scope));
      hiveNeeds = hiveNeeds.filter(([n]) => n === scope);
    }
    const count = mine.length + hiveNeeds.length;
    return v_flex().flex_1().min_h(0)
      .child(this.viewHead("Needs you", count ? (scope === "all" ? "Everything waiting on you" : `Waiting on you in ${scope === "unsorted" ? "No project" : scope.split(":")[0]}`) : null))
      .child(v_flex().flex_1().min_h(0).px(20).py(16).gap(14).overflow_y_scrollbar()
        // (Today's standup draft isn't something waiting on you: it's on the Assistants page.)
        .child(count ? this.needsStrip(t, mine, hiveNeeds)
          : this.allClear()));
  }

  // A dashboard of agents: counts, then the queen(s), then each ticket with its bots by role.
  // Live ones open their session; ended ones stay listed, dimmed, so a ticket's whole crew shows.
  agentsDashboard(t, list, cards, byProject) {
    // The type picked in the header or the bottom bar (all, or one job: queens, builders, QA…).
    const type = this.agentTypeOf();
    if (type) list = list.filter((a) => a.role === type);
    // The tiles are the status filter: all running, working, waiting on you, errored (a second click,
    // or "running", clears it). The counts are of the type picked, before the status filter.
    const status = this.agentStatus ?? "";
    const typed = list;
    if (status) list = list.filter((a) => a.live && a.status === status);
    const stat = (a) => (!a.live ? ["ended", O.passive] : BOT_STATUS[a.status] ?? (a.status ? [a.status, O.mutedFg] : ["running", O.working]));
    const live = typed.filter((a) => a.live);
    const count = (pred) => live.filter(pred).length;
    // The status filter: pills like the board's controls (a count each), not tiles.
    const tile = (id, n, label, color, key) => {
      const on = status === key;
      const pick = (cx) => { this.agentStatus = on || !key ? "" : key; cx.notify(); };
      return this.pageItem(id, pick, h_flex().id(id).h(28).px(12).gap(6).flex_none().items_center().rounded_full().cursor_pointer()
        .when(on, (el) => el.bg(O.fg + "1f").border(1).border_color(O.fg + "33"))
        .when(!on, (el) => el.hover((st) => st.bg(O.hover)))
        .tooltip(key ? (on ? "Show all" : `Only ${label}`) : "Show all")
        .on_click((_e, cx) => pick(cx))
        .child(div().text_size(T.sm).font_medium().text_color(on ? O.fg : O.mutedFg).child(label.charAt(0).toUpperCase() + label.slice(1)))
        .child(div().font_family(MONO).text_size(T.xs).text_color(n && color ? color : O.passive).child(String(n))));
    };
    const head = (a) => (a.robot ? this.face(a, 26)
      : a.role === "queen" ? queenIcon(a.queen, 20)
      : ui.dot(O.muted, 20));
    // An (i) by a job: what that kind of agent does, on hover.
    const about = (role, id) => (JOB_ABOUT[role] ? HoverCard.new(`about-${id}`).anchor("top_center").open_delay(150).close_delay(0)
      .trigger(div().id(`about-t-${id}`).size(16).flex_none().rounded_full().border(1).border_color(O.border).flex().items_center().justify_center()
        .text_size(10).font_semibold().text_color(O.mutedFg).hover((st) => st.text_color(O.fg).border_color(O.mutedFg))
        .on_click((_e, cx) => cx.stop_propagation()).child("i"))
      .content(v_flex().mt(8).w(300).p(12).gap(4).rounded(R.md).bg(NEUTRAL[800]).border(1).border_color(O.border).shadow_lg()
        .child(div().text_size(T.sm).font_semibold().text_color(role === "queen" ? HIVE.honey : JOB_COLOR[role] ?? O.fg).child(JOB(role)))
        .child(div().text_size(T.sm).line_height(1.45).text_color(O.fg).child(JOB_ABOUT[role]))) : null);
    const botRow = (a, i) => {
      const [label, color] = stat(a);
      return h_flex().id(`ag-${a.key}`).gap(10).items_center().h(44).pl(34).pr(12).rounded(R.md)
        .when(a.live || Boolean(this.sessionOf(a)?.id), (el) => this.pageItem(`ag-${a.addr ?? a.key ?? a.who}`, (cx) => this.openAgent(a, shared("pipeline.side"), cx),
          el.cursor_pointer().hover((st) => st.bg(O.hover)).on_click((_e, cx) => this.openAgent(a, shared("pipeline.side"), cx))))
        .when(!a.live, (el) => el.opacity(0.55))
        .child(head(a))
        .child(div().w(this.narrow() ? 96 : 120).flex_none().truncate().text_size(T.base).font_medium().text_color(JOB_COLOR[a.role] ?? O.fg).child(NAME(a)))
        .when(!this.narrow(), (el) => el.child(h_flex().w(110).flex_none().gap(6).items_center().min_w(0)
          .child(div().min_w(0).truncate().text_size(T.xs).text_color(O.mutedFg).child(JOB(a.role)))
          .children([about(a.role, a.key)].filter(Boolean))))
        .when(this.narrow(), (el) => el.children([about(a.role, a.key)].filter(Boolean)))
        .child(div().flex_1().min_w(0).truncate().text_size(T.sm).text_color(O.mutedFg).child(a.doing ?? ""))
        .when(!this.narrow(), (el) => el.child(h_flex().flex_none().gap(4).children(this.prChips(a.prs))))
        .child(h_flex().when(!this.narrow(), (el) => el.w(120)).flex_none().gap(6).items_center().justify_end()
          .child(ui.dot(color, 7))
          .when(!this.tiny(), (el) => el.child(div().text_size(T.sm).text_color(color).child(label))));
    };
    // Like the board's List: a tinted header per ticket (its stage's colour; ▾ folds it), its bots under it.
    this.agShut ??= new Set();
    const group = (key, color, kids, bots) => {
      const shut = this.agShut.has(key);
      const flip = (cx) => { if (shut) this.agShut.delete(key); else this.agShut.add(key); cx.notify(); };
      return [this.pageItem(`agg-${key}`, flip, h_flex().id(`agg-${key}`).h(36).px(12).gap(10).items_center().cursor_pointer().rounded(R.md)
        .bg(color + "14").hover((st) => st.bg(color + "24")).on_click((_e, cx) => flip(cx))
        .child(div().text_size(T.xs).text_color(O.mutedFg).w(10).child(shut ? "▸" : "▾"))
        .children(kids)), ...(shut ? [] : bots.map(botRow))];
    };
    const ticketCard = (id, bots) => {
      const c = cards.find((x) => x.id === id);
      const liveN = bots.filter((b) => b.live).length;
      const color = c ? COLUMN_COLOR[c.phase] ?? O.mutedFg : O.mutedFg;
      return group(id, color, [
        ui.dot(color, 9),
        div().w(76).flex_none().font_family(MONO).text_size(T.sm).text_color(O.mutedFg).child(id),
        div().flex_1().min_w(0).truncate().text_size(T.base).font_semibold().id(`agt-open-${id}`).cursor_pointer()
          .on_click((_e, cx) => { cx.stop_propagation(); if (c) this.openTicket(c); }).child(c?.title ?? bots[0]?.title ?? ""),
        ...(c && !this.narrow() ? [div().flex_none().text_size(T.sm).text_color(color).child(c.label)] : []),
        div().flex_none().font_family(MONO).text_size(T.sm).text_color(liveN ? O.ready : O.passive).child(liveN ? `${liveN} running` : "idle"),
      ], bots);
    };
    const section = (key, title, items) => {
      const queens = items.filter((a) => a.role === "queen");
      const byTicket = new Map();
      for (const a of items.filter((x) => x.ticket)) { if (!byTicket.has(a.ticket)) byTicket.set(a.ticket, []); byTicket.get(a.ticket).push(a); }
      // Tickets with a bot running first, then by number.
      const order = [...byTicket].sort(([a, xa], [b, xb]) => (xb.some((x) => x.live) - xa.some((x) => x.live)) || a.localeCompare(b, undefined, { numeric: true }));
      return v_flex().gap(2)
        .when(Boolean(title), (el) => el.child(h_flex().gap(8).items_center().pt(6).pb(4)
          .child(div().text_size(T.md).font_semibold().child(title))
          .child(div().font_family(MONO).text_size(T.xs).text_color(O.mutedFg).child(`${items.filter((a) => a.live).length} running`))))
        .when(queens.length > 0, (el) => el.children(group(`q-${key}`, HIVE.honey, [queenIcon(queens[0].queen, 16),
          div().flex_1().text_size(T.base).font_semibold().child("Queen")], queens)))
        .children(order.flatMap(([id, bots]) => ticketCard(id, bots)));
    };
    const groups = new Map();
    for (const a of list) { const k = byProject ? a.project ?? "No project" : "_"; if (!groups.has(k)) groups.set(k, []); groups.get(k).push(a); }
    return v_flex().w_full().gap(10)
      .child(h_flex().gap(4).items_center().flex_wrap()
        .child(tile("agt-run", live.length, "running", null, ""))
        .child(tile("agt-work", count((a) => a.status === "working"), "working", O.working, "working"))
        .child(tile("agt-wait", count((a) => a.status === "blocked"), "waiting on you", BOT_STATUS.blocked[1], "blocked"))
        .child(tile("agt-err", count((a) => a.status === "error"), "errored", BOT_STATUS.error[1], "error")))
      .when(!list.length, (el) => el.child(type || status
        ? ui.emptyState("agt-none", "No agents match", `Nothing ${status ? `${BOT_STATUS[status]?.[0] ?? status} ` : ""}${type ? `among ${this.agentTypeName().toLowerCase()} ` : ""}right now.`)
        : ui.emptyState("agt-none", "No agents yet", "Bots show here once a ticket starts.")))
      .children([...groups].sort(([a], [b]) => (a === "No project") - (b === "No project")).map(([k, items]) => section(projectSlug(k), byProject ? k : null, items)));
  }

  // A project: Overview (track, in flight, milestones, queen), Graph, Tickets, Docs.
  projectView(t, name, cards) {
    const plan = this.plans[name];
    const state = this.queenState(plan);
    this.projTab ??= {};
    const tab = this.projTab[name] ?? "overview";
    const live = state !== "idle";
    // No breadcrumb header (Projects / the project / its page): the nav says where you are. Just the
    // project's pages as tabs.
    const pages = [["overview", "Overview"], ["board", "Board"], ["agents", "Agents"], ["prs", "PRs"], ["releases", "Releases"]];
    // (The Board draws it inside its own panel: the same row as the other pages' tabsBar below, 44 tall,
    // 12 in, a line under it, so swapping to the Board doesn't move or resize the tabs.)
    const head = h_flex().flex_none().h(44).px(12).items_center().border_b(1).border_color(O.border)
      .child(div().id("proj-pages-scroll").w_full().min_w(0).overflow_x_scroll()
        .child(ui.tabs(`proj-pages-${projectSlug(name)}`, pages, pages.some(([k]) => k === tab) ? tab : "overview", (k, cx) => { this.go(name, k); cx.notify(); }).flex_none()));
    if (!plan) return v_flex().flex_1().min_h(0).child(head).child(div().p(40).text_color(O.passive).child(this.planErrors[name] ?? "Reading the project…"));
    let body;
    if (tab === "board") {
      const phases = new Map((this.stages.phases ?? []).map((p) => [p.key, p.label]));
      const mine = cards.filter((c) => c.project === name);
      // The board tab: the project's header sits on its backdrop, over the lists (or the graph).
      const controls = this.boardControls(name, mine);
      if (this.boardViewOf(name) === "graph") return v_flex().flex_1().min_h(0).child(head).child(controls).child(this.graphPane(t, name, cards));
      return this.columns(t, mine, phases, v_flex().flex_none().child(head).child(controls));
    } else if (tab === "queen") body = v_flex().flex_1().min_h(0).px(20).py(16).overflow_y_scrollbar()
      .child(v_flex().w_full().max_w(760).gap(14).children(this.queenPanel(t, name, plan, state)));
    else if (tab === "graph") body = this.graphPane(t, name, cards);
    else if (tab === "prs") body = this.prsPane(t, name, cards, this.renderCx);
    else if (tab === "releases") body = this.releasesPane(name, plan, cards);
    else if (tab === "agents") body = v_flex().flex_1().min_h(0).px(this.narrow() ? 10 : 14).py(10).overflow_y_scrollbar()
      .child(this.agentsDashboard(t, this.agentData(cards).filter((a) => a.project === name), cards, false));
    else if (tab === "tickets") body = v_flex().flex_1().min_h(0).px(20).py(16).overflow_y_scrollbar().child(ui.card("ptickets").p(16).child(this.ticketsByMilestone(plan)));
    // Every page but the Board is one full-height panel with the page tabs along its top, as the
    // Overview is (Linear's project header).
    let tabsBar = h_flex().flex_none().h(44).px(12).items_center().border_b(1).border_color(O.border)
      .child(div().id("proj-pages-in").w_full().min_w(0).overflow_x_scroll()
        .child(ui.tabs(`proj-pages-${projectSlug(name)}`, pages, body ? tab : "overview", (k, cx) => { this.go(name, k); cx.notify(); }).flex_none()));
    // A PR open on the PRs page: the tabs give way to a breadcrumb (Project › PRs › #123 title).
    const prOpen = tab === "prs" && this.projPrSel?.[name];
    if (prOpen) {
      const r = this.prsOf(name, cards).find((x) => x.pr.url === prOpen);
      const back = () => { delete this.projPrSel[name]; };
      tabsBar = h_flex().flex_none().h(44).pl(10).pr(12).gap(6).items_center().border_b(1).border_color(O.border)
        .child(this.pageItem("tb-back", back, div().id("ppr-back").size(28).flex_none().rounded_full().flex().items_center().justify_center()
          .cursor_pointer().hover((st) => st.bg(O.fg + "14")).tooltip("Back to the PRs")
          .on_mouse_down("left", (_e, cx) => { cx.stop_propagation(); back(); cx.notify(); })
          .child(svg("mods/workspace-chrome/chevron-left.svg").size(15).text_color(O.fg + "b3"))))
        .children(this.crumbParts([[name, () => { back(); this.go(name, "overview"); }], ["PRs", back],
          [`${prLabel(prOpen)}  ${r?.gh?.title ?? r?.c?.title ?? ""}`]]));
    }
    if (!body) return this.overview(t, name, plan, state, cards, tabsBar);
    return div().flex_1().min_h(0).flex().flex_col().px(12).py(4)
      .child(v_flex().id(`pp-panel-${tab}`).flex_1().min_h(0).w_full().rounded(R.box).bg(NEUTRAL[900] + "e6").border(1).border_color(O.cardEdge).overflow_hidden()
        .child(tabsBar).child(body));
  }

  // The Agents page's type filter: "" (all) or a role; remembered. The types offered are the jobs of
  // the agents running in this board (queens first, then the pipeline's order).
  agentTypeOf() {
    if (this.agentType === undefined) { try { this.agentType = localStorage.getItem("agentType") || ""; } catch { this.agentType = ""; } }
    return this.agentType;
  }
  setAgentType(type) {
    this.agentType = type;
    try { localStorage.setItem("agentType", type); } catch {}
  }
  agentTypes() {
    const scope = this.scopeOf();
    const agents = (shared("pipeline.side")?.agents ?? []).filter((a) => scope === "all" || a.project === scope);
    const roles = [...new Set(agents.map((a) => a.role))];
    const order = ["queen", ...ROLE_ORDER];
    return roles.sort((a, b) => ((order.indexOf(a) + 1) || 99) - ((order.indexOf(b) + 1) || 99))
      .map((r) => [r, r === "queen" ? "Queens" : `${JOB(r)}${JOB(r).endsWith("s") ? "" : "s"}`, agents.filter((a) => a.role === r).length]);
  }
  agentTypeName() {
    const t = this.agentTypeOf();
    return t ? (this.agentTypes().find(([r]) => r === t)?.[1] ?? (t === "queen" ? "Queens" : `${JOB(t)}s`)) : "All agents";
  }
  typesPanel() {
    const on = this.agentTypeOf();
    const all = (shared("pipeline.side")?.agents ?? []).filter((a) => this.scopeOf() === "all" || a.project === this.scopeOf()).length;
    return v_flex().id("types-list").w(220).p(6).gap(2).rounded(R.card).bg(O.card).border(1).border_color(O.cardEdge).shadow_lg()
      .on_click((_e, cx) => cx.stop_propagation())
      .child(div().px(8).pt(6).pb(4).child(ui.label("AGENT TYPE")))
      .children([["", "All agents", all], ...this.agentTypes()].map(([k, label, n]) => h_flex().id(`at-${k || "all"}`).h(34).px(8).gap(10).items_center().rounded(R.md).cursor_pointer()
        .when(on === k, (el) => el.bg(O.muted)).when(on !== k, (el) => el.hover((st) => st.bg(O.hover)))
        .on_click((_e, cx) => { cx.stop_propagation(); this.islandMenu = null; this.setAgentType(k); cx.notify(); })
        .child(div().size(8).flex_none().rounded_full().bg(k === "queen" ? HIVE.honey : k ? (JOB_COLOR[k] ?? O.mutedFg) : O.mutedFg))
        .child(div().flex_1().text_size(T.base).text_color(on === k ? O.fg : O.mutedFg).child(label))
        .when(Boolean(JOB_ABOUT[k]), (el) => el.tooltip(JOB_ABOUT[k]))
        .child(div().font_family(MONO).text_size(T.xs).text_color(O.passive).child(String(n)))));
  }

  // The Linear project behind a board (summary, description, status, priority, lead, dates, teams,
  // milestones with their descriptions and progress), for the Overview; fetched every 10 minutes.
  linearProject(name) {
    this.linProj ??= {};
    const have = this.linProj[name];
    if ((!have || Date.now() - have.at > 600000) && !this.linProjBusy?.has(name) && this.renderCx) {
      (this.linProjBusy ??= new Set()).add(name);
      this.renderCx.spawn(async (cx) => {
        try {
          if (!this.key) this.key = (await exec("security", ["find-generic-password", "-s", LINEAR_KEYCHAIN, "-w"])).stdout?.trim();
          const fields = `id name description content url color priorityLabel startDate targetDate progress lead { id name displayName avatarUrl }
            teams { nodes { name key } } projectMilestones { nodes { name description targetDate progress } }`;
          const ask = async (extra) => {
            const res = await fetch("https://api.linear.app/graphql", { method: "POST", headers: { "Content-Type": "application/json", Authorization: this.key },
              body: JSON.stringify({ query: `query($n: String!) { projects(first: 1, filter: { name: { eq: $n } }) { nodes { ${fields} ${extra} } } }`, variables: { n: name } }) });
            return res.json();
          };
          let j = await ask("status { id name color type } members { nodes { id name displayName avatarUrl } }");
          if (j.errors) j = await ask("status { id name color type }");
          if (j.errors) j = await ask("state");
          const node = j.data?.projects?.nodes?.[0] ?? null;
          this.linProj[name] = { at: Date.now(), data: node, error: j.errors?.[0]?.message ?? null };
        } catch (e) { this.linProj[name] = { at: Date.now(), data: null, error: String(e?.message ?? e) }; }
        this.linProjBusy.delete(name);
        cx.notify();
      });
    }
    return have?.data ?? null;
  }

  // A project's Overview, laid out like Linear's: one full-height panel. The main column has the
  // project (its Linear icon, name and summary), its properties as pills, resources, the description
  // and the milestones; a sidebar beside it (its own scroll) folds into Properties (with the queen),
  // Milestones, Progress and Activity (the queen's moves). Linear's fields come from its API.
  overview(t, name, plan, state, cards, tabs = null) {
    const lp = this.linearProject(name) ?? {};
    const narrow = this.narrow();
    const mine = cards.filter((c) => c.project === name);
    const tint = BACKDROP_TINT[this.backdropOf(name)] ?? HIVE.honey;
    const li = this.linearIcon(name), lcolor = /^#[0-9a-f]{6}$/i.test(li?.color ?? lp.color ?? "") ? (li?.color ?? lp.color) : tint;
    const emoji = linearEmoji(li?.icon);
    const ms = (plan.milestones ?? []);
    const lms = new Map((lp.projectMilestones?.nodes ?? []).map((m) => [m.name, m]));
    const tickets = plan.tickets ?? [];
    const STARTED = new Set(["In Progress", "Code Review", "Ready for QA", "In QA", "Ready for Production", "in Release"]);
    const scope = tickets.length, completed = tickets.filter((x) => x.done).length, started = tickets.filter((x) => !x.done && STARTED.has(x.state)).length;
    // (Linear's milestone progress is a percentage already, 0–100: it read 2604% when multiplied again.)
    const pct = (m) => { const lp = lms.get(m.name)?.progress; return Math.round(Math.min(100, lp != null ? (lp > 1 ? lp : 100 * lp) : 100 * m.done / Math.max(1, m.total))); };
    const status = lp.status?.name ?? lp.state ?? (plan.phase === "done" ? "Completed" : "In Progress");
    // (Herdr's JS ignores toLocaleDateString's options: "Jan 6" / "Jan 6, 2027" are built here.)
    const fmt = (d, long) => { if (!d) return null; const x = new Date(`${d}T12:00:00`); const m = "Jan Feb Mar Apr May Jun Jul Aug Sep Oct Nov Dec".split(" ")[x.getMonth()]; return long ? `${m} ${x.getDate()}, ${x.getFullYear()}` : `${m} ${x.getDate()}`; };
    const waiting = mine.filter((c) => c.you || c.stuck).length + (plan.needs ? 1 : 0);
    const live = state !== "idle";
    const prioN = { Urgent: 1, High: 2, Medium: 3, Low: 4 }[lp.priorityLabel] ?? 0;
    const lead = lp.lead?.displayName ?? lp.lead?.name;
    const memberNodes = lp.members?.nodes ?? [];
    const members = memberNodes.map((m) => m.displayName ?? m.name);
    const docs = [["PRD", plan.docs?.prd], ["Tech plan", plan.docs?.tech], ["Breakdown", plan.docs?.breakdown], ["Linear", lp.url]].filter(([, u]) => u);

    // A Linear user's picture (their avatar), or their initials when they have none.
    const face = (u, size = 16) => { const f = this.linAvatar(u?.avatarUrl); return f ? image(f).size(size).flex_none().rounded_full() : initials(u?.displayName ?? u?.name, size); };
    const initials = (n, size = 16) => div().size(size).flex_none().rounded_full().bg(NEUTRAL[700]).flex().items_center().justify_center()
      .text_size(Math.round(size * 0.45)).font_bold().text_color(O.fg)
      .child(String(n ?? "").split(/[\s.@]+/).filter(Boolean).slice(0, 2).map((w) => w[0].toUpperCase()).join(""));
    const statusIcon = () => svg(`mods/pr-review/icons/${plan.phase === "done" ? "status-completed" : /backlog/i.test(status) ? "status-backlog" : "status-started"}.svg`).size(14).flex_none()
      .text_color(plan.phase === "done" ? O.ready : /backlog/i.test(status) ? "#f2994a" : HIVE.honey);
    const prioIcon = () => svg(`mods/pr-review/icons/priority-${prioN}.svg`).size(14).flex_none().text_color(prioN === 1 ? "#f2994a" : O.mutedFg);
    const diamond = (m, size = 14) => {
      const p = pct(m);
      return svg(`mods/pipeline-board/icons/${p >= 100 ? "milestone-done" : "milestone"}.svg`).size(size).flex_none()
        .text_color(p >= 100 ? O.ready : p > 0 ? HIVE.honey : O.passive);
    };
    // A property pill (main column) and a property row (sidebar): an icon, then the value.
    const pill = (id, icon, text) => h_flex().id(id).flex_none().h(28).px(8).gap(6).items_center().rounded(R.md).hover((st) => st.bg(O.hover))
      .child(icon).child(div().text_size(T.sm).text_color(O.fg).child(text));
    const prop = (label, value) => h_flex().min_h(30).gap(8).items_center()
      .child(div().w(84).flex_none().text_size(T.sm).text_color(O.mutedFg).child(label))
      .child(h_flex().flex_1().min_w(0).gap(6).items_center().text_size(T.sm).text_color(O.fg).child(value));
    // A folding sidebar section (Linear's: the title with a caret, open to start).
    this.ovFold ??= new Set();
    const section = (key, title, right, body) => {
      const shut = this.ovFold.has(key);
      return v_flex().w_full().px(20).py(16).gap(10)
        .child(h_flex().gap(6).items_center()
          .child(this.pageItem(`ovs-${key}`, (cx) => { if (shut) this.ovFold.delete(key); else this.ovFold.add(key); cx.notify(); },
            h_flex().id(`ovs-${key}`).gap(4).items_center().cursor_pointer().text_size(T.sm).font_medium().text_color(O.mutedFg).hover((st) => st.text_color(O.fg))
            .on_click((_e, cx) => { if (shut) this.ovFold.delete(key); else this.ovFold.add(key); cx.notify(); })
            .child(title)
            .child(svg(`mods/workspace-chrome/chevron-${shut ? "right" : "down"}.svg`).size(11).text_color(O.passive))))
          .child(div().flex_1()).when(Boolean(right), (el) => el.child(right)))
        .when(!shut, (el) => el.child(body));
    };

    // ── Editing (written to Linear) ──
    // Each property opens a menu under it (a Popover: anchored, on top, shut by a press outside).
    const meta = this.linearMeta();
    const save = (input, patch) => { this.ovEdit = null; this.editProject(name, input, patch); };
    // Linear's menu: a search field, then 32px rows (icon, name, a tick on the right for what's set),
    // people grouped: who's set, then the project's team, then everyone else.
    const q = (kind) => (this.ovSearch?.[kind]?.value?.() ?? "").trim().toLowerCase();
    // The open menu's rows join the keyboard walk (right after its trigger); Enter picks and goes back to the trigger.
    const item = (id, icon, text, on, pick) => (this.ovMenuKey ? ((key) => (el) => this.pageItem(id, (cx) => { pick(); this.pageCur = `ovt-${key}`; cx.notify(); }, el))(this.ovMenuKey) : (el) => el)(h_flex().id(id).h(32).px(8).gap(10).items_center().rounded(R.md).cursor_pointer().hover((st) => st.bg(O.hover))
      .on_click((_e, cx) => { pick(); cx.notify(); })
      .child(div().w(16).flex_none().flex().items_center().justify_center().child(icon ?? div()))
      .child(div().flex_1().min_w(0).truncate().text_size(T.sm).text_color(O.fg).child(text))
      .when(Boolean(on), (el) => el.child(svg("mods/pipeline-board/icons/check.svg").size(14).flex_none().text_color(O.mutedFg))));
    const group = (id, text) => div().id(id).h(28).px(8).flex().items_center().text_size(T.xs).font_medium().text_color(O.mutedFg).child(text);
    const STATUS_ICON = { backlog: "status-backlog", planned: "status-unstarted", started: "status-started", paused: "status-review", completed: "status-completed", canceled: "status-canceled" };
    const match = (kind, ...texts) => !q(kind) || texts.some((x) => String(x ?? "").toLowerCase().includes(q(kind)));
    const uname = (u) => u.displayName ?? u.name;
    // People for the lead / members menus: [header, users][], the set ones first.
    const peopleGroups = (kind, setIds) => {
      const team = new Set((lp.teams?.nodes ?? []).flatMap((tm) => meta?.teamMembers?.[tm.key] ?? []));
      const all = (meta?.users ?? []).filter((u) => match(kind, u.name, u.displayName));
      const set = all.filter((u) => setIds.includes(u.id));
      const mine = all.filter((u) => !setIds.includes(u.id) && team.has(u.id));
      const rest = all.filter((u) => !setIds.includes(u.id) && !team.has(u.id));
      return [[null, set], [team.size ? "Users from the project team" : null, mine], [team.size ? "Everyone else" : null, rest]].filter(([, l]) => l.length);
    };
    const menus = {
      status: () => (meta?.statuses ?? []).filter((st) => match("status", st.name)).map((st) => item(`ove-st-${st.id}`, svg(`mods/pr-review/icons/${STATUS_ICON[st.type] ?? "status-started"}.svg`).size(14).text_color(st.color ?? O.mutedFg),
        st.name, lp.status?.id === st.id, () => save({ statusId: st.id }, { status: st }))),
      priority: () => [[0, "No priority"], [1, "Urgent"], [2, "High"], [3, "Medium"], [4, "Low"]].filter(([, l]) => match("priority", l)).map(([n, l]) => item(`ove-pr-${n}`,
        svg(`mods/pr-review/icons/priority-${n}.svg`).size(14).text_color(n === 1 ? "#f2994a" : O.mutedFg), l, prioN === n, () => save({ priority: n }, { priorityLabel: l }))),
      lead: () => [
        ...(match("lead", "No lead") ? [item("ove-lead-none", svg("mods/pipeline-board/icons/person-dashed.svg").size(14).text_color(O.mutedFg), "No lead", !lp.lead, () => save({ leadId: null }, { lead: null }))] : []),
        ...peopleGroups("lead", lp.lead ? [lp.lead.id] : []).flatMap(([h, l], gi) => [...(h ? [group(`ove-lg-${gi}`, h)] : []),
          ...l.map((u) => item(`ove-lead-${u.id}`, face(u, 16), uname(u), lp.lead?.id === u.id, () => save({ leadId: u.id }, { lead: u })))])],
      members: () => peopleGroups("members", memberNodes.map((m) => m.id)).flatMap(([h, l], gi) => [...(h ? [group(`ove-mg-${gi}`, h)] : []),
        ...l.map((u) => {
          const on = memberNodes.some((m) => m.id === u.id);
          const next = on ? memberNodes.filter((m) => m.id !== u.id) : [...memberNodes, u];
          return item(`ove-mem-${u.id}`, face(u, 16), uname(u), on, () => { this.editProject(name, { memberIds: next.map((m) => m.id) }, { members: { nodes: next } }); });
        })]),
      start: () => [this.calendar("ovc-start", lp.startDate, (d) => save({ startDate: d }, { startDate: d }))],
      target: () => [this.calendar("ovc-target", lp.targetDate, (d) => save({ targetDate: d }, { targetDate: d }))],
    };
    // `trigger` opens the menu for `kind`; `key` keeps the main column's and the sidebar's apart.
    const editable = (key, kind, trigger) => {
      const search = this.ovSearch?.[kind];
      const open = this.ovEdit === key && Boolean(lp.id);
      // By keyboard: Enter on the property opens (or shuts) its menu; its rows follow it in the walk.
      trigger = this.pageItem(`ovt-${key}`, (cx) => { this.ovEdit = open ? null : key; cx.notify(); }, trigger);
      this.ovMenuKey = open ? key : null;
      const rows = menus[kind]();
      this.ovMenuKey = null;
      return Popover.new(`ovpop-${key}`).anchor("top_left")
        .open(open)
        .on_open_change((o, cx) => { this.ovEdit = o ? key : null; if (o && search) { search.set_value?.(""); search.focus?.(); } cx.notify(); })
        .trigger(trigger.cursor_pointer())
        .content(v_flex().id(`ovmenu-${key}`).w(kind === "start" || kind === "target" ? 252 : 252).mt(4)
          .rounded(R.card).bg(O.card).border(1).border_color(O.cardEdge).shadow_lg().overflow_hidden()
          .when(Boolean(search), (el) => el.child(div().flex_none().h(40).px(12).flex().items_center().border_b(1).border_color(O.border).child(Input.new(search).w_full())))
          .child(v_flex().id(`ovlist-${key}`).max_h(320).p(4).gap(0).overflow_y_scrollbar()
            .when(!meta && ["status", "lead", "members"].includes(kind), (el) => el.child(div().p(8).text_size(T.sm).text_color(O.mutedFg).child("Reading Linear…")))
            .children(rows)));
    };

    // ── Main column ──
    const badge = div().size(36).flex_none().rounded(R.md).bg(lcolor + "2d").flex().items_center().justify_center()
      .child(emoji ? div().text_size(20).child(emoji) : svg("mods/pr-review/icons/project.svg").size(20).text_color(lcolor));
    const head = v_flex().gap(10)
      .child(h_flex().gap(10).items_center().child(badge)
        .child(div().flex_1())
        .when(waiting > 0, (el) => el.child(this.pageItem("ov-wait", () => this.go(name, "needs"), h_flex().id("ov-wait").flex_none().h(26).px(10).gap(6).items_center().rounded_full().bg(O.needs).cursor_pointer()
          .on_click(() => this.go(name, "needs"))
          .child(div().text_size(T.sm).font_semibold().text_color("#ffffff").child(`${waiting} waiting on you →`))))))
      .child(div().text_size(24).font_semibold().text_color(O.fg).child(lp.name ?? name))
      .when(Boolean(lp.description), (el) => el.child(div().text_size(T.md).line_height(1.5).text_color(O.mutedFg).child(lp.description)))
      .child(h_flex().gap(2).flex_wrap()
        .child(editable("m-status", "status", pill("ovp-status", statusIcon(), status)))
        .child(editable("m-prio", "priority", pill("ovp-prio", prioIcon(), lp.priorityLabel || "No priority")))
        .child(editable("m-lead", "lead", pill("ovp-lead", lead ? face(lp.lead, 16) : initials("?", 16), lead ?? "Lead")))
        .child(editable("m-members", "members", pill("ovp-members", h_flex().children(memberNodes.slice(0, 3).map((m) => face(m, 16))), members.length ? `${members.length} member${members.length === 1 ? "" : "s"}` : "Members")))
        .child(editable("m-target", "target", pill("ovp-target", svg("mods/pipeline-board/icons/calendar.svg").size(14).text_color(O.mutedFg), fmt(lp.targetDate, true) ?? "Target date")))
        .children((lp.teams?.nodes ?? []).map((tm) => pill(`ovp-team-${tm.key}`, div().text_size(T.xs).font_bold().text_color(O.mutedFg).child(tm.key), tm.name))));
    const label = (text) => div().text_size(T.sm).font_medium().text_color(O.mutedFg).child(text);
    const resources = v_flex().gap(6).child(label("Resources"))
      .child(h_flex().gap(8).flex_wrap()
        .when(!docs.length, (el) => el.child(div().text_size(T.sm).text_color(O.passive).child("No documents yet")))
        .children(docs.map(([l, u]) => this.pageItem(`ovr-${l}`, () => setShared("pipeline.tabOp", { op: "open", view: { kind: "web", url: u, title: `${l} · ${name.split(":")[0]}`, n: Date.now() }, at: Date.now() }), h_flex().id(`ovr-${l}`).h(30).px(10).gap(8).items_center().rounded(R.md).border(1).border_color(O.border).cursor_pointer()
          // In a web tab in the right panel (its bar has Open in your browser).
          .hover((st) => st.bg(O.hover)).on_click(() => setShared("pipeline.tabOp", { op: "open", view: { kind: "web", url: u, title: `${l} · ${name.split(":")[0]}`, n: Date.now() }, at: Date.now() }))
          .child(svg(`mods/${l === "Linear" ? "pr-review/icons/linear" : "workspace-chrome/file-text"}.svg`).size(14).flex_none().text_color(O.mutedFg))
          .child(div().text_size(T.sm).text_color(O.fg).child(l))
          .child(div().text_size(T.xs).text_color(O.passive).child("↗"))))));
    const description = v_flex().gap(8).child(label("Description"))
      .when(!lp.content, (el) => el.child(div().text_size(T.base).text_color(O.passive).child(this.linProj?.[name]?.error ? `Couldn't read Linear: ${this.linProj[name].error}` : this.linProj?.[name] ? "No description in Linear." : "Reading Linear…")))
      .when(Boolean(lp.content), (el) => el.child(markdown(lp.content, "ovd")));
    const milestoneRow = (m, i) => v_flex().id(`ovm-${i}`).py(10).gap(4).when(i > 0, (el) => el.border_t(1).border_color(O.border))
      .child(h_flex().gap(10).items_center()
        .child(diamond(m))
        .child(div().flex_1().min_w(0).truncate().text_size(T.base).font_medium().text_color(O.fg).child(m.name))
        .when(Boolean(lms.get(m.name)?.targetDate), (el) => el.child(div().flex_none().text_size(T.sm).text_color(O.mutedFg).child(fmt(lms.get(m.name).targetDate))))
        .child(div().flex_none().text_size(T.sm).text_color(O.mutedFg).child(`${pct(m)}% of ${m.total}`)))
      .when(Boolean(lms.get(m.name)?.description), (el) => el.child(div().pl(24).text_size(T.sm).line_height(1.5).text_color(O.mutedFg).child(lms.get(m.name).description)));
    const milestones = v_flex().gap(4).child(label("Milestones"))
      .when(!ms.length, (el) => el.child(div().text_size(T.sm).text_color(O.passive).child("No milestones yet.")))
      .children(ms.map(milestoneRow));
    // The main column (built at the end, once Progress and Activity exist).
    const main = () => v_flex().id("ov-main").flex_1().min_w(0).min_h(0).overflow_y_scrollbar()
      .child(v_flex().w_full().max_w(760).mx_auto().px(narrow ? 16 : 40).py(28).gap(28)
        .when(plan.phase && !["building", "done"].includes(plan.phase), (el) => el.child(this.lifecycle(t, plan)))
        .child(head).child(resources).child(description).child(milestones));

    // ── Sidebar ──
    const queenRow = h_flex().flex_1().min_w(0).gap(6).items_center()
      .child(queenIcon(plan.queen, 18, state === "leading" ? "working" : "off"))
      .child(div().min_w(0).truncate().child(plan.queen ?? "No queen"))
      .child(div().text_size(T.xs).text_color(state === "leading" ? O.ready : O.passive).child(state === "leading" ? "Leading" : state === "paused" ? "Paused" : "Not running"))
      .child(div().flex_1())
      .child(ui.button("ovq-act", live ? "Chat" : "Start", { variant: live ? "ghost" : "secondary", size: "xs", onClick: () => (live
        ? this.openCenter({ key: `q-${projectSlug(name)}`, project: name, role: "queen", who: plan.queen, queen: plan.queen, addr: plan.lead })
        : this.startQueen(name)) }));
    const properties = section("props", "Properties", null, v_flex().gap(2)
      .child(prop("Status", editable("s-status", "status", h_flex().id("ovs-v-status").gap(6).items_center().px(4).rounded(R.sm).hover((st) => st.bg(O.hover)).child(statusIcon()).child(status))))
      .child(prop("Priority", editable("s-prio", "priority", h_flex().id("ovs-v-prio").gap(6).items_center().px(4).rounded(R.sm).hover((st) => st.bg(O.hover)).child(prioIcon()).child(lp.priorityLabel || "No priority"))))
      .child(prop("Lead", editable("s-lead", "lead", h_flex().id("ovs-v-lead").gap(6).items_center().px(4).rounded(R.sm).hover((st) => st.bg(O.hover))
        .when(Boolean(lead), (el) => el.child(face(lp.lead, 18)).child(lead)).when(!lead, (el) => el.text_color(O.passive).child("No lead")))))
      .child(prop("Members", editable("s-members", "members", h_flex().id("ovs-v-mem").min_w(0).gap(6).items_center().px(4).rounded(R.sm).hover((st) => st.bg(O.hover))
        .when(members.length > 0, (el) => el.child(h_flex().children(memberNodes.slice(0, 3).map((m) => face(m, 18)))).child(div().min_w(0).truncate().child(members.join(", "))))
        .when(!members.length, (el) => el.text_color(O.passive).child("None")))))
      .child(prop("Dates", h_flex().gap(4).items_center()
        .child(editable("s-start", "start", div().id("ovs-v-start").px(4).rounded(R.sm).hover((st) => st.bg(O.hover)).text_color(lp.startDate ? O.fg : O.passive).child(fmt(lp.startDate) ?? "Start")))
        .child(div().text_color(O.passive).child("→"))
        .child(editable("s-target", "target", div().id("ovs-v-target").px(4).rounded(R.sm).hover((st) => st.bg(O.hover)).text_color(lp.targetDate ? O.fg : O.passive).child(fmt(lp.targetDate, true) ?? "Target")))))
      .children((lp.teams?.nodes ?? []).slice(0, 1).map((tm) => prop("Teams", div().child(tm.name))))
      .child(prop("Queen", queenRow))
      // The pull queue's switch (pipe pull): on, the next ticket starts by itself when a build slot frees up.
      .when(plan.phase === "building", (el) => el.child(prop("Auto-pull", this.autoPullSwitch(name, plan)))
        .child(prop("Pull from", this.pullScope(name, plan)))));
    const num = (label, n, color) => v_flex().flex_1().gap(2)
      .child(h_flex().gap(6).items_center().child(div().size(8).rounded(2).bg(color)).child(div().text_size(T.sm).text_color(O.mutedFg).child(label)))
      .child(div().text_size(T.lg).font_semibold().text_color(O.fg).child(String(n)));
    const seg = (n, color) => div().h_full().bg(color).w(`${Math.max(0, Math.min(100, (100 * n) / Math.max(1, scope)))}%`);
    const sideMs = section("ms", "Milestones", null, v_flex().gap(4)
      .when(!ms.length, (el) => el.child(div().text_size(T.sm).text_color(O.passive).child("No milestones yet.")))
      .children(ms.map((m, i) => h_flex().id(`ovsm-${i}`).h(28).gap(8).items_center()
        .child(diamond(m, 13))
        .child(div().flex_1().min_w(0).truncate().text_size(T.sm).text_color(O.fg).child(m.name))
        .child(div().flex_none().font_family(MONO).text_size(T.xs).text_color(O.mutedFg).child(`${pct(m)}%`)))));
    const progress = section("prog", "Progress", null, v_flex().gap(12)
      .child(h_flex().gap(8).child(num("Scope", scope, O.passive)).child(num("Started", started, HIVE.honey)).child(num("Completed", completed, lcolor)))
      .child(h_flex().w_full().h(6).rounded_full().bg(NEUTRAL[700]).overflow_hidden().child(seg(completed, lcolor)).child(seg(started, HIVE.honey))));
    const log = [...(plan.log ?? [])].reverse().slice(0, 8);
    const activity = section("act", "Activity", null, v_flex().gap(10)
      .when(!log.length, (el) => el.child(div().text_size(T.sm).text_color(O.passive).child("Nothing yet.")))
      .children(log.map((x, i) => h_flex().id(`ova-${i}`).gap(8).items_start()
        .child(div().pt(1).flex_none().child(queenIcon(plan.queen, 14, "off")))
        .child(div().flex_1().min_w(0).text_size(T.sm).line_height(1.45).text_color(O.mutedFg)
          .child(`${twoLines(x.text ?? "", 110)} · ${ago(x.at)}`)))));
    // One bento box: its page tabs, then the column, and on the right lighter boxes of their own inside it
    // (Properties, Milestones, Progress, Activity), from the top, scrolling on their own.
    const inner = (id, body) => v_flex().id(id).w_full().flex_none().rounded(R.lg).bg(NEUTRAL[800]).border(1).border_color(O.cardEdge).overflow_hidden().child(body);
    const propsBox = v_flex().id("ov-props").justify_start().gap(8).p(12)
      .when(!narrow, (el) => el.w(324).flex_none().h_full().min_h(0).overflow_y_scrollbar())
      .child(inner("ovb-props", properties)).child(inner("ovb-ms", sideMs)).child(inner("ovb-prog", progress)).child(inner("ovb-act", activity));
    return div().flex_1().min_h(0).flex().flex_col().px(12).py(4)
      .child(v_flex().id("ov-panel").flex_1().min_h(0).w_full().rounded(R.box).bg(NEUTRAL[900] + "e6").border(1).border_color(O.cardEdge).overflow_hidden()
        .when(Boolean(tabs), (el) => el.child(tabs))
        .child((narrow ? v_flex().overflow_y_scrollbar() : h_flex()).id("ov-body").flex_1().min_h(0).w_full()
          .child(narrow ? propsBox : main()).child(narrow ? main() : propsBox)));
  }

  // A Linear picture, downloaded once into the mod's avatars folder (image() only reads the app's own
  // files); null until it's there.
  linAvatar(url) {
    if (!url) return null;
    const file = `lin-${url.split("/").filter(Boolean).slice(-2).join("-").replace(/[^\w.-]/g, "_")}.png`;
    this.linAv ??= {};
    if (this.linAv[file] === "ok") return `mods/pipeline-board/avatars/${file}`;
    if (!this.linAv[file] && this.renderCx) {
      this.linAv[file] = "busy";
      const path = `${home()}/.config/herdr-app/mods/pipeline-board/avatars/${file}`;
      this.renderCx.spawn(async (cx) => {
        const r = await exec("sh", ["-c", 'mkdir -p "$(dirname "$1")"; [ -s "$1" ] || curl -sSL --max-time 15 -o "$1" "$2"; [ -s "$1" ]', "sh", path, url]).catch(() => ({ code: 1 }));
        this.linAv[file] = r.code === 0 ? "ok" : "failed";
        cx.notify();
      });
    }
    return null;
  }

  // Linear's project statuses and its people, for the Overview's menus (read once every 30 minutes).
  linearMeta() {
    const have = this.linMeta;
    if ((!have || Date.now() - have.at > 1800000) && !this.linMetaBusy && this.renderCx) {
      this.linMetaBusy = true;
      this.renderCx.spawn(async (cx) => {
        try {
          if (!this.key) this.key = (await exec("security", ["find-generic-password", "-s", LINEAR_KEYCHAIN, "-w"])).stdout?.trim();
          const res = await fetch("https://api.linear.app/graphql", { method: "POST", headers: { "Content-Type": "application/json", Authorization: this.key },
            body: JSON.stringify({ query: "{ projectStatuses { nodes { id name color type position } } users(first: 200, filter: { active: { eq: true } }) { nodes { id name displayName avatarUrl isMe } } teams(first: 50) { nodes { key members(first: 200) { nodes { id } } } } }" }) });
          const j = await res.json();
          const users = (j.data?.users?.nodes ?? []).sort((a, b) => (b.isMe - a.isMe) || String(a.displayName ?? a.name).localeCompare(String(b.displayName ?? b.name)));
          const teamMembers = Object.fromEntries((j.data?.teams?.nodes ?? []).map((tm) => [tm.key, (tm.members?.nodes ?? []).map((m) => m.id)]));
          this.linMeta = { at: Date.now(), statuses: (j.data?.projectStatuses?.nodes ?? []).sort((a, b) => a.position - b.position), users, teamMembers };
        } catch { this.linMeta = { at: Date.now(), statuses: [], users: [] }; }
        this.linMetaBusy = false;
        cx.notify();
      });
    }
    return have ?? null;
  }

  // Change a project in Linear (projectUpdate): shown at once, read back from Linear after.
  editProject(name, input, patch) {
    const entry = this.linProj?.[name], id = entry?.data?.id;
    if (!id || !this.renderCx) return;
    entry.data = { ...entry.data, ...patch };
    this.renderCx.spawn(async (cx) => {
      try {
        const res = await fetch("https://api.linear.app/graphql", { method: "POST", headers: { "Content-Type": "application/json", Authorization: this.key },
          body: JSON.stringify({ query: "mutation($id: String!, $input: ProjectUpdateInput!) { projectUpdate(id: $id, input: $input) { success } }", variables: { id, input } }) });
        const j = await res.json();
        if (j.errors || !j.data?.projectUpdate?.success) notify({ title: "Linear didn't take it", body: j.errors?.[0]?.message ?? "projectUpdate failed", level: "error" });
      } catch (e) { notify({ title: "Couldn't reach Linear", body: String(e?.message ?? e), level: "error" }); }
      if (this.linProj?.[name]) this.linProj[name].at = 0; // read it again
      cx.notify();
    });
    this.renderCx.notify?.();
  }

  // A month to pick a date from: ‹ month › and its days; the picked one ringed, today in the accent. Clear at the foot.
  calendar(id, value, pick) {
    this.calMonth ??= {};
    const base = value ? new Date(`${value}T12:00:00`) : new Date();
    const cur = this.calMonth[id] ?? { y: base.getFullYear(), m: base.getMonth() };
    const first = new Date(cur.y, cur.m, 1), days = new Date(cur.y, cur.m + 1, 0).getDate();
    const pad = (n) => String(n).padStart(2, "0");
    const iso = (d) => `${cur.y}-${pad(cur.m + 1)}-${pad(d)}`;
    const today = (() => { const x = new Date(); return `${x.getFullYear()}-${pad(x.getMonth() + 1)}-${pad(x.getDate())}`; })();
    const move = (k) => (_e, cx) => { const d = new Date(cur.y, cur.m + k, 1); this.calMonth[id] = { y: d.getFullYear(), m: d.getMonth() }; cx.notify(); };
    const cells = [...Array(first.getDay()).fill(null), ...Array.from({ length: days }, (_, i) => i + 1)];
    const weeks = [];
    for (let i = 0; i < cells.length; i += 7) weeks.push(cells.slice(i, i + 7));
    const cell = (d) => {
      if (!d) return div().size(32);
      const on = value === iso(d), now = today === iso(d);
      return div().id(`${id}-d${d}`).size(32).flex().items_center().justify_center().rounded(R.md).cursor_pointer().text_size(T.sm)
        .text_color(on ? "#ffffff" : now ? O.working : O.fg).when(on, (el) => el.bg(O.working)).when(!on, (el) => el.hover((st) => st.bg(O.hover)))
        .on_click((_e, cx) => { pick(iso(d)); cx.notify(); }).child(String(d));
    };
    return v_flex().gap(4).p(2)
      .child(h_flex().h(30).items_center()
        .child(div().id(`${id}-prev`).size(28).flex().items_center().justify_center().rounded(R.md).cursor_pointer().hover((st) => st.bg(O.hover)).on_click(move(-1)).child("‹"))
        .child(div().flex_1().text_center().text_size(T.sm).font_semibold().text_color(O.fg).child(`${"January February March April May June July August September October November December".split(" ")[cur.m]} ${cur.y}`))
        .child(div().id(`${id}-next`).size(28).flex().items_center().justify_center().rounded(R.md).cursor_pointer().hover((st) => st.bg(O.hover)).on_click(move(1)).child("›")))
      .child(h_flex().children(["S", "M", "T", "W", "T", "F", "S"].map((w, i) => div().id(`${id}-w${i}`).size(32).flex().items_center().justify_center().text_size(T.xs).text_color(O.passive).child(w))))
      .children(weeks.map((w, i) => h_flex().id(`${id}-wk${i}`).children(w.map(cell))))
      .when(Boolean(value), (el) => el.child(div().id(`${id}-clear`).h(30).mt(2).flex().items_center().justify_center().rounded(R.md).cursor_pointer()
        .hover((st) => st.bg(O.hover)).text_size(T.sm).text_color(O.mutedFg).on_click((_e, cx) => { pick(null); cx.notify(); }).child("Clear date")));
  }

  // The queen in her own Herdr tab, as a chat: Miguel's claude-chat view on her session (bubbles, a
  // message box; her terminal keeps running underneath), with her panel split beside it. If her chat
  // tab is already open, switch to it. (Herdr's splits start even; drag the divider to make her wider.)
  openQueen(name, cx, lead = null, queen = null) {
    const plan = this.plans[name] ?? (lead ? { lead, queen } : null);
    if (!plan?.lead || this.queenState(plan) === "idle") return this.startQueen(name);
    // (Was a tab in the terminal dashboard with her panel beside it: now her chat in the right panel,
    // over her project's page.)
    const qa = this.queenAgent?.(name);
    if (this.hiveNames().includes(name) && this.scopeOf() !== name) this.go(name, "overview");
    return this.popChat(qa ?? { key: `queen-${name}`, addr: plan.lead, role: "queen", project: name, queen: plan.queen ?? queen, who: plan.queen ?? queen ?? "Queen" });
    showDash();
    const space = spaces().find((x) => x.active);
    const open = space?.tabs.find((tb) => tb.id === (shared("pipeline.queenChats") ?? {})[name]);
    if (open) return run("tab.select", { id: open.id });
    const title = `${plan.queen ?? queen ?? "Queen"} · ${name.split(":")[0]}`;
    this.queenTab = { name, title, before: new Set((space?.tabs ?? []).map((tb) => tb.id)), at: Date.now() };
    run("tab.new", { name: title, mod: "claude-chat", props: { terminal: plan.lead, skin: "hive" } });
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

  // The project's release plan (the queen's, pipe release-plan): waves in order, each with why, when,
  // the services in order, the gates, and every ticket at its live stage.
  // Releases going out now, one block per service: where the release is (a step track), its captain and what
  // it's doing, the release PR and its checks, the tickets in it, the latest notes, and the button that's yours.
  // (name: one project's, or null for every project; only: just that service's block, for the Releases place.)
  liveReleases(name, cards, only = null) {
    const REL = new Set(["ready", "preparing", "ship", "releasing"]);
    const mine = cards.filter((c) => (name == null || c.project === name) && c.tracked && (REL.has(c.phase) || c.stage === "monitoring" || c.stage === "escalated")
      && (only == null || (c.service ?? "Unknown service") === only));
    if (!mine.length) return null;
    const STEPS = [["ready", "Ready"], ["preparing", "Preparing"], ["pr", "Release PR"], ["ok", "Your OK"], ["out", "Going out"], ["watch", "Watching"]];
    const stepOf = (c) => c.stage === "monitoring" || c.stage === "escalated" ? "watch" : c.stage === "shipping" ? "out" : c.stage === "ready-to-ship" ? "ok"
      : c.phase === "preparing" ? ((c.prs ?? []).some((p) => p.base === "master" || (p.base === "main" && p.url.includes("infra-application"))) ? "pr" : "preparing") : "ready";
    const groups = new Map();
    for (const c of mine) { const k = c.service ?? "Unknown service"; groups.set(k, [...(groups.get(k) ?? []), c]); }
    // The release's steps: the captain's (pipe release-step), else worked out from its stage, so every release
    // reads the same way.
    const stepsOf = (cs) => {
      const set = cs.find((c) => releaseNow(c.raw?.release_steps))?.raw?.release_steps;
      if (set) return set;
      const c = cs.reduce((a, b) => (STEPS.findIndex(([k]) => k === stepOf(b)) > STEPS.findIndex(([k]) => k === stepOf(a)) ? b : a));
      const at = c.stage === "escalated" ? [7, "failed"] : c.stage === "monitoring" ? [7, "active"] : c.stage === "shipping" ? [6, "active"]
        : c.stage === "ready-to-ship" ? [2, "you"] : stepOf(c) === "pr" ? [4, "active"] : c.phase === "preparing" ? [1, "active"] : [0, "active"];
      return Object.fromEntries(RELEASE_STEPS.map((_, i) => [String(i), { state: i < at[0] ? "done" : i === at[0] ? at[1] : "pending" }]));
    };
    const block = ([svc, cs]) => {
      const steps = stepsOf(cs), now = releaseNow(steps);
      const lead = cs.find((c) => c.raw?.agents?.release) ?? cs[0];
      const capAddr = lead.raw?.agents?.release;
      const capUp = capAddr && lead.live?.has(capAddr);
      const capName = lead.raw?.robots?.release ?? "Captain";
      const ag = capUp ? agents().find((a) => a.address === capAddr) : null;
      const doing = String(ag?.title ?? "").replace(/^[^A-Za-z0-9]+/, "").trim();
      const version = [...new Set(cs.map((c) => c.raw?.version).filter(Boolean))][0];
      const shipper = cs.find((c) => c.stage === "ready-to-ship");
      const armedNow = shipper && Date.now() < (this.armed?.[shipper.id] ?? 0);
      const notes = cs.flatMap((c) => (c.raw?.history ?? []).filter((h) => h.note).map((h) => ({ ...h, id: c.id }))).sort((a, b) => String(b.at).localeCompare(String(a.at))).slice(0, 5);
      const cur = now ? steps[String(now.i)] ?? {} : {};
      // One status for the whole release.
      const [pill, pillCol] = now?.state === "you" ? ["Waiting on you", O.needs] : now?.state === "failed" ? ["Needs attention", O.failed]
        : now?.i === 7 ? [`Watching${cur.note ? ` · ${cur.note}` : ""}`, O.working] : now?.i === 8 ? ["Shipped", O.ready]
        : now?.i === 0 && !capUp ? ["Ready to start", O.mutedFg] : ["Going out", O.working];
      const openUrl = (u) => (/\/pull\/\d+/.test(u) ? this.openPrHere(lead, { url: u }) : open(u));
      const urlLabel = (u) => (/\/pull\/(\d+)/.test(u) ? `${u.match(/github\.com\/[^/]+\/([^/]+)/)?.[1] ?? "PR"} #${u.match(/\/pull\/(\d+)/)[1]}` : "Open");
      const section = (title, body) => v_flex().flex_1().min_w(0).gap(8).child(div().text_size(T.xs).font_semibold().text_color(O.mutedFg).child(title)).child(body);
      return v_flex().id(`lr-${svc}`).w_full().gap(18).p(20).rounded(R.lg).bg(O.page).border(1).border_color(O.cardEdge)
        // 1. Header: the service and version, what's in it; the status; the captain.
        .child(h_flex().gap(12).items_center()
          .child(v_flex().flex_1().min_w(0).gap(2)
            .child(h_flex().gap(8).items_end()
              .child(div().truncate().text_size(T.xl).font_semibold().text_color(O.fg).child(svc))
              .when(Boolean(version), (el) => el.child(div().pb(2).font_family(MONO).text_size(T.sm).text_color(O.mutedFg).child(`v${String(version).replace(/^v/, "")}`))))
            .child(div().text_size(T.sm).text_color(O.mutedFg).child(`${cs.length} ticket${cs.length === 1 ? "" : "s"}${cs[0]?.project ? ` · ${cs[0].project}` : ""}`)))
          .child(h_flex().flex_none().h(26).px(10).gap(6).items_center().rounded_full().bg(pillCol + "1f")
            .child(div().size(7).rounded_full().bg(pillCol)).child(div().text_size(T.sm).font_medium().text_color(pillCol).child(pill)))
          .child(div().id(`lr-cap-${svc}`).size(32).flex_none().rounded_full().border(1).border_color(capUp ? O.cardEdge : O.failed + "99").bg(capUp ? O.fg + "14" : O.failed + "26")
            .flex().items_center().justify_center().tooltip(capUp ? `${capName}, the release captain${doing ? `: ${doing}` : ""}` : "No captain running")
            .when(capUp, (el) => el.child(blob(capName, blobStatus({ running: true, waiting: false, stage: lead.stage }), 22)))))
        // 2. The steps: dots on a line (hover one for its state, link and time); the current one named under it.
        .child(v_flex().gap(8)
          .child(h_flex().items_center().children(RELEASE_STEPS.flatMap((name, i) => {
            const s = steps[String(i)] ?? { state: "pending" };
            const [col] = STEP_LOOK[s.state] ?? STEP_LOOK.pending;
            const isNow = now?.i === i;
            const tip = `${i}. ${name}: ${s.state === "you" ? "waiting on you" : s.state}${s.note ? ` · ${s.note}` : ""}${s.at ? ` · ${ago(s.at)} ago` : ""}`;
            return [...(i ? [div().flex_1().h(2).bg(s.state === "pending" ? O.border : O.ready + "88")] : []),
              div().id(`lrd-${svc}-${i}`).size(isNow ? 14 : 10).flex_none().rounded_full().tooltip(tip)
                .when(s.state === "pending", (el) => el.border(1).border_color(O.border))
                .when(s.state !== "pending", (el) => el.bg(col))
                .when(isNow, (el) => el.border(2).border_color(col + "66"))];
          })))
          .when(Boolean(now), (el) => el.child(h_flex().gap(8).items_center()
            .child(div().text_size(T.sm).font_semibold().text_color(O.fg).child(`Step ${now.i} of 8 · ${now.name}`))
            .when(Boolean(cur.note) && now.state !== "you", (e2) => e2.child(div().min_w(0).truncate().text_size(T.sm).text_color(O.mutedFg).child(cur.note)))
            .child(div().flex_1())
            .when(Boolean(cur.at), (e2) => e2.child(div().text_size(T.xs).text_color(O.passive).child(`${ago(cur.at)} ago`))))))
        // 3. What needs you, only when something does: the step, why, and the buttons for it.
        .when(now?.state === "you" || now?.state === "failed" || Boolean(shipper), (el) => {
          const col = now?.state === "failed" ? O.failed : O.needs;
          return el.child(h_flex().gap(14).items_center().p(14).rounded(R.md).bg(col + "14").border(1).border_color(col + "55")
            .child(v_flex().flex_1().min_w(0).gap(2)
              .child(div().text_size(T.base).font_semibold().text_color(O.fg).child(now?.state === "failed" ? `${now.name} failed` : shipper ? "Ready to release: your OK" : `Your turn: ${now.name}`))
              .when(Boolean(cur.note), (e2) => e2.child(div().text_size(T.sm).line_height(1.4).text_color(O.fg + "cc").child(cur.note))))
            .when(Boolean(cur.url), (e2) => e2.child(ui.button(`lr-open-${svc}`, urlLabel(cur.url), { variant: "secondary", size: "sm", onClick: () => openUrl(cur.url) })))
            .when(Boolean(shipper), (e2) => e2.child(this.button(null, `lr-ship-${svc}`, armedNow ? "Click again to release" : "Release", (cx) => this.ship(shipper, cx), null, armedNow ? "danger" : "primary"))));
        })
        // 4. In this release, and its activity (the captain's notes), side by side.
        .child(h_flex().gap(24).items_start()
          .child(section("IN THIS RELEASE", v_flex().gap(2).children(cs.map((c) => h_flex().id(`lr-t-${svc}-${c.id}`).gap(8).items_center().h(28).px(6).rounded(R.sm)
            .cursor_pointer().hover((h) => h.bg(O.hover)).on_click(() => this.openTicket(c))
            .child(statusPie(c.phase, 12))
            .child(div().flex_none().font_family(MONO).text_size(T.xs).text_color(O.mutedFg).child(c.id))
            .child(div().flex_1().min_w(0).truncate().text_size(T.sm).text_color(O.fg + "cc").child(c.title))))))
          .child(section("ACTIVITY", v_flex().gap(6)
            .children(notes.map((h, i) => h_flex().id(`lr-n-${svc}-${i}`).gap(8).items_start()
              .child(div().w(34).flex_none().font_family(MONO).text_size(T.xs).text_color(O.passive).child(ago(h.at)))
              .child(div().flex_1().min_w(0).text_size(T.xs).line_height(1.45).text_color(O.mutedFg).child(h.note))))
            .when(!notes.length, (e2) => e2.child(div().text_size(T.xs).text_color(O.passive).child("Nothing yet")))
            .child(h_flex().pt(4).gap(6)
              .when(Boolean(capUp), (e2) => e2.child(ui.button(`lr-chat-${svc}`, `Chat with ${capName}`, { variant: "ghost", size: "xs",
                onClick: () => this.popChat({ addr: capAddr, role: "release", who: capName, robot: capName, ticket: lead.id, project: lead.project }) })))
              .when(!capUp, (e2) => e2.child(ui.button(`lr-start-${svc}`, "Start release", { variant: "default", size: "xs", onClick: (cx) => { this.pipeError = null; this.release(svc, cs, cx); } })))))));
    };
    if (only != null) return v_flex().gap(12).children([...groups].map(block));
    return v_flex().gap(12)
      .child(div().text_size(T.xs).font_semibold().text_color(O.mutedFg).child("GOING OUT NOW"))
      .children([...groups].map(block));
  }

  // The Releases place's list (the nav): every release across projects, a row per service, grouped Waiting on
  // you / Going out / Ready to start / Shipped this week; a pick opens it on the page.
  releasesNav() {
    const cards = this.cards();
    const REL = new Set(["ready", "preparing", "ship", "releasing"]);
    const by = new Map();
    for (const c of cards) {
      if (!c.tracked) continue;
      const out = [...(c.raw?.history ?? [])].reverse().find((h) => h.stage === "released" || h.stage === "in-app-release")?.at;
      const live = REL.has(c.phase) || c.stage === "monitoring" || c.stage === "escalated";
      const recent = !live && out && Date.now() - new Date(out).getTime() < 7 * 864e5;
      if (!live && !recent) continue;
      const k = c.service ?? "Unknown service";
      if (!by.has(k)) by.set(k, { svc: k, cs: [], out: null });
      const g = by.get(k); g.cs.push(c); if (recent) g.out = out;
    }
    const rows = [...by.values()].map((g) => {
      const lead = g.cs.find((c) => c.raw?.release_steps) ?? g.cs.find((c) => c.raw?.agents?.release) ?? g.cs[0];
      const r = releaseNow(lead.raw?.release_steps);
      const live = g.cs.some((c) => REL.has(c.phase) || c.stage === "monitoring" || c.stage === "escalated");
      const you = r?.state === "you" || g.cs.some((c) => c.stage === "ready-to-ship");
      const group = you ? "you" : !live ? "done" : g.cs.every((c) => c.phase === "ready") && !lead.raw?.agents?.release ? "ready" : "out";
      const version = [...new Set(g.cs.map((c) => c.raw?.version).filter(Boolean))][0];
      const line = r ? `Step ${r.i} · ${r.name}` : group === "done" ? `Shipped ${ago(g.out)} ago` : group === "ready" ? `${g.cs.length} ready` : lead.label;
      return { ...g, group, version, line, you };
    });
    const sel = shared("pipeline.relSel");
    const row = (x) => navRow(`rel-${x.svc}`, { on: sel === x.svc, two: true, lead: statusPie(x.group === "done" ? "shipped" : x.group === "ready" ? "ready" : "releasing", 14),
        go: () => { setShared("pipeline.relSel", x.svc); setShared("pipeline.goScope", { scope: "all", page: "releases", at: Date.now() }); } })
      .on_click((_e, cx) => { setShared("pipeline.relSel", x.svc); setShared("pipeline.goScope", { scope: "all", page: "releases", at: Date.now() }); cx.notify(); })
      .child(v_flex().flex_1().min_w(0).gap(1)
        .child(h_flex().gap(6).items_center().min_w(0)
          .child(navTitle(x.svc, { on: sel === x.svc }))
          .when(Boolean(x.version), (el) => el.child(div().flex_none().font_family(MONO).text_size(T.xs).text_color(O.passive).child(`v${String(x.version).replace(/^v/, "")}`)))
          .when(x.you, (el) => el.child(ui.dot(O.needs, 7))))
        .child(div().truncate().text_size(T.xs).text_color(x.you ? O.needs : O.mutedFg).child(x.line)));
    const sections = [["you", "Waiting on you"], ["out", "Going out"], ["ready", "Ready to start"], ["done", "Shipped this week"]]
      .map(([k, l]) => [k, l, rows.filter((x) => x.group === k)]).filter(([, , xs]) => xs.length);
    return v_flex().id("rel-nav").size_full().min_h(0)
      .child(h_flex().flex_none().h(32).mx(10).mt(10).mb(4).pl(4).items_center().text_size(T.lg).font_semibold().text_color(O.fg).child("Releases"))
      .child(navList("rel-list")
        .when(!rows.length, (el) => el.child(navNote("Nothing going out.")))
        .children(sections.flatMap(([k, l, xs]) => [div().id(`relg-${k}`).px(10).pt(10).pb(4).text_size(T.xs).font_medium().text_color(O.mutedFg).child(l), ...xs.map(row)])));
  }

  // The Releases page: the picked release in full (or every live one).
  releasesView() {
    const cards = this.cards();
    const sel = shared("pipeline.relSel");
    const one = sel ? this.liveReleases(null, cards, sel) : null;
    const body = one ?? this.liveReleases(null, cards);
    return v_flex().flex_1().min_h(0).px(12).pt(4).pb(12)
      .child(v_flex().id("rel-page").flex_1().min_h(0).p(24).gap(16).items_center().rounded(R.box).bg(NEUTRAL[900] + "e6").border(1).border_color(O.cardEdge).overflow_y_scrollbar()
        .child(v_flex().w_full().max_w(860).gap(16).child(body ?? ui.emptyState("rel-none", "Nothing going out", "Releases show here once a ticket is ready for prod."))));
  }

  releasesPane(name, plan, cards) {
    const rp = plan?.release_plan;
    const live = this.liveReleases(name, cards);
    if (!rp?.waves?.length) return v_flex().flex_1().min_h(0).px(20).py(16).gap(14).overflow_y_scrollbar()
      .when(Boolean(live), (el) => el.child(live))
      .child(ui.emptyState("rp-none", "No release plan yet", `${plan?.queen ?? "The queen"} writes one once the project has tickets: which tickets ship together, in what order, and why.`));
    const st = this.stages.stages ?? {};
    const byId = new Map(cards.map((c) => [c.id, c]));
    const done = new Set((plan.tickets ?? []).filter((x) => x.done).map((x) => x.id));
    const titleOf = (id) => byId.get(id)?.title ?? (plan.tickets ?? []).find((x) => x.id === id)?.title ?? "";
    const phaseOf = (id) => (done.has(id) ? "shipped" : byId.get(id)?.phase ?? "todo");
    const BETA = new Set(["beta", "ready", "preparing", "ship", "releasing", "shipped"]);
    const status = (w) => {
      const ids = w.tickets.map((x) => x.ticket);
      const ph = ids.map(phaseOf);
      if (ph.every((p) => p === "shipped")) return ["shipped", "success"];
      if (ph.some((p) => ["preparing", "ship", "releasing", "shipped"].includes(p))) return ["shipping", "info"];
      if (ph.every((p) => BETA.has(p))) return ["ready to ship", "success"];
      return [`waiting on ${ids.filter((i, k) => !BETA.has(ph[k])).length}`, "outline"];
    };
    const wave = (w, i) => {
      const [label, tone] = status(w);
      const ids = w.tickets.map((x) => x.ticket);
      const inBeta = ids.filter((id) => BETA.has(phaseOf(id))).length;
      return ui.card(`rp-w-${i}`).p(16).gap(10)
        .child(h_flex().gap(10).items_center()
          .child(div().size(26).flex_none().rounded_full().bg(O.muted).flex().items_center().justify_center().text_size(T.sm).font_semibold().child(String(i + 1)))
          .child(div().flex_1().min_w(0).text_size(T.md).font_semibold().child(w.name.replace(/^Wave \d+:\s*/, "")))
          .child(ui.badge(label, tone)))
        .child(ui.progress(`rp-p-${i}`, 100 * inBeta / Math.max(1, ids.length), { color: label === "shipped" ? O.ready : COLUMN_COLOR.beta, h: 4 }))
        .when(Boolean(w.why), (el) => el.child(div().text_size(T.base).line_height(1.5).child(w.why)))
        .when(Boolean(w.when || w.after), (el) => el.child(div().text_size(T.sm).text_color(O.mutedFg).child(`When: ${[w.when, w.after ? `after ${w.after}` : null].filter(Boolean).join(" · ")}`)))
        .child(v_flex().gap(2).children(w.tickets.map((x, k) => {
          const c = byId.get(x.ticket), ph = phaseOf(x.ticket);
          return h_flex().id(`rp-t-${i}-${k}`).gap(10).items_center().h(32).px(6).rounded(R.sm).cursor_pointer().hover((h) => h.bg(O.hover))
            .when(k > 0, (el) => el.border_t(1).border_color(O.border))
            .on_click(() => this.openTicket(c ?? { id: x.ticket, title: titleOf(x.ticket), phase: ph, prs: [], tracked: false }))
            .child(statusPie(ph, 12))
            .child(div().w(80).flex_none().font_family(MONO).text_size(T.xs).text_color(O.mutedFg).child(x.ticket))
            .child(div().flex_1().min_w(0).truncate().text_size(T.base).child(titleOf(x.ticket)))
            .when(Boolean(x.service) && !this.narrow(), (el) => el.child(div().flex_none().font_family(MONO).text_size(T.xs).text_color(O.passive).child(x.service)))
            .child(div().w(this.narrow() ? 90 : 150).flex_none().truncate().text_size(T.sm).text_color(COLUMN_COLOR[ph] ?? O.mutedFg)
              .child(ph === "shipped" ? "Shipped" : c ? c.label : "Not started"));
        })))
        .when((w.order ?? []).length > 0, (el) => el.child(h_flex().gap(6).items_center().flex_wrap()
          .child(div().text_size(T.xs).text_color(O.mutedFg).child("Order"))
          .children(w.order.flatMap((svc, k) => [...(k ? [div().text_size(T.xs).text_color(O.passive).child("→")] : []),
            div().px(6).h(20).rounded(R.sm).bg(O.muted).flex().items_center().font_family(MONO).text_size(T.xs).child(svc)]))))
        .when((w.gates ?? []).length > 0, (el) => el.child(v_flex().gap(2).child(ui.label("BEFORE IT SHIPS"))
          .children(w.gates.map((g) => div().text_size(T.sm).text_color(O.mutedFg).child(`• ${g}`)))))
        .when((w.risks ?? []).length > 0, (el) => el.child(v_flex().gap(2).child(ui.label("RISKS"))
          .children(w.risks.map((g) => div().text_size(T.sm).text_color(O.review).child(`• ${g}`)))));
    };
    const missing = (plan.tickets ?? []).filter((x) => !x.done && !rp.waves.some((w) => w.tickets.some((y) => y.ticket === x.id))).map((x) => x.id);
    return v_flex().flex_1().min_h(0).px(20).py(16).gap(14).overflow_y_scrollbar()
      .when(Boolean(live), (el) => el.child(live))
      .child(ui.card("rp-head").p(16).gap(8)
        .child(h_flex().gap(8).items_center()
          .child(ui.cardTitle(`Release plan v${rp.version ?? 1}`))
          .child(ui.badge(rp.approved ? "approved" : "waiting for your approval", rp.approved ? "success" : "warning"))
          .child(div().flex_1())
          .child(div().text_size(T.xs).text_color(O.passive).child(rp.updated ? `by ${plan.queen ?? "the queen"} · ${ago(rp.updated)} ago` : "")))
        .when(Boolean(rp.summary), (el) => el.child(div().max_w(900).text_size(T.base).line_height(1.55).child(rp.summary)))
        .when(missing.length > 0, (el) => el.child(div().text_size(T.sm).text_color(O.review).child(`Not in any wave yet: ${missing.join(", ")}`))))
      .children(rp.waves.map(wave))
      .when(Boolean(rp.notes), (el) => el.child(ui.card("rp-notes").p(14).gap(6).child(ui.label("NOTES")).child(ui.cardDescription(rp.notes))));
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
        const r = await exec(GH, ["search", "prs", id, "--match", "title", "--owner", "ChalkboardHQ", "--owner", "cb-libs", "--json", "url,title", "--limit", "20"], { timeout: 30000 });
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
    // A PR opened in this project: shown right here, on its PRs page (Hive's PR view), with a way back.
    const sel = (this.projPrSel ??= {})[name];
    if (sel) {
      const r = rows.find((x) => x.pr.url === sel), m = /github\.com\/([^/]+\/[^/]+)\/pull\/(\d+)/i.exec(sel);
      // (The page's breadcrumb, over it, goes back: projectView.)
      return v_flex().flex_1().min_h(0)
        .child(prPanel(this, cx, { url: sel, repo: m?.[1], number: Number(m?.[2]), title: r?.gh?.title ?? r?.c?.title }));
    }
    const stale = rows.filter((r) => !r.gh || Date.now() - r.gh.at > 600000).map((r) => r.pr.url);
    if (stale.length && !this.prLoading && cx) this.loadPrs(stale, cx);
    if (cx) this.findPrs(name, cards, cx);
    const order = { OPEN: 0, DRAFT: 1, MERGED: 2, CLOSED: 3 };
    const state = (r) => (r.gh?.isDraft && r.gh.state === "OPEN" ? "DRAFT" : r.gh?.state);
    rows.sort((a, b) => (order[state(a)] ?? 0) - (order[state(b)] ?? 0) || a.c.id.localeCompare(b.c.id, undefined, { numeric: true }));
    // Laid out like the board's List: a header per state (merged and closed folded to start), then a
    // row per PR: its icon, ticket, title, where it goes, its size, the review and the checks.
    const LOOK = { OPEN: ["Open", "#22c55e"], DRAFT: ["Draft", "#8a8f98"], MERGED: ["Merged", "#a78bfa"], CLOSED: ["Closed", "#8a8f98"] };
    const checks = (g) => {
      const runs = g?.statusCheckRollup ?? [];
      if (!runs.length) return null;
      const bad = runs.filter((x) => ["FAILURE", "ERROR", "TIMED_OUT", "CANCELLED"].includes(x.conclusion ?? x.state)).length;
      const wait = runs.filter((x) => !(x.conclusion ?? x.state) || ["PENDING", "IN_PROGRESS", "QUEUED"].includes(x.status ?? x.state)).length;
      return bad ? ["x", O.failed, "Checks failing"] : wait ? ["clock", O.mutedFg, "Checks running"] : ["check", O.ready, "Checks pass"];
    };
    const review = { APPROVED: ["Approved", O.ready], CHANGES_REQUESTED: ["Changes asked", O.needs], REVIEW_REQUIRED: ["Review needed", O.mutedFg] };
    const narrow = this.narrow();
    this.prShut ??= new Set(["MERGED", "CLOSED"]);
    const head = (k, n) => {
      const shut = this.prShut.has(k), [label, color] = LOOK[k];
      const flip = (cx) => { if (shut) this.prShut.delete(k); else this.prShut.add(k); cx.notify(); };
      return this.pageItem(`prg-${k}`, flip, h_flex().id(`prg-${k}`).h(36).px(12).gap(10).items_center().cursor_pointer().rounded(R.md)
        .bg(color + "14").hover((st) => st.bg(color + "24")).on_click((_e, cx) => flip(cx))
        .child(div().text_size(T.xs).text_color(O.mutedFg).w(10).child(shut ? "▸" : "▾"))
        .child(svg(`mods/pr-review/icons/${k === "CLOSED" ? "pr-closed" : "pr"}.svg`).size(14).text_color(color))
        .child(div().text_size(T.base).font_semibold().child(label))
        .child(div().font_family(MONO).text_size(T.sm).text_color(O.passive).child(String(n))));
    };
    const row = ({ c, pr, gh }, i) => {
      const k = state({ gh }) ?? "OPEN", color = LOOK[k]?.[1] ?? O.mutedFg, ck = gh?.state === "OPEN" ? checks(gh) : null;
      const rv = gh?.state === "OPEN" ? review[gh.reviewDecision] : null;
      const repo = pr.url.split("/")[4];
      return this.pageItem(`pr-${i}`, () => this.openPr(c, pr), h_flex().id(`pr-${i}`).h(44).px(12).gap(10).items_center().rounded(R.md).cursor_pointer()
        .hover((st) => st.bg(O.hover)).on_hover((h) => { if (h) prefetchPr(this, pr); }).on_click(() => this.openPr(c, pr))
        .child(svg(`mods/pr-review/icons/${k === "CLOSED" ? "pr-closed" : "pr"}.svg`).size(14).flex_none().text_color(color))
        .child(div().w(76).flex_none().font_family(MONO).text_size(T.sm).text_color(O.mutedFg).child(c.id))
        .child(div().flex_1().min_w(0).truncate().text_size(T.base).child(gh?.title ?? c.title))
        .when(!narrow, (el) => el.child(div().flex_none().font_family(MONO).text_size(T.xs).text_color(O.passive)
          .child(`${repo}${prLabel(pr.url).startsWith("#") ? "" : " "}${prLabel(pr.url)}${gh?.baseRefName ? ` → ${gh.baseRefName}` : ""}`)))
        .when(!narrow && Boolean(gh), (el) => el.child(h_flex().flex_none().gap(5).font_family(MONO).text_size(T.xs)
          .child(div().text_color("#22c55e").child(`+${gh.additions}`)).child(div().text_color(O.failed).child(`−${gh.deletions}`))))
        .when(Boolean(rv) && !narrow, (el) => el.child(div().flex_none().h(22).px(8).flex().items_center().rounded_full().border(1).border_color(O.border)
          .text_size(T.xs).text_color(rv[1]).child(rv[0])))
        .child(div().w(16).flex_none().flex().items_center().justify_center()
          .when(Boolean(ck), (el) => el.tooltip(ck[2]).child(svg(`mods/workspace-chrome/${ck[0]}.svg`).size(14).text_color(ck[1])))));
    };
    const groups = ["OPEN", "DRAFT", "MERGED", "CLOSED"].map((k) => [k, rows.filter((r) => (state(r) ?? "OPEN") === k)]).filter(([, l]) => l.length);
    const busy = this.prFinding ? "Searching GitHub for tickets without PRs…" : this.prLoading ? "Checking GitHub…" : null;
    let n = 0;
    return v_flex().id("pprs").flex_1().min_h(0).px(narrow ? 10 : 14).py(10).gap(2).overflow_y_scrollbar()
      .when(Boolean(busy), (el) => el.child(div().px(12).pb(6).text_size(T.xs).text_color(O.passive).child(busy)))
      .when(!rows.length, (el) => el.child(div().p(12).text_size(T.base).text_color(O.mutedFg).child("No PRs yet. They show here once a bot opens one.")))
      .children(groups.flatMap(([k, l]) => [head(k, l.length), ...(this.prShut.has(k) ? [] : l.map((r) => row(r, n++)))]));
  }

  loadPrs(urls, cx) {
    this.prLoading = true;
    this.prState ??= {};
    // (Reviews with their commit, pending requests, the head and mergeability: the Waiting on review card.)
    const fields = "state,isDraft,title,reviewDecision,statusCheckRollup,additions,deletions,baseRefName,mergedAt,reviews,reviewRequests,headRefOid,mergeable";
    cx.spawn(async (cx) => {
      for (let i = 0; i < urls.length; i += 4) {
        await Promise.all(urls.slice(i, i + 4).map(async (url) => {
          const r = await exec(GH, ["pr", "view", url, "--json", fields], { timeout: 30000 });
          try { this.prState[url] = { ...JSON.parse(r.stdout), at: Date.now() }; }
          catch { this.prState[url] = { state: null, title: null, at: Date.now(), error: (r.stderr || "").trim() }; }
        }));
      }
      this.prLoading = false;
      cx.notify();
    });
  }

  // A PR link opened while you're in a project (from its ticket page, a chat…): if the PR is one of
  // that project's, it opens on the project's PRs page, not in the right panel. True when it did.
  projectPr(view) {
    const url = view?.kind === "pr" ? view.url : view?.kind === "web" ? view.url : null;
    const m = url && /^https?:\/\/github\.com\/([^/]+\/[^/]+)\/pull\/(\d+)/i.exec(url);
    const name = this.scopeOf();
    if (!m || !name || !this.hiveNames().includes(name)) return false;
    const clean = `https://github.com/${m[1]}/pull/${m[2]}`;
    const hit = this.prsOf(name, this.cards()).find((r) => r.pr.url.replace(/\/+$/, "") === clean);
    if (!hit) return false;
    (this.projPrSel ??= {})[name] = hit.pr.url;
    this.go(name, "prs");
    return true;
  }

  // A PR from the project's PRs page: opens right there, on that page (Hive's PR view).
  // A PR from a card, inside the app: on its project's PRs page (picked there), else in the right panel.
  openPrHere(c, pr) {
    const m = /github\.com\/([^/]+\/[^/]+)\/pull\/(\d+)/.exec(pr.url ?? "");
    if (c.project && this.hiveNames().includes(c.project)) {
      this.openPr(c, pr);
      setShared("pipeline.goScope", { scope: c.project, page: "prs", at: Date.now() });
    } else {
      setShared("pipeline.sideOp", { op: "open", side: "right", view: { kind: "pr", url: pr.url, repo: m?.[1], number: m ? Number(m[2]) : null, title: c.title }, at: Date.now() });
    }
  }

  openPr(c, pr) {
    const name = c.project ?? this.scopeOf();
    (this.projPrSel ??= {})[name] = pr.url;
    this.renderCx?.notify?.();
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
    if (this.sortBy === "priority") return this.byPriority(list);
    if (this.sortBy !== "milestone") return list;
    const rank = (c) => { const m = /^M(\d+)\b/.exec(c.milestone ?? ""); return m ? Number(m[1]) : c.milestone ? 900 : 999; };
    return [...list].sort((a, b) => rank(a) - rank(b) || (a.project ?? "~").localeCompare(b.project ?? "~") || a.id.localeCompare(b.id, undefined, { numeric: true }));
  }

  // Highest priority first (pipe priority: what it unblocks, then milestone, Linear, how close to done);
  // what waits on Dylan stays on top, and tickets with no rank (untracked, done) go last.
  byPriority(list) {
    const r = (c) => this.prio?.[c.id]?.rank ?? 9999;
    return [...list].sort((a, b) => (b.you - a.you) || r(a) - r(b) || String(b.since).localeCompare(String(a.since)));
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
  // Only the main board does this (every other copy of the mod would send its own check-in), and when
  // each queen was last woken, and on what, is kept in storage, so a reload doesn't wake her again.
  wakeQueens() {
    if (props()?.part !== "main") return;
    const status = new Map([...terminals().map((k) => [k.address, k.status]), ...agents().map((a) => [a.address, a.status])]);
    const live = liveBots();
    if (!this.woke) {
      try { const w = JSON.parse(localStorage.getItem("queenWoke") || "{}"); this.woke = w.at ?? {}; this.wokePrint = w.print ?? {}; } catch { this.woke = {}; }
    }
    const archived = new Set(this.removedNames());
    for (const plan of Object.values(this.plans)) {
      const lead = plan?.lead;
      if (!lead || archived.has(plan.project) || !live.has(lead) || ["working", "blocked"].includes(status.get(lead))) continue;
      if (Date.now() - (this.woke[lead] ?? 0) < QUEEN_TICK_MS) continue;
      // Only when something in her project moved since her last round (a ticket's stage, a question,
      // a PR, a bot coming or going), or once an hour to catch what the ledger can't see. Otherwise
      // she'd answer "nothing has changed" every 10 minutes.
      const ids = new Set((plan.tickets ?? []).map((x) => x.id));
      const print = JSON.stringify([
        (plan.tickets ?? []).map((x) => [x.id, x.state, x.done, (x.blockedBy ?? []).length]),
        this.tickets.filter((t) => ids.has(t.id)).map((t) => [t.id, t.stage, Boolean(t.needs), (t.prs ?? []).length, Object.values(t.agents ?? {}).filter((a) => live.has(a)).length]),
        plan.needs?.text ?? null, plan.phase,
      ]);
      const quietFor = Date.now() - (this.woke[lead] ?? 0);
      if (print === this.wokePrint?.[lead] && quietFor < 60 * 60 * 1000) continue;
      this.wokePrint = { ...(this.wokePrint ?? {}), [lead]: print };
      this.woke[lead] = Date.now();
      try { localStorage.setItem("queenWoke", JSON.stringify({ at: this.woke, print: this.wokePrint })); } catch {}
      sendBot(lead, "Board check-in: run your round.");
    }
  }

  // Projects with Linear tickets of Dylan's, then hives still being planned (no tickets yet).
  hiveNames() {
    const gone = new Set(this.removedNames());
    const linear = projectsOf(this.linear?.issues).filter((n) => !gone.has(n));
    const planned = (this.hives ?? []).filter((h) => h.phase && h.phase !== "done" && !h.removed && !linear.includes(h.linear ?? h.project)).map((h) => h.project);
    return [...linear, ...planned.filter((n) => !linear.includes(n))];
  }

  // Projects taken off the board (`pipe hive remove`), by their own and their Linear names.
  removedNames() {
    return (this.hives ?? []).filter((h) => h.removed).flatMap((h) => [h.project, h.linear].filter(Boolean));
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

  back() {
    const modals = shared("pipeline.modals") ?? [];
    if (modals.length) {
      setShared("pipeline.modals", modals.slice(0, -1));
      try { closeOverlay(modals[modals.length - 1]); } catch {}
      return;
    }
    // Back is one history (the top bar's ‹ ›, ⌘[ and the mouse's back button agree): the spots you've
    // been, in order. It no longer shuts the right panel (] or its own button does that). Nowhere further
    // back while a session fills the view: back to the page under it.
    const h = navHist();
    if (h.list[h.i - 1]) return navGo(-1);
    if (["dash", "agent"].includes(findNode(herdrLayout(), STACK)?.active)) showBoard();
  }
  forward() { navGo(1); }

  // A pane's own view (not shared): the page `page` of board `scope`, as go() would show it.
  showPane(scope, page) {
    this.paneScope = scope;
    this.projTab ??= {};
    if (page === "needs") this.tab = "inbox";
    else if (scope !== "all" && scope !== "unsorted") { this.projTab[scope] = page; this.tab = scope; }
    else if (page === "board") this.tab = scope === "unsorted" ? "unsorted" : "board";
    else this.tab = page;
  }

  pickTab(id, { back = false } = {}) {
    if (props()?.part === "pane") { this.tab = id; return; }
    if (id !== this.tab) this.asOpen = null;
    this.tab = id;
    try { localStorage.setItem("tab", id); } catch {}
    setShared("pipeline.view", id);
    showBoard();
    if (!props()?.part || props().part === "main") this.ensureQueen(id);
  }

  queenState(plan) {
    const live = liveBots();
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
    // A queen who ran before: reopen her own session (pipe revive-queen falls back to a fresh one).
    if (this.plans[name]?.lead) {
      exec(PIPE, ["revive-queen", name]).then((r) => { if (r.code !== 0) { this.queenStarted.delete(name); this.planErrors[name] = `Queen didn't reopen: ${(r.stderr || r.stdout).trim().split("\n")[0]}`; } });
      return;
    }
    const shell = ["zsh", "-lic", 'exec "$@"', "zsh"];
    exec(HC, ["run", "--bg", "--json", "--outlive-parent", "--name", `queen-${projectSlug(name)}`.slice(0, 32).replace(/-+$/, ""), "--cwd", WORK, ...shell, ...BOT, `/project-lead "${name}"`])
      .then((r) => { if (r.code !== 0) { this.queenStarted.delete(name); this.planErrors[name] = `Queen didn't start: ${(r.stderr || r.stdout || "hc run failed").trim().split("\n")[0]}`; } });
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

  // One hive, big, with the queen's panel beside it.
  // The project's dependency graph, with the Open work / Include shipped switch and a legend.
  graphPane(t, name, cards) {
    const plan = name ? this.plans[name] : null;
    const cells = name ? this.projectCells(name, cards) : this.unsortedCells(cards);
    const key = name ?? "unsorted";
    const withDone = Boolean(this.showDone?.[key]);
    // The bar's milestone filter applies here too (blockers outside it just aren't drawn).
    const shown = (name ? this.projectCells(name, cards, withDone) : cells)?.filter((c) => this.msMatch(c)) ?? null;
    // Drawn like Kanban: on the board's backdrop, each milestone a list panel, the toolbar a small pill;
    // clear of the bottom bars.
    return v_flex().id(`graph-page-${projectSlug(key)}`).flex_1().min_w(0).min_h(0).gap(12).px(this.narrow() ? 10 : 20).pt(12).pb(132).overflow_y_scrollbar()
      .child(h_flex().self_start().max_w_full().gap(10).items_center().flex_wrap().px(10).py(6).rounded(R.lg).bg(NEUTRAL[950]).shadow_sm()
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
    parts.push(ui.card("queen-card", { wash: HIVE.honey }).p(16).gap(10)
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
        .when(state === "paused", (el) => el.child(ui.button("q-resume", "Resume", { variant: "outline", onClick: (cx) => this.setPaused(name, false, cx) }))))
      // The pull queue: on, the next ticket starts by itself whenever a build slot frees up (pipe pull).
      .when(plan?.phase === "building", (el) => el.child(this.autoPullRow(name, plan))));
    // What auto-pull starts next, in order; "Not yet" keeps one back until you allow it.
    if (plan?.phase === "building" && ((plan.queue ?? []).length || (plan.holds ?? []).length)) parts.push(sec("q-queue", plan.auto_pull ? "UP NEXT" : "UP NEXT (WHEN AUTO-PULL IS ON)", v_flex().gap(2)
      .children((plan.queue ?? []).slice(0, 5).map((id, i) => {
        const x = (plan.tickets ?? []).find((y) => y.id === id);
        return h_flex().id(`qq-${id}`).h(30).gap(8).items_center()
          .child(div().w(18).flex_none().font_family(MONO).text_size(T.xs).text_color(O.passive).child(`${i + 1}`))
          .child(div().w(76).flex_none().font_family(MONO).text_size(T.xs).text_color(O.mutedFg).child(id))
          .child(div().flex_1().min_w(0).truncate().text_size(T.sm).text_color(O.fg).child(x?.title ?? ""))
          .when(i > 0, (el) => el.child(ui.button(`qq-first-${id}`, "Move to front", { variant: "ghost", size: "xs", onClick: (cx) => this.pullFirst(name, id, cx) })))
          .child(ui.button(`qq-hold-${id}`, "Not yet", { variant: "ghost", size: "xs", onClick: (cx) => this.holdTicket(name, id, true, cx) }));
      }))
      .children((plan.holds ?? []).map((id) => h_flex().id(`qh-${id}`).h(30).gap(8).items_center()
        .child(div().w(18).flex_none().text_size(T.xs).text_color(O.passive).child("–"))
        .child(div().w(76).flex_none().font_family(MONO).text_size(T.xs).text_color(O.passive).child(id))
        .child(div().flex_1().min_w(0).truncate().text_size(T.sm).text_color(O.passive).child("Held back"))
        .child(ui.button(`qh-allow-${id}`, "Allow", { variant: "ghost", size: "xs", onClick: (cx) => this.holdTicket(name, id, false, cx) }))))));
    if (plan?.next && !plan?.auto_pull) parts.push(sec("q-next", "NEXT UP", v_flex().gap(4)
      .child(div().text_size(T.base).line_height(1.4).child(`${plan.next.id} ${plan.next.title}`))
      .when(plan.next.unblocks.length > 0, (el) => el.child(h_flex().gap(4).flex_wrap().child(div().text_size(T.sm).text_color(O.mutedFg).child("unblocks"))
        .children(plan.next.unblocks.map((u) => ui.badge(u, "outline")))))));
    if ((plan?.stuck ?? []).length) parts.push(sec("q-stuck", "STUCK", v_flex().gap(4)
      .children(plan.stuck.map((x) => h_flex().id(`st-${x.id}`).gap(6).items_center().text_size(T.sm)
        .child(ui.badge(`${x.days}d`, "needs")).child(div().font_family(MONO).text_size(T.xs).child(x.id)).child(div().truncate().text_color(O.mutedFg).child(x.stage))))));
    parts.push(this.researchCard(name, plan));
    parts.push(sec("q-log", "WHAT SHE'S DONE", v_flex().gap(8)
      .children([...(plan?.log ?? [])].reverse().slice(0, 12).map((x, i) => h_flex().id(`log-${i}`).gap(8).items_start().text_size(T.sm)
        .child(div().flex_1().min_w(0).line_height(1.45).child(x.text)).child(div().flex_none().font_family(MONO).text_size(T.xs).text_color(O.passive).child(ago(x.at)))))
      .when(!(plan?.log ?? []).length, (el) => el.child(div().text_size(T.sm).text_color(O.passive).child("Nothing yet.")))));
    return parts;
  }

  // The scouts' questions for this project, newest first: who's looking, or the answer with its
  // sources. Dylan can send one himself (pipe scout). Answers also land in the project's memory.
  researchCard(name, plan) {
    const ask = this.scoutAsk;
    const list = [...(plan?.research ?? [])].reverse().slice(0, 8);
    const open = this.researchOpen ??= {};
    const send = (cx) => {
      const q = ask.value().trim();
      if (!q) return;
      ask.set_value?.("");
      this.scoutNote = `Sending a scout…`;
      cx.notify();
      cx.spawn(async (cx) => {
        const r = await exec(PIPE, ["scout", name, q, "--why", "Dylan asked from the board"]).catch((e) => ({ code: 1, stderr: String(e) }));
        let d = {};
        try { d = JSON.parse(r.stdout); } catch {}
        this.scoutNote = r.code === 0 ? `${d.scout} is on it.` : `Couldn't send a scout: ${(r.stderr || r.stdout || "").trim().split("\n")[0]}`;
        cx.notify();
      });
    };
    const row = (r) => {
      const running = r.status === "running" || r.status === "starting";
      const expanded = open[r.id] ?? false;
      return v_flex().id(`rs-${r.id}`).gap(6).p(10).rounded(R.md).bg(O.pill)
        .when(Boolean(r.answer), (el) => el.cursor_pointer().hover((st) => st.bg(O.hover))
          .on_click((_e, cx) => { open[r.id] = !expanded; cx.notify(); }))
        .child(h_flex().gap(8).items_center().min_w(0)
          .child(blob(r.scout, running ? "working" : r.status === "failed" ? "off" : "working", 26, "scout"))
          .child(div().flex_none().text_size(T.sm).font_semibold().text_color(JOB_COLOR.scout).child(r.scout))
          .when(Boolean(r.ticket), (el) => el.child(div().flex_none().font_family(MONO).text_size(T.xs).text_color(O.mutedFg).child(r.ticket)))
          .child(div().flex_1())
          .child(div().flex_none().text_size(T.xs).text_color(running ? JOB_COLOR.scout : O.passive)
            .child(running ? "looking into it…" : r.status === "failed" ? "didn't start" : r.reported_at ? `answered ${ago(r.reported_at)}` : r.status)))
        .child(div().text_size(T.base).font_medium().line_height(1.4).child(r.question))
        .when(Boolean(r.answer), (el) => el.child(div().text_size(T.sm).text_color(O.mutedFg).line_height(1.5)
          .child(expanded ? r.answer : twoLines(r.answer, 200))))
        .when(expanded && (r.sources ?? []).length > 0, (el) => el.child(v_flex().gap(3).children(r.sources.slice(0, 6).map((u, i) =>
          div().id(`rs-${r.id}-s${i}`).truncate().text_size(T.xs).text_color(O.validating).cursor_pointer().hover((st) => st.text_color(O.fg))
            .on_click((_e, cx) => { cx.stop_propagation(); if (/^https?:/.test(u)) openLink(u); })
            .child(u)))));
    };
    return ui.card("q-research").p(14).gap(8)
      .child(h_flex().items_center().child(ui.label("RESEARCH")).child(div().flex_1())
        .child(div().text_size(T.xs).text_color(O.passive).child(`${(plan?.research ?? []).filter((r) => r.status === "running").length} out`)))
      .child(h_flex().gap(6).items_center()
        .child(div().flex_1().child(Input.new(ask).w_full()))
        .child(ui.button("q-scout", "Send scout", { variant: "default", onClick: send })))
      .when(Boolean(this.scoutNote), (el) => el.child(div().text_size(T.xs).text_color(O.mutedFg).child(this.scoutNote)))
      .children(list.map(row))
      .when(!list.length, (el) => el.child(div().text_size(T.sm).text_color(O.passive).child("No research yet. The queen sends scouts when a question blocks a decision.")));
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
      return div().id(`lane-${i}`).absolute().left(0).top(l.top + 4).w(G.width).h(l.h - 8).rounded(R.lg).bg(NEUTRAL[950]).shadow_sm()
        .child(v_flex().absolute().left(14).top(6).w(150).gap(4)
          .child(div().min_w(0).truncate().text_size(T.base).font_semibold().text_color(O.fg).child(l.name ?? "No milestone"))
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
      return v_flex().id(`gc-${c.id}`).absolute().left(p.x).top(p.y).w(CARD.w).h(CARD.h).rounded(14).overflow_hidden()
        .bg(sel === c.id ? NEUTRAL[700] : NEUTRAL[800]).border(1).border_color(sel === c.id ? HIVE.honey : c.needs ? O.needs + "66" : O.cardEdge)
        .opacity(lit(c.id) ? 1 : 0.35)
        .cursor_pointer().hover((st) => st.bg(NEUTRAL[700]))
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
            .when(Boolean(c.robot), (el) => el.child(blob(c.robot, blobStatus({ running: !c.botDown, waiting: c.you, status: c.stuck?.status, stage: c.stage }), 24))
              .child(div().flex_none().text_color(O.mutedFg).child(c.robot)))));
    });
    return div().id(`graph-wrap-${projectSlug(key)}`).max_w_full().self_start().overflow_x_scrollbar()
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
      .child(h_flex().w_full().gap(6).when(this.narrow(), (el) => el.flex_wrap()).children(STEPS.map((label, i) => {
        const done = i < at, now = i === at;
        // The build step fills with the share of tickets capped; the others are all or nothing.
        const fill = done ? 1 : now && i === 5 && total ? capped / total : now ? 0.5 : 0;
        return v_flex().id(`step-${i}`).when(!this.narrow(), (el) => el.flex_1()).when(this.narrow(), (el) => el.w(this.tiny() ? 110 : 140)).min_w(0).gap(6)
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
        .when(Boolean(doc[i]), (el) => el.child(this.button(t, `sd-doc-${i}`, "Open", () => openLink(doc[i]), null, "primary")))
        .when(closable, (el) => el.child(this.button(t, `sd-close`, "Close", (cx) => { this.step[plan.project] = null; cx.notify(); }))))
      .when(Boolean(body), (el) => el.child(body))
      // A doc step with no doc yet: say where it's at (being written, or stuck on a question for you).
      .when(i >= 1 && i <= 3 && !doc[i], (el) => {
        const here = STEP_OF[plan.phase] === i, ask = here && plan.needs?.text;
        const text = ask ? `Waiting on you: ${plan.needs.text}` : here ? `${PHASE_LABEL[plan.phase] ?? "In progress"}. The link shows here once it's in Notion.`
          : (STEP_OF[plan.phase] ?? 5) < i ? "Not started yet." : "No document on record for this step.";
        return el.child(h_flex().gap(8).items_start().p(10).rounded(R.md).bg((ask ? O.needs : O.muted) + (ask ? "1f" : "")).border(1).border_color(ask ? O.needs + "55" : O.border)
          .child(ui.dot(ask ? O.needs : here ? O.working : O.passive, 7).mt(5))
          .child(div().flex_1().min_w(0).text_size(T.sm).line_height(1.45).text_color(O.fg).child(text)));
      })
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
      closeModal(props().overlay);
    });
    return fadeUp(v_flex().size_full().p(20).gap(12).rounded(R.card).bg(NEUTRAL[900]).border(1).border_color(O.border).text_size(T.base).text_color(t.foreground), this.shown)
      .child(div().font_semibold().text_size(T.md).child("New project"))
      .child(div().text_size(T.sm).text_color(t.dim).child("Its queen writes the PRD in Notion first, has a critic review it, then brings it to you."))
      .child(div().id("hive-name").h(32).px(10).rounded(R.sm).border(1).border_color(t.input).bg(t.background).flex().items_center()
        .child(Input.new(this.nameInput).w_full().text_size(T.base)))
      .child(div().text_size(T.sm).text_color(t.dim).child("The idea: what it should do, for whom, and any links (Slack threads, tickets, docs)."))
      .child(div().id("hive-idea").flex_1().min_h(0).p(10).rounded(R.sm).border(1).border_color(t.input).bg(t.background)
        .child(Textarea.new(this.ideaInput).size_full().text_size(T.base)))
      .when(Boolean(this.createError), (el) => el.child(div().text_size(T.sm).text_color(t.blocked).child(this.createError)))
      .child(h_flex().gap(8).justify_end()
        .child(this.button(t, "cancel", "Cancel", () => closeModal(props().overlay)))
        .child(this.button(t, "create", "Create project", create, null, "primary")));
  }

  // The queen card's pull row: the Auto-pull switch, and how full its lanes are.
  autoPullRow(name, plan) {
    const on = Boolean(plan?.auto_pull);
    const lane = (k, l) => { const x = plan?.lanes?.[k]; return x ? `${l} ${x.used}/${x.limit}` : null; };
    return h_flex().id("q-autopull").gap(10).items_center().pt(2)
      .child(this.autoPullSwitch(name, plan, "Auto-pull"))
      .child(div().flex_1())
      .child(div().text_size(T.xs).text_color(O.passive).child([lane("build", "Building"), lane("qa", "Review & QA")].filter(Boolean).join(" · ")));
  }

  // The switch itself: a track and a knob that slides across, then its words (on/off, or `label`) and the lanes.
  autoPullSwitch(name, plan, label = null) {
    const on = Boolean(plan?.auto_pull);
    const b = plan?.lanes?.build;
    const rp = plan?.review_pile;
    return h_flex().id(`ap-switch-${projectSlug(name)}`).h(24).gap(8).items_center().cursor_pointer()
      .tooltip(on ? "Tickets start by themselves as build slots free up. Click to stop." : "Start the next ticket by itself whenever a build slot frees up")
      .on_click((_e, cx) => this.setAutoPull(name, !on, cx))
      .child(div().relative().w(30).h(18).flex_none().rounded_full().bg(on ? O.ready : O.fg + "26")
        .child(div().absolute().top(2).left(on ? 14 : 2).size(14).rounded_full().bg("#ffffff").shadow_sm().transition("left", { duration: 160, easing: "ease-out" })))
      .child(div().text_size(T.sm).font_medium().text_color(O.fg).child(label ?? (on ? "On" : "Off")))
      .when(!label && Boolean(b) && !rp?.full, (el) => el.child(div().text_size(T.xs).text_color(O.passive).child(`building ${b.used}/${b.limit}`)))
      // Paused by the review pile (6+ waiting on review): says so, and when it starts again.
      .when(on && Boolean(rp?.full), (el) => el.child(div().id(`ap-pile-${projectSlug(name)}`).text_size(T.xs).text_color(O.review)
        .tooltip(`Nothing new starts while ${rp.cap} or more tickets wait on review; it picks up again below ${rp.cap}`)
        .child(`paused · ${rp.n} waiting on review`)));
  }

  // Which milestones auto-pull may start from: all, or just the ones picked ("only do milestone 0").
  pullScope(name, plan) {
    const only = plan?.pull_only ?? [];
    const names = (plan?.milestones ?? []).map((m) => m.name);
    const key = `ps-${projectSlug(name)}`, open = this.pullScopeOpen === name;
    // (The name as Linear has it now: the stored one may be from before a rename; matched by its M-number.)
    const label = only.length ? only.map((m) => (plan?.milestones ?? []).find((x) => milestoneShort(x.name) === milestoneShort(m))?.name ?? m).join(", ") : "All milestones";
    const pick = (args, cx) => {
      this.pullScopeOpen = null;
      if (this.plans[name]) this.plans[name] = { ...this.plans[name], pull_only: args[0] === "--all-milestones" ? [] : [args[1]] };
      cx.notify();
      cx.spawn(async (cx) => { await exec(PIPE, ["pull", name, ...args]).catch(() => null); this.refreshPlan(name, cx); });
    };
    const row = (id, text, on, args) => h_flex().id(`${key}-${id}`).h(30).px(8).gap(8).items_center().rounded(R.md).cursor_pointer()
      .hover((st) => st.bg(O.hover)).on_click((_e, cx) => pick(args, cx))
      .child(div().flex_1().min_w(0).truncate().text_size(T.sm).text_color(O.fg).child(text))
      .when(on, (el) => el.child(div().text_size(T.sm).text_color(O.fg).child("✓")));
    return Popup.new(`${key}-pop`, h_flex().id(key).h(24).px(6).gap(6).items_center().rounded(R.sm).cursor_pointer().hover((st) => st.bg(O.hover))
      .on_click((_e, cx) => { this.pullScopeOpen = open ? null : name; cx.notify(); })
      .child(div().text_size(T.sm).text_color(O.fg).child(label))
      .child(svg("mods/workspace-chrome/chevron-down.svg").size(11).text_color(O.mutedFg))).anchor("top_left")
      .when(open, (el) => el.content(v_flex().id(`${key}-menu`).mt(6).w(400).p(6).gap(2).rounded(R.card).bg(O.card).border(1).border_color(O.cardEdge).shadow_lg()
        .on_mouse_down_out((_e, cx) => { this.pullScopeOpen = null; cx.notify(); })
        .child(row("all", "All milestones", !only.length, ["--all-milestones"]))
        .children(names.map((n, i) => row(`m${i}`, `Only ${n}`, only.length === 1 && milestoneShort(only[0]) === milestoneShort(n), ["--only", n])))));
  }

  setAutoPull(name, on, cx) {
    if (this.plans[name]) this.plans[name] = { ...this.plans[name], auto_pull: on };
    cx.notify();
    cx.spawn(async (cx) => {
      await exec(PIPE, ["pull", name, on ? "--on" : "--off"]).catch(() => null);
      this.refreshPlan(name, cx);
    });
  }

  pullFirst(name, id, cx) {
    const p = this.plans[name];
    if (p) this.plans[name] = { ...p, queue: [id, ...(p.queue ?? []).filter((x) => x !== id)] };
    cx.notify();
    cx.spawn(async (cx) => { await exec(PIPE, ["pull", name, "--first", id, "--dry"]).catch(() => null); this.refreshPlan(name, cx); });
  }

  holdTicket(name, id, hold, cx) {
    cx.spawn(async (cx) => {
      await exec(PIPE, ["pull", name, hold ? "--hold" : "--unhold", id]).catch(() => null);
      this.refreshPlan(name, cx);
    });
  }

  // Where a Todo ticket stands in its project's pull queue (1 = next), when auto-pull is on.
  queuePos(id) {
    for (const p of Object.values(this.plans ?? {})) {
      if (!p?.auto_pull) continue;
      const i = (p.queue ?? []).indexOf(id);
      if (i >= 0) return i + 1;
    }
    return 0;
  }

  setPaused(name, paused, cx) {
    cx.spawn(async (cx) => {
      const r = await exec(PIPE, ["project", name, paused ? "--pause" : "--resume"]);
      if (r.code === 0) { try { this.plans[name] = JSON.parse(r.stdout); } catch {} }
      const lead = this.plans[name]?.lead;
      if (lead) sendBot(lead, paused ? "Dylan: pause. Start nothing new until I say resume." : "Dylan: resume.");
      cx.notify();
    });
  }

  // Tickets whose PR to main is in review (the Awaiting approval column), oldest wait first.
  awaitingApproval(cards) {
    return cards.filter((c) => c.tracked && c.phase === "approval")
      .map((c) => {
        const after = [...(c.raw?.history ?? [])];
        const i = after.map((h) => this.stages.stages?.[h.stage]?.phase).lastIndexOf("alpha");
        const entered = after.slice(i + 1).find((h) => this.stages.stages?.[h.stage]?.phase === "approval")?.at ?? c.since;
        return { c, entered, mainPrs: (c.prs ?? []).filter((p) => p.base === "main" || p.base === "master") };
      })
      .sort((a, b) => String(a.entered).localeCompare(String(b.entered)));
  }

  // "N awaiting approval" in the header: amber, opens the list below it.
  approvalPill(cards) {
    const list = this.awaitingApproval(cards);
    if (!list.length) return div();
    const old = list.filter((x) => x.entered && Date.now() - Date.parse(x.entered) > 24 * 3600 * 1000).length;
    return h_flex().id("approval-pill").h(20).px(8).gap(5).rounded_full().items_center().cursor_pointer()
      .bg(this.approvalOpen ? O.review + "33" : O.review + "1f").hover((st) => st.bg(O.review + "33"))
      .on_click((_e, cx) => { this.approvalOpen = !this.approvalOpen; cx.notify(); })
      .child(ui.dot(O.review, 6))
      .child(div().text_size(T.sm).font_medium().text_color(O.review).child(`${list.length} awaiting approval${old ? ` · ${old} over a day` : ""}`))
      .child(div().text_size(T.xs).text_color(O.review).child(this.approvalOpen ? "▴" : "▾"));
  }

  // The list under the pill: each ticket, how long it's waited, its PRs, the ticket and its shepherd.
  approvalDropdown(cards) {
    const list = this.awaitingApproval(cards);
    if (!this.approvalOpen || !list.length) return [];
    const stage = (c) => this.stages.stages?.[c.stage]?.label ?? c.stage;
    return [div().id("approval-scrim").absolute().top(0).left(0).size_full().on_click((_e, cx) => { this.approvalOpen = false; cx.notify(); }),
      ui.card("approval-drop", { wash: O.review }).absolute().top(40).left(200).w(560).max_h(460).p(10).gap(4).shadow_lg()
        .on_click((_e, cx) => cx.stop_propagation())
        .child(h_flex().px(6).pt(2).pb(6).gap(8).items_center()
          .child(ui.label(`AWAITING APPROVAL · ${list.length}`))
          .child(div().flex_1())
          .child(div().text_size(T.xs).text_color(O.mutedFg).child("oldest wait first")))
        .child(v_flex().id("approval-rows").gap(2).overflow_y_scrollbar().children(list.map(({ c, entered, mainPrs }, i) => {
          const shep = c.raw?.agents?.shepherd;
          const long = entered && Date.now() - Date.parse(entered) > 24 * 3600 * 1000;
          return v_flex().id(`apr-${c.id}`).gap(4).px(8).py(8).rounded(R.md).hover((st) => st.bg(O.hover))
            .when(i > 0, (el) => el.border_t(1).border_color(O.border))
            .child(h_flex().gap(8).items_center().min_w(0)
              .child(div().flex_none().font_family(MONO).text_size(T.xs).text_color(O.mutedFg).child(c.id))
              .child(div().flex_1().min_w(0).truncate().text_size(T.base).child(c.title))
              .when(Boolean(c.raw?.risk?.level), (el) => {
                const rc = { low: O.ready, medium: O.review, high: O.failed }[c.raw.risk.level] ?? O.passive;
                return el.child(div().id(`apr-risk-${c.id}`).flex_none().px(7).h(18).rounded_full().flex().items_center().bg(rc + "26")
                  .text_size(T.xs).font_semibold().text_color(rc).tooltip(c.raw.risk.why ?? "").child(`${c.raw.risk.level} risk`));
              })
              .child(div().flex_none().text_size(T.xs).text_color(long ? O.review : O.passive).child(entered ? `${ago(entered)}` : "")))
            .child(h_flex().gap(6).items_center().flex_wrap()
              .child(div().text_size(T.xs).text_color(COLUMN_COLOR.approval).child(stage(c)))
              .children(this.prChips(mainPrs.length ? mainPrs : (c.prs ?? []), 3))
              .child(div().flex_1())
              .child(ui.button(`apr-open-${c.id}`, "Ticket", { variant: "ghost", size: "xs", onClick: () => this.openTicket(c) }))
              .when(Boolean(shep), (el) => el.child(ui.button(`apr-chat-${c.id}`, "Chat", { variant: "outline", size: "xs", onClick: () => this.popChat(this.agentOf(c, shep)) }))));
        })))];
  }


  // Pan the board sideways: how far it can go, then the area's handlers (wheel left/right; press and drag).
  // A drag past a few pixels is a pan, so the card under the press doesn't open (openTicket checks panAt).
  panArea(outer, inner) {
    const contentW = COLUMNS.length * (COLUMN_W + 16) + 6 * (COLUMNS.length - 1) + 40;
    const maxX = Math.max(0, contentW - (this.colsW ?? 0));
    if ((this.panX ?? 0) > maxX) this.panX = maxX;
    const to = (x, cx) => { const nx = Math.max(0, Math.min(maxX, x)); if (nx !== (this.panX ?? 0)) { this.panX = nx; cx.notify(); } };
    const panning = Boolean(this.pan?.moved);
    return outer.when(panning, (el) => el.cursor_grabbing())
      .on_scroll_wheel((e, cx) => {
        const dx = Math.abs(e.delta.x) > Math.abs(e.delta.y) ? e.delta.x : e.modifiers?.shift ? e.delta.y : 0;
        if (dx) to((this.panX ?? 0) - dx, cx);
      })
      .on_mouse_down("left", (e) => { this.pan = { x0: e.position.x, p0: this.panX ?? 0, moved: false }; })
      .on_mouse_move((e, cx) => {
        if (!this.pan) return;
        const d = e.position.x - this.pan.x0;
        if (!this.pan.moved && Math.abs(d) < 5) return;
        if (!this.pan.moved) { this.pan.moved = true; cx.notify(); }
        this.panAt = Date.now(); // (the card under the press gets its click before this area's mouse-up)
        to(this.pan.p0 - d, cx);
      })
      .on_mouse_up("left", (_e, cx) => { if (this.pan?.moved) { this.panAt = Date.now(); cx.notify(); } this.pan = null; })
      .on_hover((on, cx) => { if (!on && this.pan) { if (this.pan.moved) this.panAt = Date.now(); this.pan = null; cx.notify(); } })
      .child(inner);
  }

  column(t, key, label, list) {
    const color = COLUMN_COLOR[key] ?? O.passive;
    const ordered = this.sortBy === "milestone" ? list : this.sortBy === "priority" ? this.byPriority(list)
      : list.sort((a, b) => (b.you - a.you) || String(b.since).localeCompare(String(a.since)));
    // Inside a column, cards by what's happening (Building, Testing, Deploying, Waiting) when there's
    // more than one kind; untracked cards (no stage of ours) go under Waiting.
    const grouped = () => {
      const kinds = ACTIVITY_ORDER.map((k) => [k, ordered.filter((c) => (c.tracked ? activityOf(c.stage) : "waiting") === k)]).filter(([, cs]) => cs.length);
      if (kinds.length < 2) return ordered.map((c) => this.card(t, c));
      return kinds.flatMap(([k, cs]) => [
        // A quiet group label (Linear's): the word and its count, no icon or rule.
        h_flex().id(`act-${key}-${k}`).gap(6).items_center().px(4).pt(6).pb(1)
          .child(div().text_size(T.xs).font_medium().text_color(O.mutedFg).child(ACTIVITY[k].label))
          .child(div().text_size(T.xs).text_color(O.passive).child(String(cs.length))),
        ...cs.map((c) => this.card(t, c)),
      ]);
    };
    const step = (ph, label, cs) => [h_flex().id(`step-${key}-${ph}`).gap(6).items_center().px(4).pt(6).pb(1)
      .child(div().text_size(T.xs).font_medium().text_color(O.mutedFg).child(label))
      .child(div().text_size(T.xs).text_color(O.passive).child(String(cs.length)))];
    // Releasing holds four steps: each keeps its own group (the first three by service, with Start or
    // Resume release on them; then what's going out now).
    const body = key === "release"
      ? [["preparing", "Preparing"], ["ship", "Ship"], ["releasing", "Going out"]].flatMap(([ph, label]) => {
          const cs = ordered.filter((c) => c.phase === ph);
          if (!cs.length) return [];
          return [...step(ph, label, cs), ...(ph === "releasing" ? cs.map((c) => this.card(t, c)) : this.byService(t, cs, ph))];
        })
      : key === "ready" || key === "preparing" || key === "ship" ? this.byService(t, ordered, key)
      : key === "shipped" ? (() => {
          // Newest first; the last 7 days (at least 5), the rest behind "Show older".
          const when = (c) => new Date([...(c.raw?.history ?? [])].reverse().find((h) => h.stage === "released" || h.stage === "in-app-release")?.at ?? c.since ?? 0).getTime();
          const all = [...ordered].sort((a, b) => when(b) - when(a));
          const recent = all.filter((c, i) => i < 5 || Date.now() - when(c) < 7 * 864e5);
          const shown = this.shippedAll ? all : recent;
          const more = all.length - recent.length;
          return [...shown.map((c) => this.card(t, c)),
            ...(more > 0 ? [h_flex().id("shipped-more").flex_none().justify_center().py(4)
              .child(ui.button("shipped-more-btn", this.shippedAll ? "Show fewer" : `Show ${more} older`, { variant: "ghost", size: "xs",
                onClick: (cx) => { this.shippedAll = !this.shippedAll; cx.notify(); } }))] : [])];
        })()
      : grouped();
    // A list runs the board's full height (as Linear's do), however few cards it holds; past that its cards scroll.
    // Lanes in black on the board's grey, no edge or shadow; its cards a grey lighter than both.
    return v_flex().w(COLUMN_W + 16).flex_none().min_h(0).rounded(R.lg).bg(O.page)
      .h_full()
      .child(h_flex().h(40).gap(8).items_center().px(14).flex_none()
        .child(statusPie(key, 14, color))
        .child(div().min_w(0).truncate().text_size(T.base).font_medium().text_color(O.fg).child(label))
        .child(div().flex_1().text_size(T.base).text_color(O.mutedFg).child(String(list.length))))
      // The cards scroll with their bar in its own strip beside them (not laid over the cards), always shown.
      .when(list.length > 0, (el) => el.child(h_flex().flex_1().min_h(0).w_full().pb(8)
        .child(v_flex().id(`col-${key}`).flex_1().min_w(0).h_full().pl(8).overflow_y_scroll()
          .child(v_flex().id(`colc-${key}`).w_full().flex_none().gap(8).children(body)))
        .child(div().relative().w(10).h_full().flex_none().child(Scrollbar.vertical(`col-${key}`).mode("hover").viewport_from_layout().absolute().inset_0()))))
      .when(!list.length, (el) => el.child(div().px(8).pb(8).child(this.wavyEmpty(`col-${key}`, div().text_size(T.sm).text_color(O.passive).child("Nothing here"), COLUMN_W, 56))));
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
        // Where the release is (captain, PR, steps): the project's Releases page.
        .when(Boolean(cs[0]?.project) && this.hiveNames().includes(cs[0].project), (el) => el.child(div().id(`rel-see-${key}-${service}`).flex_none().text_size(T.xs).text_color(O.mutedFg)
          .cursor_pointer().hover((st) => st.text_color(O.fg)).on_click((_e, cx) => { setShared("pipeline.goScope", { scope: cs[0].project, page: "releases", at: Date.now() }); cx.notify(); })
          .child("Details")))
        .children([...new Set(cs.map((c) => c.raw?.version).filter(Boolean))].map((v) => this.chip(t, v)))
        .when(key === "ready" || cs.some((c) => !c.raw?.agents?.release || !c.live?.has(c.raw.agents.release)), (el) => el.child(this.releasing.has(service)
          ? div().text_size(T.xs).text_color(O.passive).child("Starting a captain…")
          : this.button(t, `rel-${key}-${service}`, key === "ready" ? "Start release" : "Resume release", (cx) => { this.pipeError = null; this.release(service, cs, cx); }, null, "primary"))))
      .children(cs.map((c) => this.card(t, c))));
  }

  // A card: a quiet top line (ID, milestone; a badge only when it matters), the title across the
  // card, then one line of what's happening now (the bot's face, its name, what it's doing, how
  // long) and the PRs with their checks. A card that needs you shows the question itself and its
  // answers instead, in a red squiggle. Chat and Pause show on hover, top right.
  deploysAlpha(t) { return this.repos[t?.repo]?.alpha === "action"; }
  stageAsk(t) { return (this.deploysAlpha(t) ? DEPLOY_ASK[t?.stage] : null) ?? STAGE_ASK[t?.stage]; }

  // A PR's checks from `gh` (loaded for the board's PRs every few minutes): failing, running or pass.
  prCheck(url) {
    const runs = this.prState?.[url]?.statusCheckRollup ?? [];
    if (!runs.length) return null;
    if (runs.some((x) => ["FAILURE", "ERROR", "TIMED_OUT", "CANCELLED"].includes(x.conclusion ?? x.state))) return ["✕", O.failed, "checks failing"];
    if (runs.some((x) => !(x.conclusion ?? x.state) || ["PENDING", "IN_PROGRESS", "QUEUED"].includes(x.status ?? x.state))) return ["●", O.validating, "checks running"];
    return ["✓", O.ready, "checks pass"];
  }

  // The board's PRs' states, kept fresh (stale after 5 minutes) while the board shows.
  freshenPrs(cards) {
    if (this.prLoading || !this.renderCx || props()?.part !== "main" || this.pageOf() !== "board") return;
    if (Date.now() - (this.prSweep ?? 0) < 120000) return;
    this.prSweep = Date.now();
    // (Also any read before the board asked for reviews: the Waiting on review card needs them.)
    const stale = cards.flatMap((c) => (c.prs ?? []).map((p) => p.url)).filter((u) => u && (Date.now() - (this.prState?.[u]?.at ?? 0) > 600000 || !this.prState?.[u]?.reviews));
    if (stale.length) this.loadPrs([...new Set(stale)].slice(0, 24), this.renderCx);
  }

  // A shipped ticket, small: the rainbow check, its ID and title; under it when it went out and in what
  // (service and version). A monitor still watching it shows amber, one that raised an alert red.
  shippedCard(c) {
    const out = [...(c.raw?.history ?? [])].reverse().find((h) => h.stage === "released" || h.stage === "in-app-release")?.at ?? c.since;
    const health = c.stage === "escalated" ? [O.failed, "An alert fired after release"] : c.stage === "monitoring" ? [O.review, "Being watched after release"] : null;
    const what = [c.service, c.raw?.version ? `v${String(c.raw.version).replace(/^v/, "")}` : null].filter(Boolean).join(" ");
    this.kbPush(c, "shipped");
    return v_flex().id(`card-${c.id}`).flex_none().px(12).py(8).gap(3).rounded(R.md).bg(isLight() ? NEUTRAL[900] : O.cardHover)
      .border(1).border_color(O.cardEdge).cursor_pointer().hover((s) => s.bg(isLight() ? O.cardHover : NEUTRAL[800]))
      .on_hover((h) => { if (h) prefetchIssue(c.id); })
      .on_click(() => this.openTicket(c))
      .child(h_flex().gap(8).items_center().min_w(0)
        .child(statusPie("shipped", 12))
        .child(div().flex_none().text_size(T.xs).text_color(O.mutedFg).child(c.id))
        .child(div().min_w(0).truncate().text_size(T.sm).text_color(O.fg + "cc").child(c.title))
        .child(div().flex_1())
        .when(Boolean(health), (el) => el.child(div().id(`shh-${c.id}`).size(7).flex_none().rounded_full().bg(health[0]).tooltip(health[1]))))
      .child(h_flex().gap(6).items_center().min_w(0).pl(20).text_size(T.xs).text_color(O.passive)
        .child(div().flex_none().child(out ? `Shipped ${ago(out)} ago` : "Shipped"))
        .when(Boolean(what), (el) => el.child(div().min_w(0).truncate().font_family(MONO).child(`· ${what}`))));
  }

  card(t, c) {
    if (this.colOf(c) === "shipped") return this.shippedCard(c);
    const color = statusColor(c);
    const working = c.tracked && color === O.working && Boolean(c.agent);
    const hover = this.cardHover === c.id;
    const armed = Date.now() < (this.armed?.[c.id] ?? 0);
    const need = c.raw?.needs ?? {};
    const action = c.raw?.parked && !c.you
      ? this.button(t, `wake-${c.id}`, "Wake", (cx) => cx.spawn(async (cx) => { await exec(PIPE, ["wake", c.id]).catch(() => null); this.reload?.(cx); cx.notify(); }))
      : c.botDown && c.tracked && c.phase !== "shipped"
      ? (this.reviving?.has(c.id) ? null : this.button(t, `revive-${c.id}`, "Revive", (cx) => this.revive(c, cx), null, "primary"))
      : c.stage === "ready-to-ship"
      ? this.button(t, `ship-${c.id}`, armed ? "Click again to release" : "Release", (cx) => this.ship(c, cx), null, armed ? "danger" : "primary")
      : !c.tracked && c.linearState === "In Progress"
        ? (this.starting.has(c.id) ? null : this.button(t, `adopt-${c.id}`, "Adopt", (cx) => { this.pipeError = null; this.start(c, cx, true); }, null))
        : c.phase === "todo"
          ? (this.starting.has(c.id) ? null : this.button(t, `start-${c.id}`, "Start", (cx) => { this.pipeError = null; this.start(c, cx); }, null, "primary"))
          : null;
    // One tap into the chat of the bot on this stage (the one that asked, if it's asking).
    const chat = c.stuck?.addr ?? need.from ?? c.agent ?? null;
    const unblocks = this.prio?.[c.id]?.unblocks ?? 0;
    // Linear's status only when it disagrees with the column (Linear lagging or ahead).
    // Linear behind the board is fixed by the sweep (pipe sync, every 15 minutes): the card says so only when
    // that failed (linear_error on the ticket).
    const linearOff = c.tracked && c.raw?.linear_error ? (c.linearStatus ?? "out of sync") : null;
    const sz = c.you ? this.cardSz?.[c.id] : null;

    // Linear's card: the ID on top, the title, then a row of small outlined chips (milestone, what it
    // unblocks, its place in the pull queue, paused, its PRs), then what's happening now.
    // The ID, and the bot on it at the right: its face in a disc (red when it isn't running), its name on hover.
    const faceWho = c.stuck?.robot ?? c.robot ?? (c.botDown ? Object.values(c.raw?.robots ?? {})[0] : null);
    const faceEl = !faceWho ? null : c.botDown
      ? div().id(`bdown-${c.id}`).size(22).flex_none().rounded_full().bg(O.failed + "33").border(1).border_color(O.failed + "99")
        .flex().items_center().justify_center()
        .child(div().opacity(0.6).child(blob(faceWho, blobStatus({ running: false, waiting: false, stage: c.stage }), 16)))
      : div().id(`bface-${c.id}`).size(22).flex_none().rounded_full().bg(O.fg + "14").border(1).border_color(O.cardEdge)
        .flex().items_center().justify_center()
        .child(blob(faceWho, blobStatus({ running: true, waiting: Boolean(c.you), status: c.stuck?.status, stage: c.stage }), 16));
    // Hovering the face: a small card with who it is, what it's doing, and its buttons (Chat, Pause / Resume,
    // Revive), instead of buttons over the card.
    const botCard = () => {
      const ag = c.agent ? agents().find((a) => a.address === c.agent) : null;
      const doingNow = c.botDown ? "Not running" : c.raw?.parked ? `Parked · waiting on ${c.raw.parked.waiting}` : String(ag?.title ?? "").replace(/^[^A-Za-z0-9]+/, "").trim() || c.label || c.stage;
      const btn = (id, label, onClick, kind = null) => ui.button(`${id}-${c.id}`, label, { variant: kind ?? "secondary", size: "xs", onClick });
      const role = Object.entries(c.raw?.robots ?? {}).find(([, n]) => n === faceWho)?.[0];
      // Eases in as it opens (faded and 6px high, then in place), as the rail's menus do.
      const up = Boolean(this.botUp?.[c.id]);
      return v_flex().id(`botcard-${c.id}`).relative().mt(6).w(240).p(12).gap(10).rounded(R.lg).bg(O.card).border(1).border_color(O.cardEdge).shadow_lg().text_color(O.fg)
        .top(up ? 0 : -6).opacity(up ? 1 : 0)
        .transition("top", { duration: 200, easing: "ease-out" }).transition("opacity", { duration: 160, easing: "ease-out" })
        .on_hover((h, cx) => { this.botIn = h ? c.id : null; if (!h) { (this.botUp ??= {})[c.id] = false; cx.notify(); } })
        .child(h_flex().gap(10).items_center()
          .child(blob(faceWho, blobStatus({ running: !c.botDown, waiting: Boolean(c.you), status: c.stuck?.status, stage: c.stage }), 28))
          .child(v_flex().min_w(0).child(div().truncate().text_size(T.base).font_semibold().child(faceWho))
            .child(div().truncate().text_size(T.xs).text_color(O.mutedFg).child(`${role ? JOB(role) : "Bot"} · ${c.id}`))))
        .child(div().text_size(T.sm).line_height(1.4).text_color(c.botDown ? O.failed : O.fg + "cc").child(doingNow))
        .child(h_flex().gap(6).flex_wrap()
          .when(Boolean(c.botDown), (el) => el.child(btn("bc-revive", "Revive", (cx) => this.revive(c, cx), "default")))
          .when(Boolean(chat) && !c.botDown, (el) => el.child(btn("bc-chat", "Chat", () => this.popChat(this.agentOf(c, chat)), "default")))
          .when(c.tracked && c.phase !== "todo" && c.phase !== "shipped", (el) => el.child(c.stage === "paused"
            ? btn("bc-resume", "Resume", (cx) => resumeTicket(c.id).then(() => this.reload(cx)))
            : btn("bc-pause", "Pause", (cx) => pauseTicket(c.id).then(() => this.reload(cx))))));
    };
    // A Todo card's blocker sits at the top right (where a bot's face would be): a lock and what it waits on.
    const todoBy = c.phase === "todo" && !c.tracked ? ((this.plans?.[c.project]?.tickets ?? []).find((x) => x.id === c.id)?.blockedBy ?? []) : [];
    const top = h_flex().gap(6).items_center().min_w(0).h(22).text_size(T.sm).text_color(O.mutedFg).child(div().flex_none().child(c.id))
      .child(div().flex_1())
      // Blocked: a lock in a small amber disc; hovering it lists what it waits on and where each one is.
      .when(todoBy.length > 0, (el) => el.child(HoverCard.new(`tblk-${c.id}`).anchor("top_right").open_delay(200).close_delay(200)
        .trigger(div().id(`tblk-t-${c.id}`).size(22).flex_none().rounded_full().bg(O.failed + "26").border(1).border_color(O.failed + "66")
          .flex().items_center().justify_center().child(svg("mods/pipeline-board/icons/lock.svg").size(11).text_color(O.failed))
          // (Eases in like the bot card: a beat after the pointer arrives, faded and 6px high, then in place.)
          .on_hover((h, cx) => {
            this.botUp ??= {};
            if (h) this.botUpT = cx.timer.after(220, (cx) => { this.botUp[`blk-${c.id}`] = true; cx.notify(); });
            else this.botUpT = cx.timer.after(60, (cx) => { if (this.botIn !== `blk-${c.id}`) { this.botUp[`blk-${c.id}`] = false; cx.notify(); } });
          }))
        .content(v_flex().id(`tblk-c-${c.id}`).relative().mt(6).w(260).p(10).gap(6).rounded(R.lg).bg(O.card).border(1).border_color(O.cardEdge).shadow_lg().text_color(O.fg)
          .top(this.botUp?.[`blk-${c.id}`] ? 0 : -6).opacity(this.botUp?.[`blk-${c.id}`] ? 1 : 0)
          .transition("top", { duration: 200, easing: "ease-out" }).transition("opacity", { duration: 160, easing: "ease-out" })
          .on_hover((h, cx) => { this.botIn = h ? `blk-${c.id}` : null; if (!h) { (this.botUp ??= {})[`blk-${c.id}`] = false; cx.notify(); } })
          .child(div().text_size(T.xs).font_semibold().text_color(O.mutedFg).child(`BLOCKED BY ${todoBy.length}`))
          .children(todoBy.map((b) => {
            const k = (this.tickets ?? []).find((x) => x.id === b);
            const ph = k ? (this.stages?.stages?.[k.stage]?.phase ?? "build") : "todo";
            const title = k?.title ?? (this.plans?.[c.project]?.tickets ?? []).find((x) => x.id === b)?.title ?? "";
            return h_flex().id(`tblk-r-${c.id}-${b}`).gap(8).items_center().min_w(0)
              .child(statusPie(ph, 12))
              .child(div().flex_none().font_family(MONO).text_size(T.xs).text_color(O.fg).child(b))
              .child(div().flex_1().min_w(0).truncate().text_size(T.xs).text_color(O.mutedFg).child(title))
              .child(div().flex_none().text_size(T.xs).text_color(O.passive).child(k ? (this.stages?.stages?.[k.stage]?.label ?? k.stage) : "Not started"));
          })))))
      .when(Boolean(faceEl), (el) => el.child(HoverCard.new(`botc-${c.id}`).anchor("top_right").open_delay(250).close_delay(200)
        .trigger(faceEl.on_hover((h, cx) => {
          this.botUp ??= {};
          if (h) this.botUpT = cx.timer.after(270, (cx) => { this.botUp[c.id] = true; cx.notify(); });
          else this.botUpT = cx.timer.after(60, (cx) => { if (this.botIn !== c.id) { this.botUp[c.id] = false; cx.notify(); } });
        })).content(botCard())));
    const chip = (id, kids, tip = null) => h_flex().id(id).flex_none().h(22).px(8).gap(5).items_center().rounded_full()
      .border(1).border_color(O.border).font_family(SANS).text_size(T.xs).text_color(O.mutedFg)
      .when(Boolean(tip), (el) => el.tooltip(tip)).children(kids);
    const prs = (c.prs ?? []).slice(0, 3);
    // Its state, when it needs one: Needs you (an open question or approval) and Blocked (why: a dead bot, a
    // prompt in its terminal, an error, or no bot slot to start in).
    const startedAgo = c.since ? Date.now() - new Date(c.since).getTime() : 0;
    const blocked = !c.tracked || c.raw?.parked ? null
      : c.botDown ? "bot not running"
      : c.stuck?.status === "blocked" ? "a prompt in its terminal"
      : c.stuck?.status === "error" ? "its bot hit an error"
      : (c.stage === "starting" && !Object.keys(c.raw?.agents ?? {}).length && startedAgo > 20 * 60000) ? "no bot slot (cap)" : null;
    const PRIO = { 1: "Urgent", 2: "High", 3: "Medium", 4: "Low" };
    const chips = [
      c.phase === "todo" && PRIO[c.priority] ? chip(`cpri-${c.id}`, [svg(`mods/pr-review/icons/priority-${c.priority}.svg`).size(11).flex_none()
        .text_color(c.priority === 1 ? O.needs : O.mutedFg), div().child(PRIO[c.priority])]) : null,
      c.you ? chip(`cny-${c.id}`, [div().size(6).rounded_full().bg(O.needs), div().text_color(O.fg).child("Needs you")], c.needs ?? "Waiting on your answer") : null,
      blocked ? chip(`cbl-${c.id}`, [div().size(6).rounded_full().bg(O.failed), div().text_color(O.fg).child("Blocked")], `Blocked: ${blocked}`) : null,
      c.milestone ? chip(`cms-${c.id}`, [svg("mods/pipeline-board/icons/milestone.svg").size(11).flex_none().text_color(O.mutedFg), div().min_w(0).truncate().child(c.milestone)], c.milestone).flex_shrink(1).min_w(0).max_w(240) : null,
      unblocks > 0 ? chip(`unb-${c.id}`, [svg("mods/pipeline-board/icons/zap.svg").size(11).flex_none().text_color(O.review), div().child(`Unblocks ${unblocks}`)],
        `On the critical path: ${this.prio[c.id].unblocks_ids.join(", ")} wait${unblocks === 1 ? "s" : ""} on it. Release it first.`) : null,
      // (An untracked Todo card says its place in the queue on its bottom line instead.)
      c.phase === "todo" && c.tracked && this.queuePos(c.id) > 0 ? chip(`qp-${c.id}`, [div().child(`Next ${this.queuePos(c.id)}`)], "Auto-pull starts this when a build slot frees up") : null,
      c.stage === "paused" ? chip(`pz-${c.id}`, [div().size(6).rounded_full().bg(O.validating), div().text_color(O.fg).child("Paused")]) : null,
      // The merge rule: standalone (merges itself when approved and green) or contingent (waits on something
      // not in prod; Dylan decides), and what it waits on.
      (() => {
        const mk = c.tracked && c.phase !== "shipped" ? this.mergeKinds?.[c.id] : null;
        if (!mk) return null;
        if (mk.kind === "standalone") return chip(`mk-${c.id}`, [div().child("Standalone")], "Merges itself once it's approved at its head commit and green");
        const on = (mk.on ?? []).map((b) => `${b.id} (${b.where})`).join(", ");
        return chip(`mk-${c.id}`, [div().size(6).rounded_full().bg(O.review), div().text_color(O.fg).child(on ? `Waits on ${(mk.on ?? []).map((b) => b.id).join(", ")}` : "Release hold")],
          `Contingent: ${on || mk.hold}. Never auto-merged; by default it waits until that's in prod.`);
      })(),
      // (A Waiting on review card shows its PRs in full below: no PR chips up here.)
      ...(this.colOf(c) === "review" ? [] : prs).map((p) => {
        const ck = this.prCheck(p.url);
        return chip(`cpr-${c.id}-${p.url}`, [svg("mods/pr-review/icons/pr.svg").size(11).flex_none(), div().child(prLabel(p.url)),
          ...(ck ? [div().font_bold().text_color(ck[1]).child(ck[0])] : [])], ck ? `${prLabel(p.url)} · ${ck[2]}` : prLabel(p.url))
          .cursor_pointer().hover((s) => s.text_color(O.fg).bg(O.hover))
          .on_mouse_down("left", (_e, cx) => cx.stop_propagation())
          .on_click((_e, cx) => { cx.stop_propagation(); this.openPrHere(c, p); });
      }),
      (c.prs ?? []).length > 3 && this.colOf(c) !== "review" ? chip(`cprm-${c.id}`, [div().child(`+${c.prs.length - 3}`)]) : null,
    ].filter(Boolean);

    // What's happening now: one line, or (needing you) the question and its answers.
    let now;
    if (c.you) {
      const options = (need.options ?? []).slice(0, 3);
      const answers = [
        ...options.map((o, i) => this.button(t, `ans-${c.id}-${i}`, o, (cx) => this.answer(c, o, cx), null, i === 0 ? "primary" : null)),
        ...(c.stage === "review-alpha-pr" ? [this.button(t, `rev-${c.id}`, "Review changes", () => this.openTicket(c, { diff: true, session: true }), null, "primary")] : []),
        ...(c.stage === "ready-to-ship" && action ? [action] : []),
      ];
      now = v_flex().gap(8)
        .child(h_flex().gap(8).items_start()
          .child(div().pt(5).flex_none().child(ui.dot(O.needs, 8)))
          .child(div().flex_1().min_w(0).text_size(T.sm).line_height(1.4).text_color(O.fg).child(twoLines(this.stageAsk(c.raw) ?? c.needs ?? "Needs you", 110))))
        .when(answers.length > 0, (el) => el.child(h_flex().gap(6).flex_wrap().children(answers)));
    } else if (c.phase === "todo" && !c.tracked) {
      // Todo: why it isn't moving and what happens next. Blocked by something not done yet; or next in the
      // pull queue (it starts when a build slot frees); or free to start now.
      const pt = (this.plans?.[c.project]?.tickets ?? []).find((x) => x.id === c.id);
      const by = pt?.blockedBy ?? [];
      const where = (id) => { const k = (this.tickets ?? []).find((x) => x.id === id); return k ? (this.stages?.stages?.[k.stage]?.label ?? k.stage) : "not started"; };
      const pos = this.queuePos(c.id);
      const starting = this.starting.has(c.id);
      // (Always clickable: a past pipe failure used to grey every Start out until a reload.)
      const go = (cx) => { this.pipeError = null; this.start(c, cx); };
      // (Its blocker is at the top right; this row says what it touches, its place in the queue, and Start.)
      const btn = by.length ? ["Start anyway", null] : pos ? ["Start now", null] : ["Start", "primary"];
      now = h_flex().gap(8).items_center().min_w(0).min_h(24).text_size(T.xs)
        .child(statusPie("todo", 14))
        .child(div().id(`todo-line-${c.id}`).min_w(0).truncate().font_family(c.service ? MONO : SANS).text_color(O.mutedFg)
          .child(c.service ?? (by.length ? "Blocked" : "Ready to start")))
        .child(div().flex_1())
        .when(pos > 0 && !by.length, (el) => el.child(div().id(`todo-q-${c.id}`).flex_none().text_color(O.passive).tooltip("Auto-pull starts it when a build slot frees").child(`Next ${pos}`)))
        .child(starting ? div().flex_none().text_color(O.passive).child("Starting…")
          : this.button(t, `start-${c.id}`, btn[0], go, "pipe can't run from Herdr", btn[1]));
    } else if (c.tracked && this.colOf(c) === "review") {
      // Waiting on review: the card is about its PRs. Each PR to main: its number, CI, and every reviewer
      // (✓ approved, ✗ changes, ⚠ approved an older commit, ⏳ asked); then what's left and how long it's waited.
      const mains = (c.prs ?? []).filter((p) => p.base === "main" || p.base === "master");
      const list = (mains.length ? mains : (c.prs ?? [])).slice(0, 3);
      const left = [];
      const block = (p) => {
        const s = this.prState?.[p.url] ?? {};
        const ck = this.prCheck(p.url);
        const head = s.headRefOid ?? "";
        const latest = {};
        for (const r of s.reviews ?? []) if (["APPROVED", "CHANGES_REQUESTED", "DISMISSED"].includes(r.state)) latest[r.author?.login] = r;
        const asked = (s.reviewRequests ?? []).map((r) => r.login ?? r.name ?? r.slug).filter((n) => n && !latest[n]);
        const people = [
          ...Object.entries(latest).filter(([, r]) => r.state !== "DISMISSED").map(([who, r]) => r.state === "CHANGES_REQUESTED" ? [who, "✗", O.failed, "asked for changes"]
            : head && r.commit?.oid && r.commit.oid !== head ? [who, "⚠", O.review, "approved an older commit"] : [who, "✓", O.ready, "approved"]),
          ...asked.map((who) => [who, "⏳", O.passive, "review requested"]),
        ];
        const ok = people.filter((x) => x[1] === "✓").length;
        if (s.isDraft) left.push("draft"); else if (s.mergeable === "CONFLICTING") left.push("fix conflicts");
        else if (ck?.[0] === "✕") left.push("CI failing");
        else if (people.some((x) => x[1] === "✗")) left.push("changes requested");
        else if (people.some((x) => x[1] === "⚠")) left.push("re-approval (new commit)");
        else if (!ok) left.push(asked.length ? `waiting on ${asked.length} reviewer${asked.length === 1 ? "" : "s"}` : "needs a reviewer");
        // One line: the PR, counts of each kind of review (names on hover), conflict and CI.
        const count = (mark, col) => { const n = people.filter((x) => x[1] === mark).length; return n ? div().flex_none().font_semibold().text_color(col).child(`${mark}${n}`) : null; };
        const names = people.map(([who, , , what]) => `${who} ${what}`).join(" · ") || "No reviewers yet";
        return h_flex().id(`rv-${c.id}-${p.url}`).gap(8).items_center().min_w(0).text_size(T.xs)
          .child(h_flex().id(`rvl-${c.id}-${p.url}`).gap(4).items_center().min_w(0).cursor_pointer().text_color(O.mutedFg).hover((st) => st.text_color(O.fg))
            .tooltip("Open the PR")
            .on_mouse_down("left", (_e, cx) => cx.stop_propagation())
            .on_click((_e, cx) => { cx.stop_propagation(); this.openPrHere(c, p); })
            .child(svg("mods/pr-review/icons/pr.svg").size(11).flex_none()).child(div().truncate().font_family(MONO).child(prLabel(p.url))))
          .child(h_flex().id(`rvn-${c.id}-${p.url}`).gap(6).items_center().flex_none().tooltip(names)
            .children([count("✓", O.ready), count("⚠", O.review), count("✗", O.failed), count("⏳", O.passive)].filter(Boolean))
            .when(!people.length, (el) => el.child(div().text_color(O.passive).child("no reviewers"))))
          .child(div().flex_1())
          .when(String(c.raw?.review_posted ?? "").split(",").includes(p.url), (el) => el.child(div().id(`rvp-${c.id}-${p.url}`).flex_none().text_color(O.mutedFg)
            .tooltip(`Posted in the #platform PR review thread${c.raw?.review_posted_at ? ` (${c.raw.review_posted_at})` : ""}`).child("Posted")))
          .when(Boolean(s.isDraft), (el) => el.child(div().flex_none().text_color(O.passive).child("Draft")))
          .when(s.mergeable === "CONFLICTING", (el) => el.child(div().flex_none().font_semibold().text_color(O.failed).child("Conflict")))
          .when(Boolean(ck), (el) => el.child(div().id(`rvc-${c.id}-${p.url}`).flex_none().font_semibold().text_color(ck[1]).tooltip(String(ck[2] ?? "CI")).child(`CI ${ck[0]}`)));
      };
      const blocks = list.map(block);
      const summary = c.raw?.parked && !left.length ? "Approved: the shepherd merges it" : left.length ? left[0][0].toUpperCase() + left[0].slice(1) : "Approved · ready to merge";
      now = v_flex().gap(8).min_w(0)
        .children(blocks)
        .child(h_flex().gap(8).items_center().min_w(0).text_size(T.xs)
          .child(statusPie("review", 12))
          .child(div().min_w(0).truncate().font_medium().text_color(left.length ? O.fg + "cc" : O.ready).child(summary))
          .child(div().flex_1())
          .when(Boolean(action), (el) => el.child(action))
          .when(!action && Boolean(c.since), (el) => el.child(div().flex_none().font_family(MONO).text_color(O.passive).tooltip("Waiting this long").child(ago(c.since)))));
    } else if (c.tracked && this.colOf(c) === "build" && !c.stuck && !c.botDown && !c.raw?.parked) {
      // Building: who's on it and what it's doing right now (Claude's own title for its terminal), then
      // its branch, its PR's checks and how long it's been at this step.
      const ag = c.agent ? agents().find((a) => a.address === c.agent) : null;
      const what = String(ag?.title ?? "").replace(/^[^A-Za-z0-9]+/, "").trim();
      const who = c.robot ?? JOB(Object.entries(c.raw?.agents ?? {}).find(([, a]) => a === c.agent)?.[0] ?? "builder");
      const busy = ag?.status === "working";
      const pr = (c.prs ?? [])[0];
      const ck = pr ? this.prCheck(pr.url) : null;
      const branch = pr?.branch ?? c.raw?.branch ?? null;
      now = v_flex().gap(4).min_w(0)
        .child(h_flex().gap(8).items_center().min_w(0).min_h(24).text_size(T.xs)
          .child(statusPie("build", 14))
          .child(div().min_w(0).truncate().font_medium().text_color(O.fg + "cc").child(what || c.label))
          .when(busy, (el) => el.child(svg("mods/workspace-chrome/spinner.svg").size(10).flex_none().text_color(O.working).spin(900)))
          .child(div().flex_1())
          .when(Boolean(action), (el) => el.child(action)))
        .child(h_flex().gap(8).items_center().min_w(0).text_size(T.xs).text_color(O.passive)
          .child(div().flex_none().child(c.label))
          .when(Boolean(branch), (el) => el.child(h_flex().min_w(0).gap(4).items_center()
            .child(svg("mods/pr-review/icons/branch.svg").size(11).flex_none())
            .child(div().min_w(0).truncate().font_family(MONO).child(branch))))
          .when(Boolean(ck), (el) => el.child(div().id(`ci-${c.id}`).flex_none().font_semibold().text_color(ck[1]).tooltip(String(ck[2] ?? "CI")).child(`CI ${ck[0]}`)))
          .child(div().flex_1())
          .when(Boolean(c.since), (el) => el.child(div().flex_none().font_family(MONO).child(ago(c.since)))));
    } else {
      const who = c.stuck?.robot ?? c.robot ?? (c.botDown ? Object.values(c.raw?.robots ?? {})[0] : null);
      const doing = c.stuck
        ? [c.stuck.status === "error" ? "stopped on an error" : "waiting in its session", c.stuck.status === "error" ? O.failed : O.validating]
        : c.raw?.parked ? [`Parked · waiting on ${c.raw.parked.waiting ?? "you"}${c.raw.parked.since ? ` · ${ago(c.raw.parked.since)}` : ""}`, O.mutedFg]
        // A release with named steps: the one it's on (amber when it's waiting on you).
        : releaseNow(c.raw?.release_steps) ? (() => { const r = releaseNow(c.raw.release_steps);
            return [`Step ${r.i} of 8 · ${r.name}${r.state === "you" ? " · waiting on you" : r.state === "failed" ? " · failed" : ""}`, r.state === "you" ? O.needs : r.state === "failed" ? O.failed : O.fg + "b3"]; })()
        // (Not running: its face goes red instead, with Revive beside; the line keeps saying where it is.)
        : c.botDown ? [c.label ?? c.stage, O.mutedFg]
        : c.tracked ? [c.label, color]
        : [c.label ?? c.linearStatus ?? "Not started", O.mutedFg];
      now = h_flex().gap(8).items_center().min_w(0).min_h(24).text_size(T.xs)
        .child(c.stage === "shipping" ? svg("mods/pipeline-board/siren.svg").size(14).flex_none().text_color(O.failed).spin(700)
          : statusPie(c.phase, 14))
        // (The bot is its face, its name on hover: no name in the line.)
        .child(div().min_w(0).truncate().font_medium().text_color(doing[1]).child(doing[0]))
        .when(working, (el) => el.child(svg("mods/workspace-chrome/spinner.svg").size(10).flex_none().text_color(color).spin(900)))
        .child(div().flex_1())
        .when(Boolean(action), (el) => el.child(action))
        .when(!action && this.starting.has(c.id), (el) => el.child(div().flex_none().text_color(O.passive).child("Starting…")))
        .when(!action && Boolean(c.since) && c.tracked, (el) => el.child(div().flex_none().font_family(MONO).text_color(O.passive).child(ago(c.since))));
    }

    // The service and a Linear mismatch, quietly at the end.
    const foot = ((c.service && !(c.phase === "todo" && !c.tracked)) || linearOff) ? h_flex().gap(6).items_center().min_w(0).h(18)
      // What it touches (its service / repo), bottom left.
      .when(Boolean(c.service) && !(c.phase === "todo" && !c.tracked), (el) => el.child(div().min_w(0).truncate().font_family(MONO).text_size(T.xs).text_color(O.passive).child(c.service)))
      .child(div().flex_1())
      .when(Boolean(linearOff), (el) => el.child(div().id(`lin-${c.id}`).flex_none().text_size(T.xs).text_color(O.validating)
        .tooltip(String(c.raw?.linear_error ?? "Linear's status doesn't match")).child("Linear out of sync")))
      : null;

    // On hover, top right: Pause/Resume and Chat.
    const tool = (id, label, tip, onClick, on) => h_flex().id(id).flex_none().h(22).px(7).gap(4).items_center().rounded(R.sm)
      .border(1).border_color(on ? O.validating + "88" : O.input).bg(on ? O.validating + "22" : NEUTRAL[900])
      .text_size(T.xs).font_medium().text_color(on ? O.validating : O.mutedFg)
      .hover((st) => st.bg(O.muted).text_color(O.fg)).tooltip(tip)
      .on_click((_e, cx) => { cx.stop_propagation(); onClick(cx); })
      .child(label);
    const tools = h_flex().absolute().top(8).right(8).gap(4)
      .when(c.tracked && c.phase !== "todo" && c.phase !== "shipped", (el) => el.child(c.stage === "paused"
        ? tool(`pause-${c.id}`, "▶ Resume", "Resume its bots", (cx) => resumeTicket(c.id).then(() => this.reload(cx)), true)
        : tool(`pause-${c.id}`, "❚❚", "Pause its bots now", (cx) => pauseTicket(c.id).then(() => this.reload(cx)))))
      .when(Boolean(chat), (el) => el.child(tool(`chat-${c.id}`, "Chat", "Open this bot's chat", () => this.popChat(this.agentOf(c, chat)))));

    this.kbPush(c, this.colOf(c));
    return v_flex().id(`card-${c.id}`).relative()
      // The keyboard's cursor: a ring drawn over the card (the card sets its own border).
      .when(this.kbRing(c), (el) => squiggled(el, `kb-card-${c.id}`, (this.kbSz ??= {}), O.fg + "e6", { r: R.md, inset: 1.5, amp: 1.1, period: 11 })).flex_none().px(12).pt(10).pb(12).gap(8).rounded(R.md).bg(isLight() ? NEUTRAL[900] : O.cardHover)
      .border(1).border_color(c.you ? "#00000000" : O.cardEdge).shadow_sm()
      .cursor_pointer().hover((s) => s.bg(isLight() ? O.cardHover : NEUTRAL[800]))
      // (Pointing at it reads the ticket ahead, so a click opens it filled in.)
      .on_hover((h, cx) => { if (h) prefetchIssue(c.id); if (h ? this.cardHover !== c.id : this.cardHover === c.id) { this.cardHover = h ? c.id : null; cx.notify(); } })
      .on_click(() => this.openTicket(c))
      .when(c.you, (el) => el.on_size_change((size, cx) => {
        this.cardSz ??= {};
        const o = this.cardSz[c.id];
        if (!o || Math.abs(o.w - size.width) > 0.5 || Math.abs(o.h - size.height) > 0.5) { this.cardSz[c.id] = { w: size.width, h: size.height }; cx.notify(); }
      }))
      .when(Boolean(sz), (el) => el.child(wavyOutline(sz.w, sz.h, O.needs + "cc", { r: R.md, inset: 2, amp: 1.5, period: 12 })))
      .child(top)
      .child(div().text_size(T.base).font_medium().line_height(1.35).max_h(54).overflow_hidden().text_color(O.fg).child(twoLines(c.title, 120)))
      .when(chips.length > 0, (el) => el.child(h_flex().gap(6).flex_wrap().children(chips)))
      .child(now)
      .when(Boolean(foot), (el) => el.child(foot))
      ;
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
      edge: error ? O.failed : O.validating, face: this.face({ role: b.role, robot: b.robot, status: b.status }, 30), who: b.robot ?? JOB(b.role), tint: JOB_COLOR[b.role], where: c.id, title: c.title,
      text: error ? `${b.robot ?? JOB(b.role)} stopped with an error.` : `${b.robot ?? JOB(b.role)} is waiting for input in its session.`,
      onClick: () => this.popChat(this.agentOf(c, b.addr)),
      actions: [
        error ? ui.button(`resume-${c.id}`, "Resume", { variant: "default", onClick: (cx) => cx.spawn(async (cx) => {
          await sendBot(b.addr, "Your last response stopped on an error. Check how far you got (git, the PRs, workflow runs, the ledger) and carry on from there.");
          cx.notify();
        }) }) : null,
        ui.button(`stuck-open-${c.id}`, "Open chat", { variant: error ? "secondary" : "default", onClick: () => this.popChat(this.agentOf(c, b.addr)) }),
      ].filter(Boolean),
    });
  }

  // Dylan picked an answer: it goes to the bot that asked, and the flag clears.
  // An answer shows as sent straight away (the item turns into "✓ Sent: …"), before the bot and the
  // ledger catch up; kept 5 minutes, or until the ask is gone.
  markAnswered(key, text) { (this.answered ??= {})[key] = { text, at: Date.now() }; }
  wasAnswered(key) { const a = this.answered?.[key]; return a && Date.now() - a.at < 300000 ? a : null; }

  answer(c, text, cx) {
    const need = c.raw?.needs?.text ?? "";
    this.markAnswered(c.id, text);
    cx.notify();
    cx.spawn(async (cx) => {
      const to = c.raw?.needs?.from ?? c.agent;
      // Clear first (a moment), then hand the bot the answer: sending waits for a busy bot to take it,
      // which held the ask on the board for a minute.
      await exec(PIPE, ["clear", c.id]);
      cx.notify();
      // A contingent ticket merged early: its release hold first (release captains check it).
      if (/^merge early/i.test(text) && (c.raw?.needs?.deps ?? []).length) {
        await exec(PIPE, ["hold", c.id, ...c.raw.needs.deps.flatMap((d) => ["--after", d])]).catch(() => null);
      }
      // Parked (its bots put away while it waited on you): wake its shepherd with the answer.
      if (c.raw?.parked) await exec(PIPE, ["wake", c.id, `Dylan's answer to "${need}": ${text}`]).catch(() => null);
      else if (to) await sendBot(to, `Dylan's answer to "${need}": ${text}`);
    });
  }

  // Dylan did what the ticket asked: clear the flag and tell the bot that raised it, so it carries
  // on now instead of at its next check. (A ✋ stage, e.g. Ready to ship, isn't a flag: its own
  // action moves it on.)
  // An answer to a queen's project question (approve the PRD, the tech plan, the breakdown, …).
  answerHive(name, need, text, cx) {
    this.markAnswered(`h:${name}`, text);
    cx.notify();
    cx.spawn(async (cx) => {
      // (Clear first, then send: sending waits on a busy queen.)
      await exec(PIPE, ["hive", "clear", name]);
      this.refreshPlan(name, cx);
      cx.notify();
      await exec(PIPE, ["hive", "log", name, `Dylan: ${text} (${need.text})`]);
      if (need.from) await sendBot(need.from, `Dylan's answer to "${need.text}": ${text}`);
    });
  }

  needDone(c, cx) {
    const need = c.raw?.needs?.text ?? "";
    cx.spawn(async (cx) => {
      await exec(PIPE, ["clear", c.id]);
      const msg = `Dylan marked this done on the board: "${need}". Carry on from there (check it yourself if you need to).`;
      if (c.raw?.parked) await exec(PIPE, ["wake", c.id, msg]).catch(() => null);
      else if (c.agent) await sendBot(c.agent, msg);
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
        notify({ title: `Couldn't start ${c.id}`, body: this.pipeError.split("\n").pop(), level: "error" });
      } else {
        const re = new RegExp(`\\b${c.id}\\b`, "i");
        const session = adopt ? agents().find((a) => !a.address.includes("/") && (re.test(a.tab_name ?? "") || re.test(a.title ?? ""))) : null;
        const task = adopt ? `/shepherd ${c.id} adopt${session ? ` session ${session.address}` : ""}` : `/shepherd ${c.id}`;
        run("tab.new", { name: c.id, folder: WORK, argv: BOT_SH, task });
        this.starting.delete(c.id);
      }
      cx.notify();
    });
  }

  // Hand a service's Ready for Production tickets to a release lead in its own tab.
  release(service, cards, cx) {
    // One captain a release: a click while one is starting, or with one already running for these tickets,
    // opens that one instead (four once started in a minute, each asking Dylan the same thing).
    const termsNow = new Map(terminals().map((x) => [x.address, x.state]));
    const live = cards.map((c) => c.raw?.agents?.release).find((a) => a && termsNow.get(a) === "live");
    if (live) { const c = cards.find((x) => x.raw?.agents?.release === live); this.popChat({ addr: live, role: "release", who: c?.raw?.robots?.release ?? "Captain", robot: c?.raw?.robots?.release, ticket: c?.id, project: c?.project }); return; }
    const launched = shared("pipeline.releaseLaunch") ?? {};
    if (this.releasing.has(service) || Date.now() - (launched[service] ?? 0) < 5 * 60000) {
      notify({ title: `The ${service} release is already starting`, body: "Its captain opens in a new tab; give it a minute." });
      return;
    }
    setShared("pipeline.releaseLaunch", { ...launched, [service]: Date.now() });
    this.releasing.add(service);
    cx.notify();
    cx.spawn(async (cx) => {
      for (const c of cards) {
        if (c.tracked) continue;
        const r = await exec(PIPE, ["start", c.id, "--title", c.title ?? "", "--url", c.url ?? "", ...(c.service ? ["--service", c.service] : [])]);
        const s = r.code === 0 ? await exec(PIPE, ["set", c.id, "ready-for-prod"]) : r;
        if (s.code !== 0) { this.pipeError = (s.stderr || "pipe failed").trim(); this.releasing.delete(service);
          notify({ title: `Couldn't start the ${service} release`, body: this.pipeError.split("\n").pop(), level: "error" }); cx.notify(); return; }
      }
      const svc = service === "Unknown service" ? "unknown" : service;
      const resume = cards.some((c) => c.phase !== "ready");
      // (In the work folder Claude Code already trusts: started in home it stopped on "Do you trust this folder?".)
      run("tab.new", { name: `Release ${svc}`, folder: WORK, argv: BOT_SH, task: `/release-lead ${svc} ${cards.map((c) => c.id).join(" ")}${resume ? " resume" : ""}` });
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
    if (Date.now() - (this.panAt ?? 0) < 300) return; // the end of a drag across the board, not a click

    remember({ key: `ticket:${c.id}`, kind: "ticket", title: c.title ? `${c.id} · ${c.title}` : c.id, icon: "pipeline-board/icons/ticket", open: { ticket: c.id } });
    const t = c.raw;
    const rules = this.repos[t?.repo] ?? {};
    const prs = t?.prs ?? [];
    const prod = [...prs].reverse().find((p) => p.base === "master" || (p.base === "main" && p.url.includes("infra-application")));
    const mainPr = [...prs].reverse().find((p) => p.base === "main" || p.base === "master");
    let diff = null;
    if (RELEASE_PHASES.has(c.phase) && c.phase !== "ready" && prod) {
      diff = { ticket: c.id, tickets: this.shipGroup(c), pr: prod.url, terminal: t.agents?.release, action: c.stage === "ready-to-ship" ? "ship" : null };
    } else if (rules.alpha === "alpha-pr" && c.phase !== "approval" && prs.some((p) => p.base === "alpha")) {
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
    // The ticket opens in the main panel as its page (⌘[ or the mouse's back button returns); its
    // session and changes open beside it as right-panel tabs, and hiding one closes its tab.
    const ticket = { id: c.id, title: c.title, url: c.url, linearStatus: c.linearStatus };
    const shown = this.ticketCenter(ticket, overview);
    const who = c.agent ? { addr: c.agent, who: t?.robots?.[Object.entries(t?.agents ?? {}).find(([, a]) => a === c.agent)?.[0]] ?? "Session" } : null;
    const tabs = [
      [Boolean(diff), showDiff, { kind: "diff", title: "Changes", props: diff }],
      [Boolean(who), session, { kind: "terminal", agent: who }],
    ];
    for (const [has, want, view] of tabs) {
      if (!has) continue;
      if (want) this.openSide("right", view);
      else if (rightTabs().tabs.some((x) => x.key === tabKey(view))) this.closeTab(tabKey(view));
    }
    return shown;
  }

  // The tickets that ship together with this one: same captain, all ready to ship.
  shipGroup(c) {
    const lead = c.raw?.agents?.release;
    return this.tickets.filter((x) => x.id === c.id || (lead && x.agents?.release === lead && x.stage === "ready-to-ship")).map((x) => x.id);
  }

  // A ticket whose bots are gone (Herdr closed, a crash): bring its shepherd back.
  revive(c, cx) {
    this.reviving ??= new Set();
    this.reviving.add(c.id);
    cx.notify();
    cx.spawn(async (cx) => {
      const r = await exec(PIPE, ["revive", c.id]);
      this.error = r.code === 0 ? null : `${c.id}: ${(r.stderr || r.stdout).trim()}`;
      this.reviving.delete(c.id);
      await this.load();
      cx.notify();
    });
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
    // (Was the terminal dashboard: now that terminal as a tab in the right panel.)
    const t = agents().find((x) => x.address === address);
    return this.openSide("right", { kind: "terminal", agent: { addr: address, who: t?.title || t?.tab_name || "Terminal" } });
    showDash();
    if (panes().some((p) => p.terminal === address)) return run("pane.focus", { terminal: address });
    run("terminal.keep", { terminal: address });
    this.pendingFocus = address;
  }

  openDraft(c) {
    openModal({ mod: "pipeline-board", kind: "dialog", frame: "none", width: 560, height: 420, props: { draft: { id: c.id, ...c.draft } } });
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
      if (r.code === 0) closeModal(props().overlay);
      else { this.copyError = (r.stderr || r.stdout).trim(); cx.notify(); }
    });
    return fadeUp(v_flex().size_full().p(20).gap(12).rounded(R.card).bg(NEUTRAL[900]).border(1).border_color(O.border).text_size(T.base).text_color(t.foreground), this.shown)
      .child(h_flex().items_center().gap(8)
        .child(div().font_semibold().child(`${d.id} · Slack draft`))
        .child(div().flex_1())
        .child(div().text_size(T.xs).text_color(t.dim).child(d.thread ? `${CHANNEL[d.channel] ?? `#${d.channel}`}, in the thread` : CHANNEL[d.channel] ?? `#${d.channel}`)))
      .child(div().id("draft-body").flex_1().min_h(0).p(12).rounded(R.sm).border(1).border_color(t.input).bg(t.background).overflow_y_scrollbar()
        .child(this.editing
          ? Textarea.new(this.editor).size_full().text_size(T.base)
          : html ? TextView.html("draft-preview", text).selectable(true).on_link_click((url) => openLink(url)).text_size(T.md) : TextView.markdown("draft-preview", text).selectable(true).on_link_click((url) => openLink(url)).text_size(T.md)))
      .when(Boolean(this.copyError), (el) => el.child(div().text_size(T.xs).text_color(t.blocked).child(this.copyError)))
      .child(h_flex().gap(8).justify_end()
        .child(this.button(t, "post", "Post", null, "Needs the Slack app; copy it for now"))
        .child(this.button(t, "edit", this.editing ? "Preview" : "Edit", (cx) => {
          if (this.editing) this.text = this.editor.value();
          else this.editor.set_value(text);
          this.editing = !this.editing;
          cx.notify();
        }))
        .child(this.button(t, "close", "Close", () => closeModal(props().overlay)))
        .child(div().id("copy").px(10).h(24).rounded(R.sm).flex().items_center().text_size(T.sm).font_semibold().cursor_pointer()
          .bg(t.solid ?? t.foreground).text_color(t.solid_foreground ?? t.background)
          .on_click((_e, cx) => copy(cx))
          .child("Copy")));
  }
}

// Pages and pieces kept in their own files, as methods on the board.
Object.assign(PipelineBoard.prototype, assistantsMethods, projectsMethods, needsPageMethods, topbarMethods, rightTabsMethods, allTicketsMethods, panelCtlMethods, lookMethods, codeTabMethods, remoteMethods, liveMethods, islandMethods, weatherMethods, systemMethods, quickLinksMethods, calendarMethods);
