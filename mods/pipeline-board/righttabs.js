// The right panel as tabs, like ChatGPT's side panel: everything that opens there (a chat, a Claude
// session, a bot's show, a terminal, a list) gets a tab in the panel's top bar instead of replacing
// what was showing. A bot's show arrives as a tab with a dot and doesn't take the panel from you;
// what you open yourself switches to its tab. Shutting the panel only hides it: the tabs (shared, so
// kept across restarts) come back as they were. + opens a New tab page: Side chat, Terminal, recent
// chats and a search. ⌃1…⌃9 pick a tab. Mixed into PipelineBoard by main.js.
import { div, image, svg } from "gpui-kit";
import { Input, Popup, h_flex, v_flex } from "gpui-base";
import { exec, home, run, setShared, shared, terminals } from "herdr";
import { readFile } from "fs/promises";

// Whether this Herdr can show web pages (the fork's web blocks): its herdr.d.ts, rewritten on every
// start, lists web.navigate. Until then a web tab would be a layout Herdr can't read, so none is offered.
// It's read once, as the mod loads; until the answer is in, `webOk` is null (unknown, not "no").
let webOk = null;
const checkWeb = () => readFile(`${home()}/.config/herdr-app/herdr.d.ts`, "utf8")
  .then((t) => { webOk = /web\.navigate/.test(String(t)); }).catch(() => { webOk = false; });
let webCheck = null;
const canWeb = () => {
  webCheck ??= checkWeb();
  return webOk === true;
};
import { MONO, N as NEUTRAL, O, R, SANS, T, isLight } from "./look.js";
import { loadSessions, openSession, titleOf, copyIdBtn } from "./sessions.js";
import { dockTo, DOCK_WIDTHS } from "./main.js";
import { focusRing } from "./ui.js"; // (a cycle, but only used on a click)
// hc by its full path: Herdr can start without the shell's PATH (~/.local/bin isn't on it).
const HC = `${home()}/.local/bin/hc`;

const KEY = "pipeline.rightTabs";
const SPLIT = "pipeline.rtSplit"; // the tab shown under the one you're on (a split panel), or null
const SPLIT_DIR = "pipeline.rtSplitDir"; // which way: "down" (under it) or "right" (beside it)
const FOCUS = "pipeline.rtFocus"; // the half a tab click fills: "a" (the first) or "b" (the split)
// The panel header's colour: lighter than the page under it.
// The panel's tab header: a shade lighter than the panel in dark mode, darker in light.
// The header is the panel's own grey (as the chat under it), not a lighter wash: Linear's flat bars.
const headBg = () => NEUTRAL[900];

// One key per thing, so opening it again focuses its tab instead of adding another.
export const tabKey = (v) => {
  if (!v) return "none";
  if (v.kind === "chat" || v.kind === "terminal") return `${v.kind}:${v.agent?.addr ?? v.agent?.key}`;
  if (v.kind === "term") return `term:${v.addr}`;
  if (v.kind === "session" || v.kind === "show") return `${v.kind}:${v.id}`;
  if (v.kind === "newtab" || v.kind === "web") return `${v.kind}:${v.n ?? 0}`;
  if (v.kind === "sim") return "sim"; // one simulator tab: the Preview picks the device
  if (v.kind === "calendar") return "calendar"; // one Calendar tab
  if (v.kind === "code") return "code"; // one Code tab (hive look PATH:N-M): another look moves it
  if (v.kind === "page") return `page:${v.scope}|${v.page}`;
  if (v.kind === "pr") return `pr:${v.url}`; // a PR, Hive's own view of it
  if (v.kind === "diff") return `diff:${v.props?.ticket}`; // a ticket's changes (pr-review's diff)
  return v.kind;
};
export const rightTabs = () => shared(KEY) ?? { tabs: [], active: null };

const ICON = { chat: "pipeline-board/icons/chat", session: "pipeline-board/icons/chat", show: "workspace-chrome/file-text",
  term: "workspace-chrome/terminal", terminal: "workspace-chrome/terminal", newtab: "pipeline-board/icons/plus", prs: "pr-review/icons/pr", pr: "pr-review/icons/pr",
  agents: "pipeline-board/icons/bot", chats: "pipeline-board/icons/chat", page: "pipeline-board/icons/board", web: "pipeline-board/icons/globe",
  sim: "over9k-preview/icons/smartphone", calendar: "pipeline-board/icons/calendar", code: "workspace-chrome/file-text", diff: "workspace-chrome/git-compare" };
const titleOfTab = (v) => (v.kind === "chat" || v.kind === "terminal" ? v.agent?.who ?? "Chat"
  : v.kind === "term" ? "Terminal" : v.kind === "newtab" ? "New tab" : v.kind === "prs" ? "Reviews" : v.kind === "agents" ? "Agents"
  : v.kind === "chats" ? "Chats" : v.kind === "sim" ? "Simulator" : v.kind === "calendar" ? "Calendar" : v.kind === "diff" ? `Changes · ${v.props?.ticket ?? ""}`
  : v.kind === "pr" ? v.title || `${String(v.repo ?? "").split("/").pop()}#${v.number}`
  : v.kind === "code" ? `${String(v.path).split("/").pop()}:${v.from}${v.to !== v.from ? `-${v.to}` : ""}` : v.kind === "web" ? v.title || hostOf(v.url) : v.title ?? v.page ?? "Tab");
// A document (a Claude doc or artifact, Notion, Figma, Google Docs, Linear) shows as the page alone,
// no address bar: like an app, not a browser. Its tab can bring the bar back (view.app = false).
const DOC_RE = /^https?:\/\/([^/]*\.)?(claude\.ai|notion\.(so|site|com)|figma\.com|docs\.google\.com|linear\.app)\//i;
export const appMode = (v) => v?.kind === "web" && (v.app ?? DOC_RE.test(v.url ?? ""));
// A web page's site, for a tab not titled yet.
const hostOf = (u) => { const m = /^(?:https?:\/\/)?([^/?#]+)/.exec(String(u ?? "")); return (m?.[1] ?? "Web").replace(/^www\./, ""); };
// What you typed, as an address if it looks like one ("notion.so/x", "https://…", "localhost:3000").
export const asUrl = (q) => {
  const t = String(q ?? "").trim();
  if (!t || /\s/.test(t)) return null;
  if (/^https?:\/\//i.test(t)) return t;
  if (/^localhost(:\d+)?(\/|$)/i.test(t)) return `http://${t}`;
  return /^[\w-]+(\.[\w-]+)+(:\d+)?(\/.*)?$/.test(t) ? `https://${t}` : null;
};
// Each web tab has its own block in the panel (dock-web-<n>), shown while it's the tab you're on and
// hidden otherwise, so its page stays loaded: switching tabs doesn't load it again. Herdr publishes
// where each page is (herdr.web.<block>).
export const webBlock = (v) => (v?.kind === "web" ? `dock-web-${v.n ?? 0}` : null);
export const activeWeb = () => { const st = rightTabs(); return webBlock(st.tabs.find((t) => t.key === st.active)?.view); };
const webNow = () => { const id = activeWeb(); return id ? shared(`herdr.web.${id}`) : null; };
// A site's icon (from Google's favicon service, saved under the mod: image() only draws local files).
// Null until it's here, and for local addresses.
const icons = {};
export function favicon(url, cx) {
  const host = hostOf(url).toLowerCase();
  if (!/^https?:/i.test(url ?? "") || /^(localhost|127\.|0\.0\.0\.0|\[)/.test(host) || !/\./.test(host)) return null;
  const file = `fav-${host.replace(/[^\w.-]/g, "_")}.png`;
  if (icons[file] === "ok") return `mods/pipeline-board/avatars/${file}`;
  if (!icons[file] && cx) {
    icons[file] = "busy";
    const path = `${home()}/.config/herdr-app/mods/pipeline-board/avatars/${file}`;
    cx.spawn(async (cx) => {
      const r = await exec("sh", ["-c", 'mkdir -p "$(dirname "$1")"; [ -s "$1" ] || curl -sSfL --max-time 15 -o "$1" "$2"; [ -s "$1" ]', "sh", path,
        `https://www.google.com/s2/favicons?sz=64&domain=${encodeURIComponent(host)}`]).catch(() => ({ code: 1 }));
      icons[file] = r.code === 0 ? "ok" : "failed";
      cx.notify();
    });
  }
  return null;
}

export const rightTabsMethods = {
  // Adds `view` as a tab (or finds its tab) and, unless `background`, makes it the active one.
  // A background tab gets a dot until it's looked at.
  addTab(view, { background = false } = {}) {
    // (Old Herdr: the browser. Only once it's known: a first check still reading isn't a no.)
    // A GitHub PR (from a ticket, a chat, anywhere): Hive's own view of it, not GitHub's page.
    const prM = view?.kind === "web" && /^https?:\/\/github\.com\/([^/]+\/[^/]+)\/pull\/(\d+)/i.exec(view.url ?? "");
    if (prM) view = { kind: "pr", url: `https://github.com/${prM[1]}/pull/${prM[2]}`, repo: prM[1], number: Number(prM[2]), title: view.title };
    if (view?.kind === "web" && !canWeb() && webOk === false) { exec("open", [view.url]); return rightTabs().active; }
    // One tab per address: a page already open (same address, give or take a trailing / or #part)
    // comes to the front instead of opening again.
    if (view?.kind === "web" && view.url) {
      const same = (u) => String(u ?? "").replace(/#.*$/, "").replace(/\/+$/, "").toLowerCase();
      const have = rightTabs().tabs.find((t) => t.view?.kind === "web" && same(t.view.url) === same(view.url));
      if (have) view = have.view;
    }
    const st = rightTabs(), key = tabKey(view);
    const tabs = [...st.tabs];
    const i = tabs.findIndex((t) => t.key === key);
    const front = !background || !st.active || !tabs.some((t) => t.key === st.active);
    if (i >= 0) tabs[i] = { ...tabs[i], view, dot: front ? false : tabs[i].dot || background };
    else {
      // What you open yourself takes the place of an empty New tab you were on.
      const blank = front && tabs.findIndex((t) => t.key === st.active && t.view?.kind === "newtab");
      const tab = { key, view, dot: !front, at: Date.now() };
      if (blank >= 0 && blank !== false) tabs.splice(blank, 1, tab); else tabs.push(tab);
    }
    const active = front ? key : st.active;
    setShared(KEY, { tabs: tabs.slice(-12), active });
    if (front) setShared("pipeline.side.right", view);
    return active;
  },

  // The panel as the tabs say: the strip in its top bar, the active tab's view below; slid open if shut.
  showRight() {
    const st = rightTabs();
    let tab = st.tabs.find((t) => t.key === st.active) ?? st.tabs[st.tabs.length - 1];
    if (!tab) { this.addTab({ kind: "newtab", n: Date.now() }); return this.showRight(); }
    // A tab whose terminal has ended: a terminal tab goes; a chat shows its conversation instead (Herdr
    // drops a block showing an ended terminal, panel and all).
    // (A just-opened terminal isn't listed for a moment: only one Herdr says has ended, or that's gone
    // and is more than 15s old, counts.)
    const known = new Map(terminals().map((x) => [x.address, x.state]));
    const addr = tab.view.kind === "term" ? tab.view.addr : ["chat", "terminal"].includes(tab.view.kind) ? tab.view.agent?.addr : null;
    const ended = addr && (known.has(addr) ? known.get(addr) !== "live" : Date.now() - (tab.at ?? 0) > 15000);
    if (ended) {
      const sid = tab.view.agent?.session && (typeof tab.view.agent.session === "string" ? tab.view.agent.session : tab.view.agent.session.id);
      const tabs = st.tabs.filter((t) => t.key !== tab.key);
      if (sid) tabs.splice(st.tabs.indexOf(tab), 0, { key: `session:${sid}`, view: { kind: "session", id: sid, title: tab.view.agent?.who ?? "Chat" } });
      setShared(KEY, { tabs, active: sid ? `session:${sid}` : (tabs[tabs.length - 1]?.key ?? null) });
      return this.showRight();
    }
    if (tab.dot || st.active !== tab.key) setShared(KEY, { tabs: st.tabs.map((t) => (t.key === tab.key ? { ...t, dot: false } : t)), active: tab.key });
    // Leaving a web tab: keep where its page had got to, so coming back reopens it there.
    const was = st.tabs.find((t) => t.key === this.rtShown);
    const now = was ? shared(`herdr.web.${webBlock(was.view)}`) : null;
    if (was?.view.kind === "web" && was.key !== tab.key && now?.url) {
      setShared(KEY, { ...rightTabs(), tabs: rightTabs().tabs.map((t) => (t.key === was.key ? { ...t, view: { ...t.view, url: now.url, title: now.title || t.view.title } } : t)) });
    }
    this.rtShown = tab.key;
    const v = tab.view;
    setShared("pipeline.side.right", v);
    // Split: a second tab under the first (its own block at the bottom of the panel).
    let splitKey = shared(SPLIT) ?? null;
    if (splitKey === tab.key || !st.tabs.some((t) => t.key === splitKey)) splitKey = null;
    if ((shared(SPLIT) ?? null) !== splitKey) setShared(SPLIT, splitKey);
    const sv = splitKey ? st.tabs.find((t) => t.key === splitKey).view : null;
    // (A Hive page in a half knows which half it is: a click in it picks that half.)
    const inPane = (b, pane) => (b?.mod === "pipeline-board" ? { ...b, props: { ...(b.props ?? {}), pane } } : b);
    const splitBody = sv ? (sv.kind === "web" ? { web: sv.url } : inPane(this.tabBody(sv), "b")) : null;
    const body = splitBody ? inPane(this.tabBody(v), "a") : this.tabBody(v);
    let wasOpen = true;
    const wid = webBlock(v);
    return this.editRight((B, C, P, card) => {
      B.content = { mod: "pipeline-board", props: { tabsBar: true, docked: true, side: "right" } };
      B.hidden = false;
      B.size = { px: v.kind === "web" && !appMode(v) ? 92 : 52 }; // a browsing tab's bar has its address row under the tabs
      // A web tab: its own block (made the first time, then only shown again); the body block otherwise.
      C.hidden = Boolean(wid);
      // (Hidden under a web tab; a block needs content, and a web one would keep its page.)
      if (!wid) C.content = body; else if (!C.content || C.content.web) C.content = { mod: "pipeline-board", props: { part: "newtab", side: "right" } };
      if (wid && !card.children.some((n) => n.id === wid)) card.children.push({ id: wid, type: "block", radius: 18, content: { web: v.url } });
      for (const n of card.children) if (n.id.startsWith("dock-web-")) n.hidden = n.id !== wid;
      // The split's block: last in the panel (under the tab you're on), half its height; hidden with no split.
      card.children = card.children.filter((n) => n.id !== "dock-split");
      if (splitBody) card.children.push({ id: "dock-split", type: "block", radius: 18, content: splitBody });
      wasOpen = !P.hidden;
    }).then(() => {
      if (!wasOpen) run("layout.show", { id: "dock" });
      else if ((shared("pipeline.width.right") ?? 999) < 200) run("layout.resize", { id: "dock", px: 420 });
    });
  },

  // What a tab shows: the block content for its view.
  tabBody(v) {
    return v.kind === "newtab" ? { mod: "pipeline-board", props: { part: "newtab", side: "right" } }
      : v.kind === "term" ? { terminal: v.addr }
      // Over9k's Preview (vendor/herunan): the iOS simulator streamed into the panel, its own device bar.
      : v.kind === "sim" ? { mod: "over9k-preview" }
      : v.kind === "calendar" ? { mod: "pipeline-board", props: { part: "calendar", side: "right" } }
      : v.kind === "code" ? { mod: "pipeline-board", props: { part: "code", path: v.path, from: v.from, to: v.to, n: v.n, side: "right" } }
      : v.kind === "diff" ? { mod: "pr-review", props: v.props }
      : v.kind === "pr" ? { mod: "pipeline-board", props: { part: "pr", side: "right", url: v.url, repo: v.repo, number: v.number, title: v.title } }
      : this.sideBlocks(v, "right").body;
  },

  // Split the panel: the tab under the one you're on (⌥-click a tab, or the split button: the last other
  // tab). Again, or the button with a split open, closes it.
  splitTab(key, dir = null) {
    const st = rightTabs();
    const cur = shared(SPLIT) ?? null;
    // A direction: open the split that way, turn an open one that way, or (already that way) close it.
    if (dir) {
      const was = shared(SPLIT_DIR) ?? "down";
      setShared(SPLIT_DIR, dir);
      if (cur && key == null && was !== dir) return this.showRight();
    }
    if (key == null) key = cur ? null : [...st.tabs].reverse().find((t) => t.key !== st.active)?.key ?? null;
    else if (key === cur && !dir) key = null; // (dragged onto a drop zone: it stays, turned that way)
    // The tab you're on into the split: the split one (or the last other tab) takes the first half.
    if (key && key === st.active) {
      const other = cur ?? [...st.tabs].reverse().find((t) => t.key !== key)?.key;
      if (!other) return;
      setShared(KEY, { ...st, active: other });
    }
    setShared(SPLIT, key);
    // A new split: its half is the one a tab click fills next. Closed: back to the one half.
    setShared(FOCUS, key && !cur ? "b" : key ? (shared(FOCUS) ?? "a") : "a");
    if (!key && !cur) { this.addTab({ kind: "newtab", n: Date.now() }, { background: true }); return this.splitTab([...rightTabs().tabs].pop()?.key); }
    return this.showRight();
  },

  // Which half has the keyboard (a terminal in it was clicked): that half is picked. Checked a few times a
  // second by the tab bar's copy (Herdr says which terminal has focus; it can't say which page was clicked).
  followFocus(term) {
    const split = shared(SPLIT);
    if (!split || !term) return;
    const st = rightTabs();
    const addrOf = (k) => { const v = st.tabs.find((t) => t.key === k)?.view; return v?.kind === "term" ? v.addr : v?.agent?.addr ?? null; };
    const pane = addrOf(st.active) === term ? "a" : addrOf(split) === term ? "b" : null;
    if (pane && (shared(FOCUS) ?? "a") !== pane) setShared(FOCUS, pane);
  },

  // The tab bar's ⋯: split right / down (or close the split), copy a chat's ID, open it in the centre.
  rtMenu(act, canWide, ask, icon) {
    const open = Boolean(this.rtMenuOpen), split = shared(SPLIT), dir = shared(SPLIT_DIR) ?? "down";
    const close = (cx) => { this.rtMenuOpen = false; cx.notify(); };
    const item = (id, ic, label, onClick) => h_flex().id(`rtm-${id}`).h(32).px(8).gap(10).items_center().rounded(R.md).cursor_pointer()
      .hover((h) => h.bg(O.hover)).on_click((_e, cx) => { onClick(); close(cx); })
      .child(icon(ic)).child(div().flex_1().text_size(T.sm).text_color(O.fg).child(label));
    const sid = act?.view.kind === "session" ? act.view.id : null;
    const items = [
      split && dir === "right" ? item("close-r", "pipeline-board/icons/split-right", "Close the split", () => ask("split", { dir: "right" }))
        : item("split-r", "pipeline-board/icons/split-right", split ? "Split right instead" : "Split right", () => ask("split", { dir: "right" })),
      split && dir === "down" ? item("close-d", "pipeline-board/icons/split", "Close the split", () => ask("split", { dir: "down" }))
        : item("split-d", "pipeline-board/icons/split", split ? "Split down instead" : "Split down", () => ask("split", { dir: "down" })),
      sid && /^[0-9a-f-]{8,}$/i.test(String(sid)) ? item("copy", "pipeline-board/icons/copy", "Copy chat ID", () => exec("/bin/sh", ["-c", `printf %s '${sid}' | /usr/bin/pbcopy`]).catch(() => null)) : null,
      canWide ? item("wide", "pipeline-board/icons/expand", "Open in the centre", () => ask("wide")) : null,
    ].filter(Boolean);
    return Popup.new("rt-menu-pop", div().id("rt-menu").size(28).flex_none().rounded(R.md).flex().items_center().justify_center().cursor_pointer()
      .when(open, (el) => el.bg(O.hover)).hover((h) => h.bg(O.hover)).tooltip("Split and more")
      .on_click((_e, cx) => { this.rtMenuOpen = !open; cx.notify(); })
      .child(div().text_size(T.base).font_bold().text_color(O.mutedFg).child("⋯"))).anchor("top_right")
      .when(open, (el) => el.content(v_flex().id("rt-menu-list").mt(6).w(220).p(6).gap(2).rounded(R.card).bg(O.card).border(1).border_color(O.cardEdge).shadow_lg()
        .on_mouse_down_out((_e, cx) => close(cx)).children(items)));
  },

  // A half's header: pick it (tab clicks fill it), or close it (the other takes the whole panel).
  focusPane(which) { setShared(FOCUS, which); },
  // The halves change places (the picked one stays picked, now on the other side).
  swapPanes() {
    const st = rightTabs(), split = shared(SPLIT);
    if (!split || !st.active) return;
    setShared(SPLIT, st.active);
    setShared(KEY, { ...st, active: split });
    setShared(FOCUS, (shared(FOCUS) ?? "a") === "a" ? "b" : "a");
    return this.showRight();
  },
  closePane(which) {
    const st = rightTabs(), split = shared(SPLIT);
    if (!split) return;
    if (which === "a") setShared(KEY, { ...st, active: split });
    setShared(SPLIT, null);
    setShared(FOCUS, "a");
    return this.showRight();
  },

  // The header over each half of a split: its tab's icon and name (the picked half brighter, with an edge),
  // and × to close that half.
  paneHead(which) {
    const st = rightTabs(), split = shared(SPLIT);
    const key = which === "a" ? st.active : split;
    const t = st.tabs.find((x) => x.key === key);
    const picked = (shared(FOCUS) ?? "a") === which;
    const ask = (op, extra = {}) => setShared("pipeline.tabOp", { op, ...extra, at: Date.now() });
    if (!t) return div().size_full().bg(headBg());
    const v = t.view;
    const icon = (path, color = O.mutedFg) => svg(`mods/${path}.svg`).size(14).flex_none().text_color(color);
    return h_flex().id(`ph-${which}`).size_full().px(10).gap(8).items_center().rounded_t(18).bg(picked ? NEUTRAL[800] : headBg()).font_family(SANS)
      .border_b(1).border_color(picked ? O.fg + "40" : O.border).cursor_pointer()
      .tooltip(picked ? "Clicking a tab shows it here" : "Click to pick this half: clicking a tab then shows it here")
      .on_click((_e, cx) => { if (this.phSwapped) { this.phSwapped = false; return; } ask("pane-focus", { pane: which }); cx.notify(); })
      // Drag the header toward the other half: a press, then the pointer leaving the header on that side
      // (below the first half / above the second; right / left side by side) swaps them.
      .on_mouse_down("left", (e) => { this.phPress = { y: e.local_position?.y ?? 0, x: e.local_position?.x ?? 0, h: e.bounds?.size?.height ?? 34, w: e.bounds?.size?.width ?? 300 }; })
      .on_mouse_up("left", () => { this.phPress = null; })
      .on_mouse_move((e) => { if (this.phPress) { this.phPress.y = e.local_position?.y ?? this.phPress.y; this.phPress.x = e.local_position?.x ?? this.phPress.x; } })
      .on_hover((over, cx) => {
        const p = this.phPress;
        if (over || !p) return;
        this.phPress = null;
        const right = shared(SPLIT_DIR) === "right";
        const out = right ? (which === "a" ? p.x > p.w - 12 : p.x < 12) : (which === "a" ? p.y > p.h - 8 : p.y < 8);
        if (out) { this.phSwapped = true; ask("pane-swap"); cx.notify(); }
      })
      .child(div().size(6).flex_none().rounded_full().bg(picked ? O.fg : "#00000000"))
      .child(icon(ICON[v.kind] ?? "pipeline-board/icons/chat", picked ? O.fg : O.mutedFg))
      .child(div().flex_1().min_w(0).truncate().text_size(T.sm).font_medium().text_color(picked ? O.fg : O.mutedFg).child(titleOfTab(v)))
      .child(div().id(`ph-sw-${which}`).size(20).flex_none().rounded(R.sm).flex().items_center().justify_center().tooltip("Swap the halves (or drag this header to the other half)")
        .hover((h) => h.bg(O.hover)).on_click((_e, cx) => { cx.stop_propagation(); ask("pane-swap"); cx.notify(); })
        .child(svg("mods/pipeline-board/icons/swap.svg").size(12).text_color(O.mutedFg).when(shared(SPLIT_DIR) === "right", (el) => el)))
      .child(div().id(`ph-x-${which}`).size(20).flex_none().rounded(R.sm).flex().items_center().justify_center().tooltip("Close this half")
        .hover((h) => h.bg(O.hover)).on_click((_e, cx) => { cx.stop_propagation(); ask("pane-close", { pane: which }); cx.notify(); })
        .child(svg("mods/workspace-chrome/x.svg").size(11).text_color(O.mutedFg)));
  },

  selectTab(key) {
    const st = rightTabs();
    if (!st.tabs.some((t) => t.key === key)) return;
    const split = shared(SPLIT);
    // Split, with its second half picked: the tab goes there (the first half's own tab: the two swap).
    if (split && shared(FOCUS) === "b") {
      if (key === st.active) { setShared(SPLIT, st.active); setShared(KEY, { ...st, active: split }); }
      else setShared(SPLIT, key);
      return this.showRight();
    }
    // The split's tab picked in the first half: the two swap.
    if (key === split && st.active) setShared(SPLIT, st.active);
    setShared(KEY, { ...st, active: key });
    return this.showRight();
  },
  selectTabN(n) {
    const t = rightTabs().tabs[n - 1];
    if (t) this.selectTab(t.key);
  },
  // × on a tab: it goes (its terminal keeps running); the one beside it takes over, or a New tab.
  closeTab(key) {
    const st = rightTabs(), i = st.tabs.findIndex((t) => t.key === key);
    if (i < 0) return;
    const tabs = st.tabs.filter((t) => t.key !== key);
    let active = st.active;
    if (active === key) active = (tabs[Math.min(i, tabs.length - 1)] ?? null)?.key ?? null;
    setShared(KEY, { tabs, active });
    const wasSplit = shared(SPLIT) === key;
    if (wasSplit) setShared(SPLIT, null);
    if (!tabs.length) this.addTab({ kind: "newtab", n: Date.now() });
    if ((st.active === key || wasSplit) && this.dockIsOpen()) this.showRight();
    else if (st.tabs[i].view.kind === "web") this.editRight(() => {}); // its page closes
  },
  newTab() {
    this.addTab({ kind: "newtab", n: Date.now() });
    return this.showRight();
  },

  // The panel's top bar: a tab per thing (icon, name, ⌃n, ×; a dot when something came in), then +,
  // open-in-the-centre and shut.
  tabsBar() {
    const st = rightTabs(), act = st.tabs.find((t) => t.key === st.active);
    const ask = (op, extra = {}) => setShared("pipeline.tabOp", { op, ...extra, at: Date.now() });
    const icon = (path, color = O.mutedFg) => svg(`mods/${path}.svg`).size(14).flex_none().text_color(color);
    const btn = (id, path, tip, onClick) => div().id(id).size(28).flex_none().rounded(R.md).flex().items_center().justify_center().cursor_pointer()
      .hover((h) => h.bg(O.hover)).tooltip(tip).on_click((_e, cx) => { onClick(); cx.notify(); }).child(icon(path));
    // Tabs share the bar: each shrinks (to 56px) rather than running off the end.
    // A tab being dragged floats under the pointer, and the others close up round where it would land
    // (that order is what letting go keeps). Widths are each tab's last measured one.
    const drag = this.rtDrag, GAP = 2, wOf = (k) => this.rtW?.[k] ?? 120;
    let shown = st.tabs;
    if (drag?.moving) {
      const me = st.tabs.find((t) => t.key === drag.key), others = st.tabs.filter((t) => t.key !== drag.key);
      const left = drag.x - drag.grab, mid = left + wOf(drag.key) / 2;
      let x = 0, at = others.length;
      for (let j = 0; j < others.length; j++) { if (mid < x + wOf(others[j].key) / 2) { at = j; break; } x += wOf(others[j].key) + GAP; }
      shown = me ? [...others.slice(0, at), me, ...others.slice(at)] : st.tabs;
      drag.order = shown.map((t) => t.key);
    }
    // Let go: the tab glides from where it was dropped into its spot (rtSettle), then the order is saved.
    const settle = !drag?.moving ? this.rtSettle : null;
    if (settle) shown = settle.order.map((k) => st.tabs.find((t) => t.key === k)).filter(Boolean);
    const live = drag?.moving ? drag : settle;
    const tight = (this.rtTabsW ?? 9999) < st.tabs.length * 110 + 30;
    // While dragging, the row keeps its own order and each tab slides (an animated offset) from its own
    // spot to its spot in the new order; letting go saves the order (no animation then: nothing moves).
    const xs = (list) => { const at = {}; let x = 0; for (const t of list) { at[t.key] = x; x += wOf(t.key) + GAP; } return at; };
    const shift = {};
    if (live) {
      const from = xs(st.tabs), to = xs(shown);
      for (const t of st.tabs) shift[t.key] = to[t.key] - from[t.key];
    }
    // `float`: the dragged tab itself, drawn last (so over the others), solid, where the pointer has it;
    // its place in the row is an empty gap of its width.
    const tab = (t, float = false) => {
      const on = t.key === st.active, v = t.view, i = st.tabs.indexOf(t), held = Boolean(live) && live.key === t.key;
      const split = shared(SPLIT), inSplit = Boolean(split) && split === t.key, shownT = on || inSplit;
      const bright = split ? (shared(FOCUS) === "b" ? inSplit : on) : on;
      if (held && !float) return div().id(`rt-gap-${t.key}`).flex_none().w(wOf(t.key)).h_full();
      const slide = (el) => (live && !float ? el.left(shift[t.key] ?? 0).transition("left", { duration: 160, easing: "ease-out" }) : el);
      const face = (v.kind === "chat" || v.kind === "terminal") && v.agent ? this.face?.(v.agent, 16)
        : v.kind === "session" ? this.sessionFace?.(v.id, 16) : null;
      const fav = v.kind === "web" ? favicon(on && webNow()?.url ? webNow().url : v.url, this.renderCx) : null;
      // A segment of the pill: the one you're on a raised pill of its own, the rest muted until hovered.
      // (⌃n is in its tooltip.)
      // Tight (the tabs don't fit with their names): the ones not on screen are just their icon.
      const small = tight && !shownT && !float;
      const base = small ? h_flex().id(`rt-${t.key}`).relative().h_full().w(32).flex_none().justify_center()
        : h_flex().id(`rt-${t.key}`).relative().h_full().flex_1().min_w(tight ? 96 : 56).max_w(220).px(12).gap(8);
      return slide(base.items_center().rounded_full().cursor_pointer()
        .tooltip(i < 9 ? `${titleOfTab(v)} · ⌃${i + 1}` : titleOfTab(v))
        // The page's chips (ui.tabs, List / Kanban): the one you're on a lighter pill with a faint outline,
        // the rest bare until hovered. Split: both shown tabs are selected, the picked half's the brighter.
        .when(bright, (el) => el.bg(O.fg + "24").border(1).border_color(O.fg + "33"))
        .when(shownT && !bright, (el) => el.bg(O.fg + "12").border(1).border_color(O.fg + "1a"))
        .when(!shownT, (el) => el.border(1).border_color("#00000000"))
        .when(!shownT && !float, (el) => el.hover((h) => h.bg(O.fg + "0f")))
        // × on the one you're on, and on any you point at.
        .on_hover((over, cx) => { if (over) this.rtHover = t.key; else if (this.rtHover === t.key) this.rtHover = null; cx.notify(); })
        .on_size_change((size, cx) => { if (!held && Math.abs(wOf(t.key) - size.width) > 0.5) { (this.rtW ??= {})[t.key] = size.width; cx.notify(); } })
        // Dragging: a press arms it (where on the tab it was taken), 5px of movement picks it up (the bar
        // follows the pointer), letting go keeps the new order.
        .on_mouse_down("left", (e) => { this.rtDrag = { key: t.key, x0: e.position.x, grab: e.local_position?.x ?? 0, moving: false }; })
        .on_mouse_up("left", (_e, cx) => this.rtDrop(cx))
        .when(float, (el) => el.absolute().top(0).left(drag?.moving ? drag.x - drag.grab : settle.go ? settle.toX : settle.fromX)
          .when(Boolean(settle), (e2) => e2.transition("left", { duration: 180, easing: "ease-out" })).w(wOf(t.key)).flex_none().bg(NEUTRAL[700]).border(1).border_color("#ffffff26").shadow_lg()
          // (Always under the pointer: its hover look would swap in the see-through hover colour.)
          .hover((h) => h.bg(NEUTRAL[700])))
        .on_click((e, cx) => { if (this.rtDragJust) return; if (e.modifiers?.alt) ask("split", { key: t.key }); else ask("select", { key: t.key }); cx.notify(); })
        .child(face ? div().size(16).flex_none().rounded_full().overflow_hidden().child(face)
          : fav ? image(fav).size(14).flex_none().rounded(R.sm) : icon(ICON[v.kind] ?? "pipeline-board/icons/chat", on ? O.fg : O.mutedFg))
        .when(!small, (el) => el.child(div().flex_1().min_w(0).truncate().text_size(T.sm).font_medium().when(shownT, (e2) => e2.font_semibold()).text_color(shownT ? O.fg : O.mutedFg)
          .child(on && v.kind === "web" && webNow()?.title ? webNow().title : titleOfTab(v))))
        .when(Boolean(t.dot), (el) => el.child(small ? div().absolute().top(3).right(3).size(6).rounded_full().bg(O.needs) : div().size(7).flex_none().rounded_full().bg(O.needs)))
        .when(!small && !held && (shownT || this.rtHover === t.key), (el) => el.child(div().id(`rt-x-${t.key}`).size(18).flex_none().rounded(R.sm).flex().items_center().justify_center()
          .hover((h) => h.bg(O.hover)).on_click((_e, cx) => { cx.stop_propagation(); ask("close", { key: t.key }); cx.notify(); })
          .child(svg("mods/workspace-chrome/x.svg").size(11).text_color(O.mutedFg)))));
    };
    const canWide = act && ["chat", "session"].includes(act.view.kind);
    const web = act?.view.kind === "web" ? webNow() : null;
    const webBtn = (id, path, tip, cmd, on = true) => div().id(id).size(28).flex_none().rounded(R.md).flex().items_center().justify_center()
      .when(on, (el) => el.cursor_pointer().hover((h) => h.bg(O.hover)).on_click((_e, cx) => { run(cmd, { id: activeWeb() }); cx.notify(); }))
      .when(!on, (el) => el.opacity(0.35)).tooltip(tip).child(icon(path));
    // The address you're on shows in the field until you start typing in it.
    if (web?.url && !this.webAddrTyping && this.webAddr && this.webAddrShown !== web.url) { this.webAddrShown = web.url; this.webAddr.set_value?.(web.url); }
    const appWeb = appMode(act?.view);
    const tabsRow = h_flex().id("rt-bar").w_full().h(44).flex_none().px(8).gap(4).items_center()
      // A drag follows the pointer anywhere on the bar; letting go anywhere on it ends it.
      .on_mouse_move((e, cx) => {
        const d = this.rtDrag;
        if (!d || (!d.moving && Math.abs(e.position.x - d.x0) < 5)) return;
        d.moving = true;
        d.x = (e.local_position?.x ?? 0) - 8; // (the bar's padding: x in the strip of tabs)
        cx.notify();
      })
      .on_mouse_up("left", (_e, cx) => this.rtDrop(cx))
      // + right after the last tab (as ChatGPT has it); the panel's own buttons at the far end.
      .child(h_flex().id("rt-tabs").relative().flex_1().min_w(0).h(30).gap(2).items_center().overflow_x_scroll()
        .on_size_change((size, cx) => { if (Math.abs((this.rtTabsW ?? 0) - size.width) > 4) { this.rtTabsW = size.width; cx.notify(); } })
        .children(st.tabs.map((t) => tab(t)))
        .child(div().id("rt-new").size(26).flex_none().rounded(R.md).flex().items_center().justify_center().cursor_pointer()
          .hover((h) => h.bg(O.hover)).tooltip("New tab").on_click((_e, cx) => { ask("new"); cx.notify(); }).child(icon("pipeline-board/icons/plus")))
        .when(Boolean(live && st.tabs.some((t) => t.key === live.key)), (el) => el.child(tab(st.tabs.find((t) => t.key === live.key), true))))
      // (Where the width button was: split sideways. The widths are still ⌘⌥1–3.)
      // While a tab is dragged: two drop zones instead, to split it beside or below.
      // The panel's actions in one ⋯ menu (split, copy the chat's ID, open it in the centre): the bar is for tabs.
      .when(!this.rtDrag?.moving, (el) => el.child(this.rtMenu(act, canWide, ask, icon)))
      .when(Boolean(this.rtDrag?.moving), (el) => el.children([["right", "split-right", "Split right"], ["down", "split", "Split down"]].map(([dir, ic, label]) =>
        h_flex().id(`rt-drop-${dir}`).h(30).px(10).gap(6).flex_none().items_center().rounded(R.md).border(1).border_dashed().border_color(O.fg + "40")
          .hover((h) => h.bg(O.fg + "1f").border_color(O.fg + "80"))
          .on_mouse_up("left", (_e, cx) => { const k = this.rtDrag?.key; this.rtDrag = null; cx.stop_propagation(); if (k) ask("split", { key: k, dir }); cx.notify(); })
          .child(icon(`pipeline-board/icons/${ic}`)).child(div().text_size(T.xs).text_color(O.fg).child(label)))))      // Split: a second tab under the one you're on (⌥-click a tab to put that one there).
      // Split below or beside (the one it's split already: closes it). ⌥-click a tab to show that one there.
      // A document: just reload, and the address bar if you want to browse from it.
      .when(appWeb, (el) => el.child(btn("rt-doc-reload", "pipeline-board/icons/reload", "Reload", () => run("web.reload", { id: activeWeb() })))
        .child(btn("rt-doc-addr", "pipeline-board/icons/globe", "Show the address bar", () => ask("addr"))));
    // The whole header in a white wash, so it's lighter than the page under it.
    // (Split: the bar is a card of its own over the two halves, rounded all round.)
    const barShape = (el) => (shared(SPLIT) ? el.rounded(18).border(1).border_color(O.cardEdge) : el.rounded_t(18).border_b(1).border_color(O.border));
    if (act?.view.kind !== "web" || appWeb) return barShape(v_flex().size_full().justify_center().bg(headBg())).font_family(SANS).child(tabsRow);
    // A web tab: Back, Forward, Reload, the address (Enter goes there; words search), Open in your browser.
    const addr = h_flex().id("rt-addr").relative().child(focusRing(this.webAddr, R.md)).flex_1().min_w(0).h(30).px(10).gap(8).items_center().rounded(R.md).bg(NEUTRAL[800]).border(1).border_color(O.border)
      .child((() => { const f = favicon(web?.url ?? act.view.url, this.renderCx); return f ? image(f).size(14).flex_none().rounded(R.sm) : icon("pipeline-board/icons/globe"); })())
      .child(div().flex_1().min_w(0).child(this.webAddr ? Input.new(this.webAddr).w_full().text_size(T.sm) : div()));
    const addrRow = h_flex().id("rt-addr-row").w_full().h(44).flex_none().px(8).gap(4).items_center()
      .child(webBtn("rt-back", "pipeline-board/icons/arrow-left", "Back", "web.back", Boolean(web?.canGoBack)))
      .child(webBtn("rt-fwd", "pipeline-board/icons/arrow-right", "Forward", "web.forward", Boolean(web?.canGoForward)))
      .child(webBtn("rt-reload", "pipeline-board/icons/reload", web?.loading ? "Loading…" : "Reload", "web.reload"))
      .child(addr)
      .child(btn("rt-browser", "pipeline-board/icons/expand", "Open in your browser", () => exec("open", [web?.url ?? act.view.url])))
      // Any page's address bar can go (the globe in the tab bar brings it back).
      .child(btn("rt-addr-off", "workspace-chrome/x", "Hide the address bar", () => ask("addr")));
    return barShape(v_flex().size_full().pt(2).bg(headBg())).font_family(SANS).child(tabsRow).child(addrRow);
  },

  // The end of a tab drag: the order it showed while dragging is kept.
  rtDrop(cx) {
    const d = this.rtDrag;
    this.rtDrag = null;
    if (!d?.moving) return;
    // The click that ends a drag isn't a click on the tab it ended over.
    this.rtDragJust = true;
    this.rtDragT = cx.timer.after(60, () => { this.rtDragJust = false; });
    const st = rightTabs();
    const save = () => {
      this.rtSettle = null;
      const now = rightTabs(), tabs = (d.order ?? []).map((k) => now.tabs.find((t) => t.key === k)).filter(Boolean);
      if (tabs.length === now.tabs.length) setShared(KEY, { ...now, tabs });
    };
    if (!d.order) return cx.notify();
    // It glides from where it was let go to its spot (drawn there next frame), then the order is saved.
    const wOf = (k) => this.rtW?.[k] ?? 120;
    let toX = 0;
    for (const k of d.order) { if (k === d.key) break; toX += wOf(k) + 2; }
    this.rtSettle = { key: d.key, order: d.order, fromX: d.x - d.grab, toX, go: false };
    this.rtSettleT = [cx.timer.after(16, (cx) => { if (this.rtSettle) this.rtSettle.go = true; cx.notify(); }),
      cx.timer.after(220, (cx) => { save(); cx.notify(); })];
    cx.notify();
  },

  // Enter in a web tab's address field: an address goes there, anything else is a search.
  webGo(cx) {
    const text = (this.webAddr?.value?.() ?? "").trim();
    if (!text) return;
    const url = asUrl(text) ?? `https://www.google.com/search?q=${encodeURIComponent(text)}`;
    run("web.navigate", { id: activeWeb(), url });
    this.webAddrTyping = false;
    this.webAddrShown = null;
    cx.notify();
  },

  // The board (the one copy that edits the layout) carries out what a tab strip or New tab page asked.
  tabOps() {
    const op = shared("pipeline.tabOp");
    if (!op?.at || op.at <= (this.tabOpSeen ?? this.bornAt ?? 0)) return;
    this.tabOpSeen = op.at;
    this.renderCx?.timer.after(0, () => {
      if (op.op === "select") this.selectTab(op.key);
      else if (op.op === "split") this.splitTab(op.key ?? null, op.dir ?? null);
      else if (op.op === "pane-focus") this.focusPane(op.pane);
      else if (op.op === "pane-close") this.closePane(op.pane);
      else if (op.op === "pane-swap") this.swapPanes();
      else if (op.op === "close") this.closeTab(op.key);
      else if (op.op === "new") this.newTab();
      // A document tab's address bar: on (the globe in its tab bar) or off again (× at the bar's end).
      else if (op.op === "addr") {
        const st = rightTabs();
        setShared(KEY, { ...st, tabs: st.tabs.map((t) => (t.key === st.active ? { ...t, view: { ...t.view, app: !appMode(t.view) } } : t)) });
        this.showRight();
      }
      else if (op.op === "open") { this.addTab(op.view); this.showRight(); }
      else if (op.op === "wide") {
        const st = rightTabs(), v = st.tabs.find((t) => t.key === st.active)?.view;
        if (v?.kind === "chat") this.openCenter(v.agent);
        else if (v?.kind === "session") { openSession({ id: v.id, title: v.title, active: true }); this.go("agents", "running"); }
      }
    });
  },

  // A new Claude session in the panel: started in herdr_setup's folder (as Chats' New chat does) and
  // opened as a tab.
  async sideChat(cx) {
    this.ntBusy = "chat";
    cx.notify();
    const id = ((await exec("uuidgen", []).catch(() => null))?.stdout ?? "").trim().toLowerCase();
    // (By full path: a terminal started from the board doesn't always have /bin on its PATH.)
    const shell = ["/bin/zsh", "-lic", 'exec "$@"', "zsh"];
    const cwd = shared("pipeline.sideChatCwd") ?? `${home()}/Documents/projects/herdr_setup`; // (hc doesn't expand ~)
    const r = id ? await exec(HC, ["run", "--bg", "--json", "--outlive-parent", "--name", `claude-${id.slice(0, 8)}`, "--cwd", cwd, ...shell, "claude", "--session-id", id])
      .catch((e) => ({ code: 1, stderr: String(e) })) : { code: 1 };
    this.ntBusy = null;
    if (r.code !== 0) { this.ntError = (r.stderr || "couldn't start it").trim().split("\n").pop(); cx.notify(); return; }
    setShared("pipeline.tabOp", { op: "open", view: { kind: "session", id, title: "Side chat" }, at: Date.now() });
    cx.notify();
  },
  // A plain terminal in the panel (zsh in your home folder), as a tab.
  async sideTerminal(cx) {
    this.ntBusy = "term";
    cx.notify();
    const r = await exec(HC, ["run", "--bg", "--json", "--outlive-parent", "--name", `term-${Date.now() % 100000}`, "--cwd", home(), "/bin/zsh", "-l"])
      .catch((e) => ({ code: 1, stderr: String(e) }));
    this.ntBusy = null;
    let addr = null;
    let why = null;
    try { const j = JSON.parse(r.stdout); addr = j.address; why = j.error?.message; } catch {}
    if (!addr) { this.ntError = (why || r.stderr || "couldn't start a terminal").trim().split("\n").pop(); cx.notify(); return; }
    setShared("pipeline.tabOp", { op: "open", view: { kind: "term", addr }, at: Date.now() });
    cx.notify();
  },

  // The New tab page: a search over chats, bots, projects and PRs; New (Side chat, Terminal); Recent chats.
  newTabPage(cx) {
    loadSessions(this, cx);
    const q = (this.ntSearch.value?.() ?? "").trim().toLowerCase();
    const sd = shared("pipeline.side") ?? {};
    const open = (view) => setShared("pipeline.tabOp", { op: "open", view, at: Date.now() });
    const sessions = [...(this.sessions ?? [])].sort((a, b) => String(b.at ?? b.updated ?? "").localeCompare(String(a.at ?? a.updated ?? "")));
    let collecting = false;
    // (Rows and cards join the panel's keyboard walk: pageItem.)
    const row = (id, lead, text, sub, onClick) => (collecting && (this.ntFirst ??= onClick), this.pageItem(id, onClick, h_flex().id(id).h(40).px(10).gap(10).items_center().rounded(R.md).cursor_pointer()
      .hover((h) => h.bg(O.hover)).on_click((_e, c) => { onClick(); c.notify(); })
      .child(div().w(18).flex_none().flex().items_center().justify_center().child(lead))
      .child(div().flex_1().min_w(0).truncate().text_size(T.sm).text_color(O.fg).child(text))
      .when(Boolean(sub), (el) => el.child(div().flex_none().text_size(T.xs).text_color(O.passive).child(sub)))));
    const ic = (path) => svg(`mods/${path}.svg`).size(14).text_color(O.mutedFg);
    const chatRow = (s, i) => row(`nt-s-${i}`, ic("pipeline-board/icons/chat"), titleOf(s) ?? "Chat", s.active ? "live" : null,
      () => open({ kind: "session", id: s.id, title: titleOf(s) ?? "Chat" }));
    const botRow = (a, i) => row(`nt-b-${i}`, this.face?.(a, 18) ?? ic("pipeline-board/icons/bot"), a.who ?? a.role, a.project ?? a.ticket ?? null,
      () => open({ kind: "chat", agent: a }));
    const go = (scope, page) => setShared("pipeline.goScope", { scope, page, at: Date.now() });
    let results = null;
    const url = canWeb() ? asUrl(this.ntSearch.value?.() ?? "") : null;
    // Enter takes the first result (see main.js); with nothing matching, words are a web search.
    this.ntFirst = null;
    if (q) {
      collecting = true;
      const has = (...xs) => xs.some((x) => String(x ?? "").toLowerCase().includes(q));
      results = [
        ...(url ? [row("nt-url", ic("pipeline-board/icons/globe"), `Open ${url.replace(/^https?:\/\//, "")}`, "web", () => open({ kind: "web", url, n: Date.now() }))] : []),
        ...sessions.filter((s) => has(titleOf(s))).slice(0, 8).map(chatRow),
        ...(sd.agents ?? []).filter((a) => has(a.who, a.role, a.ticket, a.project)).slice(0, 6).map(botRow),
        ...(sd.projects ?? []).filter((p) => has(p.name)).slice(0, 6).map((p, i) => row(`nt-p-${i}`, ic("pr-review/icons/project"), p.name, "project", () => go(p.name, "overview"))),
        ...(shared("pipeline.deskPrs") ?? []).filter((x) => has(x.title, x.repo, x.number)).slice(0, 6)
          .map((x, i) => row(`nt-r-${i}`, ic("pr-review/icons/pr"), x.title ?? `#${x.number}`, x.repo ?? "PR", () => setShared("pipeline.sideOp", { op: "open", side: "right", view: { kind: "pr", url: x.url, repo: x.repo, number: x.number, title: x.title }, at: Date.now() }))),
      ];
      collecting = false;
      if (!this.ntFirst && canWeb()) this.ntFirst = () => open({ kind: "web", url: `https://www.google.com/search?q=${encodeURIComponent((this.ntSearch.value?.() ?? "").trim())}`, n: Date.now() });
    }
    const card = (id, path, label, busy, onClick) => this.pageItem(id, (c) => { if (!this.ntBusy) onClick(c); }, v_flex().id(id).flex_1().min_w(0).h(88).p(14).gap(10).justify_end().rounded(R.lg).bg(NEUTRAL[800])
      .border(1).border_color(O.cardEdge).cursor_pointer().hover((h) => h.bg(O.hover))
      .on_click((_e, c) => { if (!this.ntBusy) onClick(c); })
      .child(svg(`mods/${path}.svg`).size(16).text_color(O.fg))
      .child(div().text_size(T.base).text_color(O.fg).child(busy ? "Starting…" : label)));
    return v_flex().id("nt-page").size_full().min_h(0).font_family(SANS).text_color(O.fg).overflow_y_scrollbar()
      .child(v_flex().w_full().max_w(620).mx_auto().px(20).pt(48).pb(24).gap(18)
        .child(h_flex().relative().h(44).px(14).gap(10).items_center().rounded_full().bg(NEUTRAL[800]).border(1).border_color(O.border)
          .child(focusRing(this.ntSearch, 22))
          .child(svg("mods/workspace-chrome/search.svg").size(15).flex_none().text_color(O.mutedFg))
          .child(div().flex_1().child(Input.new(this.ntSearch).w_full())))
        .when(Boolean(results), (el) => el.child(v_flex().gap(2)
          .when(!results?.length, (e2) => e2.child(div().p(10).text_size(T.sm).text_color(O.passive).child("Nothing matches.")))
          .children(results ?? [])))
        .when(!results, (el) => el
          .child(div().text_size(T.sm).text_color(O.mutedFg).child("New"))
          .child(h_flex().gap(8)
            .child(card("nt-chat", "pipeline-board/icons/chat", "Side chat", this.ntBusy === "chat", (c) => this.sideChat(c)))
            .child(card("nt-term", "workspace-chrome/terminal", "Terminal", this.ntBusy === "term", (c) => this.sideTerminal(c)))
            .child(card("nt-web", "pipeline-board/icons/globe", "Browser", false, (c) => {
              if (canWeb()) open({ kind: "web", url: "https://www.google.com", n: Date.now() });
              else this.ntError = "The browser needs the new Herdr: quit Herdr (⌘Q) and open it again.";
              c.notify();
            }))
            .child(card("nt-sim", "over9k-preview/icons/smartphone", "Simulator", false, () => open({ kind: "sim" })))
            // Hive's own day view of Google Calendar (calendar.js).
            .child(card("nt-cal", "pipeline-board/icons/calendar", "Calendar", false, () => open({ kind: "calendar" }))))
          .when(Boolean(this.ntError), (e2) => e2.child(div().text_size(T.sm).text_color(O.failed).child(this.ntError)))
          // Pinned links (quicklinks.js): open in this tab.
          .child(div().pt(6).text_size(T.sm).text_color(O.mutedFg).child("Links"))
          .child(this.quickLinks((url) => (canWeb() ? open({ kind: "web", url, n: Date.now() }) : exec("open", [url]))))
          .when((sd.agents ?? []).length > 0, (e2) => e2.child(div().pt(6).text_size(T.sm).text_color(O.mutedFg).child("Bots running"))
            .child(v_flex().gap(2).children((sd.agents ?? []).filter((a) => a.role !== "shepherd").slice(0, 6).map(botRow))))
          .child(div().pt(6).text_size(T.sm).text_color(O.mutedFg).child("Recent chats"))
          .child(v_flex().gap(2)
            .when(!sessions.length, (e2) => e2.child(div().p(10).text_size(T.sm).text_color(O.passive).child("Reading your chats…")))
            .children(sessions.slice(0, 10).map(chatRow)))));
  },
};

