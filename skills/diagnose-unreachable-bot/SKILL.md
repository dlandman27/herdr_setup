---
name: diagnose-unreachable-bot
description: Dylan says a queen or pipeline bot is stuck, not responding, or he can't reach or answer it from the board - triage whether it's the bot, the delivery or the board UI, and fix it.
---

# Why can't Dylan reach this bot?

1. Map the name to its terminal: `pipe agents` (or the hive's `lead`). `hc read <addr> --lines 40`:
   mid-command, idle at the prompt, a permission/menu prompt, or input queued behind a command?
2. Blocking in `hc wait`, `sleep` or a polling loop: Dylan's messages queue unread. Interrupt or nudge
   it, and remind it to end its turn instead of waiting (it's in its brief).
3. A prompt waiting (permission, folder trust, a menu): that's Dylan's to answer; tell him where.
4. Check the transcript (`~/.claude/projects/<cwd-slug>/<session>.jsonl`, tail it): if it replied
   but the board doesn't show it, it's the claude-chat pane: `pipeline/bin/patch-chat --check`
   (re-apply with `patch-chat`).
5. Kickoffs or tests stalled: `guard status` / `~/.claude/pipeline/health.json` for a tight machine.
6. Report: was the message delivered, what's blocking, what you did. Don't take screenshots
   without asking.
