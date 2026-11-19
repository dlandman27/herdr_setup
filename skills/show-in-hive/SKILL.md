---
name: show-in-hive
description: Show Dylan a document, link or live progress in Hive's right panel (Herdr board) with `hive show`. Use when he asks to see/open/show something, when a reply would be a long document (plan, findings, PR or meeting summary, a Notion page), or to keep a live checklist while doing multi-step work.
---

# Show it in Hive

`hive show` puts something in the right panel of Dylan's Herdr board, next to whatever he's doing.

- Markdown: write it to a temp file (or pipe it) and run `hive show --title "<title>" --md <file|->`.
- A link: `hive show --title "<title>" --url <url> --note "<one line on why it matters>"`.
- Always add `--agent "<who you are>"` (your role and ticket, or a short name): many sessions share a folder, and it's what Dylan sees on the panel.
- Live: pick an id and keep rewriting it: `hive show --id <slug> --title "<title>" --md -` after each step.
- Done with it: `hive close <id>`.

When:
- He asks ("show me", "open it in Hive", "put it in the panel").
- A reply would be a long document: show it, and keep the chat reply to a line or two pointing at it.
- Multi-step work worth watching: one live panel with a checklist, updated as steps finish.

Notion pages: read with the Notion connector (notion-fetch), turn the result into markdown, show that.
Don't show trivial answers, secrets or tokens.
