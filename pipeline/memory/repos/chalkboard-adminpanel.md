# chalkboard-adminpanel

## Codebase knowledge

- [2026-11-12 PLAT-1119] QA on admin New User Offer: Redux store is reachable from #root's React fiber (memoizedProps.store) — read getNewUserOfferConfig/getLobbyConfigs cache to snapshot beta values, and dispatch baseApi/queries/queryResultPatched to simulate states (e.g. remove DFS.depositBanner to see the Lobby prefill) without writing to the server; reload to undo.
- [2026-11-12 PLAT-1119] Beta New User Offer (2026-11-12): DFS and SWEEPS both have QA banners, disabled, expiry 5, one row 6adf81a8bdbd2628a1dfa53b x2 (raw id, not in beta's 57 templates). Banner image upload goes to Bytescale beta/promo_banners on upload, before Save — a discarded upload still leaves a file.
- [2026-11-12 PLAT-1119] antd is v6: use Alert title= (message= is deprecated) and Select onOpenChange (onDropdownVisibleChange is deprecated). AGENTS.md forbids inline style/hex in new files (eslint no-restricted-syntax, baseline never grows) and antd/es deep imports; the review bot flags explanatory comments.
- [2026-11-12 PLAT-1119] GET promo-card-templates on alpha returns an empty list (also on the Promo Templates page), so template labels can't be verified there. Use beta (57 templates) for picker checks.
- [2026-11-12 PLAT-1119] New User Offer page: the screen lives in components/PromoPacks/NewUserOffer/NewUserOfferConfig.tsx and the tab is in the URL (?offer=pulls|DFS|SWEEPS, ?pullsGameType=). DFS/Sweeps depositBanner: undefined = never set (prefill from Lobby Configs promoBanner.dfs|sweeps); null = cleared on purpose (no prefill). The save PATCHes only the edited key; backoffice is forbidNonWhitelisted.

## Team patterns


## Task learnings

- [2026-11-12 PLAT-1119] claude-in-chrome read_network_requests missed the kube-beta av2 calls; patch XMLHttpRequest in-page (axios uses XHR) to capture PATCH bodies instead.
- [2026-11-12 PLAT-1119] origin/alpha has been stale since 2026-08-13 and predates current pages, so there's no alpha PR: alpha means a manual 'Deploy Alpha' dispatch from the ticket branch (replaces whatever is on alpha; Dylan's yes).
- [2026-11-12 PLAT-1119] Local click-through needs localhost:3000 (Okta allows no other redirect), often held by vite in the main checkout. Ask Dylan before stopping it.
- [2026-11-12 PLAT-1119] Jest: an RTK hook mock must return a stable object (module-level const), not a fresh one per call. A useEffect keyed on query data that sets state then re-renders forever and writes 100s of MB of warnings. In the app RTK returns stable refs; to tell a component bug from a mock bug, rerun the original component with a stable mock. Cap runs: perl -e 'alarm 300; exec @ARGV' yarn jest … | head -200 (macOS has no timeout).
- [2026-11-12 PLAT-1119] The backend DTO can change on alpha mid-ticket (cb-backoffice #2759 added 'Default banner title + image required when enabled' after the brief). Re-read the DTO from origin/alpha (git show origin/alpha:…dto.ts), not a local worktree, before opening the PR.
