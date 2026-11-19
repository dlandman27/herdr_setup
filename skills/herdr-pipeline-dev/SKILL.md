---
name: herdr-pipeline-dev
description: Changing Dylan's herdr_setup pipeline (pipe, desk, hive CLIs, roles, stages, the Hive board mod, hooks, patches) - where each piece lives, how to install and how to verify without breaking live bots.
---

# Working on the herdr_setup pipeline

Repo: `~/Documents/projects/herdr_setup` (branch main; commit, push only when Dylan says).

## Where things live
- `pipeline/bin/pipe` - tickets, projects (hives), sweeps, Linear; `pipeline/bin/desk` - inbox
  collector and Claude Code sessions; `pipeline/bin/hive` - `hive show` panels; `pipe-hook` - Claude
  Code hooks; `patch-chat` - patches Herdr's claude-chat mod.
- `pipeline/roles/*.md` (shepherd, builder, qa, critics), `claude/commands/*.md` (`/project-lead`,
  `/shepherd`, ...), `pipeline/stages.json`, `pipeline/repos.json`, `pipeline/config.json`.
- Board: `mods/pipeline-board` (main.js, home.js, prs.js, sessions.js, shows.js, md.js, look.js),
  ticket view `mods/pr-review`. Specs/plans in `docs/superpowers/`.
- State: `~/.claude/pipeline/` (tickets/, projects/, desk.json, shows/). Tests read `$PIPELINE_ROOT`.

## Data sources
- Linear: the key is in the keychain (the board reads `LINEAR_KEYCHAIN`; Python uses `pipe`'s
  `linear(query, vars)`). GraphQL; project fields include `icon` (Linear icon name or `:emoji:`) and `color`.
- Claude Code sessions: `~/.claude/projects/<cwd with / and . as ->/<id>.jsonl`; titles from
  `ai-title` lines; subagents in `<id>/subagents/agent-*.jsonl` + `.meta.json`. A session is active if a
  claude process has `--resume <id>` or `--session-id <id>` (ps) or its file moved in the last 30 s.
  `desk sessions | transcript | subagents` read them.
- Slack: no token yet (admin approval), so `desk` falls back to a headless Haiku run with the Slack
  connector into `desk-slack.json`.

## Install
- Board: `rsync -a mods/pipeline-board/ ~/.config/herdr-app/mods/pipeline-board/` then
  `herdr-app check ~/.config/herdr-app/mods/pipeline-board` (must print `check passed`).
- Herdr's own mods (claude-chat, Miguel's): change them only through `pipeline/bin/patch-chat` or
  install.sh string replacements, never by hand in `~/.config/herdr-app` (Herdr updates overwrite it).
- Anything touching `~/.claude/settings.json`: have Dylan run install.sh (self-modification is denied).

## Verify
- `python3 -m unittest tests.test_pipe_project tests.test_desk tests.test_hive_show` (no pytest).
- Ledger: `pipe ls`, `pipe show <ID>`; a project's plan: `pipe project "<name>"` (no --lead = dry run).
- End to end: a throwaway TEST-n ticket and an `hc` sleep terminal labelled `pipe.ticket`, then archive both.
- HTTP from Python: use curl (python.org's urllib has no CA certs) with tokens passed on stdin config.
- Don't take screenshots without asking; `herdr-app shot` can also return a stale frame.

## After changing a bot brief
Running bots don't re-read it: use the broadcast-brief-change skill.
