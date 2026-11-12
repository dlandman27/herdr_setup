# herdr_setup

Dylan's Herdr setup for Chalkboard tickets: Miguel's layouts and mods (`vendor/miguel`) plus the
private engine they expect, rebuilt here.

`./install.sh` installs everything (idempotent):

| What | Where | From |
|---|---|---|
| Ledger CLI `pipe`, release CLI `ship` | `~/.claude/pipeline/bin` (+ `~/.local/bin`) | `pipeline/bin` |
| Stages, repos, config | `~/.claude/pipeline/*.json` | `pipeline/` |
| Bot briefs (builder, qa, monitor) | `~/.claude/pipeline/roles` | `pipeline/roles` |
| `/shepherd`, `/release-lead` | `~/.claude/commands` | `claude/commands` |
| Board, bots list, PR review, view toggle + `pipeline` layout | `~/.config/herdr-app` | `vendor/miguel`, fitted |

## Flow

Board **Start** on a Todo ticket → a `/shepherd <ID>` tab. The shepherd maps repos, makes
`<repo>-<id>` worktrees on `<ID>/<slug>`, spawns a builder (`pipe spawn`), and walks the stages:
building → ci → **review alpha PR (you)** → deploying/QA alpha → awaiting approvals → **merge? (you)**
→ beta (if the repo has one) → ready for prod. **Start release** on a service → `/release-lead`:
release branch from prod, cherry-picks, prod PR, Notion doc → **Release (you)** runs `ship` →
monitoring → released. Everything waiting on you is in the board's Needs you strip.

`pipe help` lists the ledger commands; tickets are `~/.claude/pipeline/tickets/<ID>.json`.
`config.json` `linear_sync: true` makes stage changes move Linear statuses too.

## Needs once

- Linear key in the keychain as `herdr-linear`.
- Trust `~/Documents/projects/chalkboard` in Claude Code once (bots start in new worktrees there).
