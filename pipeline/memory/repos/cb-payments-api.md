# cb-payments-api

## Codebase knowledge

- [2026-11-24 PLAT-1252] @cb-libs/models source is github ChalkboardHQ/cbp-models (not cb-shared-libs); its published CHANGELOG.md is empty, so read breaking changes from 'git log vA..vB' on a blobless clone plus a diff of the npm-packed dist .d.ts. Clone over https works when gh api is rate-limited.
- [2026-11-24 PLAT-1252] Read-only check of the NU Offer config against alpha: GOOGLE_CLOUD_PROJECT=taild-alpha npx ts-node -r tsconfig-paths/register --transpile-only <script> calling NewUserOfferConfigCollection.getConfig (uses gcloud ADC). Alpha's new_user_offer_configs/default has DFS.enabledAt as a Firestore Timestamp.
- [2026-11-24 PLAT-1252] Alpha payments-api has NO Datadog logs/APM/k8s metrics and no Cloud Logging container logs; prove the rollout from GKE audit logs instead: Cloud Logging entries:list on projects/taild-alpha (ADC token + header x-goog-user-project: taild-alpha), filter cloudaudit activity resourceName:payments, look at deployments/cb-app-payments-api patch images and old-pod deletes.
- [2026-11-24 PLAT-1252] Write-free NUO grant check on alpha: ts-node script constructing NewUserOfferGrantService with real NewUserOfferConfigCollection (GOOGLE_CLOUD_PROJECT=taild-alpha) plus fake usersApiClient.getEligibility and fake emitCreatePromoCard capture; run it from the repo root (dotfile, delete after) so tsconfig-paths resolves.
- [2026-12-02 PLAT-1252] Beta payments-api Firestore is project chalkboard-beta-8e6a6 (infra-application origin/beta services/payments-api/helmrelease.yaml GOOGLE_CLOUD_PROJECT), NOT prod. Dylan's ADC can read it: REST GET with header x-goog-user-project: chalkboard-beta-8e6a6, or the alpha ts-node dry-run script with GOOGLE_CLOUD_PROJECT=chalkboard-beta-8e6a6.
- [2026-12-02 PLAT-1252] Beta payments-api logs are in Datadog as env:beta service:cb-payments-api with version:payments-api-<ts>-<sha7>; pods roll ~3-6 min after the Build and Push to Beta run ends (old pod logs 'Received shutdown signal: SIGTERM').

## Team patterns


## Task learnings

- [2026-11-24 PLAT-1252] npm run lint is 'eslint --fix' over the whole repo and rewrites unrelated files (nuvei-error-codes, transaction.helper, nuvei specs); main has ~26 pre-existing lint errors. Revert the stray fixes and lint only your files with npx eslint <paths>.
- [2026-11-24 PLAT-1252] Cloud Logging API returns 429 on the ADC quota project; add header x-goog-user-project: taild-alpha. kubectl to alpha fails (no gke-gcloud-auth-plugin, gcloud user auth expired), and kube-alpha /v2/payments/healthz is 403.
- [2026-12-02 PLAT-1252] An earlier QA note says beta reads prod's Firebase (taild-262305); that's wrong for payments-api, check the beta helmrelease before assuming a config read is off-limits.
- [2026-12-02 PLAT-1252] Datadog has no payments-api logs/APM for env alpha; alpha QA health evidence is the k8s rollout readiness. Beta has logs (pods log 'Nest application successfully started'). Beta Firestore is chalkboard-beta-8e6a6.
