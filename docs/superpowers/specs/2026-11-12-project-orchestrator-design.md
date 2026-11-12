# Project hives: overseer agents and a per-project board — design

Date: 2026-11-12. Status: approved in conversation (hive per project; the lead starts tickets itself),
pending spec review.

## Problem

The pipeline board shows Dylan's assigned tickets by pipeline stage, one ticket at a time. Linear
projects (e.g. "New User Offer: Unification", milestones M0–M4, `blocks` relations between tickets)
are invisible: nothing shows project progress, what is blocked by what, or what to start next, and
each shepherd only knows its own ticket. Nobody pushes a project along between tickets.

## Goals

1. **A hive per project.** The board is split by project: one tab per project, drawn as a hive with
   the project's lead agent (the queen) in the middle and each ticket a cell around it, so Dylan
   sees at a glance what is being worked on, by which bot, what's blocked and what's next.
2. **An overseer per project** (`/project-lead`, the queen): an always-open session that pushes the
   work along on its own (starts unblocked tickets up to the in-flight cap, nudges stuck shepherds)
   and gathers every approval the project needs (PR reviews, merges, publishes, releases) for Dylan.
3. Cards and the ticket window carry what Linear's do: project, milestone, priority, labels, PRs,
   relations, resources, threads.

Non-goals: other people's tickets (still `assignedIssues` for the board; the lead reads the whole
project but only starts Dylan's); editing Linear (order, fields, status beyond what `linear_sync`
already does).

## 1. Data

- Board query (`refreshLinear`) adds per issue: `project { id name }`, `projectMilestone { name }`,
  `labels { name color }`, attachments (PR count), `inverseRelations` of type `blocks` (identifier +
  state type). Every connection gets an explicit `first:` (Linear's complexity limit is 10000).
- One command does all project reasoning: `pipe project NAME` reads the Linear project (all its
  issues, milestones, `blocks` relations) and the ledger, and prints/saves
  `~/.claude/pipeline/projects/<slug>.json`: milestones done/total, active, blocked (and by what),
  startable (in order), stuck, next, and `start` (what to start now to fill the cap). The board
  reads it to draw the hive; the lead acts on it. Milestones sort by the `M<n>` in their names.

## 2. The hive (pipeline-board)

- **Tabs:** one per project Dylan has tickets in, plus **Unsorted** (tickets in no project) and
  **Board** (today's stage columns, unchanged, for everything). Last tab kept in localStorage. The
  Needs-you strip stays on top in every tab.
- **Queen** in the centre: crown + the lead's robot, its one-line status (the plan's next/stuck
  summary), and a state: *leading* (live), *idle* (no lead running; click starts one with
  `/project-lead "<project>"` in its own tab), *needs you* (a ✋ from it). Click a live queen to
  open its session.
- **Cells:** each project ticket is a hexagon (an SVG, tinted) placed with absolute positioning on
  rings around the queen, inner rings for earlier milestones (M0 innermost, then M1 …; tickets with
  no milestone outermost). A cell shows the ID, the stage colour (the board's existing column
  colours), the robot on it (from the ledger), a ✋ if it needs Dylan, a lock if blocked, and grey +
  faded for done. Other people's tickets in the project show as outlined cells (context, not work).
  Click a cell: the ticket window (§3). Hover: title, stage, "blocked by …".
- The robot working a cell sits on it (its headshot from `pipeline-board/robots/`). Flight lines
  and moving bees from the mockup are left out of the Herdr version: gpui-kit can place images
  but not draw arbitrary lines.
- **Cell fill** is honey rising with the stage: empty for Todo, about a third in Build, half in Alpha,
  three quarters in Beta, nearly full from Ready for prod, capped gold when shipped. The outline is
  the stage's column colour. Drawn from a few tinted SVGs (`hive/hex-*.svg`) stacked per cell.
- **Footer:** one bar per milestone `M0 ▓▓░ 2/3`, the blocked and stuck counts.
- Too many cells for the rings (> ~36): the outer ring wraps into a further ring; the pane scrolls.

The board is forked into `herdr_setup/mods/pipeline-board/` (installed over the vendor copy after
the vendor patches), with layout maths in a pure `hive.js` and Linear helpers in `project.js` so
node can test them.

## 3. Ticket window (`pr-review/overview.js`)

Tapping a card already opens a Linear-style issue view (title, description, comments, properties).
Checked against Linear's own PLAT-744 page, it is missing what makes a ticket readable at a glance.
The `fetchLinear` query and the sidebar/main column gain:

- **Sidebar, Properties:** assignee and milestone (next to project); labels as coloured chips
  (`labels { nodes { name color } }`; names are already fetched but never shown).
- **Sidebar, Resources:** Linear attachments (`attachments { nodes { title subtitle url sourceType
  createdAt } }`): Intercom tickets, Slack threads, GitHub PRs, each a link with its source icon.
  This also gives untracked tickets their PRs, which today come only from the ledger.
- **Sidebar, Relations:** blocks / blocked by / related / duplicates
  (`relations` + `inverseRelations { nodes { type relatedIssue { identifier title state { name type color } } } }`),
  each row opening that ticket's window. This is the same data the board's lock and the
  orchestrator use.
- **Main, Sub-issues:** `children { nodes { identifier title state { … } } }` under the description,
  when there are any.
- **Main, Activity:** comments grouped into threads (`parent { id }`, replies indented under their
  root, a "via Slack" tag when `externalThread`/`botActor` says so), and Linear's own history
  (`history(first: 30) { nodes { createdAt actor { name } fromState toState addedLabels removedLabels
  fromCycle toCycle } }`) as one-line events alongside the pipeline's stage changes. Reactions and
  embedded video players are out of scope (the comment's markdown keeps the link).
- **Header:** breadcrumb `Team › Cycle N › ID` like Linear's, the ID still copyable.

Same-window, same patch rule as §2: these live in `pr-review`, so if the edits outgrow a few anchors,
fork `overview.js` into `herdr_setup/mods/` alongside the board.

## 4. The queen (`claude/commands/project-lead.md`)

The queen is an **always-open session per project**: one Herdr tab named `Queen · <project>`,
running for as long as the project has open tickets. It is where Dylan talks to the project ("what's
left in M1?", "hold PLAT-1121 until Monday"), and it is the project's single place for approvals:
shepherds bring their PR reviews, merges to alpha/main, library publishes and releases to the queen,
which puts each one in front of Dylan as a ✋ (with the PR link and what happens on yes) and relays
his answer back. Dylan approves; nobody else merges or ships.

- **Always open:** the board starts a queen for every project tab that has none when it loads
  (`/project-lead "<project>"`, its terminal saved as `lead` in the project JSON, no `pipe.ticket`
  label so `pipe-hook` leaves it alone). A dead queen shows idle with a Restart button.
- **Approvals:** a shepherd in a project asks its queen (`hc send <queen>`), not Dylan directly; the
  queen batches them per ticket and raises `pipe need <ID> "<what> · <PR>" --option Approve
  --option "Not yet" --from <queen>`; on Approve it tells the shepherd to go ahead. Unsorted tickets
  (no project, no queen) keep asking Dylan directly, as today.

Loop (every ~5 min, or sooner when a shepherd or Dylan messages it: `hc wait`):
1. `pipe project "<name>" --lead $HC_TERMINAL_ID` → the plan. It doesn't recompute anything.
2. **Start** each ticket in `start` (startable, Dylan's, unblocked, while fewer than **2** project
   tickets are in flight): `pipe kickoff <ID>` tracks it and starts its shepherd as the queen's
   child. It tells Dylan in one line on the board (`pipe note`), not a question.
3. **Nudge** each `stuck` ticket (stage unchanged > **2 days**): `hc send` its shepherd "you've
   been at <stage> for N days: what's blocking?". If the shepherd is dead or the next round is
   still stuck, raise a ✋ to Dylan (`pipe need … --from <queen>`).
4. **Risks** as ✋: a merged library not yet published while tickets wait on it; a blocker owned by
   someone else that hasn't moved in 2 days.
5. Dylan can stop it any time: **Pause** on the queen (board) sends it "pause"; it stops starting
   tickets until "resume".
6. Each action goes in the project's log (`pipe project … --log "…"`, last 20 kept), which the
   board shows in the queen panel.

Rules: never write code, merge, push, deploy, release or edit Linear; those stay with the
shepherds' stages and Dylan's buttons. Never start someone else's ticket.

## Config

`pipeline/config.json`: `"project": {"max_active": 2, "stuck_days": 2}`.

## Testing

- `pipe`: unit tests against a throwaway ledger (`PIPELINE_ROOT`) for the plan maths and kickoff.
- Hive: node tests for the ring layout; `herdr-app check` + screenshot of the New User Offer hive,
  counts checked against Linear's project page.
- Orchestrator: dry run (`/project-lead "New User Offer: Unification" dry`) that prints the
  computed startable/blocked/stuck sets and what it would start or nudge, without doing it.
- Ticket window: open PLAT-744 and compare with its Linear page: labels, Intercom + Slack resources,
  the PLAT-548 duplicate, the Slack thread grouped, the cycle/label history lines.
