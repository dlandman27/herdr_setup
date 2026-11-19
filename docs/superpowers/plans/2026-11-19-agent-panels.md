# Agent Panels Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Any Claude Code session can put a markdown doc, a link card or a live panel in Hive's right side panel.

**Architecture:** `pipeline/bin/hive show` writes `~/.claude/pipeline/shows/<id>.json`. The main board copy
watches that folder and, on a new or changed file, opens a `show` side panel through its existing
`openSide`. A global skill teaches sessions when to use it.

**Tech Stack:** Python 3 (CLI, unittest), Herdr mod JS (gpui-kit), Claude Code skills.

## Global Constraints

- Spec: `docs/superpowers/specs/2026-11-19-agent-panels-design.md`.
- Root is `$PIPELINE_ROOT` or `~/.claude/pipeline` (same as `desk`).
- Content cap 200 KB (`MAX_BODY = 200_000` characters); keep the 30 newest show files.
- Session id comes from `CLAUDE_CODE_SESSION_ID`.
- A new show never opens a right panel Dylan hid; it marks the rail instead.
- Board changes are checked with `herdr-app check ~/.config/herdr-app/mods/pipeline-board` after
  `rsync -a mods/pipeline-board/ ~/.config/herdr-app/mods/pipeline-board/`.
- Commit, never push.

---

### Task 1: `hive show` / `hive close`

**Files:**
- Create: `pipeline/bin/hive`
- Test: `tests/test_hive_show.py`

**Interfaces:**
- Produces: files `ROOT/shows/<id>.json` = `{id, kind: "md"|"url", title, body?, url?, note?, session, agent, cwd, at}`
  (`at` ISO UTC). Python functions `show(args) -> id`, `close(id) -> bool`, `prune(keep=30)`.

- [ ] **Step 1: Write the failing tests**

```python
# tests/test_hive_show.py
import importlib.machinery, importlib.util, io, json, os, sys, tempfile, unittest
REPO = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))

def load(root):
    os.environ["PIPELINE_ROOT"] = root
    loader = importlib.machinery.SourceFileLoader("hive_under_test", os.path.join(REPO, "pipeline/bin/hive"))
    mod = importlib.util.module_from_spec(importlib.util.spec_from_loader("hive_under_test", loader))
    loader.exec_module(mod)
    return mod

class Show(unittest.TestCase):
    def setUp(self):
        self.root = tempfile.mkdtemp(); self.h = load(self.root)
        os.environ["CLAUDE_CODE_SESSION_ID"] = "abc"
    def read(self, i): return json.load(open(os.path.join(self.root, "shows", f"{i}.json")))

    def test_md_from_file(self):
        f = os.path.join(self.root, "plan.md"); open(f, "w").write("# Plan\nhi")
        i = self.h.main(["show", "--title", "Plan", "--md", f])
        s = self.read(i)
        self.assertEqual((s["kind"], s["title"], s["body"], s["session"]), ("md", "Plan", "# Plan\nhi", "abc"))

    def test_md_from_stdin(self):
        sys.stdin = io.StringIO("piped")
        i = self.h.main(["show", "--title", "P", "--md", "-"])
        self.assertEqual(self.read(i)["body"], "piped")

    def test_id_updates_in_place(self):
        sys.stdin = io.StringIO("one"); self.h.main(["show", "--id", "prog", "--title", "P", "--md", "-"])
        sys.stdin = io.StringIO("two"); self.h.main(["show", "--id", "prog", "--title", "P", "--md", "-"])
        self.assertEqual(self.read("prog")["body"], "two")
        self.assertEqual(os.listdir(os.path.join(self.root, "shows")), ["prog.json"])

    def test_url(self):
        i = self.h.main(["show", "--title", "Dash", "--url", "https://x.io/a", "--note", "why"])
        s = self.read(i)
        self.assertEqual((s["kind"], s["url"], s["note"]), ("url", "https://x.io/a", "why"))

    def test_truncates(self):
        sys.stdin = io.StringIO("x" * 300_000)
        s = self.read(self.h.main(["show", "--title", "Big", "--md", "-"]))
        self.assertLess(len(s["body"]), 201_000); self.assertIn("cut at 200 KB", s["body"])

    def test_prune_keeps_newest_30(self):
        for n in range(33): self.h.main(["show", "--id", f"s{n:02d}", "--title", "t", "--url", "https://x"])
        names = sorted(os.listdir(os.path.join(self.root, "shows")))
        self.assertEqual(len(names), 30); self.assertNotIn("s00.json", names)

    def test_close(self):
        self.h.main(["show", "--id", "gone", "--title", "t", "--url", "https://x"])
        self.h.main(["close", "gone"])
        self.assertFalse(os.path.exists(os.path.join(self.root, "shows", "gone.json")))

if __name__ == "__main__":
    unittest.main()
```

- [ ] **Step 2: Run, expect failure**

Run: `python3 -m unittest tests.test_hive_show` → FAIL (no `pipeline/bin/hive`).

- [ ] **Step 3: Implement `pipeline/bin/hive`**

```python
#!/usr/bin/env python3
"""hive: show things in Hive (the Herdr board) from any Claude Code session.

  hive show --title T --md FILE|-        a markdown panel (- reads stdin)
  hive show --title T --url URL [--note TEXT]   a link card
           [--id NAME]                   name it: later shows with the same id update it in place
  hive close NAME                        take it away

Each show is ~/.claude/pipeline/shows/<id>.json; the board watches that folder and opens it in the
right panel. Prints the id.
"""
import argparse, datetime, glob, json, os, sys, uuid

ROOT = os.environ.get("PIPELINE_ROOT") or os.path.expanduser("~/.claude/pipeline")
SHOWS = os.path.join(ROOT, "shows")
MAX_BODY = 200_000
KEEP = 30


def now():
    return datetime.datetime.now(datetime.timezone.utc).strftime("%Y-%m-%dT%H:%M:%S.%fZ")


def agent_name(cwd):
    return os.path.basename(cwd.rstrip("/")) or "~"


def prune(keep=KEEP):
    files = sorted(glob.glob(os.path.join(SHOWS, "*.json")), key=os.path.getmtime, reverse=True)
    for f in files[keep:]:
        try: os.remove(f)
        except OSError: pass


def write(rec):
    os.makedirs(SHOWS, exist_ok=True)
    path = os.path.join(SHOWS, f"{rec['id']}.json")
    tmp = path + ".tmp"
    with open(tmp, "w") as f: json.dump(rec, f)
    os.replace(tmp, path)
    prune()


def show(a):
    if bool(a.md) == bool(a.url): sys.exit("hive show: give --md FILE|- or --url URL")
    cwd = os.getcwd()
    rec = {"id": a.id or uuid.uuid4().hex[:10], "title": a.title, "session": os.environ.get("CLAUDE_CODE_SESSION_ID"),
           "agent": a.agent or agent_name(cwd), "cwd": cwd, "at": now()}
    if a.md:
        body = sys.stdin.read() if a.md == "-" else open(a.md).read()
        if len(body) > MAX_BODY: body = body[:MAX_BODY] + "\n\n_(cut at 200 KB)_"
        rec.update(kind="md", body=body)
    else:
        rec.update(kind="url", url=a.url, note=a.note or "")
    write(rec)
    return rec["id"]


def close(i):
    try:
        os.remove(os.path.join(SHOWS, f"{i}.json")); return True
    except OSError:
        return False


def main(argv=None):
    p = argparse.ArgumentParser(prog="hive", description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    sub = p.add_subparsers(dest="cmd", required=True)
    s = sub.add_parser("show")
    s.add_argument("--title", required=True); s.add_argument("--md"); s.add_argument("--url"); s.add_argument("--note")
    s.add_argument("--id"); s.add_argument("--agent")
    c = sub.add_parser("close"); c.add_argument("id")
    a = p.parse_args(argv)
    if a.cmd == "show":
        i = show(a); print(i); return i
    if not close(a.id): print(f"hive: no show named {a.id}", file=sys.stderr)
    return a.id


if __name__ == "__main__":
    main()
```

`chmod +x pipeline/bin/hive`; `ln -sf "$PWD/pipeline/bin/hive" ~/.local/bin/hive`.

- [ ] **Step 4: Run tests, expect PASS**

Run: `python3 -m unittest tests.test_hive_show` → OK.

- [ ] **Step 5: Commit** `git add pipeline/bin/hive tests/test_hive_show.py && git commit -m "hive show/close: agents put docs and links in Hive's right panel"`

---

### Task 2: The board's `show` panel

**Files:**
- Create: `mods/pipeline-board/shows.js`
- Modify: `mods/pipeline-board/main.js` (init watch in the main copy; `sideBlocks` kind `show`; part `show`
  routing next to `part === "session"` (both places); `paneBar` title for `show`; rail dot)

**Interfaces:**
- Consumes: show files from Task 1.
- Produces (shows.js):
  - `loadShows(view)`: reads `ROOT/shows/*.json` into `view.shows` (newest `at` first), returns the list.
  - `watchShows(view, cx)`: loads, then loops `watchFolder(SHOWS)`; on each wake reloads and, if the newest
    show's `at` is newer than `view.showSeen`, calls `view.presentShow(newest)`.
  - `showPage(view, id)`: the panel body (md via `markdown()`, url as a card).
  - `showHead(view, id, side)`: header contents (title, agent · ago, Recent dropdown, close).

- [ ] **Step 1: shows.js**

```js
// Shows: what agents put in Hive with `hive show` (~/.claude/pipeline/shows/<id>.json). The main board
// watches the folder and opens the newest in the right panel; this draws it.
import { div, svg } from "gpui-kit";
import { v_flex, h_flex } from "gpui-base";
import { home, watchFolder, setShared, shared } from "herdr";
import * as fs from "fs/promises";
import { O, T, R, N as NEUTRAL } from "./look.js";
import * as ui from "./ui.js";
import { markdown } from "./md.js";
import { openSession } from "./sessions.js";

export const SHOWS = `${home()}/.claude/pipeline/shows`;

const ago = (iso) => {
  const s = Math.max(0, (Date.now() - new Date(iso)) / 1000);
  return s < 60 ? "just now" : s < 3600 ? `${Math.floor(s / 60)}m ago` : s < 86400 ? `${Math.floor(s / 3600)}h ago` : `${Math.floor(s / 86400)}d ago`;
};

export async function loadShows(view) {
  let names = [];
  try { names = (await fs.readdir(SHOWS)).filter((n) => n.endsWith(".json")); } catch {}
  const all = [];
  for (const n of names) {
    try { all.push(JSON.parse(await fs.readFile(`${SHOWS}/${n}`, "utf8"))); }
    catch (e) { console.log(`[shows] skipped ${n}: ${e?.message ?? e}`); }
  }
  all.sort((a, b) => String(b.at).localeCompare(String(a.at)));
  view.shows = all;
  // Panels in other copies read the shows from shared state.
  setShared("pipeline.shows", all.slice(0, 30));
  return all;
}

export function watchShows(view, cx) {
  cx.spawn(async (cx) => {
    try { await fs.mkdir(SHOWS, { recursive: true }); } catch {}
    const first = await loadShows(view);
    view.showSeen = first[0]?.at ?? "";
    cx.notify();
    for (;;) {
      try { await watchFolder(SHOWS); } catch { return; }
      const all = await loadShows(view);
      const top = all[0];
      if (top && String(top.at) > String(view.showSeen ?? "")) { view.showSeen = top.at; view.presentShow(top); }
      cx.notify();
    }
  });
}

const find = (id) => (shared("pipeline.shows") ?? []).find((s) => s.id === id);

export function showPage(view, id) {
  const s = find(id);
  const body = !s ? div().p(16).text_size(T.base).text_color(O.mutedFg).child("This show was closed.")
    : s.kind === "url" ? v_flex().p(16).gap(12)
      .child(v_flex().p(16).gap(8).rounded(R.lg).bg(NEUTRAL[800]).border(1).border_color(O.border)
        .child(div().text_size(T.lg).font_semibold().text_color(O.fg).child(s.title))
        .child(div().truncate().text_size(T.sm).text_color(O.mutedFg).child(s.url))
        .when(Boolean(s.note), (el) => el.child(markdown(s.note, `shn-${s.id}`)))
        .child(h_flex().gap(8).pt(4)
          .child(ui.button(`sho-${s.id}`, "Open in browser", { variant: "default", size: "xs", onClick: (cx) => cx.open_url(s.url) }))
          .child(ui.button(`shc-${s.id}`, "Copy link", { variant: "ghost", size: "xs", onClick: (cx) => cx.write_to_clipboard?.(s.url) }))))
    : div().p(16).child(markdown(s.body, `shm-${s.id}`));
  return v_flex().id("show-pane").size_full().min_h(0).bg(NEUTRAL[900]).rounded_b(18).text_color(O.fg)
    .child(div().id("show-scroll").flex_1().min_h(0).overflow_y_scrollbar().child(body));
}

export function showHead(view, id, side, close) {
  const s = find(id);
  const recent = (shared("pipeline.shows") ?? []).slice(0, 10);
  const open = view.showMenu === side;
  return h_flex().size_full().relative().pl(14).pr(6).gap(8).items_center().rounded_t(18).bg(NEUTRAL[900]).border_b(1).border_color(O.border)
    .child(v_flex().flex_1().min_w(0)
      .child(div().truncate().text_size(T.md).font_semibold().text_color(O.fg).child(s?.title ?? "Show"))
      .when(Boolean(s), (el) => el.child(h_flex().gap(4).text_size(T.xs).text_color(O.mutedFg)
        .child(div().id("sh-agent").cursor_pointer().hover((st) => st.text_color(O.fg))
          .on_mouse_down("left", (_e, cx) => { cx.stop_propagation(); if (s.session) { openSession({ id: s.session, title: s.agent }); setShared("pipeline.goScope", { scope: "agents", page: "running", at: Date.now() }); } })
          .child(s.agent))
        .child(div().child(`· ${ago(s.at)}`)))))
    .child(ui.button("sh-recent", "Recent ▾", { variant: "ghost", size: "xs", onClick: (cx) => { view.showMenu = open ? null : side; cx.notify(); } }))
    .child(div().id("sh-close").size(28).flex_none().rounded_full().flex().items_center().justify_center().text_color(O.mutedFg).cursor_pointer()
      .hover((st) => st.bg(NEUTRAL[800]).text_color(O.fg)).tooltip("Close")
      .on_mouse_down("left", (_e, cx) => { cx.stop_propagation(); close(); })
      .child(svg("mods/workspace-chrome/x.svg").size(14)))
    .when(open, (el) => el.child(v_flex().id("sh-menu").absolute().top(44).right(6).w(300).p(6).gap(2).rounded(R.card).bg(O.card)
      .border(1).border_color(O.cardEdge).shadow_lg()
      .children(recent.map((r) => h_flex().id(`shr-${r.id}`).h(36).px(8).gap(8).items_center().rounded(R.md).cursor_pointer()
        .when(r.id === id, (x) => x.bg(O.muted)).hover((st) => st.bg(O.hover))
        .on_mouse_down("left", (_e, cx) => { cx.stop_propagation(); view.showMenu = null; setShared("pipeline.sideOp", { op: "open", side, view: { kind: "show", id: r.id, title: r.title }, at: Date.now() }); })
        .child(div().flex_1().min_w(0).truncate().text_size(T.sm).text_color(O.fg).child(r.title))
        .child(div().flex_none().text_size(T.xs).text_color(O.passive).child(ago(r.at)))))));
}
```

- [ ] **Step 2: Wire into main.js**

1. Import: `import { watchShows, showPage, showHead, SHOWS } from "./shows.js";`
2. In the main copy's init (where desk/sessions load), `watchShows(this, cx);`.
3. Method on the view:

```js
  // An agent's show (hive show): into the right panel, unless Dylan hid it; then the rail gets a dot.
  presentShow(s) {
    if (!dockOpen()) { setShared("pipeline.showsUnseen", (shared("pipeline.showsUnseen") ?? 0) + 1); return; }
    const cur = shared("pipeline.side.right");
    if (cur?.kind === "show" && cur.id === s.id) return; // the open one redraws by itself
    this.openSide("right", { kind: "show", id: s.id, title: s.title });
  }
```

4. `sideBlocks`, next to `kind === "session"`:

```js
    if (view.kind === "show") return {
      bar: { mod: "pipeline-board", props: { paneBar: view, docked: true, side } },
      body: { mod: "pipeline-board", props: { part: "show", show: view.id, side } },
    };
```

5. Both `part === "session"` routing spots get, just before them:
   `if (props()?.part === "show") return showPage(this, props().show);`
6. Top of `paneBar(view, side)`:
   `if (view.kind === "show") return showHead(this, view.id, side, () => { exec("rm", ["-f", `${SHOWS}/${view.id}.json`]); this.closeSide(side); });`
7. Where the right panel is reopened (`reopenRight`), clear the badge: `setShared("pipeline.showsUnseen", 0);`
   and when nothing else is remembered, open the newest show. In the rail's right-panel button, when
   `shared("pipeline.showsUnseen") > 0`, add a small `O.needs` dot with the count.

- [ ] **Step 3: Check** — rsync and `herdr-app check …/pipeline-board` → `check passed`.

- [ ] **Step 4: Try it** — `echo "# Hello\nfrom hive" | hive show --title "Hello" --md -` opens a right
  panel titled Hello; running it again with `--id hello` twice updates in place.

- [ ] **Step 5: Commit** `git add mods/pipeline-board && git commit -m "Board: agents' shows open in the right panel"`

---

### Task 3: The `show-in-hive` skill

**Files:**
- Create: `skills/show-in-hive/SKILL.md`
- Modify: `install.sh` (link `skills/show-in-hive` into `~/.claude/skills/` and `pipeline/bin/hive` into `~/.local/bin/`)

- [ ] **Step 1: SKILL.md**

```markdown
---
name: show-in-hive
description: Show Dylan a document, link or live progress in Hive's right panel (Herdr board) with `hive show`. Use when he asks to see/open/show something, when a reply would be a long document (plan, findings, PR or meeting summary, a Notion page), or to keep a live checklist while doing multi-step work.
---

# Show it in Hive

`hive show` puts something in the right panel of Dylan's Herdr board, next to whatever he's doing.

- Markdown: write it to a temp file (or pipe it) and run `hive show --title "<title>" --md <file|->`.
- A link: `hive show --title "<title>" --url <url> --note "<one line on why it matters>"`.
- Live: pick an id and keep rewriting it: `hive show --id <slug> --title "<title>" --md -` after each step.
- Done with it: `hive close <id>`.

When:
- He asks ("show me", "open it in Hive", "put it in the panel").
- A reply would be a long document: show it, and keep the chat reply to a line or two pointing at it.
- Multi-step work worth watching: one live panel with a checklist, updated as steps finish.

Notion pages: read with the Notion connector (notion-fetch), turn the result into markdown, show that.
Don't show trivial answers, secrets or tokens.
```

- [ ] **Step 2: install.sh** — add:

```bash
mkdir -p ~/.claude/skills ~/.local/bin
ln -sfn "$REPO/skills/show-in-hive" ~/.claude/skills/show-in-hive
ln -sf "$REPO/pipeline/bin/hive" ~/.local/bin/hive
```

(`$REPO` as install.sh already names the repo root.) Run those two `ln` lines now.

- [ ] **Step 3: Commit** `git add skills install.sh && git commit -m "show-in-hive skill: every session knows hive show"`

---

### Task 4: End to end

- [ ] Ask this session to show a Notion doc; it fetches it, runs `hive show`, and the right panel opens with
  the doc, its header naming this session. Hide the right panel, show again: the rail shows a dot;
  reopening the panel shows the newest.
