# tests/test_needs.py: pipe-hook writes a waiting session to needs/, desk needs lists it until it moves on.
import importlib.machinery, importlib.util, json, os, tempfile, time, unittest
REPO = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))

def load(name, path, root):
    os.environ["PIPELINE_ROOT"] = root
    loader = importlib.machinery.SourceFileLoader(name, os.path.join(REPO, path))
    mod = importlib.util.module_from_spec(importlib.util.spec_from_loader(name, loader))
    loader.exec_module(mod)
    return mod

class Needs(unittest.TestCase):
    def setUp(self):
        self.root = tempfile.mkdtemp()
        self.hook = load("hook_under_test", "pipeline/bin/pipe-hook", self.root)
        self.desk = load("desk_needs_under_test", "pipeline/bin/desk", self.root)
        self.hook.claude_pid = lambda: None
        self.tr = os.path.join(self.root, "s.jsonl")
        with open(self.tr, "w") as f:
            f.write(json.dumps({"type": "ai-title", "aiTitle": "Fix the login bug"}) + "\n")
        old = time.time() - 120
        os.utime(self.tr, (old, old))

    def ev(self, name, **kw):
        return {"session_id": "abc", "hook_event_name": name, "transcript_path": self.tr, "cwd": "/x", **kw}

    def needs(self):
        return self.desk.live_needs()

    def test_question_dialog_lists_its_options_until_answered(self):
        self.hook.session_need("t3", self.ev("PreToolUse", tool_name="AskUserQuestion", tool_input={"questions": [
            {"question": "Which way?", "header": "Way", "options": [{"label": "Left", "description": "go left"}, {"label": "Right"}]}]}))
        [n] = self.needs()
        self.assertEqual((n["kind"], n["text"], n["addr"], n["title"], n["dialog"]), ("question", "Which way?", "t3", "Fix the login bug", True))
        self.assertEqual([o["label"] for o in n["questions"][0]["options"]], ["Left", "Right"])
        self.hook.session_need("t3", self.ev("PostToolUse", tool_name="AskUserQuestion"))
        self.assertEqual(self.needs(), [])

    def test_permission_keeps_its_detail_over_the_notification(self):
        self.hook.session_need(None, self.ev("PermissionRequest", tool_name="Bash", tool_input={"command": "rm -rf build"}))
        self.hook.session_need(None, self.ev("Notification", notification_type="permission_prompt", message="Claude needs your permission"))
        [n] = self.needs()
        self.assertEqual((n["kind"], n["detail"], n["addr"]), ("permission", "Bash: rm -rf build", None))

    def test_turn_ending_on_a_question_until_the_next_prompt(self):
        with open(self.tr, "a") as f:
            f.write(json.dumps({"type": "assistant", "message": {"content": [{"type": "text", "text": "Done.\n\nShall I push it?"}]}}) + "\n")
        old = time.time() - 120
        os.utime(self.tr, (old, old))
        self.hook.session_need("t3", self.ev("Stop"))
        self.assertEqual(self.needs()[0]["text"], "Shall I push it?")
        self.hook.session_need("t3", self.ev("UserPromptSubmit"))
        self.assertEqual(self.needs(), [])

    def test_idle_prompt_is_not_a_need(self):
        self.hook.session_need("t3", self.ev("Notification", notification_type="idle_prompt", message="waiting"))
        self.assertEqual(self.needs(), [])

    def test_a_session_that_moved_on_drops_out(self):
        self.hook.session_need("t3", self.ev("PermissionRequest", tool_name="Read", tool_input={"file_path": "/a"}))
        self.assertEqual(len(self.needs()), 1)
        later = time.time() + 60
        os.utime(self.tr, (later, later))
        self.assertEqual(self.needs(), [])
        self.assertFalse(os.listdir(os.path.join(self.root, "needs")))

    def test_dead_process_drops_out(self):
        self.hook.claude_pid = lambda: 999999
        self.hook.session_need("t3", self.ev("PermissionRequest", tool_name="Read", tool_input={"file_path": "/a"}))
        self.assertEqual(self.needs(), [])

    def test_hive_bots_are_left_out(self):
        os.makedirs(os.path.join(self.root, "projects"))
        with open(os.path.join(self.root, "projects", "p.json"), "w") as f:
            json.dump({"project": "P", "lead": "t9", "captains": {"M1": "t10"}}, f)
        self.assertEqual(self.hook.hive_of("t9")[0], "queen")
        self.assertEqual(self.hook.hive_of("t10")[0], "captain")
        self.assertIsNone(self.hook.hive_of("t3")[0])

if __name__ == "__main__":
    unittest.main()
