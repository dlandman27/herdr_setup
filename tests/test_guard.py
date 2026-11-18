import importlib.machinery, importlib.util, os, unittest

HERE = os.path.dirname(__file__)
loader = importlib.machinery.SourceFileLoader("guard", os.path.join(HERE, "..", "pipeline", "bin", "guard"))
spec = importlib.util.spec_from_loader("guard", loader)
guard = importlib.util.module_from_spec(spec)
loader.exec_module(guard)


class Guard(unittest.TestCase):
    def test_levels(self):
        L = guard.level
        self.assertEqual(L({"free_pct": 60, "swap_gb": 0}), "ok")
        self.assertEqual(L({"free_pct": 20, "swap_gb": 0}), "tight")
        self.assertEqual(L({"free_pct": 60, "swap_gb": 5}), "tight")
        self.assertEqual(L({"free_pct": 10, "swap_gb": 0}), "critical")
        self.assertEqual(L({"free_pct": 40, "swap_gb": 9}), "critical")
        # Old swap that isn't growing is not pressure (macOS keeps it until a restart).
        self.assertEqual(L({"free_pct": 36, "swap_gb": 6, "swap_growth_gb": 0.1}), "ok")
        self.assertEqual(L({"free_pct": 36, "swap_gb": 6, "swap_growth_gb": 0.8}), "tight")

    def test_only_heavy_programs_inside_bot_terminals(self):
        procs = {
            100: {"ppid": 1, "rss_mb": 50, "argv": "/bin/zsh -l"},                          # a bot's terminal
            101: {"ppid": 100, "rss_mb": 600, "argv": "claude --permission-mode auto"},     # the bot itself: never
            102: {"ppid": 101, "rss_mb": 300, "argv": "node node_modules/.bin/jest --watch"},
            103: {"ppid": 102, "rss_mb": 900, "argv": "node jest-worker/processChild.js"},  # its worker: counted in 102
            104: {"ppid": 101, "rss_mb": 200, "argv": "node node_modules/.bin/vite --port 3000"},
            105: {"ppid": 101, "rss_mb": 30, "argv": "git status"},                          # not heavy
            200: {"ppid": 1, "rss_mb": 50, "argv": "/bin/zsh -l"},                          # Dylan's own terminal
            201: {"ppid": 200, "rss_mb": 2000, "argv": "node node_modules/.bin/jest"},      # never touched
        }
        roots = {100: {"ticket": "PLAT-1", "role": "builder", "addr": "t5"}}
        heavy = guard.heavy_bot_processes(procs, roots)
        self.assertEqual([(h["pid"], h["kind"]) for h in heavy], [(102, "test runner"), (104, "dev server")])
        self.assertEqual(heavy[0]["rss_mb"], 1200)  # jest plus its worker
        self.assertNotIn(201, [h["pid"] for h in heavy])
        self.assertNotIn(101, [h["pid"] for h in heavy])


if __name__ == "__main__":
    unittest.main()
