# Agents Point While They Talk: Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Agents can point at things in Hive's right panel while they talk (`hive look`): text or a control in the web page showing, or lines of a file in a Code tab. Chats started in Hive know they're in Hive and what Dylan has open.

**Architecture:** `hive look` (Python CLI) drops a request in `~/.claude/pipeline/panel/` and waits for the board's answer file. The main pipeline-board copy (panelctl.js) does it: for a page it runs a script in the active web tab through the fork's new `web.eval` command and reads the result from `herdr.web.<id>.eval`; for code it opens a `code` tab drawn by pipeline-board. Chat context goes in the `--append-system-prompt` Hive already passes (sessions.js).

**Tech Stack:** Herdr fork (Rust, objc2 / objc2-web-kit, block2), Herdr mods (GPUI JS: gpui-kit, gpui-base, herdr), Python 3 (`pipeline/bin/hive`, unittest).

Spec: `docs/superpowers/specs/2026-12-04-agent-points-design.md`.

## Global Constraints

- Commit only; never push unless Dylan says so. The fork's commits stay local too (its remote `fork` = dlandman27/herdr-fork, never `origin`).
- Mod edits: build the new content in `<file>.new`, `cp` it to `/tmp/claude-501/chk.mjs` and `node --check` it, then `mv` over the original. Never write the original before the change is checked.
- Install a mod by copying the changed files to `~/.config/herdr-app/mods/pipeline-board/` and running `herdr-app check ~/.config/herdr-app/mods/pipeline-board` (expect `check passed`). Hot reload is unreliable: if a change doesn't show, Dylan restarts Herdr (⌘Q).
- A mod may write files only under its own folder: anything else goes through `exec("/bin/sh", ...)`.
- Fork build: `PATH=$HOME/.local/zig-0.16/zig-aarch64-macos-0.16.0:$HOME/.cargo/bin:$PATH cargo build --release --locked` in `~/Documents/projects/herdr-app` (branch `divider-hover`). Install: back up `~/Applications/Herdr.app/Contents/MacOS/herdr-app` to `~/Applications/herdr-backups/herdr-app-<date>`, copy `target/release/herdr-app` to `Herdr.app/Contents/MacOS/Herdr.new`, `mv` it over `herdr-app`, `codesign --force --sign - ~/Applications/Herdr.app`. Dylan restarts Herdr himself.
- Colours from `look.js` tokens (`O.gold` = `#f2b33d` for marks); fonts `MONO` / `SANS`.
- Other sessions edit these repos: `git add` only the files a task names.
- Commit messages end with `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`.

---

### Task 1: Chats started in Hive know where they are

**Files:**
- Modify: `mods/pipeline-board/sessions.js:184-190` (`CHAT_RULES`), `:208` (`continueSession`), `:230` (`newChat`)

**Interfaces:**
- Consumes: `view.panelState()` (panelctl.js: `{open, tabs: [{n, kind, title, url?, show?, session?, active}]}`), `view.currentRecent()` (topbar.js: `{kind, title}` of the main page, or null).
- Produces: `chatRules(view) -> string[]` (the claude arguments), used by both launch sites.

- [ ] **Step 1: Replace `CHAT_RULES` with `chatRules(view)`**

```js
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
    + "`hive show` shows markdown you write, `hive panel` lists what's open (the show-in-hive skill has the rest). "
    + "When Dylan says he's done with this chat (\"done\", \"close this chat\", \"end it\", \"you can go\"), finish anything in flight, "
    + "reply with a one-line wrap-up, then end your session by running `hc kill $HC_TERMINAL_ID`. Never end it otherwise. "
    + "The conversation stays in Herdr's Chats list, and Continue reopens it." + now,
    // Allowed without asking, and only for its own terminal.
    "--allowedTools", "Bash(hc kill $HC_TERMINAL_ID)"];
}
```

- [ ] **Step 2: Use it at both launch sites**

In `continueSession` and `newChat`, replace `...CHAT_RULES,` with `...chatRules(view),` (both functions already have `view`).

- [ ] **Step 3: Check and install**

```bash
cd ~/Documents/projects/herdr_setup/mods/pipeline-board
grep -n "CHAT_RULES" sessions.js.new   # expect: nothing
cp sessions.js.new /tmp/claude-501/chk.mjs && node --check /tmp/claude-501/chk.mjs && mv sessions.js.new sessions.js
cp sessions.js ~/.config/herdr-app/mods/pipeline-board/ && herdr-app check ~/.config/herdr-app/mods/pipeline-board 2>&1 | grep -v "exec'd"
```
Expected: `check passed`.

- [ ] **Step 4: Verify with a real chat**

Ask Dylan to start a New chat in Hive with a web tab open, and to ask it "what do I have open?". Expected: it names the panel's tabs and the main page without running anything. Or check the process: `ps -ax -o command | grep -m1 "append-system-prompt You are a chat in Hive"` shows the text with the snapshot.

- [ ] **Step 5: Commit**

```bash
cd ~/Documents/projects/herdr_setup && git add mods/pipeline-board/sessions.js
git commit -m "Chats started in Hive know they're in Hive: told to show things in the right panel, and given what's in it and on the main page as they start"
```

---

### Task 2: Fork: `web.eval` runs a script in a web block's page

**Files:**
- Modify: `~/Documents/projects/herdr-app/Cargo.toml` (deps)
- Modify: `~/Documents/projects/herdr-app/src/web.rs` (`run`, `native::Page`, non-mac `Page`, tests)
- Modify: `~/Documents/projects/herdr-app/src/commands.rs:91` (command list)
- Modify: `~/Documents/projects/herdr-app/src/window.rs:3683` (dispatch)

**Interfaces:**
- Produces: command `web.eval {id, js, seq}`; on finishing, shared `herdr.web.<id>.eval = {seq, ok: true, value: "<string>"}` or `{seq, ok: false, error: "<message>"}`. Only string results come back (anything else as `""`).

- [ ] **Step 1: Write the failing test** (web.rs `mod tests`): the shared key for an eval result.

```rust
#[test]
fn eval_results_share_under_the_block() {
    assert_eq!(super::eval_key("dock-web-1"), "herdr.web.dock-web-1.eval");
}
```

- [ ] **Step 2: Run it**

Run: `PATH=$HOME/.local/zig-0.16/zig-aarch64-macos-0.16.0:$HOME/.cargo/bin:$PATH cargo test --release --locked eval_results_share_under_the_block`
Expected: FAIL, `cannot find function eval_key`.

- [ ] **Step 3: Implement**

`Cargo.toml`: add `block2 = "0.6"` beside `objc2 = "0.6"`, and `"NSError"` to `objc2-foundation`'s features. (Cargo.lock already has block2 0.6.2; `--locked` must still pass. If it fails, run `cargo build --release` once without `--locked` and commit Cargo.lock.)

`web.rs`, beside `fn key`:

```rust
pub(crate) fn eval_key(id: &str) -> String {
    format!("herdr.web.{id}.eval")
}
```

`web.rs` `run`: add the arm (the page is looked up as for the others):

```rust
        "web.eval" => {
            let js = args.get("js").and_then(Value::as_str).ok_or("web.eval needs js")?;
            let seq = args.get("seq").cloned().unwrap_or(Value::Null);
            let id = args.get("id").and_then(Value::as_str).unwrap_or_default().to_owned();
            page.eval(js, eval_key(&id), seq);
        }
```

`native::Page` (mac), with `use block2::RcBlock; use objc2::runtime::AnyObject; use objc2_foundation::NSError;` added to the module's imports:

```rust
        /// Runs `js` in the page; its result (a string) is shared as `key` with `seq`.
        pub fn eval(&self, js: &str, key: String, seq: Value) {
            let done = RcBlock::new(move |value: *mut AnyObject, error: *mut NSError| {
                // SAFETY: WebKit passes a live object or null to the main-thread completion handler.
                let out = unsafe {
                    if let Some(e) = error.as_ref() {
                        json!({ "seq": seq, "ok": false, "error": e.localizedDescription().to_string() })
                    } else {
                        let text = value.as_ref().and_then(|v| v.downcast_ref::<NSString>()).map(|s| s.to_string()).unwrap_or_default();
                        json!({ "seq": seq, "ok": true, "value": text })
                    }
                };
                crate::mods::set_shared(key.clone(), out);
            });
            // SAFETY: main thread, live view.
            unsafe { self.web.evaluateJavaScript_completionHandler(&NSString::from_str(js), Some(&done)) };
        }
```

Non-mac `Page`: `pub fn eval(&self, _: &str, _: String, _: Value) {}`.

`commands.rs`, after `web.navigate`:

```rust
    cmd("web.eval", &[opt("id"), req("js"), opt("seq")], "Run a script in a web block's page; its string result is shared as herdr.web.<id>.eval {seq, ok, value|error}."),
```

`window.rs:3683`: add `| "web.eval"` to the arm.

- [ ] **Step 4: Run the tests and build**

Run: `cargo test --release --locked eval_results_share_under_the_block` → PASS. Then `cargo build --release --locked` → finishes without errors. If `commands.rs` has a test listing every command's docs, run `cargo test --release --locked commands` and update it.

- [ ] **Step 5: Install, then verify after Dylan restarts Herdr**

Install per Global Constraints. After the restart, with a web tab active (`hive panel` shows it; its block is `dock-web-<n>`, from `python3 -c` over `~/.config/herdr-app/layouts/pipeline.json` as before):

```bash
herdr-app do web.eval --id dock-web-<n> --js 'document.title' --seq 1
```
Then from a mod or `herdr-app status`-style read of shared state, `herdr.web.dock-web-<n>.eval` is `{seq: 1, ok: true, value: "<the page title>"}`. (If there's no CLI to read shared state, verify through Task 4's `hive look` instead.)

- [ ] **Step 6: Commit (fork)**

```bash
cd ~/Documents/projects/herdr-app && git add Cargo.toml Cargo.lock src/web.rs src/commands.rs src/window.rs
git commit -m "web.eval: run a script in a web block's page; its string result is shared as herdr.web.<id>.eval"
```

---

### Task 3: `hive look` (the CLI and its answer)

**Files:**
- Modify: `pipeline/bin/hive` (docstring, `look()`, `main`)
- Test: `tests/test_hive_look.py` (new)

**Interfaces:**
- Produces: request file `~/.claude/pipeline/panel/req-<stamp>-<rand>.json` with `{"op": "look", "reply": "<rand hex>", "quote": str | None, "say": str | None, "path": abs str | None, "from": int, "to": int, "clear": bool}`. The board answers by writing `panel/ans-<reply>.json` = `{"ok": bool, "msg": str}`. `hive look` prints `msg`, deletes the answer, exits 0 when ok, 1 when not; after `--wait` seconds (default 8) with no answer: `hive look: the board didn't answer (is Herdr open?)`, exit 1.
- A target is code when it matches `^(.+):(\d+)(?:-(\d+))?$` and the path part is an existing file (relative to the cwd, or absolute); anything else is a quote.

- [ ] **Step 1: Write the failing tests**

```python
import importlib.machinery, importlib.util, json, os, shutil, sys, tempfile, threading, time, unittest
REPO = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))

def load(root):
    os.environ["PIPELINE_ROOT"] = root
    loader = importlib.machinery.SourceFileLoader("hive_look_under_test", os.path.join(REPO, "pipeline/bin/hive"))
    mod = importlib.util.module_from_spec(importlib.util.spec_from_loader("hive_look_under_test", loader))
    loader.exec_module(mod)
    return mod

class Look(unittest.TestCase):
    def setUp(self):
        self.root = tempfile.mkdtemp()
        self.addCleanup(shutil.rmtree, self.root, True)
        old = os.environ.get("PIPELINE_ROOT")
        self.addCleanup(lambda: os.environ.__setitem__("PIPELINE_ROOT", old) if old else os.environ.pop("PIPELINE_ROOT", None))
        self.h = load(self.root)
        self.panel = os.path.join(self.root, "panel")

    def answer_with(self, ok, msg):
        """Plays the board: answers the first request that shows up."""
        def run():
            for _ in range(100):
                reqs = [n for n in os.listdir(self.panel)] if os.path.isdir(self.panel) else []
                reqs = [n for n in reqs if n.startswith("req-")]
                if reqs:
                    with open(os.path.join(self.panel, reqs[0])) as f: self.req = json.load(f)
                    with open(os.path.join(self.panel, f"ans-{self.req['reply']}.json"), "w") as f: json.dump({"ok": ok, "msg": msg}, f)
                    return
                time.sleep(0.02)
        t = threading.Thread(target=run); t.start(); return t

    def test_quote_pointed(self):
        t = self.answer_with(True, "pointed")
        self.h.main(["look", "Never completed a deposit", "--say", "This rule"])
        t.join()
        self.assertEqual((self.req["quote"], self.req["say"], self.req["path"]), ("Never completed a deposit", "This rule", None))
        self.assertEqual(os.listdir(self.panel), [], "request and answer both cleaned up")

    def test_not_on_the_page_exits_1(self):
        t = self.answer_with(False, "not on the page: nope")
        with self.assertRaises(SystemExit) as e: self.h.main(["look", "nope"])
        t.join()
        self.assertEqual(e.exception.code, 1)

    def test_code_range(self):
        f = os.path.join(self.root, "a.ts")
        with open(f, "w") as fh: fh.write("x\n" * 80)
        t = self.answer_with(True, "showing a.ts:40-58")
        self.h.main(["look", f"{f}:40-58"])
        t.join()
        self.assertEqual((self.req["path"], self.req["from"], self.req["to"], self.req["quote"]), (f, 40, 58, None))

    def test_code_single_line(self):
        f = os.path.join(self.root, "b.py")
        open(f, "w").close()
        t = self.answer_with(True, "ok"); self.h.main(["look", f"{f}:7"]); t.join()
        self.assertEqual((self.req["from"], self.req["to"]), (7, 7))

    def test_colon_text_that_isnt_a_file_is_a_quote(self):
        t = self.answer_with(True, "pointed"); self.h.main(["look", "Step 2: 10"]); t.join()
        self.assertEqual((self.req["quote"], self.req["path"]), ("Step 2: 10", None))

    def test_clear(self):
        t = self.answer_with(True, "cleared"); self.h.main(["look", "--clear"]); t.join()
        self.assertTrue(self.req["clear"])

    def test_no_answer_times_out(self):
        with self.assertRaises(SystemExit) as e: self.h.main(["look", "x", "--wait", "0.2"])
        self.assertIn("didn't answer", str(e.exception.code))
        self.assertEqual([n for n in os.listdir(self.panel) if n.startswith("req-")], [], "unanswered request withdrawn")

if __name__ == "__main__":
    unittest.main()
```

- [ ] **Step 2: Run them**

Run: `cd ~/Documents/projects/herdr_setup && python3 -m unittest tests.test_hive_look -v`
Expected: FAIL (`invalid choice: 'look'`).

- [ ] **Step 3: Implement**

In `pipeline/bin/hive`, docstring lines after the `panel` ones:

```
  hive look "QUOTE" [--say TEXT]         point at text or a control (button, link, field) on the page showing
  hive look PATH:N[-M]                   show those lines of a file in the panel's Code tab
  hive look --clear                      take the mark away
```

Factor the request writing out of `panel()` into `send(req)` (returns the request path) and use it there, then add:

```python
CODE = re.compile(r"^(.+):(\d+)(?:-(\d+))?$")


def send(req):
    os.makedirs(PANEL, exist_ok=True)
    # Named by time, so the board does them in order.
    path = os.path.join(PANEL, f"req-{datetime.datetime.now().strftime('%Y%m%d%H%M%S%f')}-{uuid.uuid4().hex[:4]}.json")
    fd, tmp = tempfile.mkstemp(dir=PANEL, suffix=".tmp")
    with os.fdopen(fd, "w", encoding="utf-8") as f: json.dump(req, f)
    os.replace(tmp, path)
    return path


def look(a):
    """Point at something in the panel and wait for the board to say it did."""
    req = {"op": "look", "reply": uuid.uuid4().hex[:12], "quote": None, "say": a.say, "path": None, "from": 0, "to": 0, "clear": a.clear}
    if not a.clear:
        if not a.target: sys.exit('hive look "QUOTE" | PATH:N[-M] | --clear')
        m = CODE.match(a.target)
        if m and os.path.isfile(os.path.abspath(m.group(1))):
            lo = int(m.group(2)); hi = int(m.group(3) or lo)
            req.update(path=os.path.abspath(m.group(1)), **{"from": min(lo, hi), "to": max(lo, hi)})
        else:
            req["quote"] = a.target
    sent = send(req)
    ans = os.path.join(PANEL, f"ans-{req['reply']}.json")
    end = time.time() + a.wait
    while time.time() < end:
        try:
            with open(ans, encoding="utf-8") as f: got = json.load(f)
        except (OSError, ValueError):
            time.sleep(0.05); continue
        os.remove(ans)
        print(got.get("msg", ""))
        if not got.get("ok"): sys.exit(1)
        return got
    try: os.remove(sent)
    except OSError: pass
    sys.exit("hive look: the board didn't answer (is Herdr open?)")
```

In `panel()`, replace its inline writing with `send(req)`. Add `time` to the imports. In `main`:

```python
    lk = sub.add_parser("look"); lk.add_argument("target", nargs="?"); lk.add_argument("--say")
    lk.add_argument("--clear", action="store_true"); lk.add_argument("--wait", type=float, default=8.0)
```
and `if a.cmd == "look": return look(a)`.

- [ ] **Step 4: Run all hive tests**

Run: `python3 -m unittest tests.test_hive_look tests.test_hive_show -v`
Expected: all PASS.

- [ ] **Step 5: Commit**

```bash
git add pipeline/bin/hive tests/test_hive_look.py
git commit -m "hive look: point at text, a control or lines of a file in the right panel, and wait for the board to say it did"
```

---

### Task 4: The board points at things on the page showing

**Files:**
- Create: `mods/pipeline-board/look-page.js` (the script that runs inside the page; plain browser JS, not a module)
- Create: `mods/pipeline-board/point.js` (mixin: `lookMethods`)
- Modify: `mods/pipeline-board/panelctl.js` (`watchPanel`, `panelRequests`, `panelDo`: pass `cx`, route `look`)
- Modify: `mods/pipeline-board/main.js` (mix in `lookMethods`, beside `panelCtlMethods`)

**Interfaces:**
- Consumes: `web.eval` / `herdr.web.<id>.eval` (Task 2); request `{op: "look", reply, quote, say, clear, path, from, to}` (Task 3); `activeWeb()`, `rightTabs()` (righttabs.js); `this.showRight()`, `this.dockIsOpen()`, `PANEL` (panelctl.js).
- Produces: `lookDo(r) -> Promise`, `lookAnswer(r, ok, msg)`; Task 5 adds the code branch to `lookDo`.

- [ ] **Step 1: Write `look-page.js`**

It's evaluated as one expression with the arguments appended by the board: the file is a function expression, and the board sends `(<file>)(quote, say)`.

```js
// Runs inside a web page in Hive's right panel (Herdr's web.eval): finds `quote` (a control's label
// first: button, link, menu item, tab, field; else the page's text), scrolls it to the middle and marks
// it with a gold highlighter band (and `say` as a caption). The marks are boxes over the page, redrawn
// each frame from where the match is, so they follow any scrolling and never edit the page.
// quote null: clear the marks. Returns "pointed", "cleared" or "not on the page".
(function (quote, say) {
  const GOLD = "242, 179, 61";
  window.__hiveLook?.stop();
  document.querySelectorAll(".hive-look").forEach((n) => { n.style.opacity = "0"; setTimeout(() => n.remove(), 250); });
  if (quote == null) return "cleared";
  const norm = (s) => String(s ?? "").replace(/\s+/g, " ").trim().toLowerCase();
  const q = norm(quote);
  if (!q) return "not on the page";
  const shown = (el) => {
    const r = el.getBoundingClientRect(), cs = getComputedStyle(el);
    return r.width > 0 && r.height > 0 && cs.visibility !== "hidden" && cs.display !== "none";
  };

  // A control by its label: exact first, then containing.
  const CONTROLS = "button, a, summary, label, input, textarea, select, [role=button], [role=link], [role=menuitem], [role=tab], [role=option], [role=checkbox], [role=switch], [role=treeitem]";
  const labels = (el) => [el.getAttribute("aria-label"), el.getAttribute("title"), el.getAttribute("placeholder"), el.innerText, el.value].map(norm).filter(Boolean);
  const controls = [...document.querySelectorAll(CONTROLS)].filter(shown);
  const control = controls.find((el) => labels(el).includes(q)) ?? controls.find((el) => labels(el).some((l) => l.includes(q) && l.length < q.length * 3));

  // Else the text: the page's visible text, whitespace loosened, mapped back to its text nodes.
  let range = null;
  if (!control) {
    const walk = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
    const nodes = [];
    let flat = "";
    const at = []; // at[i]: [text node, offset] of flat[i]
    for (let n; (n = walk.nextNode());) {
      if (!n.parentElement || !shown(n.parentElement)) continue;
      nodes.push(n);
      for (let i = 0; i < n.data.length; i++) {
        const c = n.data[i];
        if (/\s/.test(c)) { if (!flat || flat.endsWith(" ")) continue; flat += " "; }
        else flat += c.toLowerCase();
        at.push([n, i]);
      }
      if (flat && !flat.endsWith(" ")) { flat += " "; at.push([n, n.data.length]); }
    }
    const i = flat.indexOf(q);
    if (i < 0) return "not on the page";
    const [sn, so] = at[i], [en, eo] = at[i + q.length - 1];
    range = document.createRange();
    range.setStart(sn, so);
    range.setEnd(en, Math.min(eo + 1, en.data.length));
  }

  (control ?? range.startContainer.parentElement).scrollIntoView({ block: "center", behavior: "smooth" });

  // The marks: one band per line of the match (a control: one box round it), and the caption under the first.
  const layer = document.createElement("div");
  layer.className = "hive-look";
  layer.style.cssText = "position:fixed;inset:0;pointer-events:none;z-index:2147483647;transition:opacity .25s;";
  document.documentElement.appendChild(layer);
  const tag = say ? document.createElement("div") : null;
  if (tag) {
    tag.textContent = say;
    tag.style.cssText = "position:fixed;max-width:320px;padding:6px 10px;border-radius:8px;background:#262626;color:#fafafa;"
      + "font:500 13px/1.35 -apple-system,system-ui,sans-serif;box-shadow:0 6px 20px rgba(0,0,0,.35);border:1px solid rgba(" + GOLD + ",.6);";
    layer.appendChild(tag);
  }
  const start = performance.now();
  let frame = 0, live = true;
  const draw = () => {
    if (!live) return;
    const rects = control ? [control.getBoundingClientRect()] : [...range.getClientRects()];
    const pulse = Math.max(0, 1 - (performance.now() - start) / 900); // a short pulse, then steady
    [...layer.querySelectorAll(".hive-band")].forEach((b) => b.remove());
    for (const r of rects) {
      if (r.width < 1) continue;
      const b = document.createElement("div");
      b.className = "hive-band";
      const pad = control ? 4 : 2;
      b.style.cssText = `position:fixed;left:${r.left - pad}px;top:${r.top - pad}px;width:${r.width + pad * 2}px;height:${r.height + pad * 2}px;`
        + `border-radius:${control ? 8 : 3}px;background:rgba(${GOLD},${control ? 0.12 : 0.32});`
        + `box-shadow:0 0 0 ${control ? 2 : 0}px rgba(${GOLD},.9),0 0 ${pulse * 18}px ${pulse * 6}px rgba(${GOLD},${pulse * 0.6});`;
      layer.insertBefore(b, tag);
    }
    const first = rects.find((r) => r.width >= 1);
    if (tag && first) { tag.style.left = `${Math.max(8, first.left)}px`; tag.style.top = `${first.bottom + 8}px`; }
    frame = requestAnimationFrame(draw);
  };
  draw();
  window.__hiveLook = { stop() { live = false; cancelAnimationFrame(frame); } };
  return "pointed";
})
```

- [ ] **Step 2: Write `point.js`** (not `look.js`: that's the design tokens)

```js
// hive look on the board: points at something in the right panel and answers the agent that asked.
// A page: look-page.js runs in the web tab showing (Herdr's web.eval), which marks the quote and says
// whether it found it. Mixed into PipelineBoard by main.js; only the main copy runs it (panelctl.js).
import { exec, home, run, shared } from "herdr";
import { readFile } from "fs/promises";
import { activeWeb } from "./righttabs.js";
import { PANEL } from "./panelctl.js";

const PAGE_JS = `${home()}/.config/herdr-app/mods/pipeline-board/look-page.js`;
const pause = (ms) => exec("/bin/sleep", [String(ms / 1000)]).catch(() => {});

export const lookMethods = {
  // The agent's answer: panel/ans-<reply>.json (through the shell: a mod writes only in its own folder).
  lookAnswer(r, ok, msg) {
    if (!r.reply) return;
    const body = JSON.stringify({ ok, msg });
    return exec("/bin/sh", ["-c", 'printf %s "$1" > "$0.tmp" && mv "$0.tmp" "$0"', `${PANEL}/ans-${r.reply}.json`, body]).catch(() => {});
  },

  async lookDo(r) {
    if (!this.dockIsOpen()) await this.showRight();
    const id = activeWeb();
    if (!id) return this.lookAnswer(r, false, "no web page showing (hive panel open <url> first)");
    // A page still loading (just opened) gets up to 5s.
    for (let i = 0; i < 50 && shared(`herdr.web.${id}`)?.loading; i++) await pause(100);
    this.lookJs ??= await readFile(PAGE_JS, "utf8");
    const seq = Date.now();
    const args = r.clear ? "null, null" : `${JSON.stringify(r.quote)}, ${JSON.stringify(r.say ?? null)}`;
    run("web.eval", { id, js: `(${this.lookJs})(${args})`, seq });
    for (let i = 0; i < 30; i++) {
      await pause(100);
      const e = shared(`herdr.web.${id}.eval`);
      if (e?.seq !== seq) continue;
      if (!e.ok) return this.lookAnswer(r, false, `the page said no: ${e.error}`);
      return this.lookAnswer(r, e.value !== "not on the page", e.value === "not on the page" ? `not on the page: ${r.quote}` : e.value);
    }
    return this.lookAnswer(r, false, "the page didn't answer (is this Herdr new enough for web.eval?)");
  },
};
```

- [ ] **Step 3: Route `look` in panelctl.js and mix it in**

In `panelDo`, first line after `const url = ...`:

```js
    if (r.op === "look") return this.lookDo(r);
```

In `main.js`, import `{ lookMethods } from "./point.js"` and add `lookMethods` to the same `Object.assign(PipelineBoard.prototype, ...)` list that has `panelCtlMethods`.

- [ ] **Step 4: Check and install**

```bash
cd ~/Documents/projects/herdr_setup/mods/pipeline-board
node -e 'new Function("return " + require("fs").readFileSync("look-page.js","utf8"))' && echo page-ok
for f in point panelctl main; do cp $f.js.new /tmp/claude-501/chk.mjs && node --check /tmp/claude-501/chk.mjs && mv $f.js.new $f.js; done   # point.js: write it as point.js.new first too
cp look-page.js point.js panelctl.js main.js ~/.config/herdr-app/mods/pipeline-board/ && herdr-app check ~/.config/herdr-app/mods/pipeline-board 2>&1 | grep -v "exec'd"
```
Expected: `page-ok`, `check passed`.

- [ ] **Step 5: Verify against the Notion tab** (after Task 2's Herdr restart)

```bash
H=~/.claude/pipeline/bin/hive
$H panel select 2                                    # the Notion tab
$H look "Removing the FTD Gate" --say "The PRD's title"; echo "exit $?"   # expect: pointed, exit 0; gold band + caption on screen
$H look "a sentence that is not there"; echo "exit $?"                   # expect: not on the page: …, exit 1
$H look "Share"; echo "exit $?"                                           # a control: Notion's Share button outlined
$H look --clear                                                          # expect: cleared; marks fade
$H panel select 1; $H look "anything"; echo "exit $?"                     # the show tab: no web page showing, exit 1
```
Ask Dylan whether the mark and caption look right (no screenshots without asking).

- [ ] **Step 6: Commit**

```bash
cd ~/Documents/projects/herdr_setup && git add mods/pipeline-board/look-page.js mods/pipeline-board/point.js mods/pipeline-board/panelctl.js mods/pipeline-board/main.js
git commit -m "hive look on pages: the board marks the quote (or the control it names) in the web tab showing, with a caption, and tells the agent whether it found it"
```

---

### Task 5: The Code tab

**Files:**
- Create: `mods/pipeline-board/codetab.js` (mixin `codeTabMethods`: `codePage(cx)`)
- Modify: `mods/pipeline-board/righttabs.js` (`tabKey`, `ICON`, `titleOfTab`, `showRight` body for `code`)
- Modify: `mods/pipeline-board/point.js` (`lookDo`: code branch)
- Modify: `mods/pipeline-board/main.js` (the two `part === "show"` render sites at :884 and :1019: add `part === "code"`; mix in `codeTabMethods`)

**Interfaces:**
- Consumes: request `{path, from, to}` (Task 3); `this.addTab(view)`, `this.showRight()`.
- Produces: tab view `{kind: "code", path, from, to, n}`; tab key `"code"` (one Code tab); block content `{mod: "pipeline-board", props: {part: "code", path, from, to, n, side: "right"}}`.

- [ ] **Step 1: The tab plumbing in righttabs.js**

```js
// tabKey, before `return v.kind;`:
  if (v.kind === "code") return "code"; // one Code tab: another look moves it
// ICON: add
  code: "workspace-chrome/file-text",
// titleOfTab: before `: v.title ?? v.page ?? "Tab"`:
  : v.kind === "code" ? `${String(v.path).split("/").pop()}:${v.from}${v.to !== v.from ? `-${v.to}` : ""}`
// showRight's body chain, before the `sim` line:
      : v.kind === "code" ? { mod: "pipeline-board", props: { part: "code", path: v.path, from: v.from, to: v.to, n: v.n, side: "right" } }
```

- [ ] **Step 2: `codetab.js`**

```js
// The right panel's Code tab (hive look PATH:N-M): the file as it is on disk, line numbers, the lines an
// agent is pointing at on a gold band, scrolled near the top third. Mixed into PipelineBoard.
import { div } from "gpui-kit";
import { v_flex, h_flex, ScrollHandle } from "gpui-base";
import { props } from "herdr";
import { readFile } from "fs/promises";
import { O, T, MONO, N as NEUTRAL } from "./look.js";

const WINDOW = 2000; // lines shown of a long file, round the range
const LONG = 5000;

export const codeTabMethods = {
  codePage(cx) {
    const { path, from = 1, to = from, n } = props() ?? {};
    // Read again for each look (n), so edits since show.
    if (this.codeFor !== `${path}|${n}`) {
      this.codeFor = `${path}|${n}`;
      this.codeLines = null;
      this.codeErr = null;
      this.codeScroll ??= ScrollHandle.new();
      cx.spawn(async (cx) => {
        try { this.codeLines = (await readFile(path, "utf8")).split("\n"); } catch (e) { this.codeErr = String(e?.message ?? e); }
        this.codeScrolled = false;
        cx.notify();
      });
    }
    const lines = this.codeLines;
    const head = div().flex_none().px(14).py(8).border_b(1).border_color(O.border).truncate().text_size(T.xs).font_family(MONO).text_color(O.mutedFg)
      .child(`${path}  ${from}${to !== from ? `–${to}` : ""}`);
    if (!lines) return v_flex().size_full().bg(NEUTRAL[900]).rounded_b(18).child(head)
      .child(div().p(16).text_size(T.sm).text_color(O.mutedFg).child(this.codeErr ? `Couldn't read it: ${this.codeErr}` : "Loading…"));
    const lo = lines.length > LONG ? Math.max(1, from - WINDOW / 2) : 1;
    const hi = lines.length > LONG ? Math.min(lines.length, lo + WINDOW - 1) : lines.length;
    const width = String(hi).length * 8 + 16;
    const rows = [];
    for (let i = lo; i <= hi; i++) {
      const on = i >= from && i <= to;
      rows.push(h_flex().id(`cl-${i}`).flex_none().min_h(20).items_start()
        .when(on, (el) => el.bg(O.gold + "26").border_l(2).border_color(O.gold))
        .when(!on, (el) => el.border_l(2).border_color("#00000000"))
        .child(div().flex_none().w(width).pr(12).text_right().text_color(on ? O.gold : O.passive).child(String(i)))
        .child(div().flex_1().min_w(0).overflow_hidden().whitespace_nowrap().text_color(O.fg)
          .child(lines[i - 1].replace(/\t/g, "    ").replace(/ /g, " ") || " ")));
    }
    // Once per look: the range's first line near the top third.
    if (!this.codeScrolled) { this.codeScrolled = true; this.codeScroll.scroll_to_item(Math.max(0, from - lo - 8)); }
    return v_flex().size_full().min_h(0).bg(NEUTRAL[900]).rounded_b(18).child(head)
      .child(v_flex().id("code-lines").flex_1().min_h(0).py(6).overflow_y_scrollbar().track_scroll(this.codeScroll)
        .font_family(MONO).text_size(T.sm).children(rows));
  },
};
```

- [ ] **Step 3: Render it and answer for it**

`main.js`, at both sites (:884 and :1019), after the `part === "show"` line:

```js
    if (props()?.part === "code") return this.codePage(cx);
```
and add `codeTabMethods` (import from `./codetab.js`) to the mixin list.

`point.js` `lookDo`, first lines:

```js
    if (r.path) {
      this.addTab({ kind: "code", path: r.path, from: r.from, to: r.to, n: Date.now() });
      await this.showRight();
      return this.lookAnswer(r, true, `showing ${r.path.split("/").pop()}:${r.from}${r.to !== r.from ? `-${r.to}` : ""}`);
    }
```

- [ ] **Step 4: Check and install** (each changed file via `.new` + `node --check` + `mv`), copy `codetab.js righttabs.js point.js main.js` to the installed mod, `herdr-app check` → `check passed`.

- [ ] **Step 5: Verify**

```bash
cd ~/Documents/projects/herdr_setup && H=~/.claude/pipeline/bin/hive
$H look mods/pipeline-board/panelctl.js:66-92; echo "exit $?"   # expect: showing panelctl.js:66-92, exit 0
$H look mods/pipeline-board/panelctl.js:31-40                     # same tab, band moves
$H look pipeline/bin/hive:1-20                                    # same tab, other file
$H panel                                                          # one [code] tab
```
Ask Dylan whether the band and scroll position look right.

- [ ] **Step 6: Commit**

```bash
git add mods/pipeline-board/codetab.js mods/pipeline-board/righttabs.js mods/pipeline-board/point.js mods/pipeline-board/main.js
git commit -m "hive look on code: one Code tab in the right panel shows the file from disk with the lines pointed at on a gold band"
```

---

### Task 6: Teach agents to walk Dylan through things

**Files:**
- Modify: `skills/show-in-hive/SKILL.md` (new section)
- Modify: `mods/pipeline-board/sessions.js` (`chatRules`: mention `hive look`)

- [ ] **Step 1: Add to `skills/show-in-hive/SKILL.md`**

```markdown
## Walk me through it (`hive look`)

When you explain a doc, a page or code, or Dylan asks "show me how to …", point at each thing as you
talk about it: Dylan reads your words while the panel shows the spot.

- Open the page first (`hive panel open <url>`); for code, `hive look path:N-M` opens the Code tab itself.
- Then, per idea or step: `hive look "<exact words on the page>"` (or a button/menu/field's label, or
  `path:N-M`), then explain it. Add `--say "<short instruction>"` for a how-to step ("Click this").
- Copy quotes from the page, never paraphrase. On `not on the page`, try a shorter quote; don't claim
  you pointed.
- A how-to goes one step per reply: point, say what to do, and wait for Dylan (or check `hive panel` for
  the page he's on) before the next. You point; he clicks.
- `hive look --clear` when you're done.
```

- [ ] **Step 2: `chatRules`**: in the sentence listing commands, after `` `hive show` shows markdown you write, `` add `` `hive look "<words on the page>"` or `hive look path:N-M` points at the spot while you explain it, ``.

- [ ] **Step 3: Check, install, verify** (`node --check` via chk.mjs, copy sessions.js, `herdr-app check`). Verify: a New chat in Hive asked "walk me through the PRD in my panel" points with `hive look` as it explains.

- [ ] **Step 4: Commit**

```bash
git add skills/show-in-hive/SKILL.md mods/pipeline-board/sessions.js
git commit -m "show-in-hive: walk me through it (hive look), for docs, code and show-me-how-to"
```
