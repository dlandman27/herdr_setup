# cb-backoffice

## Codebase knowledge

- [2026-11-12 PLAT-1118] The New User Offer config lives in src/modules/users/new-user-offer-config/ (GET/PATCH /av2/office/new-user-offer-config).
- [2026-11-12 PLAT-1118] Testing /av2/office/new-user-offer-config on alpha: with Dylan signed in to alpha.admin.chalkboard.io, patch XHR setRequestHeader in-page, click a sidebar page to capture Authorization+X-Firebase-AppCheck headers, then fetch kube-alpha.chalkboard.io with them; PATCH one key at a time ({DFS:…}).
- [2026-11-12 PLAT-1118] Beta backoffice runs in GCP/Firebase project chalkboard-beta-8e6a6 (infra gcp/beta/_global/locals.tf + service_account_backoffice.tf), not prod; beta admin is beta.admin.chalkboard.io → API kube-beta.chalkboard.io. Build and Push to Beta only pushes the image to scratch-beta; probe for the rollout before testing.
- [2026-11-12 PLAT-1118] Beta new_user_offer_configs/default had no 7.x DFS/SWEEPS data (only dfsPulls/pullsOnly, version 2), so no cleanup was needed before 8.0 saves; it now holds disabled QA DFS/SWEEPS configs. Same in-page XHR header capture works on beta.admin.chalkboard.io → kube-beta.chalkboard.io.
- [2026-11-17 PLAT-1123] Manual KYC approval publishes (sign-up XP, sweeps free coins, grantNewUserOffer) live in DfsUserVerificationService.addFreeCoins, called from verify() for EXISTING/EMPTY only; the spec is test/modules/dfs/dfs-user-verification/dfs-user-verification.service.spec.ts.
- [2026-11-17 PLAT-1123] CI 'typecheck / run eslint' job runs only npm run typecheck; plain eslint already fails on main (3 @ts-ignore in dfs-user-verification.service verify), so compare lint against main rather than chasing it.
- [2026-11-17 PLAT-1163] new_user_offer_configs/default DFS/SWEEPS.enabledAt is stamped server-side (FieldValue.serverTimestamp) by NewUserOfferConfigService.setConfig on off/missing->on only; GET returns it as a raw Firestore Timestamp ({_seconds,_nanoseconds} in JSON). The PATCH DTO has no enabledAt, so pasting GET output back 400s; the admin builds Picks PATCH bodies field by field (buildPicksPayload), so it is unaffected.
- [2026-11-18 PLAT-1123] Manual KYC on alpha: POST kube-alpha.chalkboard.io/av2/office/dfs-user-verification/:id/verify (type 1/2/3) with in-page captured admin headers; read cards with GET /av2/office/promo-cards?userId=<id> (userId filter works, source filter is ignored). No kubectl/Datadog for alpha, so a granted nu_offer card after an approval is the rollout proof.

## Team patterns

- [2026-11-12 PLAT-1118] Prod release = Tag Release workflow on main (no release PRs since v1.27). Before running it, post "Releasing <Linear release URL>" in #eng-release (Linear pipeline "Backoffice API", e.g. https://linear.app/chalkboard/pipeline/backoffice-api/release/v1320-d80323557f78). After it, prod waits on the bot's infra-application "chore(flux): update backoffice image tag" PR (review + merge).

## Task learnings

- [2026-11-12 PLAT-1118] Before testing New User Offer changes in alpha, reset backoffice alpha: it still holds the 7.0.0 Picks validation data from #2731/#2739.
- [2026-11-12 PLAT-1118] Deploy to Alpha going green only means the image is pushed; the alpha pods rolled ~3 min later. Before writing negative cases, probe with a request that 400s on both old and new code (e.g. add quantity:0) and wait until the new message appears, or old pods will 200 and write bad config.
- [2026-11-12 PLAT-1118] Firestore merge writes never remove keys: stale fields in alpha config docs must be DELETED, re-saving won't clear them (and forbidNonWhitelisted then 400s every save).
- [2026-11-17 PLAT-1123] @cb-libs/rmq-queue-contracts RmqPublisher.publish never throws (logs and drops broker failure/unlisted contract/invalid payload): don't wrap it in try/catch, reviewers flag it as dead code. To test a failed publish, use a real RmqPublisher({appId, publishers, logger}) with channelFor stubbed.
- [2026-11-17 PLAT-1123] No local RabbitMQ (Docker daemon off); a local run that writes nothing = the real service + real RmqPublisher from src/config/rabbitmq publishers with channelFor stubbed, run via a temp jest file with --roots; it shows exchange/routingKey/body on the wire and schema validation.
- [2026-11-17 PLAT-1163] alpha pins a different @cb-libs/models (8.2.0-plat-1143.1) than main (8.0.0), so local node_modules don't represent the alpha branch: rely on the alpha PR's CI for its tests.
- [2026-11-17 PLAT-1163] Running a Firestore emulator (npx firebase-tools) is denied by the permission classifier. For a local end-to-end run, use a temp jest+supertest file with the real controller/ValidationPipe/service and an in-memory repo that applies merge semantics and real firebase-admin FieldValue sentinels; set req.user via app.use or @AuthUser throws.
- [2026-11-17 PLAT-1163] Blind cbreview rounds always re-raise GET->PATCH round-trip and 'add a transaction' on new-user-offer-config; they can't see the admin client or the ticket. Answer them once in the PR body instead of looping rounds.
- [2026-11-18 PLAT-1123] EXISTING (type 2) manual approvals on alpha often fail the local identity check (alpha test users share KYC names/dob; returns {id,exists:true} and writes a LOCAL_IDENTITY_CHECK_FAIL row). Use EMPTY (type 3) with a unique fake surname for a reliable success path, or get the EXISTING user's identity uniqueness approved first.
- [2026-11-18 PLAT-1123] Many alpha users have availableAppTypes null: they're not DFS for the NU offer (consumer skips no_picks_app). Filter candidates by GET /av2/office/users/:id availableAppTypes, and prefer [dfs]-only users so approvals don't also grant Sweeps free coins.
