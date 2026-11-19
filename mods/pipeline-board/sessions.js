// Agents: every Claude Code session (desk sessions: ~/.claude/projects), this conversation too. The
// page lists them by day with a search; opening one shows its conversation (desk transcript, the last
// few hundred messages; a session active right now refreshes as it goes). Continue in Herdr resumes a
// quiet session (claude --resume) in a Herdr terminal and opens it in the centre chat view.
import { div, svg } from "gpui-kit";
import { v_flex, h_flex, Input } from "gpui-base";
import { exec, shared, setShared } from "herdr";
import { O, T, R, MONO, N as NEUTRAL } from "./look.js";
import * as ui from "./ui.js";
import { DESK } from "./home.js";
import { markdown } from "./md.js";

function ago(iso) {
  if (!iso) return "";
  const m = Math.floor((Date.now() - Date.parse(iso)) / 60000);
  if (m < 1) return "now";
  if (m < 60) return `${m}m`;
  const h = Math.floor(m / 60);
  return h < 24 ? `${h}h` : `${Math.floor(h / 24)}d`;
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

// Resumes a session in a Herdr terminal (its own folder), then shows it in the centre.
function continueSession(view, s, cx) {
  view.sessBusy = s.id;
  cx.notify();
  cx.spawn(async (cx) => {
    const shell = ["zsh", "-lic", 'exec "$@"', "zsh"];
    const r = await exec("hc", ["run", "--bg", "--json", "--outlive-parent", "--name", `claude-${s.id.slice(0, 8)}`, "--cwd", s.cwd ?? "~", ...shell, "claude", "--resume", s.id]).catch((e) => ({ code: 1, stderr: String(e) }));
    view.sessBusy = null;
    let addr = null;
    try { addr = JSON.parse(r.stdout).address; } catch {}
    if (!addr) { view.sessError = (r.stderr || "couldn't start it").trim(); cx.notify(); return; }
    view.openCenter({ key: `sess-${s.id}`, addr, role: "assistant", who: s.title, project: null, ticket: null });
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
  const groups = ["Today", "Yesterday", "This week", "Earlier"].map((g) => [g, list.filter((s) => day(s.at) === g)]).filter(([, l]) => l.length);
  const row = (s) => h_flex().id(`ss-${s.id}`).gap(12).items_center().px(10).py(9).rounded(R.md).cursor_pointer().hover((st) => st.bg(NEUTRAL[800]))
    .on_click(() => setShared("pipeline.sessSel", s.id))
    .child(div().size(8).flex_none().rounded_full().bg(s.active ? O.ready : NEUTRAL[700]))
    .child(v_flex().flex_1().min_w(0)
      .child(div().truncate().text_size(T.base).font_medium().text_color(O.fg).child(s.title))
      .child(div().truncate().text_size(T.xs).text_color(O.mutedFg).child(`${folder(s.cwd)}${s.branch && s.branch !== "HEAD" ? ` · ${s.branch}` : ""}${s.last ? ` · “${s.last}”` : ""}`)))
    .child(div().flex_none().text_size(T.xs).text_color(O.passive).child(s.active ? "active" : ago(s.at)));
  return v_flex().flex_1().min_h(0).px(view.narrow?.() ? 12 : 20).pt(8).pb(132).gap(10)
    // (Keys reach the box around the input: each one redraws the list with the new search.)
    .child(h_flex().id("ss-search").w_full().max_w(860).h(40).flex_none().px(12).gap(10).items_center().rounded(R.lg)
      .bg(NEUTRAL[900] + "e6").border(1).border_color(O.cardEdge).shadow_sm()
      .on_key_up((_e, cx) => cx.notify())
      .child(svg("mods/workspace-chrome/search.svg").size(15).flex_none().text_color(O.mutedFg))
      .child(Input.new(view.sessSearch).flex_1().h_full().text_size(T.base).text_color(O.fg))
      .when(Boolean(view.sessSearch?.value?.()), (el) => el.child(div().id("ss-clear").size(22).flex_none().rounded_full().flex().items_center().justify_center()
        .cursor_pointer().text_color(O.mutedFg).hover((st) => st.bg(O.hover).text_color(O.fg))
        .on_click((_e, cx) => { view.sessSearch.set_value?.(""); cx.notify(); })
        .child(svg("mods/workspace-chrome/x.svg").size(12)))))
    .child(v_flex().id("ss-list").flex_1().min_h(0).w_full().max_w(860).p(6).gap(2).rounded(R.lg).bg(NEUTRAL[900] + "e6").border(1).border_color(O.cardEdge).overflow_y_scrollbar()
      .when(!all.length, (el) => el.child(div().p(20).text_size(T.base).text_color(O.mutedFg).child(view.sessLoading ? "Reading your sessions…" : "No sessions yet.")))
      .children(groups.flatMap(([g, l]) => [h_flex().px(8).pt(10).pb(4).gap(8).child(ui.label(g.toUpperCase()))
        .child(div().font_family(MONO).text_size(T.xs).text_color(O.passive).child(String(l.length))), ...l.map(row)])));
}

function transcriptPage(view, cx, id) {
  const s = (view.sessions ?? []).find((x) => x.id === id) ?? view.tr?.data?.session ?? { id, title: "Session" };
  // Load on open; an active session refreshes every 5 s while it's shown.
  if (cx && (view.tr?.id !== id || (s.active && Date.now() - (view.tr?.at ?? 0) > 5000 && !view.tr?.loading)))
    view.trTimer = cx.timer.after(0, (cx) => loadTranscript(view, id, cx)); // (kept: a dropped timer is cancelled)
  const msgs = view.tr?.id === id ? view.tr?.data?.messages ?? [] : [];
  const busy = view.sessBusy === id;
  const header = v_flex().gap(8)
    .child(h_flex().gap(10).items_center()
      .child(ui.button("ss-back", "← All sessions", { variant: "ghost", size: "xs", onClick: () => setShared("pipeline.sessSel", null) }))
      .child(div().flex_1())
      .when(!s.active, (el) => el.child(ui.button("ss-continue", busy ? "Starting…" : "Continue in Herdr", { variant: "default", size: "xs", onClick: busy ? null : (cx) => continueSession(view, s, cx) })))
      .when(Boolean(s.active), (el) => el.child(h_flex().h(24).px(9).gap(6).items_center().rounded_full().bg(O.ready + "26")
        .child(div().size(6).rounded_full().bg(O.ready)).child(div().text_size(T.sm).font_semibold().text_color(O.ready).child("Active · read-only")))))
    .child(div().text_size(T.xl).font_semibold().line_height(1.3).text_color(O.ink).child(s.title))
    .child(div().text_size(T.sm).text_color(O.ink + "b3").child(`${s.cwd ?? ""}${s.branch && s.branch !== "HEAD" ? ` · ${s.branch}` : ""} · ${s.active ? "active now" : `${ago(s.at)} ago`}`))
    .when(Boolean(view.sessError), (el) => el.child(div().text_size(T.sm).text_color(O.failed).child(view.sessError)));
  const bubble = (m, i) => m.role === "user"
    ? h_flex().id(`tm-${i}`).justify_end().child(div().max_w(640).px(14).py(10).rounded(R.lg).bg(O.working + "26").child(markdown(m.text, `tm-${i}-md`)))
    : m.text.startsWith("⚙ ") && !m.text.includes("\n")
      ? div().id(`tm-${i}`).px(4).font_family(MONO).text_size(T.xs).text_color(O.passive).truncate().child(m.text)
      : div().id(`tm-${i}`).max_w(760).child(markdown(m.text, `tm-${i}-md`));
  return v_flex().flex_1().min_h(0).px(view.narrow?.() ? 12 : 20).pt(8).pb(132).gap(12)
    .child(header)
    .child(v_flex().id("ss-tr").flex_1().min_h(0).p(16).gap(12).rounded(R.lg).bg(NEUTRAL[900] + "e6").border(1).border_color(O.cardEdge).overflow_y_scrollbar()
      .when(view.tr?.loading, (el) => el.child(div().text_size(T.base).text_color(O.mutedFg).child("Reading the conversation…")))
      .when(Boolean(view.tr?.error), (el) => el.child(div().text_size(T.base).text_color(O.failed).child(view.tr.error)))
      .children(msgs.map(bubble)));
}
