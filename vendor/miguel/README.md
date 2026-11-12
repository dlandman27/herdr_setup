# Miguel's Herdr layouts and mods

Two layouts and the eight mods they use, laid out like `~/.config/herdr-app`.
They're meant as a starting point, not a finished install.

## Install

Open a Claude session inside Herdr and tell it:

> Add the layouts and mods from <path to this folder>, following the
> "Layouts and mods other people made" steps in AGENTS.md.

It copies `layouts/*` and `mods/*` into `~/.config/herdr-app` without
overwriting anything (it renames anything whose name is taken), merges
`keys.json` into yours and asks before replacing a key you already use, then
runs `herdr-app check` on each mod. Switch layouts with `cmd-shift-l`.

## What's here

| Layout | What it is |
|---|---|
| `main-chat` | Herdr's `main`, with the agents list swapped for `my-agents`, plus a chat pane and a recent-sessions list. **Start here: it works on its own.** |
| `pipeline` | `main-chat` plus a ticket pipeline board and a PR review view. Needs Miguel's private pipeline tooling (see below). |

| Mod | What it does | Keys |
|---|---|---|
| `my-agents` | Sidebar agent list. Hold cmd to see row numbers; cmd-1..9 jumps to that agent. | `layout:main-chat` cmd-1..9 |
| `claude-chat` | A chat-style pane in front of a Claude Code terminal (a patched third-party mod). | `ctrl-shift-j` swaps chat ↔ terminal |
| `prompt-copy` | Copies or cuts the prompt you've typed but not sent. | `cmd-shift-c` copy, `cmd-shift-x` cut |
| `lumon-sessions` | Sidebar list of recent Claude Code sessions; click one to resume it in a new tab. | |
| `pipeline-agents` | `my-agents` for the `pipeline` layout. | `layout:pipeline` cmd-1..9 |
| `pipeline-board` | Board of Linear tickets by stage, each with its bot. | `ctrl-shift-o` (via `view-toggle`) |
| `pr-review` | PR and Linear ticket review view. | `cmd-shift-f`, `alt-s`, `alt-c`, `cmd-escape` |
| `view-toggle` | Status-bar pill that switches between terminals and the board. | `ctrl-shift-o` |

## Setup you have to do yourself

- **`cmd-watch` (in `my-agents` and `pipeline-agents`).** This small C helper
  watches the cmd key. Build it on your own machine; no binary is included:
  `cc -O2 -framework ApplicationServices -o cmd-watch cmd-watch.c` in each of
  the two folders.
- **`prompt-copy` cut needs Accessibility permission.** Add **Herdr** (not
  Herdr Core) under System Settings → Privacy & Security → Accessibility, then
  restart Herdr. Without it, cut falls back to slower typed keys.
- **`pr-review` uses SF Mono, which isn't included.** Copy it from macOS:
  `mkdir -p ~/.config/herdr-app/mods/pr-review/fonts && cp /System/Applications/Utilities/Terminal.app/Contents/Resources/Fonts/SF-Mono-{Regular,Medium,Semibold}.otf ~/.config/herdr-app/mods/pr-review/fonts/`
- **Editor types.** `gpui-kit.d.ts` isn't included. It's only for editor
  autocomplete; copy `~/.config/herdr-app/gpui-kit.d.ts` into a mod folder if
  you want it.

## What these mods access

- **`lumon-sessions`** reads `~/.claude/projects` and `~/.claude/sessions`
  (your own Claude Code session logs) and keeps a cache in `~/.cache/lumon-sessions`.
- **`claude-chat`** reads Claude Code session transcripts, types into its
  terminal with `hc`, and runs small Python helpers (`tail.py`, `longest.py`).
- **`prompt-copy`** reads the terminal screen and sends keys to it (through
  `osascript` or `hc`).
- **`pipeline-board` and `pr-review`** call the Linear API with a key from the
  macOS Keychain (`security add-generic-password -s linear-api-key -a "$USER" -w <key>`),
  run `gh` to read PRs, and read `~/.claude/pipeline/`: ticket JSON files and the
  `pipe` / `ship` scripts from Miguel's private ticket-pipeline setup, which
  isn't included here. Without that folder the board is empty and the ship
  actions do nothing. Use `pipeline` to see how the board is built, or point it
  at your own ticket source.

## Gotchas Miguel ran into

- Never close a terminal pane that's running Claude (`pane.close`, `cmd-shift-w`);
  doing so kills the session. Zoom or shrink the pane instead.
- Bind a mod's keys in the `global` section (or a `layout:<name>` section) of
  `keys.json`. A `mod:<name>` section never reaches a pane mod.
- When creating a new mod folder, write `mod.json` with `"place": "none"`
  **before** `main.js`. Otherwise Herdr drops the mod into the current layout.
- `writeTextFile(path, text, expected)` is compare-and-swap: pass the file's
  current contents as `expected`, or every write after the first fails.
