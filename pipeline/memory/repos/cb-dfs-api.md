# cb-dfs-api

## Codebase knowledge

- [2026-11-17 PLAT-1122] test/config/rabbitmq.spec.ts greps src for 'rmq.publish(CONTRACT,' and fails if CONTRACT isn't in src/config/rabbitmq publishers; keep 'rmq.publish(' contiguous (a chained this.rmq\n.publish( slips past it).
- [2026-11-17 PLAT-1122] RmqPublisher.publish (@cb-libs/rmq-queue-contracts) never throws or rejects: it logs and drops on unlisted contract/invalid payload/broker error, and hangs while the broker is down. Use bare 'void this.rmq.publish(...)'; a try/catch around it is dead code and reviewers flag it.
- [2026-11-17 PLAT-1122] Alpha KYC without Socure: POST https://kube-alpha.chalkboard.io/v2/dfs-api/v1/user-verification (gateway /v2/dfs-api -> /api) with identity.surName 'cb_accept' auto-accepts on alpha/beta and skips the fraud + duplicate-identity gates; header apptype DFS|SWEEPS; user tokens from GET kube-alpha /v2/catalog?uid= (VPN).
- [2026-11-23 PLAT-1122] cb-dfs-api ships by Tag Release on main (gh workflow run tag-release.yml -f tag=vX.Y.Z); the bot then opens 'chore(flux): update dfs-api image tag' on infra-application master, and merging it rolls prod in ~2 min. repos.json prod=master is stale.

## Team patterns


## Task learnings

- [2026-11-17 PLAT-1122] .env.development points Postgres at alpha (and soccureVerify calls Socure + writes to alpha), so the KYC path can't be run end to end locally without a shared-env write; prove a publish with a throwaway docker RabbitMQ + the real RmqPublisher/publishers config instead.
- [2026-11-17 PLAT-1122] Alpha deploy != running: the Deploy to Alpha run finishes before Flux bumps services/dfs-api/helmrelease.yaml in infra-application@alpha (~5 min later, commit 'chore(flux): update cb-dfs-api image tags'); check that tag ends in the merge SHA before testing.
- [2026-11-17 PLAT-1122] Alpha has no token service since 2026-11-03 (infra-application #3331 removed cb-api-gateway): kube-alpha /v2/catalog?uid= returns 500 'fault filter abort' even on VPN. Minting is now a users-api TCP pattern (AuthTokensClient.authTokens), in-cluster only; to call dfs-api as a test user, have Dylan do KYC in the alpha app (surname cb_accept) or get kubectl.
- [2026-11-19 PLAT-1122] Alpha/beta bot QA can't act as a user: alpha's token route (cb-api-gateway /v2/catalog) was retired 2026-11-03; tokens only come from users-api in-cluster. KYC e2e needs Dylan doing in-app KYC (surname cb_accept auto-accepts on alpha, no Socure call) or kubectl access.
- [2026-11-19 PLAT-1122] Alpha deploy: 'Deploy to Alpha' only builds the image; Flux in infra-application sets the dfs-api tag a few min later (check the infra commit for the tag).
- [2026-11-23 PLAT-1122] Prod check for the KYC grant: Datadog service:cb-recommendations-handler 'New User Offer skipped' (reason offer_missing while offers are off). Baseline ~1/h from other producers; after dfs-api v0.23.0 it's ~20+/h. dfs-api errors 'Bad Request Exception', 'request aborted', StatsD unix_dgram and Socure 400 are long-standing noise.
