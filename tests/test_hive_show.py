import importlib.machinery, importlib.util, io, json, os, shutil, sys, tempfile, unittest
REPO = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))

def load(root):
    os.environ["PIPELINE_ROOT"] = root
    loader = importlib.machinery.SourceFileLoader("hive_under_test", os.path.join(REPO, "pipeline/bin/hive"))
    mod = importlib.util.module_from_spec(importlib.util.spec_from_loader("hive_under_test", loader))
    loader.exec_module(mod)
    return mod

class Show(unittest.TestCase):
    def setUp(self):
        self.root = tempfile.mkdtemp()
        self.addCleanup(shutil.rmtree, self.root, True)
        for k in ("PIPELINE_ROOT", "CLAUDE_CODE_SESSION_ID"):
            self.addCleanup(self._restore_env, k, os.environ.get(k))
        self.addCleanup(setattr, sys, "stdin", sys.stdin)
        self.h = load(self.root)
        os.environ["CLAUDE_CODE_SESSION_ID"] = "abc"

    @staticmethod
    def _restore_env(k, v):
        if v is None: os.environ.pop(k, None)
        else: os.environ[k] = v

    def read(self, i):
        with open(os.path.join(self.root, "shows", f"{i}.json")) as f: return json.load(f)

    def test_md_from_file(self):
        f = os.path.join(self.root, "plan.md")
        with open(f, "w") as fh: fh.write("# Plan\nhi")
        i = self.h.main(["show", "--title", "Plan", "--md", f])
        s = self.read(i)
        self.assertEqual((s["kind"], s["title"], s["body"], s["session"]), ("md", "Plan", "# Plan\nhi", "abc"))

    def test_md_from_stdin(self):
        sys.stdin = io.StringIO("piped")
        i = self.h.main(["show", "--title", "P", "--md", "-"])
        self.assertEqual(self.read(i)["body"], "piped")

    def test_missing_md_file(self):
        with self.assertRaises(SystemExit) as c: self.h.main(["show", "--title", "P", "--md", "/no/such.md"])
        self.assertIn("no such file", str(c.exception))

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
        shows = os.path.join(self.root, "shows")
        for n in range(33):
            self.h.main(["show", "--id", f"s{n:02d}", "--title", "t", "--url", "https://x"])
            os.utime(os.path.join(shows, f"s{n:02d}.json"), (1_000_000 + n, 1_000_000 + n))
        self.h.main(["show", "--id", "s33", "--title", "t", "--url", "https://x"])  # newest by mtime
        names = sorted(os.listdir(shows))
        self.assertEqual(len(names), 30)
        for gone in ("s00.json", "s01.json", "s02.json", "s03.json"): self.assertNotIn(gone, names)
        self.assertIn("s32.json", names); self.assertIn("s33.json", names)

    def test_close(self):
        self.h.main(["show", "--id", "gone", "--title", "t", "--url", "https://x"])
        self.h.main(["close", "gone"])
        self.assertFalse(os.path.exists(os.path.join(self.root, "shows", "gone.json")))

    def test_close_missing_exits_1(self):
        with self.assertRaises(SystemExit) as c: self.h.main(["close", "nope"])
        self.assertEqual(c.exception.code, "hive: no show named nope")  # a string code exits 1

    def test_bad_id_on_show(self):
        for bad in ("../x", "a/b", ".hid", "x" * 65, "a b"):
            with self.assertRaises(SystemExit, msg=bad) as c:
                self.h.main(["show", "--id", bad, "--title", "t", "--url", "https://x"])
            self.assertIn("bad id", str(c.exception))

    def test_bad_id_on_close(self):
        with self.assertRaises(SystemExit) as c: self.h.main(["close", "../x"])
        self.assertIn("bad id", str(c.exception))

if __name__ == "__main__":
    unittest.main()
