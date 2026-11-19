---
name: broadcast-brief-change
description: After editing a bot brief (claude/commands/*.md or pipeline/roles/*.md) while pipeline bots are running - tell every live bot of that role what changed so it re-reads the brief, without a restart.
---

# Telling running bots their brief changed

Bots read their brief once, at start. After a change:

1. Which role: `project-lead.md` → queens; `shepherd.md` → shepherds; `roles/builder.md` → builders;
   `roles/qa.md` → QA; `release-lead.md` → release leads; critics only matter for new runs.
2. Who's live: queens from the hives (`~/.claude/pipeline/projects/*.json`, `lead`); the rest from
   the ledger's tickets (agents per role). Skip terminals that aren't running Claude (`hc read` shows
   a shell) or are gone.
3. Send each one short message: what changed, the section to re-read and the file path, e.g.
   `hc send <addr> "Your brief changed: re-read '## Live panels in Hive' in ~/.claude/commands/project-lead.md and follow it from your next round."`
   Other Claude sessions (not hc bots) can be told with SendMessage.
4. Report how many were told and which were skipped.
