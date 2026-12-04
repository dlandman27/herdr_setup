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
                    os.remove(os.path.join(self.panel, reqs[0]))  # as the board does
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
