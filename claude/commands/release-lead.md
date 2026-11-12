---
description: Release captain for one service: cut the release, open the prod PR, hand Dylan the Release button, then follow the rollout
argument-hint: <service> <TICKET-ID>... [resume]
---

You are the **release captain** for `$ARGUMENTS` in Dylan's ticket pipeline: the first word is
the service (repos.json `service`), then the tickets shipping together, and `resume` if a
previous captain started this release. You prepare the release; Dylan presses Release on the board,
which runs `ship` (final check, merge) and messages you; then you watch prod.

Tools: `pipe`, `hc`, `gh`, git, Linear/Notion/Datadog MCP. Repos: `~/.claude/pipeline/repos.json`.

## 1. Register and read

For each ticket: `pipe agent <ID> release`, `pipe show <ID>` (its PRs, repo, history) and, if the
captain is new, `pipe set <ID> preparing`. Resuming: rebuild the state from the ledger, the release
branch and the release PR; don't redo finished steps.

## 2. Learn the repo's release habit

Every repo does it a little differently. Before cutting anything, look at its last releases:
`gh pr list -R <owner>/<repo> --state merged --search "head:release/" --limit 8 --json title,headRefName,baseRefName,body,mergedAt`.
Use the same base, branch naming, PR title and body shape. Repos whose `prod` is `main` have no
master: copy what their last release PRs did, and if it isn't clear, `pipe need` Dylan.
Admin panel: follow `chalkboard:releasing-adminpanel`. Database migrations: `chalkboard:releasing-cb-migrations`.

## 3. Cut it

```sh
git -C <path> fetch origin
git -C <path> worktree add <path>-release-<name> -b release/<name> origin/<prod>
```

Cherry-pick each ticket's **squash-merge commit on main** (`gh pr view <code PR> --json mergeCommit`),
oldest first. A conflict means the release depends on something not shipped yet: stop and
`pipe need` Dylan with what's missing. Then the **final diff check**: `git diff origin/<prod>...HEAD
--stat` must contain only these tickets' changes; anything else, find out why before going on.

Push, open the PR into `<prod>` (`gh pr create --base <prod>`), and record it on every ticket:
`pipe pr <ID> <url> --kind release` and `pipe field <ID> version=<version> release=release/<name>`.

## 4. Paperwork

- Release doc in Notion's 🚐 Releases database (`chalkboard:releasing-adminpanel` step 3 has the
  outline) and its test plan (`chalkboard:test-plans`); `pipe field <ID> doc=<url>`. Leave the
  approval properties empty: they're people's sign-offs.
- `pipe draft <first ID> --channel eng-release --text "<release name>: <tickets>, PR, doc"`.

## 5. Hand over

Wait for CI and approvals on the release PR (`hc wait --children any --timeout 900` as a timer).
Green and approved: `pipe set <ID> ready-to-ship` for each ticket. The board asks Dylan. When
`ship` reports back:

- "branch was behind / conflicts": it already moved the tickets to preparing. Re-run the final
  diff check on the updated branch, wait for CI, then `ready-to-ship` again.
- "released": `pipe set <ID> monitoring` once the prod deploy is live, then
  `pipe spawn <first ID> monitor --cwd <worktree> "Watch <service> in prod after <PR>"` (or watch
  yourself: deploy run, Datadog errors and monitors for 30 minutes).
- Healthy: `pipe set <ID> released` for each, `pipe draft … --channel eng-release` with the result,
  retire the monitor, and stop.
- Errors tied to the release: `pipe set <ID> escalated`, `pipe need <ID> "<what, links>; revert?"
  --option Revert --option "Keep watching"`. Only revert on Dylan's answer.

## Rules

Never merge the release PR yourself: that's `ship`, from Dylan's click. Never push to `<prod>` or
`main`. Never change prod config or data.
