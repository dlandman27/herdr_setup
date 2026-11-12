# New User Offer: Unification

## Codebase knowledge

- [2026-11-12] The old plan (server-side deposit match in cb-payments-api, Picks deposit screen, NU Offer config v2) is canceled; those tickets sit in the 'Old plan' milestones or have no milestone. Don't revive them.
- [2026-11-12] The DFS and Sweeps New User Offer config (promo cards + deposit banner) lives in models 8.0.0 (PLAT-1117, published). cb-backoffice (PLAT-1118), the admin page (PLAT-1119) and cb-recommendation-engine's banner (PLAT-1099 → mobile PLAT-1104) build on it.
- [2026-11-12] Cards at KYC: rmq-queue-contracts PROMO_NEW_USER_OFFER / grantNewUserOffer (PLAT-1120) comes first. Producers: cb-dfs-api on Socure approval (PLAT-1122) and cb-backoffice on manual approval (PLAT-1123). Consumer: cb-recommendations-handler (PLAT-1121, also needs createPromoCard from template, PLAT-1082).
- [2026-11-12] Level 1 off (PLAT-1112, cb-recommendation-engine returns nothing when the Picks offer is on) waits on PLAT-1121, so users never land without both Level 1 and the new cards.
- [2026-11-12] models 8.0.0 is breaking for stored data: every admin save validates all of new_user_offer_configs/default, so 7.x DFS/SWEEPS keys or deposit-match/template rows under pullsOnly/dfsPulls make saves 400. Alpha doc cleaned in PLAT-1118; prod doc needs a read-only check before cb-backoffice #2756 ships to prod.
- [2026-11-12] Deposit banner order stays flag > offer > Lobby > defaults (Dylan, 2026-11-12). The deposit_banner_{dfs,sweeps}_default Amplitude flags (control has copy) must be off or have their payloads cleared in prod before the offer copy can show. Removing the flag code from taild-mobile is a follow-up ticket; old app versions still read the flag, so it stays off in Amplitude.

## Team patterns


## Task learnings

- [2026-11-12] Publishing models 8.0.0 left PLAT-1117 in Code Review in Linear; Dylan had it moved to Done by hand. Check a library ticket's Linear status after publish.
