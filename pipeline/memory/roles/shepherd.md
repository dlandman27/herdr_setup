# shepherd

## Codebase knowledge


## Team patterns

- [2026-11-12] For cb-libs, publishing IS the release: pipe set <ID> released (moves Linear to Done). Stopping at ready-for-prod left PLAT-1117 in Code Review and kept PLAT-1118/1099/1121 blocked.
- [2026-11-12] pipe spawn into a new worktree can stall the bot on Claude Code's folder-trust prompt for many minutes: read its screen ~20s after spawning and accept (hc keys <t> down enter).
- [2026-11-12] Dylan's board answers often go straight to the builder, not the shepherd. Ask the builder to forward them verbatim, and never re-ask a question before checking the builder.
- [2026-11-12] Don't bundle several questions into one pipe need with combined options: Dylan's pick on a bundle (with a stale premise) got read as an answer he didn't mean. One question per need.
- [2026-11-12] After an alpha PR merges, a later change needs a NEW alpha PR (fresh branch from origin/alpha, new commits only). The board's alpha-merge click targets the first alpha PR recorded, so it no-oped on the merged #2757. Check which PR merged, and ask Dylan to confirm the new one.
- [2026-11-12] Main can require resolved review threads (cb-backoffice ruleset): an approved, green PR stays BLOCKED until the answered CI-bot threads are resolved. Have the builder resolve them.
- [2026-11-12] Auto mode blocks prod reads (Production Reads) even with Dylan's approval relayed by the queen. Don't retry; give Dylan the exact '!' command to run in your session, or a permission rule to add.
- [2026-11-12] Dylan may merge the main PR himself without going through the queen (PLAT-1119). Check PR state each wake, not just bot messages, and catch the ledger up.
- [2026-11-12] A board need can vanish when the stage moves (PLAT-1119 :3000 question). After a pipe set, confirm open questions are still on the board.
- [2026-11-12] When a bot waits on a test for minutes, check the log size: PLAT-1119's jest render loop wrote 450MB before it was killed.

## Task learnings

