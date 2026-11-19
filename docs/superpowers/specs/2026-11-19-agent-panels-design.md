# Agents show things in Hive's right panel

Status: agreed with Dylan on 2026-11-19.

## Why

Agents write long things into chat (plans, findings, summaries, Notion docs they read) where they scroll away.
Any Claude Code session should be able to put a document, a link or a live progress page in Hive's right
panel, next to whatever Dylan is doing.

## Decisions

| Question | Decision |
|---|---|
| What can be shown | Markdown (including Notion pages, read by the agent), links, live panels the agent keeps rewriting |
| Where | The right side panel; a newer show replaces the one there, with a Recent list to go back |
| Who | Every Claude Code session, through a global skill |
| Web pages | A link card (title, the agent's note, Open in browser). Herdr has no web view; an embedded browser would be a Herdr fork change, later if needed |
| Notion | The agent fetches the page with its Notion connector and passes markdown; the board holds no Notion token |
| Mechanism | A `hive` command writes a JSON file into a folder the board watches |

## The command: `pipeline/bin/hive`

- `hive show --title T --md FILE` (or `--md -` for stdin): a markdown panel.
- `hive show --title T --url URL [--note TEXT]`: a link card.
- `--id NAME` names the panel so later calls update it in place; without it each call gets a new id
  (printed). `hive close NAME` removes it.
- Writes `~/.claude/pipeline/shows/<id>.json` atomically:
  `{ id, kind: "md" | "url", title, body?, url?, note?, session?, agent?, cwd, at }`. `session` comes from
  `CLAUDE_SESSION_ID` when set (else the newest transcript for the cwd); `agent` is a short name
  (the session's title or folder).
- Content over 200 KB is cut with a note saying so. Keeps the 30 newest files; older ones are deleted.
- Exits 0 even when Herdr isn't running (the panel appears when the board next starts), printing that.

## The board

- The main board watches `shows/` (as it watches tickets). A new or changed file opens it in the right
  panel through the existing `pipeline.sideOp`, as a new side kind `show` (part `show`, header via
  `paneBar`).
- `md` renders with `markdown()` from `md.js`, scrollable. `url` renders a card: title, host, note,
  Open in browser (`open_url`), Copy link.
- Header: the title; under it the agent's name (click opens its session on Agents) and "updated 2m ago";
  a Recent dropdown listing the last 10 shows to switch between; a close button (`hive close` semantics:
  deletes the file).
- If Dylan has hidden the right panel himself, a new show doesn't open it: the right-panel button in the
  rail gets a dot and the count, and opening the panel shows the newest. An update to the show already
  open always redraws in place.
- A file that doesn't parse is skipped and logged.

## Teaching agents: the `show-in-hive` skill

A global skill (`~/.claude/skills/show-in-hive/SKILL.md`, kept in this repo and installed by
install.sh) saying when and how:
- When Dylan asks to see something ("show me", "open in Hive", "put it in the panel").
- When a reply would be a long document (a plan, findings, a PR or meeting summary): show it and keep
  the chat reply short.
- When tracking multi-step work: one `--id` panel, rewritten as steps finish.
- Notion: fetch with the Notion connector, write markdown to a temp file, `hive show --md`.

## Testing

- `tests/test_hive_show.py`: show writes the file, `--id` updates in place, stdin works, truncation,
  pruning, close removes.
- `herdr-app check` on the board; then Dylan asks this session to show a Notion doc.
