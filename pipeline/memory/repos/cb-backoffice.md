# cb-backoffice

## Codebase knowledge

- [2026-11-12 PLAT-1118] The New User Offer config lives in src/modules/users/new-user-offer-config/ (GET/PATCH /av2/office/new-user-offer-config).
- [2026-11-12 PLAT-1118] Testing /av2/office/new-user-offer-config on alpha: with Dylan signed in to alpha.admin.chalkboard.io, patch XHR setRequestHeader in-page, click a sidebar page to capture Authorization+X-Firebase-AppCheck headers, then fetch kube-alpha.chalkboard.io with them; PATCH one key at a time ({DFS:…}).
- [2026-11-12 PLAT-1118] Beta backoffice runs in GCP/Firebase project chalkboard-beta-8e6a6 (infra gcp/beta/_global/locals.tf + service_account_backoffice.tf), not prod; beta admin is beta.admin.chalkboard.io → API kube-beta.chalkboard.io. Build and Push to Beta only pushes the image to scratch-beta; probe for the rollout before testing.
- [2026-11-12 PLAT-1118] Beta new_user_offer_configs/default had no 7.x DFS/SWEEPS data (only dfsPulls/pullsOnly, version 2), so no cleanup was needed before 8.0 saves; it now holds disabled QA DFS/SWEEPS configs. Same in-page XHR header capture works on beta.admin.chalkboard.io → kube-beta.chalkboard.io.

## Team patterns

- [2026-11-12 PLAT-1118] Prod release = Tag Release workflow on main (no release PRs since v1.27). Before running it, post "Releasing <Linear release URL>" in #eng-release (Linear pipeline "Backoffice API", e.g. https://linear.app/chalkboard/pipeline/backoffice-api/release/v1320-d80323557f78). After it, prod waits on the bot's infra-application "chore(flux): update backoffice image tag" PR (review + merge).


## Task learnings

- [2026-11-12 PLAT-1118] Before testing New User Offer changes in alpha, reset backoffice alpha: it still holds the 7.0.0 Picks validation data from #2731/#2739.
- [2026-11-12 PLAT-1118] Deploy to Alpha going green only means the image is pushed; the alpha pods rolled ~3 min later. Before writing negative cases, probe with a request that 400s on both old and new code (e.g. add quantity:0) and wait until the new message appears, or old pods will 200 and write bad config.
- [2026-11-12 PLAT-1118] Firestore merge writes never remove keys: stale fields in alpha config docs must be DELETED, re-saving won't clear them (and forbidNonWhitelisted then 400s every save).
