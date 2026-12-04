# New User Offer: Removing the FTD Gate

## Codebase knowledge

- [2026-12-03] Goal: remove the FTD gate so KYC-verified new users see and receive NUO promos (Do & Gets included) before first deposit; fixes e.g. Rewind 'play round 2' Do & Get showing Not Entitled pre-FTD (Slack #product-bugs-and-feedback, Nov 30).
- [2026-12-03] Spec: Kielan's doc https://app.notion.com/p/42a094e7b5d481598c0ee161f9c2d152 (Draft, owner Kielan, 2026-12-02). Linear P-PLAT-870 on team Platform, target 2027-01-06, lead Dylan. At import (2026-12-03): 0 tickets, 0 milestones, no tech plan.
- [2026-12-03] In scope: one NUO config per app type (DFS, Sweeps, Pulls, Arcade/historicals), any number of promos per offer incl. Do & Get; every user granted every app type's offer but sees only promos for apps available at current location; per-user prod test switch (today only global).
- [2026-12-03] Out of scope: the NUO itself becoming a Do & Get; removing NUO banners (future); deposit tiering for DFS/Sweeps/Arcade (future). Pulls keeps deposit tiering decided at first deposit.
- [2026-12-03] Builds on NUO Unification (Linear new-user-offer-unification): grantNewUserOffer contract (rmq-queue-contracts PLAT-1120), grant at KYC via cb-dfs-api/cb-backoffice -> cb-recommendations-handler, config in cb-backoffice /av2/office/new-user-offer-config, app read via cb-recommendation-engine v2/recommendation-api/new-user-offer, admin in chalkboard-adminpanel NewUserOfferConfig. Models 8.x. Still open there: PLAT-1252 (RFP), 1249, 1191, 1234, 1233, 1116.
- [2026-12-03] Open questions (Kielan+Dylan unless noted): which banner shows with four app-type offers; pre-KYC promos are config previews or real grants; banner copy/CTA to Promos page (Kielan+Design). Launch needs: ops configures offer contents (non-blocking), Screen compliance review.
- [2026-12-03] Risk: deposit match + Deposit & Get can't both apply to one deposit; user holding both pre-FTD must choose. Test first-time UX before launch.
- [2026-12-03] Dylan (2026-12-03): write a real PRD before any tech plan or tickets; Kielan's doc is input, not the PRD.
- [2026-12-03] Ask origin (Slack #product-bugs-and-feedback, ~Nov 30): Alexa/Batman/Daniel want KYC-verified pre-FTD users targetable by Do & Gets (Rewind 'round 2 -> free entry' cohort, platform-wide social Do & Gets); users show 'Not Entitled'. Kielan flagged the home NUO banner persists until FTD and that the no-stacking match vs Deposit & Get choice makes for a rough FTUE.
- [2026-12-03] Correction (Dylan, 2026-12-03): Kielan's doc https://app.notion.com/p/42a094e7b5d481598c0ee161f9c2d152 IS the PRD (owner Kielan). Edits to it go via Dylan/Kielan, not silently by the queen.
- [2026-12-03] Code facts (scouted 2026-12-03): (1) mobile FTD gate = taild-mobile useHasUserFTD; home carousel shows only if dfsIsVerified && hasFTD (useHomePagePromosData.ts:82), NUO banner only when !hasFTD; Promos screen partly gated; RAF claim cards need FTD. (2) Do & Get 'not_entitled' = cb-recommendations-handler do-get-entitlement.service.ts requires user_details.firstDepositAt (non-COIN) + canAccessRewardApp + not suspended; KYC not checked server-side. (3) cb-payments-api post-deposit does not report the first deposit to Do & Get progress ('NUO owns the first deposit'). (4) NUO config = Firestore new_user_offer_configs/default with branches pullsOnly/dfsPulls/DFS/SWEEPS; Pulls grants at first deposit (cb-payments-api), DFS/Sweeps at KYC via grantNewUserOffer. (5) No per-user switch: Amplitude promos_nu_offer_enabled + per-branch enabled. (6) No Arcade app type: APP_TYPES_ENUM is DFS/SWEEPS/PACKS; Rewind is flag-gated (REWIND_ENABLED), USD-only.

## Team patterns


## Task learnings

