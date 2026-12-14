// PRs: the review list (desk's PR items: the week's Slack review threads and the team's PR List) in the
// left panel, and the whole PR in the centre: header, Conversation (description, reviews, comments),
// Files (the diff; click a line to comment on it on GitHub), and a review bar (Approve, Request changes,
// Comment). Approve goes through `desk act approve`, which also reacts ✅ in the Slack thread.
import { div, svg, image } from "gpui-kit";
import { v_flex, h_flex, Input, Textarea, Popup } from "gpui-base";
import { exec, shared, setShared } from "herdr";
import { O, T, R, MONO, N as NEUTRAL } from "./look.js";
import * as ui from "./ui.js";
import { wavyOutline, squiggled } from "./squiggle.js";
import { navSearch, navAction, navTabs, navTop, navList, navHeading, navRow, navTitle, navMeta, navNote } from "./navlist.js";
import { DESK, loadDesk } from "./home.js";
import { markdown } from "./md.js";
import { openLink } from "./links.js";
// gh by its full path: Herdr can start without the shell's PATH (Homebrew isn't on it).
const GH = "/opt/homebrew/bin/gh";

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
const FIELDS = "number,title,body,author,state,isDraft,baseRefName,headRefName,headRefOid,additions,deletions,changedFiles,statusCheckRollup,reviews,comments,reviewDecision,url,createdAt,mergeable,mergeStateStatus,latestReviews,reviewRequests";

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
// Keyed by the PR's address (a PR's id differs between the lists and a link: keyed by id, it loaded
// again from scratch as soon as the lists arrived). The PR shows as soon as `gh pr view` answers (the
// diff follows); a PR seen before shows at once from the cache and refreshes behind it.
export const prKey = (item) => String(item?.url ?? item?.id ?? "").replace(/\/+$/, "");
export function loadPr(view, item, cx, drawing = false) {
  if (!item) return;
  const key = prKey(item);
  view.prCache ??= {};
  const have = view.prCache[key];
  view.pr = have?.data ? { ...have, id: key, item, refreshing: true } : { id: key, item, loading: true, files: have?.files };
  if (!drawing) cx.notify();
  const cur = () => view.pr?.id === key;
  cx.spawn(async (cx) => {
    const v = await exec(GH, ["pr", "view", item.url, "--json", FIELDS], { timeout: 60000 });
    if (v.code !== 0) { if (cur() && !have) { view.pr = { id: key, item, error: (v.stderr || "gh pr view failed").trim() }; cx.notify(); } return; }
    let data;
    try { data = JSON.parse(v.stdout); } catch { return; }
    view.prCache[key] = { ...(view.prCache[key] ?? {}), id: key, item, data, at: Date.now() };
    if (cur()) { view.pr = { ...view.prCache[key], refreshing: view.prCache[key].files == null }; cx.notify(); }
  });
  cx.spawn(async (cx) => {
    const d = await exec(GH, ["pr", "diff", item.url], { timeout: 60000 });
    const files = d.code === 0 ? parseDiff(d.stdout) : [];
    view.prCache[key] = { ...(view.prCache[key] ?? {}), id: key, item, files };
    if (cur() && view.pr.data) { view.pr = { ...view.prCache[key], refreshing: false }; cx.notify(); }
    else if (cur()) { view.pr = { ...view.pr, files }; }
  });
}

// Read a PR ahead (the pointer's on its row), into the cache loadPr opens from: a click shows it at once.
export function prefetchPr(view, item) {
  const key = prKey(item);
  view.prCache ??= {}; view.prAhead ??= new Set();
  if (!item?.url || view.prCache[key] || view.prAhead.has(key)) return;
  view.prAhead.add(key);
  exec(GH, ["pr", "view", item.url, "--json", FIELDS], { timeout: 60000 }).then((v) => {
    if (v.code === 0 && !view.prCache[key]?.data) { try { view.prCache[key] = { ...(view.prCache[key] ?? {}), id: key, item, data: JSON.parse(v.stdout), at: Date.now() }; } catch {} }
  }).catch(() => {}).finally(() => view.prAhead.delete(key));
  exec(GH, ["pr", "diff", item.url], { timeout: 60000 }).then((d) => {
    if (d.code === 0 && view.prCache[key]?.files == null) view.prCache[key] = { ...(view.prCache[key] ?? {}), id: key, item, files: parseDiff(d.stdout) };
  }).catch(() => {});
}

// TLDR: the PR at a glance (pipeline/bin/tldr: Claude Haiku reads it; kept per commit, so it's
// instant the second time). view.prTldr[key] = { busy, text, error }; view.prTldrOn: shown or not.
const TLDR_BIN = `${DESK.replace(/desk$/, "tldr")}`;
const BLUE = "#4c9aff";
function askTldr(view, cx, pr, fresh = false) {
  const key = prKey(pr);
  view.prTldr ??= {};
  if (view.prTldr[key]?.busy) return;
  view.prTldr[key] = { ...(view.prTldr[key] ?? {}), busy: true, error: null };
  cx.spawn(async (cx) => {
    const r = await exec(TLDR_BIN, [pr.url, ...(fresh ? ["--fresh"] : [])], { timeout: 240000 }).catch((e) => ({ code: 1, stderr: String(e) }));
    view.prTldr[key] = r.code === 0 ? { text: r.stdout.trim() } : { error: (r.stderr || "Couldn't sum it up").trim().split("\n").pop() };
    cx.notify();
  });
}
function tldrButton(view, pr) {
  const on = Boolean(view.prTldrOn);
  const btn = h_flex().id("pr-tldr").h(28).px(14).gap(6).flex_none().items_center().rounded_full().cursor_pointer()
    .bg(BLUE + (on ? "40" : "26")).hover((st) => st.bg(BLUE + "4d"))
    .text_size(T.sm).font_semibold().text_color(BLUE)
    .on_click((_e, cx) => { view.prTldrOn = !on; if (!on && !view.prTldr?.[prKey(pr)]?.text) askTldr(view, cx, pr); cx.notify(); })
    .child("TLDR");
  return squiggled(btn, "pr-tldr", (view.tldrSz ??= {}), BLUE, { r: 14, inset: 1, amp: 1.1, period: 10 });
}
function tldrCard(view, cx, pr) {
  const tl = view.prTldr?.[prKey(pr)] ?? {};
  const bone = (w) => div().w(w).h(11).rounded(R.sm).bg(BLUE + "26");
  return v_flex().id("pr-tldr-card").w_full().max_w(932).mx_auto().p(14).gap(8).rounded(R.lg).bg(BLUE + "14").border(1).border_color(BLUE + "40")
    .child(h_flex().gap(8).items_center()
      .child(div().text_size(T.xs).font_semibold().text_color(BLUE).child("TLDR"))
      .child(div().flex_1())
      .when(Boolean(tl.text) && !tl.busy, (el) => el.child(div().id("pr-tldr-again").text_size(T.xs).text_color(O.mutedFg).cursor_pointer()
        .hover((st) => st.text_color(O.fg)).on_click((_e, cx2) => { askTldr(view, cx2, pr, true); cx2.notify(); }).child("Again"))))
    .when(Boolean(tl.busy), (el) => el.child(v_flex().gap(7).child(bone("85%")).child(bone("70%")).child(bone("78%"))))
    .when(!tl.busy && Boolean(tl.error), (el) => el.child(div().text_size(T.sm).text_color(O.failed).child(tl.error)))
    .when(!tl.busy && Boolean(tl.text), (el) => el.child(markdown(tl.text, `tldr-${prKey(pr)}`)));
}

// A grey bar of the skeleton (the PR's shape while it loads).
const bone = (w, h = 12) => div().w(w).h(h).flex_none().rounded(R.sm).bg(O.fg + "12");
function prSkeleton() {
  return v_flex().w_full().max_w(932).mx_auto().px(24).py(20).gap(14)
    .child(bone(220, 14)).child(bone("90%")).child(bone("75%")).child(bone("82%"))
    .child(div().h(6))
    .child(h_flex().gap(10).child(bone(120, 28)).child(bone(120, 28)).child(bone(90, 28)))
    .child(div().h(6))
    .children([0, 1, 2].map(() => h_flex().gap(10).items_center().child(bone(24, 24)).child(v_flex().flex_1().gap(6).child(bone("40%")).child(bone("85%")))));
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
    // Approve through desk when the PR came from it (it also reacts ✅ in the Slack thread), else gh.
    if (kind === "approve" && prItems(view).some((i) => i.id === it.id)) r = await exec(DESK, ["act", "approve", it.id, ...(body ? [body] : [])], { timeout: 180000 });
    else if (kind === "approve") r = await exec(GH, ["pr", "review", it.url, "--approve", ...(body ? ["--body", body] : [])]);
    else if (kind === "changes") r = await exec(GH, ["pr", "review", it.url, "--request-changes", "--body", body || "Changes requested."]);
    else if (kind === "comment") r = await exec(GH, ["pr", "review", it.url, "--comment", "--body", body]);
    else if (kind === "line") {
      const [, repo, num] = /github\.com\/([^/]+\/[^/]+)\/pull\/(\d+)/.exec(it.url) ?? [];
      r = await exec(GH, ["api", `repos/${repo}/pulls/${num}/comments`, "-f", `body=${extra.body}`, "-f", `commit_id=${p.data.headRefOid}`,
        "-f", `path=${extra.path}`, "-F", `line=${extra.line}`, "-f", `side=${extra.side}`]);
    }
    view.prBusy = null;
    if (r?.code !== 0) view.prError = (r?.stderr || r?.stdout || "failed").trim().split("\n").pop();
    else {
      if (kind !== "line") view.prBody?.set_value?.("");
      view.prLine = null;
      view.prLineBody?.set_value?.("");
      if (kind === "approve") { await loadDesk(view); loadBoard(view, cx, true); }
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
  if (view.pr?.id !== prKey(item) && cx) loadPr(view, item, cx, true);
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
      .child(ui.button("pr-open", "GitHub", { variant: "ghost", size: "xs", onClick: () => openLink(item.url) })))
    .child(h_flex().gap(2).children([["conversation", "Conversation"], ["files", `Files${d ? ` ${d.changedFiles}` : ""}`]].map(([k, l]) =>
      h_flex().id(`prt-${k}`).h(32).px(12).items_center().rounded(R.md).cursor_pointer().text_size(T.base).font_medium()
        .when(tab === k, (el) => el.bg(O.muted).text_color(O.fg)).when(tab !== k, (el) => el.text_color(O.mutedFg).hover((st) => st.bg(O.hover)))
        .on_click((_e, cx) => { view.prTab = k; cx.notify(); }).child(l))));

  const body = p.loading ? div().p(20).text_color(O.passive).child("Loading the PR…")
    : p.error ? div().p(20).text_color(O.failed).child(p.error)
    : tab === "files" ? filesView(view, p, item, true) : conversationView(d);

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
    .child(v_flex().id("pr-body").flex_1().min_h(0).rounded(R.box).bg(NEUTRAL[900] + "e6").border(1).border_color(O.cardEdge).overflow_y_scrollbar().child(body))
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

// ── The Diff tab ──────────────────────────────────────────────────────────────────────────────────
// The files on the left (name, folder, +/−, a viewed tick), one file at a time on the right (its own
// scroll; ‹ › and j/k-free buttons for the next), unified or split. A click on a line opens its actions:
// a comment on GitHub, Ask Claude (answered right under the line), or Ask the builder (sent to its chat).
const ASK_BIN = `${DESK.replace(/desk$/, "prask")}`;
const baseName = (p) => String(p).split("/").pop();
const dirName = (p) => String(p).split("/").slice(0, -1).join("/");

function filesView(view, p, pr, wide) {
  const files = p.files ?? [];
  if (!files.length) return div().p(24).text_size(T.sm).text_color(O.passive).child("No changes to show.");
  const key = p.id;
  view.prFile ??= {}; view.prViewed ??= {};
  const viewed = (view.prViewed[key] ??= {});
  const sel = files.find((f) => f.path === view.prFile[key]) ?? files[0];
  const at = files.indexOf(sel);
  const pick = (f) => (cx) => { view.prFile[key] = f.path; view.prLine = null; cx?.notify?.(); };
  const done = Object.keys(viewed).filter((k) => viewed[k]).length;

  const fileRow = (f, i) => {
    const on = f === sel, seen = Boolean(viewed[f.path]);
    return ui.pageKb(`pff-${i}`, pick(f), h_flex().id(`pff-${i}`).h(44).px(10).gap(8).items_center().rounded(R.md).cursor_pointer()
      .when(on, (el) => el.bg(O.fg + "1a")).when(!on, (el) => el.hover((st) => st.bg(O.hover)))
      .on_click((_e, cx) => pick(f)(cx))
      .child(div().id(`pfv-${i}`).size(16).flex_none().rounded(R.sm).border(1).border_color(seen ? GREEN : O.border).bg(seen ? GREEN + "33" : "#00000000")
        .flex().items_center().justify_center().tooltip(seen ? "Viewed" : "Mark viewed")
        .on_click((_e, cx) => { cx.stop_propagation(); viewed[f.path] = !seen; cx.notify(); })
        .when(seen, (el) => el.child(svg(ICON("workspace-chrome/check")).size(11).text_color(GREEN))))
      .child(v_flex().flex_1().min_w(0)
        .child(div().truncate().text_size(T.sm).font_medium().text_color(seen ? O.mutedFg : O.fg).child(baseName(f.path)))
        .when(Boolean(dirName(f.path)), (el) => el.child(div().truncate().text_size(T.xs).text_color(O.passive).child(dirName(f.path)))))
      .child(v_flex().flex_none().items_end().font_family(MONO).text_size(T.xs)
        .when(f.add > 0, (el) => el.child(div().text_color(ADD).child(`+${f.add}`)))
        .when(f.del > 0, (el) => el.child(div().text_color(DEL).child(`−${f.del}`)))));
  };
  const list = v_flex().id("pf-list").gap(1).p(6).when(wide, (el) => el.w(280).flex_none().h_full().overflow_y_scrollbar().border_r(1).border_color(O.border))
    .child(div().px(6).pt(4).pb(8).text_size(T.xs).text_color(O.passive).child(`${files.length} files · ${done} viewed`))
    .children(files.map(fileRow));

  const split = Boolean(view.prSplit);
  const seg = (k, label) => h_flex().id(`pfm-${k}`).h(24).px(10).items_center().rounded_full().cursor_pointer().text_size(T.xs).font_medium()
    .when((k === "split") === split, (el) => el.bg(O.fg + "1a").text_color(O.fg)).when((k === "split") !== split, (el) => el.text_color(O.mutedFg).hover((st) => st.bg(O.hover)))
    .on_click((_e, cx) => { view.prSplit = k === "split"; cx.notify(); }).child(label);
  const nav = (id, icon, tip, f) => h_flex().id(id).size(26).flex_none().items_center().justify_center().rounded_full()
    .when(Boolean(f), (el) => el.cursor_pointer().hover((st) => st.bg(O.fg + "14")).on_click((_e, cx) => pick(f)(cx)))
    .tooltip(tip).child(svg(ICON(icon)).size(13).text_color(f ? O.fg + "b3" : O.passive));
  const seen = Boolean(viewed[sel.path]);
  const head = h_flex().flex_none().h(44).px(12).gap(8).items_center().border_b(1).border_color(O.border).bg(NEUTRAL[900])
    .child(nav("pf-prev", "workspace-chrome/chevron-left", "Previous file", files[at - 1]))
    .child(nav("pf-next", "workspace-chrome/chevron-right", "Next file", files[at + 1]))
    .child(div().flex_1().min_w(0).truncate().font_family(MONO).text_size(T.sm).text_color(O.fg).child(sel.path))
    .child(div().flex_none().font_family(MONO).text_size(T.xs).text_color(ADD).child(`+${sel.add}`))
    .child(div().flex_none().font_family(MONO).text_size(T.xs).text_color(DEL).child(`−${sel.del}`))
    .child(h_flex().flex_none().p(2).gap(2).rounded_full().bg(O.fg + "0a").child(seg("unified", "Unified")).child(seg("split", "Split")))
    .child(ui.button("pf-viewed", seen ? "Viewed ✓" : "Mark viewed", { variant: seen ? "secondary" : "outline", size: "xs",
      onClick: (cx) => { viewed[sel.path] = !seen; if (!seen && files[at + 1]) pick(files[at + 1])(); cx.notify(); } }));

  const lines = sel.lines.slice(0, MAX_LINES);
  const body = v_flex().id(`pf-body-${at}`).flex_1().min_h(0).overflow_y_scrollbar().pb(40)
    .children(split ? splitRows(view, p, pr, sel, lines) : lines.map((l, li) => diffLine(view, p, pr, sel, l, `${at}-${li}`)))
    .when(sel.lines.length > MAX_LINES, (el) => el.child(div().px(12).py(8).text_size(T.sm).text_color(O.passive).child("The rest is too long to draw here: open it on GitHub.")));
  const right = v_flex().flex_1().min_w(0).min_h(0).child(head).child(body);
  return wide ? h_flex().flex_1().min_h(0).items_stretch().child(list).child(right)
    : v_flex().flex_1().min_h(0).child(v_flex().id("pf-list-n").flex_none().max_h(180).overflow_y_scrollbar().border_b(1).border_color(O.border).child(list)).child(right);
}

// Split: removed lines on the left, added on the right, paired up within each change.
function splitRows(view, p, pr, f, lines) {
  const rows = [];
  let i = 0;
  while (i < lines.length) {
    const l = lines[i];
    if (l.kind === "hunk") { rows.push(diffLine(view, p, pr, f, l, `s${i}`)); i++; continue; }
    if (l.kind === "ctx") { rows.push(splitRow(view, p, pr, f, l, l, `s${i}`)); i++; continue; }
    const dels = [], adds = [];
    while (i < lines.length && lines[i].kind === "del") dels.push(lines[i++]);
    while (i < lines.length && lines[i].kind === "add") adds.push(lines[i++]);
    for (let k = 0; k < Math.max(dels.length, adds.length); k++) rows.push(splitRow(view, p, pr, f, dels[k] ?? null, adds[k] ?? null, `s${i}-${k}`));
  }
  return rows;
}
function splitRow(view, p, pr, f, left, right, key) {
  const cell = (l, side) => {
    if (!l) return div().flex_1().min_w(0).bg(O.fg + "05");
    const kind = l.kind === "ctx" ? "ctx" : side === "LEFT" ? "del" : "add";
    const n = side === "LEFT" ? l.o : l.n;
    const bg = kind === "add" ? ADD + "1f" : kind === "del" ? DEL + "1f" : "#00000000";
    return h_flex().id(`dc-${key}-${side}`).flex_1().min_w(0).min_h(20).items_start().bg(bg).cursor_pointer().hover((st) => st.bg(kind === "ctx" ? NEUTRAL[800] : bg))
      .on_click((_e, cx) => { const here = lineIs(view, f, n, side); view.prLine = here ? null : { path: f.path, line: n, side }; view.prLineMode = view.prLineMode ?? "ask"; cx.notify(); })
      .child(div().w(40).flex_none().text_right().pr(6).font_family(MONO).text_size(T.xs).text_color(O.passive).child(String(n ?? "")))
      .child(div().flex_1().min_w(0).font_family(MONO).text_size(T.sm).text_color(O.fg).child(l.text || " "));
  };
  const lHere = left && lineIs(view, f, left.o, "LEFT"), rHere = right && lineIs(view, f, right.n, "RIGHT");
  return v_flex().id(`dsr-${key}`)
    .child(h_flex().w_full().child(cell(left, "LEFT")).child(div().w(1).flex_none().bg(O.border)).child(cell(right, "RIGHT")))
    .when(Boolean(lHere || rHere), (el) => el.child(lineActions(view, p, pr, f, lHere ? left.o : right.n, lHere ? "LEFT" : "RIGHT", key)));
}
const lineIs = (view, f, line, side) => Boolean(view.prLine && view.prLine.path === f.path && view.prLine.line === line && view.prLine.side === side);

function diffLine(view, p, pr, f, l, key) {
  if (l.kind === "hunk") return div().id(`dl-${key}`).px(12).py(3).bg("#3b82f61a").font_family(MONO).text_size(T.xs).text_color(O.mutedFg).child(l.text);
  const line = l.kind === "del" ? l.o : l.n, side = l.kind === "del" ? "LEFT" : "RIGHT";
  const here = lineIs(view, f, line, side);
  const bg = l.kind === "add" ? ADD + "1f" : l.kind === "del" ? DEL + "1f" : "#00000000";
  const asked = view.prAsks?.[`${p.id}|${f.path}|${side}|${line}`];
  return v_flex().id(`dl-${key}`)
    .child(h_flex().min_h(20).items_start().bg(here ? BLUE + "26" : bg).cursor_pointer().hover((st) => st.bg(l.kind === "ctx" ? NEUTRAL[800] : bg))
      .on_click((_e, cx) => { view.prLine = here ? null : { path: f.path, line, side }; view.prLineMode = view.prLineMode ?? "ask"; cx.notify(); })
      .child(div().w(44).flex_none().text_right().pr(6).font_family(MONO).text_size(T.xs).text_color(O.passive).child(l.kind === "add" ? "" : String(l.o ?? "")))
      .child(div().w(44).flex_none().text_right().pr(6).font_family(MONO).text_size(T.xs).text_color(O.passive).child(l.kind === "del" ? "" : String(l.n ?? "")))
      .child(div().w(16).flex_none().font_family(MONO).text_size(T.sm).text_color(l.kind === "add" ? ADD : l.kind === "del" ? DEL : O.passive).child(l.kind === "add" ? "+" : l.kind === "del" ? "−" : ""))
      .child(div().flex_1().min_w(0).font_family(MONO).text_size(T.sm).text_color(O.fg).child(l.text || " "))
      .when(Boolean(asked) && !here, (el) => el.child(div().flex_none().px(6).text_size(T.xs).text_color(BLUE).child("asked"))))
    .when(here, (el) => el.child(lineActions(view, p, pr, f, line, side, key)));
}

// A clicked line's actions: Ask Claude (answered here), Ask the builder (sent to its chat, which opens),
// or Comment (posted on GitHub).
function lineActions(view, p, pr, f, line, side, key) {
  const mode = view.prLineMode ?? "ask";
  const askKey = `${p.id}|${f.path}|${side}|${line}`;
  const asked = view.prAsks?.[askKey];
  const busy = view.prBusy;
  const ticket = ticketOf(pr, p.data);
  const live = ((shared("pipeline.side") ?? {}).agents ?? []).filter((a) => a.ticket === ticket);
  const builder = live.find((a) => a.role === "builder") ?? live[0];
  const tab = (k, label, color) => h_flex().id(`dla-${k}-${key}`).h(26).px(10).items_center().rounded_full().cursor_pointer().text_size(T.xs).font_semibold()
    .when(mode === k, (el) => el.bg(color + "26").text_color(color)).when(mode !== k, (el) => el.text_color(O.mutedFg).hover((st) => st.bg(O.hover)))
    .on_click((_e, cx) => { view.prLineMode = k; cx.notify(); }).child(label);
  const send = (cx) => {
    const text = (view.prLineBody?.value?.() ?? "").trim();
    if (!text) return;
    const where = `${f.path}:${line}${side === "LEFT" ? " (old side)" : ""}`;
    if (mode === "comment") return prAct(view, cx, "line", { body: text, path: f.path, line, side });
    if (mode === "builder") {
      const msg = `About ${where} in your PR ${pr.url}: ${text}`;
      if (builder?.addr) exec(`${DESK.replace(/desk$/, "hsend")}`, [builder.addr, msg]).catch(() => {});
      setShared("pipeline.chatTicket", { id: ticket, role: "builder", at: Date.now() });
      view.prLineBody?.set_value?.(""); view.prLine = null; cx.notify();
      return;
    }
    view.prAsks ??= {};
    view.prAsks[askKey] = { q: text, busy: true };
    view.prLineBody?.set_value?.("");
    cx.spawn(async (cx) => {
      const r = await exec(ASK_BIN, [pr.url, f.path, String(line), side, text], { timeout: 260000 }).catch((e) => ({ code: 1, stderr: String(e) }));
      view.prAsks[askKey] = r.code === 0 ? { q: text, a: r.stdout.trim() } : { q: text, error: (r.stderr || "Claude couldn't answer").trim().split("\n").pop() };
      cx.notify();
    });
    cx.notify();
  };
  const color = mode === "ask" ? BLUE : mode === "builder" ? O.working : O.fg;
  return v_flex().id(`dla-${key}`).gap(8).p(10).ml(side === "LEFT" ? 8 : 60).mr(12).my(6).rounded(R.md).bg(NEUTRAL[800]).border(1).border_color(color + "55")
    .child(h_flex().gap(4).items_center()
      .child(tab("ask", "Ask Claude", BLUE))
      .when(Boolean(ticket), (el) => el.child(tab("builder", builder?.who ? `Ask ${builder.who}` : "Ask the builder", O.working)))
      .child(tab("comment", "Comment", O.fg))
      .child(div().flex_1())
      .child(div().font_family(MONO).text_size(T.xs).text_color(O.passive).child(`${baseName(f.path)}:${line}`)))
    .when(mode === "ask" && Boolean(asked), (el) => el.child(v_flex().gap(6).p(10).rounded(R.md).bg(BLUE + "14").border(1).border_color(BLUE + "33")
      .child(div().text_size(T.xs).font_semibold().text_color(BLUE).child(asked.q))
      .when(Boolean(asked.busy), (e2) => e2.child(v_flex().gap(6).child(div().w("80%").h(10).rounded(R.sm).bg(BLUE + "26")).child(div().w("60%").h(10).rounded(R.sm).bg(BLUE + "26"))))
      .when(Boolean(asked.error), (e2) => e2.child(div().text_size(T.sm).text_color(O.failed).child(asked.error)))
      .when(Boolean(asked.a), (e2) => e2.child(markdown(asked.a, `ask-${key}`)))))
    .when(mode === "builder" && !builder, (el) => el.child(div().text_size(T.xs).text_color(O.mutedFg).child("Its builder isn't running: this opens its chat and you can ask there.")))
    .child(div().child(Textarea.new(view.prLineBody).w_full().text_size(T.sm).text_color(O.fg)))
    .child(h_flex().gap(6).child(div().flex_1())
      .child(ui.button(`dlc-x-${key}`, "Close", { variant: "ghost", size: "xs", onClick: (cx) => { view.prLine = null; cx.notify(); } }))
      .child(ui.button(`dlc-s-${key}`, mode === "comment" ? (busy === "line" ? "Posting…" : "Comment on GitHub") : mode === "builder" ? "Send to the builder" : asked?.busy ? "Asking…" : "Ask",
        { variant: "default", size: "xs", onClick: (mode === "comment" && busy) || asked?.busy ? null : send })));
}

// ── The PRs page, after Linear's Reviews ─────────────────────────────────────────────────────────
// One frame: the list on the left (Created / To review, each grouped Ready to merge, Open, Merged,
// Closed; `desk prs`), the PR on the right (a header bar, Overview with its properties and
// description, Diff). Merging and reviewing go through gh (Approve through desk, for Slack's ✅).
const GREEN = "#22c55e", PURPLE = "#a78bfa", GREY = "#8a8f98", INDIGO = "#5e6ad2";
const GROUP_LOOK = { ready: ["Ready to merge", GREEN], open: ["Open", GREEN], merged: ["Merged", PURPLE], closed: ["Closed", GREY] };
const ICON = (p) => `mods/${p}.svg`;
const TICKET_RE = /\b([a-z]{2,6}-\d{2,5})\b/i;
const ticketOf = (pr, d) => (TICKET_RE.exec(pr?.title ?? "") ?? TICKET_RE.exec(pr?.head ?? d?.headRefName ?? "") ?? [])[1]?.toUpperCase() ?? null;

// Linear's ages: minutes, hours, days, then weeks and months.
function age(iso) {
  if (!iso) return "";
  const m = Math.floor((Date.now() - Date.parse(iso)) / 60000);
  if (m < 60) return `${Math.max(1, m)}m`;
  const h = Math.floor(m / 60), d = Math.floor(h / 24);
  return h < 24 ? `${h}h` : d < 14 ? `${d}d` : d < 60 ? `${Math.floor(d / 7)}w` : `${Math.floor(d / 30)}mo`;
}

// The lists, from `desk prs` (cached 90 s there); kept fresh every 2 minutes while the page shows.
export function loadBoard(view, cx, fresh = false, drawing = false) {
  if (view.prBoardBusy) return;
  if (!fresh && Date.now() - (view.prBoardAt ?? 0) < 120000) return;
  view.prBoardBusy = true;
  view.prBoardAt = Date.now();
  if (!drawing) cx.notify();
  cx.spawn(async (cx) => {
    const r = await exec(DESK, ["prs", ...(fresh ? ["--fresh"] : [])], { timeout: 120000 }).catch((e) => ({ code: 1, stderr: String(e) }));
    view.prBoardBusy = false;
    if (r.code === 0) { try { view.prBoard = JSON.parse(r.stdout); view.prBoardErr = view.prBoard.error ?? null; } catch (e) { view.prBoardErr = String(e); } }
    else view.prBoardErr = (r.stderr || "desk prs failed").trim().split("\n").pop();
    cx.notify();
  });
}

const prIcon = (group, size = 15) => svg(ICON(group === "closed" ? "pr-review/icons/pr-closed" : "pr-review/icons/pr")).size(size).flex_none()
  .text_color((GROUP_LOOK[group] ?? GROUP_LOOK.open)[1]);
const checkMark = (c, size = 14) => (c === "pass" ? svg(ICON("workspace-chrome/check")).size(size).flex_none().text_color(GREEN)
  : c === "fail" ? svg(ICON("workspace-chrome/x")).size(size).flex_none().text_color(O.failed)
  : c === "warn" ? svg(ICON("workspace-chrome/check")).size(size).flex_none().text_color(O.needs)
  : c === "pending" ? svg(ICON("workspace-chrome/clock")).size(size).flex_none().text_color(O.validating) : null);

// A PR's checks in the list: the mark in a faded circle of its colour, always the same size, so the
// rows' marks line up (an empty slot of that size when there are none).
const CHECK_TONE = { pass: GREEN, fail: O.failed, warn: O.needs, pending: O.validating };
const checkBadge = (c) => {
  const mark = checkMark(c, 11);
  return div().size(20).flex_none().rounded_full().flex().items_center().justify_center()
    .when(Boolean(mark), (el) => el.bg(CHECK_TONE[c] + "26").child(mark));
};

function listPane(view, lists, tab, sel) {
  // The search narrows both lists (title, repo, number, branch).
  const words = (view.prQ?.value?.() ?? "").trim().toLowerCase().split(/\s+/).filter(Boolean);
  const hit = (r) => words.every((w) => `${r.title ?? ""} ${r.repo ?? ""} ${r.number ?? ""} ${r.head ?? ""}`.toLowerCase().includes(w));
  const rows = (lists[tab] ?? []).filter(hit);
  view.prFold ??= { merged: true, closed: true };
  const live = (l) => l.filter((r) => (r.group === "ready" || r.group === "open") && hit(r)).length;
  const kids = [];
  for (const g of ["ready", "open", "merged", "closed"]) {
    const list = rows.filter((r) => r.group === g);
    if (!list.length) continue;
    const shut = Boolean(view.prFold[g]) && !words.length;
    kids.push(navHeading(`prg-${g}`, GROUP_LOOK[g][0], list.length, { shut, onToggle: () => { view.prFold[g] = !shut; } }));
    if (shut) continue;
    for (const r of list) {
      const on = r.id === sel;
      // In a side panel (the list alone): the PR opens in the right panel, beside you, not on the page.
      const pick = () => {
        if (view.prListFull) return setShared("pipeline.sideOp", { op: "open", side: "right", view: { kind: "pr", url: r.url, repo: r.repo, number: r.number, title: r.title }, at: Date.now() });
        setShared("pipeline.prSel", r.id); view.prTab = "overview";
      };
      kids.push(navRow(`prr-${r.id}`, { on, lead: prIcon(r.group), go: pick })
        .on_hover((h) => { if (h) prefetchPr(view, r); })
        .on_click((_e, cx) => { pick(); cx.notify(); })
        .child(navTitle(r.title, { on }))
        // Waiting on your review: a dot, as the nav marks what needs you.
        .when(Boolean(r.needsMe) && r.group !== "merged" && r.group !== "closed", (el) => el.child(ui.dot(O.needs, 7)))
        .when(r.group === "ready" || r.group === "open", (el) => el.child(checkBadge(r.checks)))
        // The time in a fixed, right-aligned slot, so "52m" and "1h" leave the marks in one column.
        .child(navMeta(age(r.at)).w(28).text_right()));
    }
  }
  return v_flex().id("prs-list").when(!view.prListFull, (el) => el.w(400).flex_none()).when(Boolean(view.prListFull), (el) => el.w_full()).h_full().min_h(0)
    .child(navTop(navSearch("prs-search", view.prQ, { title: "Reviews", action: navAction("prs-refresh", "pr-review/icons/refresh", "Refresh", (cx) => loadBoard(view, cx, true), { busy: view.prBoardBusy }) }),
      navTabs("prs-tabs", [["created", "Created", { count: live(lists.created ?? []) }], ["review", "To review", { count: live(lists.review ?? []) }]],
        tab, (k, cx) => { view.prList = k; cx.notify(); })))
    .child(navList("prs-rows")
      .when(Boolean(view.prBoardErr), (el) => el.child(navNote(`Couldn't load PRs: ${view.prBoardErr}`, { error: true })))
      .when(!view.prBoard && !view.prBoardErr, (el) => el.child(navNote("Loading PRs…")))
      .when(Boolean(view.prBoard) && !rows.length, (el) => el.child(navNote(words.length ? "No PR matches." : tab === "created" ? "You haven't opened any PRs lately." : "Nothing to review.")))
      .children(kids));
}

// Merge (squash), two clicks: the first asks.
function mergePr(view, cx, pr) {
  if (view.prMergeAsk !== pr.id) { view.prMergeAsk = pr.id; view.prMergeT = cx.timer.after(4000, (cx) => { view.prMergeAsk = null; cx.notify(); }); cx.notify(); return; }
  view.prMergeAsk = null;
  view.prBusy = "merge";
  view.prError = null;
  cx.notify();
  cx.spawn(async (cx) => {
    const r = await exec(GH, ["pr", "merge", pr.url, "--squash"], { timeout: 120000 });
    view.prBusy = null;
    if (r.code !== 0) view.prError = (r.stderr || r.stdout || "merge failed").trim().split("\n").pop();
    else { loadBoard(view, cx, true); loadPr(view, { ...pr, id: pr.id }, cx); }
    cx.notify();
  });
}

const prop = (label, value, right = null) => h_flex().min_h(36).gap(16).items_center()
  .child(div().w(130).flex_none().text_size(T.sm).text_color(O.mutedFg).child(label))
  .child(div().flex_1().min_w(0).child(value))
  .when(Boolean(right), (el) => el.child(right));
const inline = (...kids) => h_flex().gap(8).items_center().min_w(0).text_size(T.sm).text_color(O.fg).children(kids.filter(Boolean));

// ── The PR view (one PR: the Reviews page's right card, a project's PRs page, a right-panel tab) ──────
// One header (state, title, where, size; TLDR, GitHub, the review menu or Merge) over tabs (Overview,
// Diff, Checks). The Overview is two columns like the ticket page: what's blocking the merge (each
// with the button that fixes it), the TLDR, the description and activity; details in a sidebar.
const CHECK_BAD = ["FAILURE", "ERROR", "TIMED_OUT", "CANCELLED", "ACTION_REQUIRED", "STARTUP_FAILURE"];
const checkState = (x) => x.conclusion || x.state || x.status;
const checkKind = (x) => (CHECK_BAD.includes(checkState(x)) ? "fail"
  : ["PENDING", "IN_PROGRESS", "QUEUED", "EXPECTED", "WAITING", "REQUESTED"].includes(checkState(x)) || (!x.conclusion && x.status && x.status !== "COMPLETED") ? "run"
  : ["SKIPPED", "NEUTRAL", "STALE"].includes(checkState(x)) ? "skip" : "pass");
const checkName = (x) => x.name ?? x.context ?? "check";
// GitHub Actions run ids behind failing checks (for Re-run failed).
const runIdsOf = (runs) => [...new Set(runs.map((x) => /\/actions\/runs\/(\d+)/.exec(x.detailsUrl ?? x.targetUrl ?? "")?.[1]).filter(Boolean))];
const repoOf = (url) => /github\.com\/([^/]+\/[^/]+)\/pull/.exec(url ?? "")?.[1] ?? "";

// A gh action from the merge box (re-run, update branch, ready for review), then a reload.
function prDo(view, cx, pr, kind, args) {
  view.prBusy = kind; view.prError = null; cx.notify();
  cx.spawn(async (cx) => {
    let bad = null;
    for (const a of args) {
      const r = await exec(GH, a, { timeout: 120000 }).catch((e) => ({ code: 1, stderr: String(e) }));
      if (r.code !== 0) { bad = (r.stderr || r.stdout || `${kind} failed`).trim().split("\n").pop(); break; }
    }
    view.prBusy = null;
    view.prError = bad;
    view.prDone = bad ? null : { kind, at: Date.now() };
    loadPr(view, pr, cx);
    cx.notify();
  });
}

function detailPane(view, cx, pr, mine) {
  if (!pr) return v_flex().flex_1().h_full().items_center().justify_center().text_size(T.base).text_color(O.passive).child("Pick a PR on the left.");
  if (view.pr?.id !== prKey(pr) && cx) loadPr(view, pr, cx, true);
  const p = view.pr?.id === prKey(pr) ? view.pr : { loading: true };
  const d = p.data;
  const group = d ? (d.state === "MERGED" ? "merged" : d.state === "CLOSED" ? "closed" : pr.group) : pr.group;
  const tab = ["files", "checks"].includes(view.prTab) ? view.prTab : "overview";
  const ticket = ticketOf(pr, d);
  const open = group === "ready" || group === "open" || d?.state === "OPEN";
  const busy = view.prBusy;
  const add = d?.additions ?? pr.add, del = d?.deletions ?? pr.del;
  const runs = d?.statusCheckRollup ?? [];
  const failing = runs.filter((x) => checkKind(x) === "fail"), running = runs.filter((x) => checkKind(x) === "run");
  const wide = (view.prW ?? 900) >= 820;

  // State: the pill at the start of the header.
  const [stLabel, stColor] = group === "merged" ? ["Merged", PURPLE] : group === "closed" ? ["Closed", GREY] : d?.isDraft ? ["Draft", GREY] : ["Open", GREEN];
  const statePill = h_flex().flex_none().h(24).px(9).gap(5).items_center().rounded_full().bg(stColor + "26")
    .child(prIcon(group === "merged" ? "merged" : group === "closed" ? "closed" : "open", 13).text_color(stColor))
    .child(div().text_size(T.xs).font_semibold().text_color(stColor).child(stLabel));

  // The review menu (someone else's open PR) or Merge (yours, when nothing blocks it).
  const mergeable = open && !d?.isDraft && ["CLEAN", "UNSTABLE", "HAS_HOOKS"].includes(d?.mergeStateStatus);
  const revTrigger = h_flex().id("pr-rev").h(28).px(12).gap(6).flex_none().items_center().rounded_full().cursor_pointer()
      .bg(O.fg).text_size(T.sm).font_semibold().text_color(NEUTRAL[950]).hover((st) => st.opacity(0.9))
      .on_click((_e, cx) => { view.prRevMenu = !view.prRevMenu; cx.notify(); })
      .child(busy === "approve" ? "Approving…" : "Review").child(svg(ICON("workspace-chrome/chevron-down")).size(12).text_color(NEUTRAL[950]));
  const reviewMenu = open && !mine && (!view.prRevMenu ? revTrigger : Popup.new("pr-rev-pop", revTrigger).anchor("top_right")
    .when(true, (el) => el.content(v_flex().id("pr-rev-menu").mt(6).w(220).p(6).gap(2).rounded(R.card).bg(O.card).border(1).border_color(O.cardEdge).shadow_lg()
      .on_mouse_down_out((_e, cx) => { view.prRevMenu = false; cx.notify(); })
      .children([["approve", "Approve", "workspace-chrome/check", GREEN], ["changes", "Request changes…", "workspace-chrome/x", O.failed], ["comment", "Comment…", "pr-review/icons/status-review", O.mutedFg]]
        .map(([k, l, ic, col]) => h_flex().id(`pr-rev-${k}`).h(34).px(8).gap(10).items_center().rounded(R.md).cursor_pointer().hover((st) => st.bg(O.hover))
          .on_click((_e, cx) => {
            view.prRevMenu = false;
            // Approve goes at once (with whatever's in the box); the others open the box to write in.
            if (k === "approve") prAct(view, cx, "approve"); else { view.prReview = k; view.prTab = "overview"; }
            cx.notify();
          })
          .child(svg(ICON(ic)).size(14).text_color(col)).child(div().text_size(T.sm).text_color(O.fg).child(l)))))));
  const mergeBtn = open && mine && h_flex().id("pr-merge").h(28).px(12).gap(6).flex_none().items_center().rounded_full()
    .when(mergeable, (el) => el.cursor_pointer().bg(INDIGO).hover((st) => st.bg("#6e79e0")).on_click((_e, cx) => { if (!busy) mergePr(view, cx, pr); }))
    .when(!mergeable, (el) => el.bg(O.fg + "14").tooltip("Not mergeable yet: see Merge status"))
    .child(prIcon("merged", 13).text_color(mergeable ? "#ffffff" : O.passive))
    .child(div().text_size(T.sm).font_semibold().text_color(mergeable ? "#ffffff" : O.passive)
      .child(busy === "merge" ? "Merging…" : view.prMergeAsk === pr.id ? "Confirm merge" : "Squash & merge"));

  const header = v_flex().flex_none().border_b(1).border_color(O.border)
    .child(h_flex().h(52).px(16).gap(10).items_center()
      .child(statePill)
      .when(Boolean(ticket), (el) => el.child(h_flex().id("pr-tk").flex_none().h(24).px(8).items_center().rounded(R.md).cursor_pointer()
        .bg(O.fg + "0d").hover((st) => st.bg(O.fg + "1a")).font_family(MONO).text_size(T.xs).text_color(O.mutedFg)
        .on_click(() => setShared("pipeline.openTicket", { id: ticket })).child(ticket)))
      .child(div().flex_1().min_w(0).truncate().text_size(T.md).font_semibold().text_color(O.fg).child(d?.title ?? pr.title ?? ""))
      .when(wide, (el) => el.child(div().flex_none().font_family(MONO).text_size(T.xs).text_color(O.passive).child(`${String(pr.repo ?? repoOf(pr.url)).split("/").pop()}#${pr.number ?? d?.number ?? ""}`)))
      .when(add != null && wide, (el) => el.child(h_flex().flex_none().gap(5).font_family(MONO).text_size(T.xs)
        .child(div().text_color(GREEN).child(`+${add}`)).child(div().text_color(O.failed).child(`−${del}`))))
      .child(tldrButton(view, pr))
      .when(Boolean(ticket), (el) => el.child(botButton(ticket)))
      .child(linkMenu(view, pr, ticket))
      .child(ui.button("pr-gh", "GitHub", { variant: "ghost", size: "xs", onClick: () => exec("open", [pr.url]) }))
      .when(Boolean(reviewMenu), (el) => el.child(reviewMenu))
      .when(Boolean(mergeBtn), (el) => el.child(mergeBtn)))
    .child(h_flex().h(40).px(12).gap(4).items_center()
      .children([["overview", "Overview", null], ["files", "Diff", d ? `${d.changedFiles} files` : null],
        ["checks", "Checks", !runs.length ? null : failing.length ? `${failing.length} failing` : running.length ? `${running.length} running` : "passing"]].map(([k, l, n]) =>
        ui.pageKb(`prdt-${k}`, (cx) => { view.prTab = k; cx.notify(); }, h_flex().id(`prdt-${k}`).h(30).px(12).gap(6).items_center().rounded_full().cursor_pointer().text_size(T.sm).font_medium()
          .when(tab === k, (el) => el.bg(O.fg + "14").text_color(O.fg)).when(tab !== k, (el) => el.text_color(O.mutedFg).hover((st) => st.bg(O.hover)))
          .on_click((_e, cx) => { view.prTab = k; cx.notify(); })
          .child(l)
          .when(Boolean(n), (el) => el.child(div().text_size(T.xs).text_color(k === "checks" && failing.length ? O.failed : k === "checks" && running.length ? O.validating : O.passive).child(n))))))
      .child(div().flex_1())
      .when(Boolean(view.prError), (el) => el.child(div().max_w(320).truncate().text_size(T.xs).text_color(O.failed).child(view.prError))));

  const body = p.loading ? prSkeleton()
    : p.error ? div().p(24).text_size(T.sm).text_color(O.failed).child(p.error)
    : tab === "files" ? (p.files == null ? div().p(24).text_size(T.sm).text_color(O.passive).child("Loading the diff…") : filesView(view, p, pr, wide))
    : tab === "checks" ? checksView(view, cx, pr, d)
    : overview(view, cx, pr, d, group, ticket, mine, wide);

  return v_flex().flex_1().min_w(0).h_full().min_h(0)
    .on_size_change((size, cx) => { if (Math.abs((view.prW ?? 0) - size.width) > 20) { view.prW = size.width; cx.notify(); } })
    .child(header)
    // (The Diff has its own scrolling columns: the files and the file.)
    .child(tab === "files" && !p.loading && !p.error && p.files ? v_flex().flex_1().min_h(0).child(body)
      : v_flex().id("pr-scroll").flex_1().min_h(0).overflow_y_scrollbar().child(body));
}

// Talk to the bot that did the ticket (its builder): its chat opens in the right panel. Named and with
// its face when it's running.
function botButton(ticket) {
  const live = ((shared("pipeline.side") ?? {}).agents ?? []).filter((a) => a.ticket === ticket);
  const b = live.find((a) => a.role === "builder") ?? live[0];
  return h_flex().id("pr-bot").h(28).px(10).gap(6).flex_none().items_center().rounded_full().cursor_pointer()
    .border(1).border_color(O.border).hover((st) => st.bg(O.fg + "10")).tooltip(`Chat with the bot that built ${ticket}`)
    .on_click(() => setShared("pipeline.chatTicket", { id: ticket, role: "builder", at: Date.now() }))
    .child(svg(ICON("pipeline-board/icons/chat")).size(13).text_color(O.mutedFg))
    .child(div().text_size(T.sm).text_color(O.fg).child(b?.who ? `Ask ${b.who}` : "Ask the builder"))
    .when(Boolean(b && b.status === "working"), (el) => el.child(div().size(6).rounded_full().bg(O.working)));
}

// The link button: a dropdown to copy the PR's link or its ticket's (Linear) link.
function linkMenu(view, pr, ticket) {
  const tkUrl = ticket && ((view.cards?.() ?? []).find((c) => c.id === ticket)?.url ?? `https://linear.app/chalkboard/issue/${ticket}`);
  const copied = view.prCopied && Date.now() - view.prCopied.at < 1500 ? view.prCopied.what : null;
  const item = (id, icon, label, url) => h_flex().id(id).h(34).px(8).gap(10).items_center().rounded(R.md).cursor_pointer().hover((st) => st.bg(O.hover))
    .on_click((_e, cx) => {
      cx.write_to_clipboard(url);
      view.prCopied = { what: id, at: Date.now() }; view.prLinkMenu = false;
      cx.timer.after(1600, (cx) => cx.notify());
      cx.notify();
    })
    .child(svg(ICON(icon)).size(14).flex_none().text_color(O.mutedFg))
    .child(v_flex().flex_1().min_w(0).child(div().text_size(T.sm).text_color(O.fg).child(label))
      .child(div().truncate().font_family(MONO).text_size(T.xs).text_color(O.passive).child(url.replace(/^https:\/\//, ""))));
  const trigger = h_flex().id("pr-link").size(28).flex_none().items_center().justify_center().rounded_full().cursor_pointer()
    .bg(copied ? GREEN + "26" : "#00000000").hover((st) => st.bg(O.fg + "14")).tooltip(copied ? "Copied" : "Copy a link")
    .on_click((_e, cx) => { view.prLinkMenu = !view.prLinkMenu; cx.notify(); })
    .child(svg(ICON(copied ? "workspace-chrome/check" : "pipeline-board/icons/link")).size(14).text_color(copied ? GREEN : O.fg + "b3"));
  if (!view.prLinkMenu) return trigger;
  return Popup.new("pr-link-pop", trigger).anchor("top_right")
    .content(v_flex().id("pr-link-menu").mt(6).w(300).p(6).gap(2).rounded(R.card).bg(O.card).border(1).border_color(O.cardEdge).shadow_lg()
      .on_mouse_down_out((_e, cx) => { view.prLinkMenu = false; cx.notify(); })
      .child(item("cp-pr", "pr-review/icons/pr", "Copy PR link", pr.url))
      .when(Boolean(tkUrl), (el) => el.child(item("cp-tk", "pr-review/icons/linear", `Copy ticket link · ${ticket}`, tkUrl))));
}

// What's between this PR and merged: checks, reviews, the branch, draft. Each row its state and the
// button that fixes it.
function mergeBox(view, cx, pr, d, mine) {
  const runs = d.statusCheckRollup ?? [];
  const fail = runs.filter((x) => checkKind(x) === "fail"), run = runs.filter((x) => checkKind(x) === "run");
  const busy = view.prBusy;
  const mark = (kind) => kind === "ok" ? svg(ICON("workspace-chrome/check")).size(15).text_color(GREEN)
    : kind === "bad" ? svg(ICON("workspace-chrome/x")).size(15).text_color(O.failed)
    : kind === "wait" ? svg(ICON("workspace-chrome/clock")).size(15).text_color(O.validating)
    : div().size(15).flex().items_center().justify_center().child(div().size(8).rounded_full().border(2).border_color(O.needs));
  const row = (id, kind, text, sub, action) => h_flex().id(id).min_h(44).px(14).py(8).gap(12).items_center().border_t(1).border_color(O.border)
    .child(div().w(18).flex_none().flex().items_center().justify_center().child(mark(kind)))
    .child(v_flex().flex_1().min_w(0).gap(2)
      .child(div().text_size(T.sm).font_medium().text_color(O.fg).child(text))
      .when(Boolean(sub), (el) => el.child(div().truncate().text_size(T.xs).text_color(O.mutedFg).child(sub))))
    .when(Boolean(action), (el) => el.child(action));
  const btn = (id, label, kind, onClick) => ui.button(id, busy === kind ? "Working…" : label, { variant: "outline", size: "xs", onClick: busy ? null : onClick });
  const repo = repoOf(pr.url);
  const rows = [];
  // Draft.
  if (d.isDraft) rows.push(row("mb-draft", "warn", "Draft", "Not ready for review yet", mine && btn("mb-ready", "Ready for review", "ready", (cx) => prDo(view, cx, pr, "ready", [["pr", "ready", pr.url]]))));
  // Checks.
  if (!runs.length) rows.push(row("mb-checks", "ok", "No checks", null, null));
  else if (fail.length) rows.push(row("mb-checks", "bad", `${fail.length} check${fail.length === 1 ? "" : "s"} failing`, fail.map(checkName).join(", "),
    h_flex().gap(6)
      .child(ui.button("mb-see", "See", { variant: "ghost", size: "xs", onClick: (cx) => { view.prTab = "checks"; cx.notify(); } }))
      .when(runIdsOf(fail).length > 0, (el) => el.child(btn("mb-rerun", "Re-run failed", "rerun", (cx) => prDo(view, cx, pr, "rerun", runIdsOf(fail).map((id) => ["run", "rerun", id, "--failed", "-R", repo])))))));
  else if (run.length) rows.push(row("mb-checks", "wait", `${run.length} check${run.length === 1 ? "" : "s"} running`, `${runs.length - run.length} done`, null));
  else rows.push(row("mb-checks", "ok", "All checks passed", `${runs.filter((x) => checkKind(x) === "pass").length} passed`, null));
  // Reviews.
  const by = (st) => (d.latestReviews ?? []).filter((r) => r.state === st).map((r) => r.author?.login).filter(Boolean);
  const asked = (d.reviewRequests ?? []).map((r) => r.login ?? r.name ?? r.slug).filter(Boolean);
  if (d.reviewDecision === "APPROVED") rows.push(row("mb-rev", "ok", "Approved", by("APPROVED").length ? `by ${by("APPROVED").join(", ")}` : null, null));
  else if (d.reviewDecision === "CHANGES_REQUESTED") rows.push(row("mb-rev", "bad", "Changes requested", by("CHANGES_REQUESTED").length ? `by ${by("CHANGES_REQUESTED").join(", ")}` : null, null));
  else rows.push(row("mb-rev", "warn", d.reviewDecision === "REVIEW_REQUIRED" ? "Review required" : "No reviews yet", asked.length ? `Asked: ${asked.join(", ")}` : null,
    !mine && ui.button("mb-review", "Review", { variant: "outline", size: "xs", onClick: (cx) => { view.prReview = "comment"; cx.notify(); } })));
  // The branch.
  const ms = d.mergeStateStatus;
  if (ms === "DIRTY") rows.push(row("mb-branch", "bad", "Conflicts with " + d.baseRefName, "Resolve them on GitHub or in the branch", ui.button("mb-gh", "Open on GitHub", { variant: "outline", size: "xs", onClick: () => exec("open", [pr.url]) })));
  else if (ms === "BEHIND") rows.push(row("mb-branch", "warn", `Behind ${d.baseRefName}`, "Update it to merge", btn("mb-update", "Update branch", "update", (cx) => prDo(view, cx, pr, "update", [["pr", "update-branch", pr.url]]))));
  else if (ms === "BLOCKED") rows.push(row("mb-branch", "warn", "Blocked", "Branch rules aren't met yet (reviews or checks)", null));
  else rows.push(row("mb-branch", "ok", "No conflicts", `${d.headRefName} → ${d.baseRefName}`, null));
  const clear = ["CLEAN", "UNSTABLE", "HAS_HOOKS"].includes(ms) && !d.isDraft;
  return v_flex().id("pr-merge-box").w_full().rounded(R.lg).border(1).border_color(clear ? GREEN + "66" : O.cardEdge).bg(clear ? GREEN + "0d" : NEUTRAL[900]).overflow_hidden()
    .child(h_flex().h(40).px(14).gap(8).items_center()
      .child(div().text_size(T.sm).font_semibold().text_color(clear ? GREEN : O.fg).child(clear ? "Ready to merge" : "Merge status"))
      .child(div().flex_1())
      .when(Boolean(view.prDone) && Date.now() - view.prDone.at < 8000, (el) => el.child(div().text_size(T.xs).text_color(GREEN)
        .child({ rerun: "Re-running…", update: "Branch updated", ready: "Marked ready" }[view.prDone.kind] ?? "Done"))))
    .children(rows)
    .when(clear && mine, (el) => el.child(h_flex().px(14).py(10).border_t(1).border_color(O.border).child(div().flex_1())
      .child(h_flex().id("mb-merge").h(30).px(14).gap(6).items_center().rounded_full().cursor_pointer().bg(INDIGO).hover((st) => st.bg("#6e79e0"))
        .on_click((_e, cx) => { if (!busy) mergePr(view, cx, pr); })
        .child(prIcon("merged", 13).text_color("#ffffff"))
        .child(div().text_size(T.sm).font_semibold().text_color("#ffffff").child(busy === "merge" ? "Merging…" : view.prMergeAsk === pr.id ? "Confirm squash & merge" : "Squash & merge")))));
}

// The review box: Request changes or Comment (opened from the Review menu), or a note with Approve.
function reviewBox(view, pr) {
  const kind = view.prReview, busy = view.prBusy;
  const label = kind === "changes" ? "Request changes" : "Comment";
  return v_flex().id("pr-review-box").w_full().gap(8).p(12).rounded(R.lg).bg(O.fg + "08").border(1).border_color(kind === "changes" ? O.failed + "66" : O.border)
    .child(h_flex().gap(8).items_center()
      .child(div().text_size(T.sm).font_semibold().text_color(kind === "changes" ? O.failed : O.fg).child(label))
      .child(div().flex_1())
      .child(ui.button("prr-x", "Cancel", { variant: "ghost", size: "xs", onClick: (cx) => { view.prReview = null; cx.notify(); } })))
    .child(div().child(Textarea.new(view.prBody).w_full().text_size(T.sm).text_color(O.fg)))
    .child(h_flex().gap(6).items_center().child(div().flex_1())
      .child(ui.button("prr-send", busy === kind ? "Sending…" : label, { variant: kind === "changes" ? "destructive" : "default", size: "xs",
        onClick: busy ? null : (cx) => { prAct(view, cx, kind); view.prReview = null; } })));
}

// A failed check's log (GitHub Actions: the failed steps' output, its last 80 lines), shown under it.
function loadCheckLog(view, cx, pr, x) {
  const job = /\/job\/(\d+)/.exec(x.detailsUrl ?? "")?.[1];
  const key = job ?? checkName(x);
  view.prLogs ??= {};
  if (!job) { view.prLogs[key] = { error: "Not a GitHub Actions job: open it to see its log." }; return; }
  view.prLogs[key] = { busy: true };
  cx.spawn(async (cx) => {
    const r = await exec(GH, ["run", "view", "--job", job, "--log-failed", "-R", repoOf(pr.url)], { timeout: 60000 }).catch((e) => ({ code: 1, stderr: String(e) }));
    // Lines are "job<TAB>step<TAB>time text": keep the step's name once, then the text.
    const lines = (r.stdout ?? "").split("\n").map((l) => l.split("\t")).filter((c) => c.length >= 3)
      .map((c) => [c[1], c.slice(2).join("\t").replace(/^\S+Z\s?/, "").replace(/\x1b\[[0-9;]*m/g, "")]);
    view.prLogs[key] = r.code !== 0 ? { error: (r.stderr || "Couldn't read the log").trim().split("\n").pop() }
      : !lines.length ? { error: "No failed steps in its log (it may have been cancelled)." }
      : { step: lines[lines.length - 1][0], text: lines.slice(-80).map((l) => l[1]).join("\n") };
    cx.notify();
  });
}

// The Checks tab: failing, running, then passed (folded) and skipped. A failing one opens its log
// here (Enter or a click); the others open their page.
function checksView(view, cx, pr, d) {
  const runs = d?.statusCheckRollup ?? [];
  if (!runs.length) return div().p(24).text_size(T.sm).text_color(O.passive).child("No checks on this PR.");
  const groups = [["fail", "Failing", O.failed], ["run", "Running", O.validating], ["pass", "Passed", GREEN], ["skip", "Skipped", GREY]];
  view.prChecksShut ??= new Set(["pass", "skip"]);
  const repo = repoOf(pr.url);
  const kids = [];
  for (const [k, label, color] of groups) {
    const list = runs.filter((x) => checkKind(x) === k);
    if (!list.length) continue;
    const shut = view.prChecksShut.has(k);
    kids.push(h_flex().id(`pck-${k}`).h(36).px(12).gap(10).items_center().rounded(R.md).cursor_pointer().bg(color + "14").hover((st) => st.bg(color + "24"))
      .on_click((_e, cx) => { if (shut) view.prChecksShut.delete(k); else view.prChecksShut.add(k); cx.notify(); })
      .child(div().w(10).text_size(T.xs).text_color(O.mutedFg).child(shut ? "▸" : "▾"))
      .child(div().text_size(T.base).font_semibold().child(label))
      .child(div().font_family(MONO).text_size(T.sm).text_color(O.passive).child(String(list.length)))
      .child(div().flex_1())
      .when(k === "fail" && runIdsOf(list).length > 0, (el) => el.child(ui.button("pck-rerun", view.prBusy === "rerun" ? "Working…" : "Re-run failed", { variant: "outline", size: "xs",
        onClick: view.prBusy ? null : (cx) => prDo(view, cx, pr, "rerun", runIdsOf(list).map((id) => ["run", "rerun", id, "--failed", "-R", repo])) }))));
    if (shut) continue;
    list.forEach((x, i) => {
      const key = /\/job\/(\d+)/.exec(x.detailsUrl ?? "")?.[1] ?? checkName(x);
      const logOpen = k === "fail" && view.prLogOpen === key, log = view.prLogs?.[key];
      const go = (cx) => {
        if (k !== "fail") { const u = x.detailsUrl ?? x.targetUrl; if (u) exec("open", [u]); return; }
        view.prLogOpen = logOpen ? null : key;
        if (!logOpen && !log?.text) loadCheckLog(view, cx, pr, x);
        cx.notify();
      };
      kids.push(ui.pageKb(`pc-${k}-${i}`, go, h_flex().id(`pc-${k}-${i}`).h(40).pl(34).pr(12).gap(10).items_center().rounded(R.md).cursor_pointer()
        .when(logOpen, (el) => el.bg(O.fg + "0d")).hover((st) => st.bg(O.hover))
        .on_click((_e, cx) => go(cx))
        .child(checkMark(k === "fail" ? "fail" : k === "run" ? "pending" : k === "pass" ? "pass" : null) ?? div().size(14))
        .child(div().flex_1().min_w(0).truncate().text_size(T.sm).text_color(O.fg).child(checkName(x)))
        .when(Boolean(x.workflowName), (el) => el.child(div().flex_none().text_size(T.xs).text_color(O.passive).child(x.workflowName)))
        .when(k === "fail", (el) => el.child(div().flex_none().text_size(T.xs).text_color(O.mutedFg).child(logOpen ? "Hide log" : "Log")))
        .child(div().w(60).flex_none().text_right().text_size(T.xs).text_color(O.passive).child(x.completedAt ? age(x.completedAt) : ""))));
      if (logOpen) kids.push(v_flex().id(`pcl-${i}`).ml(34).mr(12).mb(8).rounded(R.md).bg(NEUTRAL[950]).border(1).border_color(O.failed + "40").overflow_hidden()
        .child(h_flex().h(32).px(10).gap(8).items_center().border_b(1).border_color(O.border)
          .child(div().flex_1().min_w(0).truncate().text_size(T.xs).text_color(O.mutedFg).child(log?.step ? `Failed in: ${log.step}` : "Log"))
          .child(ui.button(`pcl-open-${i}`, "Open on GitHub", { variant: "ghost", size: "xs", onClick: () => { const u = x.detailsUrl ?? x.targetUrl; if (u) exec("open", [u]); } })))
        .child(log?.busy ? div().p(12).text_size(T.xs).text_color(O.passive).child("Reading the log…")
          : log?.error ? div().p(12).text_size(T.sm).text_color(O.mutedFg).child(log.error)
          : div().id(`pcl-txt-${i}`).max_h(360).overflow_y_scrollbar().p(10).font_family(MONO).text_size(T.xs).line_height(1.5).text_color(O.fg + "d9")
            .children(String(log?.text ?? "").split("\n").map((l) => div().min_h(16).child(l || " ")))));
    });
  }
  return v_flex().w_full().px(14).py(12).gap(2).children(kids);
}

function overview(view, cx, pr, d, group, ticket, mine, wide) {
  if (!d) return div();
  const author = d.author?.login ?? pr.author;
  const avatar = pr.avatar ? image(pr.avatar).size(20).flex_none().rounded_full() : div().size(20).flex_none().rounded_full().bg(NEUTRAL[700]);
  const open = d.state === "OPEN";
  const tk = ticket && (shared("pipeline.paletteTickets") ?? []).find((x) => x.id === ticket);
  // Activity: reviews (with a word) and comments, oldest first.
  const REVIEW = { APPROVED: ["approved", GREEN], CHANGES_REQUESTED: ["requested changes", O.failed], COMMENTED: ["commented", O.passive] };
  const activity = [
    ...(d.reviews ?? []).filter((r) => r.body || r.state !== "COMMENTED").map((r, i) => ({ at: r.submittedAt, who: r.author?.login, text: r.body, tag: REVIEW[r.state] ?? [r.state?.toLowerCase(), O.passive], id: `rv-${i}` })),
    ...(d.comments ?? []).map((c, i) => ({ at: c.createdAt, who: c.author?.login, text: c.body, tag: ["commented", O.passive], id: `cm-${i}` })),
  ].sort((a, b) => String(a.at).localeCompare(String(b.at)));
  const section = (title, body) => v_flex().gap(10).child(div().text_size(T.sm).font_semibold().text_color(O.mutedFg).child(title)).child(body);

  const main = v_flex().flex_1().min_w(0).gap(22)
    .when(open, (el) => el.child(mergeBox(view, cx, pr, d, mine)))
    .when(Boolean(view.prReview) && open, (el) => el.child(reviewBox(view, pr)))
    .when(Boolean(view.prTldrOn), (el) => el.child(tldrCard(view, cx, pr)))
    .child(section("Description", markdown(d.body || "_No description._", `prd-${pr.id}`)))
    .when(activity.length > 0, (el) => el.child(section(`Activity · ${activity.length}`, v_flex().gap(14).children(activity.map((a) => v_flex().id(a.id).gap(4)
      .child(h_flex().gap(8).items_center().text_size(T.sm)
        .child(div().font_semibold().text_color(O.fg).child(a.who ?? "?"))
        .child(div().text_color(a.tag[1]).child(a.tag[0] ?? ""))
        .child(div().text_color(O.passive).child(age(a.at))))
      .when(Boolean(a.text), (e2) => e2.child(div().pl(2).child(markdown(a.text, `${a.id}-md`)))))))));

  // The sidebar: who, checks, the branch, its ticket.
  const prow = (label, value) => v_flex().gap(4).child(div().text_size(T.xs).font_medium().text_color(O.passive).child(label)).child(value);
  const REV = { APPROVED: ["workspace-chrome/check", GREEN], CHANGES_REQUESTED: ["workspace-chrome/x", O.failed], COMMENTED: ["pr-review/icons/status-review", O.mutedFg] };
  const reviewers = [...(d.latestReviews ?? []).map((r) => [r.author?.login, r.state]), ...(d.reviewRequests ?? []).map((r) => [r.login ?? r.name ?? r.slug, "REQUESTED"])]
    .filter(([who]) => who && who !== author);
  const runs = d.statusCheckRollup ?? [];
  const n = (k) => runs.filter((x) => checkKind(x) === k).length;
  const side = v_flex().gap(18).when(wide, (el) => el.w(260).flex_none())
    .child(prow("Author", inline(avatar, div().child(author ?? ""), div().text_color(O.passive).child(age(d.createdAt)))))
    .child(prow("Reviewers", reviewers.length ? v_flex().gap(6).children(reviewers.map(([who, st]) => inline(
      div().size(20).flex_none().rounded_full().bg(O.fg + "1a").flex().items_center().justify_center().text_size(10).font_semibold().text_color(O.fg).child(who.slice(0, 2).toUpperCase()),
      div().flex_1().min_w(0).truncate().child(who), REV[st] ? svg(ICON(REV[st][0])).size(13).text_color(REV[st][1]) : div().text_size(T.xs).text_color(O.passive).child("asked"))))
      : div().text_size(T.sm).text_color(O.passive).child("None yet")))
    .child(prow("Checks", runs.length ? h_flex().id("ps-checks").gap(10).cursor_pointer().text_size(T.sm).on_click((_e, cx) => { view.prTab = "checks"; cx.notify(); })
      .when(n("pass") > 0, (el) => el.child(inline(checkMark("pass", 13), div().child(String(n("pass"))))))
      .when(n("fail") > 0, (el) => el.child(inline(checkMark("fail", 13), div().text_color(O.failed).child(String(n("fail"))))))
      .when(n("run") > 0, (el) => el.child(inline(checkMark("pending", 13), div().child(String(n("run"))))))
      : div().text_size(T.sm).text_color(O.passive).child("None")))
    .child(prow("Branch", v_flex().gap(2).font_family(MONO).text_size(T.xs).text_color(O.mutedFg)
      .child(div().truncate().child(d.headRefName)).child(div().text_color(O.passive).child(`→ ${d.baseRefName}`))))
    .child(prow("Changes", inline(div().font_family(MONO).text_color(GREEN).child(`+${d.additions}`), div().font_family(MONO).text_color(O.failed).child(`−${d.deletions}`),
      div().text_color(O.passive).child(`${d.changedFiles} files`))))
    .when(Boolean(ticket), (el) => el.child(prow("Ticket", h_flex().id("ps-tk").gap(6).min_w(0).cursor_pointer().text_size(T.sm)
      .on_click(() => setShared("pipeline.openTicket", { id: ticket }))
      .child(div().flex_none().font_family(MONO).text_size(T.xs).text_color(O.mutedFg).child(ticket))
      .child(div().min_w(0).truncate().text_color(O.fg).hover((st) => st.text_color(O.ink)).child(tk?.title ?? "")))));

  // Wide: the two columns side by side, centred; narrow: the details under the main column.
  return wide
    ? h_flex().w_full().justify_center().child(h_flex().w_full().max_w(1180).px(24).pt(18).pb(28).gap(28).items_start().child(main).child(side))
    : v_flex().w_full().px(16).pt(14).pb(24).gap(22).child(main).child(v_flex().pt(14).border_t(1).border_color(O.border).child(side));
}

// `mode`: "both" (the page), "list" (only the lists: the left sidebar's, with the icon header), or
// "detail" (only the open PR, while the sidebar has the lists).
// One PR in the right panel (a "pr" tab): the Reviews page's PR view on its own. `p` is {url, repo,
// number, title}; the lists fill in what they know (its state, whether it's yours).
export function prPanel(view, cx, p) {
  if (cx) loadBoard(view, cx, false, true);
  const b = view.prBoard ?? {}, created = b.created ?? [];
  const same = (r) => r.url === p.url || (r.repo === p.repo && Number(r.number) === Number(p.number));
  const pr = [...created, ...(b.review ?? [])].find(same)
    ?? { id: p.url, url: p.url, repo: p.repo ?? "", number: p.number, title: p.title ?? `#${p.number}`, group: "open" };
  return v_flex().id("pr-panel").size_full().min_h(0).bg(NEUTRAL[900]).text_color(O.fg).child(detailPane(view, cx, pr, created.some(same)));
}

export function reviewsPage(view, cx, { mode = "both" } = {}) {
  if (cx) loadBoard(view, cx, false, true);
  const b = view.prBoard ?? {};
  // Desk's review items before `desk prs` comes back (and any it doesn't list): open, waiting on you.
  const desk = prItems(view).map((it) => ({ id: it.id, url: it.url, repo: it.meta?.repo ?? "", number: it.meta?.number, where: it.where, title: it.title,
    group: "open", needsMe: true, author: it.meta?.author ?? it.who, avatar: it.meta?.avatar, at: it.at }));
  const review = b.review ? [...b.review, ...desk.filter((x) => !b.review.some((r) => r.id === x.id))] : desk;
  const lists = { created: b.created ?? [], review };
  const all = [...lists.created, ...lists.review];
  let sel = shared("pipeline.prSel");
  // The list shows where the picked PR is (picked from the nav, ⌘K or a ticket).
  if (sel && sel !== view.prSelSeen) { view.prSelSeen = sel; if (lists.created.some((r) => r.id === sel)) view.prList = "created"; else if (lists.review.some((r) => r.id === sel)) view.prList = "review"; }
  const tab = view.prList ?? (lists.created.some((r) => r.group === "ready" || r.group === "open") || !review.length ? "created" : "review");
  const pr = all.find((r) => r.id === sel) ?? (lists[tab] ?? []).find((r) => r.group === "ready" || r.group === "open") ?? lists[tab]?.[0] ?? null;
  // Two bento cards with a gap, like Chats: the lists on the left, the open PR on the right.
  const card = (id) => v_flex().id(id).h_full().min_h(0).rounded(R.box).overflow_hidden().bg(NEUTRAL[900] + "f2").border(1).border_color(O.cardEdge).shadow_sm().text_color(O.fg);
  if (mode === "list") { view.prListFull = true; return v_flex().id("prs-nav-list").size_full().min_h(0).text_color(O.fg).child(listPane(view, lists, tab, pr?.id)); }
  return h_flex().flex_1().min_h(0).items_start().gap(8).px(12).py(4)
    .when(mode !== "detail", (el) => el.child(card("prs-list-card").flex_none().child(listPane(view, lists, tab, pr?.id))))
    .child(card("prs-detail-card").flex_1().min_w(0).child(detailPane(view, cx, pr, lists.created.some((r) => r.id === pr?.id))));
}
