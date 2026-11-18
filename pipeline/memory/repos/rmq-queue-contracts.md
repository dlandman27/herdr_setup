# rmq-queue-contracts

## Codebase knowledge

- [2026-11-13 PLAT-1120] Adding a queue means bumping two hardcoded counts: tests/queues/contracts.test.ts (queues) and tests/messages/contracts.test.ts (<consumer>__<channel> messages); the generic contract test then enforces naming and the quorum+dlx shape for free.
- [2026-11-13 PLAT-1120] Local e2e: run a throwaway rabbitmq:3.13-management container on spare ports (5682/15682) and drive dist/ RmqPublisher+RmqConsumer with connection.urls; the management API (/api/queues, /api/bindings) confirms args and bindings. Don't reuse another bot's plat*-rabbit container.
- [2026-11-13] cb-libs org ruleset: PRs need 2 approvals plus a code owner review before merge.
- [2026-11-17 PLAT-1120] Since #48 (2026-11), new dlx queues use one shared <domain>.dlx (direct) with x-dead-letter-routing-key = dlx.queue and no x-delivery-limit; the contract test still allows per-queue dlx + limit 20 for older queues, so a non-conforming new queue isn't caught by CI.

## Team patterns


## Task learnings

- [2026-11-17 PLAT-1120] In zsh, git show "$sha:tests/..." breaks because :t is a zsh modifier; write ${sha}:path.
