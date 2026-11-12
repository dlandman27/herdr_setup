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

## Task learnings

