#!/usr/bin/env bash
# Installs the ticket pipeline: the engine (~/.claude/pipeline), the /shepherd and /release-lead
# commands, and Miguel's pipeline mods + layout in Herdr, fitted to this machine.
# Idempotent: run it again after editing anything here.
set -euo pipefail

REPO="$(cd "$(dirname "$0")" && pwd)"
PIPE_HOME="$HOME/.claude/pipeline"
HERDR="$HOME/.config/herdr-app"
VENDOR="$REPO/vendor/miguel"

say() { printf '\033[1m%s\033[0m\n' "$*"; }

# ── Engine ───────────────────────────────────────────────────────────────────
say "engine → $PIPE_HOME"
mkdir -p "$PIPE_HOME/tickets" "$PIPE_HOME/qa" "$PIPE_HOME/projects"
mkdir -p "$REPO/pipeline/memory/repos" "$REPO/pipeline/memory/projects" "$REPO/pipeline/memory/roles"
for f in bin roles memory stages.json repos.json config.json bot-settings.json assistants.json; do
  ln -sfn "$REPO/pipeline/$f" "$PIPE_HOME/$f"
done
chmod +x "$REPO/pipeline/bin/"*
mkdir -p "$HOME/.local/bin"
ln -sf "$PIPE_HOME/bin/pipe" "$HOME/.local/bin/pipe"
ln -sf "$PIPE_HOME/bin/ship" "$HOME/.local/bin/ship"
ln -sf "$PIPE_HOME/bin/hsend" "$HOME/.local/bin/hsend"   # bots message each other with it
ln -sf "$REPO/pipeline/bin/hive" "$HOME/.local/bin/hive"

# ── Claude Code commands ─────────────────────────────────────────────────────
say "commands → ~/.claude/commands"
mkdir -p "$HOME/.claude/commands"
for f in "$REPO"/claude/commands/*.md; do
  ln -sf "$f" "$HOME/.claude/commands/$(basename "$f")"
done

# ── Work skills (standup, …): outside the pipeline, for Dylan and the bots ──────
say "skills → ~/.claude/skills"
mkdir -p "$HOME/.claude/skills"
for d in "$REPO"/skills/*/; do
  ln -sfn "${d%/}" "$HOME/.claude/skills/$(basename "$d")"
done

# ── Herdr mods (pipeline layout) ─────────────────────────────────────────────
say "herdr mods → $HERDR/mods"
for m in pipeline-board pipeline-agents pr-review view-toggle; do
  dest="$HERDR/mods/$m"
  mkdir -p "$dest"
  # mod.json first: Herdr docks a new mod into the shown layout unless it says "place": "none".
  cp "$VENDOR/mods/$m/mod.json" "$dest/mod.json"
  rsync -a --exclude mod.json --exclude cmd-watch --exclude fonts "$VENDOR/mods/$m/" "$dest/"
done
# Fit to this machine: Dylan's keychain item and name.
python3 - "$HERDR/mods" <<'EOF'
import pathlib, sys
root = pathlib.Path(sys.argv[1])
for m in ("pipeline-board", "pipeline-agents", "pr-review", "view-toggle"):
    for p in (root / m).rglob("*.js"):
        s = p.read_text()
        n = s.replace('LINEAR_KEYCHAIN = "linear-api-key"', 'LINEAR_KEYCHAIN = "herdr-linear"').replace("Miguel", "Dylan")
        # PLAT's statuses: queued work sits in Backlog, and QA/release have their own states.
        n = n.replace('["Todo", "In Progress", "Code Review", "In QA", "Ready for Production"]',
                      '["Backlog", "Todo", "In Progress", "Code Review", "Ready for QA", "In QA", "Ready for Production", "in Release"]')
        # A ✋ raised from a bot's own session (pipe-hook) names it in needs.from: answers go to that
        # session, and the strip offers to open it (permission prompts need a key press there).
        n = n.replace('if (c.agent) await exec("hc", ["send", c.agent, `Dylan\'s answer',
                      'const to = c.raw?.needs?.from ?? c.agent;\n      if (to) await exec("hc", ["send", to, `Dylan\'s answer')
        n = n.replace('          .when(Boolean(c.draft), (el) => el.child(this.button(t, `draft-${c.id}`',
                      '          .when(Boolean(need.from), (el) => el.child(this.button(t, `sess-${c.id}`, "Open session", () => this.focus(need.from), null, options.length ? null : "primary")))\n'
                      '          .when(Boolean(c.draft), (el) => el.child(this.button(t, `draft-${c.id}`')
        n = n.replace('const BY_LINEAR = { Todo: "todo",',
                      'const BY_LINEAR = { Backlog: "todo", "Ready for QA": "beta", "in Release": "releasing", Todo: "todo",')
        if n != s:
            p.write_text(n)
EOF
# Our forks of the board (project hives) and ticket window (Linear-style) replace the patched
# vendor files; they already carry the patches above.
rsync -a "$REPO/mods/" "$HERDR/mods/"
# A ticket opens as a page inside Hive (My issues): Herdr only loads a mod's own files, so Hive gets
# its own copy of pr-review's ticket view.
mkdir -p "$HERDR/mods/pipeline-board/ticket"
cp "$REPO/mods/pr-review/overview.js" "$REPO/mods/pr-review/issue-view.js" "$REPO/mods/pr-review/look.js" "$HERDR/mods/pipeline-board/ticket/"
# Herdr's own claude-chat (the agent chat pane): keep it following busy transcript folders.
"$REPO/pipeline/bin/patch-chat" || true
( cd "$HERDR/mods/pipeline-agents" && cc -O2 -framework ApplicationServices -o cmd-watch cmd-watch.c )
mkdir -p "$HERDR/mods/pr-review/fonts"
cp /System/Applications/Utilities/Terminal.app/Contents/Resources/Fonts/SF-Mono-{Regular,Medium,Semibold}.otf "$HERDR/mods/pr-review/fonts/" 2>/dev/null || true
cp "$VENDOR/layouts/pipeline.json" "$HERDR/layouts/pipeline.json"
# munza's Better Sidebar (spaces with branches + PR status) replaces the pipeline layout's spaces list.
rsync -a --delete "$REPO/vendor/munza/better-sidebar/mods/better-sidebar/" "$HERDR/mods/better-sidebar/"
# Over9k's Preview (github.com/herunan/herdr-over9k, MIT): the iOS simulator (and a web page) in a right-panel
# tab. mod.json says "none" here (the board opens it as a tab), and it opens on the simulator.
for m in over9k-preview over9k-preview-screen; do
  rsync -a --delete --exclude '*.jpg' "$REPO/vendor/herunan/over9k-preview/mods/$m/" "$HERDR/mods/$m/"
done
python3 - "$HERDR/layouts/pipeline.json" <<'EOF2'
import sys
p = sys.argv[1]
s = open(p).read()
n = s.replace('"mod": "spaces"', '"mod": "better-sidebar"', 1)
if n != s:
    open(p, "w").write(n)
EOF2
# One view: Hive sidebar, agent strip on top, board and sessions sharing the work area.
python3 "$REPO/pipeline/one-view.py" "$HERDR/layouts/pipeline.json"
# Herdr keeps a theme per layout; Miguel's pipeline came with green "moss". Match the other layouts.
python3 - "$HERDR/layouts/.state/pipeline.json" <<'EOF'
import json, os, sys
p = sys.argv[1]
if os.path.exists(p):
    d = json.load(open(p))
    if d.setdefault("theme", {}).get("dark") != "graphite":
        d["theme"]["dark"] = "graphite"
        json.dump(d, open(p, "w"), indent=2)
EOF

# ── Keys ─────────────────────────────────────────────────────────────────────
say "keys → $HERDR/keys.json"
python3 - "$HERDR/keys.json" "$VENDOR/keys.json" <<'EOF'
import json, sys
mine_path, theirs_path = sys.argv[1], sys.argv[2]
mine, theirs = json.load(open(mine_path)), json.load(open(theirs_path))
want_global = {"ctrl-shift-o": "view-toggle.toggle", "cmd-escape": "pr-review.close"}
g = mine.setdefault("global", {})
for k, v in want_global.items():
    if g.get(k) not in (None, v):
        print(f"  kept your {k} = {g[k]} (pipeline wanted {v})")
    else:
        g[k] = v
mine["layout:pipeline"] = theirs["layout:pipeline"]
# Back: closes the newest modal, else back a view (map the mouse's back button to ⌘[ in Logi Options+).
mine["layout:pipeline"]["cmd-["] = "pipeline-board.back"
# ⌘\\: collapse or bring back the Hive sidebar.
mine["layout:pipeline"]["cmd-\\"] = "pipeline-board.sidebar"
# ⌘⌥1 / ⌘⌥2 / ⌘⌥3: the right panel narrow, half the window, two-thirds.
for i in (1, 2, 3): mine["layout:pipeline"][f"cmd-alt-{i}"] = f"pipeline-board.dock-w{i}"
# ⌘]: forward (the pair of ⌘[; Herdr's own ⌘] steps through agents in the hidden dashboard).
mine["layout:pipeline"]["cmd-]"] = "pipeline-board.forward"
# ⌘B: the Hive sidebar too (Herdr's would show its old sidebar beside Hive's).
mine["layout:pipeline"]["cmd-b"] = "pipeline-board.sidebar"
# ⌘1…⌘9: the right panel's tabs, as ⌃1…⌃9 (they jumped into the hidden terminal dashboard).
for n in range(1, 10):
    mine["layout:pipeline"][f"cmd-{n}"] = f"pipeline-board.tab{n}"
# ⌘K: jump anywhere (places, tickets, PRs, sessions, bots).
mine["layout:pipeline"]["cmd-k"] = "pipeline-board.palette"
# ctrl-W: close the top bar's current tab and land on the one to its left.
mine["layout:pipeline"]["ctrl-w"] = "pipeline-board.close-tab"
# ⌃1…⌃9: the right panel's tabs (in this layout; elsewhere they still pick a space).
for n in range(1, 10):
    mine["layout:pipeline"][f"ctrl-{n}"] = f"pipeline-board.tab{n}"
# ⌘⌥ + arrows: the keyboard remote (nav ↔ main page ↔ right panel; ↑/↓ through the one you're in).
for d in ("left", "right", "up", "down"):
    mine["layout:pipeline"][f"cmd-alt-{d}"] = f"pipeline-board.zone-{d}"
# [ and ]: toggle the left and right side panels, while the board has focus (so a chat or a terminal
# still types them).
mine.setdefault("mod:pipeline-board", {}).update({"[": "pipeline-board.sidebar", "]": "pipeline-board.dock"})
json.dump(mine, open(mine_path, "w"), indent=2)
EOF

# ── Claude Code hook: a bot waiting on Dylan shows in the board's Needs you strip ──────────────
say "hook → ~/.claude/settings.json"
ln -sf "$PIPE_HOME/bin/pipe-hook" "$HOME/.local/bin/pipe-hook"
python3 - "$HOME/.claude/settings.json" <<'EOF'
import json, os, shutil, sys
p = sys.argv[1]
d = json.load(open(p)) if os.path.exists(p) else {}
cmd = os.path.expanduser("~/.claude/pipeline/bin/pipe-hook")
want = [("PreToolUse", "AskUserQuestion"), ("PostToolUse", "AskUserQuestion"), ("PermissionRequest", None),
        ("Notification", None), ("Stop", None), ("UserPromptSubmit", None), ("SessionEnd", None)]
hooks = d.setdefault("hooks", {})
added = 0
for event, matcher in want:
    groups = hooks.setdefault(event, [])
    if any(h.get("command") == cmd for g in groups for h in g.get("hooks", [])
           if g.get("matcher") == matcher or (matcher is None and "matcher" not in g)):
        continue
    g = {"hooks": [{"type": "command", "command": cmd, "timeout": 10}]}
    if matcher:
        g["matcher"] = matcher
    groups.append(g)
    added += 1
if added:
    shutil.copy(p, p + ".bak-before-pipe-hook") if os.path.exists(p) and not os.path.exists(p + ".bak-before-pipe-hook") else None
    json.dump(d, open(p, "w"), indent=2)
print(f"  {added} hook entries added" if added else "  already installed")
EOF

# ── Check ────────────────────────────────────────────────────────────────────
say "check"
pipe stages >/dev/null && echo "  pipe runs"
for m in pipeline-board pipeline-agents pr-review view-toggle better-sidebar over9k-preview over9k-preview-screen; do
  herdr-app check "$HERDR/mods/$m" | sed 's/^/  /'
done
ls "$HERDR"/*.error 2>/dev/null && echo "  ^ fix these" || echo "  no config errors"
say "done. Switch with: herdr-app do layout.switch --name pipeline   (ctrl-shift-o: board ↔ terminals)"
