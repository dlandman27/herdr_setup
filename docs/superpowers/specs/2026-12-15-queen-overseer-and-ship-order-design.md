# The Queen (overseer) and ship order

Dylan, 2026-12-15. Two parts: one overseer agent across every project (the one Dylan talks to), and
linking tickets that must ship in order (or, when a release needs it, together).

## Part 1: The Queen

### Roles
- **The Queen** (new, one, always on): across every project. The one Dylan talks to. Steers, never ships.
- **Tech lead** (today's per-project "queen", skill `project-lead`, role `queen` internally): unchanged job,
  renamed "Tech lead" wherever the board shows it. Plans and runs its project's build; directs shepherds.

### What she reads
`pipe brief`: one JSON snapshot of every building project: milestones and progress, lanes and limits,
auto-pull (on, pull-from, queue, holds, first), parked / standalone / contingent tickets and what they wait
on, stuck tickets, Needs you (tickets and hive asks), the last activity per project, and bots running vs the
cap. She reads the board's data directly (and `pipe show`, PRs, Linear); she doesn't ask tech leads for facts.

### What she may do without asking (Dylan's choice: steer, not ship)
- `pipe pull NAME --first/--unfirst/--hold/--unhold/--on/--off/--only/--all-milestones`
- `pipe config max_bots|lane_build|lane_qa N`
- `pipe project NAME --pause|--resume`
- instruct a tech lead (`hsend <lead> "Queen: …"`)
Every action is logged (`pipe hive log NAME "Queen: …"`) and listed in her next update.

Never: merge, approve a PR, answer a write approval or any Needs you ask, release, close or cancel tickets.
She explains Needs you items and recommends; Dylan answers.

### Talking to Dylan
- A pinned **Queen** chat at the top of Chats (and the sidebar).
- A summary each weekday at 09:30 and 17:30: what moved, what's next, what needs him (ranked), risks to
  deadlines, what she changed.
- At once, only when urgent: a release failing or monitoring red, a project blocked on Dylan for over 3
  hours in working hours, the bot cap or memory starving every project.

### Talking to tech leads
Down: instructions as messages starting "Queen:". Up: tech leads keep logging to their project's activity
(they already do); they stop messaging Dylan except through Needs you.

### Staying light
State in `~/.claude/pipeline/queen.json` (`addr`, `session`, `last_summary`). Parked when idle (its session
kept); woken by Dylan messaging her (the board resumes her session), by the sweep at summary times, and by
the sweep when it sees something urgent.

### Pieces
1. `pipe brief`; `pipe queen-overseer start|status|wake [WHY]` (start/resume her session, wake with a reason).
2. `claude/commands/queen.md`: her brief (the rules above).
3. Tech lead naming: `project-lead.md` says it reports to the Queen; the board labels it "Tech lead".
4. Board: the pinned Queen chat; the sweep's summary and urgent wakes.

## Part 2: Ship order

### Links
- **Ships after** (the everyday one): already exists as a blocker (Linear's blocked-by, or `pipe block
  A --by B`). It makes A contingent (the merge rule).
- **Ships with** (only when a release needs it): `pipe ship-with A B`: they go out in the same release.
  Stored on both tickets (`ships_with`). A release captain's `pipe release-check` refuses a release that has
  one on main without the other.

### On the board
- The card's chip shows the chain position: "2 of 3 · after PLAT-1439", and "Ships with PLAT-1397"; the
  tooltip lists the whole chain with where each one is.
- The card's menu gets "Link…": Ships after / Ships with, then a ticket search. Ships after also sets
  Linear's blocked-by.
- The project gets a Release order list: each chain in order, where each ticket is.

### The Queen uses it
She reads the chains in `pipe brief` and warns about dates ("1440 can't ship Friday: 1439 isn't in prod").

## Testing
- `pipe brief` against the live projects; `pipe ship-with` + `release-check` with a fixture pair.
- Start the Queen, ask "what needs me?", check she answers from the brief and changes nothing she shouldn't.
