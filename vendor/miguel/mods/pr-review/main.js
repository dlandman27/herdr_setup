// A PR review window's panels. The pipeline board opens a window with this mod's title bar on
// top, the bot's live session on the left and this diff on the right. Clicking a diff line opens
// a comment box; the comment is typed into the bot's session (`hc send`), so the discussion
// happens there. The action button does the step that's Miguel's: merge the alpha PR, or run
// the alpha deploy workflow on the branch, then moves the ticket on in the ledger.
//
// props: { bar: true, ticket, title }                         the title bar
//        { ticket, pr, terminal, action: "merge" | "deploy",   the diff: a PR's, or without `pr`
//          repo, branch, workflow, worktree }                   the branch's against origin/main
//                                                               (markets-engine has no PR before alpha QA)
//        { ticket, tickets, pr, terminal, action: "ship" }      a prod release PR: Release runs `ship`
//                                                               (final diff check, then squash-merge)
import { View, div, svg } from "gpui-kit";
import { v_flex, h_flex, InputState, Input, v_virtual_list, Scrollbar, VirtualListScrollHandle } from "gpui-base";
import { exec, home, props, theme, closeOverlay, layout, nextCommand } from "herdr";
import { C, FONT, tokenize, markChanges, pieces } from "./linear-diff.js";
import { Overview } from "./overview.js";

const PIPE = `${home()}/.claude/pipeline/bin/pipe`;
const SHIP = `${home()}/.claude/pipeline/bin/ship`;
const MAX_LINES = 4000;
const CHAR_W = 7.3; // px per character of 12px SF Mono, for how far sideways scrolling goes
const ROW_H = 22;
const CONFIRM_MS = 4000;
const POLL_MS = 30000;
const STALE = "#d4691f";
const HIT = "#6b5a1e", HIT_CUR = "#e2b340", HIT_CUR_TEXT = "#1b1b1f";

// Unified diff → files of lines, each with its new-file line number when it has one.
function parse(text) {
  const files = [];
  let file = null, oldNo = 0, newNo = 1;
  for (const raw of text.split("\n")) {
    if (raw.startsWith("diff --git")) {
      file = { path: raw.replace(/^diff --git a\/(.*) b\/.*$/, "$1"), lines: [], adds: 0, dels: 0, isNew: false };
      newNo = 1;
      files.push(file);
    } else if (!file) continue;
    else if (raw.startsWith("+++ b/")) file.path = raw.slice(6);
    else if (raw.startsWith("new file")) file.isNew = true;
    else if (raw.startsWith("---") || raw.startsWith("+++") || raw.startsWith("index ") || raw.startsWith("deleted file") || raw.startsWith("similarity") || raw.startsWith("rename ")) continue;
    else if (raw.startsWith("@@")) {
      const m = /@@ -(\d+)(?:,\d+)? \+(\d+)/.exec(raw);
      oldNo = Number(m?.[1] ?? 0); newNo = Number(m?.[2] ?? 0);
      // Linear-style: the hunk's enclosing context (after the second @@) and how many lines it skips.
      file.lines.push({ kind: "@", text: raw.replace(/^@@[^@]*@@\s?/, ""), skipped: Math.max(0, Number(m?.[2] ?? 1) - newNo) });
    } else if (raw.startsWith("+")) { file.adds++; file.lines.push({ kind: "+", text: raw.slice(1), no: newNo++ }); }
    else if (raw.startsWith("-")) { file.dels++; file.lines.push({ kind: "-", text: raw.slice(1), no: oldNo++, old: true }); }
    else if (raw.startsWith(" ")) { file.lines.push({ kind: " ", text: raw.slice(1), no: newNo++ }); oldNo++; }
  }
  for (const f of files) {
    f.ext = f.path.split(".").pop().toLowerCase();
    markChanges(f.lines);
  }
  return files;
}

const longest = (files) => Math.max(0, ...files.flatMap((f) => f.lines.map((l) => l.text.replace(/\t/g, "    ").length)));

// Leading indentation as non-breaking spaces, so it survives layout (tabs as four).
const indent = (text) => (text || " ").replace(/^[\t ]+/, (m) => m.replace(/\t/g, "    ").replace(/ /g, "\u00a0"));

function find(node, id) {
  if (node?.id === id) return node;
  for (const child of node?.children ?? []) {
    const found = find(child, id);
    if (found) return found;
  }
  return null;
}

// The window closes on cmd-escape (keys.json: pr-review.close), on Escape while the diff has the
// keyboard (in the session, Escape stays the agent's), and when the view goes back to the dashboard.
const close = () => props()?.overlay && closeOverlay(props().overlay);

export default class PrReview extends View {
  init(_props, cx) {
    // keys.json: cmd-escape → pr-review.close, cmd-shift-f → pr-review.find (the diff copy opens its
    // find bar), alt-s / alt-c → pr-review.session / .changes (the ticket copy toggles those panes).
    cx.spawn(async (cx) => {
      for (;;) {
        const c = await nextCommand();
        if (c === "close") close();
        else if (c === "find" && this.files) this.openSearch(cx);
        else if (c === "session") this.overview?.toggleSession();
        else if (c === "changes") this.overview?.toggleChanges();
      }
    });
    if (props()?.part === "overview") { this.overview = new Overview(props(), cx); return; }
    if (props()?.bar) {
      // Polled: a layout select doesn't re-render a window's mods.
      cx.timer.every(500, () => { if (find(layout(), "work-stack")?.active === "dash") close(); });
      return;
    }
    this.focus = cx.focus_handle();
    this.files = null;
    this.error = null;
    this.info = null;
    this.comments = []; // { key, text } sent
    this.commenting = null; // { key, path, no, code }
    this.busy = null;
    this.armed = 0;
    this.scroll = VirtualListScrollHandle.new();
    this.search = null; // { input, query, cur } while the find bar is open
    this.matches = []; // [{ row, line, start }] for the current query
    if (props()?.pr || props()?.worktree) {
      this.load(cx);
      // While open: look for new pushes (or a retarget) every 30s; the diff only reloads when Miguel clicks.
      cx.timer.every(POLL_MS, (cx) => this.check(cx));
    } else this.error = "No PR or branch to show.";
  }

  // What the diff was built from: the PR's head commit and base branch, or the local branch's commit.
  async version() {
    const { pr, worktree, branch } = props();
    if (pr) {
      const v = await exec("gh", ["pr", "view", pr, "--json", "headRefOid,baseRefName"], { timeout: 60000 });
      if (v.code !== 0) return null;
      const j = JSON.parse(v.stdout);
      return `${j.headRefOid} ${j.baseRefName}`;
    }
    const r = await exec("git", ["-C", worktree, "rev-parse", branch]);
    return r.code === 0 ? r.stdout.trim() : null;
  }

  check(cx) {
    if (this.checking || this.loading || this.stale || this.busy || !this.files) return;
    this.checking = true;
    cx.spawn(async (cx) => {
      try {
        const v = await this.version();
        if (v && this.loadedVersion && v !== this.loadedVersion) { this.stale = true; cx.notify(); }
      } catch { /* try again next tick */ }
      this.checking = false;
    });
  }

  refresh(cx) {
    this.stale = false;
    this.load(cx);
    cx.notify();
  }

  load(cx) {
    const { pr, worktree, branch } = props();
    // A branch stacked on another ticket's diffs against that branch, not main.
    const base = props().base ?? "origin/main";
    this.loading = true;
    cx.spawn(async (cx) => {
      // Taken before the diff, so a push landing mid-load still shows up as new changes.
      this.loadedVersion = await this.version().catch(() => null);
      try {
        if (!pr) {
          await exec("git", ["-C", worktree, "fetch", "-q", "origin", base.replace(/^origin\//, "")], { timeout: 60000 });
          const [d, n] = await Promise.all([
            exec("git", ["-C", worktree, "diff", `${base}...${branch}`], { timeout: 60000 }),
            exec("git", ["-C", worktree, "rev-list", "--count", `${base}..${branch}`]),
          ]);
          if (d.code !== 0) throw new Error(d.stderr || "git diff failed");
          this.files = parse(d.stdout);
          this.longest = longest(this.files);
          this.commits = Number(n.stdout.trim()) || 0;
          this.info = { title: `${branch}, not yet a PR`, headRefName: branch, baseRefName: base.replace(/^origin\//, "") };
          this.error = null;
          this.loading = false;
          cx.notify();
          return;
        }
        const [d, v] = await Promise.all([
          exec("gh", ["pr", "diff", pr], { timeout: 60000 }),
          exec("gh", ["pr", "view", pr, "--json", "number,title,state,baseRefName,headRefName,statusCheckRollup,commits"], { timeout: 60000 }),
        ]);
        if (d.code !== 0) throw new Error(d.stderr || "gh pr diff failed");
        this.files = parse(d.stdout);
        this.longest = longest(this.files);
        this.info = v.code === 0 ? JSON.parse(v.stdout) : null;
        this.commits = this.info?.commits?.length ?? null;
        this.error = null;
      } catch (e) {
        this.error = String(e?.message ?? e);
      }
      this.loading = false;
      cx.notify();
    });
  }

  // Find (cmd-shift-f): a bar over the diff; Enter / Shift-Enter step through matches, Esc closes it.
  openSearch(cx) {
    if (!this.search) {
      const input = InputState.new({ placeholder: "Find in changes" });
      input.on("change", (_e, cx) => { this.search.query = input.value(); this.search.cur = 0; this.jump = true; cx.notify(); });
      input.on("submit", (e, cx) => this.step(e?.shift ? -1 : 1, cx));
      this.search = { input, query: "", cur: 0 };
    } else {
      const v = this.search.input.value();
      this.search.input.set_selected_range({ start: 0, end: v.length });
    }
    this.search.input.focus();
    cx.notify();
  }

  closeSearch(cx) {
    this.search = null;
    this.matches = [];
    this.focus.focus();
    cx.notify();
  }

  step(by, cx) {
    const n = this.matches.length;
    if (!this.search || !n) return;
    this.search.cur = (this.search.cur + by + n) % n;
    this.jump = true;
    cx.notify();
  }

  // Matches over the built rows (code lines and file paths), case-insensitive.
  findMatches(rows) {
    const q = this.search?.query.toLowerCase();
    this.matches = [];
    if (!q) return;
    rows.forEach((r, row) => {
      const text = r.k === "line" ? r.l.text.replace(/\t/g, "    ") : r.k === "file" ? r.f.path : null;
      if (text == null) return;
      const low = text.toLowerCase();
      for (let i = low.indexOf(q); i >= 0; i = low.indexOf(q, i + q.length)) this.matches.push({ row, key: r.key, start: i, file: r.k === "file" });
    });
    if (this.search.cur >= this.matches.length) this.search.cur = 0;
  }

  // Brings the current match on screen: down the list, and sideways for a long line.
  reveal() {
    const m = this.matches[this.search?.cur];
    this.jump = false;
    if (!m) return;
    this.scroll.scroll_to_item(m.row, "center");
    if (m.file) return;
    const view = (this.width ?? 600) - 90, x = m.start * CHAR_W, w = this.search.query.length * CHAR_W;
    const hx = this.hx ?? 0;
    if (x < hx || x + w > hx + view) this.hx = Math.max(0, x - view / 3);
  }

  searchBar(t) {
    const s = this.search, n = this.matches.length;
    const btn = (id, icon, tip, on) => div().id(id).w(22).h(22).rounded(4).flex().items_center().justify_center().cursor_pointer()
      .text_color(C.dim).hover((st) => st.bg(C.hover).text_color(C.text)).tooltip(tip)
      .on_mouse_down("left", (_e, cx) => cx.stop_propagation())
      .on_click((_e, cx) => on(cx)).child(icon);
    return h_flex().h(36).px(12).gap(8).flex_none().items_center().bg(C.bg).border_b(1).border_color(C.border).font_family("Geist")
      .child(div().flex_1().max_w(420).h(26).px(8).rounded(6).border(1).border_color(t.input).bg(t.surface).flex().items_center()
        .child(Input.new(s.input).w_full().text_size(12)))
      .child(div().min_w(64).text_size(11.5).text_color(s.query && !n ? C.delCount : C.dim)
        .child(!s.query ? "" : n ? `${s.cur + 1} of ${n}` : "No results"))
      .child(btn("find-prev", "↑", "Previous (Shift-Enter)", (cx) => this.step(-1, cx)))
      .child(btn("find-next", "↓", "Next (Enter)", (cx) => this.step(1, cx)))
      .child(div().flex_1())
      .child(btn("find-close", svg("mods/workspace-chrome/x.svg").size(12), "Close (Esc)", (cx) => this.closeSearch(cx)));
  }

  checks() {
    const all = this.info?.statusCheckRollup ?? [];
    const state = (c) => (c.conclusion || c.state || c.status || "").toUpperCase();
    const failed = all.filter((c) => ["FAILURE", "ERROR", "TIMED_OUT", "CANCELLED"].includes(state(c))).length;
    const pending = all.filter((c) => ["PENDING", "IN_PROGRESS", "QUEUED", "EXPECTED"].includes(state(c))).length;
    return { total: all.length, failed, pending };
  }

  // Clicking a line opens the comment box under it.
  startComment(path, line, cx) {
    const key = `${path}:${line.old ? "old" : ""}${line.no}`;
    this.input = InputState.new({ placeholder: `Comment on ${path}:${line.no}, Enter sends it to the bot` });
    this.input.on("submit", (_e, cx) => this.send(cx));
    this.commenting = { key, path, no: line.no, old: Boolean(line.old), code: line.text.trim() };
    this.input.focus();
    cx.notify();
  }

  send(cx) {
    const c = this.commenting;
    const text = this.input?.value().trim();
    if (!c || !text) return;
    const where = `${c.path}:${c.no}${c.old ? " (removed line)" : ""}`;
    const msg = `Review comment on ${where} (\`${c.code.slice(0, 120)}\`): ${text}`;
    this.commenting = null;
    this.comments.push({ key: c.key, text });
    cx.spawn(async (cx) => {
      const r = await exec("hc", ["send", props().terminal, msg]);
      if (r.code !== 0) this.error = `Couldn't send to the bot: ${r.stderr.trim()}`;
      cx.notify();
    });
    cx.notify();
  }

  // The action is two clicks: the first arms it for a few seconds.
  act(cx) {
    const p = props();
    if (Date.now() > this.armed) { this.armed = Date.now() + CONFIRM_MS; cx.timer.after(CONFIRM_MS + 50, (cx) => cx.notify()); cx.notify(); return; }
    this.armed = 0;
    if (p.action === "ship") return this.release(cx);
    this.busy = p.action === "merge" ? "Merging…" : "Starting the alpha deploy…";
    cx.notify();
    cx.spawn(async (cx) => {
      let r = p.action === "merge"
        ? await exec("gh", ["pr", "merge", p.pr, "--squash", "--delete-branch"], { timeout: 120000 })
        : await exec("gh", ["workflow", "run", p.workflow, "-R", `ChalkboardHQ/${p.repo}`, "--ref", p.branch], { timeout: 60000 });
      // gh can merge on GitHub and still exit non-zero (it then fails to tidy a local branch, as
      // this window runs outside any checkout). What counts is whether the PR is merged.
      if (p.action === "merge" && r.code !== 0) {
        const v = await exec("gh", ["pr", "view", p.pr, "--json", "state", "--jq", ".state"]);
        if (v.stdout.trim() === "MERGED") r = { code: 0, stdout: "", stderr: "" };
      }
      if (r.code !== 0) {
        this.busy = null;
        this.error = (r.stderr || r.stdout).trim();
      } else {
        const note = p.action === "merge" ? `merged #${this.info?.number ?? ""} into alpha` : `alpha deploy started on ${p.branch}`;
        const s = await exec(PIPE, ["set", p.ticket, "deploying-alpha", "--note", note]);
        this.busy = s.code === 0 ? (p.action === "merge" ? "Merged. The shepherd follows the deploy." : "Deploy started. The shepherd follows it.") : null;
        if (s.code !== 0) this.error = `Done, but the ledger didn't update: ${s.stderr.trim()}`;
        this.done = true;
      }
      cx.notify();
    });
  }

  // Release: the same `ship` the board card's button runs (final diff check, then merge; a stale
  // branch is updated and the release goes back to preparing instead).
  release(cx) {
    const p = props();
    this.busy = "Final diff check, then merge…";
    cx.notify();
    cx.spawn(async (cx) => {
      const r = await exec(SHIP, ["--pr", p.pr, "--lead", p.terminal, ...(p.tickets ?? [p.ticket])], { timeout: 180000 });
      const out = (r.stdout || r.stderr).trim();
      if (r.code === 0) { this.busy = "Released. The captain follows the rollout and monitors prod."; this.done = true; }
      else { this.busy = null; this.error = r.code === 3 ? `Not released: ${out.replace(/^not shipped: /, "")}. The branch was updated and the release is back in preparing.` : `Release failed: ${out}`; this.load(cx); }
      cx.notify();
    });
  }

  render(cx) {
    const t = theme();
    const p = props() ?? {};
    if (this.overview) return this.overview.render(t);
    if (p.bar) {
      return h_flex().size_full().px(12).gap(10).items_center().bg(t.chrome).border_b(1).border_color(t.border).text_size(12.5).text_color(t.foreground)
        .child(div().flex_1())
        .child(div().id("close").p(4).rounded(4).cursor_pointer().text_color(t.dim).hover((s) => s.bg(t.hover).text_color(t.foreground))
          .on_mouse_down("left", (_e, cx) => { cx.stop_propagation(); closeOverlay(p.overlay); })
          .child(svg("mods/workspace-chrome/x.svg").size(14)));
    }
    const ck = this.checks();
    const armed = Date.now() < this.armed;
    const label = p.action === "merge" ? "Merge alpha PR" : p.action === "ship" ? "Release" : "Deploy to alpha";
    const green = ck.failed === 0 && ck.pending === 0;
    let lines = 0;
    return v_flex().size_full().min_h(0).bg(t.background).text_color(t.foreground).text_size(12)
      .track_focus(this.focus)
      .on_mouse_down("left", (_e, cx) => { cx.stop_propagation(); this.focus.focus(); })
      .on_key_down((e, cx) => {
        // cmd-shift-f is the diff's search; cmd-f stays the session's (keys.json terminal section).
        if (e.keystroke === "cmd-shift-f") { cx.stop_propagation(); this.openSearch(cx); return; }
        if (e.key !== "escape") return;
        cx.stop_propagation();
        // Escape drops an open comment, then closes the find bar, then the window.
        if (this.commenting) { this.commenting = null; this.focus.focus(); cx.notify(); }
        else if (this.search) this.closeSearch(cx);
        else close();
      })
      .child(h_flex().h(40).px(12).gap(10).flex_none().items_center().border_b(1).border_color(t.border)
        .child(div().font_semibold().truncate().min_w(0).flex_1().child(this.info ? (this.info.number ? `#${this.info.number} ${this.info.title}` : this.info.title) : "Loading the diff…"))
        .when(Boolean(this.info), (el) => el.child(div().text_size(11).text_color(t.dim).child(`${this.info.headRefName} → ${this.info.baseRefName}`)))
        .when(ck.total > 0, (el) => el.child(div().text_size(11).text_color(ck.failed ? t.blocked : ck.pending ? t.working : t.done)
          .child(ck.failed ? `${ck.failed} checks failing` : ck.pending ? `${ck.pending} checks running` : "checks green")))
        .when(Boolean(p.action) || this.done || Boolean(this.busy), (el) => el.child(this.done || this.busy
          ? div().text_size(11.5).text_color(t.done).child(this.busy ?? "")
          : div().id("act").px(10).h(26).rounded(6).flex().items_center().text_size(11.5).font_semibold().cursor_pointer()
            .bg(armed ? t.blocked : green ? t.solid ?? t.foreground : t.raised)
            .text_color(armed ? "#ffffff" : green ? t.solid_foreground ?? t.background : t.foreground)
            .tooltip(green ? "" : "Checks aren't green yet")
            .on_click((_e, cx) => this.act(cx))
            .child(armed ? `Click again to ${label.toLowerCase()}` : label))))
      .when(Boolean(this.error), (el) => el.child(div().px(12).py(6).bg(t.blocked + "1f").text_color(t.blocked).text_size(11.5).child(this.error)))
      // A virtual list: only the rows on screen are built, so a long diff renders in time. Sideways
      // (a sideways swipe, or Shift + wheel) moves every code line together by this.hx.
      .child(this.summary(t))
      .when(Boolean(this.search && this.files), (el) => el.child(this.searchBar(t)))
      .child(v_flex().id("diff").flex_1().min_h(0).relative().bg(C.bg)
        .on_size_change((size, cx) => { this.width = size.width; cx.notify(); })
        .on_scroll_wheel((e, cx) => {
          // Only a deliberate sideways move: a vertical scroll coasting to a stop sends tiny sideways
          // drift with no vertical part, which once slid every line out of view.
          const shift = Boolean(e.modifiers?.shift);
          const dx = shift && !e.delta.x ? e.delta.y : e.delta.x;
          if (Math.abs(dx) < 2 || (!shift && Math.abs(dx) <= 2 * Math.abs(e.delta.y))) return;
          const max = Math.max(0, this.longest * CHAR_W + 80 - (this.width ?? 600));
          this.hx = Math.min(max, Math.max(0, (this.hx ?? 0) - dx));
          cx.stop_propagation();
          cx.notify();
        })
        .when(!this.files && !this.error, (el) => el.child(div().p(12).text_color(C.dim).child("Loading the diff…")))
        .when(Boolean(this.files), (el) => {
          const rows = this.rows();
          this.findMatches(rows);
          if (this.jump) this.reveal();
          return el
            // Rows can't carry handlers (they're built during layout), so the list takes the click:
            // a code line opens the comment box under it.
            .child(v_virtual_list("diff-rows", rows.length, rows.map((r) => r.h), (i) => rows[i].key,
              (range) => rows.slice(range.start, range.end).map((r) => this.row(t, r))).flex_1().w_full().min_h(0)
              .track_scroll(this.scroll)
              .on_item_click((key, cx) => {
                const r = this.rowsByKey?.get(key);
                if (r?.k === "line") this.startComment(r.f.path, r.l, cx);
              }))
            .child(Scrollbar.vertical("diff-rows").absolute().inset_0());
        })
        // GitHub-style: new commits were pushed (or the PR was retargeted) since this diff loaded.
        .when(this.stale || (this.loading && Boolean(this.files)), (el) => el.child(h_flex().absolute().top_0().left_0().right_0().pt(10).justify_center()
          .child(h_flex().id("stale").px(14).h(28).gap(7).rounded(14).items_center().shadow_md().text_size(12).font_medium()
            .bg(STALE).text_color("#ffffff")
            .when(this.stale, (b) => b.cursor_pointer().hover((s) => s.opacity(0.9)).on_click((_e, cx) => { cx.stop_propagation(); this.refresh(cx); }))
            .child(svg("mods/pr-review/icons/refresh.svg").size(13).text_color("#ffffff"))
            .when(this.stale, (b) => b.child("New changes").child(div().text_color("#ffffffb3").child("·")).child(div().font_semibold().child("Refresh")))
            .when(!this.stale, (b) => b.child("Refreshing…"))))));
  }

  // Linear's bar over the diff: how many files and commits, and the totals.
  summary(t) {
    if (!this.files) return div();
    const adds = this.files.reduce((n, f) => n + f.adds, 0), dels = this.files.reduce((n, f) => n + f.dels, 0);
    const item = (icon, label, n) => h_flex().gap(6).items_center()
      .child(svg(`mods/workspace-chrome/${icon}.svg`).size(13).text_color(C.dim))
      .child(div().text_color(C.text).child(label))
      .when(n != null, (el) => el.child(div().text_color(C.dim).child(String(n))));
    return h_flex().h(40).px(16).gap(20).flex_none().items_center().bg(C.bg).border_b(1).border_color(C.border).text_size(12.5)
      .child(item("files", "Files", this.files.length))
      .child(item("git-branch", "Commits", this.commits))
      .child(div().flex_1())
      // Scrolled sideways: say so, and offer the way back.
      .when((this.hx ?? 0) > 0, (el) => el.child(div().id("hx-reset").px(8).h(22).rounded(6).flex().items_center().text_size(11)
        .border(1).border_color(C.border).text_color(C.dim).cursor_pointer().hover((s) => s.text_color(C.text))
        .on_click((_e, cx) => { this.hx = 0; cx.notify(); }).child("← Back to line start")))
      .when(adds > 0, (el) => el.child(div().text_color(C.addCount).child(`+${adds}`)))
      .when(dels > 0, (el) => el.child(div().text_color(C.delCount).child(`-${dels}`)));
  }

  // The diff as fixed-height rows for the virtual list: per file a gap, its header card top, its
  // lines (with any comments and the open comment box), and the card's bottom.
  rows() {
    const out = [];
    let shown = 0;
    for (const f of this.files) {
      out.push({ k: "gap", h: 10, key: `${f.path}:gap` }, { k: "file", f, h: 39, key: `${f.path}:file` });
      f.lines.forEach((l, i) => {
        if (shown++ >= MAX_LINES) return;
        out.push({ k: l.kind === "@" ? "hunk" : "line", f, l, i, h: l.kind === "@" ? 28 : ROW_H, key: `${f.path}:${i}` });
        const key = `${f.path}:${l.old ? "old" : ""}${l.no}`;
        this.comments.filter((c) => c.key === key).forEach((c, j) => out.push({ k: "comment", c, h: 34, key: `${f.path}:${i}:c${j}` }));
        if (this.commenting?.key === key) out.push({ k: "input", h: 40, key: `${f.path}:${i}:input` });
      });
      out.push({ k: "end", h: 6, key: `${f.path}:end` });
    }
    if (shown > MAX_LINES) out.push({ k: "cut", h: 40, key: "cut" });
    this.rowsByKey = new Map(out.map((r) => [r.key, r]));
    return out;
  }

  // One row; side borders make consecutive rows read as one card per file.
  row(t, r) {
    const card = (el) => el.mx(10).border_l(1).border_r(1).border_color(C.border).bg(C.bg);
    if (r.k === "gap") return div().h(r.h);
    if (r.k === "cut") return div().h(r.h).px(14).flex().items_center().text_color(C.dim).child(`Diff cut at ${MAX_LINES} lines; the rest is on GitHub.`);
    if (r.k === "end") return card(div().h(r.h).border_b(1).rounded_b(8));
    if (r.k === "file") {
      const f = r.f, slash = f.path.lastIndexOf("/");
      const hit = this.matches.find((m) => m.key === r.key);
      return card(h_flex().h(r.h).px(14).gap(8).items_center().border_t(1).border_b(1).rounded_t(8).text_size(12.5)
        .when(Boolean(hit), (el) => el.bg(hit === this.matches[this.search?.cur] ? HIT_CUR + "55" : HIT + "88")))
        .child(div().flex_none().font_medium().text_color(f.isNew ? C.newFile : "#ffffff").child(f.path.slice(slash + 1)))
        .child(div().min_w(0).truncate().text_color(C.dim).child(slash > 0 ? f.path.slice(0, slash + 1) : ""))
        .child(div().flex_1())
        .when(f.adds > 0, (el) => el.child(div().text_color(C.addCount).child(`+${f.adds}`)))
        .when(f.dels > 0, (el) => el.child(div().text_color(C.delCount).child(`-${f.dels}`)));
    }
    if (r.k === "comment") {
      return card(div().h(r.h).pl(60).pr(12).flex().items_center())
        .child(div().px(8).py(4).rounded(6).bg(t.surface).border(1).border_color(t.border).font_family("Geist").text_size(12).text_color(t.muted).truncate().child(`You → bot: ${r.c.text}`));
    }
    if (r.k === "input") {
      return card(h_flex().h(r.h).pl(60).pr(12).gap(8).items_center().font_family("Geist"))
        .child(div().flex_1().max_w(720).h(28).px(8).rounded(6).border(1).border_color(t.input).bg(t.surface).flex().items_center()
          .child(Input.new(this.input).w_full().text_size(12)))
        .child(div().flex_none().text_size(11).text_color(t.dim).child("Enter sends · Esc cancels"));
    }
    return card(div().h(r.h).font_family(FONT).text_size(12).overflow_hidden()).child(this.line(t, r.f, r.l, r.i)[0]);
  }

  line(t, f, l, i) {
    const path = f.path;
    if (l.kind === "@") {
      // A thin divider: the enclosing context on the left, how many lines are skipped on the right.
      return [h_flex().h(28).px(14).gap(10).items_center().border_t(1).border_color(C.border).font_family("Geist").text_size(12).text_color(C.dim)
        .child(div().flex_1().min_w(0).truncate().child(l.text))
        .when(l.skipped > 0, (el) => el.child(div().flex_none().child(`↕ ${l.skipped} unchanged line${l.skipped === 1 ? "" : "s"}`)))];
    }
    const key = `${path}:${l.old ? "old" : ""}${l.no}`;
    const add = l.kind === "+", del = l.kind === "-";
    const word = add ? C.addWord : C.delWord;
    const row = h_flex().id(`l-${path}-${i}`).h(ROW_H).flex_none().items_center().cursor_pointer()
      // A removed line with no counterpart is all change, so Linear paints it the strong red.
      .bg(add ? C.addBg : del ? (l.change ? C.delBg : C.delWord) : C.bg)
      .when(!add && !del, (el) => el.hover((s) => s.bg(C.hover)))
      // The edge bar, then the line number (a "−" for removed lines, as Linear shows them).
      .child(div().w(2).h_full().flex_none().when(add || del, (el) => el.bg(add ? C.addBar : C.delBar)))
      .child(div().w(46).flex_none().pr(12).text_right().text_color(add ? C.addNo : del ? C.delNo : C.lineNo).child(del ? "−" : String(l.no)))
      .child(div().flex_1().min_w(0).h_full().overflow_hidden().flex().items_center()
        .child(h_flex().flex_none().ml(-(this.hx ?? 0)).whitespace_nowrap()
          .children(this.highlight(pieces(tokenize(l.text, f.ext), l.change), `${path}:${i}`).map((p) =>
            div().flex_none().text_color(p.hit === 2 ? HIT_CUR_TEXT : p.color)
              .when(p.changed && !p.hit, (el) => el.bg(word).rounded(2))
              .when(Boolean(p.hit), (el) => el.bg(p.hit === 2 ? HIT_CUR : HIT).rounded(2))
              .child(p.text)))));
    // Comments and the comment box are rows of their own (see rows()).
    return [row];
  }

  // Splits a line's pieces at its find matches: hit 1 for a match, 2 for the current one.
  highlight(ps, key) {
    const len = this.search?.query.length ?? 0;
    const hits = len ? this.matches.filter((m) => m.key === key) : [];
    if (!hits.length) return ps;
    const cur = this.matches[this.search.cur];
    const out = [];
    let pos = 0;
    for (const p of ps) {
      const end = pos + p.text.length;
      const cuts = new Set([pos, end]);
      for (const h of hits) for (const c of [h.start, h.start + len]) if (c > pos && c < end) cuts.add(c);
      const sorted = [...cuts].sort((a, b) => a - b);
      for (let i = 0; i < sorted.length - 1; i++) {
        const a = sorted[i], b = sorted[i + 1];
        const h = hits.find((m) => a >= m.start && b <= m.start + len);
        out.push({ ...p, text: p.text.slice(a - pos, b - pos), hit: h ? (h === cur ? 2 : 1) : 0 });
      }
      pos = end;
    }
    return out;
  }
}
