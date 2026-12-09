# models

## Codebase knowledge

- [2026-12-09 PLAT-1388] cb-libs/models has no PR CI (only create-tag/publish workflows) and no AGENTS.md; CONTRIBUTING.md is in cbp-models/. npm run lint is already ~381 errors on main (tslint vs prettier), so check only that touched files add none.
- [2026-12-09 PLAT-1388] Do & Get entry_placed actions: cb-recommendation-engine pre-check (do-get.service.ts getEntryQualification) sends currency '' and maps non-SWEEPS to dfs; backoffice DoGetConfigDto allows actionApp only on deposit offers. Currencies are CURRENCY_TYPES_ENUM (USD, CAD, CB_CASH, COIN, XP); goal units are only count|USD.
- [2026-12-09 PLAT-1387] Promo availability lives in cbp-models/src/helpers/promo-apps.ts (appsOf, isVisibleIn, promoAppsOf) and helpers/game-access.ts (gameAccessOf, deriveGameAccess); PROMO_APPS/PromoApp in types/promo/promo.types.ts, duplicated in microservice-transport (no dependency between the two).
- [2026-12-09 PLAT-1387] Firestore users.lastAvailableAppTypes is written by mobile (upper case, seeded [DFS, PACKS] at signup); forceAppAvailability is written upper case by users-api whitelist; cb-recommendation-engine's availableAppTypes() unions them while gameAccessOf lets forced win.

## Team patterns


## Task learnings

- [2026-12-09 PLAT-1387] npm run lint (tslint) is red on main (~380 errors in old files) and tslint's no-shadowed-variable rule crashes under TS5; check lint only for touched files. Neither cb-libs repo runs CI on PRs; publish = manual Create Git Tag (patch/minor/major) + GitHub release, no branch prereleases.
