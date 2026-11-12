# Lobby Navigation Test

## Codebase knowledge

- [2026-11-12] Lobby nav v2 (Explore rename, medium chips, league lobby Popular default/stat pills, search icon + bottom sheet, auto-hide header) shipped behind the lobby_nav_v2 flag in taild-mobile; PLAT-872 removed the flag and its off paths, and Dylan confirmed on 2026-11-12 that it shipped. Don't add code that branches on lobby_nav_v2.
- [2026-11-12] PLAT-551 (Popular tab shows a skeleton, then bounces to the next chip for leagues that have markets) was canceled, not fixed. If it comes back, it's a new ticket.

## Team patterns


## Task learnings

- [2026-11-12] Layout changes under lobby_nav_v2 leaked into the flag-OFF path (PLAT-556: first lobby row lost its leading gap with the flag off). Padding/gap changes in shared lobby components need checking in both flag states.
- [2026-11-12] Most follow-up tickets were padding/gap fixes (PLAT-519, 544, 546, 547, 556), and two were filed twice (PLAT-518, 546 closed as Duplicate). Search Linear for an existing ticket before filing a lobby spacing fix.
