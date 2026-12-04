# Dependabot – Platform

## Codebase knowledge

- [2026-12-03] Goal: one Linear ticket per Dependabot PR on Platform services (auto-created, randomly assigned from the Platform pool). Done = PR reviewed, CI green, merged, or closed if superseded. No PRD/tech plan/milestones/target date; the Linear project description is the whole spec.
- [2026-12-03] Repos: cb-payments-api, cb-data-api, cb-admin-api-gateway, cb-reporting-api, cb-users-api, cb-hooks, cb-backoffice, cb-push-notifications. Dependabot PRs target main. Only tickets assigned to Dylan (mine) are ours: 15 of 66 on 2026-12-03.
- [2026-12-03] cb-data-api and cb-admin-api-gateway are not in ~/.claude/pipeline/repos.json and not cloned under chalkboardHQ (as of 2026-12-03), so their tickets stay unserviced and can't get shepherds until Dylan adds them.

## Team patterns


## Task learnings

- [2026-12-03] A Dependabot PR can be closed by a teammate without merging and without a newer PR (PLAT-1240, cb-hooks#532 closed by dansc0de on 2026-11-25; undici still 6.24.1 on main). Check the PR state before starting a shepherd.
