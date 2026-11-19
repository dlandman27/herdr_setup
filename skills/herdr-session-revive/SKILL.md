---
name: herdr-session-revive
description: Herdr closed or crashed and pipeline bots are gone, unresponsive or came back as bare shells - restore each bot's Claude session in place without hand-matching transcripts to tickets.
---

# Reviving bots after a Herdr crash

1. Find the casualties: `hc ls` vs the ledger's agents (`pipe agents`, hives' `lead`). A terminal
   that's "live" may be a bare shell: check `hc read <addr> --lines 20` for a Claude status line.
2. Find each bot's session: its ledger entry (`sessions[role].id`) or a hive's `lead_session.id`;
   failing that, its newest transcript in `~/.claude/projects/<cwd-slug>/` whose first prompt is its
   `/shepherd`, `/project-lead` or "builder bot for <ID>".
3. Resume in place, keeping ledger addresses valid: `hc interrupt <addr>`, then
   `hc send <addr> 'cd <cwd> && claude --resume <session-id>'`.
4. Folder-trust or permission prompts: stop and hand them to Dylan. Never auto-accept.
5. Wake each revived bot with one line on what happened ("Herdr restarted; you were resumed, run
   your round"), and tell shepherds and the queen any changed addresses.
6. Report: revived, skipped (and why), anything waiting on Dylan.
