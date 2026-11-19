# Hive as a personal command center

Status: draft, sections 1–7 agreed with Dylan on 2026-11-19; error handling and testing proposed, not yet reviewed.

## Why

Hive is built around projects and their bots. Dylan's day isn't only that: Slack threads, PR reviews,
Linear issues and meetings all need him too. Hive becomes his command center: one place that shows
everything waiting on him, lets him act on it, and keeps the project boards one click away.

## Decisions

| Question | Decision |
|---|---|
| Sources in v1 | Slack (mentions, DMs, replies in his threads), GitHub (PRs for him), Linear (assigned, mentions), Calendar (today) |
| Structure | A new **Home** above the boards; the app opens on it |
| Clearing | Automatic when the source says it's handled, plus Done and Snooze by hand |
| Acting | Read in Herdr with quick actions (reply, react, approve, comment, status); deeper work opens the real app |
| Pings | Live count badge, and a macOS notification with sound for urgent items (DMs, review requests, bot questions) |
| Where an item opens | A reading pane inside the Inbox page (list left, item right); side panels stay free |
| Notion | Read pages, edit block text, tick to-dos, add blocks; tables, databases and embeds read-only |
| How data gets in | Direct APIs through a collector (`pipe inbox`), Slack by a personal user token |

## UI

1. **Home in the switcher.** The header's board switcher lists Home first, then All boards and the
   projects. Home's pages: **Inbox**, **Today**, **Docs**. Boards keep their pages unchanged.
2. **Inbox.** One list, newest first, in three groups: *Needs a reply*, *Review*, *FYI*. A row is the
   source's icon, who and where, a one-line preview, and age. Filter chips (All, Slack, PRs, Linear,
   Bots), also as the header's third dropdown. Bot questions from every board appear here; each board's
   Needs you still shows its own. Hover a row for Done and Snooze (1 hour, tomorrow).
3. **Reading pane.** The Inbox splits: list on the left, the open item on the right, both in the centre.
   Slack: the thread, a reply box, React, Open in Slack. PR: title, checks, files changed, Approve,
   Request changes, Open diff (the existing review window), Open in GitHub. Linear: the issue and its
   comments, a comment box, a status dropdown. Bot: the Needs you answer buttons and Open chat. When the
   centre is narrow the pane fills the Inbox with a back arrow. An item can be dragged out to a side
   panel like any other view.
4. **Today.** The day across the top of Home's Inbox; the Today page lists every event with join links,
   today's standup draft and the digest.
5. **Docs.** Recent and starred Notion pages. A page opens as a clean document: click a heading or
   paragraph to edit it, tick to-dos, add blocks at the end; tables and databases read-only with Open
   in Notion. PRD and tech-plan links on project pages open here.
6. **Bottom bar and pings.** On Home: `◧ | Inbox  Today  Docs | ◨` with the Inbox count on Inbox. The
   app icon and Home's circle carry the count. New urgent items post a macOS notification with sound.

## Architecture

### Collector: `pipe inbox` (`pipeline/bin/pipe`)

- `pipe inbox sync` asks each source for what's new and writes `~/.claude/pipeline/inbox.json`. The main
  board runs it every 60 seconds, as it runs `pipe sweep`, and once when Herdr opens.
- One function per source:
  - **Slack** (user token): DMs, @mentions (`search.messages`), new replies in threads he's in.
  - **GitHub** (`gh`): PRs requesting his review; his PRs with new reviews, comments or failing checks.
  - **Linear** (API key): issues assigned to him, comments mentioning him.
  - **Calendar** (Google Calendar private iCal link): today's events, kept apart for Today.
  - **Bots**: the existing Needs you items.
- An item: stable `id` (`slack:C123/1699.42`, `gh:pr/<repo>/786`, `linear:PLAT-1164`, `bot:<ticket>`),
  `source`, `group` (`reply` | `review` | `fyi`), `who`, `where`, `preview`, `at`, `url`, `urgent`.

### Clearing

- Each sync drops an item once its source says it's handled: he replied after it, he reviewed the PR,
  the issue moved.
- Done and Snooze are kept in `~/.claude/pipeline/inbox-state.json` by item id. A snoozed item returns
  at its time; a done item stays hidden until something new happens on it (a newer message, review or
  comment gives it a newer `at`).

### Actions: `pipe inbox act`

- `reply`, `react`, `approve`, `request-changes`, `comment`, `status`: call the source's API, then
  re-sync that item. The board calls these through `pipe`, as it starts and pauses tickets now, so the
  board never holds the Slack or Notion tokens.

### Notion: `pipe doc`

- `pipe doc get <page>`: the page's blocks as JSON. `pipe doc set <block> <text>`: edit one block's text.
  `pipe doc add <page> <type> <text>`: append a block. `pipe doc recent`: pages for the Docs page.
- Uses a Notion integration token; pages must be shared with the integration.

### Secrets and setup

- Slack user token, Notion token and the iCal link live in the macOS keychain, like the Linear key.
  `pipe inbox setup` walks through adding them (with the Slack app's scopes listed).
- A source without its secret shows "Not connected · Set up" on Home; the rest keeps working.

### Pings

- When a sync finds new urgent items, the board posts a macOS notification with sound per item, at most
  one every few seconds (`notify`, `playSound`). The badge counts open items.

### Board code

- Home's pages live in a new `mods/pipeline-board/home.js` (Inbox, reading pane, Today, Docs).
  `main.js` only adds Home to the switcher and routing. This starts splitting `main.js`.

## Error handling (proposed)

- A source that fails (network, expired token, rate limit) keeps its last items, marked with when they
  were last fresh; Home shows "Slack: couldn't refresh · <reason>" until the next good sync.
- An action that fails leaves the item as it was and shows the error under the reply box.
- `pipe inbox sync` never fails as a whole because one source did.

## Testing (proposed)

- `pipe inbox` sources take recorded API responses in tests (`tests/`), checking items, groups and
  clearing (handled, done, snoozed, reappearing).
- The board side is checked by `herdr-app check` and by Dylan using it.

## Order of work

1. Collector with GitHub, Linear and bots (no new secrets), the Home switcher entry and Inbox list.
2. Reading pane with PR and Linear actions; Done and Snooze.
3. Slack (setup, items, reply and react).
4. Calendar and Today.
5. Pings and badges.
6. Notion Docs (read, then edit).

## Additions (2026-11-19, agreed while building)

- **PRs come from the daily Slack thread**, not all of GitHub: the newest "PR review thread" in #platform
  (C0BM1L5F284, posted 09:00 by "Daily PR Review Platform"). Each PR link in a reply is an item, unless
  Dylan posted it. It leaves the inbox once Dylan has a review on GitHub, or the PR is merged or closed.
  Approve also reacts ✅ on the reply.
- **Slack without a token:** Chalkboard needs admin approval for Slack apps. Until the token exists, a
  headless Claude run (claude.ai's Slack connector, Haiku) reads the thread and mentions/DMs into
  `desk-slack.json` in the background, at most every 5 minutes; ✅ and replies go the same way. With a
  token, `desk` uses the API directly.
- **Linear** shows only mentions (Needs a reply) and assignments (FYI).
- **Navigation:** four places in the switcher: Home (you), Tickets (every ticket; was All boards),
  Projects (a page of project cards; in a project the header reads Projects ▾ / <project> ▾ / page ▾),
  Agents.
- **Agents:** the left panel lists Running (waiting on you, working, idle) and History (ended sessions);
  a running one opens its Claude Code session in the centre, an ended one its ticket.
