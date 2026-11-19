// PRs: the review list (desk's PR items: the week's Slack review threads and the team's PR List) in the
// left panel, and the whole PR in the centre: header, Conversation (description, reviews, comments),
// Files (the diff; click a line to comment on it on GitHub), and a review bar (Approve, Request changes,
// Comment). Approve goes through `desk act approve`, which also reacts ✅ in the Slack thread.
import { div, svg, image } from "gpui-kit";
import { v_flex, h_flex, Input, Textarea } from "gpui-base";
import { exec, shared, setShared } from "herdr";
import { O, T, R, MONO, N as NEUTRAL } from "./look.js";
import * as ui from "./ui.js";
import { DESK, loadDesk } from "./home.js";
import { markdown } from "./md.js";

const ADD = "#16a34a", DEL = "#dc2626";
const MAX_LINES = 1200;

function ago(iso) {
  if (!iso) return "";
  const m = Math.floor((Date.now() - Date.parse(iso)) / 60000);
  if (m < 60) return `${Math.max(1, m)}m`;
  const h = Math.floor(m / 60);
  return h < 24 ? `${h}h` : `${Math.floor(h / 24)}d`;
}

// The PRs waiting on a review (desk items from the PR sources), newest first.
export const prItems = (view) => (view.desk?.items ?? shared("pipeline.deskPrs") ?? []).filter((i) => i.source === "prs");

const avatarOf = (it, size) => (it?.meta?.avatar ? image(it.meta.avatar).size(size).flex_none().rounded_full()
  : div().size(size).flex_none().rounded_full().bg(NEUTRAL[700]));

// ── The left panel's list ────────────────────────────────────────────────────────────────────────
export function prList(view, wavy) {
  const items = prItems(view);
  const sel = shared("pipeline.prSel");
  const row = (it) => {
    const on = sel === it.id;
    return h_flex().id(`prl-${it.id}`).relative().gap(10).items_start().px(10).py(9).rounded(R.md).cursor_pointer()
      .when(on, (el) => el.bg(O.muted)).when(!on, (el) => el.hover((st) => st.bg(O.hover)))
      .on_click((_e, cx) => { cx.stop_propagation(); setShared("pipeline.prSel", it.id); setShared("pipeline.goScope", { scope: "prs", at: Date.now() }); cx.notify(); })
      .child(div().pt(2).child(avatarOf(it, 26)))
      .child(v_flex().flex_1().min_w(0).gap(2)
        .child(div().text_size(T.sm).font_semibold().line_height(1.35).max_h(36).overflow_hidden().text_color(O.fg).child(it.title))
        .child(h_flex().gap(6).min_w(0).text_size(T.xs).text_color(O.mutedFg)
          .child(div().min_w(0).truncate().font_family(MONO).child(it.where))
          .child(div().flex_1())
          .child(div().flex_none().text_color(O.passive).child(ago(it.at)))));
  };
  return v_flex().id("pr-list").size_full().bg(NEUTRAL[900]).rounded_b(18).p(8).gap(2).overflow_y_scrollbar().text_color(O.fg)
    .child(h_flex().px(10).pt(8).pb(4).gap(8).child(ui.label("TO REVIEW")).child(div().font_family(MONO).text_size(T.xs).text_color(O.passive).child(String(items.length))))
    .when(!items.length, (el) => el.child(div().px(10).py(6).text_size(T.sm).text_color(O.mutedFg).child("Nothing to review.")))
    .children(items.map(row));
}

// ── Loading a PR ────────────────────────────────────────────────────────────────────────────────
const FIELDS = "number,title,body,author,state,isDraft,baseRefName,headRefName,headRefOid,additions,deletions,changedFiles,statusCheckRollup,reviews,comments,reviewDecision,url,createdAt,mergeable";

function parseDiff(text) {
  const files = [];
  let f = null, oldN = 0, newN = 0;
  for (const raw of String(text ?? "").split("\n")) {
    if (raw.startsWith("diff --git ")) { f = { path: raw.split(" b/").pop(), lines: [], add: 0, del: 0 }; files.push(f); continue; }
    if (!f || raw.startsWith("index ") || raw.startsWith("--- ") || raw.startsWith("+++ ") || raw.startsWith("new file") || raw.startsWith("deleted file")) continue;
    const h = /^@@ -(\d+)(?:,\d+)? \+(\d+)(?:,\d+)? @@(.*)$/.exec(raw);
    if (h) { oldN = +h[1]; newN = +h[2]; f.lines.push({ kind: "hunk", text: raw }); continue; }
    if (raw.startsWith("+")) { f.lines.push({ kind: "add", text: raw.slice(1), n: newN++ }); f.add++; }
    else if (raw.startsWith("-")) { f.lines.push({ kind: "del", text: raw.slice(1), o: oldN++ }); f.del++; }
    else if (raw.startsWith(" ")) { f.lines.push({ kind: "ctx", text: raw.slice(1), n: newN++, o: oldN++ }); }
  }
  return files;
}

// `drawing`: called while the page draws (it already shows "Loading"), so no redraw is asked for now:
// cx.notify() isn't allowed during render. The fetch's own notify, later, redraws.
export function loadPr(view, item, cx, drawing = false) {
  if (!item) return;
  view.pr = { id: item.id, loading: true };
  if (!drawing) cx.notify();
  cx.spawn(async (cx) => {
    const [v, d] = await Promise.all([
      exec("gh", ["pr", "view", item.url, "--json", FIELDS], { timeout: 60000 }),
      exec("gh", ["pr", "diff", item.url], { timeout: 60000 }),
    ]);
    if (view.pr?.id !== item.id) return;
    if (v.code !== 0) { view.pr = { id: item.id, error: (v.stderr || "gh pr view failed").trim() }; cx.notify(); return; }
    view.pr = { id: item.id, item, data: JSON.parse(v.stdout), files: d.code === 0 ? parseDiff(d.stdout) : [], at: Date.now() };
    cx.notify();
  });
}

function checks(data) {
  const runs = data?.statusCheckRollup ?? [];
  if (!runs.length) return null;
  const bad = runs.filter((x) => ["FAILURE", "ERROR", "TIMED_OUT", "CANCELLED"].includes(x.conclusion ?? x.state)).length;
  const wait = runs.filter((x) => !(x.conclusion ?? x.state) || ["PENDING", "IN_PROGRESS", "QUEUED"].includes(x.status ?? x.state)).length;
  return bad ? [`${bad} failing`, O.failed] : wait ? [`${wait} running`, O.validating] : [`${runs.length} passing`, O.ready];
}

// Review and comment actions, through gh (and desk for Approve, which also reacts ✅ in Slack).
function prAct(view, cx, kind, extra = {}) {
  const p = view.pr, it = p?.item;
  if (!it) return;
  const body = (view.prBody?.value() ?? "").trim();
  view.prBusy = kind;
  view.prError = null;
  cx.notify();
  cx.spawn(async (cx) => {
    let r;
    if (kind === "approve") r = await exec(DESK, ["act", "approve", it.id, ...(body ? [body] : [])], { timeout: 180000 });
    else if (kind === "changes") r = await exec("gh", ["pr", "review", it.url, "--request-changes", "--body", body || "Changes requested."]);
    else if (kind === "comment") r = await exec("gh", ["pr", "review", it.url, "--comment", "--body", body]);
    else if (kind === "line") {
      const [, repo, num] = /github\.com\/([^/]+\/[^/]+)\/pull\/(\d+)/.exec(it.url) ?? [];
      r = await exec("gh", ["api", `repos/${repo}/pulls/${num}/comments`, "-f", `body=${extra.body}`, "-f", `commit_id=${p.data.headRefOid}`,
        "-f", `path=${extra.path}`, "-F", `line=${extra.line}`, "-f", `side=${extra.side}`]);
    }
    view.prBusy = null;
    if (r?.code !== 0) view.prError = (r?.stderr || r?.stdout || "failed").trim().split("\n").pop();
    else {
      if (kind !== "line") view.prBody?.set_value?.("");
      view.prLine = null;
      view.prLineBody?.set_value?.("");
      if (kind === "approve") await loadDesk(view);
      loadPr(view, it, cx);
    }
    cx.notify();
  });
}

// ── The centre: the whole PR ─────────────────────────────────────────────────────────────────────
export function prPage(view, cx) {
  const items = prItems(view);
  const selId = shared("pipeline.prSel") ?? items[0]?.id;
  const item = items.find((i) => i.id === selId) ?? (view.pr?.item?.id === selId ? view.pr.item : null);
  if (!item) return v_flex().flex_1().items_center().justify_center().text_size(T.base).text_color(O.passive)
    .child(items.length ? "Pick a PR in the panel on the left." : "Nothing to review right now.");
  if (view.pr?.id !== item.id && cx) loadPr(view, item, cx, true);
  const p = view.pr ?? {};
  const d = p.data;
  const tab = view.prTab ?? "conversation";
  const ck = checks(d);
  const state = d ? (d.isDraft ? ["Draft", O.passive] : d.state === "OPEN" ? ["Open", O.ready] : d.state === "MERGED" ? ["Merged", "#a78bfa"] : ["Closed", O.failed]) : null;

  const header = v_flex().gap(10)
    .child(h_flex().gap(12).items_start()
      .child(avatarOf(item, 40))
      .child(v_flex().flex_1().min_w(0).gap(4)
        .child(div().text_size(T.xl).font_semibold().line_height(1.3).text_color(O.ink).child(d?.title ?? item.title))
        .child(h_flex().gap(8).flex_wrap().items_center().text_size(T.sm).text_color(O.mutedFg)
          .when(Boolean(state), (el) => el.child(h_flex().h(22).px(8).rounded_full().items_center().bg(state[1] + "26").text_color(state[1]).font_semibold().child(state[0])))
          .child(div().child(`${d?.author?.login ?? item.meta?.author ?? item.who}`))
          .child(div().font_family(MONO).child(item.where))
          .when(Boolean(d), (el) => el.child(div().font_family(MONO).text_color(O.passive).child(`${d.headRefName} → ${d.baseRefName}`)))
          .when(Boolean(d), (el) => el.child(div().child(h_flex().gap(4).child(div().text_color(ADD).child(`+${d.additions}`)).child(div().text_color(DEL).child(`−${d.deletions}`)))))
          .when(Boolean(ck), (el) => el.child(div().text_color(ck[1]).child(`checks ${ck[0]}`)))
          .when(Boolean(d?.reviewDecision), (el) => el.child(div().text_color(O.passive).child(d.reviewDecision.toLowerCase().replace(/_/g, " "))))))
      .child(ui.button("pr-open", "GitHub ↗", { variant: "ghost", size: "xs", onClick: () => exec("open", [item.url]) })))
    .child(h_flex().gap(2).children([["conversation", "Conversation"], ["files", `Files${d ? ` ${d.changedFiles}` : ""}`]].map(([k, l]) =>
      h_flex().id(`prt-${k}`).h(32).px(12).items_center().rounded(R.md).cursor_pointer().text_size(T.base).font_medium()
        .when(tab === k, (el) => el.bg(O.muted).text_color(O.fg)).when(tab !== k, (el) => el.text_color(O.mutedFg).hover((st) => st.bg(O.hover)))
        .on_click((_e, cx) => { view.prTab = k; cx.notify(); }).child(l))));

  const body = p.loading ? div().p(20).text_color(O.passive).child("Loading the PR…")
    : p.error ? div().p(20).text_color(O.failed).child(p.error)
    : tab === "files" ? filesView(view, p) : conversationView(d);

  const busy = view.prBusy;
  const reviewBar = v_flex().gap(8).p(12).rounded(R.lg).bg(NEUTRAL[900] + "f2").border(1).border_color(O.cardEdge)
    .child(div().child(Textarea.new(view.prBody).w_full().text_size(T.base).text_color(O.fg)))
    .child(h_flex().gap(6).items_center()
      .when(Boolean(view.prError), (el) => el.child(div().flex_1().min_w(0).truncate().text_size(T.sm).text_color(O.failed).child(view.prError)))
      .when(!view.prError, (el) => el.child(div().flex_1()))
      .child(ui.button("pr-comment", busy === "comment" ? "Sending…" : "Comment", { variant: "secondary", size: "xs", onClick: busy ? null : (cx) => prAct(view, cx, "comment") }))
      .child(ui.button("pr-changes", busy === "changes" ? "Sending…" : "Request changes", { variant: "secondary", size: "xs", onClick: busy ? null : (cx) => prAct(view, cx, "changes") }))
      .child(ui.button("pr-approve", busy === "approve" ? "Approving…" : "Approve", { variant: "default", size: "xs", onClick: busy ? null : (cx) => prAct(view, cx, "approve") })));

  return v_flex().flex_1().min_h(0).px(view.narrow?.() ? 12 : 20).pt(8).pb(132).gap(12)
    .child(header)
    .child(v_flex().id("pr-body").flex_1().min_h(0).rounded(R.lg).bg(NEUTRAL[900] + "e6").border(1).border_color(O.cardEdge).overflow_y_scrollbar().child(body))
    .child(reviewBar);
}

function conversationView(d) {
  if (!d) return div();
  const entry = (id, who, at, text, tag, tagColor) => v_flex().id(id).gap(6).p(14).border_b(1).border_color(O.border)
    .child(h_flex().gap(8).items_center()
      .child(div().text_size(T.base).font_semibold().text_color(O.fg).child(who))
      .when(Boolean(tag), (el) => el.child(h_flex().h(20).px(7).rounded_full().items_center().bg((tagColor ?? O.passive) + "26").text_size(T.xs).font_semibold().text_color(tagColor ?? O.passive).child(tag)))
      .child(div().flex_1()).child(div().text_size(T.xs).text_color(O.passive).child(ago(at))))
    .when(Boolean(text), (el) => el.child(markdown(text, `${id}-md`)));
  const REVIEW = { APPROVED: ["approved", O.ready], CHANGES_REQUESTED: ["changes requested", O.failed], COMMENTED: ["commented", O.passive] };
  const timeline = [
    ...(d.reviews ?? []).map((r, i) => ({ at: r.submittedAt, el: entry(`rv-${i}`, r.author?.login ?? "?", r.submittedAt, r.body, ...(REVIEW[r.state] ?? [r.state?.toLowerCase()])) })),
    ...(d.comments ?? []).map((c, i) => ({ at: c.createdAt, el: entry(`cm-${i}`, c.author?.login ?? "?", c.createdAt, c.body) })),
  ].sort((a, b) => String(a.at).localeCompare(String(b.at)));
  return v_flex()
    .child(entry("desc", d.author?.login ?? "", d.createdAt, d.body || "No description.", "opened"))
    .children(timeline.map((x) => x.el));
}

function filesView(view, p) {
  let budget = MAX_LINES;
  // Files after the first five start folded (a big diff is a lot to draw); a click opens one.
  if (view.prShutFor !== p.id) { view.prShutFor = p.id; view.prShut = new Set((p.files ?? []).slice(5).map((f) => f.path)); }
  const shut = view.prShut;
  return v_flex().children((p.files ?? []).map((f, fi) => {
    const closed = shut.has(f.path);
    const lines = closed ? [] : f.lines.slice(0, Math.max(0, budget));
    budget -= lines.length;
    return v_flex().id(`pf-${fi}`).border_b(1).border_color(O.border)
      .child(h_flex().id(`pfh-${fi}`).h(36).px(12).gap(8).items_center().cursor_pointer().bg(NEUTRAL[800] + "99").hover((st) => st.bg(NEUTRAL[800]))
        .on_click((_e, cx) => { if (closed) shut.delete(f.path); else shut.add(f.path); cx.notify(); })
        .child(div().text_size(T.xs).text_color(O.mutedFg).child(closed ? "▸" : "▾"))
        .child(div().flex_1().min_w(0).truncate().font_family(MONO).text_size(T.sm).text_color(O.fg).child(f.path))
        .child(div().font_family(MONO).text_size(T.xs).text_color(ADD).child(`+${f.add}`))
        .child(div().font_family(MONO).text_size(T.xs).text_color(DEL).child(`−${f.del}`)))
      .children(lines.map((l, li) => diffLine(view, p, f, l, `${fi}-${li}`)))
      .when(!closed && lines.length < f.lines.length, (el) => el.child(div().px(12).py(6).text_size(T.sm).text_color(O.passive)
        .child("The rest is too long to draw here: open it on GitHub.")));
  }));
}

function diffLine(view, p, f, l, key) {
  if (l.kind === "hunk") return div().id(`dl-${key}`).px(12).py(3).bg("#3b82f61a").font_family(MONO).text_size(T.xs).text_color(O.mutedFg).child(l.text);
  const line = l.kind === "del" ? l.o : l.n, side = l.kind === "del" ? "LEFT" : "RIGHT";
  const here = view.prLine && view.prLine.path === f.path && view.prLine.line === line && view.prLine.side === side;
  const bg = l.kind === "add" ? ADD + "1f" : l.kind === "del" ? DEL + "1f" : "#00000000";
  return v_flex().id(`dl-${key}`)
    .child(h_flex().min_h(20).items_start().bg(bg).cursor_pointer().hover((st) => st.bg(l.kind === "ctx" ? NEUTRAL[800] : bg))
      .on_click((_e, cx) => { view.prLine = here ? null : { path: f.path, line, side }; cx.notify(); })
      .child(div().w(44).flex_none().text_right().pr(6).font_family(MONO).text_size(T.xs).text_color(O.passive).child(l.kind === "add" ? "" : String(l.o ?? "")))
      .child(div().w(44).flex_none().text_right().pr(6).font_family(MONO).text_size(T.xs).text_color(O.passive).child(l.kind === "del" ? "" : String(l.n ?? "")))
      .child(div().w(16).flex_none().font_family(MONO).text_size(T.sm).text_color(l.kind === "add" ? ADD : l.kind === "del" ? DEL : O.passive).child(l.kind === "add" ? "+" : l.kind === "del" ? "−" : ""))
      .child(div().flex_1().min_w(0).font_family(MONO).text_size(T.sm).text_color(O.fg).child(l.text || " ")))
    .when(here, (el) => el.child(v_flex().gap(6).p(10).ml(104).mr(12).my(4).rounded(R.md).bg(NEUTRAL[800]).border(1).border_color(O.cardEdge)
      .child(div().child(Textarea.new(view.prLineBody).w_full().text_size(T.base).text_color(O.fg)))
      .child(h_flex().gap(6).child(div().flex_1())
        .child(ui.button(`dlc-x-${key}`, "Cancel", { variant: "ghost", size: "xs", onClick: (cx) => { view.prLine = null; cx.notify(); } }))
        .child(ui.button(`dlc-s-${key}`, view.prBusy === "line" ? "Posting…" : "Comment on line", { variant: "default", size: "xs",
          onClick: view.prBusy ? null : (cx) => { const b = view.prLineBody.value().trim(); if (b) prAct(view, cx, "line", { body: b, path: f.path, line, side }); } })))));
}
