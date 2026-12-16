// Agents: every Claude Code session (desk sessions: ~/.claude/projects), this conversation too. The
// page lists them by day with a search; opening one shows its conversation (desk transcript, the last
// few hundred messages; a session active right now refreshes as it goes). Continue in Herdr resumes a
// quiet session (claude --resume) in a Herdr terminal and opens it in the centre chat view.
import { div, svg, image } from "gpui-kit";
import { v_flex, h_flex, Input, InputState, Textarea, Popup } from "gpui-base";
import { exec, shared, setShared, terminals, agents, home, props } from "herdr";
import { O, T, R, MONO, N as NEUTRAL, isLight, SQ } from "./look.js";
import * as ui from "./ui.js";
import { DESK, HSEND } from "./home.js";
import { markdown } from "./md.js";
import { openLink } from "./links.js";
import { wavyOutline, squiggled as _squiggled, railed as _railed, squiggleDots } from "./squiggle.js";
// Linear's look: where the chats had squiggles, a plain hairline (still measured: the box's height places ↓ Latest).
const squiggled = (el, key, sizes, _color, _opts) => el.relative().border(1).border_color(O.border)
  .on_size_change((size, cx) => { const o = sizes[key]; if (!o || Math.abs(o.w - size.width) > 0.5 || Math.abs(o.h - size.height) > 0.5) { sizes[key] = { w: size.width, h: size.height }; cx.notify(); } });
const railed = (el) => el.pl(10).border_l(1).border_color(O.border);
import { navSearch, navTabs, navTop, navList, navHeading, navRow, navTitle, navMeta, navNote } from "./navlist.js";
import { activityOf, activityRow, questionCard } from "./activity.js";
import { blob, libFace, LIBRARY_IDS } from "./blob.js";
import { markTyping } from "./remote.js";
import { favicon } from "./righttabs.js";
import { dropDraft, PIPE } from "./main.js"; // (a cycle, but only used on a send or a click) // (a cycle, but only used while drawing)
// hc by its full path: Herdr can start without the shell's PATH (~/.local/bin isn't on it).
const HC = `${home()}/.local/bin/hc`;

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
// The longest line of a message, in characters (a rough width before it's drawn).
const longest = (t) => Math.max(0, ...String(t ?? "").split("\n").map((l) => l.length));
// Open sessions: the tabs (shared, so the nav lists them too). Opening one adds it and shows it;
// closing its tab shows the next one, or the list when none is left.

export function openSession(s) {
  // (One already open keeps its place: the tabs can be dragged into an order.)
  const all = shared("pipeline.sessOpen") ?? [], me = { id: s.id, title: s.title, active: Boolean(s.active) };
  setShared("pipeline.sessOpen", all.some((x) => x.id === s.id) ? all.map((x) => (x.id === s.id ? me : x)) : [...all, me].slice(-12));
  setShared("pipeline.sessSel", s.id);
}
// Archived chats: out of the Chats list (all but its Archived filter) until unarchived. Shared, so saved.
export const archived = () => new Set(shared("pipeline.sessArchived") ?? []);
// Review sessions (the pre-push cbreview / spec runs: in the "rev" folder, or titled "REPO: …" or "You
// are reviewing a change…") archive themselves once they've finished; unarchiving one keeps it out for good.
export const isReviewSession = (s) => String(s?.cwd ?? "").split("/").pop() === "rev"
  || /^\s*(REPO:|You are reviewing a change)/.test(String(s?.title ?? ""));
export const keptReviews = () => new Set(shared("pipeline.sessKept") ?? []);
export function keepReview(id) { setShared("pipeline.sessKept", [...keptReviews(), id]); }
export function toggleArchive(id) {
  const a = archived();
  if (a.has(id)) a.delete(id);
  else {
    a.add(id);
    // Archived means out of the way: unpinned too, and no longer the open chat.
    setShared("pipeline.sessPinned", pinned().filter((x) => x.id !== id));
    if (shared("pipeline.sessSel") === id) setShared("pipeline.sessSel", null);
  }
  setShared("pipeline.sessArchived", [...a]);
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
// Naming a session: double-click its title, Enter (or click away) keeps it, Escape leaves it. desk rename
// writes Claude Code's own custom-title, so claude --resume shows it too. The new name is shared at once
// (sessTitles) so every copy — the header bar, the tabs, the nav — shows it before the list reloads.
export const titleOf = (s) => (shared("pipeline.sessTitles") ?? {})[s.id] ?? s.title;
function saveRename(view, cx, keep = true) {
  const id = view.renaming, box = view.renameBox;
  if (!id) return;
  view.renaming = null;
  const title = box.value().replace(/\s+/g, " ").trim().slice(0, 120);
  if (keep && title && title !== view.renameFrom) {
    setShared("pipeline.sessTitles", { ...(shared("pipeline.sessTitles") ?? {}), [id]: title });
    for (const x of view.sessions ?? []) if (x.id === id) x.title = title;
    const named = (list) => list.map((x) => (x.id === id ? { ...x, title } : x));
    setShared("pipeline.sessOpen", named(shared("pipeline.sessOpen") ?? []));
    setShared("pipeline.sessPinned", named(pinned()));
    if (shared("pipeline.sessions")) setShared("pipeline.sessions", named(shared("pipeline.sessions")));
    exec(DESK, ["rename", id, title]).then((r) => { if (r?.code !== 0) { view.sessError = `Couldn't rename: ${String(r?.stderr ?? "").trim()}`; cx.notify(); } }).catch(() => null);
  }
  cx.notify();
}
// The title, or (being renamed) a box in its place. `look` styles both alike: size, weight, colour.
export function sessionTitle(view, id, title, look) {
  // (a new chat has no title yet; a title that isn't text, e.g. an object from the transcript, can't be a child)
  title = (typeof title === "string" ? title : title == null ? "" : String(title?.text ?? "")) || "New chat";
  if (view.renaming === id && view.renameBox) {
    return div().id(`ren-${id}`).flex_1().min_w(0)
      .on_key_down((e, cx) => { if (e.key === "escape") { cx.stop_propagation(); saveRename(view, cx, false); } })
      .child(look(Input.new(view.renameBox).w_full()));
  }
  return look(div().id(`title-${id}`).min_w(0).truncate().cursor_text().tooltip("Double-click to rename")
    .on_click((e, cx) => {
      if (e.click_count !== 2) return;
      cx.stop_propagation();
      view.renameBox = InputState.new({ value: title });
      view.renameFrom = title;
      view.renaming = id;
      view.renameBox.on("submit", (_e, cx) => saveRename(view, cx));
      view.renameBox.on("blur", (_e, cx) => saveRename(view, cx));
      try { view.renameBox.set_selected_range({ start: 0, end: title.length }); } catch {}
      // Keep the timer: GPUI cancels a dropped one.
      view.renameFocus = cx.timer.after(20, () => view.renameBox?.focus());
      cx.notify();
    })
    .child(title));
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
        // Which bot each chat was (desk's records), for every copy's faces: only when it changed.
        const bots = Object.fromEntries(view.sessions.filter((x) => x.bot).map((x) => [x.id, x.bot]));
        if (JSON.stringify(bots) !== JSON.stringify(shared("pipeline.sessBots") ?? {})) setShared("pipeline.sessBots", bots);
      } catch {}
    }
    cx.notify();
  });
}

function loadTranscript(view, id, cx) {
  view.tr = { id, loading: !view.tr || view.tr.id !== id, data: view.tr?.id === id ? view.tr.data : null, raw: view.tr?.id === id ? view.tr.raw : null };
  cx.spawn(async (cx) => {
    const r = await exec(DESK, ["transcript", id, "250"], { timeout: 60000 }).catch(() => null);
    if (view.tr?.id !== id) return;
    // Nothing new (the same answer as last time): no redraw. A live chat is read every few seconds.
    if (r?.code === 0 && view.tr?.raw === r.stdout && view.tr?.data) { view.tr = { ...view.tr, at: Date.now(), loading: false }; return; }
    // Something new since the last read (not the first read): what "working" goes by when Herdr doesn't say.
    if (view.tr?.raw != null) (view.trChangedAt ??= {})[id] = Date.now();
    view.tr = { id, at: Date.now(), raw: r?.code === 0 ? r.stdout : null, data: r?.code === 0 ? JSON.parse(r.stdout) : null, error: r?.code === 0 ? null : (r?.stderr || "couldn't read it").trim() };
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

// Ending a chat: its Herdr terminal stops and its tab closes. The conversation stays in the list, and
// Continue in Herdr resumes it.
// Ended here: the list stops showing it live at once (shared, so every copy), until desk's list catches up.
export const justEnded = (id) => Date.now() - ((shared("pipeline.sessEnded") ?? {})[id] ?? 0) < 5 * 60 * 1000;
export async function killChat(id, addr = herdrTerm(id)?.address) {
  setShared("pipeline.sessEnded", { ...(shared("pipeline.sessEnded") ?? {}), [id]: Date.now() });
  closeSession(id);
  if (addr) {
    await exec(HC, ["kill", addr]).catch(() => null);
    await exec(HC, ["rm", addr]).catch(() => null);
  }
}

// A chat left a day with nothing new in its conversation ends (killChat). Only chats: terminals named
// claude-<id> (Continue / New chat). Pipeline bots have their own names and are never touched.
export async function closeQuietChats() {
  const chats = terminals().filter((x) => x.state === "live" && /^claude-[0-9a-f]{8}$/.test(x.name ?? ""));
  // (The mod's fs has no stat: find's -mmin tells the age. 1440 minutes = a day.)
  const find = async (...more) => {
    const r = await exec("find", [`${home()}/.claude/projects`, "-maxdepth", "2", ...more]).catch(() => null);
    return String(r?.stdout ?? "").split("\n").filter(Boolean);
  };
  for (const t of chats) {
    const name = ["-name", `${t.name.slice(7)}*.jsonl`];
    const files = await find(...name);
    // No transcript yet (a new chat nobody wrote in): left alone.
    if (!files.length || (await find(...name, "-mmin", "-1440")).length) continue;
    await killChat(files[0].split("/").pop().replace(/\.jsonl$/, ""), t.address);
  }
}

// What every chat started here is told: that it's in Hive with Dylan's right panel beside it (and what's
// in it and on the main page as it starts), and that it ends itself only when Dylan says he's done.
function chatRules(view) {
  let now = "";
  try {
    const st = view.panelState?.();
    const tabs = (st?.tabs ?? []).map((t) => `${t.active ? "*" : " "} ${t.n}. [${t.kind}] ${t.title ?? ""}${t.url ? `  ${t.url}` : ""}`);
    const page = view.currentRecent?.();
    now = "\n\nWhat Dylan has open as this chat starts (run `hive panel` for what's there later):"
      + `\nMain page: ${page ? `${page.kind}: ${page.title}` : "the board"}`
      + `\nRight panel (${st?.open ? "open" : "hidden"}):${tabs.length ? `\n${tabs.join("\n")}` : " no tabs"}`;
  } catch {}
  return ["--append-system-prompt", "You are a chat in Hive, Dylan's command centre in Herdr, in your own terminal ($HC_TERMINAL_ID). "
    + "Beside this chat is Dylan's right panel: show him things there rather than only describing them, when it helps him see "
    + "(a doc or ticket you're discussing, something you made, code you're explaining): `hive panel open <url>` opens a page, "
    + "`hive show` shows markdown you write, `hive look \"<words on the page>\"` or `hive look path:N-M` points at the spot while you explain it "
    + "(and walks him through \"show me how to …\" a step at a time), `hive panel` lists what's open (the show-in-hive skill has the rest). "
    + "When Dylan says he's done with this chat (\"done\", \"close this chat\", \"end it\", \"you can go\"), finish anything in flight, "
    + "reply with a one-line wrap-up, then end your session by running `hc kill $HC_TERMINAL_ID`. Never end it otherwise. "
    + "The conversation stays in Herdr's Chats list, and Continue reopens it." + now,
    // Allowed without asking, and only for its own terminal.
    "--allowedTools", "Bash(hc kill $HC_TERMINAL_ID)"];
}

// Continue: the session runs in a Herdr terminal and stays on this page, which then talks to it (the
// box sends to the terminal; the conversation refreshes as it answers). Its raw terminal is a button away.
function continueSession(view, s, cx, prompt = null) {
  // Ended here a moment ago and opened again: live again.
  const ended = { ...(shared("pipeline.sessEnded") ?? {}) };
  if (ended[s.id]) { delete ended[s.id]; setShared("pipeline.sessEnded", ended); }
  const mine = herdrTerm(s.id);
  if (mine) {
    // "!cmd": Claude Code's shell mode starts with a typed "!" in an empty box (a pasted one is just text),
    // so press it, then send the rest.
    if (prompt && /^![^\n]/.test(prompt)) {
      exec(HC, ["keys", mine.address, "!"]).then(() => exec(HSEND, [mine.address, prompt.slice(1)])).then(() => { view.trFast = Date.now(); }).catch(() => null);
      return;
    }
    if (prompt) exec(HSEND, [mine.address, prompt]).then(() => { view.trFast = Date.now(); }).catch(() => null);
    return;
  }
  view.sessBusy = s.id;
  view.sessError = null;
  cx.notify();
  cx.spawn(async (cx) => {
    const shell = ["zsh", "-lic", 'exec "$@"', "zsh"];
    const r = await exec(HC, ["run", "--bg", "--json", "--outlive-parent", "--name", `claude-${s.id.slice(0, 8)}`, "--cwd", s.cwd ?? "~", ...shell, "claude", ...chatRules(view), "--resume", s.id, ...(prompt ? [prompt] : [])]).catch((e) => ({ code: 1, stderr: String(e) }));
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
function newChat(view, cx, cwd, prompt = "") {
  view.newMenu = false;
  view.sessBusy = "new";
  view.sessError = null;
  cx.notify();
  cx.spawn(async (cx) => {
    const id = ((await exec("uuidgen", []).catch(() => null))?.stdout ?? "").trim().toLowerCase();
    if (!id) { view.sessBusy = null; view.sessError = "couldn't make a session id"; cx.notify(); return; }
    const shell = ["zsh", "-lic", 'exec "$@"', "zsh"];
    const r = await exec(HC, ["run", "--bg", "--json", "--outlive-parent", "--name", `claude-${id.slice(0, 8)}`, "--cwd", cwd, ...shell, "claude", ...chatRules(view), "--session-id", id, ...(prompt ? [prompt] : [])]).catch((e) => ({ code: 1, stderr: String(e) }));
    view.sessBusy = null;
    let addr = null;
    try { addr = JSON.parse(r.stdout).address; } catch {}
    if (!addr) { view.sessError = (r.stderr || "couldn't start it").trim(); cx.notify(); return; }
    (view.newChats ??= new Set()).add(id);
    view.trFast = Date.now();
    view.sessAt = 0;
    openSession({ id, title: prompt ? prompt.replace(/\s+/g, " ").slice(0, 48) : `New chat · ${folder(cwd)}`, active: true });
    cx.notify();
  });
}

// Chats: an inbox and the open conversation, side by side (two bento cards). On the left every chat:
// your Claude sessions and the pipeline's bots and queens (each with its face), filtered All / Bots &
// queens / Sessions, searchable, grouped Pinned, Live now, then by day. On the right the open one.
// (No tab row: the app's top bar holds the tabs.)
// `mode`: "both" (the page), "list" (only the list: the left sidebar's, with the icon header), or
// "detail" (only the open chat, while the sidebar has the list).
// Picking a chat's face: click it for a grid of every library icon (robots, animals, monsters, people);
// the pick is saved per chat (pipeline.chatFaces, shared so every copy shows it). Default goes back to
// its bot's face, or its robot.
// A queen's chat picks only from the queens (the cast's, crowns, hearts, the crowned bee…).
const FACE_GROUPS = [["robot", "Robots"], ["animal", "Animals"], ["monster", "Monsters"], ["people", "People"]];
const QUEEN_GROUPS = [["queen", "Queens"]];
export function facePicker(view, id, faceEl) {
  const open = view.facePick === id;
  const groups = view.sessionBot?.(id)?.role === "queen" ? QUEEN_GROUPS : FACE_GROUPS;
  const picks = shared("pipeline.chatFaces") ?? {}, cur = picks[id];
  const set = (lid, cx) => {
    const next = { ...picks };
    if (lid) next[id] = lid; else delete next[id];
    setShared("pipeline.chatFaces", next);
    view.facePick = null; cx.notify();
  };
  const trigger = div().id(`fp-${id}`).size(22).rounded_full().overflow_hidden().cursor_pointer().tooltip("Change face")
    .on_mouse_down("left", (_e, cx) => cx.stop_propagation())
    .on_click((_e, cx) => { cx.stop_propagation(); view.facePick = open ? null : id; cx.notify(); })
    .child(faceEl);
  // The menu only while it's open: a Popup made for every row on every redraw was most of the Chats
  // list's cost (it ran past Herdr's time for a redraw, "interrupted").
  if (!open) return trigger;
  return Popup.new(`fp-pop-${id}`, trigger).anchor("top_left")
    .when(open, (el) => el.content(v_flex().id(`fp-menu-${id}`).mt(6).w(8 * 38 + 14).p(8).gap(6)
      .rounded(R.card).bg(O.card).border(1).border_color(O.cardEdge).shadow_lg()
      .on_mouse_down_out((_e, cx) => { if (view.facePick === id) { view.facePick = null; cx.notify(); } })
      .children(groups.map(([g, name]) => v_flex().gap(2)
        .child(div().px(2).child(ui.label(name.toUpperCase())))
        .child(h_flex().flex_wrap().gap(2).children(LIBRARY_IDS.filter((x) => x.startsWith(`${g}:`)).map((lid) =>
          div().id(`fp-${id}-${lid}`).size(36).rounded(R.md).flex().items_center().justify_center().cursor_pointer()
            .when(cur === lid, (e) => e.bg(O.fg + "1f").border(1).border_color(O.fg + "40"))
            .hover((st) => st.bg(O.hover)).tooltip(lid.split(":")[1])
            .on_click((_e, cx) => set(lid, cx))
            .child(libFace(lid, "working", 30)))))))
      .child(h_flex().pt(4).border_t(1).border_color(O.border).child(div().flex_1())
        .child(ui.button(`fp-reset-${id}`, "Default", { variant: "ghost", size: "sm", onClick: (cx) => set(null, cx) })))));
}

// Copy a chat's session id (a uuid) to the clipboard; the button shows a check for a moment after.
export function copyIdBtn(view, id, size = 28) {
  const done = view.copiedId === id && Date.now() - (view.copiedAt ?? 0) < 1500;
  return div().id(`copy-id-${size}`).size(size).flex_none().rounded_full().flex().items_center().justify_center().cursor_pointer()
    .text_color(done ? O.ready : O.mutedFg).hover((st) => st.bg(O.hover).text_color(O.fg))
    .tooltip(done ? "Copied" : `Copy chat ID (${String(id).slice(0, 8)}…)`)
    .on_mouse_down("left", (_e, cx) => cx.stop_propagation())
    .on_click((_e, cx) => {
      if (!/^[0-9a-f-]{8,}$/i.test(String(id))) return;
      exec("/bin/sh", ["-c", `printf %s '${id}' | /usr/bin/pbcopy`]).catch(() => null);
      view.copiedId = id; view.copiedAt = Date.now();
      view.copiedT = cx.timer.after(1600, (cx) => cx.notify());
      cx.notify();
    })
    .child(svg(done ? "mods/workspace-chrome/check.svg" : "mods/pipeline-board/icons/copy.svg").size(14));
}

// The Queen's row: always first in Chats. Click: her chat (woken first if she's parked).
function queenRow(view) {
  const q = shared("pipeline.overseer") ?? {};
  const up = Boolean(q.addr) && terminals().some((x) => x.address === q.addr && x.state === "live");
  const open = (cx) => {
    const show = (addr) => view.popChat({ addr, role: "overseer", who: "Queen", robot: null, queen: null, project: null, ticket: null });
    if (up) return show(q.addr);
    cx.spawn(async () => {
      const r = await exec(PIPE, ["overseer", "wake", "Dylan opened your chat."]).catch(() => null);
      try { const addr = JSON.parse(r?.stdout ?? "{}").addr; if (addr) show(addr); } catch {}
    });
  };
  return navRow("ss-queen", { lead: div().relative().size(24).flex_none().rounded_full().bg(O.gold + "26").flex().items_center().justify_center()
      .child(div().text_size(13).child("👑"))
      .when(up, (el) => el.child(div().absolute().bottom(-1).right(-1).size(9).rounded_full().border(2).border_color(NEUTRAL[950]).bg(O.ready))), go: open })
    .on_click((_e, cx) => { open(cx); cx.notify(); })
    .child(navTitle("Queen", { bright: true }))
    .child(navMeta(up ? "overseer" : "asleep"));
}

export function sessionsPage(view, cx, { mode = "both" } = {}) {
  if (cx) loadSessions(view, cx);
  const sel = shared("pipeline.sessSel");
  const all = view.sessions ?? [];
  // The pipeline's running bots, by their Claude session: those chats show the bot's face and name.
  const bots = new Map(((shared("pipeline.side") ?? {}).agents ?? []).filter((a) => a.session).map((a) => [a.session, a]));
  // (A bot that's gone still counts: desk knows which bot each pipeline session was.)
  const botOf = (s) => bots.get(s.id) ?? s.bot ?? null;
  const botName = (a) => `${a.who ?? "Bot"} · ${a.ticket ?? String(a.project ?? "").split(":")[0] ?? a.role}`;
  const filter = view.chatFilter ?? "all";
  const q = (view.sessSearch?.value?.() ?? "").trim().toLowerCase();
  // One line, always: some titles are whole prompts with line breaks (a review's "REPO: … PR: … BASE"),
  // which spilled out of their row.
  const oneLine = (t) => String(t ?? "").replace(/\s+/g, " ").trim();
  const titleFor = (s) => oneLine(botOf(s) ? botName(botOf(s)) : titleOf(s)) || "Untitled";
  const kept = keptReviews(), stored = archived();
  const liveNow = (x) => Boolean(x.active || herdrTerm(x.id));
  const arch = new Set([...stored, ...all.filter((x) => isReviewSession(x) && !kept.has(x.id) && !liveNow(x)).map((x) => x.id)]);
  const list = all.filter((s) => (filter === "archived" ? arch.has(s.id) : !arch.has(s.id) && (filter === "all" || (filter === "bots") === Boolean(botOf(s))))
    && (!q || `${titleFor(s)} ${s.cwd} ${s.first ?? ""} ${s.last ?? ""}`.toLowerCase().includes(q)));
  const day = (iso) => {
    const d = new Date(iso), now = new Date();
    const days = Math.floor((new Date(now.toDateString()) - new Date(d.toDateString())) / 86400000);
    return days <= 0 ? "Today" : days === 1 ? "Yesterday" : days < 7 ? "This week" : "Earlier";
  };
  const pins = new Set(pinned().map((x) => x.id));
  // Which chats run in a Herdr terminal: looked up once (not per chat; hundreds of them timed the draw out).
  const termNames = new Set(terminals().filter((x) => x.state === "live").map((x) => x.name));
  const termAddrs = new Set(terminals().filter((x) => x.state === "live").map((x) => x.address));
  const addrOf = shared("pipeline.sessAddr") ?? {};
  const inHerdr = (id) => termNames.has(`claude-${String(id).slice(0, 8)}`) || (addrOf[id] && termAddrs.has(addrOf[id]));
  // A chat whose Herdr terminal has finished (it ended itself, or was ended here) isn't live, though desk's
  // list may say so for another couple of minutes.
  const doneNames = new Set(terminals().filter((x) => x.state !== "live").map((x) => x.name));
  const isLive = (s) => !justEnded(s.id) && (inHerdr(s.id) || (Boolean(s.active) && !doneNames.has(`claude-${String(s.id).slice(0, 8)}`)));
  // Chats waiting on an answer from you (pipe-hook's list) go first, in a Needs you group.
  // A chat is waiting when pipe-hook recorded it, or when Herdr says its terminal is blocked on a prompt
  // (what the sidebar goes by).
  const blockedAddrs = new Set(agents().filter((a) => a.status === "blocked").map((a) => a.address));
  const liveTerms = terminals().filter((x) => x.state === "live");
  const blockedIds = list.filter((s) => liveTerms.some((x) => blockedAddrs.has(x.address)
    && (x.name === `claude-${String(s.id).slice(0, 8)}` || addrOf[s.id] === x.address || s.addr === x.address))).map((s) => s.id);
  const needIds = new Set([...(shared("pipeline.sessNeeds") ?? []).map((n) => n.id), ...blockedIds]);
  const needList = list.filter((s) => needIds.has(s.id));
  const pinnedList = list.filter((s) => !needIds.has(s.id) && pins.has(s.id));
  const liveList = list.filter((s) => !needIds.has(s.id) && !pins.has(s.id) && isLive(s));
  const rest = list.filter((s) => !needIds.has(s.id) && !pins.has(s.id) && !isLive(s));
  // Earlier stops at 40 until "Show earlier" (212 rows in one draw is slow).
  // The dated groups share the cap (bots start chats all day: This week alone ran to dozens of rows,
  // and the list's redraw ran past Herdr's time for one, "interrupted"). Show earlier adds 40.
  const earlierAll = rest; // (every dated chat: "Show earlier" shows while some are past the cap)
  const earlierCap = view.chatEarlier ?? 40;
  let budget = earlierCap;
  const dated = ["Today", "Yesterday", "This week", "Earlier"].map((g) => {
    const l = rest.filter((x) => day(x.at) === g), part = l.slice(0, Math.max(0, budget));
    budget -= part.length;
    return [g, part, l.length];
  });
  const fullCount = Object.fromEntries(dated.map(([g, , n]) => [g, n]));
  const groups = [["Needs you", needList], ["Pinned", pinnedList], ["Live now", liveList], ...dated.map(([g, l]) => [g, l])].filter(([, l]) => l.length);
  const folded = new Set(shared("pipeline.chatFold") ?? []);
  const folders = [...new Set(all.map((x) => x.cwd).filter(Boolean))].slice(0, 8);
  const tint = SQ.you;

  // A session's repo: its folder, with a ticket worktree's suffix dropped (cb-backoffice-plat-1163 →
  // cb-backoffice), so worktrees share their repo's tile.
  const repoOf = (cwd) => (folder(cwd) || "~").replace(/-[a-z]+-\d+.*$/i, "");
  const REPO_COLORS = ["#38a3e0", "#6fbf73", "#c084fc", "#f08a4b", "#34d3c4", "#e87a9a", "#a78bfa", "#f2b33d", "#7dd3fc", "#94a3b8"];
  const repoColor = (repo) => REPO_COLORS[[...repo].reduce((h, ch) => (h * 31 + ch.charCodeAt(0)) >>> 0, 7) % REPO_COLORS.length];
  // A chat in the list, compact (like Slack's sidebar): a bot's small face, else a dot (green while it's
  // live); the title, with the time on the right (nothing while live: the dot says it); under it the
  // repo in its colour and the last thing said. Archive on hover.
  const row = (s) => {
    const on = s.id === sel, bot = botOf(s), live = isLive(s);
    const isArch = arch.has(s.id), hov = view.chatHover === s.id;
    const repo = repoOf(s.cwd), rc = repoColor(repo);
    // (The nav lists' row: navlist.js.)
    // Every chat has a face (one you picked, its bot's, else a steel robot), a green dot while live;
    // clicking the face picks another.
    // The face sits in a round avatar (a soft disc behind it), the live dot on its edge.
    // (Sized like the other side lists' row icons, so the titles line up with Reviews' and Tickets'.)
    const face = facePicker(view, s.id, view.sessionFace?.(s.id, 16, live) ?? blob(s.id, "working", 16));
    return navRow(`ss-${s.id}`, { on, go: () => openSession({ ...s, title: titleFor(s) }), lead: div().relative().size(24).flex_none()
          .child(div().size(24).rounded_full().bg(O.fg + "14").border(1).border_color(O.cardEdge).flex().items_center().justify_center().child(face))
          .when(live, (el) => el.child(div().absolute().bottom(-1).right(-1).size(9).rounded_full().border(2).border_color(NEUTRAL[950]).bg(O.ready))) })
      .on_hover((h, cx) => { if (h ? view.chatHover !== s.id : view.chatHover === s.id) { view.chatHover = h ? s.id : null; cx.notify(); } })
      .on_click(() => openSession({ ...s, title: titleFor(s) }))
      .child(v_flex().flex_1().min_w(0).gap(1)
        .child(h_flex().gap(6).items_center().min_w(0)
          .child(navTitle(titleFor(s), { on, bright: live }))
          // Waiting on you: a dot, as Reviews marks a PR that needs you.
          .when(needIds.has(s.id), (el) => el.child(ui.dot(O.needs, 7)))
          .when(!hov, (el) => el.child(navMeta(live ? "now" : ago(s.at)))))
      )
      // End a chat that's open in Herdr (not a pipeline bot's): it stays in the list; Continue reopens it.
      .when(hov && !bot && inHerdr(s.id), (el) => el.child(div().id(`ssk-${s.id}`).size(26).flex_none().rounded(R.md).flex().items_center().justify_center()
        .text_color(O.mutedFg).hover((st) => st.bg(O.failed + "26").text_color(O.failed)).tooltip("End chat (Continue reopens it)")
        .on_click((_e, cx) => { cx.stop_propagation(); killChat(s.id); cx.notify(); })
        .child(svg("mods/workspace-chrome/x.svg").size(13))))
      .when(hov || isArch, (el) => el.child(div().id(`ssa-${s.id}`).size(26).flex_none().rounded(R.md).flex().items_center().justify_center()
        .text_color(O.mutedFg).hover((st) => st.bg(O.fg + "1f").text_color(O.fg)).tooltip(isArch ? "Unarchive" : "Archive")
        .on_click((_e, cx) => { cx.stop_propagation(); if (isArch && !stored.has(s.id)) keepReview(s.id); else toggleArchive(s.id); cx.notify(); })
        .child(svg("mods/workspace-chrome/archive.svg").size(14))));
  };

  // New chat: pick where it runs (your recent sessions' folders), in a Popup.
  // (As the other side lists' head button: borderless, lit on hover.)
  const newBtn = Popup.new("ss-new-pop", div().id("ss-new").size(28).flex_none().rounded(R.md).flex().items_center().justify_center().cursor_pointer()
    .tooltip(view.sessBusy === "new" ? "Starting…" : "New chat").text_color(O.mutedFg).hover((st) => st.bg(O.hover).text_color(O.fg))
    .on_click((_e, cx) => { if (view.sessBusy !== "new") { view.newMenu = !view.newMenu; cx.notify(); } })
    .child(div().text_size(T.lg).child(view.sessBusy === "new" ? "…" : "+"))).anchor("top_right")
    .when(Boolean(view.newMenu), (el) => el.content(v_flex().id("ss-new-menu").mt(6).w(320).p(6).gap(2)
      .rounded(R.card).bg(O.card).border(1).border_color(O.cardEdge).shadow_lg()
      .on_mouse_down_out((_e, cx) => { view.newMenu = false; cx.notify(); })
      .child(div().px(8).pt(6).pb(4).child(ui.label("START IN")))
      .children(folders.map((cwd, i) => h_flex().id(`ss-nf-${i}`).h(36).px(8).gap(10).items_center().rounded(R.md).cursor_pointer()
        .hover((st) => st.bg(O.hover)).on_click((_e, cx) => newChat(view, cx, cwd))
        .child(svg("mods/workspace-chrome/folder.svg").size(14).flex_none().text_color(O.mutedFg))
        .child(v_flex().flex_1().min_w(0)
          .child(div().truncate().text_size(T.base).text_color(O.fg).child(folder(cwd) || "~"))
          .child(div().truncate().text_size(T.xs).text_color(O.passive).child(cwd.replace(/^\/Users\/[^/]+/, "~"))))))));
  const shown = all.filter((x) => !arch.has(x.id));
  const counts = { all: shown.length, bots: shown.filter((x) => botOf(x)).length, sessions: shown.filter((x) => !botOf(x)).length,
    archived: all.filter((x) => arch.has(x.id)).length };
  const card = () => v_flex().rounded(R.box).bg(NEUTRAL[900] + "e6").border(1).border_color(O.cardEdge).shadow_sm().overflow_hidden();
  const narrow = view.narrow?.();

  const inbox = (mode === "list" ? v_flex().id("ss-nav-list").w_full() : card().id("ss-inbox").when(!narrow, (el) => el.w(360).flex_none()).when(narrow, (el) => el.flex_1())).h_full().min_h(0)
    .child(navTop(navSearch("ss-search", view.sessSearch, { title: "Chats", action: newBtn }),
      navTabs("ss-filter", [["all", "All", { count: counts.all }], ["bots", "Bots", { count: counts.bots }], ["sessions", "Sessions", { count: counts.sessions }],
        ...(counts.archived || filter === "archived" ? [["archived", "Archived", { count: counts.archived }]] : [])],
        filter, (k, cx) => { view.chatFilter = k; cx.notify(); })))
    .child(navList("ss-list")
      // (The overseer Queen's pinned row: gone with her, 2026-12-15.)
      .when(Boolean(view.sessError), (el) => el.child(navNote(view.sessError, { error: true })))
      .when(!list.length, (el) => el.child(navNote(view.sessLoading && !all.length ? "Reading your chats…" : q ? "No chat matches." : "No chats here yet.")))
      // Each group's header folds it (a chevron, then the name and count); folded groups are kept across restarts.
      .children(groups.flatMap(([g, l]) => {
        const shut = folded.has(g);
        return [navHeading(`ss-grp-${g}`, g, fullCount[g] ?? l.length, { shut, onToggle: () => {
            const next = new Set(folded);
            if (shut) next.delete(g); else next.add(g);
            setShared("pipeline.chatFold", [...next]);
          } }),
          // (Folding fades the rows out and up; opening fades them in and down.)
          ui.accordion(view, `chat-${g}`, !shut, l.map(row))].filter(Boolean);
      }))
      .when(earlierAll.length > earlierCap && !folded.has("Earlier"), (el) => el.child(h_flex().flex_none().justify_center().py(8)
        .child(ui.button("ss-earlier", `Show ${Math.min(40, earlierAll.length - earlierCap)} earlier`, { variant: "ghost", size: "xs",
          onClick: (cx) => { view.chatEarlier = earlierCap + 40; cx.notify(); } })))));

  const convo = sel ? transcriptPage(view, cx, sel, { inbox: true })
    // No chat open: a message box in the middle that starts a new chat (in the default folder, which
    // the chip under it changes and remembers).
    : emptyChats(view, cx, card, folders);

  if (mode === "list") return inbox;
  return h_flex().flex_1().min_h(0).items_start().gap(8).px(12).py(4)
    .when(mode !== "detail" && !(narrow && sel), (el) => el.child(inbox))
    .when(mode === "detail" || !narrow || Boolean(sel), (el) => el.child(v_flex().flex_1().min_w(0).h_full().child(convo)));
}

// Chats with none open: a greeting and the new-chat box, centred.
function emptyChats(view, cx, card, folders) {
  const box = view.newChatBox;
  const cwd = shared("pipeline.chatCwd") ?? folders[0] ?? home();
  const busy = view.sessBusy === "new";
  const go = (cx) => {
    if (busy) return;
    const text = (box?.value() ?? "").trim();
    box?.set_value("");
    dropDraft(box);
    newChat(view, cx, cwd, text);
  };
  view.newChatGo = go;
  const accent = O.primary;
  const picks = [...new Set([cwd, ...folders, home()])].slice(0, 9);
  const chip = h_flex().id("nc-cwd").h(28).pl(8).pr(6).gap(6).items_center().rounded_full().cursor_pointer()
    .bg(view.cwdMenu ? O.fg + "1a" : O.fg + "0d").hover((st) => st.bg(O.fg + "1a")).tooltip("Where new chats start")
    .on_click((_e, cx) => { view.cwdMenu = !view.cwdMenu; cx.notify(); })
    .child(svg("mods/workspace-chrome/folder.svg").size(13).text_color(O.mutedFg))
    .child(div().text_size(T.sm).font_medium().text_color(O.fg).child(folder(cwd) || "~"))
    .child(svg("mods/workspace-chrome/chevron-down.svg").size(12).text_color(O.mutedFg));
  const send = h_flex().id("nc-send").size(32).flex_none().rounded_full().items_center().justify_center()
    .when(!busy, (el) => el.bg(accent).cursor_pointer().hover((st) => st.opacity(0.85)).on_click((_e, cx) => go(cx)))
    .when(busy, (el) => el.bg(O.muted))
    .child(svg("mods/pipeline-board/icons/arrow-up.svg").size(15).text_color(busy ? O.mutedFg : O.primaryFg));
  // A press anywhere on the box (not just its text rows) types into it: noted as typing (so the page's
  // own click doesn't take the keyboard back), and focused again once the click lands.
  const compose = v_flex().id("nc-box").w_full().gap(10).p(12).rounded(R.lg).bg(NEUTRAL[800]).border(1).border_color(O.cardEdge).shadow_md().relative()
    .child(ui.focusRing(box, R.lg))
    .cursor_text().on_mouse_down("left", () => markTyping()).on_click(() => { try { box?.focus?.(); } catch {} })
    .child(box ? Textarea.new(box).w_full().text_size(T.base).text_color(O.fg) : div())
    .child(h_flex().gap(8).items_center().child(chip).child(div().flex_1())
      .when(busy, (el) => el.child(div().text_size(T.sm).text_color(O.mutedFg).child("Starting…")))
      .child(send));
  // The folders to pick from, under the box while the chip is open; the pick is the new default.
  const menu = view.cwdMenu && h_flex().id("nc-cwds").w_full().flex_wrap().gap(6)
    .children(picks.map((p, i) => h_flex().id(`nc-cwd-${i}`).h(28).px(10).gap(6).items_center().rounded_full().cursor_pointer()
      .border(1).border_color(p === cwd ? accent + "99" : O.cardEdge).bg(p === cwd ? accent + "1f" : "#00000000").hover((st) => st.bg(O.fg + "14"))
      .on_click((_e, cx) => { setShared("pipeline.chatCwd", p); view.cwdMenu = false; cx.notify(); })
      .child(svg("mods/workspace-chrome/folder.svg").size(12).text_color(p === cwd ? accent : O.mutedFg))
      .child(div().text_size(T.sm).text_color(O.fg).child(folder(p) || "~"))));
  return card().id("ss-empty").flex_1().h_full().child(v_flex().id("ss-empty-scroll").size_full().overflow_y_scrollbar()
    .child(v_flex().w_full().min_h_full().items_center().justify_center().px(24).py(32)
      .child(v_flex().w_full().max_w(640).gap(14)
        .child(v_flex().gap(4).items_center().pb(8)
          // Herdr's ram, grainy and fading out toward its chin (icons/ram-grain*.png, made from apps/herdr-icon).
          // The heading sits up over its faded chin.
          .child(image(`mods/pipeline-board/icons/ram-grain${isLight() ? "-light" : ""}.png`).w(320).h(298).mt(-30).opacity(0.75))
          .child(div().mt(-90).text_size(T.xl + 4).font_semibold().text_color(O.fg).child("What are we working on?"))
          .when(Boolean(view.sessError), (el) => el.child(div().text_size(T.sm).text_color(O.failed).child(`Couldn't start it: ${view.sessError}`))))
        .child(compose)
        .when(Boolean(menu), (el) => el.child(menu)))));
}

// The open sessions as tabs: All, then each open one (× closes it). The open ones can be dragged into
// another order (as the right panel's tabs): the tab floats under the pointer, the others slide out of its
// way, and letting go glides it into its spot and keeps that order.
const ST_GAP = 4;
function tabs(view, id) {
  const open = shared("pipeline.sessOpen") ?? [];
  const movable = open.filter((x) => !pinned().some((p) => p.id === x.id));
  const wOf = (k) => view.stW?.[k] ?? 140;
  const xs = (list) => { const at = {}; let x = 0; for (const t of list) { at[t.id] = x; x += wOf(t.id) + ST_GAP; } return at; };
  const drag = view.stDrag;
  let shown = movable;
  if (drag?.moving) {
    const me = movable.find((t) => t.id === drag.key), others = movable.filter((t) => t.id !== drag.key);
    const mid = drag.x + wOf(drag.key) / 2;
    let x = 0, at = others.length;
    for (let j = 0; j < others.length; j++) { if (mid < x + wOf(others[j].id) / 2) { at = j; break; } x += wOf(others[j].id) + ST_GAP; }
    shown = me ? [...others.slice(0, at), me, ...others.slice(at)] : movable;
    drag.order = shown.map((t) => t.id);
  }
  const settle = !drag?.moving ? view.stSettle : null;
  if (settle) shown = settle.order.map((k) => movable.find((t) => t.id === k)).filter(Boolean);
  const live = drag?.moving ? drag : settle;
  const shift = {};
  if (live) { const from = xs(movable), to = xs(shown); for (const t of movable) shift[t.id] = to[t.id] - from[t.id]; }
  const drop = (cx) => {
    const d = view.stDrag;
    view.stDrag = null;
    if (!d?.moving) return;
    view.stDragJust = true;
    view.stDragT = cx.timer.after(60, () => { view.stDragJust = false; });
    if (!d.order) return cx.notify();
    let toX = 0;
    for (const k of d.order) { if (k === d.key) break; toX += wOf(k) + ST_GAP; }
    view.stSettle = { key: d.key, order: d.order, fromX: d.x, toX, go: false };
    const save = () => {
      view.stSettle = null;
      const now = shared("pipeline.sessOpen") ?? [], mov = d.order.map((k) => now.find((x) => x.id === k)).filter(Boolean);
      setShared("pipeline.sessOpen", [...mov, ...now.filter((x) => !d.order.includes(x.id))]);
    };
    view.stSettleT = [cx.timer.after(16, (cx) => { if (view.stSettle) view.stSettle.go = true; cx.notify(); }),
      cx.timer.after(220, (cx) => { save(); cx.notify(); })];
    cx.notify();
  };
  const tab = (key, label, on, onClick, close, live, float = false) => h_flex().id(`st-${key}${float ? "-float" : ""}`).h(32).max_w(220).pl(12).pr(close ? 6 : 12).gap(6).items_center().rounded(R.md).cursor_pointer()
    .when(on, (el) => el.bg(NEUTRAL[900] + "f2").border(1).border_color(O.cardEdge)).when(!on && !float, (el) => el.text_color(O.ink + "b3").hover((st) => st.bg(O.ink + "14")))
    .on_click(() => { if (!view.stDragJust) onClick(); })
    .when(Boolean(live), (el) => el.child(div().size(6).flex_none().rounded_full().bg(O.ready)))
    .child(div().min_w(0).truncate().text_size(T.sm).font_medium().text_color(on || float ? O.fg : O.ink + "cc").child(label))
    .when(Boolean(close), (el) => el.child(div().id(`stx-${key}`).size(18).flex_none().rounded_full().flex().items_center().justify_center()
      .text_color(on ? O.mutedFg : O.ink + "99").hover((st) => st.bg(O.hover).text_color(O.fg))
      .on_click((_e, cx) => { cx.stop_propagation(); close(); cx.notify(); })
      .child(svg("mods/workspace-chrome/x.svg").size(10))));
  // An open one: measured (for the drag), picked up by a press and 5px of movement.
  const openTab = (x, float = false) => {
    const held = Boolean(live) && live.key === x.id;
    if (held && !float) return div().id(`st-gap-${x.id}`).flex_none().w(wOf(x.id)).h(32);
    let el = tab(x.id, x.title, id === x.id, () => setShared("pipeline.sessSel", x.id), () => closeSession(x.id), x.active, float)
      .on_mouse_down("left", (e) => { view.stDrag = { key: x.id, x0: e.position.x, left: xs(movable)[x.id] ?? 0, moving: false }; })
      .on_mouse_up("left", (_e, cx) => drop(cx));
    if (float) return el.absolute().top(0).left(drag?.moving ? drag.x : settle.go ? settle.toX : settle.fromX)
      .when(Boolean(settle), (e2) => e2.transition("left", { duration: 180, easing: "ease-out" }))
      .w(wOf(x.id)).flex_none().bg(NEUTRAL[700]).border(1).border_color("#ffffff26").shadow_lg().hover((h) => h.bg(NEUTRAL[700]));
    el = el.relative().on_size_change((size, cx) => { if (!held && Math.abs(wOf(x.id) - size.width) > 0.5) { (view.stW ??= {})[x.id] = size.width; cx.notify(); } });
    return live ? el.left(shift[x.id] ?? 0).transition("left", { duration: 160, easing: "ease-out" }) : el;
  };
  const floating = live && movable.find((t) => t.id === live.key);
  return h_flex().id("st-strip").flex_none().gap(4).items_center().overflow_x_scroll()
    // A drag follows the pointer anywhere on the strip; letting go anywhere on it ends it.
    .on_mouse_move((e, cx) => {
      const d = view.stDrag;
      if (!d || (!d.moving && Math.abs(e.position.x - d.x0) < 5)) return;
      d.moving = true;
      d.x = d.left + (e.position.x - d.x0);
      cx.notify();
    })
    .on_mouse_up("left", (_e, cx) => drop(cx))
    .child(tab("all", "All sessions", !id, () => setShared("pipeline.sessSel", null), null, false))
    .children(pinned().map((x) => tab(`p-${x.id}`, `📌 ${x.title}`, id === x.id, () => setShared("pipeline.sessSel", x.id), null, (open.find((o) => o.id === x.id) ?? {}).active)))
    .child(h_flex().id("st-open").relative().gap(ST_GAP).items_center()
      .children(movable.map((x) => openTab(x)))
      .when(Boolean(floating), (el) => el.child(openTab(floating, true))));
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

// The chat's squiggle colours come from look.js's SQ (the design system's squiggle palette).
// Each tool's icon (a run of tool calls shows the kinds it used; each call its own).
const TOOL_ICON = { Bash: "workspace-chrome/terminal", BashOutput: "workspace-chrome/terminal", Read: "workspace-chrome/file-text",
  Edit: "workspace-chrome/square-pen", MultiEdit: "workspace-chrome/square-pen", Write: "workspace-chrome/square-pen", NotebookEdit: "workspace-chrome/square-pen",
  Grep: "workspace-chrome/search", Glob: "workspace-chrome/files", ToolSearch: "workspace-chrome/search", WebSearch: "workspace-chrome/search",
  WebFetch: "workspace-chrome/layers", Agent: "pipeline-board/icons/bot", Task: "pipeline-board/icons/bot", Skill: "workspace-chrome/layers",
  TodoWrite: "workspace-chrome/circle-check", SendMessage: "pipeline-board/icons/slack", Artifact: "workspace-chrome/monitor" };
// Each kind of tool in its own colour (tokens, so light mode shades them): the shell green, files blue,
// MCP tools (Linear, Slack, Notion…) violet, skills and subagents gold, the web sky; the rest stay quiet.
const KIND_OF = { Bash: "shell", BashOutput: "shell", KillShell: "shell", Read: "files", Edit: "files", MultiEdit: "files", Write: "files",
  NotebookEdit: "files", Grep: "files", Glob: "files", Agent: "agents", Task: "agents", Skill: "agents", WebSearch: "web", WebFetch: "web" };
export const kindColor = (kind) => ({ shell: O.ready, files: O.working, mcp: SQ.move, agents: O.gold, web: SQ.more }[kind] ?? SQ.quiet);
// An MCP server's readable name: mcp__claude_ai_Slack__… → Slack, mcp__plugin_linear_linear__… → Linear.
const mcpServer = (seg) => {
  const s = seg.replace(/^claude_ai_/, "").replace(/^plugin_([^_]+)_.*$/, "$1").replace(/_/g, " ");
  return s.charAt(0).toUpperCase() + s.slice(1);
};
const toolOf = (line) => {
  const m = /^⚙ ([^:]+):\s?(.*)$/.exec(line) ?? [null, "", line.replace(/^⚙ /, "")];
  const name = m[1].trim();
  const mcp = name.startsWith("mcp__");
  const kind = mcp ? "mcp" : KIND_OF[name] ?? "other";
  const icon = TOOL_ICON[name] ?? (mcp ? "workspace-chrome/server" : "workspace-chrome/settings");
  const parts = name.split("__");
  return { name: mcp ? `${mcpServer(parts[1] ?? "")} · ${(parts.slice(2).join(" ") || "").replace(/[_-]/g, " ")}` : name, what: m[2], icon, kind, color: kindColor(kind) };
};
// Claude Code's working words: one while it works (changes every few seconds), its past tense once the
// turn is done ("Cooked for 2m 9s").
const VERBS = [["Cooking", "Cooked"], ["Churning", "Churned"], ["Brewing", "Brewed"], ["Pondering", "Pondered"], ["Crunching", "Crunched"],
  ["Noodling", "Noodled"], ["Simmering", "Simmered"], ["Tinkering", "Tinkered"], ["Whirring", "Whirred"], ["Conjuring", "Conjured"],
  ["Percolating", "Percolated"], ["Mulling", "Mulled"], ["Forging", "Forged"], ["Cranking", "Cranked"], ["Baking", "Baked"]];
const hashOf = (str) => [...String(str)].reduce((h, ch) => (h * 31 + ch.charCodeAt(0)) >>> 0, 7);
const dur = (secs) => (secs < 60 ? `${secs}s` : secs < 3600 ? `${Math.floor(secs / 60)}m ${secs % 60}s` : `${Math.floor(secs / 3600)}h ${Math.floor((secs % 3600) / 60)}m`);

// Who sent a message the board or a bot typed into a chat (not Dylan), and the rest of it; null for his own.
const AUTO = [
  [/^Board check-in:\s*/, "Board"], [/^Auto-pull started\b/, "Auto-pull", false], [/^Queen:\s*/, "Queen"],
  [/^Shepherd (PLAT-\d+):\s*/, "Shepherd"], [/^(Dylan reopened you after Herdr restarted|Dylan paused you|Dylan resumed you)/, "Board", false],
  [/^Dylan's answer to "/, "Board", false], [/^Captain:\s*/, "Captain"], [/^\[(board|pipe|hive)\]\s*/i, "Board"],
];
export function autoSender(text) {
  const t = String(text ?? "");
  for (const [re, who, strip = true] of AUTO) {
    const m = re.exec(t);
    if (m) return { who: who === "Shepherd" ? `Shepherd ${m[1]}` : who, text: strip ? t.slice(m[0].length) : t };
  }
  return null;
}

export function transcriptPage(view, cx, id, { pane = false, inbox = false } = {}) {
  view.bubSz ??= {}; // squiggles' measured sizes
  const { you: EMBER, quiet: TOOLS, more: MORE, move: NAV } = SQ;
  const s = (view.sessions ?? []).find((x) => x.id === id) ?? view.tr?.data?.session ?? { id, title: "Session" };
  // Load on open; an active session refreshes every 5 s while it's shown.
  const every = Date.now() - (view.trFast ?? 0) < 120000 ? 1500 : 5000;
  // While it's live, wake again after `every` to look for new messages (a page nobody touches redraws on its own).
  // (It reads the chat itself, which redraws only when something's new: not a redraw every 1.5s.)
  // It re-arms itself while this chat is still the one shown and live (no redraw needed to keep going).
  view.trShownId = id;
  const poll = (cx) => {
    view.trPoll = null;
    if (view.trShownId !== id || !((view.sessions ?? []).find((x) => x.id === id)?.active || herdrTerm(id))) return;
    if (view.tr?.id === id && !view.tr?.loading) loadTranscript(view, id, cx);
    view.trPoll = cx.timer.after(Date.now() - (view.trFast ?? 0) < 120000 ? 1500 : 5000, poll);
  };
  if (cx && (s.active || herdrTerm(id)) && !view.trPoll) view.trPoll = cx.timer.after(every, poll);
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
    : subs.some((x) => x.active) ? v_flex().id("ss-subs").flex_none().px(8).py(6).gap(4).border_b(1).border_color(O.border)
      .child(h_flex().child(squiggled(h_flex().id("ss-subs-h").h(26).px(12).gap(8).items_center().rounded_full().cursor_pointer().bg(O.hover)
        .text_size(T.sm).text_color(O.mutedFg).hover((st) => st.bg(O.muted).text_color(O.fg))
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
  // Links: every url in Claude's replies (desk transcript gathers them), newest first, behind a pill that
  // opens them as a list over the chat.
  const links = !isSub && view.tr?.id === id ? view.tr?.data?.links ?? [] : [];
  const linkStrip = links.length ? h_flex().id("ss-links").flex_none().px(8).py(6).border_b(1).border_color(O.border)
    .child(Popup.new("ss-links-pop", squiggled(h_flex().id("ss-links-h").h(26).px(12).gap(8).items_center().rounded_full().cursor_pointer()
      .bg(O.hover).text_size(T.sm).text_color(O.mutedFg).hover((st) => st.bg(O.muted).text_color(O.fg))
      .on_click((_e, cx) => { view.linksOpen = !view.linksOpen; cx.notify(); })
      .child(div().child(`🔗 ${links.length} link${links.length === 1 ? "" : "s"}`))
      .child(div().child(view.linksOpen ? "▾" : "▸")), "links", view.bubSz, NAV + "b3", { r: 13, amp: 1, period: 10 })).anchor("top_left")
      .when(Boolean(view.linksOpen), (el) => el.content(v_flex().id("ss-links-menu").mt(6).w(420).p(6)
        .rounded(R.card).bg(O.card).border(1).border_color(O.cardEdge).shadow_lg().overflow_hidden()
        .on_mouse_down_out((_e, cx) => { view.linksOpen = false; cx.notify(); })
        // (A scroll list needs a set height: as tall as its rows, up to 10 of them.)
        .child(v_flex().id("ss-links-list").h(Math.min(links.length, 10) * 38 - 2).gap(2).overflow_y_scrollbar()
          .children(links.map((l, i) => h_flex().id(`ss-link-${i}`).h(36).px(8).gap(10).items_center().rounded(R.md).cursor_pointer()
            .hover((st) => st.bg(O.hover)).tooltip(l.url)
            .on_click((_e, cx) => { view.linksOpen = false; openLink(l.url); cx.notify(); })
            .child(div().w(56).flex_none().font_family(MONO).text_size(T.xs).text_color(O.passive).child(l.kind))
            .child(div().flex_1().min_w(0).truncate().text_size(T.base).text_color(O.fg).child(l.label))
            .child(div().flex_none().text_size(T.xs).text_color(O.passive).child(ago(l.at)))))))))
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
  // The last 30 to start (each a message drawn every redraw: 80 ran past Herdr's time for one); ↑ Load earlier adds more.
  const shown = view.trShow[id] ?? 30;
  const msgs = all.slice(-shown);
  const items = [];
  // Thinking isn't a message: it joins the run of tool calls next to it (its time on the chip, a line
  // in the rail), or, before a reply, shows as its own "Thought for 12s" line.
  let think = 0;
  const flushThink = () => { if (think) { items.push({ thought: think }); think = 0; } };
  for (const m of msgs) {
    if (m.kind === "thinking") {
      const last = items[items.length - 1];
      if (last?.tools) { last.think = (last.think ?? 0) + (m.secs ?? 1); last.tools.push(`✻ ${m.secs ?? 1}`); } else think += m.secs ?? 1;
      continue;
    }
    const tool = m.role === "assistant" && !m.kind && m.text.split("\n").every((l) => l.startsWith("⚙ "));
    const last = items[items.length - 1];
    if (tool && last?.tools) last.tools.push(...m.text.split("\n"));
    else if (tool) { items.push({ tools: [...(think ? [`✻ ${think}`] : []), ...m.text.split("\n")], think: think || 0 }); think = 0; }
    else { flushThink(); items.push(m); }
  }
  flushThink();
  const busy = view.sessBusy === id;
  const tail = items[items.length - 1];
  // Working: Herdr's own word for its terminal when it says "working"; otherwise a guess from the thread's
  // last item (a tool call, a thought, your message), believed only while the thread changed in the last
  // 30s or a message was just sent. (The guess alone showed "Noodling…" on chats long finished.)
  const termNow = herdrTerm(id);
  const termWorking = Boolean(termNow) && agents().some((a) => a.address === termNow.address && a.status === "working");
  const guess = Boolean(s.active || termNow) && !isSub && Boolean(tail) && !view.tr?.loading
    && (Boolean(tail.tools) || Boolean(tail.thought) || Boolean(tail.pending) || (tail.role === "user" && tail.kind !== "command"));
  const fresh = Boolean(tail?.pending) || Date.now() - (view.trChangedAt?.[id] ?? 0) < 30000;
  const working = !isSub && (termWorking || (guess && fresh));
  // What it's doing (reading, editing, running, delegating, waiting on you), for the animation under the
  // thread; Herdr's "blocked" on its terminal means a prompt is waiting. A turn that just ended shows Done briefly.
  const liveTerm = herdrTerm(id);
  const blocked = Boolean(liveTerm) && agents().some((a) => a.address === liveTerm.address && a.status === "blocked");
  view.wasWorking ??= {}; view.doneAt ??= {};
  if (working || blocked) view.doneAt[id] = 0;
  else if (view.wasWorking[id]) view.doneAt[id] = Date.now();
  view.wasWorking[id] = working || blocked;
  const activity = (working || blocked) && !isSub ? activityOf(tail, blocked) : null;
  // A question or permission it's waiting on (pipe-hook records it; the board polls every 5 s): a card in
  // the thread whose buttons press the answer in its terminal. Answered, it leaves the list at once.
  // (A plain question at the end of a reply gets no card: it's in the thread, and the box below answers it.
  // Cards are for what the box can't answer: a choice dialog or a permission prompt.)
  const need = isSub ? null : (shared("pipeline.sessNeeds") ?? []).find((n) => n.id === id && n.kind !== "waiting"
    && (n.kind === "permission" || n.dialog || (n.questions ?? []).length > 0)) ?? null;
  const needAddr = liveTerm?.address ?? need?.addr ?? null;
  // The card's picks for this question (a new question starts empty).
  view.qPick ??= {};
  const pickKey = `${id}|${need?.at ?? ""}`;
  if (need && !view.qPick[pickKey]) view.qPick[pickKey] = {};
  const needPicks = need ? view.qPick[pickKey] : null;
  const pressNeed = needAddr ? (keys, cx) => {
    setShared("pipeline.sessNeeds", (shared("pipeline.sessNeeds") ?? []).filter((n) => n.id !== id));
    view.trFast = Date.now();
    cx.spawn(async () => {
      for (const group of Array.isArray(keys[0]) ? keys : [keys]) await exec(HC, ["keys", needAddr, ...group]).catch(() => null);
      await exec(DESK, ["needs", "--drop", id]).catch(() => null);
    });
    cx.notify();
  } : null;
  // The card's top bar: ‹ back, the title with its folder · branch · when under it, and the state or
  // Continue on the right. (Folder only; the full path on hover.)
  const header = v_flex().flex_none().gap(6).px(8).pt(6).pb(12).border_b(1).border_color(O.border)
    .child(h_flex().gap(10).items_center()
      // (Beside the inbox the list is right there: the back arrow only shows when narrow, where the chat fills the page.)
      .when(!pane && (!inbox || Boolean(view.narrow?.())), (el) => el.child(div().id("ss-back").size(30).flex_none().rounded_full().flex().items_center().justify_center().cursor_pointer()
        .text_color(O.mutedFg).hover((st) => st.bg(O.hover).text_color(O.fg)).tooltip("All sessions")
        .on_click(() => setShared("pipeline.sessSel", null))
        .child(svg("mods/workspace-chrome/chevron-left.svg").size(16))))
      .child(v_flex().flex_1().min_w(0).gap(2)
        .child(sessionTitle(view, s.id, titleOf(s), (el) => el.text_size(T.md).font_semibold().text_color(O.fg)))
        .child(div().id("ss-where").truncate().text_size(T.xs).text_color(O.mutedFg).tooltip(s.cwd ?? "")
          .child(`${folder(s.cwd)}${s.branch && s.branch !== "HEAD" ? ` · ${s.branch}` : ""} · ${s.active ? "active now" : `${ago(s.at)} ago`}`)))
      // Its session id, to the clipboard (for `claude --resume <id>`): the icon turns to a check a moment.
      .child(copyIdBtn(view, s.id, 30))
      .when(!pane, (el) => el.child(div().id("ss-beside").size(30).flex_none().rounded_full().flex().items_center().justify_center().cursor_pointer()
        .text_color(O.mutedFg).hover((st) => st.bg(O.hover).text_color(O.fg)).tooltip("Open beside (right panel)")
        // Moving it beside: its tab closes here and the main area goes back to All sessions.
        .on_click(() => { openBeside(s); closeSession(s.id); setShared("pipeline.sessSel", null); })
        .child(svg("mods/workspace-chrome/panel-right.svg").size(14))))
      .child(div().id("ss-archive").size(30).flex_none().rounded_full().flex().items_center().justify_center().cursor_pointer()
        .text_color(archived().has(s.id) ? O.fg : O.mutedFg).hover((st) => st.bg(O.hover).text_color(O.fg))
        .tooltip(archived().has(s.id) ? "Unarchive" : "Archive")
        .on_click((_e, cx) => { toggleArchive(s.id); cx.notify(); })
        .child(svg("mods/workspace-chrome/archive.svg").size(14)))
      .child(div().id("ss-pin").size(30).flex_none().rounded_full().flex().items_center().justify_center().cursor_pointer()
        .text_color(pinned().some((x) => x.id === s.id) ? O.gold : O.mutedFg).hover((st) => st.bg(O.hover).text_color(O.fg))
        .tooltip(pinned().some((x) => x.id === s.id) ? "Unpin" : "Pin")
        .on_click((_e, cx) => { togglePin(s); cx.notify(); })
        .child(svg("mods/workspace-chrome/pin.svg").size(14)))
      .when(!isSub && !s.active && !herdrTerm(s.id), (el) => el.child(ui.button("ss-continue", busy ? "Starting…" : "Continue in Herdr", { variant: "default", size: "xs", onClick: busy ? null : (cx) => continueSession(view, s, cx) })))
      .when(Boolean(herdrTerm(s.id)), (el) => el.child(h_flex().h(24).px(9).gap(6).flex_none().items_center().rounded_full().bg(O.ready + "26")
        .child(div().size(6).rounded_full().bg(O.ready)).child(div().text_size(T.sm).font_semibold().text_color(O.ready).child("Live in Herdr"))))
      // End it: its terminal stops; it stays here and Continue resumes it.
      .when(!isSub && Boolean(herdrTerm(s.id)), (el) => el.child(ui.button("ss-kill", "End chat", { variant: "destructive", size: "xs",
        onClick: (cx) => { killChat(s.id); view.trFast = Date.now(); cx.notify(); } })))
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
    .bg(O.hover).text_size(T.sm).text_color(O.mutedFg).hover((st) => st.bg(O.muted).text_color(O.fg))
    .on_click((_e, cx) => { onClick(cx); cx.notify(); }).child(label), `chip-${key}`, view.bubSz, color + "b3", { r: 13, amp: 1, period: 10 });
  // (In a row, so the chip is as wide as its words rather than the message.)
  const moreBtn = (key) => h_flex().pt(6).child(chip(`tmm-${key}`, "Show more ↓", MORE, () => view.trOpen.add(key), `more-${key}`));
  view.bubSz ??= {};
  // Your messages are always ember (the live chat's squiggle too), whatever backdrop Agents wears: a
  // pale backdrop like slate made them read as white.
  const tint = O.fg;
  const bubble = (m, i) => {
    const key = `${id}-${i}`;
    // Squiggles only on the last few (a drawn path each, every redraw: a long chat's dozens of them ran
    // past Herdr's time for a redraw, "interrupted"); older ones get a plain line in the same colour.
    const recent = i >= items.length - 12;
    const sqz = (el, k, sz, col, o) => (recent ? squiggled(el, k, sz, col, o) : el.border(1).border_color(String(col).slice(0, 7) + "59"));
    // A run of tool calls: a little squiggle chip (lagoon); open, its calls hang off a wavy rail.
    if (m.tools) {
      const open = view.trOpen.has(key);
      const calls = m.tools.filter((l) => !l.startsWith("✻ ")).map(toolOf);
      // The chip takes the colour of the kind it used most; each kind's icon in its own colour.
      const tally = {};
      for (const t of calls) tally[t.kind] = (tally[t.kind] ?? 0) + 1;
      const main = kindColor(Object.entries(tally).sort((a, b) => b[1] - a[1])[0]?.[0] ?? "other");
      const kinds = [...new Map(calls.map((t) => [t.icon, t])).values()].slice(0, 5);
      return v_flex().id(`tm-${i}`).gap(6).items_start()
        .child(sqz(h_flex().id(`tmt-${i}`).h(26).px(12).gap(6).items_center().rounded_full().cursor_pointer().bg(O.hover)
          .text_size(T.xs).font_family(MONO).text_color(O.mutedFg).hover((st) => st.bg(O.muted).text_color(O.fg))
          .on_click((_e, cx) => { if (open) view.trOpen.delete(key); else view.trOpen.add(key); cx.notify(); })
          .children(kinds.map((t) => svg(`mods/${t.icon}.svg`).size(12).flex_none().text_color(t.color)))
          .child(`${calls.length} tool call${calls.length === 1 ? "" : "s"}${m.think ? ` · thought ${dur(m.think)}` : ""}`).child(open ? "▾" : "▸"),
          `tc-${key}`, view.bubSz, main + "80", { r: 13, amp: 1, period: 10 }))
        .when(open, (el) => el.child(railed(v_flex().id(`tmr-${i}`).ml(10).gap(4).max_w(760)
          .children(m.tools.map((l, j) => {
            if (l.startsWith("✻ ")) return h_flex().id(`tml-${i}-${j}`).gap(8).items_center().text_size(T.xs).italic().text_color(MORE)
              .child(div().w(12).flex_none().text_center().child("✻")).child(`Thought for ${dur(Number(l.slice(2)) || 1)}`);
            const t = toolOf(l); return h_flex().id(`tml-${i}-${j}`).gap(8).items_center().min_w(0)
            .child(svg(`mods/${t.icon}.svg`).size(12).flex_none().text_color(t.color))
            .child(div().flex_none().font_family(MONO).text_size(T.xs).font_semibold().text_color(t.kind === "other" ? O.fg : t.color).child(t.name))
            .child(div().flex_1().min_w(0).truncate().text_size(T.xs).text_color(O.mutedFg).child(t.what)); })),
          `tr-${key}`, view.bubSz, main + "66")));
    }
    // Thinking before a reply: a quiet line.
    if (m.thought) return h_flex().id(`tm-${i}`).gap(6).items_center().pl(2).text_size(T.xs).italic().text_color(MORE)
      .child("✻").child(`Thought for ${dur(m.thought)}`);
    // The end of a turn: "Cooked for 2m 9s", in the terminal's way.
    if (m.kind === "turn") return h_flex().id(`tm-${i}`).gap(6).items_center().pl(2).text_size(T.xs).text_color(O.passive)
      .child(div().text_color(EMBER).child("✻")).child(`${VERBS[hashOf(m.at) % VERBS.length][1]} for ${dur(m.secs ?? 0)}`);
    // Where Claude Code compacted the chat (its summary is hidden): a line across with the words in the middle.
    if (m.kind === "compacted") return h_flex().id(`tm-${i}`).w_full().gap(10).items_center().py(4).text_size(T.xs).text_color(O.passive)
      .child(div().flex_1().h(1).bg(O.border)).child(div().flex_none().child("✻ Conversation compacted")).child(div().flex_1().h(1).bg(O.border));
    // A slash command you ran, and what it printed (they don't go to Claude, so no bubble of their own).
    // (A terminal line, like a ! shell command: a blue / where that has a green $.)
    if (m.kind === "command") return h_flex().id(`tm-${i}`).w_full().justify_end()
      .child(h_flex().id(`tmc-${i}`).max_w(640).min_w(0).px(10).py(6).gap(8).items_start().rounded(R.md).bg(O.page).border(1).border_color(O.border)
        .child(div().flex_none().font_family(MONO).text_size(T.sm).font_bold().text_color("#60a5fa").child("/"))
        .child(div().min_w(0).font_family(MONO).text_size(T.sm).text_color(O.fg).child(String(m.text).replace(/^\//, ""))));
    // Sent by the board or another bot, not typed by Dylan (a check-in, the queen's orders, a shepherd's
    // relay, a revive): a quiet system line saying who, not a bubble of his.
    const auto = m.role === "user" && !m.kind && autoSender(m.text);
    if (auto) return h_flex().id(`tm-${i}`).w_full().gap(8).items_start().px(2).py(2)
      .child(div().flex_none().mt(1).px(6).h(18).rounded(R.sm).bg(O.fg + "0f").border(1).border_color(O.border).flex().items_center()
        .font_family(MONO).text_size(T.xs).text_color(O.mutedFg).child(auto.who))
      .child(div().flex_1().min_w(0).font_family(MONO).text_size(T.xs).line_height(1.5).text_color(O.mutedFg).child(clip(auto.text, key).text));
    // A "!" shell command: a terminal line ($ and the command, mono, on the right like your messages);
    // what it printed in a dark mono box under it.
    if (m.kind === "shell") return h_flex().id(`tm-${i}`).w_full().justify_end()
      .child(h_flex().id(`tms-${i}`).max_w(640).min_w(0).px(10).py(6).gap(8).items_start().rounded(R.md).bg(O.page).border(1).border_color(O.border)
        .child(div().flex_none().font_family(MONO).text_size(T.sm).font_bold().text_color(O.ready).child("$"))
        .child(div().min_w(0).font_family(MONO).text_size(T.sm).text_color(O.fg).child(m.text)));
    if (m.kind === "shellout") {
      const o = clip(m.text, key);
      return v_flex().id(`tm-${i}`).w_full().min_w(0).max_w(760).self_end().px(12).py(8).rounded(R.md).bg(O.page).border(1).border_color(O.border)
        .child(div().font_family(MONO).text_size(T.xs).line_height(1.5).text_color(O.mutedFg).child(o.text)).when(o.more, (el) => el.child(moreBtn(key)));
    }
    if (m.kind === "output") {
      const o = clip(m.text, key);
      return v_flex().id(`tm-${i}`).w_full().min_w(0).max_w(760).px(12).py(8).rounded(R.md).bg(NEUTRAL[900]).border(1).border_color(O.border)
        .child(div().font_family(MONO).text_size(T.xs).text_color(O.mutedFg).child(o.text)).when(o.more, (el) => el.child(moreBtn(key)));
    }
    const c = clip(m.text, key);
    // Pasted images, above the message (a click opens the full picture).
    const pics = (m.images ?? []).length ? h_flex().id(`tmi-${i}`).w_full().gap(6).flex_wrap().when(m.role === "user", (el) => el.justify_end())
      // Each picture in a faded squiggle frame (quiet, like tool calls), inset enough that the picture's
      // square corners sit inside the frame's curves (Herdr clips to rectangles, not rounded corners).
      .children(m.images.map((src, j) => { const fc = TOOLS; return sqz(div().id(`tmi-${i}-${j}`).p(7).rounded(R.lg)
        .bg(fc + "14").cursor_pointer().tooltip("Open the full picture")
        .on_click(() => exec("open", [`${home()}/.config/herdr-app/${src}`]))
        // Full width, cut off at the max height: a long screenshot shows its top instead of shrinking to a sliver.
        .child(div().max_h(pane ? 200 : 300).rounded(R.md).overflow_hidden().child(image(src).w(pane ? 260 : 420))),
        `img-${key}-${j}`, view.bubSz, fc + "99", { r: 14, amp: 1.2, period: 12 }); })) : null;
    // The widest a bubble of yours gets: its cap, or the transcript's width when that's narrower.
    const bubCap = Math.max(120, Math.min(pane ? 340 : 640, (view.trW ?? Infinity) - 40));
    const msg = m.role === "user"
      // (min_w 0: a bubble narrower than its text wraps it instead of running off the panel.)
      // Yours in the app's squiggle: a soft fill in the Agents colour with a wavy outline, sized to the bubble.
      ? h_flex().id(`tm-${i}`).w_full().min_w(0).justify_end().child(v_flex().id(`tmb-${i}`).relative().min_w(0).max_w(bubCap).flex_shrink(1).px(14).py(10).rounded(R.lg).bg(isLight() ? O.cardHover : NEUTRAL[800]).border(1).border_color(O.cardEdge)
        // Text too long for one line gets the bubble's full width to wrap in (left to shrink on a narrow
        // window, it shrank to a letter wide and the message ran down the screen one letter a line).
        .when(longest(c.text) * 7.5 + 28 >= bubCap, (el) => el.w(bubCap))
        .on_size_change((size, cx) => {
          const o = view.bubSz[key];
          if (!o || Math.abs(o.w - size.width) > 0.5 || Math.abs(o.h - size.height) > 0.5) { view.bubSz[key] = { w: size.width, h: size.height }; cx.notify(); }
        })
        .child(markdown(c.text, `tm-${i}-md`)).when(c.more, (el) => el.child(moreBtn(key))))
      : v_flex().id(`tm-${i}`).w_full().min_w(0).max_w(760).child(markdown(c.text, `tm-${i}-md`)).when(c.more, (el) => el.child(moreBtn(key)));
    // Queued (sent while Claude is busy, waiting for its turn): Send now stops what it's doing so this goes in
    // straight away (Esc; then Enter, in case Claude Code put the queued message back in its box).
    const sendNow = m.pending && working ? h_flex().w_full().justify_end().child(h_flex().id(`tmq-${i}`).h(24).px(10).gap(6).items_center().rounded_full()
      .cursor_pointer().bg(O.fg + "0f").border(1).border_color(O.border).hover((st) => st.bg(O.fg + "1f"))
      .tooltip("Stop what Claude is doing and send this now")
      .on_click((_e, cx) => {
        const tm = herdrTerm(id);
        if (!tm) return;
        exec(HC, ["keys", tm.address, "esc"]).catch(() => null);
        view.sendNowT = cx.timer.after(900, () => { exec(HC, ["keys", tm.address, "enter"]).catch(() => null); view.trFast = Date.now(); });
        cx.notify();
      })
      .child(div().text_size(T.xs).font_medium().text_color(O.fg).child("Send now"))) : null;
    if (!pics) return m.pending ? v_flex().w_full().gap(4).child(div().w_full().opacity(0.6).child(msg)).when(Boolean(sendNow), (el) => el.child(sendNow)) : msg;
    return v_flex().id(`tmw-${i}`).w_full().gap(6).child(v_flex().w_full().gap(6).when(Boolean(m.pending), (el) => el.opacity(0.6)).child(pics).when(Boolean(String(m.text ?? "").trim()), (el) => el.child(msg)))
      .when(Boolean(sendNow), (el) => el.child(sendNow));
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
  // Shell mode, as Claude Code's own box shows it: a message starting with ! turns the box pink and mono.
  const SHELL = "#f472b6";
  const shellMode = /^!/.test(typed);
  // Command mode: a message starting with / turns the box blue (↑↓ pick from the menu, Tab completes).
  const CMD = "#60a5fa";
  const cmdMode = !shellMode && /^\//.test(typed);
  const modeCol = shellMode ? SHELL : cmdMode ? CMD : null;
  // Escape hides the menu until the text changes; the selection resets when it does.
  if (view.cmdFor !== typed) { view.cmdFor = typed; view.cmdSel = 0; view.cmdHide = false; }
  const matches = view.cmdHide ? null : commandMatches(view, s.cwd, typed);
  const sel = Math.min(view.cmdSel ?? 0, Math.max(0, (matches?.length ?? 1) - 1));
  if (cx && matches?.length && !view.cmdKeysBound && view.rebindCmdKeys) {
    view.cmdKeysBound = true;
    view.cmdKeysT = cx.timer.after(0, (cx) => view.rebindCmdKeys(cx));
  }
  const complete = (c) => { view.sessReply.set_value?.(`${c.name} `); view.sessReply.focus?.(); };
  const send = (cx) => {
    const text = (view.sessReply?.value?.() ?? "").trim();
    // Enter on a half-typed /command picks the top match instead of sending it.
    const m = view.cmdHide ? null : commandMatches(view, s.cwd, text);
    if (m?.length && !m.some((c) => c.name === text)) { complete(m[Math.min(view.cmdSel ?? 0, m.length - 1)]); cx.notify(); return; }
    if ((!text && !pending.length) || elsewhere) return;
    view.sessReply.set_value?.(""); dropDraft(view.sessReply);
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
  // A plain solid button (the box around it is the squiggle): ember when there's something to send,
  // a quiet grey pill when not.
  const sendInk = canSend ? O.primaryFg : O.mutedFg;
  const sendBtn = h_flex().id("ss-send").h(32).px(14).gap(6).items_center().rounded_full().flex_none()
    .text_size(T.sm).font_semibold().text_color(sendInk)
    .when(canSend, (el) => el.bg(O.primary).cursor_pointer().hover((st) => st.opacity(0.85)).on_click((_e, cx) => send(cx)))
    .when(!canSend, (el) => el.bg(O.muted).cursor_default())
    .child(div().child(busy ? "Starting…" : "Send"))
    .child(svg("mods/pipeline-board/icons/arrow-up.svg").size(13).text_color(sendInk));
  // One line: attach, the text, the terminal and Send in a row. Once the text wraps it gets the box's
  // whole width, the buttons a row of their own under it (it goes back to one row when it's short again:
  // shorter than when it wrapped, so it doesn't flip back and forth at the edge).
  if (view.composeTall && (!typed.includes("\n") && typed.length < (view.composeTallAt ?? 0) * 0.8)) view.composeTall = false;
  const tall = Boolean(view.composeTall) && !elsewhere;
  const attachBtn = !elsewhere ? iconBtn("ss-attach", "mods/pipeline-board/icons/paperclip.svg", "Attach images (or paste one)", (cx) => pickImages(view, cx)) : null;
  const termBtn = term ? iconBtn("ss-term", "mods/workspace-chrome/terminal.svg", "Open its terminal",
    () => view.openCenter({ key: `sess-${id}`, addr: term.address, role: "assistant", who: s.title }, "terminal")) : null;
  const field = div().id("ss-field").flex_1().min_w(0).min_h(32).flex().items_center()
    .on_size_change((size, cx) => { if (!view.composeTall && size.height > 40) { view.composeTall = true; view.composeTallAt = typed.length; cx.notify(); } })
    .child(elsewhere
      ? div().py(2).px(4).text_size(T.sm).text_color(O.mutedFg).child("Running in another terminal: /exit it there (or Continue here anyway) to chat here.")
      : Textarea.new(view.sessReply).w_full().text_size(T.base).text_color(modeCol ?? O.fg).when(Boolean(modeCol), (el) => el.font_family(MONO)));
  const composeRow = tall
    ? v_flex().id("ss-compose").gap(8).p(10)
      .child(h_flex().w_full().px(4).child(field))
      .child(h_flex().w_full().gap(8).items_center()
        .when(Boolean(attachBtn), (el) => el.child(attachBtn)).child(div().flex_1())
        .when(Boolean(termBtn), (el) => el.child(termBtn)).when(!elsewhere, (el) => el.child(sendBtn)))
    : h_flex().id("ss-compose").gap(8).items_end().p(10)
      .when(Boolean(attachBtn), (el) => el.child(attachBtn))
      
      // As tall as the buttons, text centred in it, so one line sits level with them.
      .child(field)
      // Its terminal, for what the conversation can't show (a permission prompt, a menu).
      .when(Boolean(termBtn), (el) => el.child(termBtn))
      .when(!elsewhere, (el) => el.child(sendBtn));
  const card = v_flex().id("ss-compose-card").flex_none().rounded(R.lg)
    .bg(isLight() ? NEUTRAL[900] : NEUTRAL[800]).shadow_sm()
    .key_context(matches?.length ? "HiveCmdList" : "HiveCompose")
    // Ctrl pressed and let go on its own: out of the box, back to moving around (the keys walk the
    // area it's in, which lights up). Ctrl with a key (Ctrl+A…) doesn't count.
    .on_modifiers_changed((e, cx) => {
      const m = e.modifiers ?? {};
      if (m.control && !m.shift && !m.alt && !m.platform && !m.function) { view.ctrlSolo = Date.now(); return; }
      const solo = !m.control && view.ctrlSolo && Date.now() - view.ctrlSolo < 800;
      view.ctrlSolo = null;
      if (!solo) return;
      const zone = props()?.part === "session" && props()?.side === "right" ? "right" : "main";
      view.zoneFocus?.focus?.();
      setShared("pipeline.zone", { zone, at: Date.now(), quiet: true });
      view.zoneBorder?.(zone);
      cx.notify();
    })
    .on_key_down(() => { view.ctrlSolo = null; })
    .children([cmdMenu, tray].filter(Boolean))
    .when(Boolean(modeCol), (el) => el.child(h_flex().px(14).pt(8).gap(6).items_center()
      .child(div().font_family(MONO).text_size(T.xs).font_bold().text_color(modeCol).child(shellMode ? "!" : "/"))
      .child(div().text_size(T.xs).font_medium().text_color(modeCol)
        .child(shellMode ? "Shell mode · runs as a command in its terminal" : "Command · ↑↓ to pick, Tab to complete, Enter to run"))))
    .child(composeRow);
  // Escape (no / menu open): stop the session mid-turn, as Esc does in its terminal; the box keeps focus for the next message.
  const interrupt = (cx) => {
    if (!term) return;
    exec(HC, ["keys", term.address, "esc"]).then(() => { view.trFast = Date.now(); }).catch(() => null);
    cx.notify();
  };
  // A command or agent running: it goes to the background (Ctrl+B in its terminal; ⌘B is taken here).
  const background = (cx) => {
    if (!term) return;
    exec(HC, ["keys", term.address, "ctrl+b"]).then(() => { view.trFast = Date.now(); }).catch(() => null);
    cx.notify();
  };
  const composer = isSub ? null : ["up", "down", "tab", "escape"].reduce((el, k) => el.on_action(`hive_cmd_${k}`, (_e, cx) => cmdKey(k, cx)),
    squiggled(card, "compose", view.bubSz).child(ui.focusRing(view.sessReply, R.lg))
      .when(Boolean(modeCol), (el) => el.border_color(modeCol + "aa").bg(modeCol + "0d"))).on_action("hive_interrupt", (_e, cx) => (runningBox ? background(cx) : interrupt(cx)));
  // What's running (the whole command or task): Esc sends it to the background (or the button); Stop stops the turn.
  const keyBtn = (bid, keys, word, onClick) => h_flex().id(bid).h(22).px(8).gap(5).items_center().rounded(R.md).cursor_pointer()
    .bg(O.muted).text_size(T.xs).text_color(O.mutedFg).hover((st) => st.bg(O.hover).text_color(O.fg))
    .on_click((_e, cx) => onClick(cx))
    .child(div().font_family(MONO).text_color(O.fg).child(keys)).child(div().child(word));
  const runningBox = working && term && activity?.detail && ["running", "delegating"].includes(activity.kind)
    ? v_flex().id("ss-running").gap(6).ml(52).child(div().font_family(MONO).text_size(T.xs).text_color(O.mutedFg).child(activity.detail))
      .child(h_flex().gap(6).child(keyBtn("ss-bg", "Esc", "Background", background)).child(keyBtn("ss-stop", "■", "Stop", interrupt)))
    : null;
  // A wide window keeps the conversation (and its box) in a centred column at most CHAT_W wide.
  // In a side panel it's at most 720 wide, centred, however wide the panel is dragged.
  const CHAT_W = pane ? 720 : 960;
  const side = Math.max(10, Math.floor(((view.trW ?? 0) - CHAT_W) / 2));
  return v_flex().flex_1().min_h(0).when(!pane && !inbox, (el) => el.px(view.narrow?.() ? 12 : 20).pt(8).pb(16)).when(pane, (el) => el.p(8)).gap(12)
    .when(!pane && !inbox, (el) => el.child(tabs(view, id)))
    // The rounded frame keeps a 6px inset the scrolling content never enters (Herdr clips to
    // rectangles, so content scrolled into the corners would square them off).
    .child(v_flex().id("ss-tr-frame").flex_1().min_h(0).p(6).rounded(R.box).bg(NEUTRAL[900] + "e6").border(1).border_color(O.cardEdge)
      // (In the side panel its own header names the session: no second one here.)
      .when(!pane, (el) => el.child(header))
      .when(Boolean(subStrip), (el) => el.child(subStrip))
      .when(Boolean(linkStrip), (el) => el.child(linkStrip))
      // How far up from the newest message: counted from the wheel (the list reports no position).
      // Past ~400px a "↓ Latest" button shows; it scrolls to the last message.
      .relative()
      .child(v_flex().id("ss-tr").flex_1().min_h(0).px(side).py(10).gap(12).overflow_y_scrollbar()
        .on_size_change((size, cx) => { if (Math.abs((view.trW ?? 0) - size.width) > 0.5) { view.trW = size.width; cx.notify(); } })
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
      .when(Boolean(need), (el) => el.child(questionCard(need, pressNeed,
        liveTerm ? () => view.openCenter({ key: `sess-${id}`, addr: liveTerm.address, role: "assistant", who: s.title }, "terminal") : null,
        { markdown, squiggled, sizes: view.bubSz, mono: MONO, picks: needPicks })))
      .when(working && !need, (el) => {
        // How long since your last message, and a working word that changes every few seconds.
        const since = Math.max(0, Math.round((Date.now() - lastMine) / 1000));
        const word = VERBS[(hashOf(id) + Math.floor(Date.now() / 4000)) % VERBS.length][0];
        // The animation and label follow what it's doing; thinking keeps the squiggly dots and a working word.
        return el.child(activityRow(activity?.kind ?? "thinking", activity?.color ?? MORE, activity?.label ?? `${word}…`,
          lastMine > 0 && since < 36000 ? dur(since) : null, activity?.site ? favicon(`https://${activity.site}`, cx) : null)).when(Boolean(runningBox), (e2) => e2.child(runningBox));
      })
      .when(!working && blocked && !isSub && !need, (el) => el.child(activityRow("waiting", activity.color, activity.label, null)))
    )
      // The message box is part of the conversation: docked at the bottom of its card, under the thread
      // (only the thread scrolls).
      // (Inset like the thread's text, px 10 + the card's 6, so its edges line up with the messages.)
      .when(Boolean(composer), (el) => el.child(div().flex_none().px(side).pt(8).pb(4).child(composer)))
      // (↓ Latest floats just above the box.)
      .when((view.trUp ?? 0) > 400 && Boolean(view.trScroll), (el) => el.child(div().absolute().left(0).right(0)
        .bottom(composer ? (view.bubSz.compose?.h ?? 64) + 24 : 14).flex().justify_center()
        .child(squiggled(h_flex().id("tr-latest").h(30).px(14).gap(6).items_center().rounded_full().cursor_pointer().bg(NEUTRAL[800])
          .shadow_lg().text_size(T.sm).text_color(O.fg).hover((st) => st.bg(O.muted))
          .on_click((_e, cx) => {
            // The last direct child of the list: its messages plus the notes and button above them.
            const extra = (view.tr?.loading ? 1 : 0) + (view.tr?.error ? 1 : 0) + (all.length > shown ? 1 : 0);
            view.trScroll.scroll_to_item(extra + items.length - 1);
            view.trUp = 0;
            cx.notify();
          })
          .child("↓").child("Latest"), "latest", view.bubSz, MORE + "d9", { r: 15, amp: 1, period: 10 })))));
}
