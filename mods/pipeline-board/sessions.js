// Agents: every Claude Code session (desk sessions: ~/.claude/projects), this conversation too. The
// page lists them by day with a search; opening one shows its conversation (desk transcript, the last
// few hundred messages; a session active right now refreshes as it goes). Continue in Herdr resumes a
// quiet session (claude --resume) in a Herdr terminal and opens it in the centre chat view.
import { div, svg, image } from "gpui-kit";
import { v_flex, h_flex, Input, Textarea, Popup } from "gpui-base";
import { exec, shared, setShared, terminals, home } from "herdr";
import { O, T, R, MONO, N as NEUTRAL, isLight } from "./look.js";
import * as ui from "./ui.js";
import { DESK } from "./home.js";
import { markdown } from "./md.js";
import { wavyOutline, squiggled, railed, squiggleDots } from "./squiggle.js";

function ago(iso) {
  if (!iso) return "";
  const m = Math.floor((Date.now() - Date.parse(iso)) / 60000);
  if (m < 1) return "now";
  if (m < 60) return `${m}m`;
  const h = Math.floor(m / 60);
  return h < 24 ? `${h}h` : `${Math.floor(h / 24)}d`;
}
// When a message was sent, for its hover: today "2:41 PM", else "Nov 18, 2:41 PM".
const when = (iso) => {
  if (!iso || iso === "Z") return "";
  const d = new Date(iso);
  if (isNaN(d)) return "";
  const time = d.toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });
  return d.toDateString() === new Date().toDateString() ? time : `${d.toLocaleDateString([], { month: "short", day: "numeric" })}, ${time}`;
};
// Open sessions: the tabs (shared, so the nav lists them too). Opening one adds it and shows it;
// closing its tab shows the next one, or the list when none is left.
export function openSession(s) {
  const open = (shared("pipeline.sessOpen") ?? []).filter((x) => x.id !== s.id);
  setShared("pipeline.sessOpen", [...open, { id: s.id, title: s.title, active: Boolean(s.active) }].slice(-12));
  setShared("pipeline.sessSel", s.id);
}
// Pinned sessions: kept at the top of the list, the tabs and the nav (shared state is saved).
export const pinned = () => shared("pipeline.sessPinned") ?? [];
export function togglePin(s) {
  const p = pinned();
  setShared("pipeline.sessPinned", p.some((x) => x.id === s.id) ? p.filter((x) => x.id !== s.id) : [...p, { id: s.id, title: s.title }]);
}
export function closeSession(id) {
  const open = (shared("pipeline.sessOpen") ?? []).filter((x) => x.id !== id);
  setShared("pipeline.sessOpen", open);
  if (shared("pipeline.sessSel") === id) setShared("pipeline.sessSel", open[open.length - 1]?.id ?? null);
}
const folder = (cwd) => String(cwd ?? "").split("/").filter(Boolean).slice(-1)[0] ?? "";

// The list, refreshed when it's 30 s old; shared (slim) for the nav.
export function loadSessions(view, cx, force = false) {
  if (view.sessLoading || (!force && Date.now() - (view.sessAt ?? 0) < 30000)) return;
  view.sessLoading = true;
  cx.spawn(async (cx) => {
    const r = await exec(DESK, ["sessions"], { timeout: 60000 }).catch(() => null);
    view.sessLoading = false;
    view.sessAt = Date.now();
    if (r?.code === 0) {
      try {
        view.sessions = JSON.parse(r.stdout);
        setShared("pipeline.sessions", view.sessions.slice(0, 20).map(({ id, title, at, active }) => ({ id, title, at, active })));
      } catch {}
    }
    cx.notify();
  });
}

function loadTranscript(view, id, cx) {
  view.tr = { id, loading: !view.tr || view.tr.id !== id, data: view.tr?.id === id ? view.tr.data : null };
  cx.spawn(async (cx) => {
    const r = await exec(DESK, ["transcript", id, "250"], { timeout: 60000 }).catch(() => null);
    if (view.tr?.id !== id) return;
    view.tr = { id, at: Date.now(), data: r?.code === 0 ? JSON.parse(r.stdout) : null, error: r?.code === 0 ? null : (r?.stderr || "couldn't read it").trim() };
    cx.notify();
  });
}

// The Herdr terminal a session runs in, when it was continued here.
// A pipeline bot (queen, shepherd, builder, QA) runs in its own terminal: the board records which one
// when it opens the bot's session (shared, so every panel knows).
export const herdrTerm = (id) => {
  const addr = (shared("pipeline.sessAddr") ?? {})[id];
  return terminals().find((x) => x.state === "live" && (x.name === `claude-${String(id).slice(0, 8)}` || (addr && x.address === addr))) ?? null;
};
export function bindTerm(id, addr) {
  const all = shared("pipeline.sessAddr") ?? {};
  if (addr && all[id] !== addr) setShared("pipeline.sessAddr", { ...all, [id]: addr });
}

// Continue: the session runs in a Herdr terminal and stays on this page, which then talks to it (the
// box sends to the terminal; the conversation refreshes as it answers). Its raw terminal is a button away.
function continueSession(view, s, cx, prompt = null) {
  const mine = herdrTerm(s.id);
  if (mine) {
    if (prompt) exec("hc", ["send", mine.address, prompt]).then(() => { view.trFast = Date.now(); }).catch(() => null);
    return;
  }
  view.sessBusy = s.id;
  view.sessError = null;
  cx.notify();
  cx.spawn(async (cx) => {
    const shell = ["zsh", "-lic", 'exec "$@"', "zsh"];
    const r = await exec("hc", ["run", "--bg", "--json", "--outlive-parent", "--name", `claude-${s.id.slice(0, 8)}`, "--cwd", s.cwd ?? "~", ...shell, "claude", "--resume", s.id, ...(prompt ? [prompt] : [])]).catch((e) => ({ code: 1, stderr: String(e) }));
    view.sessBusy = null;
    let addr = null;
    try { addr = JSON.parse(r.stdout).address; } catch {}
    if (!addr) { view.sessError = (r.stderr || "couldn't start it").trim(); cx.notify(); return; }
    view.sessAt = 0;
    view.trFast = Date.now();
    cx.notify();
  });
}

// New chat: a fresh Claude Code session in a Herdr terminal (named like a continued one, so this page
// talks to it), started in `cwd` with an id we pick, and opened as a tab straight away.
function newChat(view, cx, cwd) {
  view.newMenu = false;
  view.sessBusy = "new";
  view.sessError = null;
  cx.notify();
  cx.spawn(async (cx) => {
    const id = ((await exec("uuidgen", []).catch(() => null))?.stdout ?? "").trim().toLowerCase();
    if (!id) { view.sessBusy = null; view.sessError = "couldn't make a session id"; cx.notify(); return; }
    const shell = ["zsh", "-lic", 'exec "$@"', "zsh"];
    const r = await exec("hc", ["run", "--bg", "--json", "--outlive-parent", "--name", `claude-${id.slice(0, 8)}`, "--cwd", cwd, ...shell, "claude", "--session-id", id]).catch((e) => ({ code: 1, stderr: String(e) }));
    view.sessBusy = null;
    let addr = null;
    try { addr = JSON.parse(r.stdout).address; } catch {}
    if (!addr) { view.sessError = (r.stderr || "couldn't start it").trim(); cx.notify(); return; }
    (view.newChats ??= new Set()).add(id);
    view.trFast = Date.now();
    view.sessAt = 0;
    openSession({ id, title: `New chat · ${folder(cwd)}`, active: true });
    cx.notify();
  });
}

export function sessionsPage(view, cx) {
  if (cx) loadSessions(view, cx);
  const sel = shared("pipeline.sessSel");
  if (sel) return transcriptPage(view, cx, sel);
  const all = view.sessions ?? [];
  const q = (view.sessSearch?.value?.() ?? "").trim().toLowerCase();
  const list = q ? all.filter((s) => `${s.title} ${s.cwd} ${s.first ?? ""} ${s.last ?? ""}`.toLowerCase().includes(q)) : all;
  const day = (iso) => {
    const d = new Date(iso), now = new Date();
    const days = Math.floor((new Date(now.toDateString()) - new Date(d.toDateString())) / 86400000);
    return days <= 0 ? "Today" : days === 1 ? "Yesterday" : days < 7 ? "This week" : "Earlier";
  };
  const pins = new Set(pinned().map((x) => x.id));
  const folders = [...new Set(all.map((x) => x.cwd).filter(Boolean))].slice(0, 8);
  const groups = ["Today", "Yesterday", "This week", "Earlier"].map((g) => [g, list.filter((s) => day(s.at) === g)]).filter(([, l]) => l.length);
  const row = (s) => h_flex().id(`ss-${s.id}`).gap(12).items_center().px(10).py(9).rounded(R.md).cursor_pointer().hover((st) => st.bg(NEUTRAL[800]))
    .on_click(() => openSession(s))
    .child(div().size(8).flex_none().rounded_full().bg(s.active ? O.ready : NEUTRAL[700]))
    .child(v_flex().flex_1().min_w(0)
      .child(div().truncate().text_size(T.base).font_medium().text_color(O.fg).child(s.title))
      .child(div().truncate().text_size(T.xs).text_color(O.mutedFg).child(`${folder(s.cwd)}${s.branch && s.branch !== "HEAD" ? ` · ${s.branch}` : ""}${s.subagents ? ` · ${s.subagents} subagent${s.subagents === 1 ? "" : "s"}` : ""}${s.last ? ` · “${s.last}”` : ""}`)))
    .child(div().flex_none().text_size(T.xs).text_color(O.passive).child(s.active ? "active" : ago(s.at)))
    .child(div().id(`ssb-${s.id}`).size(24).flex_none().rounded_full().flex().items_center().justify_center().cursor_pointer()
      .text_color(O.passive).hover((st) => st.bg(O.hover).text_color(O.fg)).tooltip("Open beside")
      .on_click((_e, cx) => { cx.stop_propagation(); openBeside(s); })
      .child(svg("mods/workspace-chrome/panel-right.svg").size(13)))
    .child(div().id(`ssp-${s.id}`).size(24).flex_none().rounded_full().flex().items_center().justify_center().cursor_pointer()
      .text_color(pins.has(s.id) ? O.gold : O.passive).hover((st) => st.bg(O.hover).text_color(O.fg)).tooltip(pins.has(s.id) ? "Unpin" : "Pin")
      .on_click((_e, cx) => { cx.stop_propagation(); togglePin(s); cx.notify(); })
      .child(svg(`mods/workspace-chrome/${pins.has(s.id) ? "pin-off" : "pin"}.svg`).size(13)));
  // (No bottom bar on Agents: the list runs to the bottom.)
  return v_flex().flex_1().min_h(0).px(view.narrow?.() ? 12 : 20).pt(8).pb(16).gap(10)
    .child(tabs(view, null))
    // (Keys reach the box around the input: each one redraws the list with the new search.)
    .child(h_flex().w_full().max_w(860).flex_none().gap(10).items_center().relative()
    .child(h_flex().id("ss-search").flex_1().h(40).px(12).gap(10).items_center().rounded(R.lg)
      .bg(NEUTRAL[900] + "e6").border(1).border_color(O.cardEdge).shadow_sm()
      .on_key_up((_e, cx) => cx.notify())
      .child(svg("mods/workspace-chrome/search.svg").size(15).flex_none().text_color(O.mutedFg))
      .child(Input.new(view.sessSearch).flex_1().h_full().text_size(T.base).text_color(O.fg))
      .when(Boolean(view.sessSearch?.value?.()), (el) => el.child(div().id("ss-clear").size(22).flex_none().rounded_full().flex().items_center().justify_center()
        .cursor_pointer().text_color(O.mutedFg).hover((st) => st.bg(O.hover).text_color(O.fg))
        .on_click((_e, cx) => { view.sessSearch.set_value?.(""); cx.notify(); })
        .child(svg("mods/workspace-chrome/x.svg").size(12)))))
      // Where it runs: the folders of your recent sessions, in a Popup (painted above the whole window;
      // an absolute box here was drawn under the session list). A press outside closes it.
      .child(Popup.new("ss-new-pop", ui.button("ss-new", view.sessBusy === "new" ? "Starting…" : "＋ New chat", { variant: "default", size: "sm",
        onClick: view.sessBusy === "new" ? null : (cx) => { view.newMenu = !view.newMenu; cx.notify(); } })).anchor("top_right")
      .when(Boolean(view.newMenu), (el) => el.content(v_flex().id("ss-new-menu").mt(6).w(320).p(6).gap(2)
        .rounded(R.card).bg(O.card).border(1).border_color(O.cardEdge).shadow_lg()
        .on_mouse_down_out((_e, cx) => { view.newMenu = false; cx.notify(); })
        .child(div().px(8).pt(6).pb(4).child(ui.label("START IN")))
        .children(folders.map((cwd, i) => h_flex().id(`ss-nf-${i}`).h(36).px(8).gap(10).items_center().rounded(R.md).cursor_pointer()
          .hover((st) => st.bg(O.hover)).on_click((_e, cx) => newChat(view, cx, cwd))
          .child(svg("mods/workspace-chrome/folder.svg").size(14).flex_none().text_color(O.mutedFg))
          .child(v_flex().flex_1().min_w(0)
            .child(div().truncate().text_size(T.base).text_color(O.fg).child(folder(cwd) || "~"))
            .child(div().truncate().text_size(T.xs).text_color(O.passive).child(cwd.replace(/^\/Users\/[^/]+/, "~"))))))))))
    .when(Boolean(view.sessError), (el) => el.child(div().text_size(T.sm).text_color(O.failed).child(view.sessError)))
    .child(v_flex().id("ss-list-frame").flex_1().min_h(0).w_full().max_w(860).p(6).rounded(R.lg).bg(NEUTRAL[900] + "e6").border(1).border_color(O.cardEdge)
      .child(v_flex().id("ss-list").flex_1().min_h(0).gap(2).overflow_y_scrollbar()
      .when(!all.length, (el) => el.child(div().p(20).text_size(T.base).text_color(O.mutedFg).child(view.sessLoading ? "Reading your sessions…" : "No sessions yet.")))
      .children(groups.flatMap(([g, l]) => [h_flex().px(8).pt(10).pb(4).gap(8).child(ui.label(g.toUpperCase()))
        .child(div().font_family(MONO).text_size(T.xs).text_color(O.passive).child(String(l.length))), ...l.map(row)]))));
}

// The open sessions as tabs: All, then each open one (× closes it).
function tabs(view, id) {
  const open = shared("pipeline.sessOpen") ?? [];
  const tab = (key, label, on, onClick, close, live) => h_flex().id(`st-${key}`).h(32).max_w(220).pl(12).pr(close ? 6 : 12).gap(6).items_center().rounded(R.md).cursor_pointer()
    .when(on, (el) => el.bg(NEUTRAL[900] + "f2").border(1).border_color(O.cardEdge)).when(!on, (el) => el.text_color(O.ink + "b3").hover((st) => st.bg(O.ink + "14")))
    .on_click(() => onClick())
    .when(Boolean(live), (el) => el.child(div().size(6).flex_none().rounded_full().bg(O.ready)))
    .child(div().min_w(0).truncate().text_size(T.sm).font_medium().text_color(on ? O.fg : O.ink + "cc").child(label))
    .when(Boolean(close), (el) => el.child(div().id(`stx-${key}`).size(18).flex_none().rounded_full().flex().items_center().justify_center()
      .text_color(on ? O.mutedFg : O.ink + "99").hover((st) => st.bg(O.hover).text_color(O.fg))
      .on_click((_e, cx) => { cx.stop_propagation(); close(); cx.notify(); })
      .child(svg("mods/workspace-chrome/x.svg").size(10))));
  return h_flex().id("st-strip").flex_none().gap(4).items_center().overflow_x_scroll()
    .child(tab("all", "All sessions", !id, () => setShared("pipeline.sessSel", null), null, false))
    .children(pinned().map((x) => tab(`p-${x.id}`, `📌 ${x.title}`, id === x.id, () => setShared("pipeline.sessSel", x.id), null, (open.find((o) => o.id === x.id) ?? {}).active)))
    .children(open.filter((x) => !pinned().some((p) => p.id === x.id)).map((x) => tab(x.id, x.title, id === x.id, () => setShared("pipeline.sessSel", x.id), () => closeSession(x.id), x.active)));
}

// A session's subagents (desk subagents), loaded once per session and every 10 s while one runs.
function loadSubs(view, id, cx) {
  view.subs ??= {};
  const have = view.subs[id];
  if (have?.loading || (have && Date.now() - have.at < (have.list?.some((x) => x.active) ? 10000 : 60000))) return;
  view.subs[id] = { ...(have ?? {}), loading: true };
  cx.spawn(async (cx) => {
    const r = await exec(DESK, ["subagents", id], { timeout: 30000 }).catch(() => null);
    let list = [];
    try { list = JSON.parse(r?.stdout ?? "[]"); } catch {}
    view.subs[id] = { at: Date.now(), list };
    cx.notify();
  });
}

// Opens a session in the right panel, beside the page.
export function openBeside(s) {
  setShared("pipeline.sideOp", { op: "open", side: "right", view: { kind: "session", id: s.id, title: s.title }, at: Date.now() });
}

// `pane`: drawn in a side panel (no tabs or header card padding; the panel's header names it).
// Images for the message box live in the app's folder (image() only draws from there), but outside
// the mod's own folder: a new file there makes Herdr reload the mod, which dropped the waiting images.
const IMG_DIR = () => `${home()}/.config/herdr-app/hive-images`;
const IMG_REL = "hive-images";
const imgName = (ext = "png") => `out-${Date.now()}-${Math.random().toString(36).slice(2, 7)}.${ext}`;
// The clipboard's image (PNG, or TIFF turned into PNG); pbpaste can't read images.
const READ_CLIPBOARD = `ObjC.import("AppKit");
function run(argv) {
  var board = $.NSPasteboard.generalPasteboard;
  var data = board.dataForType("public.png");
  if (data.isNil()) {
    var tiff = board.dataForType("public.tiff");
    if (tiff.isNil()) return "none";
    var rep = $.NSBitmapImageRep.imageRepWithData(tiff);
    if (rep.isNil()) return "none";
    data = rep.representationUsingTypeProperties($.NSBitmapImageFileTypePNG, $.NSDictionary.dictionary);
  }
  return data.writeToFileAtomically(argv[0], true) ? "ok" : "none";
}`;
function pasteImage(view, cx) {
  cx.spawn(async (cx) => {
    const name = imgName();
    await exec("mkdir", ["-p", IMG_DIR()]);
    const r = await exec("osascript", ["-l", "JavaScript", "-e", READ_CLIPBOARD, `${IMG_DIR()}/${name}`]).catch(() => null);
    if (r?.code === 0 && r.stdout.trim() === "ok") view.sessImages = [...(view.sessImages ?? []), { abs: `${IMG_DIR()}/${name}`, rel: `${IMG_REL}/${name}` }];
    cx.notify();
  });
}
// Attach: macOS's file picker for images; each is copied into the folder above.
function pickImages(view, cx) {
  cx.spawn(async (cx) => {
    const r = await exec("osascript", ["-e", 'set fs to choose file with prompt "Attach images" of type {"public.image"} with multiple selections allowed',
      "-e", 'set out to ""', "-e", "repeat with f in fs", "-e", "set out to out & POSIX path of f & linefeed", "-e", "end repeat", "-e", "return out"]).catch(() => null);
    if (r?.code !== 0) return; // cancelled
    await exec("mkdir", ["-p", IMG_DIR()]);
    const added = [];
    for (const src of r.stdout.split("\n").map((x) => x.trim()).filter(Boolean)) {
      const ext = (src.split(".").pop() || "png").toLowerCase().replace(/[^a-z0-9]/g, "") || "png";
      const name = imgName(ext);
      const c = await exec("cp", [src, `${IMG_DIR()}/${name}`]).catch(() => null);
      if (c?.code === 0) added.push({ abs: `${IMG_DIR()}/${name}`, rel: `${IMG_REL}/${name}` });
    }
    view.sessImages = [...(view.sessImages ?? []), ...added];
    cx.notify();
  });
}

// The / commands a folder's sessions can use (desk commands: Claude Code's own list, cached per folder).
function loadCommands(view, cwd, cx) {
  view.cmds ??= {};
  if (!cwd || view.cmds[cwd]) return;
  view.cmds[cwd] = { list: [], loading: true };
  cx.spawn(async (cx) => {
    const r = await exec(DESK, ["commands", cwd], { timeout: 40000 }).catch(() => null);
    let list = [];
    try { list = JSON.parse(r?.stdout || "[]"); } catch {}
    view.cmds[cwd] = { list, loading: false };
    cx.notify();
  });
}
// What's typed is a bare /command being written: the menu's matches, best first (starts with, then contains).
function commandMatches(view, cwd, text) {
  const m = /^\/(\S*)$/.exec(text);
  if (!m) return null;
  const q = m[1].toLowerCase();
  const list = view.cmds?.[cwd]?.list ?? [];
  const hits = list.map((c) => ({ c, at: c.name.slice(1).toLowerCase().indexOf(q) })).filter((x) => x.at >= 0);
  hits.sort((a, b) => (a.at === 0 ? 0 : 1) - (b.at === 0 ? 0 : 1) || a.c.name.length - b.c.name.length || a.c.name.localeCompare(b.c.name));
  return hits.map((x) => x.c).slice(0, 8);
}

// The chat's playful colours: tool calls lagoon, more/latest sky, moving around (earlier, subagents) plum.
// (Tool calls faded: a washed-out lagoon, quieter than the things you click.) Light mode gets deeper
// shades of the same colours, so they still read on white cards.
const chatColors = () => (isLight()
  ? { TOOLS: "#5b7a77", MORE: "#0284c7", NAV: "#9333ea", EMBER: "#d97706" }
  : { TOOLS: "#7f9e9b", MORE: "#7dd3fc", NAV: "#c084fc", EMBER: "#f59e0b" });
// Each tool's icon (a run of tool calls shows the kinds it used; each call its own).
const TOOL_ICON = { Bash: "workspace-chrome/terminal", BashOutput: "workspace-chrome/terminal", Read: "workspace-chrome/file-text",
  Edit: "workspace-chrome/square-pen", MultiEdit: "workspace-chrome/square-pen", Write: "workspace-chrome/square-pen", NotebookEdit: "workspace-chrome/square-pen",
  Grep: "workspace-chrome/search", Glob: "workspace-chrome/files", ToolSearch: "workspace-chrome/search", WebSearch: "workspace-chrome/search",
  WebFetch: "workspace-chrome/layers", Agent: "pipeline-board/icons/bot", Task: "pipeline-board/icons/bot", Skill: "workspace-chrome/layers",
  TodoWrite: "workspace-chrome/circle-check", SendMessage: "pipeline-board/icons/slack", Artifact: "workspace-chrome/monitor" };
const toolOf = (line) => {
  const m = /^⚙ ([^:]+):\s?(.*)$/.exec(line) ?? [null, "", line.replace(/^⚙ /, "")];
  const name = m[1].trim();
  const icon = TOOL_ICON[name] ?? (name.startsWith("mcp__") ? "workspace-chrome/server" : "workspace-chrome/settings");
  return { name: name.startsWith("mcp__") ? name.split("__").slice(1).join(" · ") : name, what: m[2], icon };
};

export function transcriptPage(view, cx, id, { pane = false } = {}) {
  view.bubSz ??= {}; // squiggles' measured sizes
  const { TOOLS, MORE, NAV, EMBER } = chatColors();
  const s = (view.sessions ?? []).find((x) => x.id === id) ?? view.tr?.data?.session ?? { id, title: "Session" };
  // Load on open; an active session refreshes every 5 s while it's shown.
  const every = Date.now() - (view.trFast ?? 0) < 120000 ? 1500 : 5000;
  // While it's live, wake again after `every` to look for new messages (a page nobody touches redraws on its own).
  if (cx && (s.active || herdrTerm(id)) && !view.trPoll) view.trPoll = cx.timer.after(every, (cx) => { view.trPoll = null; cx.notify(); });
  if (cx && (view.tr?.id !== id || ((s.active || herdrTerm(id)) && Date.now() - (view.tr?.at ?? 0) > every && !view.tr?.loading)))
    view.trTimer = cx.timer.after(0, (cx) => loadTranscript(view, id, cx)); // (kept: a dropped timer is cancelled)
  const isSub = id.includes("/");
  if (cx && !isSub) view.subTimer = cx.timer.after(0, (cx) => loadSubs(view, id, cx));
  const subs = isSub ? [] : view.subs?.[id]?.list ?? [];
  const subOpen = view.subsOpen ?? false;
  const subStrip = isSub
    ? h_flex().id("ss-parent").flex_none().px(8).py(8).gap(8).items_center().border_b(1).border_color(O.border).text_size(T.sm)
      .child(div().text_color(O.mutedFg).child(`Subagent · ${view.tr?.data?.session?.type ?? "agent"}`))
      .child(div().flex_1())
      .child(div().id("ss-to-parent").text_color(O.working).cursor_pointer().hover((st) => st.text_color(O.fg))
        .on_click(() => { const p = (view.sessions ?? []).find((x) => x.id === id.split("/")[0]); openSession(p ?? { id: id.split("/")[0], title: "Parent session" }); })
        .child("↑ Parent session"))
    : subs.length ? v_flex().id("ss-subs").flex_none().px(8).py(6).gap(4).border_b(1).border_color(O.border)
      .child(h_flex().child(squiggled(h_flex().id("ss-subs-h").h(26).px(12).gap(8).items_center().rounded_full().cursor_pointer().bg(NAV + "14")
        .text_size(T.sm).text_color(NAV).hover((st) => st.bg(NAV + "2b"))
        .on_click((_e, cx) => { view.subsOpen = !subOpen; cx.notify(); })
        .child(div().child(`🤖 ${subs.length} subagent${subs.length === 1 ? "" : "s"}`))
        .child(div().child(subOpen ? "▾" : "▸"))
        .when(subs.some((x) => x.active), (el) => el.child(h_flex().gap(5).items_center().child(div().size(6).rounded_full().bg(O.ready))
          .child(div().text_color(O.ready).child(`${subs.filter((x) => x.active).length} running`)))), "subs", view.bubSz, NAV + "b3", { r: 13, amp: 1, period: 10 })))
      .when(subOpen, (el) => el.children(subs.map((x) => h_flex().id(`sub-${x.id}`).gap(10).items_center().px(6).py(5).rounded(R.md).cursor_pointer()
        .hover((st) => st.bg(NEUTRAL[800]))
        .on_click(() => openSession({ id: x.id, title: x.title, active: x.active }))
        .child(div().size(7).flex_none().rounded_full().bg(x.active ? O.ready : NEUTRAL[700]))
        .child(div().flex_1().min_w(0).truncate().text_size(T.sm).text_color(O.fg).child(x.title))
        .child(div().flex_none().font_family(MONO).text_size(T.xs).text_color(O.passive).child(x.type))
        .child(div().flex_none().text_size(T.xs).text_color(O.passive).child(x.active ? "running" : ago(x.at))))))
    : null;
  // Watching an active session: re-check every 5 s whether it's still running elsewhere, so the
  // message box unlocks a few seconds after it's closed there.
  if (cx && s.active && Date.now() - (view.sessAt ?? 0) > 5000) view.sessCheck = cx.timer.after(0, (cx) => loadSessions(view, cx, true));
  const read = view.tr?.id === id ? view.tr?.data?.messages ?? [] : [];
  // What you just sent shows at once (faded) until the transcript has it: a message of yours from
  // after you pressed Send replaces it. (Dropped after 2 minutes in case it never lands.)
  view.sentPending ??= {};
  const lastMine = Math.max(0, ...read.filter((m) => m.role === "user").map((m) => Date.parse(m.at) || 0));
  view.sentPending[id] = (view.sentPending[id] ?? []).filter((p) => lastMine < p.sentAt - 3000 && Date.now() - p.sentAt < 120000);
  const all = [...read, ...view.sentPending[id].map((p) => ({ role: "user", text: p.text, at: new Date(p.sentAt).toISOString(), images: p.images, pending: true }))];
  // The latest 80 messages (Load earlier adds 80 more); runs of tool calls fold into one line.
  view.trShow ??= {};
  const shown = view.trShow[id] ?? 80;
  const msgs = all.slice(-shown);
  const items = [];
  for (const m of msgs) {
    const tool = m.role === "assistant" && m.text.split("\n").every((l) => l.startsWith("⚙ "));
    const last = items[items.length - 1];
    if (tool && last?.tools) last.tools.push(...m.text.split("\n"));
    else if (tool) items.push({ tools: m.text.split("\n") });
    else items.push(m);
  }
  const busy = view.sessBusy === id;
  const tail = items[items.length - 1];
  const working = Boolean(s.active || herdrTerm(id)) && !isSub && Boolean(tail) && !view.tr?.loading
    && (Boolean(tail.tools) || Boolean(tail.pending) || (tail.role === "user" && tail.kind !== "command"));
  // The card's top bar: ‹ back, the title with its folder · branch · when under it, and the state or
  // Continue on the right. (Folder only; the full path on hover.)
  const header = v_flex().flex_none().gap(6).px(8).pt(6).pb(12).border_b(1).border_color(O.border)
    .child(h_flex().gap(10).items_center()
      .when(!pane, (el) => el.child(div().id("ss-back").size(30).flex_none().rounded_full().flex().items_center().justify_center().cursor_pointer()
        .text_color(O.mutedFg).hover((st) => st.bg(O.hover).text_color(O.fg)).tooltip("All sessions")
        .on_click(() => setShared("pipeline.sessSel", null))
        .child(svg("mods/workspace-chrome/chevron-left.svg").size(16))))
      .child(v_flex().flex_1().min_w(0).gap(2)
        .child(div().truncate().text_size(T.md).font_semibold().text_color(O.fg).child(s.title))
        .child(div().id("ss-where").truncate().text_size(T.xs).text_color(O.mutedFg).tooltip(s.cwd ?? "")
          .child(`${folder(s.cwd)}${s.branch && s.branch !== "HEAD" ? ` · ${s.branch}` : ""} · ${s.active ? "active now" : `${ago(s.at)} ago`}`)))
      .when(!pane, (el) => el.child(div().id("ss-beside").size(30).flex_none().rounded_full().flex().items_center().justify_center().cursor_pointer()
        .text_color(O.mutedFg).hover((st) => st.bg(O.hover).text_color(O.fg)).tooltip("Open beside (right panel)")
        // Moving it beside: its tab closes here and the main area goes back to All sessions.
        .on_click(() => { openBeside(s); closeSession(s.id); setShared("pipeline.sessSel", null); })
        .child(svg("mods/workspace-chrome/panel-right.svg").size(14))))
      .child(div().id("ss-pin").size(30).flex_none().rounded_full().flex().items_center().justify_center().cursor_pointer()
        .text_color(pinned().some((x) => x.id === s.id) ? O.gold : O.mutedFg).hover((st) => st.bg(O.hover).text_color(O.fg))
        .tooltip(pinned().some((x) => x.id === s.id) ? "Unpin" : "Pin")
        .on_click((_e, cx) => { togglePin(s); cx.notify(); })
        .child(svg("mods/workspace-chrome/pin.svg").size(14)))
      .when(!isSub && !s.active && !herdrTerm(s.id), (el) => el.child(ui.button("ss-continue", busy ? "Starting…" : "Continue in Herdr", { variant: "default", size: "xs", onClick: busy ? null : (cx) => continueSession(view, s, cx) })))
      .when(Boolean(herdrTerm(s.id)), (el) => el.child(h_flex().h(24).px(9).gap(6).flex_none().items_center().rounded_full().bg(O.ready + "26")
        .child(div().size(6).rounded_full().bg(O.ready)).child(div().text_size(T.sm).font_semibold().text_color(O.ready).child("Live in Herdr"))))
      .when(Boolean(s.active) && !herdrTerm(s.id), (el) => el.child(h_flex().h(24).px(9).gap(6).flex_none().items_center().rounded_full().bg(O.ready + "26")
        .tooltip("Running in another terminal (Ghostty, a tab). Close it there, or continue here anyway.")
        .child(div().size(6).rounded_full().bg(O.ready)).child(div().text_size(T.sm).font_semibold().text_color(O.ready).child("Active")))
        .when(!isSub, (e2) => e2.child(ui.button("ss-take", busy ? "Starting…" : "Continue here anyway", { variant: "secondary", size: "xs", onClick: busy ? null : (cx) => continueSession(view, s, cx) })))))
    .when(Boolean(view.sessError), (el) => el.child(div().pl(40).text_size(T.sm).text_color(O.failed).child(view.sessError)));
  view.trOpen ??= new Set();
  // A long message shows its first part; Show more opens it.
  const clip = (text, key) => {
    const lines = text.split("\n");
    const long = text.length > 900 || lines.length > 14;
    if (!long || view.trOpen.has(key)) return { text, more: false };
    return { text: lines.slice(0, 14).join("\n").slice(0, 900) + "…", more: true };
  };
  // The playful bits around the messages: squiggle chips in their own colours.
  const chip = (id, label, color, onClick, key = id) => squiggled(h_flex().id(id).h(26).px(12).gap(6).items_center().rounded_full().cursor_pointer()
    .bg(color + "14").text_size(T.sm).text_color(color).hover((st) => st.bg(color + "2b"))
    .on_click((_e, cx) => { onClick(cx); cx.notify(); }).child(label), `chip-${key}`, view.bubSz, color + "b3", { r: 13, amp: 1, period: 10 });
  // (In a row, so the chip is as wide as its words rather than the message.)
  const moreBtn = (key) => h_flex().pt(6).child(chip(`tmm-${key}`, "Show more ↓", MORE, () => view.trOpen.add(key), `more-${key}`));
  view.bubSz ??= {};
  // Your messages are always ember (the live chat's squiggle too), whatever backdrop Agents wears: a
  // pale backdrop like slate made them read as white.
  const tint = EMBER;
  const bubble = (m, i) => {
    const key = `${id}-${i}`;
    // A run of tool calls: a little squiggle chip (lagoon); open, its calls hang off a wavy rail.
    if (m.tools) {
      const open = view.trOpen.has(key);
      return v_flex().id(`tm-${i}`).gap(6).items_start()
        .child(squiggled(h_flex().id(`tmt-${i}`).h(26).px(12).gap(6).items_center().rounded_full().cursor_pointer().bg(TOOLS + "0d")
          .text_size(T.xs).font_family(MONO).text_color(TOOLS).hover((st) => st.bg(TOOLS + "2b"))
          .on_click((_e, cx) => { if (open) view.trOpen.delete(key); else view.trOpen.add(key); cx.notify(); })
          .children([...new Set(m.tools.map((l) => toolOf(l).icon))].slice(0, 5).map((ic) => svg(`mods/${ic}.svg`).size(12).flex_none().text_color(TOOLS)))
          .child(`${m.tools.length} tool call${m.tools.length === 1 ? "" : "s"}`).child(open ? "▾" : "▸"), `tc-${key}`, view.bubSz, TOOLS + "80", { r: 13, amp: 1, period: 10 }))
        .when(open, (el) => el.child(railed(v_flex().id(`tmr-${i}`).ml(10).gap(4).max_w(760)
          .children(m.tools.map((l, j) => { const t = toolOf(l); return h_flex().id(`tml-${i}-${j}`).gap(8).items_center().min_w(0)
            .child(svg(`mods/${t.icon}.svg`).size(12).flex_none().text_color(TOOLS))
            .child(div().flex_none().font_family(MONO).text_size(T.xs).font_semibold().text_color(O.fg).child(t.name))
            .child(div().flex_1().min_w(0).truncate().text_size(T.xs).text_color(O.mutedFg).child(t.what)); })),
          `tr-${key}`, view.bubSz, TOOLS + "66")));
    }
    // A slash command you ran, and what it printed (they don't go to Claude, so no bubble of their own).
    if (m.kind === "command") return h_flex().id(`tm-${i}`).w_full().justify_end()
      .child(div().id(`tmc-${i}`).px(10).py(5).rounded_full().bg(tint + "1f").border(1).border_color(tint + "8c")
        .font_family(MONO).text_size(T.sm).text_color(O.fg).tooltip(when(m.at) ? `You · ${when(m.at)}` : "You").child(m.text));
    if (m.kind === "output") {
      const o = clip(m.text, key);
      return v_flex().id(`tm-${i}`).w_full().min_w(0).max_w(760).px(12).py(8).rounded(R.md).bg(NEUTRAL[900]).border(1).border_color(O.border)
        .child(div().font_family(MONO).text_size(T.xs).text_color(O.mutedFg).child(o.text)).when(o.more, (el) => el.child(moreBtn(key)));
    }
    const c = clip(m.text, key);
    const tip = when(m.at);
    // Pasted images, above the message (a click opens the full picture).
    const pics = (m.images ?? []).length ? h_flex().id(`tmi-${i}`).w_full().gap(6).flex_wrap().when(m.role === "user", (el) => el.justify_end())
      // Each picture in a faded squiggle frame (quiet, like tool calls), inset enough that the picture's
      // square corners sit inside the frame's curves (Herdr clips to rectangles, not rounded corners).
      .children(m.images.map((src, j) => { const fc = TOOLS; return squiggled(div().id(`tmi-${i}-${j}`).p(7).rounded(R.lg)
        .bg(fc + "14").cursor_pointer().tooltip("Open the full picture")
        .on_click(() => exec("open", [`${home()}/.config/herdr-app/${src}`]))
        // Full width, cut off at the max height: a long screenshot shows its top instead of shrinking to a sliver.
        .child(div().max_h(pane ? 200 : 300).rounded(R.md).overflow_hidden().child(image(src).w(pane ? 260 : 420))),
        `img-${key}-${j}`, view.bubSz, fc + "99", { r: 14, amp: 1.2, period: 12 }); })) : null;
    const msg = m.role === "user"
      // (min_w 0: a bubble narrower than its text wraps it instead of running off the panel.)
      // Yours in the app's squiggle: a soft fill in the Agents colour with a wavy outline, sized to the bubble.
      ? h_flex().id(`tm-${i}`).w_full().min_w(0).justify_end().child(v_flex().id(`tmb-${i}`).relative().min_w(0).max_w(pane ? 340 : 640).flex_shrink(1).px(14).py(10).rounded(R.lg).bg(tint + "1f")
        .on_size_change((size, cx) => {
          const o = view.bubSz[key];
          if (!o || Math.abs(o.w - size.width) > 0.5 || Math.abs(o.h - size.height) > 0.5) { view.bubSz[key] = { w: size.width, h: size.height }; cx.notify(); }
        })
        .when(Boolean(view.bubSz[key]), (el) => el.child(wavyOutline(view.bubSz[key].w, view.bubSz[key].h, tint + "d9", { r: 12, inset: 1.5, amp: 1.2, period: 12 })))
        .when(Boolean(tip), (el) => el.tooltip(`You · ${tip}`)).child(markdown(c.text, `tm-${i}-md`)).when(c.more, (el) => el.child(moreBtn(key))))
      : v_flex().id(`tm-${i}`).w_full().min_w(0).max_w(760).when(Boolean(tip), (el) => el.tooltip(`Claude · ${tip}`)).child(markdown(c.text, `tm-${i}-md`)).when(c.more, (el) => el.child(moreBtn(key)));
    if (!pics) return m.pending ? div().w_full().opacity(0.6).child(msg) : msg;
    return v_flex().id(`tmw-${i}`).w_full().gap(6).when(Boolean(m.pending), (el) => el.opacity(0.6)).child(pics).when(Boolean(String(m.text ?? "").trim()), (el) => el.child(msg));
  };
  // Reply: a quiet session resumes in Herdr with this as its next message (then the live chat takes
  // over); one active elsewhere can't be typed into from here.
  // Here: the session runs in a Herdr terminal (the box talks to it). Elsewhere: active, not ours.
  const term = herdrTerm(id);
  const elsewhere = s.active && !term;
  // Pasted images wait above the box; they go first, each path alone on its line (Claude Code attaches those).
  const pending = view.sessImages ?? [];
  if (cx && s.cwd && !view.cmds?.[s.cwd]) view.cmdTimer = cx.timer.after(0, (cx) => loadCommands(view, s.cwd, cx));
  const typed = view.sessReply?.value?.() ?? "";
  // Escape hides the menu until the text changes; the selection resets when it does.
  if (view.cmdFor !== typed) { view.cmdFor = typed; view.cmdSel = 0; view.cmdHide = false; }
  const matches = view.cmdHide ? null : commandMatches(view, s.cwd, typed);
  const sel = Math.min(view.cmdSel ?? 0, Math.max(0, (matches?.length ?? 1) - 1));
  const complete = (c) => { view.sessReply.set_value?.(`${c.name} `); view.sessReply.focus?.(); };
  const send = (cx) => {
    const text = (view.sessReply?.value?.() ?? "").trim();
    // Enter on a half-typed /command picks the top match instead of sending it.
    const m = view.cmdHide ? null : commandMatches(view, s.cwd, text);
    if (m?.length && !m.some((c) => c.name === text)) { complete(m[Math.min(view.cmdSel ?? 0, m.length - 1)]); cx.notify(); return; }
    if ((!text && !pending.length) || elsewhere) return;
    view.sessReply.set_value?.("");
    view.sessImages = [];
    (view.sentPending[id] ??= []).push({ text, images: pending.map((p) => p.rel), sentAt: Date.now() });
    view.trUp = 0;
    view.trFast = Date.now(); // re-read every 1.5 s while the reply comes in
    continueSession(view, s, cx, [...pending.map((p) => p.abs), text].filter(Boolean).join("\n"));
  };
  view.sessSend = send;
  view.sessPaste = (cx) => pasteImage(view, cx);
  const tray = !pending.length ? null : h_flex().id("ss-imgs").flex_none().gap(8).flex_wrap().px(10).pt(10)
    .children(pending.map((p, j) => squiggled(div().id(`ss-img-${j}`).p(6).rounded(R.lg).bg(TOOLS + "14")
      .child(div().max_h(90).rounded(R.md).overflow_hidden().child(image(p.rel).w(120)))
      .child(div().id(`ss-img-x-${j}`).absolute().top(4).right(4).size(20).rounded_full().flex().items_center().justify_center().cursor_pointer()
        .bg("#000000a0").text_color("#ffffff").tooltip("Remove")
        .on_click((_e, cx) => { view.sessImages = pending.filter((_, k) => k !== j); cx.notify(); })
        .child(svg("mods/workspace-chrome/x.svg").size(10))), `pend-${p.rel}`, view.bubSz, TOOLS + "99", { r: 14, amp: 1.1, period: 11 })));
  // The / menu, above the box while a command is being typed.
  const cmdMenu = !matches || elsewhere ? null : v_flex().id("ss-cmds").p(6).gap(1).border_b(1).border_color(O.border)
    .when(!matches.length, (el) => el.child(div().px(8).py(6).text_size(T.sm).text_color(O.mutedFg)
      .child(view.cmds?.[s.cwd]?.loading ? "Reading this folder's commands…" : "No command matches")))
    .children(matches.map((c, j) => h_flex().id(`ss-cmd-${j}`).h(34).px(8).gap(10).items_center().rounded(R.md).cursor_pointer()
      .when(j === sel, (el) => el.bg(O.muted)).when(j !== sel, (el) => el.hover((st) => st.bg(O.hover)))
      .on_click((_e, cx) => { complete(c); cx.notify(); })
      .child(div().flex_none().font_family(MONO).text_size(T.sm).text_color(O.fg).child(c.name))
      .when(Boolean(c.hint), (el) => el.child(div().flex_none().font_family(MONO).text_size(T.xs).text_color(O.passive).child(c.hint)))
      .child(div().flex_1().min_w(0).truncate().text_size(T.xs).text_color(O.mutedFg).child(c.desc ?? ""))));
  const cmdKey = (k, cx) => {
    const n = matches?.length ?? 0;
    if (!n) return;
    if (k === "up") view.cmdSel = (sel - 1 + n) % n;
    else if (k === "down") view.cmdSel = (sel + 1) % n;
    else if (k === "tab") complete(matches[sel]);
    else if (k === "escape") view.cmdHide = true;
    cx.notify();
  };
  // The message box: a squiggle card. Typing in it (focused) turns its outline a soft ember (no wash:
  // a full ember box was too much); otherwise the outline is the faded colour. Round icon buttons: attach, the session's terminal;
  // Send is an ember squiggle chip with an arrow.
  const focused = Boolean(view.sessFocus) && !elsewhere;
  const iconBtn = (bid, icon, tip, onClick) => div().id(bid).size(32).flex_none().rounded_full().flex().items_center().justify_center()
    .cursor_pointer().text_color(O.mutedFg).hover((st) => st.bg(O.hover).text_color(O.fg)).tooltip(tip)
    .on_click((_e, cx) => onClick(cx)).child(svg(icon).size(15));
  // Nothing typed and no picture waiting: Send is disabled.
  const canSend = !busy && !elsewhere && (typed.trim().length > 0 || pending.length > 0);
  const sendBtn = squiggled(h_flex().id("ss-send").h(32).px(14).gap(6).items_center().rounded_full().flex_none()
    .bg(EMBER + (focused ? "26" : "1a")).text_size(T.sm).font_semibold().text_color(isLight() ? "#92400e" : "#fcd34d")
    .when(canSend, (el) => el.cursor_pointer().hover((st) => st.bg(EMBER + "4d")).on_click((_e, cx) => send(cx)))
    .when(!canSend, (el) => el.opacity(0.4).cursor_default())
    .child(div().child(busy ? "Starting…" : "Send"))
    .child(svg("mods/pipeline-board/icons/arrow-up.svg").size(13)), "send", view.bubSz, EMBER + "d9", { r: 16, amp: 1, period: 14 });
  const card = v_flex().id("ss-compose-card").flex_none().rounded(R.lg)
    .bg(NEUTRAL[900] + "f2")
    .key_context(matches?.length ? "HiveCmdList" : "HiveCompose")
    .children([cmdMenu, tray].filter(Boolean))
    .child(h_flex().id("ss-compose").gap(8).items_end().p(10)
      .when(!elsewhere, (el) => el.child(iconBtn("ss-attach", "mods/pipeline-board/icons/paperclip.svg", "Attach images (or paste one)", (cx) => pickImages(view, cx))))
      .child(div().flex_1().min_h(36).pt(6).child(elsewhere
        ? div().py(2).px(4).text_size(T.sm).text_color(O.mutedFg).child("Running in another terminal: /exit it there (or Continue here anyway) to chat here.")
        : Textarea.new(view.sessReply).w_full().text_size(T.base).text_color(O.fg)))
      // Its terminal, for what the conversation can't show (a permission prompt, a menu).
      .when(Boolean(term), (el) => el.child(iconBtn("ss-term", "mods/workspace-chrome/terminal.svg", "Open its terminal",
        () => view.openCenter({ key: `sess-${id}`, addr: term.address, role: "assistant", who: s.title }, "terminal"))))
      .when(!elsewhere, (el) => el.child(sendBtn)));
  const composer = isSub ? null : ["up", "down", "tab", "escape"].reduce((el, k) => el.on_action(`hive_cmd_${k}`, (_e, cx) => cmdKey(k, cx)),
    squiggled(card, "compose", view.bubSz, focused ? EMBER + "8c" : TOOLS + "66",
      { r: 14, amp: 1, period: 16, width: 1.5 }));
  return v_flex().flex_1().min_h(0).when(!pane, (el) => el.px(view.narrow?.() ? 12 : 20).pt(8).pb(16)).when(pane, (el) => el.p(8)).gap(12)
    .when(!pane, (el) => el.child(tabs(view, id)))
    // The rounded frame keeps a 6px inset the scrolling content never enters (Herdr clips to
    // rectangles, so content scrolled into the corners would square them off).
    .child(v_flex().id("ss-tr-frame").flex_1().min_h(0).p(6).rounded(R.lg).bg(NEUTRAL[900] + "e6").border(1).border_color(O.cardEdge)
      // (In the side panel its own header names the session: no second one here.)
      .when(!pane, (el) => el.child(header))
      .when(Boolean(subStrip), (el) => el.child(subStrip))
      // How far up from the newest message: counted from the wheel (the list reports no position).
      // Past ~400px a "↓ Latest" button shows; it scrolls to the last message.
      .relative()
      .child(v_flex().id("ss-tr").flex_1().min_h(0).px(10).py(10).gap(12).overflow_y_scrollbar()
        .when(Boolean(view.trScroll), (el) => el.track_scroll(view.trScroll))
        .on_scroll_wheel((e, cx) => {
          const was = (view.trUp ?? 0) > 400;
          view.trUp = Math.max(0, (view.trUp ?? 0) + (e.delta?.y ?? 0));
          if (was !== view.trUp > 400) cx.notify();
        })
      .when(view.tr?.loading, (el) => el.child(div().text_size(T.base).text_color(O.mutedFg).child("Reading the conversation…")))
      .when(Boolean(view.tr?.error) && !view.newChats?.has(id), (el) => el.child(div().text_size(T.base).text_color(O.failed).child(view.tr.error)))
      .when(Boolean(view.tr?.error) && Boolean(view.newChats?.has(id)), (el) => el.child(div().text_size(T.base).text_color(O.mutedFg).child("A new chat. Say something below to start.")))
      .when(all.length > shown, (el) => el.child(h_flex().w_full().justify_center()
        .child(chip("tm-earlier", `↑ Load earlier · ${all.length - shown} more`, NAV, () => { view.trShow[id] = shown + 80; }))))
      .children(items.map(bubble))
      // Working but hasn't said anything yet: the session is running and its last word isn't a reply
      // (your message, a tool call, something just sent). Squiggly dots under the thread.
      .when(working, (el) => el.child(h_flex().id("tm-working").pl(2).pt(2).child(squiggleDots(MORE)))))
      .when((view.trUp ?? 0) > 400 && Boolean(view.trScroll), (el) => el.child(div().absolute().left(0).right(0).bottom(14).flex().justify_center()
        .child(squiggled(h_flex().id("tr-latest").h(30).px(14).gap(6).items_center().rounded_full().cursor_pointer().bg(NEUTRAL[900])
          .shadow_lg().text_size(T.sm).text_color(MORE).hover((st) => st.bg(NEUTRAL[800]))
          .on_click((_e, cx) => {
            // The last direct child of the list: its messages plus the notes and button above them.
            const extra = (view.tr?.loading ? 1 : 0) + (view.tr?.error ? 1 : 0) + (all.length > shown ? 1 : 0);
            view.trScroll.scroll_to_item(extra + items.length - 1);
            view.trUp = 0;
            cx.notify();
          })
          .child("↓").child("Latest"), "latest", view.bubSz, MORE + "d9", { r: 15, amp: 1, period: 10 })))))
    .when(Boolean(composer), (el) => el.child(composer));
}
