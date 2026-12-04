# Sweeps + Pulls New User Offer

## Codebase knowledge

- [2026-11-19] Goal: Sweeps + Pulls combo-state users get the dfsPulls New User Offer (grant + banner copy), granted on first coin purchase or Pulls deposit. Spec = Linear project P-PULL-853 description; no Notion PRD/tech plan (imported from Linear, created by Nick Kaffine 2026-11-19, lead Tiran Avayan).
- [2026-11-19] PULL-2315 payments-api: resolveBranch (new-user-offer-grant.service.ts) Pulls+Sweeps→dfsPulls; drop appType!==SWEEPS skip in post-deposit.service.ts; grant on the CB_CASH leg only, not the COIN leg (a coin purchase makes two deposits). Sweeps-only users get nothing.
- [2026-11-19] PULL-2319 recommendation-engine: resolveBranch (new-user-offer.service.ts) Pulls+Sweeps→dfsPulls so banner copy matches the grant; Sweeps+Pulls users get no Pulls post-deposit modal; Pulls-only unchanged. PULL-2318 admin: rename 'DFS + Pulls' tab to 'Picks + Pulls' + DFS-only helper copy; separate Sweeps tab out of scope.
- [2026-11-19] Order: no Linear blocks. 2315 (grant) and 2319 (copy) should reach prod together, else users see copy for an offer they don't get (or vice versa); 2318 admin can ship alone. No milestones, no target date. Tickets were unassigned at import (mine=false), so pipe won't start them until Dylan takes them.
- [2026-11-20] 2026-11-20: Tiran (tiranavayan) is building all 3 outside pipe. Linear In Review. PRs: payments-api #1395 (alpha #1396 merged), recommendation-engine #789 (alpha #790 merged), adminpanel #2785 (open). These are Tiran's tickets, not Dylan's: don't kick off shepherds on them.
- [2026-11-23] 2026-11-23 Dylan: keep the queen open and watching until Tiran ships (supersedes the 2026-11-20 close). Watch only: report when tickets reach prod/Done, flag if 2315 and 2319 ship apart; then mark phase done.
- [2026-11-23] 2026-11-23 Dylan: PULL-2346 (mobile no-KYC cold start forced into DFS) is for someone else, don't start it. Watch only, like Tiran's 3.

## Team patterns


## Task learnings

- [2026-11-20] 2026-11-20: Dylan closed the queen. Tiran owns this project end to end outside pipe; a future queen should only watch, not build.
- [2026-11-24] 2026-11-24: Tiran shipped 2315/2318/2319 (Done); project marked done. PULL-2346 (mobile no-KYC cold start) left open for someone else.
