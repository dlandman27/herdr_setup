# Auto-pull queue: the queen keeps the line moving

**Goal:** when there's room (a slot frees up, the machine has headroom), the next ticket starts by itself. No more sitting on Milestone 0 waiting to click Start.

## Why it stalls today

- The queen can already start tickets (`pipe kickoff`, `pipe:1557`), but only on her round, which the board triggers when the project's fingerprint changes or at most hourly (`main.js:4772-4786`).
- `config.json` `project.max_active: 2` counts every started, not-done ticket, so tickets parked at `ready-for-prod`, `ready-to-merge` or a question still hold a slot.
- `plan_project()` (`pipe:241-335`) orders `start` by milestone, Linear priority, ticket number; it ignores the `priorities()` critical-path score the board shows as "Unblocks".

## Design

### 1. `pipe pull <project>`: deterministic, no LLM

A new command that decides and starts in plain Python (no Claude tokens):

1. Load the project plan and every ticket's stage.
2. Count occupied slots per lane (below). If a lane has room and `room_for_bot()` agrees, pick the next ticket (order below) and run the same path as `pipe kickoff` (record, stage `starting`, `hc run --bg … claude /shepherd ID`).
3. Repeat until no lane has room or nothing is startable.
4. Log each pull to the project's activity (`pipe hive log`) and tell the queen in one line ("Started PLAT-1403: a build slot freed up"), without waking her for a round.

Idempotent and safe to run often; a lock file (`~/.claude/pipeline/pull.<slug>.lock`) stops two runs racing.

### 2. Lanes and limits (per project)

| Lane | Stages that occupy it | Default limit |
|---|---|---|
| Building | `starting` → up to the alpha PR merged (build, CI, `review-alpha-pr` excluded) | 2 |
| Review & QA | alpha QA, approvals, beta deploy and QA | 2 |

Not counted: stages waiting on Dylan (`you: true`: `review-alpha-pr`, `ready-to-merge`, `test-beta-build`, `ready-to-ship`), `ready-for-prod` and later, `paused`, `blocked-by-release`, shipped.

Limits live in `config.json` as `project.lanes: {"build": 2, "qa": 2}` (replacing `max_active`, which stays as a fallback when `lanes` is missing). Global guards unchanged: `max_bots: 12` and the memory check in `room_for_bot()`.

A ticket only starts into Building; it moves into Review & QA by its shepherd as today. Pull just makes sure Building refills as tickets move on.

### 3. Order

1. Lowest unfinished milestone first (M0 before M1).
2. Within it, `priorities()` score (critical path: what it unblocks), highest first.
3. Then Linear priority, then ticket number.

Skipped: not mine, blocked (open `blockedBy`), already started, paused, Linear state outside Backlog/Unstarted/Triage, and tickets marked "not yet" on the board.

### 4. Triggers

- **Slot freed:** `set_stage()` (`pipe:364`) runs `pipe pull <project>` in the background whenever a ticket leaves a counted stage (into a not-counted one) or is paused/done.
- **Backstop:** the existing sweep runs `pull` for each project with auto-pull on.
- **On switch-on:** turning Auto-pull on runs a pull immediately.

### 5. Control

- **Auto-pull switch** per project (`projects/<slug>.json` `auto_pull: true|false`, default on for projects in `building`): in the queen's header and the project Overview. Off: nothing starts by itself; Start buttons work as today.
- **Project pause** (`pipe project NAME --pause`) also stops pulls.
- **"Not yet"** on a Todo card (its menu): skipped by pull until cleared (`hold: true` on the plan's ticket).

### 6. On the board

- Todo shows **Up next**: the tickets pull would start, in order, numbered 1, 2, 3 on their cards (from `pipe pull --dry` written to the plan as `queue: [ids]`).
- A pulled ticket's card shows "Started by the queen" briefly in its activity line.
- Pulls go to the project's activity, not Needs you.

### 7. What stays manual (unchanged)

PRD / tech plan / breakdown approvals; `review-alpha-pr` when auto-merge rules fail; `ready-to-merge` (Merge/Wait); every builder/QA write approval (`pipe need … "Go ahead"`); mobile `test-beta-build` and `cb deploy`; `ready-to-ship` and the prod release.

## Changes by file

- `pipeline/bin/pipe`: `cmd_pull` (+ `--dry`), lane counting, ordering by `priorities()`, lock; trigger from `set_stage`; sweep backstop; `plan_project()` writes `queue`.
- `pipeline/config.json`: `project.lanes`.
- `claude/commands/project-lead.md`: the queen no longer kicks off in her round when auto-pull is on; she reads the activity line instead.
- `mods/pipeline-board/main.js`: Auto-pull switch, Up next numbers, "Not yet" on Todo cards.

## Testing

- `pipe pull --dry <project>` against the live New User Offer plan: prints lanes, room and the ordered queue without starting anything.
- Unit-style checks in `pipe` for lane counting and ordering with a fixture plan.
- Then one real pull with limit 1 while watching the board.
