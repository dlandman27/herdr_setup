# builder

## Codebase knowledge


## Team patterns

- [2026-11-17] Dylan rule (2026-11-17), all cb-libs/version bumps: never use '||' peer/dependency ranges to support old + new versions at once. Bump to the new version and release a breaking version (0.x: minor, 1.x+: major); move consumers explicitly.
- [2026-11-17] Dylan's rule for cb-libs bumps: never widen a peer with '||' to straddle versions. Move the peer to the new version only, release a new minor (0.x) or major (1.x+) via Create Git Tag, and bump each consumer explicitly.
- [2026-12-09] Don't map an app to a currency allowlist (dfs = USD) to decide eligibility: it silently drops currencies you didn't list (CAD DFS). Match on the app field; use currency only for explicit exclusions like COIN.

## Task learnings

- [2026-11-13 PLAT-1127] Even when Dylan tells you directly to merge or take any action that needs him, tell the shepherd first and wait for it to confirm with him through the queen. No pushes or merges unless the shepherd asks.
