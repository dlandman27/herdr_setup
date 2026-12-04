---
name: show-in-hive
description: Show Dylan a document, web page or live progress in Hive's right panel (Herdr board) with `hive show`, and see or change what's in the panel (open, navigate, close tabs) with `hive panel`. Use when he asks to see/open/show something, after creating or updating a Claude doc or artifact, when a reply would be a long document (plan, findings, PR or meeting summary, a Notion page), or to keep a live checklist while doing multi-step work.
---

# Show it in Hive

`hive show` puts something in the right panel of Dylan's Herdr board, next to whatever he's doing.

- Markdown: write it to a temp file (or pipe it) and run `hive show --title "<title>" --md <file|->`.
- A web page: `hive show --title "<title>" --url <url>`. It opens the live page itself in a browser tab in the panel (Dylan is signed in there), so use it for anything with a URL: a Claude doc or artifact (claude.ai links), a Notion page, a Linear issue, a GitHub PR, a Figma file.
- Always add `--agent "<who you are>"` (your role and ticket, or a short name): many sessions share a folder, and it's what Dylan sees on the panel.
- Live: pick an id and keep rewriting it: `hive show --id <slug> --title "<title>" --md -` after each step.
- Done with it: `hive close <id>`.

## The panel itself (`hive panel`)

- `hive panel`: what's in it now: numbered tabs (`*` = showing), each web tab's page and URL. Check it before changing anything.
- `hive panel open <url>`: a page in a new tab, up front (`--background`: a tab with a dot, the panel stays put).
- `hive panel go [N] <url>`: send tab N (default: the one showing) somewhere else, instead of piling up tabs.
- `hive panel select N` / `hive panel close N`: pick a tab, or close one you opened and he's done with.
- `hive panel back|forward|reload`: on the page showing. `hive panel show|hide`: slide the panel open or shut.

Close only tabs you opened unless he asks.

When:
- He asks ("show me", "open it in Hive", "put it in the panel").
- A reply would be a long document: show it, and keep the chat reply to a line or two pointing at it.
- Multi-step work worth watching: one live panel with a checklist, updated as steps finish.

Claude docs and Notion pages: show the page's URL (`--url`), not a markdown copy: he sees the real page and can edit it.
When you've just created or updated a Claude doc or artifact, show it.
Don't show trivial answers, secrets or tokens.
