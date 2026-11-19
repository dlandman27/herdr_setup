import contextlib, importlib.machinery, importlib.util, io, json, os, shutil, tempfile, unittest
from datetime import datetime, timedelta, timezone

REPO = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))


def load_pipe(root):
    os.environ["PIPELINE_ROOT"] = root
    loader = importlib.machinery.SourceFileLoader("pipe_under_test", os.path.join(REPO, "pipeline/bin/pipe"))
    mod = importlib.util.module_from_spec(importlib.util.spec_from_loader("pipe_under_test", loader))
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
PHASE = {"starting": "build", "building": "build", "qa-beta": "beta", "ready-for-prod": "ready", "released": "shipped"}
CFG = {"max_active": 2, "stuck_days": 2}


def quiet(fn, *a):
    buf = io.StringIO()
    with contextlib.redirect_stdout(buf):
        fn(*a)
    return buf.getvalue()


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
        self.assertEqual(sorted(names, key=self.pipe.milestone_rank),
                         ["M0: Infrastructure", "M2: Cards at KYC", "M10: Later", "Old plan: Deposit screen"])

    def test_blocked_by_unfinished_blocker(self):
        p = self.plan(project(issue("PLAT-1"), issue("PLAT-2", blocked_by=[("PLAT-1", "backlog")])))
        self.assertEqual(p["blocked"], [{"id": "PLAT-2", "title": "title PLAT-2", "by": ["PLAT-1"]}])
        self.assertEqual(p["startable"], ["PLAT-1"])
        self.assertEqual(p["next"]["unblocks"], ["PLAT-2"])

    def test_duplicates_count_as_finished(self):
        p = self.plan(project(issue("PLAT-1", state="duplicate"), issue("PLAT-2", blocked_by=[("PLAT-1", "duplicate")])))
        self.assertEqual((p["startable"], [t["done"] for t in p["tickets"]]), (["PLAT-2"], [True, False]))

    def test_finished_blocker_frees_ticket(self):
        p = self.plan(project(issue("PLAT-2", blocked_by=[("PLAT-1", "completed")])))
        self.assertEqual((p["blocked"], p["startable"]), ([], ["PLAT-2"]))

    def test_shipped_in_ledger_counts_as_finished(self):
        ledger = [{"id": "PLAT-1", "stage": "released", "history": []}]
        p = self.plan(project(issue("PLAT-1", state="started"), issue("PLAT-2", blocked_by=[("PLAT-1", "started")])), ledger)
        self.assertEqual((p["startable"], p["active"]), (["PLAT-2"], []))

    def test_order_milestone_then_priority(self):
        p = self.plan(project(issue("PLAT-3", milestone="M1: Banner in the app", priority=1),
                              issue("PLAT-4", priority=0), issue("PLAT-5", priority=2)))
        self.assertEqual(p["startable"], ["PLAT-5", "PLAT-4", "PLAT-3"])

    def test_others_tickets_not_startable_nor_active(self):
        p = self.plan(project(issue("PLAT-1", mine=False), issue("PLAT-2", state="started", mine=False)))
        self.assertEqual((p["startable"], p["active"]), ([], []))
        self.assertEqual([t["mine"] for t in p["tickets"]], [False, False])

    def test_start_fills_the_cap(self):
        p = self.plan(project(issue("PLAT-1", state="started"), issue("PLAT-2"), issue("PLAT-3")))
        self.assertEqual([c["id"] for c in p["start"]], ["PLAT-2"])
        p = self.plan(project(issue("PLAT-1", state="started"), issue("PLAT-2", state="started"), issue("PLAT-3")))
        self.assertEqual(p["start"], [])
        self.assertEqual(p["next"]["id"], "PLAT-3")

    def test_paused_starts_nothing(self):
        p = self.plan(project(issue("PLAT-1")), state={"paused": True})
        self.assertEqual((p["start"], p["paused"]), ([], True))

    def test_untracked_flags_my_work_the_board_doesnt_know(self):
        pr = issue("PLAT-3"); pr["attachments"] = {"nodes": [{"url": "https://github.com/chalkboard/cb-backoffice/pull/586"}]}
        p = self.plan(project(issue("PLAT-1", state="started"), issue("PLAT-2", state="started"), pr,
                              issue("PLAT-4"), issue("PLAT-5", state="started", mine=False), issue("PLAT-6", state="completed")),
                      [{"id": "PLAT-2", "stage": "building", "service": "backoffice"}])
        self.assertEqual([u["id"] for u in p["untracked"]], ["PLAT-1", "PLAT-3"])
        self.assertEqual(p["untracked"][1]["prs"], ["https://github.com/chalkboard/cb-backoffice/pull/586"])

    def test_unserviced_flags_tracked_tickets_without_a_service(self):
        p = self.plan(project(issue("PLAT-1", state="started"), issue("PLAT-2", state="started"), issue("PLAT-3", state="completed")),
                      [{"id": "PLAT-1", "stage": "building", "service": ""}, {"id": "PLAT-2", "stage": "building", "service": "users-api"},
                       {"id": "PLAT-3", "stage": "building"}])
        self.assertEqual(p["unserviced"], ["PLAT-1"])

    def test_stuck_after_two_days(self):
        since = (AT - timedelta(days=3)).isoformat()
        ledger = [{"id": "PLAT-1", "stage": "building", "history": [{"stage": "building", "at": since}]}]
        p = self.plan(project(issue("PLAT-1", state="started")), ledger)
        self.assertEqual(p["stuck"], [{"id": "PLAT-1", "stage": "building", "days": 3}])
        ledger[0]["history"][0]["at"] = (AT - timedelta(days=1)).isoformat()
        self.assertEqual(self.plan(project(issue("PLAT-1", state="started")), ledger)["stuck"], [])

    def test_milestones_and_tickets_in_order(self):
        p = self.plan(project(issue("PLAT-3", milestone="M1: Banner in the app"), issue("PLAT-1", state="completed"), issue("PLAT-2")))
        self.assertEqual([{k: m[k] for k in ("name", "done", "total")} for m in p["milestones"]],
                         [{"name": "M0: Infrastructure", "done": 1, "total": 2}, {"name": "M1: Banner in the app", "done": 0, "total": 1}])

        self.assertEqual([t["id"] for t in p["tickets"]], ["PLAT-1", "PLAT-2", "PLAT-3"])
        self.assertTrue(p["tickets"][0]["done"])

    def test_milestone_ready_for_its_captain_once_all_in_beta(self):
        issues = project(issue("PLAT-1", state="started"), issue("PLAT-2", state="started"), issue("PLAT-3", state="completed"))
        ledger = [{"id": "PLAT-1", "stage": "qa-beta", "history": []}, {"id": "PLAT-2", "stage": "building", "history": []}]
        m0 = lambda p: next(m for m in p["milestones"] if m["name"].startswith("M0"))
        self.assertFalse(m0(self.plan(issues, ledger))["in_beta"])
        ledger[1]["stage"] = "ready-for-prod"
        p = self.plan(issues, ledger, state={"captains": {"M0: Infrastructure": "t9"}})
        self.assertEqual((m0(p)["in_beta"], m0(p)["captain"]), (True, "t9"))


class ProjectCommand(Root):
    def test_writes_plan_keeps_lead_log_pause(self):
        self.pipe.fetch_project = lambda name, must=True: project(issue("PLAT-1"), issue("PLAT-2"))
        out = os.path.join(self.root, "projects", "new-user-offer-unification.json")
        printed = json.loads(quiet(self.pipe.cmd_project, ["New User Offer: Unification", "--lead", "t9", "--log", "Started PLAT-1"]))
        self.assertEqual(printed, json.load(open(out)))
        self.assertEqual((printed["lead"], printed["log"][0]["text"]), ("t9", "Started PLAT-1"))
        quiet(self.pipe.cmd_project, ["New User Offer: Unification", "--pause"])
        again = json.load(open(out))
        self.assertEqual((again["lead"], len(again["log"]), again["paused"], again["start"]), ("t9", 1, True, []))
        quiet(self.pipe.cmd_project, ["New User Offer: Unification", "--resume"])
        self.assertFalse(json.load(open(out))["paused"])

    def test_queen_finds_the_live_lead(self):
        self.pipe.fetch_project = lambda name, must=True: project(issue("PLAT-1"))
        quiet(self.pipe.cmd_project, ["New User Offer: Unification", "--lead", "t9"])
        self.pipe.live_terminals = lambda: {"t9"}
        self.assertEqual(quiet(self.pipe.cmd_queen, ["PLAT-1"]).strip(), "t9")
        self.assertEqual(quiet(self.pipe.cmd_queen, ["PLAT-99"]).strip(), "")
        self.pipe.live_terminals = lambda: set()
        self.assertEqual(quiet(self.pipe.cmd_queen, ["PLAT-1"]).strip(), "")


class Kickoff(Root):
    def test_kickoff_tracks_and_runs_shepherd(self):
        bin_dir = tempfile.mkdtemp()
        log = os.path.join(bin_dir, "args.txt")
        with open(os.path.join(bin_dir, "hc"), "w") as f:
            f.write(f'#!/bin/sh\nprintf "%s\\n" "$@" > {log}\necho \'{{"address": "t42"}}\'\n')
        os.chmod(os.path.join(bin_dir, "hc"), 0o755)
        old = os.environ["PATH"]
        os.environ["PATH"] = bin_dir + os.pathsep + old
        try:
            out = json.loads(quiet(self.pipe.cmd_kickoff, ["PLAT-7", "--title", "Banner"]))
        finally:
            os.environ["PATH"] = old
        self.assertEqual(out, {"ticket": "PLAT-7", "terminal": "t42"})
        t = self.pipe.read("PLAT-7")
        self.assertEqual((t["stage"], t["title"]), ("starting", "Banner"))
        args = open(log).read().split("\n")
        self.assertEqual(args[-2], "/shepherd PLAT-7")
        self.assertIn("--bg", args)
        shutil.rmtree(bin_dir)


class Captain(Root):
    def test_captain_starts_once_with_a_famous_name(self):
        q = self.pipe
        q.fetch_project = lambda name, must=True: None
        quiet(q.cmd_hive, ["new", "Referral Rewards", "--idea", "x"])
        h = q.read_hive("Referral Rewards")
        h["milestones"] = [{"name": "M0: Infrastructure", "done": 0, "total": 1}, {"name": "M1: App", "done": 0, "total": 1}]
        q.write_hive(h)
        bin_dir = tempfile.mkdtemp()
        log = os.path.join(bin_dir, "args.txt")
        with open(os.path.join(bin_dir, "hc"), "w") as f:
            f.write(f'#!/bin/sh\nprintf "%s\\n" "$@" > {log}\necho \'{{"address": "t77"}}\'\n')
        os.chmod(os.path.join(bin_dir, "hc"), 0o755)
        old = os.environ["PATH"]
        os.environ["PATH"] = bin_dir + os.pathsep + old
        try:
            out = json.loads(quiet(q.cmd_captain, ["Referral Rewards", "M0"]))
            out2 = json.loads(quiet(q.cmd_captain, ["Referral Rewards", "M1: App"]))
        finally:
            os.environ["PATH"] = old
            shutil.rmtree(bin_dir, ignore_errors=True)
        self.assertEqual(out, {"milestone": "M0: Infrastructure", "captain": "t77", "name": "Picard"})
        self.assertEqual(out2["name"], "Jack Sparrow")
        h = q.read_hive("Referral Rewards")
        self.assertEqual(h["captains"], {"M0: Infrastructure": "t77", "M1: App": "t77"})


class Hive(Root):
    def test_new_hive_lives_before_linear(self):
        self.pipe.fetch_project = lambda name, must=True: None if not must else self.fail("must not require Linear")
        quiet(self.pipe.cmd_hive, ["new", "Referral Rewards", "--idea", "Give users a reward for each friend who deposits"])
        plan = json.loads(quiet(self.pipe.cmd_project, ["Referral Rewards", "--lead", "t5"]))
        self.assertEqual((plan["project"], plan["phase"], plan["tickets"], plan["lead"]), ("Referral Rewards", "prd", [], "t5"))
        self.assertEqual(plan["idea"], "Give users a reward for each friend who deposits")

    def test_each_hive_gets_its_own_queen_for_good(self):
        self.pipe.fetch_project = lambda name, must=True: None
        quiet(self.pipe.cmd_hive, ["new", "Referral Rewards", "--idea", "x"])
        quiet(self.pipe.cmd_hive, ["new", "Dark Mode", "--idea", "y"])
        self.assertEqual(self.pipe.read_hive("Referral Rewards")["queen"], "Cleopatra")
        self.assertEqual(self.pipe.read_hive("Dark Mode")["queen"], "Elizabeth I")
        plan = json.loads(quiet(self.pipe.cmd_project, ["Referral Rewards", "--lead", "t5"]))
        self.assertEqual(plan["queen"], "Cleopatra")  # a round keeps her name
        self.assertEqual(self.pipe.read_hive("Referral Rewards")["queen"], "Cleopatra")

    def test_set_need_clear(self):
        quiet(self.pipe.cmd_hive, ["new", "Referral Rewards", "--idea", "x"])
        quiet(self.pipe.cmd_hive, ["set", "Referral Rewards", "--phase", "prd-approval", "--prd", "https://notion.so/prd"])
        quiet(self.pipe.cmd_hive, ["need", "Referral Rewards", "Approve the PRD?", "--option", "Approve", "--option", "Changes", "--from", "t5"])
        h = self.pipe.read_hive("Referral Rewards")
        self.assertEqual((h["phase"], h["docs"]["prd"]), ("prd-approval", "https://notion.so/prd"))
        self.assertEqual(h["needs"]["options"], ["Approve", "Changes"])
        self.assertEqual(h["needs"]["from"], "t5")
        quiet(self.pipe.cmd_hive, ["clear", "Referral Rewards"])
        self.assertNotIn("needs", self.pipe.read_hive("Referral Rewards"))
        quiet(self.pipe.cmd_hive, ["log", "Referral Rewards", "Critic: Needs changes, 2 blockers fixed"])
        log = self.pipe.read_hive("Referral Rewards")["log"]
        self.assertEqual(log[0]["phase"], "idea")
        self.assertEqual([(e["phase"], e["text"]) for e in log[1:]], [("prd", "Moved on to prd-approval"), ("prd-approval", "Critic: Needs changes, 2 blockers fixed")])
        listed = json.loads(quiet(self.pipe.cmd_hive, ["ls"]))
        self.assertEqual([x["project"] for x in listed], ["Referral Rewards"])

    def test_bad_phase_and_duplicate_refused(self):
        quiet(self.pipe.cmd_hive, ["new", "Referral Rewards", "--idea", "x"])
        with self.assertRaises(SystemExit):
            quiet(self.pipe.cmd_hive, ["new", "Referral Rewards", "--idea", "y"])
        with self.assertRaises(SystemExit):
            quiet(self.pipe.cmd_hive, ["set", "Referral Rewards", "--phase", "shipping-it"])


class LinearSync(Root):
    def sync(self, on):
        real = self.pipe.config
        self.pipe.config = lambda: {**real(), "linear_sync": on}

    def test_released_moves_linear_to_done_even_with_sync_off(self):
        self.sync(False)
        moved = []
        self.pipe.linear_status = lambda i, status: moved.append((i, status))
        quiet(self.pipe.cmd_start, ["PLAT-7"])
        quiet(self.pipe.cmd_set, ["PLAT-7", "ready-for-prod"])
        self.assertEqual(moved, [])  # linear_sync is off: ordinary stages leave Linear alone
        quiet(self.pipe.cmd_set, ["PLAT-7", "released"])
        self.assertEqual(moved, [("PLAT-7", "Done")])

    def test_sync_on_moves_every_stage(self):
        self.sync(True)
        moved = []
        self.pipe.linear_status = lambda i, status: moved.append(status)
        quiet(self.pipe.cmd_start, ["PLAT-9"])
        for stage in ("building", "qa-alpha", "deploying-beta", "qa-beta", "ready-for-prod", "shipping", "released"):
            quiet(self.pipe.cmd_set, ["PLAT-9", stage])
        self.assertEqual(moved[-7:], ["In Progress", "Code Review", "Ready for QA", "In QA", "Ready for Production", "in Release", "Done"])

    def test_every_stage_names_a_real_status(self):
        team = {"In Progress", "Code Review", "Ready for QA", "In QA", "Ready for Production", "in Release", "Done"}
        named = {k: v["linear"] for k, v in self.pipe.stages().items() if v.get("linear")}
        self.assertTrue(set(named.values()) <= team, named)
        for k in ("building", "qa-alpha", "qa-beta", "ready-for-prod", "released"):
            self.assertIn(k, named)

    def test_never_reopens_a_closed_issue(self):
        calls = []
        def fake(q, v):
            calls.append(q)
            if q.startswith("query"):
                return {"issue": {"id": "x", "state": {"name": "Done", "type": "completed"},
                                  "team": {"states": {"nodes": [{"id": "s1", "name": "In Progress"}]}}}}
        self.pipe.linear = fake
        self.assertIsNone(self.pipe.linear_status("PLAT-1", "In Progress"))
        self.assertFalse(any(q.startswith("mutation") for q in calls))
        self.assertEqual(self.pipe.linear_status("PLAT-1", "In Progress", force=True), "Done")
        self.assertTrue(any(q.startswith("mutation") for q in calls))

    def test_failed_linear_update_is_loud(self):
        def fail(i, status):
            raise SystemExit("Linear: rate limited")
        self.pipe.linear_status = fail
        self.pipe.time.sleep = lambda s: None
        quiet(self.pipe.cmd_start, ["PLAT-8"])
        import contextlib, io
        err = io.StringIO()
        with contextlib.redirect_stderr(err):
            quiet(self.pipe.cmd_set, ["PLAT-8", "released"])
        t = self.pipe.read("PLAT-8")
        self.assertEqual(t["stage"], "released")
        self.assertIn("rate limited", t["linear_error"])
        self.assertIn("pipe linear PLAT-8", t["note"])
        self.assertIn("warning", err.getvalue())


class Memory(Root):
    def test_add_dedupe_cap_and_sections(self):
        q = self.pipe
        self.assertEqual(quiet(q.cmd_memory, ["add", "repo", "cb-backoffice", "--section", "knowledge", "--ticket", "PLAT-1118", "Offers live in src/modules/users/new-user-offer-config"]).strip(), "remembered")
        self.assertEqual(quiet(q.cmd_memory, ["add", "repo", "cb-backoffice", "--section", "knowledge", "offers live in src/modules/users/new-user-offer-config."]).strip(), "already remembered")
        quiet(q.cmd_memory, ["add", "repo", "cb-backoffice", "--section", "learnings", "Reset alpha data before QA"])
        m = q.read_memory("repo", "cb-backoffice")
        self.assertEqual(len(m["knowledge"]), 1)
        self.assertIn("PLAT-1118", m["knowledge"][0])
        self.assertEqual(m["learnings"][0].split("] ", 1)[1], "Reset alpha data before QA")
        for i in range(50):
            q.add_memory("repo", "cb-backoffice", "learnings", f"lesson {i}")
        self.assertEqual(len(q.read_memory("repo", "cb-backoffice")["learnings"]), 40)
        self.assertIn("lesson 49", q.read_memory("repo", "cb-backoffice")["learnings"][-1])

    def test_memory_for_ticket_gathers_repos_project_role(self):
        q = self.pipe
        quiet(q.cmd_start, ["PLAT-9", "--repo", "cb-backoffice"])
        quiet(q.cmd_field, ["PLAT-9", "repos=cb-backoffice,models"])
        q.add_memory("repo", "cb-backoffice", "knowledge", "backoffice fact")
        q.add_memory("repo", "models", "patterns", "models pattern")
        q.add_memory("role", "builder", "patterns", "builders forget changesets")
        q.fetch_project = lambda name, must=True: project(issue("PLAT-9"))
        quiet(q.cmd_project, ["New User Offer: Unification"])
        q.add_memory("project", "New User Offer: Unification", "learnings", "flag everything")
        text = quiet(q.cmd_memory, ["for", "PLAT-9", "--role", "builder"])
        for want in ("Repo: cb-backoffice", "backoffice fact", "Repo: models", "models pattern", "Project: New User Offer", "flag everything", "builders forget changesets"):
            self.assertIn(want, text)


if __name__ == "__main__":
    unittest.main()


class Digest(Root):
    def test_moved_shipped_stuck_needs_and_queens(self):
        q = self.pipe
        at = q.parse_time("2026-11-12T09:00:00Z")
        info = {"building": {"label": "Building"}, "qa-alpha": {"label": "Testing alpha"}, "released": {"label": "Released"}}
        tickets = [
            {"id": "PLAT-1", "title": "moves", "stage": "qa-alpha", "history": [
                {"stage": "building", "at": "2026-11-10T09:00:00Z"}, {"stage": "qa-alpha", "at": "2026-11-12T08:00:00Z"}]},
            {"id": "PLAT-2", "title": "ships", "stage": "released", "history": [{"stage": "released", "at": "2026-11-12T07:00:00Z"}]},
            {"id": "PLAT-3", "title": "stuck", "stage": "building", "history": [{"stage": "building", "at": "2026-11-08T09:00:00Z"}],
             "needs": {"text": "Approve the merge?"}},
        ]
        hives = [{"project": "NUO", "queen": "Cleopatra", "phase": "building", "log": [
            {"at": "2026-11-12T06:00:00Z", "text": "Started PLAT-1"}, {"at": "2026-11-01T06:00:00Z", "text": "old"}]}]
        d = q.make_digest(tickets, hives, info, at)
        self.assertEqual([(x["id"], x["from"], x["to"]) for x in d["moved"]], [("PLAT-1", "Building", "Testing alpha")])
        self.assertEqual([x["id"] for x in d["shipped"]], ["PLAT-2"])
        self.assertEqual([(x["id"], x["days"]) for x in d["stuck"]], [("PLAT-3", 4)])
        self.assertEqual([x["id"] for x in d["needs"]], ["PLAT-3"])
        self.assertEqual(d["queens"][0]["did"], ["Started PLAT-1"])
        self.assertIn("PLAT-1 Building → Testing alpha", q.digest_text(d))


class Spec(Root):
    def test_doc_links_from_a_description(self):
        text = ("Plan: [NUO Plan](<https://app.notion.com/p/413>)\nBuilds on [Pulls](https://linear.app/x/project/p)"
                " and https://docs.google.com/document/d/abc plus [NUO Plan](<https://app.notion.com/p/413>) again")
        self.assertEqual(self.pipe.doc_links(text), [
            {"title": "NUO Plan", "url": "https://app.notion.com/p/413"},
            {"title": "Pulls", "url": "https://linear.app/x/project/p"},
            {"title": "https://docs.google.com/document/d/abc", "url": "https://docs.google.com/document/d/abc"}])


class Names(Root):
    def test_names_never_repeat_while_in_use(self):
        q = self.pipe
        pool = q.ROBOTS["qa"]
        given = []
        for i in range(len(pool)):
            quiet(q.cmd_start, [f"PLAT-{100 + i}"])
            with q.ticket(f"PLAT-{100 + i}") as t:
                t.setdefault("robots", {})["qa"] = q.pick_robot("qa", t)
                given.append(t["robots"]["qa"])
        self.assertEqual(sorted(given), sorted(pool))
        quiet(q.cmd_start, ["PLAT-999"])
        with self.assertRaises(SystemExit):
            q.pick_robot("qa", q.read("PLAT-999"))
        with q.ticket("PLAT-100") as t:
            t["stage"] = "released"
        self.assertEqual(q.pick_robot("qa", q.read("PLAT-999")), given[0])  # a shipped ticket frees its name


class Pause(Root):
    def test_pause_holds_the_stage_and_resume_restores_it(self):
        q = self.pipe
        sent = []
        claude = '{"state": "live", "foreground": {"name": "claude"}}'
        q.hc = lambda *a: sent.append(a) or type("R", (), {"returncode": 0, "stdout": claude if a[0] == "get" else "", "stderr": ""})()
        q.live_terminals = lambda: {"t5", "t6"}
        quiet(q.cmd_start, ["PLAT-7"])
        quiet(q.cmd_set, ["PLAT-7", "building"])
        with q.ticket("PLAT-7") as t:
            t["agents"] = {"shepherd": "t5", "builder": "t6"}
        quiet(q.cmd_pause, ["PLAT-7", "--note", "wrong file"])
        t = q.read("PLAT-7")
        self.assertEqual((t["stage"], t["paused_from"]), ("paused", "building"))
        self.assertIn(("interrupt", "t6"), sent)
        quiet(q.cmd_resume, ["PLAT-7", "--note", "use the v2 DTO"])
        t = q.read("PLAT-7")
        self.assertEqual(t["stage"], "building")
        self.assertNotIn("paused_from", t)
        self.assertTrue(any("use the v2 DTO" in " ".join(a) for a in sent))


class ReleasePlan(Root):
    def test_wave_status_from_the_tickets(self):
        q = self.pipe
        ph = {"building": "build", "qa-beta": "beta", "ready-for-prod": "ready", "preparing": "preparing", "released": "shipped"}
        w = {"name": "1", "tickets": [{"ticket": "PLAT-1"}, {"ticket": "PLAT-2"}]}
        led = [{"id": "PLAT-1", "stage": "qa-beta"}, {"id": "PLAT-2", "stage": "building"}]
        self.assertEqual(q.wave_status(w, led, ph, set())["status"], "waiting")
        led[1]["stage"] = "ready-for-prod"
        self.assertEqual(q.wave_status(w, led, ph, set())["status"], "ready")
        led[0]["stage"] = "preparing"
        self.assertEqual(q.wave_status(w, led, ph, set())["status"], "shipping")
        self.assertEqual(q.wave_status(w, led, ph, {"PLAT-1", "PLAT-2"})["status"], "shipped")

    def test_plan_is_checked_versioned_and_approved(self):
        q = self.pipe
        q.fetch_project = lambda name, must=True: None
        quiet(q.cmd_hive, ["new", "Referral Rewards", "--idea", "x"])
        h = q.read_hive("Referral Rewards"); h["tickets"] = [{"id": "PLAT-1"}, {"id": "PLAT-2"}]; q.write_hive(h)
        f = os.path.join(tempfile.mkdtemp(), "plan.json")
        json.dump({"waves": [{"name": "Contract", "tickets": [{"ticket": "PLAT-1"}]}, {"name": "Grant", "tickets": [{"ticket": "PLAT-1"}]}]}, open(f, "w"))
        with self.assertRaises(SystemExit):
            q.cmd_release_plan(["Referral Rewards", "--file", f])  # a ticket in two waves
        json.dump({"waves": [{"name": "Contract", "tickets": [{"ticket": "PLAT-1"}]}, {"name": "Grant", "tickets": [{"ticket": "PLAT-2"}]}]}, open(f, "w"))
        quiet(q.cmd_release_plan, ["Referral Rewards", "--file", f])
        quiet(q.cmd_release_plan, ["Referral Rewards", "--approved"])
        rp = q.read_hive("Referral Rewards")["release_plan"]
        self.assertEqual((rp["version"], bool(rp["approved"])), (1, True))
        quiet(q.cmd_release_plan, ["Referral Rewards", "--file", f])
        rp = q.read_hive("Referral Rewards")["release_plan"]
        self.assertEqual((rp["version"], rp["approved"]), (2, None))  # a new version needs approving again


class RecheckVerdict(Root):
    """What GitHub says about a ticket awaiting approval decides where recheck moves it."""

    def pr(self, state, review, checks="passing"):
        return {"state": state, "review": review, "checks": checks}

    def test_verdicts(self):
        v = self.pipe.recheck_verdict
        self.assertEqual(v([]), "no-pr")
        self.assertEqual(v([self.pr("merged", "approved")]), "merged")
        self.assertEqual(v([self.pr("merged", "approved"), self.pr("open", "approved")]), "approved")
        self.assertEqual(v([self.pr("open", "changes_requested")]), "changes")
        self.assertEqual(v([self.pr("open", "review_required", "failing")]), "failing")
        self.assertEqual(v([self.pr("open", "review_required")]), "waiting")

    def test_moves(self):
        self.assertEqual(self.pipe.RECHECK_MOVE["merged"], "deploying-beta")
        self.assertEqual(self.pipe.RECHECK_MOVE["approved"], "ready-to-merge")
        self.assertNotIn("waiting", self.pipe.RECHECK_MOVE)


class Scouts(Root):
    """A scout's report lands on its project, in the project's memory, and in pipe research."""

    def setUp(self):
        super().setUp()
        os.makedirs(os.path.join(self.root, "projects"), exist_ok=True)
        self.pipe.hc = lambda *a: type("R", (), {"returncode": 0, "stdout": "", "stderr": ""})()
        self.pipe.bot_running = lambda *a, **k: False
        self.pipe.write_hive({"project": "New User Offer: Unification", "phase": "building", "log": [],
                              "research": [{"id": "new-user-offer-r1", "question": "Which transport version?", "scout": "Indiana Jones",
                                            "status": "running", "addr": "t9", "asked_by": "t1", "asked_at": "2026-11-17T09:00:00"}]})

    def test_report(self):
        quiet(self.pipe.cmd_report, ["new-user-offer-r1", "7.4.0 on main; 7.5.0 with the field is not published.",
                                     "--source", "https://github.com/x/pull/1", "--source", "repo/package.json:12"])
        h = self.pipe.read_hive("New User Offer: Unification")
        r = h["research"][0]
        self.assertEqual(r["status"], "done")
        self.assertEqual(r["sources"], ["https://github.com/x/pull/1", "repo/package.json:12"])
        self.assertIn("reported", h["log"][-1]["text"])
        self.assertTrue(any("7.4.0" in b for b in self.pipe.read_memory("project", h["project"])["knowledge"]))
        listed = json.loads(quiet(self.pipe.cmd_research, ["New User Offer: Unification"]))
        self.assertEqual(listed[0]["answer"][:5], "7.4.0")
        one = json.loads(quiet(self.pipe.cmd_research, ["new-user-offer-r1"]))
        self.assertEqual(one["scout"], "Indiana Jones")

    def test_report_unknown(self):
        with self.assertRaises(SystemExit):
            quiet(self.pipe.cmd_report, ["nope-r9", "x"])


class Gates(Root):
    """A ticket mustn't merge until what it depends on is released, and only low risk merges from the board."""

    def setUp(self):
        super().setUp()
        os.makedirs(os.path.join(self.root, "projects"), exist_ok=True)
        os.makedirs(os.path.join(self.root, "tickets"), exist_ok=True)
        self.pipe.write_hive({"project": "P", "tickets": [
            {"id": "PLAT-2", "blockedBy": ["PLAT-1"], "done": False},
            {"id": "PLAT-1", "blockedBy": [], "done": False}]})
        for i, stage in (("PLAT-1", "deploying-beta"), ("PLAT-2", "awaiting-approvals")):
            self.pipe.write({"id": i, "title": i, "stage": stage, "history": []})

    def test_waits_until_released(self):
        t = self.pipe.read("PLAT-2")
        self.assertEqual([b["id"] for b in self.pipe.blockers_of(t)], ["PLAT-1"])
        with self.pipe.ticket("PLAT-1") as k:
            k["stage"] = "released"
        self.assertEqual(self.pipe.blockers_of(self.pipe.read("PLAT-2")), [])

    def test_by_hand(self):
        with self.pipe.ticket("PLAT-1") as k:
            k["blocked_by"] = ["PLAT-9"]
        self.assertEqual([b["id"] for b in self.pipe.blockers_of(self.pipe.read("PLAT-1"))], ["PLAT-9"])

    def test_conflict_verdict(self):
        p = {"state": "open", "review": "approved", "checks": "passing", "conflict": True}
        self.assertEqual(self.pipe.recheck_verdict([p]), "conflict")

    def test_merge_refuses_unless_low_risk(self):
        self.pipe.pr_status = lambda u: {"url": u, "state": "open", "review": "approved", "checks": "passing", "conflict": False}
        with self.pipe.ticket("PLAT-1") as k:
            k["prs"] = [{"url": "https://github.com/x/y/pull/1", "base": "main"}]
            k["risk"] = {"level": "medium"}
        with self.assertRaises(SystemExit):
            quiet(self.pipe.cmd_merge, ["PLAT-1", "--yes"])


class Priority(Root):
    """What a ticket unblocks, all the way down, ranks it; Linear's priority only breaks ties."""

    def hive(self, tickets, ms=("M0: A", "M1: B")):
        return {"project": "P", "milestones": [{"name": m} for m in ms], "tickets": tickets}

    def test_chain_counts_all_the_way_down(self):
        h = self.hive([{"id": "A", "milestone": "M1: B", "blockedBy": []},
                       {"id": "B", "milestone": "M1: B", "blockedBy": ["A"]},
                       {"id": "C", "milestone": "M1: B", "blockedBy": ["B"]},
                       {"id": "D", "milestone": "M0: A", "blockedBy": [], "priority": 1}])
        pr = {x["id"]: x for x in self.pipe.priorities([h], [])}
        self.assertEqual(pr["A"]["unblocks"], 2)
        self.assertEqual(pr["A"]["unblocks_ids"], ["B", "C"])
        self.assertEqual(pr["A"]["rank"], 1)              # a blocker beats an urgent ticket that blocks nothing
        self.assertTrue(pr["A"]["critical"] and not pr["D"]["critical"])

    def test_released_and_ignored_dont_count(self):
        h = self.hive([{"id": "A", "blockedBy": []}, {"id": "B", "blockedBy": ["A"]}, {"id": "Z", "blockedBy": [], "done": True}])
        ledger = [{"id": "B", "stage": "building", "ignore_blockers": ["A"]}]
        pr = {x["id"]: x for x in self.pipe.priorities([h], ledger)}
        self.assertEqual(pr["A"]["unblocks"], 0)
        self.assertNotIn("Z", pr)


class MobileTesting(Root):
    """App tickets get a mobile tester on the simulator; the one simulator is taken and freed."""

    def setUp(self):
        super().setUp()
        os.makedirs(os.path.join(self.root, "tickets"), exist_ok=True)
        self.pipe.write({"id": "PLAT-7", "title": "[Mobile] Banner", "stage": "ci-running", "history": [],
                         "prs": [{"url": "https://github.com/ChalkboardHQ/taild-mobile/pull/1"}],
                         "worktrees": {"taild-mobile": "/tmp/taild-mobile-plat-7"}})
        self.pipe.write({"id": "PLAT-8", "title": "Backend", "stage": "building", "history": [],
                         "prs": [{"url": "https://github.com/ChalkboardHQ/cb-users-api/pull/2"}]})
        self.pipe.live_terminals = lambda: {"w-1": {}}

    def test_only_app_tickets(self):
        self.assertTrue(self.pipe.is_mobile(self.pipe.read("PLAT-7")))
        self.assertFalse(self.pipe.is_mobile(self.pipe.read("PLAT-8")))

    def test_env_follows_the_stage(self):
        d = json.loads(quiet(self.pipe.cmd_mobile_test, ["PLAT-7", "--dry"]))
        self.assertEqual((d["env"], d["cwd"]), ("alpha", "/tmp/taild-mobile-plat-7"))
        with self.pipe.ticket("PLAT-7") as k:
            k["stage"] = "qa-beta"
        self.assertEqual(json.loads(quiet(self.pipe.cmd_mobile_test, ["PLAT-7", "--dry"]))["env"], "beta")

    def test_simulator_is_one_at_a_time(self):
        os.environ["HC_TERMINAL_ID"] = "w-1"
        try:
            quiet(self.pipe.cmd_sim, ["take", "PLAT-7"])
            os.environ["HC_TERMINAL_ID"] = "w-2"
            with self.assertRaises(SystemExit), contextlib.redirect_stderr(io.StringIO()):
                self.pipe.cmd_sim(["take", "PLAT-8"])
            self.pipe.live_terminals = lambda: {"w-2": {}}  # the holder (w-1) died: its hold lapses
            quiet(self.pipe.cmd_sim, ["take", "PLAT-8"])
            self.assertEqual(self.pipe.sim_holder()["ticket"], "PLAT-8")
        finally:
            os.environ.pop("HC_TERMINAL_ID", None)
