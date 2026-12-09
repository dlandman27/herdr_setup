# queen

## Codebase knowledge


## Team patterns

- [2026-11-12] When a library publishes, tell the waiting shepherds the version that same round. Don't wait for them to notice.
- [2026-11-12] The hive's 'active' can list tickets that have no ledger entry (no shepherd). Check 'pipe ls' before nudging, so you don't chase a shepherd that doesn't exist.
- [2026-11-12] A ticket shipped outside pipe (no shepherd) stays 'Ready for Production' in Linear and in the hive's active list after Dylan says it's out. Ask Dylan once whether to move it to Done, rather than reporting it every round.
- [2026-11-12] Once phase is done, the board keeps waking the queen every 10 minutes. Check in one line and tell Dylan the session can be closed; don't rerun the full report.
- [2026-11-12] A ticket's open board question is in the ledger field `needs` (plural): `pipe ls --json` / `pipe show <ID>`. Checking `need` (singular) reads empty and looks like the question dropped, which leads to duplicate re-posts.
- [2026-11-12] Auto mode's Production Reads denial isn't lifted by a queen-relayed approval. For any prod read, give Dylan the shepherd's exact command to run with '!' in that shepherd's session, rather than relaying an OK.
- [2026-11-12] A release captain is started with: hc run --bg --name <svc>-release-<id> --cwd <repo path> zsh -lic 'exec "$@"' zsh claude --permission-mode auto "/release-lead <service> <IDs>" (service from ~/.claude/pipeline/repos.json). Start it only when Dylan asks; it hands him the Release button.
- [2026-11-13] pipe need only works on tracked tickets. For a decision about an untracked ticket, post it on the tracked ticket that's waiting on it.
- [2026-11-13] A Deploy-to-Alpha run finishing doesn't mean alpha is updated: Flux image automation commits the new tag to infra-application's alpha branch minutes later. Check services/<svc>/helmrelease.yaml on alpha (gh api …/commits?sha=alpha&path=services/<svc>) before trusting QA.
- [2026-11-13] QA bots doing end-to-end saves will write to shared envs. When relaying a QA go-ahead, say explicitly whether writes are approved, and list what they may touch.
- [2026-11-13] When Dylan answers a ticket's board question in the session instead of on the board, clear it with 'pipe clear <ID>'. 'pipe hive clear' only clears the project-level question.
- [2026-11-13] After a Herdr restart, check each shepherd terminal is a live Claude session (hc read <t> | tail: a '~ %' prompt or 'zsh:' errors mean a bare shell) before relaying to it. Restart dead ones with pipe kickoff.
- [2026-11-13] Auto mode blocks merges ('gh pr merge') on a queen-relayed approval, the same as prod reads. For a merge to main, ask Dylan to click Merge himself (squash + delete branch) unless he has added an allow rule for 'gh pr merge'.
- [2026-11-15] If the machine sleeps, QA bots can sit idle at their prompt with no report. When a ticket's stage hasn't moved for hours, have its shepherd check the bot's screen and nudge it.
- [2026-11-15] A round with nothing new is silent: log 'Round: no change' with pipe hive log and end the turn without a message (Dylan, 2026-11-15). Reply only for a decision, a risk, or something shipped or stuck.
- [2026-11-17] Dylan rule (2026-11-17): never block in 'hc wait', 'sleep', 'gh run watch' or polling loops. While a command runs, Dylan's messages queue unread. Wait by ending the turn: bot news and board check-ins arrive as new messages; hsend doesn't need a prior wait (if the target is still starting, retry next turn).
- [2026-11-18] After a Herdr restart, the terminal addresses change on revive (e.g. 1112 t3t→t4n, 1163 t4c→t4k, 1164 t4f→t4h). Look addresses up via pipe alive before hsend; don't reuse old ones.
- [2026-11-20] A project imported from Linear whose tickets are unassigned or someone else's (mine=false): check for their PRs first and ask Dylan once whether to watch or close, before anything else. Dylan closed one like this (Sweeps + Pulls NUO, 2026-11-20).
- [2026-11-23] Closing a queen with 'hc kill' doesn't stick: Herdr revives it on restart while the project is still in the hive at phase building. When Dylan closes a queen, ask how to take the project off the board (e.g. phase done/archived) rather than just killing the session.
- [2026-12-03] Dylan rule (2026-12-03): never send Slack messages (send, draft, schedule, react). Reading threads is fine; give Dylan the text to post himself.
- [2026-12-07] The Hive board applies hive panel/show requests with a lag (seconds to minutes), and 'hive panel' state can be stale. Send once, don't resend or select repeatedly; ask Dylan if it's there.
- [2026-12-07] A project can end up with two queen sessions (e.g. a resumed/forked session Dylan talks to directly). When phase or docs change without your doing, check hc ls for critics/bots parented by another terminal before acting; ask Dylan which one leads instead of duplicating work.
- [2026-12-07] Frame product-content choices (what an offer contains, whether to run it) as the team's/ops' call. Tech plan questions are only about what to build. Don't ask the eng lead to decide offer contents.
- [2026-12-09] Currency/eligibility rules: write them as 'real money, not COIN' and give the test plan one row per currency per app (USD, CAD, CB Cash, COIN). The NUO plan wrote 'dfs = DFS USD' while fixing a COIN bug and locked out Canada; 3 critic passes missed it because they checked code paths, not the state/app availability table. Tell critics to check rules against which apps are available where (2026-12-09).
- [2026-12-09] The memory guard pauses tickets and later says 'Memory has recovered', but doesn't resume them: the shepherd sits 'waiting for resume'. Each round, check paused tickets with hc read and pipe resume them once the guard reports recovery.

## Task learnings

