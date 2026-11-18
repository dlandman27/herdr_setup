---
name: standup
description: Draft Dylan's reply to the #platform Async Standup from the work he actually did since his last standup (pipeline tickets, Linear, his PRs and reviews, Slack), and leave it as a Slack draft in the standup thread for him to send. Use when the user says "standup", "/standup", "draft my standup", or the board starts it after the 10:00 standup post.
---

# Standup

The Async Standup bot posts in #platform (`C0BM1L5F284`) at 10:00 ET on standup days and asks:

- What did you get done since the last standup?
- What are you working on today?
- Anything blocked or need eyes on?

You write Dylan's answer from the evidence and leave it as a **Slack draft in the thread**. **Never
send it.** Dylan reads, edits and sends it himself.

Dylan: Slack `U093DFW90SZ`, GitHub `dylan-chalkboard`, Linear "me".

## 1. Find the thread and the window

- Today's post: Slack search, keywords `"Async Standup"`, filter `in:<#C0BM1L5F284>`,
  `include_bots: true`, sort by timestamp. Take the newest parent.
  - If it isn't from today, say "no standup posted today" and stop. (Run by the board: also write the
    result file, below, with `status: "none"`.)
- Already answered? Read the thread (`slack_read_thread`). If Dylan has replied, stop: "already
  answered".
- **Since** = the time of Dylan's reply in the *previous* standup thread. Find it: same search, the
  next older parent; read it; take his reply's time. If he didn't reply there, use that post's time.
  Cap the window at 4 days.

## 2. Gather what he did (since → now)

Collect facts. Don't write anything yet.

- **Pipeline:** `pipe digest --hours <hours since> --text`, then `pipe ls --json` for tickets in
  flight. A ticket shipped, merged, or moved through alpha/beta counts as done; note the furthest
  step.
- **Linear:** issues assigned to me, updated since (`list_issues` assignee "me", ordered by
  updatedAt): status changes, tickets created (e.g. a breakdown he cut), comments.
- **GitHub:**
  - PRs he opened or merged: `gh search prs --author dylan-chalkboard --updated ">=<since date>" --json number,title,repository,state,mergedAt,createdAt --limit 30`.
  - Reviews he gave: `gh search prs --reviewed-by dylan-chalkboard --updated ">=<since date>" --json number,title,repository --limit 30`.
- **Slack**, his own messages since (`from:<@U093DFW90SZ>` after the date):
  - decisions and questions he drove (e.g. a product question to a PM);
  - PRs he dropped in the review thread;
  - help he gave.

  Skip chit-chat.
- **Projects:** `pipe hive ls`, and what the queen logged since (`pipe project "<name>"` → `log`):
  - docs written or approved;
  - milestones reached.

## 3. Today and blockers

- **Today:**
  - what's in flight and assigned to him: tickets building or testing, PRs waiting to merge;
  - releases planned;
  - the queen's `next` tickets.

  Prefer what will actually move today over everything that's open.
- **Blocked / needs eyes:**
  - his PRs waiting on review over a day (name the PR so people can grab it);
  - anything on Needs you that waits on someone else;
  - tickets blocked by another person's work;
  - open questions to product.

  If nothing, say so plainly.

## 4. Write it like Dylan

His replies are short, numbered, plain, one line per question, for example:

```
1. Helped with setup for homepage and performance
2. Planning the new row types for the new homepage work
3. Not blocked currently, but I may need some information from product today about the new homepage rows
```

Rules:
- Three numbered lines. A line may name 2–3 things, joined with commas or "and".
- Lead with outcomes ("Shipped the New User Offer admin page", "Got the deposit banner tested in
  alpha"), not activity.
- Ticket IDs only where they help a teammate; no PR links except in line 3 when asking for a review.
- No bot names, no pipeline jargon (stages, shepherds, queen): say what happened in team terms.
- Group small items into one phrase ("a few review fixes on the admin PRs").

## 5. Leave it as a draft, and tell Dylan

- `slack_send_message_draft` with channel `C0BM1L5F284`, `thread_ts` = today's standup post, and the
  message.
  - If it fails with `attached_draft_exists`, don't overwrite it; say a draft is already there.
- Write the result for the board to `~/.claude/pipeline/standup.json`:
  `{"date": "<YYYY-MM-DD>", "status": "drafted" | "none" | "answered" | "error", "text": "<the reply>", "thread": "<slack permalink to the post>", "since": "<iso>", "at": "<iso now>"}`.
- Finish with the draft text and the thread link in your reply. Then, if you were started by the
  board (your first message says so), end your session: `hc kill $HC_TERMINAL_ID`.

## Never

- Send the message, react, or post anything else.
- Include anything private from DMs; summarise his own work, not other people's messages.
- Invent work: every line must come from something you found. If a section has nothing, say so.
