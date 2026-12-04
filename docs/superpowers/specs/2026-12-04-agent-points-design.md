# Agents point at things while they talk (`hive look`)

An agent walking Dylan through something (a PRD in Notion, a Claude doc, a PR, the code) says
"look here", the right panel jumps to the spot and marks it, and the agent explains. Then the next spot.

## How the agent points

One command, run between sentences of its reply. Claude Code alternates text and commands, so the
order of what Dylan reads and what the panel shows comes for free: no syncing.

```
hive look "Users who have never completed a first-time deposit"   # text on the page showing
hive look src/offers/eligibility.ts:40-58                          # lines of a file
hive look --clear                                                  # take the mark away
```

A quote is told apart from a file by shape: `<path>:<n>` or `<path>:<n>-<m>` where the path exists
(relative to the agent's working directory, or absolute) is code; anything else is a quote.

The command waits (up to 3 s) for the panel's answer and prints it: `pointed`, or
`not on the page: <quote>` / `no web page showing` with exit code 1, so an agent never claims it
pointed when it didn't.

## Pages

- `hive look "<quote>"` goes through the existing panel requests (`~/.claude/pipeline/panel/req-*.json`,
  op `look`) to the main board copy, which asks Herdr to run a small script in the active web tab's page.
- The script finds the quote in the page's visible text (whitespace and case loosened; the first match),
  scrolls it to the middle, and draws a mark over it: a translucent highlighter band in Hive's gold
  with a short pulse. The previous mark fades out. Marks are overlays (absolutely placed boxes from the
  match's client rects), so they don't edit the page (Notion's editor never sees them) and follow it on
  scroll. `--clear` removes them.
- **Not just documents: "show me how to …".** The quote can be a control's label too: a button, link,
  menu item, tab or field, matched by its visible text, `aria-label`, `title` or placeholder (controls
  win over body text when both match). So an agent can walk Dylan through doing something in any web app
  in the panel: open the page, `look` at "Settings", say what to click, `look` at the next thing.
  Dylan does the clicking; the agent watches `hive panel` (the page's address and title) to see he got
  there, and `hive panel go <url>` jumps ahead when a step is just "go to this page".
- **A caption:** `hive look "<quote>" --say "Click this"` puts a small label by the mark (Hive's card
  look, one line), so a step reads on the page itself, not only in the chat.
- If the panel is shut, it opens. If the active tab isn't a web page, the answer is `no web page showing`.

### Fork change (herdr-app)

- `web.eval { id, js, seq }`: runs `js` in that block's page with WKWebView `evaluateJavaScript`, and
  publishes the result as `herdr.web.<id>.eval = { seq, ok, value | error }` (string results only).
- Nothing else in the web blocks changes.

## Code

- `hive look path:40-58` opens (or reuses) one Code tab in the right panel: a new tab kind `code`
  `{ path, from, to }` drawn by pipeline-board.
- The tab shows the file from disk (the working copy, uncommitted edits included) in Geist Mono with
  line numbers, scrolled so the range sits near the top third, the range's lines on a gold band.
- Another `look` in the same file moves the band; another file replaces the tab's file. One Code tab,
  not a pile. The tab title is the file name and range (`eligibility.ts:40-58`).
- Files over 5,000 lines show 2,000 lines around the range. Syntax colours: not in the first version
  (plain text, the band does the pointing).

## Teaching agents

The show-in-hive skill gets "Walk me through it", for explaining a doc or code and for "show me how
to …" in a web app: open the page (or let `look` open the file), then for each idea or step
`hive look` its exact words, lines or control label (with `--say` for a step's instruction), then
explain it. For a how-to, one step per reply turn: wait for Dylan to do it (or check `hive panel`)
before pointing at the next. One point per idea, quotes copied
from the page, never paraphrased. Check the answer; on `not on the page` try a shorter quote.

## Chats started in Hive know where they are

A chat opened in Hive (New chat, Continue) already gets Hive's rules through `--append-system-prompt`
(`CHAT_RULES` in sessions.js). They grow to say, and to carry what Dylan has open at that moment:

- **Where it is:** "You're a chat in Hive. Next to you is Dylan's right panel: show him things there
  rather than describing them. Open the page you're talking about (`hive panel open <url>`), show what
  you make (`hive show`), and point while you explain (`hive look`)."
- **What Dylan is looking at when the chat opens:** the panel's tabs (as `hive panel` prints them, the
  active one marked) and the main page (the place, project or ticket showing), so "this doc" or "this
  ticket" means something from the first message. Built when the chat starts; the agent runs
  `hive panel` for the current state later on.
- **Encouraged, not forced:** show when it helps Dylan see (a doc, a PR, code being explained), not for
  every reply.

Chats started elsewhere (a terminal) get the same encouragement through the show-in-hive skill, without
the snapshot.

## Left out

- Highlights tied to chat messages (clicking an old message points again): needs claude-chat changes.
- Voice.
- The agent clicking or typing in the page for Dylan: it points, he acts.

## Testing

- Fork: `cargo build`, then `herdr-app do web.eval` against a page, reading `herdr.web.<id>.eval`.
- `hive look` against the Notion tab with a real quote, a made-up quote (exit 1), with a non-web tab
  active, and with the panel shut.
- `hive look` on a file range, then a second range in the same file, then another file (one tab).
