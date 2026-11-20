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

    def test_slash_commands_show_in_transcripts(self):
        c = self.d.command_entry
        self.assertEqual(c("<command-name>/skill-scout</command-name>\n<command-message>skill-scout</command-message>\n<command-args>list</command-args>"), ("command", "/skill-scout list"))
        self.assertEqual(c("<command-message>compact</command-message>\n<command-name>/compact</command-name>"), ("command", "/compact"))
        self.assertEqual(c("<local-command-stdout>\x1b[1mDone\x1b[22m</local-command-stdout>"), ("output", "Done"))
        self.assertEqual(c("<local-command-stdout></local-command-stdout>"), ("skip", None))
        self.assertEqual(c("<local-command-caveat>Caveat: ...</local-command-caveat>"), ("skip", None))
        self.assertIsNone(c("hello"))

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

class Linear(unittest.TestCase):
    def test_linear_items(self):
        d = load_desk(tempfile.mkdtemp())
        nodes = [{"id": "n1", "type": "issueMention", "createdAt": "2026-11-19T13:00:00.000Z", "readAt": None, "archivedAt": None,
                  "actor": {"name": "Sam"}, "issue": {"identifier": "PLAT-1", "title": "Fix it", "url": "https://linear.app/x/PLAT-1"},
                  "comment": {"body": "@dylan can you look"}},
                 {"id": "n2", "type": "issueAssignedToYou", "createdAt": "2026-11-19T12:00:00.000Z", "readAt": "2026-11-19T12:05:00Z", "archivedAt": None,
                  "actor": {"name": "Sam"}, "issue": {"identifier": "PLAT-2", "title": "Other", "url": "u"}, "comment": None}]
        nodes.append({"id": "n3", "type": "issueNewComment", "createdAt": "2026-11-19T13:30:00.000Z", "readAt": None, "archivedAt": None,
                      "actor": {"name": "Chalkboard Bot"}, "issue": {"identifier": "PLAT-3", "title": "x", "url": "u"}, "comment": {"body": "deployed"}})
        out = d.linear_items(nodes)
        self.assertEqual([i["id"] for i in out], ["linear:n1"]); self.assertEqual(out[0]["group"], "reply")
        self.assertEqual(out[0]["at"], "2026-11-19T13:00:00Z")

if __name__ == "__main__":
    unittest.main()


class PrGroups(unittest.TestCase):
    """The PRs page's groups, as Linear's Reviews has them."""
    def setUp(self): self.d = load_desk(tempfile.mkdtemp())

    def test_groups(self):
        g = self.d.pr_group
        base = {"state": "OPEN", "isDraft": False, "reviewDecision": "APPROVED", "mergeStateStatus": "CLEAN"}
        self.assertEqual(g(base), "ready")
        self.assertEqual(g({**base, "mergeStateStatus": "UNSTABLE"}), "ready")  # only optional checks failing
        self.assertEqual(g({**base, "mergeStateStatus": "BEHIND"}), "ready")
        self.assertEqual(g({**base, "mergeStateStatus": "DIRTY"}), "open")  # conflicts
        self.assertEqual(g({**base, "mergeStateStatus": "BLOCKED"}), "open")
        self.assertEqual(g({**base, "isDraft": True}), "open")
        self.assertEqual(g({**base, "reviewDecision": "REVIEW_REQUIRED"}), "open")
        self.assertEqual(g({"state": "MERGED", "mergedAt": "2026-11-01T00:00:00Z"}), "merged")
        self.assertEqual(g({"state": "CLOSED"}), "closed")
