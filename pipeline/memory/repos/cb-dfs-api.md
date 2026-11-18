# cb-dfs-api

## Codebase knowledge

- [2026-11-17 PLAT-1122] test/config/rabbitmq.spec.ts greps src for 'rmq.publish(CONTRACT,' and fails if CONTRACT isn't in src/config/rabbitmq publishers; keep 'rmq.publish(' contiguous (a chained this.rmq\n.publish( slips past it).
- [2026-11-17 PLAT-1122] RmqPublisher.publish (@cb-libs/rmq-queue-contracts) never throws or rejects: it logs and drops on unlisted contract/invalid payload/broker error, and hangs while the broker is down. Use bare 'void this.rmq.publish(...)'; a try/catch around it is dead code and reviewers flag it.
- [2026-11-17 PLAT-1122] Alpha KYC without Socure: POST https://kube-alpha.chalkboard.io/v2/dfs-api/v1/user-verification (gateway /v2/dfs-api -> /api) with identity.surName 'cb_accept' auto-accepts on alpha/beta and skips the fraud + duplicate-identity gates; header apptype DFS|SWEEPS; user tokens from GET kube-alpha /v2/catalog?uid= (VPN).

## Team patterns


## Task learnings

- [2026-11-17 PLAT-1122] .env.development points Postgres at alpha (and soccureVerify calls Socure + writes to alpha), so the KYC path can't be run end to end locally without a shared-env write; prove a publish with a throwaway docker RabbitMQ + the real RmqPublisher/publishers config instead.
- [2026-11-17 PLAT-1122] Alpha deploy != running: the Deploy to Alpha run finishes before Flux bumps services/dfs-api/helmrelease.yaml in infra-application@alpha (~5 min later, commit 'chore(flux): update cb-dfs-api image tags'); check that tag ends in the merge SHA before testing.
- [2026-11-17 PLAT-1122] Alpha has no token service since 2026-11-03 (infra-application #3331 removed cb-api-gateway): kube-alpha /v2/catalog?uid= returns 500 'fault filter abort' even on VPN. Minting is now a users-api TCP pattern (AuthTokensClient.authTokens), in-cluster only; to call dfs-api as a test user, have Dylan do KYC in the alpha app (surname cb_accept) or get kubectl.
