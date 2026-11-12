# Project orchestrator, Linear-style board and ticket window — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Make Linear projects first-class in Dylan's Herdr pipeline: Linear-style cards with a project filter and progress bar, a ticket window that shows what Linear's issue page shows, and a `/project-lead` agent that proposes the next ticket to start.

**Architecture:** All project reasoning (what's blocked, startable, stuck, what to propose) is one deterministic command, `pipe project NAME`, which reads Linear and the ledger and writes `~/.claude/pipeline/projects/<slug>.json`. The board calls it to draw the project bar; the `/project-lead` agent calls it each loop and only turns its `propose`/`stuck` output into Needs-you items. The board (`pipeline-board/main.js`) and ticket window (`pr-review/overview.js`) are forked into `herdr_setup/mods/` and overlaid by `install.sh`; their new logic lives in small pure modules (`project.js`, `issue-view.js`) that node can test.

**Tech Stack:** Python 3 stdlib (`pipe`, `unittest`), gpui-kit JS mods (Herdr), node 22 (`node --test`), Linear GraphQL, `hc` (herdr-core).

## Global Constraints

- Spec: `docs/superpowers/specs/2026-11-12-project-orchestrator-design.md`.
- Config values: `"project": {"max_active": 2, "stuck_days": 2}` in `pipeline/config.json`; "Not yet" is not re-proposed within **24h**.
- The orchestrator never writes code, merges, pushes, edits Linear, or starts a ticket without Dylan's "Start".
- Linear query complexity limit is 10000: every nested connection gets an explicit `first:` (values below were tested live on 2026-11-12).
- Milestone order is by the `M<n>` prefix in the name, not `sortOrder` (Linear's sortOrder for this project is not M0→M4).
- Tests that touch the ledger set `PIPELINE_ROOT` to a temp dir (pipe already honours it; no new env var).
- No git commits unless Dylan asks (the repo has no commits yet). Where a step says "Checkpoint", run the tests and move on.
- Install changes reach `~/.claude/settings.json` only via Dylan running `install.sh`; nothing here touches settings.json.

Deviations from the spec, decided here: the lead labels nothing (it would otherwise trip `pipe-hook`, which keys on `pipe.ticket`); its terminal is stored as `lead` in the project JSON instead. Shepherds the lead starts run via `hc run` (`pipe kickoff`) rather than `herdr-app do tab.new`, so they are the lead's children and `hc wait` hears them. The board's milestone counts come from `pipe project` rather than a second GraphQL query in JS.

## File map

| File | Responsibility |
|---|---|
| `pipeline/bin/pipe` (modify) | `slug`, `milestone_rank`, `plan_project` (pure), `cmd_project`, `cmd_kickoff` |
| `pipeline/stages.json` (modify) | new `proposed` stage, phase `todo` |
| `pipeline/config.json` (modify) | `project` block |
| `tests/test_pipe_project.py` (create) | unittest for plan_project, cmd_project, cmd_kickoff |
| `mods/pipeline-board/main.js` (create: fork) | board: query fields, chips, project filter + bar, Lead button |
| `mods/pipeline-board/project.js` (create) | pure helpers for the board |
| `mods/pr-review/overview.js` (create: fork) | ticket window: properties, resources, relations, sub-issues, threads, history, breadcrumb |
| `mods/pr-review/issue-view.js` (create) | pure helpers for the ticket window |
| `tests/project.test.mjs`, `tests/issue-view.test.mjs` (create) | node tests for the two pure modules |
| `claude/commands/project-lead.md` (create) | the orchestrator agent |
| `install.sh` (modify) | `projects/` dir, overlay `mods/` after the vendor patch step |

---

### Task 1: `plan_project` — the project brain (pure)

**Files:**
- Modify: `pipeline/bin/pipe` (add after `config()`, around line 175)
- Modify: `pipeline/stages.json`, `pipeline/config.json`
- Test: `tests/test_pipe_project.py` (create)

**Interfaces:**
- Produces: `slug(name: str) -> str`; `milestone_rank(name: str) -> tuple`; `plan_project(project: dict, ledger: list[dict], state: dict, cfg: dict, stage_phase: dict[str,str], at: datetime) -> dict` returning
  `{project, slug, updated, lead, declined: {ID: iso}, milestones: [{name, done, total}], active: [ID], blocked: [{id, title, by: [ID]}], startable: [ID], stuck: [{id, stage, days}], next: {id, title, milestone, unblocks: [ID]} | None, propose: {id, title, milestone, unblocks: [ID]} | None}`.
  `project` is Linear's shape: `{name, projectMilestones: {nodes: [{name}]}, issues: {nodes: [{identifier, title, url, priority, state: {name, type}, projectMilestone: {name}|None, assignee: {isMe}|None, inverseRelations: {nodes: [{type, issue: {identifier, state: {type}}}]}}]}}`.

- [ ] **Step 1: Add the stage and config**

In `pipeline/stages.json`, add to `"stages"` (first entry, before `"starting"`):

```json
"proposed": { "phase": "todo", "label": "Proposed" },
```

Replace `pipeline/config.json` with:

```json
{
  "_doc": "linear_sync: when true, `pipe set` also moves the Linear status for stages that name one in stages.json (In Progress, Code Review, In QA, Ready for Production, Done). project: the /project-lead's limits (max tickets of one project in flight, days in one stage before it's called stuck).",
  "user": "Dylan",
  "linear_sync": false,
  "project": { "max_active": 2, "stuck_days": 2 }
}
```

- [ ] **Step 2: Write the failing tests**

Create `tests/test_pipe_project.py`:

```python
import importlib.machinery, importlib.util, json, os, shutil, sys, tempfile, unittest
from datetime import datetime, timedelta, timezone

REPO = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))


def load_pipe(root):
    os.environ["PIPELINE_ROOT"] = root
    loader = importlib.machinery.SourceFileLoader("pipe_under_test", os.path.join(REPO, "pipeline/bin/pipe"))
    spec = importlib.util.spec_from_loader("pipe_under_test", loader)
    mod = importlib.util.module_from_spec(spec)
    loader.exec_module(mod)
    return mod


def issue(i, state="backlog", mine=True, milestone="M0: Infrastructure", priority=0, blocked_by=()):
    return {"identifier": i, "title": f"title {i}", "url": f"https://linear.app/x/issue/{i}", "priority": priority,
            "state": {"name": state.title(), "type": state}, "projectMilestone": {"name": milestone} if milestone else None,
            "assignee": {"isMe": mine},
            "inverseRelations": {"nodes": [{"type": "blocks", "issue": {"identifier": b, "state": {"type": s}}} for b, s in blocked_by]}}


def project(*issues):
    return {"name": "New User Offer: Unification",
            "projectMilestones": {"nodes": [{"name": "M1: Banner in the app"}, {"name": "M0: Infrastructure"}, {"name": "Old plan: Deposit screen"}]},
            "issues": {"nodes": list(issues)}}


AT = datetime(2026, 11, 12, 12, 0, tzinfo=timezone.utc)
PHASE = {"proposed": "todo", "starting": "build", "building": "build", "released": "shipped"}
CFG = {"max_active": 2, "stuck_days": 2}


class Root(unittest.TestCase):
    def setUp(self):
        self.root = tempfile.mkdtemp()
        for f in ("stages.json", "repos.json", "config.json"):
            shutil.copy(os.path.join(REPO, "pipeline", f), self.root)
        self.pipe = load_pipe(self.root)

    def tearDown(self):
        shutil.rmtree(self.root)


class PlanProject(Root):
    def plan(self, proj, ledger=(), state=None):
        return self.pipe.plan_project(proj, list(ledger), state or {}, CFG, PHASE, AT)

    def test_slug_and_rank(self):
        self.assertEqual(self.pipe.slug("New User Offer: Unification"), "new-user-offer-unification")
        names = ["Old plan: Deposit screen", "M2: Cards at KYC", "M0: Infrastructure", "M10: Later"]
        self.assertEqual(sorted(names, key=self.pipe.milestone_rank), ["M0: Infrastructure", "M2: Cards at KYC", "M10: Later", "Old plan: Deposit screen"])

    def test_blocked_by_unfinished_blocker(self):
        p = self.plan(project(issue("PLAT-1"), issue("PLAT-2", blocked_by=[("PLAT-1", "backlog")])))
        self.assertEqual(p["blocked"], [{"id": "PLAT-2", "title": "title PLAT-2", "by": ["PLAT-1"]}])
        self.assertEqual(p["startable"], ["PLAT-1"])
        self.assertEqual(p["next"]["unblocks"], ["PLAT-2"])

    def test_finished_blocker_frees_ticket(self):
        p = self.plan(project(issue("PLAT-2", blocked_by=[("PLAT-1", "completed")])))
        self.assertEqual(p["blocked"], [])
        self.assertEqual(p["startable"], ["PLAT-2"])

    def test_shipped_in_ledger_counts_as_finished(self):
        ledger = [{"id": "PLAT-1", "stage": "released", "history": []}]
        p = self.plan(project(issue("PLAT-1", state="started"), issue("PLAT-2", blocked_by=[("PLAT-1", "started")])), ledger)
        self.assertEqual(p["startable"], ["PLAT-2"])
        self.assertEqual(p["active"], [])

    def test_order_milestone_then_priority(self):
        p = self.plan(project(issue("PLAT-3", milestone="M1: Banner in the app", priority=1),
                              issue("PLAT-4", milestone="M0: Infrastructure", priority=0),
                              issue("PLAT-5", milestone="M0: Infrastructure", priority=2)))
        self.assertEqual(p["startable"], ["PLAT-5", "PLAT-4", "PLAT-3"])

    def test_not_mine_not_startable(self):
        self.assertEqual(self.plan(project(issue("PLAT-1", mine=False)))["startable"], [])

    def test_propose_respects_max_active(self):
        p = self.plan(project(issue("PLAT-1", state="started"), issue("PLAT-2", state="started"), issue("PLAT-3")))
        self.assertEqual(p["active"], ["PLAT-1", "PLAT-2"])
        self.assertIsNone(p["propose"])
        self.assertEqual(p["next"]["id"], "PLAT-3")

    def test_one_proposal_at_a_time(self):
        ledger = [{"id": "PLAT-1", "stage": "proposed", "history": [], "needs": {"text": "Start?"}}]
        p = self.plan(project(issue("PLAT-1"), issue("PLAT-2")), ledger)
        self.assertNotIn("PLAT-1", p["active"])
        self.assertIsNone(p["propose"])

    def test_declined_skipped_for_24h(self):
        recent = (AT - timedelta(hours=3)).isoformat()
        old = (AT - timedelta(hours=30)).isoformat()
        p = self.plan(project(issue("PLAT-1"), issue("PLAT-2")), state={"declined": {"PLAT-1": recent}})
        self.assertEqual(p["propose"]["id"], "PLAT-2")
        p = self.plan(project(issue("PLAT-1"), issue("PLAT-2")), state={"declined": {"PLAT-1": old}})
        self.assertEqual(p["propose"]["id"], "PLAT-1")
        self.assertEqual(p["declined"], {})

    def test_stuck_after_two_days(self):
        since = (AT - timedelta(days=3)).isoformat()
        ledger = [{"id": "PLAT-1", "stage": "building", "history": [{"stage": "building", "at": since}]}]
        p = self.plan(project(issue("PLAT-1", state="started")), ledger)
        self.assertEqual(p["stuck"], [{"id": "PLAT-1", "stage": "building", "days": 3}])

    def test_milestones_counted_in_order(self):
        p = self.plan(project(issue("PLAT-1", state="completed"), issue("PLAT-2"), issue("PLAT-3", milestone="M1: Banner in the app")))
        self.assertEqual(p["milestones"], [{"name": "M0: Infrastructure", "done": 1, "total": 2},
                                           {"name": "M1: Banner in the app", "done": 0, "total": 1}])

    def test_keeps_lead(self):
        self.assertEqual(self.plan(project(), state={"lead": "t7"})["lead"], "t7")


if __name__ == "__main__":
    unittest.main()
```

- [ ] **Step 3: Run the tests to see them fail**

Run: `cd ~/Documents/projects/herdr_setup && python3 -m unittest tests.test_pipe_project -v`
Expected: errors, `AttributeError: module 'pipe_under_test' has no attribute 'plan_project'` (and `slug`).

- [ ] **Step 4: Implement**

In `pipeline/bin/pipe`, add `PROJECTS = os.path.join(ROOT, "projects")` under `ARCHIVE = …` (line 13), and after `def config():` add:

```python
# ── projects ────────────────────────────────────────────────────────────────

DONE_TYPES = {"completed", "canceled"}


def slug(name):
    return re.sub(r"[^a-z0-9]+", "-", (name or "").lower()).strip("-")


def milestone_rank(name):
    """M0, M1 … in number order, then anything else (e.g. "Old plan: …") by name."""
    m = re.match(r"M(\d+)\b", name or "")
    return (int(m.group(1)) if m else 10**6, name or "")


def parse_time(s):
    return datetime.fromisoformat(s.replace("Z", "+00:00"))


def plan_project(project, ledger, state, cfg, stage_phase, at):
    """What a project needs next, from Linear's project + the ledger. Pure: no I/O."""
    issues = project.get("issues", {}).get("nodes", [])
    led = {t["id"]: t for t in ledger}
    max_active = cfg.get("max_active", 2)
    stuck_days = cfg.get("stuck_days", 2)

    def finished(i, state_type):
        t = led.get(i)
        return state_type in DONE_TYPES or bool(t and stage_phase.get(t.get("stage")) == "shipped")

    def blockers(x, open_only=True):
        return [r["issue"]["identifier"] for r in x.get("inverseRelations", {}).get("nodes", [])
                if r.get("type") == "blocks" and not (open_only and finished(r["issue"]["identifier"], r["issue"].get("state", {}).get("type")))]

    def milestone(x):
        return (x.get("projectMilestone") or {}).get("name")

    def card(x):
        return {"id": x["identifier"], "title": x["title"], "milestone": milestone(x),
                "unblocks": [y["identifier"] for y in issues if x["identifier"] in blockers(y, open_only=False)]}

    done = {x["identifier"] for x in issues if finished(x["identifier"], x["state"]["type"])}
    open_ = [x for x in issues if x["identifier"] not in done]

    def started(x):
        t = led.get(x["identifier"])
        return (t is not None and t.get("stage") != "proposed") or x["state"]["type"] == "started"

    active = [x["identifier"] for x in open_ if started(x)]
    blocked = [{"id": x["identifier"], "title": x["title"], "by": blockers(x)} for x in open_ if blockers(x)]
    priority = lambda x: x.get("priority") or 5  # Linear: 0 = none, 1 urgent … 4 low
    number = lambda x: int(x["identifier"].split("-")[1])
    startable = sorted((x for x in open_ if not started(x) and (x.get("assignee") or {}).get("isMe")
                        and x["state"]["type"] in ("backlog", "unstarted", "triage") and not blockers(x)),
                       key=lambda x: (milestone_rank(milestone(x)), priority(x), number(x)))

    stuck = []
    for x in open_:
        t = led.get(x["identifier"])
        if not t or t.get("stage") == "proposed":
            continue
        since = next((h["at"] for h in reversed(t.get("history", [])) if h.get("stage") == t["stage"]), t.get("updated"))
        if since:
            days = (at - parse_time(since)).days
            if days > stuck_days or (days == stuck_days and at - parse_time(since) > timedelta(days=stuck_days)):
                stuck.append({"id": x["identifier"], "stage": t["stage"], "days": days})

    declined = {i: when for i, when in (state.get("declined") or {}).items() if at - parse_time(when) < timedelta(hours=24)}
    proposal_open = any(led.get(x["identifier"], {}).get("stage") == "proposed" for x in open_)
    candidates = [x for x in startable if x["identifier"] not in declined]
    propose = card(candidates[0]) if candidates and len(active) < max_active and not proposal_open else None

    names = sorted({m["name"] for m in project.get("projectMilestones", {}).get("nodes", [])} | {milestone(x) for x in issues if milestone(x)},
                   key=milestone_rank)
    milestones = [{"name": n, "done": sum(1 for x in issues if milestone(x) == n and x["identifier"] in done),
                   "total": sum(1 for x in issues if milestone(x) == n)} for n in names]
    return {
        "project": project.get("name"), "slug": slug(project.get("name")), "updated": at.isoformat(),
        "lead": state.get("lead"), "declined": declined,
        "milestones": [m for m in milestones if m["total"]],
        "active": active, "blocked": blocked, "startable": [x["identifier"] for x in startable], "stuck": stuck,
        "next": card(startable[0]) if startable else None, "propose": propose,
    }
```

Also change the `from datetime import` line at the top to `from datetime import datetime, timedelta, timezone`.

- [ ] **Step 5: Run the tests to see them pass**

Run: `python3 -m unittest tests.test_pipe_project -v`
Expected: 12 tests, `OK`.

Note on `test_stuck_after_two_days`: 3 full days > 2, so stuck; exactly 2d 0h is not.

- [ ] **Step 6: Checkpoint** — `pipe stages | python3 -c "import json,sys; print(json.load(sys.stdin)['stages']['proposed'])"` prints `{'phase': 'todo', 'label': 'Proposed'}`.

---

### Task 2: `pipe project NAME` — fetch, plan, write

**Files:**
- Modify: `pipeline/bin/pipe` (new `cmd_project`, register in `COMMANDS`)
- Test: `tests/test_pipe_project.py` (append)

**Interfaces:**
- Consumes: `plan_project`, `slug`, `linear`, `all_tickets`, `stages`, `config`, `locked`, `now`, `parse_time` (Task 1).
- Produces: CLI `pipe project NAME [--decline ID] [--lead TERMINAL]` → prints the plan JSON and writes `$PIPELINE_ROOT/projects/<slug>.json` (same JSON). `fetch_project(name) -> dict` (Linear project shape from Task 1, or `die`).

- [ ] **Step 1: Write the failing test** (append to `tests/test_pipe_project.py`, above `if __name__`):

```python
class ProjectCommand(Root):
    def test_writes_plan_and_records_decline_and_lead(self):
        self.pipe.fetch_project = lambda name: project(issue("PLAT-1"), issue("PLAT-2"))
        out = os.path.join(self.root, "projects", "new-user-offer-unification.json")
        import io, contextlib
        buf = io.StringIO()
        with contextlib.redirect_stdout(buf):
            self.pipe.cmd_project(["New User Offer: Unification", "--lead", "t9", "--decline", "PLAT-1"])
        printed = json.loads(buf.getvalue())
        saved = json.load(open(out))
        self.assertEqual(printed, saved)
        self.assertEqual(saved["lead"], "t9")
        self.assertIn("PLAT-1", saved["declined"])
        self.assertEqual(saved["propose"]["id"], "PLAT-2")
        with contextlib.redirect_stdout(io.StringIO()):
            self.pipe.cmd_project(["New User Offer: Unification"])
        again = json.load(open(out))
        self.assertEqual(again["lead"], "t9")          # kept across runs
        self.assertIn("PLAT-1", again["declined"])     # kept across runs
```

- [ ] **Step 2: Run to see it fail**

Run: `python3 -m unittest tests.test_pipe_project.ProjectCommand -v`
Expected: `AttributeError: … has no attribute 'cmd_project'`.

- [ ] **Step 3: Implement** (add after `cmd_issue` in `pipeline/bin/pipe`):

```python
PROJECT_QUERY = """query($name: String!) { projects(first: 1, filter: { name: { eq: $name } }) { nodes { id name
  projectMilestones(first: 20) { nodes { name } }
  issues(first: 100) { nodes { identifier title url priority state { name type } projectMilestone { name } assignee { isMe }
    inverseRelations(first: 10) { nodes { type issue { identifier state { type } } } } } } } } }"""


def fetch_project(name):
    nodes = linear(PROJECT_QUERY, {"name": name})["projects"]["nodes"]
    if not nodes:
        die(f"no Linear project named {name!r}")
    return nodes[0]


def cmd_project(args):
    """project NAME [--decline ID] [--lead T]   the project's plan: blocked, startable, stuck, next (JSON; saved in projects/)"""
    o, rest = opts(args, ["decline", "lead"])
    if not rest:
        die('usage: pipe project "Project name" [--decline ID] [--lead TERMINAL]')
    name = " ".join(rest)
    proj = fetch_project(name)
    os.makedirs(PROJECTS, exist_ok=True)
    out = os.path.join(PROJECTS, f"{slug(proj['name'])}.json")
    with locked():
        try:
            with open(out) as f:
                state = json.load(f)
        except (FileNotFoundError, json.JSONDecodeError):
            state = {}
        if o.get("lead"):
            state["lead"] = o["lead"]
        if o.get("decline"):
            state.setdefault("declined", {})[norm_id(o["decline"])] = now()
        phase = {k: v.get("phase") for k, v in stages().items()}
        plan = plan_project(proj, all_tickets(), state, config().get("project", {}), phase, parse_time(now()))
        tmp = out + ".tmp"
        with open(tmp, "w") as f:
            json.dump(plan, f, indent=2)
            f.write("\n")
        os.replace(tmp, out)
    print(json.dumps(plan, indent=2))
```

Register it: in `COMMANDS` add `"project": cmd_project,` after `"issue": cmd_issue,`.

- [ ] **Step 4: Run to see it pass**

Run: `python3 -m unittest tests.test_pipe_project -v`
Expected: 13 tests, `OK`.

- [ ] **Step 5: Live smoke test against the real project, in a throwaway root**

```bash
T=$(mktemp -d); cp pipeline/{stages,repos,config}.json "$T"; mkdir "$T/tickets"
PIPELINE_ROOT="$T" pipeline/bin/pipe project "New User Offer: Unification" | python3 -c "import json,sys; p=json.load(sys.stdin); print(p['milestones']); print('blocked', [b['id'] for b in p['blocked']]); print('next', p['next'])"
```

Expected: milestones list starting with `M0: Infrastructure`; `PLAT-1119` (blocked by PLAT-1118) in blocked; a `next` dict. If Linear answers "Query too complex", lower `issues(first: 100)` to 50.

---

### Task 3: `pipe kickoff ID` — start a shepherd

**Files:**
- Modify: `pipeline/bin/pipe` (new `cmd_kickoff`, register)
- Test: `tests/test_pipe_project.py` (append)

**Interfaces:**
- Consumes: `ticket`, `set_stage`, `hc`, `BOT`, `norm_id`.
- Produces: CLI `pipe kickoff ID` → clears `needs`, sets stage `starting`, runs `hc run --bg --json --name ID --cwd ~ zsh -lic 'exec "$@"' zsh claude --permission-mode auto "/shepherd ID"`, prints `{"ticket": ID, "terminal": ADDR}`.

- [ ] **Step 1: Write the failing test**

```python
class Kickoff(Root):
    def test_kickoff_clears_need_and_runs_shepherd(self):
        bin_dir = tempfile.mkdtemp()
        log = os.path.join(bin_dir, "args.txt")
        with open(os.path.join(bin_dir, "hc"), "w") as f:
            f.write(f'#!/bin/sh\nprintf "%s\\n" "$@" > {log}\necho \'{{"address": "t42"}}\'\n')
        os.chmod(os.path.join(bin_dir, "hc"), 0o755)
        os.environ["PATH"] = bin_dir + os.pathsep + os.environ["PATH"]
        import io, contextlib
        with contextlib.redirect_stdout(io.StringIO()):
            self.pipe.cmd_start(["PLAT-7"])
            self.pipe.cmd_set(["PLAT-7", "proposed"])
            self.pipe.cmd_need(["PLAT-7", "Start?", "--option", "Start", "--option", "Not yet"])
        buf = io.StringIO()
        with contextlib.redirect_stdout(buf):
            self.pipe.cmd_kickoff(["PLAT-7"])
        self.assertEqual(json.loads(buf.getvalue()), {"ticket": "PLAT-7", "terminal": "t42"})
        t = self.pipe.read("PLAT-7")
        self.assertEqual(t["stage"], "starting")
        self.assertNotIn("needs", t)
        args = open(log).read().split("\n")
        self.assertEqual(args[-2], "/shepherd PLAT-7")
        self.assertIn("--bg", args)
        shutil.rmtree(bin_dir)
```

- [ ] **Step 2: Run to see it fail**

Run: `python3 -m unittest tests.test_pipe_project.Kickoff -v`
Expected: `AttributeError: … 'cmd_kickoff'`.

- [ ] **Step 3: Implement** (after `cmd_spawn`):

```python
def cmd_kickoff(args):
    """kickoff ID                   start a shepherd for the ticket (the /project-lead's "Start")"""
    if not args:
        die("usage: pipe kickoff ID")
    i = norm_id(args[0])
    with ticket(i) as t:
        t.pop("needs", None)
        set_stage(t, "starting")
    shell = ["zsh", "-lic", 'exec "$@"', "zsh"]  # same login shell as cmd_spawn: claude lives on the zshrc PATH
    r = hc("run", "--bg", "--json", "--name", i, "--cwd", os.path.expanduser("~"), *shell, *BOT, f"/shepherd {i}")
    if r.returncode != 0:
        die((r.stderr or r.stdout).strip() or "hc run failed")
    try:
        info = json.loads(r.stdout)
    except json.JSONDecodeError:
        info = {}
    print(json.dumps({"ticket": i, "terminal": info.get("address") or info.get("terminal") or info.get("id")}))
```

Register `"kickoff": cmd_kickoff,` after `"spawn": cmd_spawn,`.

- [ ] **Step 4: Run all pipe tests**

Run: `python3 -m unittest tests.test_pipe_project -v`
Expected: 14 tests, `OK`.

---

### Task 4: Fork the two mods and overlay them in install.sh

**Files:**
- Create: `mods/pipeline-board/main.js` (copy of the installed, already-patched file)
- Create: `mods/pr-review/overview.js` (copy of the installed file)
- Modify: `install.sh` (after the Python patch block, before `cc -O2 …cmd-watch`)

**Interfaces:**
- Produces: `install.sh` copies `herdr_setup/mods/**` over `~/.config/herdr-app/mods/` after patching the vendor copy, so the forks win and the string patches never run on them twice.

- [ ] **Step 1: Copy the forks**

```bash
mkdir -p mods/pipeline-board mods/pr-review tests
cp ~/.config/herdr-app/mods/pipeline-board/main.js mods/pipeline-board/main.js
cp ~/.config/herdr-app/mods/pr-review/overview.js mods/pr-review/overview.js
grep -c 'herdr-linear' mods/pipeline-board/main.js   # expect ≥1: the fork carries the patches
grep -c 'Open session' mods/pipeline-board/main.js   # expect 1
```

- [ ] **Step 2: Overlay in install.sh**

In `install.sh`, directly after the line `EOF` that closes the mod-patch Python block (before `( cd "$HERDR/mods/pipeline-agents" && cc …`), add:

```bash
# Our forks of the board and ticket window (project bar, Linear-style cards and ticket view)
# replace the patched vendor files; they already carry the patches above.
rsync -a "$REPO/mods/" "$HERDR/mods/"
```

And in the engine section, change `mkdir -p "$PIPE_HOME/tickets" "$PIPE_HOME/qa"` to `mkdir -p "$PIPE_HOME/tickets" "$PIPE_HOME/qa" "$PIPE_HOME/projects"`.

- [ ] **Step 3: Verify the forks still load**

Run: `herdr-app check mods/pipeline-board 2>&1 | tail -3; herdr-app check ~/.config/herdr-app/mods/pr-review | tail -3`
Expected: no errors (the fork dir has only main.js, so check it via the installed dir after Step 4 of Task 11 if `check` needs mod.json; here check the installed copies after `rsync -a mods/ ~/.config/herdr-app/mods/`).

---

### Task 5: Board helpers — `project.js` (pure)

**Files:**
- Create: `mods/pipeline-board/project.js`
- Test: `tests/project.test.mjs`

**Interfaces:**
- Produces:
  - `projectSlug(name: string) -> string` (same output as pipe's `slug`)
  - `milestoneShort(name: string) -> string` (`"M0: Infrastructure"` → `"M0"`, otherwise the name)
  - `cardFacts(issue) -> { project: string|null, milestone: string|null, labels: [{name, color}], prs: number, blockedBy: [ID] }`
  - `projectsOf(issues) -> string[]` (unique project names, sorted)
  - `inProject(card, name) -> boolean` (`card.issue?.project?.name === name`, or true when `name` is null)

- [ ] **Step 1: Write the failing tests** — `tests/project.test.mjs`:

```js
import { test } from "node:test";
import assert from "node:assert/strict";
import { projectSlug, milestoneShort, cardFacts, projectsOf, inProject } from "../mods/pipeline-board/project.js";

const issue = {
  identifier: "PLAT-1119", project: { id: "p1", name: "New User Offer: Unification" }, projectMilestone: { name: "M1: Banner in the app" },
  labels: { nodes: [{ name: "Bug", color: "#eb5757" }] },
  attachments: { nodes: [{ url: "https://github.com/ChalkboardHQ/taild-mobile/pull/9667" }, { url: "https://app.intercom.com/x" }] },
  inverseRelations: { nodes: [
    { type: "blocks", issue: { identifier: "PLAT-1118", state: { type: "started" } } },
    { type: "blocks", issue: { identifier: "PLAT-1100", state: { type: "completed" } } },
    { type: "related", issue: { identifier: "PLAT-9", state: { type: "started" } } },
  ] },
};

test("slug matches pipe", () => assert.equal(projectSlug("New User Offer: Unification"), "new-user-offer-unification"));
test("milestone short", () => {
  assert.equal(milestoneShort("M1: Banner in the app"), "M1");
  assert.equal(milestoneShort("Old plan: Deposit screen"), "Old plan: Deposit screen");
});
test("card facts", () => assert.deepEqual(cardFacts(issue), {
  project: "New User Offer: Unification", milestone: "M1: Banner in the app",
  labels: [{ name: "Bug", color: "#eb5757" }], prs: 1, blockedBy: ["PLAT-1118"],
}));
test("card facts of a bare issue", () => assert.deepEqual(cardFacts(undefined), { project: null, milestone: null, labels: [], prs: 0, blockedBy: [] }));
test("projects of", () => assert.deepEqual(projectsOf([issue, { project: null }, { project: { name: "A" } }, issue]), ["A", "New User Offer: Unification"]));
test("in project", () => {
  assert.equal(inProject({ issue }, null), true);
  assert.equal(inProject({ issue }, "New User Offer: Unification"), true);
  assert.equal(inProject({ issue }, "Other"), false);
  assert.equal(inProject({}, "Other"), false);
});
```

- [ ] **Step 2: Run to see it fail**

Run: `node --test tests/project.test.mjs`
Expected: fails with `Cannot find module …/project.js`.

- [ ] **Step 3: Implement** — `mods/pipeline-board/project.js`:

```js
// Pure helpers for the board's Linear-style cards and project filter. No herdr imports, so
// node can test them (tests/project.test.mjs).
const DONE = new Set(["completed", "canceled"]);

export function projectSlug(name) {
  return (name ?? "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "");
}

export function milestoneShort(name) {
  const m = /^(M\d+)\b/.exec(name ?? "");
  return m ? m[1] : name;
}

// What a card shows beyond its title: project and milestone, labels, PRs, open blockers.
export function cardFacts(issue) {
  return {
    project: issue?.project?.name ?? null,
    milestone: issue?.projectMilestone?.name ?? null,
    labels: (issue?.labels?.nodes ?? []).map(({ name, color }) => ({ name, color })),
    prs: (issue?.attachments?.nodes ?? []).filter((a) => /github\.com\/.+\/pull\/\d+/.test(a.url ?? "")).length,
    blockedBy: (issue?.inverseRelations?.nodes ?? [])
      .filter((r) => r.type === "blocks" && !DONE.has(r.issue?.state?.type))
      .map((r) => r.issue.identifier),
  };
}

export function projectsOf(issues) {
  return [...new Set((issues ?? []).map((i) => i?.project?.name).filter(Boolean))].sort();
}

export function inProject(card, name) {
  return !name || card?.issue?.project?.name === name;
}
```

- [ ] **Step 4: Run to see it pass**

Run: `node --test tests/project.test.mjs`
Expected: `# pass 6`, `# fail 0`.

---

### Task 6: Board — Linear-style cards

**Files:**
- Modify: `mods/pipeline-board/main.js` (fork from Task 4)

**Interfaces:**
- Consumes: `cardFacts`, `milestoneShort` from `./project.js`.
- Produces: every card object from `cards()` gains `issue` (the Linear node or `undefined`); later tasks rely on `c.issue`.

- [ ] **Step 1: Import the helpers.** Under the `import * as fs from "fs/promises";` line add:

```js
import { cardFacts, milestoneShort, projectsOf, inProject, projectSlug } from "./project.js";
```

- [ ] **Step 2: Extend the query.** In `refreshLinear`, replace the `nodes { identifier title url priority state { name } updatedAt }` line with:

```js
          nodes { identifier title url priority state { name } updatedAt project { id name } projectMilestone { name }
            labels(first: 8) { nodes { name color } } attachments(first: 10) { nodes { url } }
            inverseRelations(first: 10) { nodes { type issue { identifier state { type } } } } } } } }`;
```

(The closing braces replace the old `} } } }` tail; the query must still end with the backtick after four closing braces. Tested live at this size: under the 10000 limit.)

- [ ] **Step 3: Carry the issue on cards.** In `cards()`, in the ledger card object add `issue,` after `raw: t, live,`; in the untracked `cards.push({ … })` add `issue: i,` after `linearState: i.state.name,`.

- [ ] **Step 4: Draw the facts.** In `card(t, c)`, add before `const armed = …`:

```js
    const facts = cardFacts(c.issue);
    const where = [facts.project && facts.project.split(":")[0], facts.milestone && milestoneShort(facts.milestone)].filter(Boolean).join(" · ");
```

Change `const meta = [c.id, c.service, ...c.prs.map((p) => prLabel(p.url))].filter(Boolean);` to:

```js
    const meta = [c.id, c.service, ...c.prs.map((p) => prLabel(p.url)), !c.prs.length && facts.prs ? `${facts.prs} PR${facts.prs > 1 ? "s" : ""}` : null].filter(Boolean);
```

Then, in the returned card, after the `.child(h_flex().gap(6).min_w(0).items_center().font_family(MONO)…` meta row (still inside the first `v_flex().px(12).pt(10).pb(9).gap(6)`), add:

```js
        .when(Boolean(where) || facts.labels.length > 0 || facts.blockedBy.length > 0, (el) => el.child(h_flex().gap(6).min_w(0).items_center().flex_wrap()
          .when(Boolean(where), (el) => el.child(this.chip(t, where)))
          .children(facts.labels.map((l) => h_flex().id(`lbl-${c.id}-${l.name}`).gap(4).items_center().text_size(10.5).text_color(O.mutedFg)
            .child(div().size(7).rounded_full().bg(l.color)).child(l.name)))
          .when(facts.blockedBy.length > 0, (el) => el.child(div().px(6).h(18).rounded_full().bg(O.needs + "1f").text_size(10).text_color(O.needs)
            .flex().items_center().child(`blocked by ${facts.blockedBy.join(", ")}`)))))
```

- [ ] **Step 5: Install and look**

```bash
rsync -a mods/ ~/.config/herdr-app/mods/ && herdr-app check ~/.config/herdr-app/mods/pipeline-board | tail -3
herdr-app do layout.switch --name pipeline; sleep 3; herdr-app shot
```

Expected: `check` clean; in the screenshot, PLAT-1119's card shows `New User Offer · M1` and `blocked by PLAT-1118`. If the shot is stale (known: it can be while the window doesn't redraw), ask Dylan to look.

---

### Task 7: Board — project filter, project bar, Lead button

**Files:**
- Modify: `mods/pipeline-board/main.js`

**Interfaces:**
- Consumes: `projectsOf`, `inProject`, `milestoneShort`, `c.issue` (Task 6); CLI `pipe project NAME` (Task 2) printing the plan JSON.
- Produces: `this.project` (selected project name or null, kept in localStorage `"project"`), `this.plan` (the latest plan JSON for it).

- [ ] **Step 1: State.** In `init`, after `this.releasing = new Set();` add:

```js
    try { this.project = localStorage.getItem("project") || null; } catch { this.project = null; }
    this.plan = null;
    this.refreshPlan(cx);
    cx.timer.every(LINEAR_EVERY, (cx) => this.refreshPlan(cx));
```

and add these methods after `refreshLinear`:

```js
  // The selected project's plan from `pipe project` (blocked, next, milestones; the lead uses the same).
  refreshPlan(cx) {
    const name = this.project;
    if (!name) { this.plan = null; return; }
    cx.spawn(async (cx) => {
      const r = await exec(PIPE, ["project", name]).catch((e) => ({ code: 1, stderr: String(e) }));
      if (this.project !== name) return;
      if (r.code === 0) { try { this.plan = JSON.parse(r.stdout); this.planError = null; } catch { this.planError = "bad plan"; } }
      else this.planError = (r.stderr || "pipe project failed").trim().split("\n")[0];
      cx.notify();
    });
  }

  pickProject(name, cx) {
    this.project = name;
    this.plan = null;
    try { name ? localStorage.setItem("project", name) : localStorage.removeItem("project"); } catch {}
    this.refreshPlan(cx);
    cx.notify();
  }
```

- [ ] **Step 2: Filter.** In `render`, replace `const cards = this.cards();` with:

```js
    const all = this.cards();
    const cards = all.filter((c) => inProject(c, this.project));
```

and after `.child(this.header(t, inFlight, mine.length))` add:

```js
      .child(this.projectPicker(t))
      .when(Boolean(this.project), (el) => el.child(this.projectBar(t)))
```

- [ ] **Step 3: Picker and bar.** Add after `header(…)`:

```js
  // All projects, then each project Dylan has tickets in: a chip row, the selected one filled.
  projectPicker(t) {
    const names = projectsOf(this.linear?.issues);
    if (!names.length) return div();
    const pill = (id, label, name) => div().id(id).px(10).h(22).rounded_full().flex().items_center().text_size(11.5).cursor_pointer()
      .when(this.project === name, (el) => el.bg(O.primary).text_color(O.primaryFg))
      .when(this.project !== name, (el) => el.bg(O.muted).text_color(O.mutedFg).hover((s) => s.text_color(O.fg)))
      .on_click((_e, cx) => this.pickProject(name, cx))
      .child(label);
    return h_flex().px(16).pt(10).gap(6).flex_wrap().flex_none()
      .child(pill("proj-all", "All projects", null))
      .children(names.map((n) => pill(`proj-${projectSlug(n)}`, n, n)));
  }

  // The selected project: milestones done/total, blocked count, what's next, and its lead.
  projectBar(t) {
    const p = this.plan;
    const live = new Set(terminals().filter((x) => x.state === "live").map((x) => x.address));
    const leading = p?.lead && live.has(p.lead);
    return v_flex().mx(16).mt(10).px(14).py(10).gap(8).rounded(8).bg(O.card).border(1).border_color(O.border).flex_none()
      .child(h_flex().gap(14).items_center().flex_wrap()
        .children((p?.milestones ?? []).map((m) => h_flex().id(`ms-${projectSlug(m.name)}`).gap(6).items_center().tooltip(m.name)
          .child(div().text_size(11.5).font_medium().child(milestoneShort(m.name)))
          .child(div().w(48).h(4).rounded_full().bg(O.muted).child(div().h_full().rounded_full().bg(O.ready).w(Math.round(48 * m.done / Math.max(1, m.total)))))
          .child(div().font_family(MONO).text_size(10.5).text_color(O.mutedFg).child(`${m.done}/${m.total}`))))
        .when((p?.blocked ?? []).length > 0, (el) => el.child(div().text_size(11.5).text_color(O.needs).child(`${p.blocked.length} blocked`)))
        .child(div().flex_1())
        .child(leading
          ? this.button(t, "lead-open", "Lead running", () => this.focus(p.lead))
          : this.button(t, "lead-start", "Lead this project", this.pipeError ? null : () => run("tab.new", {
              name: `Lead · ${this.project.split(":")[0]}`, folder: home(), argv: BOT, task: `/project-lead "${this.project}"`,
            }), "pipe can't run from Herdr", "primary")))
      .child(div().text_size(12).text_color(O.mutedFg).child(
        this.planError ? `Plan: ${this.planError}`
          : !p ? "Reading the project…"
          : p.next ? `Next up: ${p.next.id} ${p.next.title}${p.next.unblocks.length ? ` (unblocks ${p.next.unblocks.join(", ")})` : ""}`
          : "Nothing startable: everything left is blocked, started or someone else's."));
  }
```

- [ ] **Step 4: A proposed ticket started from the board drops the lead's question.** In `start(c, cx, adopt)`, right after the `if (r.code !== 0) { … } else {` line, add as the first statement of the `else` branch:

```js
        if (c.stage === "proposed") await exec(PIPE, ["clear", c.id]);
```

- [ ] **Step 5: Install and look**

```bash
rsync -a mods/ ~/.config/herdr-app/mods/ && herdr-app check ~/.config/herdr-app/mods/pipeline-board | tail -3
herdr-app shot
```

Expected: a chip row (All projects, New User Offer: Unification, …). Click New User Offer (or ask Dylan to): only its cards remain; the bar shows `M0 x/y … M4`, the blocked count, and "Next up: PLAT-…". Compare the counts against Linear's project page.

---

### Task 8: Ticket window helpers — `issue-view.js` (pure)

**Files:**
- Create: `mods/pr-review/issue-view.js`
- Test: `tests/issue-view.test.mjs`

**Interfaces:**
- Produces:
  - `threads(comments) -> [{ id, at, who, body, via, replies: [{ id, at, who, body, via }] }]` — roots oldest first, replies oldest first under their root; `who` = user name, else bot name, else "Someone"; `via` = `"Slack"` when `botActor.name === "Slack"` or `externalUser` is set, else null. Replies whose parent isn't in the list become roots.
  - `historyLine(h) -> string|null` — one sentence for a Linear history entry, null when it has nothing we draw.
  - `relationRows(issue) -> [{ kind, id, title, state }]` — kind ∈ `"Blocks"`, `"Blocked by"`, `"Related"`, `"Duplicate of"`, `"Duplicated by"`.
  - `resourceRows(attachments) -> [{ title, url, source }]` — GitHub PRs excluded (they show under Links).

- [ ] **Step 1: Write the failing tests** — `tests/issue-view.test.mjs`:

```js
import { test } from "node:test";
import assert from "node:assert/strict";
import { threads, historyLine, relationRows, resourceRows } from "../mods/pr-review/issue-view.js";

test("threads group replies under their root, oldest first", () => {
  const out = threads([
    { id: "r2", createdAt: "2026-09-29T20:29:25Z", parent: { id: "root" }, user: null, botActor: { name: "Slack" }, externalUser: { name: "Linear" }, body: "connected" },
    { id: "root", createdAt: "2026-09-29T20:25:00Z", parent: null, user: { name: "Scott Loiselle" }, body: "thread" },
    { id: "r1", createdAt: "2026-09-29T20:25:50Z", parent: { id: "root" }, user: { name: "kielan" }, body: "edge case" },
    { id: "lone", createdAt: "2026-10-26T18:00:59Z", parent: { id: "missing" }, user: { name: "Chalkboard Bot" }, body: "deployed" },
  ]);
  assert.deepEqual(out.map((c) => c.id), ["root", "lone"]);
  assert.deepEqual(out[0].replies.map((c) => [c.id, c.who, c.via]), [["r1", "kielan", null], ["r2", "Slack", "Slack"]]);
});

test("history lines", () => {
  assert.equal(historyLine({ actor: null, botActor: { name: "Linear" }, fromCycle: { number: 6 }, toCycle: { number: 7 } }), "Linear moved it to Cycle 7");
  assert.equal(historyLine({ actor: { name: "Chalkboard Bot" }, addedLabels: [{ name: "mobile 2.9.1" }, { name: "mobile 2.9.2" }] }), "Chalkboard Bot added mobile 2.9.1 and mobile 2.9.2");
  assert.equal(historyLine({ actor: { name: "Scott" }, fromState: { name: "Todo" }, toState: { name: "In Progress" } }), "Scott changed status from Todo to In Progress");
  assert.equal(historyLine({ actor: { name: "Scott" }, removedLabels: [{ name: "Bug" }] }), "Scott removed Bug");
  assert.equal(historyLine({ actor: { name: "Scott" } }), null);
});

test("relation rows", () => {
  const rows = relationRows({
    relations: { nodes: [{ type: "blocks", relatedIssue: { identifier: "PLAT-2", title: "b", state: { name: "Todo" } } },
                         { type: "duplicate", relatedIssue: { identifier: "PLAT-548", title: "d", state: { name: "Done" } } }] },
    inverseRelations: { nodes: [{ type: "blocks", issue: { identifier: "PLAT-1", title: "a", state: { name: "In Progress" } } },
                                { type: "related", issue: { identifier: "PLAT-9", title: "r", state: { name: "Todo" } } }] },
  });
  assert.deepEqual(rows.map((r) => [r.kind, r.id]), [["Blocked by", "PLAT-1"], ["Blocks", "PLAT-2"], ["Related", "PLAT-9"], ["Duplicate of", "PLAT-548"]]);
});

test("resource rows skip GitHub PRs", () => {
  assert.deepEqual(resourceRows({ nodes: [
    { title: "fix(plat-744)", url: "https://github.com/ChalkboardHQ/taild-mobile/pull/9667", sourceType: "github" },
    { title: "Intercom #215476530539459", url: "https://app.intercom.com/x", sourceType: "intercom" },
    { title: "Slack: CS bug report", url: "https://chalkboardhq.slack.com/x", sourceType: "slack" },
  ] }), [
    { title: "Intercom #215476530539459", url: "https://app.intercom.com/x", source: "intercom" },
    { title: "Slack: CS bug report", url: "https://chalkboardhq.slack.com/x", source: "slack" },
  ]);
});
```

- [ ] **Step 2: Run to see it fail**

Run: `node --test tests/issue-view.test.mjs`
Expected: `Cannot find module …/issue-view.js`.

- [ ] **Step 3: Implement** — `mods/pr-review/issue-view.js`:

```js
// Pure helpers for the ticket window's Linear parts (threads, history, relations, resources).
// No herdr imports, so node can test them (tests/issue-view.test.mjs).
const byTime = (a, b) => a.at.localeCompare(b.at);

function comment(c) {
  const via = c.botActor?.name === "Slack" || c.externalUser ? "Slack" : null;
  return { id: c.id, at: c.createdAt, who: c.user?.name ?? c.botActor?.name ?? c.externalUser?.name ?? "Someone", body: c.body ?? "", via };
}

export function threads(comments) {
  const all = (comments ?? []).map((c) => ({ ...comment(c), parent: c.parent?.id ?? null }));
  const ids = new Set(all.map((c) => c.id));
  const roots = all.filter((c) => !c.parent || !ids.has(c.parent)).map(({ parent, ...c }) => ({ ...c, replies: [] }));
  const byId = new Map(roots.map((r) => [r.id, r]));
  for (const c of all) {
    if (c.parent && byId.has(c.parent)) {
      const { parent, ...reply } = c;
      byId.get(parent).replies.push(reply);
    }
  }
  for (const r of roots) r.replies.sort(byTime);
  return roots.sort(byTime);
}

const names = (xs) => {
  const n = (xs ?? []).map((x) => x.name);
  return n.length > 1 ? `${n.slice(0, -1).join(", ")} and ${n[n.length - 1]}` : n[0];
};

export function historyLine(h) {
  const who = h.actor?.name ?? h.botActor?.name ?? "Someone";
  if (h.toState && h.fromState) return `${who} changed status from ${h.fromState.name} to ${h.toState.name}`;
  if (h.toCycle) return `${who} moved it to Cycle ${h.toCycle.number}`;
  if (h.addedLabels?.length) return `${who} added ${names(h.addedLabels)}`;
  if (h.removedLabels?.length) return `${who} removed ${names(h.removedLabels)}`;
  return null;
}

const OUT = { blocks: "Blocks", related: "Related", duplicate: "Duplicate of" };
const IN = { blocks: "Blocked by", related: "Related", duplicate: "Duplicated by" };
const ORDER = ["Blocked by", "Blocks", "Related", "Duplicate of", "Duplicated by"];

export function relationRows(issue) {
  const row = (kind, x) => ({ kind, id: x.identifier, title: x.title, state: x.state?.name ?? "" });
  const rows = [
    ...(issue?.relations?.nodes ?? []).filter((r) => OUT[r.type]).map((r) => row(OUT[r.type], r.relatedIssue)),
    ...(issue?.inverseRelations?.nodes ?? []).filter((r) => IN[r.type]).map((r) => row(IN[r.type], r.issue)),
  ];
  return rows.sort((a, b) => ORDER.indexOf(a.kind) - ORDER.indexOf(b.kind));
}

export function resourceRows(attachments) {
  return (attachments?.nodes ?? [])
    .filter((a) => !/github\.com\/.+\/pull\/\d+/.test(a.url ?? ""))
    .map((a) => ({ title: a.title, url: a.url, source: a.sourceType ?? "link" }));
}
```

- [ ] **Step 4: Run to see it pass**

Run: `node --test tests/issue-view.test.mjs`
Expected: `# pass 4`, `# fail 0`.

---

### Task 9: Ticket window — what Linear's page shows

**Files:**
- Modify: `mods/pr-review/overview.js` (fork from Task 4)

**Interfaces:**
- Consumes: `threads`, `historyLine`, `relationRows`, `resourceRows` (Task 8); `setShared("pipeline.openTicket", { id })` handled by the board (Step 6 below).
- Produces: the board's `pipeline.openTicket` handler accepts an ID with no card on the board.

- [ ] **Step 1: Import.** After the `import * as fs from "fs/promises";` line in `overview.js`:

```js
import { threads, historyLine, relationRows, resourceRows } from "./issue-view.js";
```

- [ ] **Step 2: Query.** In `fetchLinear`, replace the `const query = …;` (three lines) with:

```js
        const query = `query($id: String!) { issue(id: $id) { identifier title description url priorityLabel estimate
          priority state { name color type } assignee { name } cycle { number } project { name } projectMilestone { name } team { name }
          labels(first: 12) { nodes { name color } }
          attachments(first: 20) { nodes { title subtitle url sourceType createdAt } }
          children(first: 30) { nodes { identifier title state { name type color } } }
          relations(first: 20) { nodes { type relatedIssue { identifier title state { name type color } } } }
          inverseRelations(first: 20) { nodes { type issue { identifier title state { name type color } } } }
          comments(first: 50) { nodes { id body createdAt parent { id } user { name } botActor { name } externalUser { name } } }
          history(first: 30) { nodes { createdAt actor { name } botActor { name } fromState { name } toState { name }
            addedLabels { name } removedLabels { name } fromCycle { number } toCycle { number } } } } }`;
```

- [ ] **Step 3: Sidebar — assignee, milestone, labels, resources, relations.** In `sidebar(t)`:

After the `.when(Boolean(issue?.project), …)` property line add:

```js
      .when(Boolean(issue?.projectMilestone), (el) => el.child(this.prop(t, "milestone", "Milestone", "project", issue.projectMilestone.name)))
      .when(Boolean(issue?.assignee), (el) => el.child(this.prop(t, "assignee", "Assignee", "service", issue.assignee.name)))
```

After the `sections.push(v_flex().gap(2) … Properties …);` statement add:

```js
    const labels = issue?.labels?.nodes ?? [];
    if (labels.length) sections.push(v_flex().gap(6).child(this.heading(t, "Labels")).child(h_flex().gap(6).flex_wrap()
      .children(labels.map((l) => h_flex().id(`label-${l.name}`).gap(5).items_center().px(8).h(22).rounded_full().border(1).border_color(t.border).text_size(12)
        .child(div().size(8).rounded_full().bg(l.color)).child(l.name)))));

    const resources = resourceRows(issue?.attachments);
    if (resources.length) sections.push(v_flex().gap(4).child(this.heading(t, "Resources"))
      .children(resources.map((r, i) => this.link(t, `res-${i}`, r.title, r.url, null, t.dim, r.source))));

    const rel = relationRows(issue);
    if (rel.length) sections.push(v_flex().gap(4).child(this.heading(t, "Relations")).children(rel.map((r) =>
      h_flex().id(`rel-${r.id}`).gap(8).items_center().min_h(26).cursor_pointer().hover((s) => s.text_color(t.accent ?? t.foreground))
        .tooltip(`${r.kind} · ${r.state}`)
        .on_click((_e, cx) => { cx.stop_propagation(); setShared("pipeline.openTicket", { id: r.id }); })
        .child(div().w(76).flex_none().text_size(11).text_color(t.dim).child(r.kind))
        .child(div().flex_none().text_size(11.5).font_family("JetBrains Mono").text_color(t.muted).child(r.id))
        .child(div().flex_1().min_w(0).truncate().child(r.title)))));
```

- [ ] **Step 4: Main column — breadcrumb, sub-issues, threads, history.** Replace the body of `main(t)` (from `const items = [` to the end of the returned array) with:

```js
    const crumbs = [issue?.team?.name, issue?.cycle ? `Cycle ${issue.cycle.number}` : null, p.ticket].filter(Boolean).join("  ›  ");
    const subs = issue?.children?.nodes ?? [];
    // Activity, oldest first like Linear: comment threads, Linear's history, the pipeline's stages.
    const items = [
      ...threads(issue?.comments?.nodes).map((c) => ({ at: c.at, thread: c })),
      ...(issue?.history?.nodes ?? []).map((h) => ({ at: h.createdAt, line: historyLine(h) })).filter((x) => x.line),
      ...(k?.history ?? []).map((h) => ({ at: h.at, line: `Pipeline: ${this.stages[h.stage]?.label ?? h.stage}${h.note ? ` · ${h.note}` : ""}` })),
    ].sort((a, b) => a.at.localeCompare(b.at));
    const bubble = (c, key) => v_flex().gap(4).p(10).rounded(8).border(1).border_color(t.border).bg(t.surface)
      .child(h_flex().gap(6).text_size(12).child(div().font_medium().child(c.who)).child(div().text_color(t.dim).child(ago(c.at)))
        .when(Boolean(c.via), (el) => el.child(div().text_color(t.dim).child(`via ${c.via}`))))
      .child(TextView.markdown(key, c.body).selectable(true).text_size(13));
    return [
      div().text_size(12).text_color(t.dim).child(crumbs),
      div().text_size(21).font_semibold().line_height(1.3).child(issue?.title ?? k?.title ?? p.title ?? ""),
      issue?.description
        ? TextView.markdown(`desc-${p.ticket}`, issue.description).selectable(true).text_size(13.5).text_color(t.foreground)
        : div().text_color(t.dim).child(this.linearError ? `Linear: ${this.linearError}` : issue ? "No description" : "Loading from Linear…"),
      ...(subs.length ? [v_flex().gap(4).child(div().text_size(13).font_semibold().child(`Sub-issues · ${subs.length}`)).children(subs.map((s) =>
        h_flex().id(`sub-${s.identifier}`).gap(8).items_center().h(28).px(8).rounded(6).cursor_pointer().hover((st) => st.bg(t.hover))
          .on_click((_e, cx) => { cx.stop_propagation(); setShared("pipeline.openTicket", { id: s.identifier }); })
          .child(svg(`mods/pr-review/icons/${this.statusIcon(s.state)}.svg`).size(14).flex_none().text_color(s.state?.color ?? t.dim))
          .child(div().flex_none().text_size(11.5).text_color(t.muted).child(s.identifier))
          .child(div().flex_1().min_w(0).truncate().child(s.title))))] : []),
      div().h(1).bg(t.border).my(8),
      div().text_size(14).font_semibold().child("Activity"),
      ...items.map((a, i) => a.thread
        ? v_flex().gap(6)
          .child(bubble(a.thread, `c-${p.ticket}-${i}`))
          .when(a.thread.replies.length > 0, (el) => el.child(v_flex().pl(18).gap(6).border_l(2).border_color(t.border).ml(10)
            .children(a.thread.replies.map((r, j) => bubble(r, `c-${p.ticket}-${i}-${j}`)))))
        : h_flex().gap(8).items_start().text_size(12).text_color(t.muted)
          .child(div().size(6).mt(6).flex_none().rounded_full().bg(t.dim))
          .child(div().flex_1().min_w(0).child(a.line))
          .child(div().flex_none().text_color(t.dim).child(ago(a.at)))),
    ];
```

(The first line of `main` — `const p = this.props; const k = this.ticket; const issue = this.issue;` — stays. The narrow layout slices `main.slice(0, 2)` for breadcrumb + title, which still holds.)

- [ ] **Step 5: Ship the helper with the mod.** `rsync -a mods/ ~/.config/herdr-app/mods/` copies `issue-view.js` next to `overview.js`.

- [ ] **Step 6: Board opens tickets it has no card for.** In `mods/pipeline-board/main.js` `render`, replace:

```js
      const card = this.cards().find((x) => x.id === reopen.id);
      if (card) this.openTicket(card, reopen);
```

with:

```js
      const card = this.cards().find((x) => x.id === reopen.id) ?? { id: reopen.id, title: "", phase: "todo", prs: [], tracked: false };
      this.openTicket(card, reopen);
```

- [ ] **Step 7: Install and compare with Linear**

```bash
rsync -a mods/ ~/.config/herdr-app/mods/
herdr-app check ~/.config/herdr-app/mods/pr-review | tail -3; herdr-app check ~/.config/herdr-app/mods/pipeline-board | tail -3
```

Open PLAT-744 from the board (or ask Dylan to). Expected against Linear's page: breadcrumb `Platform › Cycle 7 › PLAT-744`; labels Bug, merged to beta, mobile 2.9.0/2.9.1/2.9.2 with colours; Resources: Intercom #215476530539459 and Slack: CS bug report; Relations: PLAT-548 (clicking it opens PLAT-548's window); Activity: Scott's thread with kielan's and the Slack replies indented under it, "Linear moved it to Cycle 7", "Chalkboard Bot added mobile 2.9.1".

---

### Task 10: `/project-lead` command

**Files:**
- Create: `claude/commands/project-lead.md`

**Interfaces:**
- Consumes: `pipe project NAME [--lead T] [--decline ID]`, `pipe start/set/need/archive`, `pipe kickoff ID` (Tasks 2–3); the board's "Lead this project" button sends `/project-lead "<name>"`.

- [ ] **Step 1: Check `hc wait`'s timeout flag**

Run: `hc --skill | sed -n '/Talk, wait/,/^## /p'` and `hc wait --help 2>&1 | head -20`.
Use whatever it documents for "until a message or N seconds" in Step 2 (expected `hc wait --children any --timeout 300`; if the flag is named differently, substitute it in the file below).

- [ ] **Step 2: Write the command** — `claude/commands/project-lead.md`:

````markdown
---
description: Lead one Linear project through Dylan's pipeline: watch every ticket, propose what to start next, flag what's stuck
argument-hint: "<Linear project name>" [dry]
---

You are the **project lead** for the Linear project `$ARGUMENTS` (the name in quotes; a trailing
`dry` means dry run). Shepherds run tickets; you run the project. You never write code, merge,
push, edit Linear, or start a ticket on your own: every start is Dylan's "Start".

Tools: `pipe` (`pipe help`), `hc` (`hc --skill` if unsure).

## Each round

1. `pipe project "<name>" --lead $HC_TERMINAL_ID` (in a dry run: without `--lead`). It prints the
   plan, already computed and saved for the board: `active`, `blocked`, `startable`, `stuck`,
   `next`, `propose`, `milestones`. Don't recompute any of it; act on it.
2. **Dry run:** print a short report (milestones done/total, active, blocked with blockers,
   startable in order, stuck, and the proposal you'd make with why) and stop. Raise nothing.
3. **Proposal.** If `propose` is set, ask once:
   ```sh
   pipe start <ID> --title "<title>" --url "https://linear.app/chalkboard/issue/<ID>"
   pipe set <ID> proposed
   pipe need <ID> "Start <ID> now? <milestone>; unblocks <unblocks or 'nothing'>." --option Start --option "Not yet" --from $HC_TERMINAL_ID
   ```
   `pipe project` won't propose again while that ticket sits at `proposed`.
4. **Stuck.** For each `stuck` entry not already flagged this session, and only if the ticket has
   no open need: `pipe need <ID> "<ID> has been at <stage> for <days> days" --from $HC_TERMINAL_ID`
   (no options; Dylan clears it with Done or by talking to its shepherd).
5. Wait: `hc wait --children any --timeout 300`. It returns on Dylan's answer, a shepherd's
   news, or after 5 minutes. Then go to 1.

## Dylan's answers

They arrive as a message starting "Dylan's answer" naming the ticket.

- **Start** → `pipe kickoff <ID>` (starts its shepherd as your child, moves it to starting).
- **Not yet** → `pipe project "<name>" --decline <ID>` then `pipe archive <ID>` (the card goes back
  to plain Todo; it won't be proposed again for 24h).
- Anything else → answer him in your session and re-ask with `pipe need` if a decision is still open.

## Rules

- At most one open proposal; the plan's `max_active` (2) already caps how many project tickets run.
- Never `pipe set` a ticket a shepherd owns; never message a shepherd except to relay Dylan.
- If `pipe project` fails (Linear down), say so once in your session and keep waiting.
````

- [ ] **Step 3: Dry run against the real project**

`install.sh` symlinks `claude/commands/*.md`, so after Task 11's install, run in a Herdr tab:
`claude "/project-lead \"New User Offer: Unification\" dry"`.
Expected: the report lists PLAT-1119 as blocked by PLAT-1118 and names one proposal with its milestone and what it unblocks; `pipe ls` shows no new tickets.

---

### Task 11: Install and end-to-end check

**Files:** none new.

- [ ] **Step 1: All tests**

```bash
cd ~/Documents/projects/herdr_setup
python3 -m unittest tests.test_pipe_project -v && node --test tests/
```

Expected: 14 Python tests OK; node `# fail 0`.

- [ ] **Step 2: Install** — ask Dylan to run `! ~/Documents/projects/herdr_setup/install.sh` (it touches `~/.claude/settings.json`, which only he may run). Expected tail: `no config errors`, `done.`

- [ ] **Step 3: Board** — switch to the pipeline layout; pick New User Offer; check chips, blocked tags, the bar's milestone counts against Linear's project page, and "Next up".

- [ ] **Step 4: Ticket window** — open PLAT-744 and run the comparison list from Task 9 Step 7.

- [ ] **Step 5: Orchestrator, live** — press "Lead this project". Within a round a ✋ "Start PLAT-… now?" appears in Needs you with Start / Not yet. Press **Not yet**: the card goes back to plain Todo and `cat ~/.claude/pipeline/projects/new-user-offer-unification.json` shows it under `declined`. Don't press Start unless Dylan wants that ticket started now.
