# Command center, slice 1: Inbox Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A Home → Inbox in Hive that lists PRs from today's Slack PR review thread, Slack mentions and DMs, Linear notifications and bot questions, with a reading pane, Done/Snooze, and Approve (which also reacts ✅ in the thread).

**Architecture:** A new Python tool `pipeline/bin/desk` collects items from each source into `~/.claude/pipeline/desk.json` (one function per source, failures kept per source) and runs actions (`desk act …`). The board's main copy runs `desk sync` every 60 s; a new `mods/pipeline-board/home.js` draws Home's Inbox (list + reading pane) from that file. `main.js` only adds Home to the switcher, the routing and the timer.

**Tech Stack:** Python 3 stdlib (urllib, json, subprocess), `gh` CLI, macOS `security` keychain, Herdr mod JS (gpui-kit).

## Global Constraints

- Secrets live in the macOS keychain: `herdr-slack` (Slack user token, `xoxp-…`), `herdr-linear` (exists). Never written to files or printed.
- Dylan's Slack user id: `U093DFW90SZ`. GitHub login: `dylan-chalkboard`.
- PR review thread: channel `C0BM1L5F284` (#platform), parent posted by bot "Daily PR Review Platform" at 09:00 weekdays, text contains `PR review thread`. PRs = GitHub PR links in replies, minus replies Dylan posted and replies Dylan reacted `white_check_mark` to.
- One failing source never fails `desk sync`; it keeps its last items and records `{"error", "at"}`.
- Item shape (every source): `{"id", "source", "group", "who", "where", "title", "preview", "at", "url", "urgent", "meta"}`; `group` is `reply` | `review` | `fyi`; `at` is an ISO-8601 UTC string.
- Files: `~/.claude/pipeline/desk.json` (items + per-source status), `~/.claude/pipeline/desk-state.json` (done / snoozed by id).

---

## File structure

- Create `pipeline/bin/desk`: the collector and actions (sources, merge, clearing, actions, setup).
- Create `tests/test_desk.py`: unit tests with recorded API payloads.
- Create `mods/pipeline-board/home.js`: Home's Inbox page (list, filters, reading pane).
- Modify `mods/pipeline-board/main.js`: Home in the switcher and routing, the sync timer, Home's bottom-bar pages.
- Modify `install.sh`: nothing to install (bin is symlinked); add a `desk setup` hint line.

---

### Task 1: `desk` core — items, state, merge and clearing

**Files:**
- Create: `pipeline/bin/desk`
- Test: `tests/test_desk.py`

**Interfaces:**
- Produces: `load_state() -> dict`, `save_state(st)`, `visible(items, state, now) -> list` (drops done unless newer, drops snoozed until due), `merge(prev, results) -> dict` where `results` maps source name → `list[item]` or an `Exception`; returns `{"items": [...], "sources": {name: {"ok": bool, "error": str|None, "at": iso}}}`; `cmd_sync()`; `cmd_act(args)` for `done|undone|snooze <id> [until-iso]`.

- [ ] **Step 1: Write the failing tests**

```python
# tests/test_desk.py
import importlib.machinery, importlib.util, os, tempfile, unittest
REPO = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))

def load_desk(root):
    os.environ["PIPELINE_ROOT"] = root
    loader = importlib.machinery.SourceFileLoader("desk_under_test", os.path.join(REPO, "pipeline/bin/desk"))
    mod = importlib.util.module_from_spec(importlib.util.spec_from_loader("desk_under_test", loader))
    loader.exec_module(mod)
    return mod

def item(i, at="2026-11-19T14:00:00Z", **kw):
    return {"id": i, "source": "slack", "group": "reply", "who": "Sam", "where": "#platform", "title": "", "preview": "hi",
            "at": at, "url": "", "urgent": False, "meta": {}, **kw}

class Core(unittest.TestCase):
    def setUp(self):
        self.root = tempfile.mkdtemp(); self.d = load_desk(self.root)

    def test_merge_keeps_last_items_of_a_failing_source(self):
        prev = {"items": [item("slack:1")], "sources": {"slack": {"ok": True, "error": None, "at": "x"}}}
        out = self.d.merge(prev, {"slack": RuntimeError("token expired"), "linear": [item("linear:A", source="linear")]})
        self.assertEqual({i["id"] for i in out["items"]}, {"slack:1", "linear:A"})
        self.assertFalse(out["sources"]["slack"]["ok"]); self.assertIn("token expired", out["sources"]["slack"]["error"])

    def test_done_hides_until_something_newer(self):
        st = {"done": {"slack:1": "2026-11-19T14:00:00Z"}, "snooze": {}}
        self.assertEqual(self.d.visible([item("slack:1")], st, "2026-11-19T15:00:00Z"), [])
        newer = item("slack:1", at="2026-11-19T16:00:00Z")
        self.assertEqual(len(self.d.visible([newer], st, "2026-11-19T17:00:00Z")), 1)

    def test_snooze_hides_until_due(self):
        st = {"done": {}, "snooze": {"slack:1": "2026-11-19T18:00:00Z"}}
        self.assertEqual(self.d.visible([item("slack:1")], st, "2026-11-19T17:00:00Z"), [])
        self.assertEqual(len(self.d.visible([item("slack:1")], st, "2026-11-19T18:30:00Z")), 1)

if __name__ == "__main__":
    unittest.main()
```

- [ ] **Step 2: Run to verify they fail**

Run: `python3 -m unittest tests/test_desk.py -v`
Expected: FAIL (`pipeline/bin/desk` not found).

- [ ] **Step 3: Implement the core**

```python
#!/usr/bin/env python3
"""desk: Dylan's command center. Collects what's waiting on him (the Slack PR review thread, Slack
mentions and DMs, Linear notifications, bot questions) into desk.json for the board, and runs actions.
  desk sync                       refresh every source into desk.json (one failing source keeps its last items)
  desk list                       the visible items (done and snoozed left out), as JSON
  desk act done|undone <id>       hide an item until something newer happens on it, or bring it back
  desk act snooze <id> <iso>      hide an item until a time
  desk setup                      store the Slack token in the keychain"""
import json, os, re, subprocess, sys, urllib.parse, urllib.request
from datetime import datetime, timezone

ROOT = os.environ.get("PIPELINE_ROOT") or os.path.expanduser("~/.claude/pipeline")
DESK = os.path.join(ROOT, "desk.json")
STATE = os.path.join(ROOT, "desk-state.json")
ME_SLACK, ME_GH = "U093DFW90SZ", "dylan-chalkboard"
PR_CHANNEL = "C0BM1L5F284"

def now_iso():
    return datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")

def read_json(path, default):
    try:
        with open(path) as f: return json.load(f)
    except (OSError, json.JSONDecodeError): return default

def write_json(path, data):
    tmp = path + ".tmp"
    with open(tmp, "w") as f: json.dump(data, f, indent=1)
    os.replace(tmp, path)

def load_state():
    st = read_json(STATE, {}); st.setdefault("done", {}); st.setdefault("snooze", {}); return st

def save_state(st): write_json(STATE, st)

def visible(items, st, now):
    out = []
    for it in items:
        done = st["done"].get(it["id"])
        if done and it["at"] <= done: continue
        until = st["snooze"].get(it["id"])
        if until and now < until: continue
        out.append(it)
    return sorted(out, key=lambda x: x["at"], reverse=True)

def merge(prev, results):
    old = {}
    for it in prev.get("items", []): old.setdefault(it["source"], []).append(it)
    items, sources = [], {}
    for name, res in results.items():
        if isinstance(res, Exception):
            items += old.get(name, [])
            sources[name] = {"ok": False, "error": str(res), "at": (prev.get("sources", {}).get(name) or {}).get("at")}
        else:
            items += res
            sources[name] = {"ok": True, "error": None, "at": now_iso()}
    return {"items": items, "sources": sources}

SOURCES = {}  # name -> function() -> list[item]; filled by the source tasks

def cmd_sync(_args=None):
    results = {}
    for name, fn in SOURCES.items():
        try: results[name] = fn()
        except Exception as e: results[name] = e  # one source failing never fails the sync
    data = merge(read_json(DESK, {}), results)
    data["at"] = now_iso()
    write_json(DESK, data)
    print(json.dumps({"items": len(data["items"]), "sources": data["sources"]}))

def cmd_list(_args=None):
    data = read_json(DESK, {"items": [], "sources": {}})
    print(json.dumps({**data, "items": visible(data["items"], load_state(), now_iso())}, indent=1))

def cmd_act(args):
    if len(args) < 2: sys.exit("desk act <action> <id> …")
    act, iid, rest = args[0], args[1], args[2:]
    st = load_state()
    if act == "done":
        item = next((i for i in read_json(DESK, {}).get("items", []) if i["id"] == iid), None)
        st["done"][iid] = item["at"] if item else now_iso(); st["snooze"].pop(iid, None)
    elif act == "undone":
        st["done"].pop(iid, None); st["snooze"].pop(iid, None)
    elif act == "snooze":
        st["snooze"][iid] = rest[0] if rest else now_iso()
    elif act in ACTIONS:
        ACTIONS[act](iid, rest); return
    else: sys.exit(f"unknown action {act}")
    save_state(st); print(json.dumps({"ok": True}))

ACTIONS = {}  # filled by the action task

COMMANDS = {"sync": cmd_sync, "list": cmd_list, "act": cmd_act}

if __name__ == "__main__":
    a = sys.argv[1:]
    if not a or a[0] not in COMMANDS: print(__doc__); sys.exit(0 if not a else 1)
    COMMANDS[a[0]](a[1:])
```

Then `chmod +x pipeline/bin/desk`.

- [ ] **Step 4: Run to verify they pass**

Run: `python3 -m unittest tests/test_desk.py -v`
Expected: 3 tests, OK.

- [ ] **Step 5: Commit** — `git add pipeline/bin/desk tests/test_desk.py && git commit -m "desk: core items, state, merge and clearing"`

---

### Task 2: Slack sources — the PR review thread, mentions and DMs

**Files:** Modify `pipeline/bin/desk`; Test `tests/test_desk.py`

**Interfaces:**
- Consumes: `SOURCES`, item shape.
- Produces: `slack(method, **params) -> dict` (GET to `https://slack.com/api/<method>` with the keychain token; raises on `ok: false`), `pr_items(parent, replies) -> list` (pure), `src_pr_thread()`, `src_slack()`; registers `SOURCES["prs"]`, `SOURCES["slack"]`.

Rules:
- Thread: the newest message in `C0BM1L5F284` (last 4 days) whose text contains `PR review thread`; replies via `conversations.replies`.
- A reply yields one item per GitHub PR link (`https://github.com/<owner>/<repo>/pull/<n>`), unless the reply's `user` is `U093DFW90SZ` or its reactions include `white_check_mark` with `U093DFW90SZ` in `users`. Item: `id "pr:<owner>/<repo>#<n>"`, `group "review"`, `urgent True`, `who` = poster's name (`users.info`, cached per run), `where "<repo> #<n>"`, `title` = first line of the unfurl text (`attachments[0].title` or `text`), `url` = the PR link, `meta {"channel", "thread_ts", "reply_ts", "repo", "number"}`.
- Mentions: `search.messages` query `<@U093DFW90SZ> after:<yesterday>`; DMs: `search.messages` query `is:dm -from:<@U093DFW90SZ> after:<yesterday>`. A hit is handled (dropped) when Dylan has a later message in the same conversation/thread (`conversations.replies` for threads, `conversations.history` `oldest=<ts>` for channels and DMs). Item: `id "slack:<channel>/<ts>"`, `group "reply"`, `urgent` = it's a DM, `where` = `#<channel name>` or `DM`, `preview` = text with `<@U…>` mentions left as is, `meta {"channel", "ts", "thread_ts"}`.

- [ ] **Step 1: Failing test for `pr_items`**

```python
class Prs(unittest.TestCase):
    def setUp(self): self.d = load_desk(tempfile.mkdtemp())

    def test_pr_items_skip_mine_and_reviewed(self):
        parent = {"ts": "100.1"}
        replies = [parent,
            {"ts": "100.2", "user": "U1", "text": "<https://github.com/ChalkboardHQ/cb-dfs-api/pull/2436|link>", "reactions": []},
            {"ts": "100.3", "user": "U1", "text": "<https://github.com/ChalkboardHQ/infra-application/pull/3566>",
             "reactions": [{"name": "white_check_mark", "users": ["U093DFW90SZ"]}]},
            {"ts": "100.4", "user": "U093DFW90SZ", "text": "<https://github.com/ChalkboardHQ/x/pull/1>"}]
        out = self.d.pr_items(parent, replies, names={"U1": "Ana"})
        self.assertEqual([i["id"] for i in out], ["pr:ChalkboardHQ/cb-dfs-api#2436"])
        self.assertEqual(out[0]["group"], "review"); self.assertEqual(out[0]["who"], "Ana")
```

- [ ] **Step 2: Run** `python3 -m unittest tests/test_desk.py -v` — Expected: FAIL (`pr_items` missing).

- [ ] **Step 3: Implement** (above `COMMANDS`):

```python
PR_RE = re.compile(r"https://github\.com/([\w.-]+)/([\w.-]+)/pull/(\d+)")

def secret(name):
    r = subprocess.run(["security", "find-generic-password", "-s", name, "-w"], capture_output=True, text=True)
    if r.returncode != 0 or not r.stdout.strip(): raise RuntimeError(f"not connected: run `desk setup` ({name})")
    return r.stdout.strip()

def slack(method, post=False, **params):
    tok = secret("herdr-slack")
    data = urllib.parse.urlencode(params).encode() if post else None
    url = f"https://slack.com/api/{method}" + ("" if post else "?" + urllib.parse.urlencode(params))
    req = urllib.request.Request(url, data=data, headers={"Authorization": f"Bearer {tok}"})
    with urllib.request.urlopen(req, timeout=20) as r: body = json.load(r)
    if not body.get("ok"): raise RuntimeError(f"slack {method}: {body.get('error')}")
    return body

def ts_iso(ts): return datetime.fromtimestamp(float(ts), timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")

def pr_items(parent, replies, names):
    out = []
    for m in replies:
        if m.get("ts") == parent.get("ts") or m.get("user") == ME_SLACK: continue
        if any(r.get("name") == "white_check_mark" and ME_SLACK in (r.get("users") or []) for r in m.get("reactions") or []): continue
        title = ((m.get("attachments") or [{}])[0].get("title") or "").strip()
        for owner, repo, num in dict.fromkeys(PR_RE.findall(m.get("text") or "")):
            out.append({"id": f"pr:{owner}/{repo}#{num}", "source": "prs", "group": "review", "who": names.get(m.get("user"), "someone"),
                        "where": f"{repo} #{num}", "title": title or f"{repo} #{num}", "preview": title, "at": ts_iso(m["ts"]),
                        "url": f"https://github.com/{owner}/{repo}/pull/{num}", "urgent": True,
                        "meta": {"channel": PR_CHANNEL, "thread_ts": parent["ts"], "reply_ts": m["ts"], "repo": f"{owner}/{repo}", "number": int(num)}})
    return out

def user_names(ids):
    names = {}
    for u in set(filter(None, ids)):
        try: p = slack("users.info", user=u)["user"]; names[u] = p.get("real_name") or p.get("name") or u
        except Exception: names[u] = u
    return names

def src_pr_thread():
    oldest = str(datetime.now(timezone.utc).timestamp() - 4 * 86400)
    hist = slack("conversations.history", channel=PR_CHANNEL, oldest=oldest, limit=200)["messages"]
    parent = next((m for m in hist if "PR review thread" in (m.get("text") or "")), None)  # history is newest first
    if not parent: return []
    replies = slack("conversations.replies", channel=PR_CHANNEL, ts=parent["ts"], limit=200)["messages"]
    return pr_items(parent, replies, user_names(m.get("user") for m in replies))

def replied_after(channel, ts, thread_ts):
    msgs = (slack("conversations.replies", channel=channel, ts=thread_ts, oldest=ts, limit=100)["messages"] if thread_ts
            else slack("conversations.history", channel=channel, oldest=ts, limit=100)["messages"])
    return any(m.get("user") == ME_SLACK and float(m["ts"]) > float(ts) for m in msgs)

def src_slack():
    day = datetime.fromtimestamp(datetime.now(timezone.utc).timestamp() - 86400, timezone.utc).strftime("%Y-%m-%d")
    hits = []
    for q, dm in ((f"<@{ME_SLACK}> after:{day}", False), (f"is:dm -from:<@{ME_SLACK}> after:{day}", True)):
        hits += [(m, dm) for m in slack("search.messages", query=q, count=50, sort="timestamp")["messages"]["matches"]]
    names, out, seen = user_names(m.get("user") for m, _ in hits), [], set()
    for m, dm in hits:
        ch = (m.get("channel") or {}); cid = ch.get("id"); key = f"slack:{cid}/{m['ts']}"
        if key in seen or m.get("user") == ME_SLACK: continue
        seen.add(key)
        thread = re.search(r"thread_ts=([\d.]+)", m.get("permalink") or "")
        thread_ts = thread.group(1) if thread else None
        if replied_after(cid, m["ts"], thread_ts or (m["ts"] if not dm else None)): continue
        out.append({"id": key, "source": "slack", "group": "reply", "who": names.get(m.get("user"), m.get("username") or "someone"),
                    "where": "DM" if dm or ch.get("is_im") else f"#{ch.get('name')}", "title": "", "preview": (m.get("text") or "")[:300],
                    "at": ts_iso(m["ts"]), "url": m.get("permalink") or "", "urgent": bool(dm or ch.get("is_im")),
                    "meta": {"channel": cid, "ts": m["ts"], "thread_ts": thread_ts}})
    return out

SOURCES["prs"] = src_pr_thread
SOURCES["slack"] = src_slack
```

- [ ] **Step 4: Run** `python3 -m unittest tests/test_desk.py -v` — Expected: 4 tests OK.
- [ ] **Step 5: Commit** — `git commit -am "desk: Slack PR review thread, mentions and DMs"`

---

### Task 3: Linear notifications and bot questions

**Files:** Modify `pipeline/bin/desk`; Test `tests/test_desk.py`

**Interfaces:** Produces `linear_items(nodes) -> list` (pure), `src_linear()`, `src_bots()`; registers `SOURCES["linear"]`, `SOURCES["bots"]`.

Rules: Linear `notifications(first: 50)` where `readAt` and `archivedAt` are null; `IssueNotification` → item `id "linear:<notification id>"`, `group` `reply` for `issueMention`/`issueCommentMention`/`issueNewComment`, else `fyi`; `who` = `actor.name`; `where` = issue identifier; `title` = issue title; `preview` = comment body or the type in words; `url` = issue url. Bots: `pipe inbox` JSON → `id "bot:<key>"`, `group "reply"`, `urgent True`, `who` = `name`, `where` = `id`, `preview` = `text`, `meta {"options", "kind", "ticket": id}`.

- [ ] **Step 1: Failing test**

```python
class Linear(unittest.TestCase):
    def test_linear_items(self):
        d = load_desk(tempfile.mkdtemp())
        nodes = [{"id": "n1", "type": "issueMention", "createdAt": "2026-11-19T13:00:00.000Z", "readAt": None, "archivedAt": None,
                  "actor": {"name": "Sam"}, "issue": {"identifier": "PLAT-1", "title": "Fix it", "url": "https://linear.app/x/PLAT-1"},
                  "comment": {"body": "@dylan can you look"}},
                 {"id": "n2", "type": "issueAssignedToYou", "createdAt": "2026-11-19T12:00:00.000Z", "readAt": "2026-11-19T12:05:00Z", "archivedAt": None,
                  "actor": {"name": "Sam"}, "issue": {"identifier": "PLAT-2", "title": "Other", "url": "u"}, "comment": None}]
        out = d.linear_items(nodes)
        self.assertEqual([i["id"] for i in out], ["linear:n1"]); self.assertEqual(out[0]["group"], "reply")
        self.assertEqual(out[0]["at"], "2026-11-19T13:00:00Z")
```

- [ ] **Step 2: Run** — Expected: FAIL.
- [ ] **Step 3: Implement**

```python
LINEAR_TYPES = {"issueMention": "mentioned you", "issueCommentMention": "mentioned you in a comment", "issueNewComment": "commented",
                "issueAssignedToYou": "assigned you", "issueStatusChanged": "changed the status"}

def linear_items(nodes):
    out = []
    for n in nodes:
        if n.get("readAt") or n.get("archivedAt") or not n.get("issue"): continue
        iss, t = n["issue"], n.get("type", "")
        out.append({"id": f"linear:{n['id']}", "source": "linear", "group": "reply" if t in ("issueMention", "issueCommentMention", "issueNewComment") else "fyi",
                    "who": (n.get("actor") or {}).get("name") or "Linear", "where": iss["identifier"], "title": iss.get("title", ""),
                    "preview": ((n.get("comment") or {}).get("body") or LINEAR_TYPES.get(t, t))[:300],
                    "at": n["createdAt"][:19] + "Z", "url": iss.get("url", ""), "urgent": False, "meta": {"notification": n["id"], "issue": iss["identifier"]}})
    return out

def linear(query, variables=None):
    req = urllib.request.Request("https://api.linear.app/graphql", data=json.dumps({"query": query, "variables": variables or {}}).encode(),
                                 headers={"Content-Type": "application/json", "Authorization": secret("herdr-linear")})
    with urllib.request.urlopen(req, timeout=20) as r: body = json.load(r)
    if body.get("errors"): raise RuntimeError(f"linear: {body['errors'][0].get('message')}")
    return body["data"]

def src_linear():
    q = """{ notifications(first: 50) { nodes { id type createdAt readAt archivedAt actor { name }
            ... on IssueNotification { issue { identifier title url } comment { body } } } } }"""
    return linear_items(linear(q)["notifications"]["nodes"])

def src_bots():
    r = subprocess.run([os.path.join(os.path.dirname(os.path.realpath(__file__)), "pipe"), "inbox"], capture_output=True, text=True, timeout=60)
    if r.returncode != 0: raise RuntimeError((r.stderr or "pipe inbox failed").strip()[:200])
    return [{"id": f"bot:{b['key']}", "source": "bots", "group": "reply", "who": b.get("name") or "Bot", "where": b.get("id") or "",
             "title": b.get("title") or "", "preview": b.get("text") or "", "at": (b.get("at") or now_iso())[:19] + "Z", "url": "",
             "urgent": True, "meta": {"options": b.get("options") or [], "kind": b.get("kind"), "ticket": b.get("id"), "from": b.get("from")}}
            for b in json.loads(r.stdout or "[]")]

SOURCES["linear"] = src_linear
SOURCES["bots"] = src_bots
```

- [ ] **Step 4: Run** — Expected: 5 tests OK. Also run `pipeline/bin/desk sync` live: `bots` and `linear` report `"ok": true`; `prs`/`slack` report `not connected: run desk setup` until the token exists.
- [ ] **Step 5: Commit** — `git commit -am "desk: Linear notifications and bot questions"`

---

### Task 4: Actions and setup

**Files:** Modify `pipeline/bin/desk`

**Interfaces:** `ACTIONS["approve"](id, [])` (PR: `gh pr review <n> --repo <repo> --approve`, then `reactions.add` `white_check_mark` on `reply_ts`; marks done), `ACTIONS["reviewed"]` (only the ✅ reaction, marks done), `ACTIONS["reply"](id, [text])` (Slack: `chat.postMessage` with `thread_ts` = `thread_ts or ts`), `ACTIONS["react"](id, [emoji])`, `ACTIONS["read"](id, [])` (Linear: `notificationMarkReadAll`-free `notificationUpdate(id, input:{readAt})`); `cmd_setup()` stores the Slack token read from stdin with `security add-generic-password -U -s herdr-slack -a desk -w`.

- [ ] **Step 1: Implement**

```python
def find(iid):
    it = next((i for i in read_json(DESK, {}).get("items", []) if i["id"] == iid), None)
    if not it: sys.exit(f"no item {iid}")
    return it

def mark_done(it):
    st = load_state(); st["done"][it["id"]] = it["at"]; save_state(st)

def act_reviewed(iid, _rest):
    it = find(iid); m = it["meta"]
    try: slack("reactions.add", post=True, channel=m["channel"], timestamp=m["reply_ts"], name="white_check_mark")
    except RuntimeError as e:
        if "already_reacted" not in str(e): raise
    mark_done(it); print(json.dumps({"ok": True}))

def act_approve(iid, rest):
    it = find(iid); m = it["meta"]
    r = subprocess.run(["gh", "pr", "review", str(m["number"]), "--repo", m["repo"], "--approve"] + (["--body", rest[0]] if rest else []),
                       capture_output=True, text=True)
    if r.returncode != 0: sys.exit((r.stderr or "gh pr review failed").strip())
    act_reviewed(iid, [])

def act_reply(iid, rest):
    it = find(iid); m = it["meta"]
    slack("chat.postMessage", post=True, channel=m["channel"], thread_ts=m.get("thread_ts") or m["ts"], text=rest[0])
    mark_done(it); print(json.dumps({"ok": True}))

def act_react(iid, rest):
    it = find(iid); m = it["meta"]
    slack("reactions.add", post=True, channel=m["channel"], timestamp=m.get("reply_ts") or m["ts"], name=rest[0] if rest else "eyes")
    print(json.dumps({"ok": True}))

def act_read(iid, _rest):
    it = find(iid)
    linear("mutation($id: String!, $at: DateTime!) { notificationUpdate(id: $id, input: { readAt: $at }) { success } }",
           {"id": it["meta"]["notification"], "at": now_iso()})
    mark_done(it); print(json.dumps({"ok": True}))

ACTIONS.update({"approve": act_approve, "reviewed": act_reviewed, "reply": act_reply, "react": act_react, "read": act_read})

def cmd_setup(_args=None):
    print("Slack: create an app at https://api.slack.com/apps (From scratch, Chalkboard workspace).\n"
          "OAuth & Permissions → User Token Scopes: channels:history groups:history im:history mpim:history\n"
          "  search:read users:read reactions:read reactions:write chat:write\n"
          "Install to Workspace, copy the User OAuth Token (xoxp-…), and paste it here:")
    tok = sys.stdin.readline().strip()
    if not tok.startswith("xoxp-"): sys.exit("that isn't a user token (xoxp-…)")
    subprocess.run(["security", "add-generic-password", "-U", "-s", "herdr-slack", "-a", "desk", "-w", tok], check=True)
    print("Saved. Run `desk sync`.")

COMMANDS["setup"] = cmd_setup
```

- [ ] **Step 2: Run** `python3 -m unittest tests/test_desk.py -v` (5 OK) and `pipeline/bin/desk act done linear:<id>` on a live item; `desk list` no longer shows it.
- [ ] **Step 3: Commit** — `git commit -am "desk: actions (approve + ✅, reply, react, read) and setup"`

---

### Task 5: Board — Home and the Inbox page

**Files:** Create `mods/pipeline-board/home.js`; Modify `mods/pipeline-board/main.js`

**Interfaces:**
- `home.js` exports `homeInbox(view, data, cx)` where `view` is the PipelineBoard instance (for `viewHead`, `go`, `openTicket`, `answer`, `popChat`, `narrow`), `data` = parsed `desk list` JSON; returns the Inbox element. Also `DESK_BIN`.
- `main.js`: scope `"home"` in `scopeName` ("Home"), `scopeCircle` (house glyph), the boards panel (first row), `boardViews`/pages: Home's pages `[["inbox","Inbox"]]`; `mainView` routes scope `home` → `homeInbox`; the main copy runs `desk sync` every 60 s and reads `desk list` after each sync into `this.desk`.

- [ ] **Step 1: Write `home.js`** — the list grouped `Needs a reply / Review / FYI`, filter chips (All/Slack/PRs/Linear/Bots kept in `view.deskFilter`), each row: source glyph, who · where, preview (one line), age; hover shows Done and Snooze (1h, tomorrow 9:00) calling `desk act`. Selecting a row sets `view.deskSel`; the right half shows the reading pane: header (who, where, Open ↗), full preview text, and by source: PR → `Approve` (`desk act approve`), `Reviewed ✅` (`desk act reviewed`), `Open diff` (`view.openPr`-equivalent: open the URL); Slack → a `TextareaState` reply box with Send (`desk act reply id text`) and 👀 react; Linear → `Mark read` (`desk act read`); Bot → its option buttons (`view.answer`) and `Open chat`. Narrow (< 900 px of centre): the pane replaces the list with a ← back.
- [ ] **Step 2: Wire `main.js`** — Home in switcher/routing/pages, the sync timer (`exec(DESK, ["sync"])` then `exec(DESK, ["list"])`), the Inbox count on Home's circle and bottom tab; source status line ("Slack: not connected · run desk setup").
- [ ] **Step 3: Verify** — `rsync` to `~/.config/herdr-app/mods/pipeline-board/`, `herdr-app check …` passes; with only Linear + bots connected, Home → Inbox lists them; Done hides an item.
- [ ] **Step 4: Commit** — `git commit -am "Hive: Home and the Inbox (desk)"`

---

## Self-review

- Spec coverage for slice 1: sources (PR thread replaces "GitHub PRs", Slack, Linear, bots) ✓; Home + Inbox + groups + filters ✓; reading pane + quick actions ✓; Done/Snooze + auto-clear ✓; per-source errors ✓. Not in this slice (later plans): Calendar/Today, pings/badges beyond the count, Notion Docs.
- Names are consistent: `desk` (bin), `desk.json`, `desk-state.json`, `SOURCES`, `ACTIONS`, `pr_items`, `linear_items`, `visible`, `merge`.
