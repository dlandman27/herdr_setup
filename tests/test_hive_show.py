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
