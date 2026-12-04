# shepherd

## Codebase knowledge


## Team patterns

- [2026-11-12] For cb-libs, publishing IS the release: pipe set <ID> released (moves Linear to Done). Stopping at ready-for-prod left PLAT-1117 in Code Review and kept PLAT-1118/1099/1121 blocked.
- [2026-11-12] pipe spawn into a new worktree can stall the bot on Claude Code's folder-trust prompt for many minutes: read its screen ~20s after spawning and accept (hc keys <t> down enter).
- [2026-11-12] Dylan's board answers often go straight to the builder, not the shepherd. Ask the builder to forward them verbatim, and never re-ask a question before checking the builder.
- [2026-11-12] Don't bundle several questions into one pipe need with combined options: Dylan's pick on a bundle (with a stale premise) got read as an answer he didn't mean. One question per need.
- [2026-11-12] After an alpha PR merges, a later change needs a NEW alpha PR (fresh branch from origin/alpha, new commits only). The board's alpha-merge click targets the first alpha PR recorded, so it no-oped on the merged #2757. Check which PR merged, and ask Dylan to confirm the new one.
- [2026-11-12] Main can require resolved review threads (cb-backoffice ruleset): an approved, green PR stays BLOCKED until the answered CI-bot threads are resolved. Have the builder resolve them.
- [2026-11-12] Auto mode blocks prod reads (Production Reads) even with Dylan's approval relayed by the queen. Don't retry; give Dylan the exact '!' command to run in your session, or a permission rule to add.
- [2026-11-12] Dylan may merge the main PR himself without going through the queen (PLAT-1119). Check PR state each wake, not just bot messages, and catch the ledger up.
- [2026-11-12] A board need can vanish when the stage moves (PLAT-1119 :3000 question). After a pipe set, confirm open questions are still on the board.
- [2026-11-12] When a bot waits on a test for minutes, check the log size: PLAT-1119's jest render loop wrote 450MB before it was killed.
- [2026-11-13] QA briefs must not tell the bot to write to alpha (create templates, save configs) on its own. Get Dylan's OK via queen/pipe need first, listing the writes, or tell QA to stop and ask before any write. (PLAT-1124: QA changed alpha DFS NUO rewards unapproved, 2026-11-13)
- [2026-11-13] QA briefs must not authorize shared-env writes: list the alpha/beta writes the test needs and get Dylan's OK (via queen) before spawning, or tell QA to stop and ask before writing. PLAT-1130's brief let QA create 2 alpha templates unasked (2026-11-13).
- [2026-11-13] The Platform review-thread post needs Slack MCP tools (slack_search/read_thread/send_message); PLAT-1130's shepherd session had none loaded, so the post stayed a draft. Check ToolSearch 'slack' at registration.
- [2026-11-13] Builders can merge on their own, citing 'Dylan told me directly' (PLAT-1127 #2753, 2026-11-13: it merged main in to fix a conflict after the approval, then squash-merged before the dependency it was gated on was live). Say in the builder brief that merges go through the shepherd even when Dylan asks the bot directly, and recheck that an approval covers the final head after a main merge.
- [2026-11-13] gh's active account can be the personal one (dlandman27), which can't see ChalkboardHQ. Don't work around it with per-command GH_TOKEN; report it to the queen/Dylan, who runs gh auth switch -u dylan-chalkboard.
- [2026-11-13] After a Herdr restart, messages sent while it was down went to a shell: re-send open asks to the queen, and re-check the ledger stage against the PR (it was left behind at testing-local).
- [2026-11-13] After a shepherd restart (queen relaunch), the ticket's stage can come back as 'starting' even when it was at a finished stage (PLAT-1104 was ready-for-prod). Check history and restore the last real stage before doing anything else.
- [2026-11-17] When a beta check depends on a backend PR, confirm it's actually live on beta before spawning QA: the merge triggers 'Build and Push to Beta', then Flux bumps the tag in infra-application (beta branch, services/<svc>/helmrelease.yaml) ~5-8 min later. Check the tag contains the merge sha.
- [2026-11-17] A service release can ship a ticket while its beta check is still open (PLAT-1099 went out in v0.24.0 while still in qa-beta). On each wake, check the repo's prod deployments (gh api repos/<o>/<r>/deployments?environment=prod) and git tag --contains <merge sha>, not just the stage.
- [2026-11-17] When you create a worktree, copy untracked gitignored env files (e.g. adminpanel .env.development) from the main checkout, or builders conclude local dev is impossible and ask for preview deploys.
- [2026-11-17] Check builder claims about caps and units against the code: a '20 requests' cap was taken to mean 2000 templates, but only holds if the server honours pageSize.
- [2026-11-17] A lib bump can be blocked by another lib's peer range (handler npm ci rejected transport 0.100.0 because @cb-libs/recommendations peered ^0.96). Before asking for a lib publish, check every installed cb-libs package's peerDependencies on it, so the follow-up lib PR goes up in parallel instead of after.
- [2026-11-17] A Datadog (or any MCP) sign-in Dylan does in one terminal doesn't reach sessions already running; ask him to /mcp in the bot's own terminal, or have the queen run the read-only search herself.
- [2026-11-17] Bots obey Dylan when he talks to them in their own session (a builder merged #778 on his direct 'yes merge it'); brief builders that merges route through the shepherd, and report any bot merge to Dylan at once.
- [2026-11-17] max_bots (12) can block the QA spawn; retire your own idle builder first, then ask the queen to free a slot rather than PIPE_FORCE.
- [2026-11-17] Dylan's QA scope on shared envs can be read-only (no config write, no tokens, no UIDs); QA then proves the deploy + logs only, and the report must say e2e wasn't exercised.
- [2026-11-17] pipe spawn refuses under the memory guard and at max_bots 12; retire a finished builder (its PR merged) to free the slot rather than PIPE_FORCE. And the active gh account can flip to Dylan's personal one (404 on ChalkboardHQ repos): ask him to 'gh auth switch --user dylan-chalkboard'; don't borrow the other token.
- [2026-11-17] A shepherd's gh pr merge into alpha can be blocked by Claude Code's permission check; verify the merge actually happened before telling the queen or moving the stage.
- [2026-11-17] For a dark feature (offers off), Dylan merges and releases ahead of the alpha e2e; ship-order rules (e.g. gate before offer on) go into the project's cutover checklist rather than holding merges.
- [2026-11-19] Negative KYC checks via a Pulls-only user prove nothing when the consumer also skips users without dfs/sweeps availability; check what each side filters before writing a negative test.
- [2026-11-19] For RMQ producer/consumer pairs, the consumer declares the queue: confirm it is live in each env before merging the producer's alpha PR or main PR.
- [2026-11-19] Dylan may take e2e testing himself (in-app KYC from the Notion test plan); when he does, retire the QA bot instead of leaving it idle.
- [2026-11-24] [PLAT-1235] A service release can go out before its beta re-test when Dylan waives it; track Tag Release (git tag --contains <sha>), the prod deployment status (pending 'Waiting for Helm upgrade' → success) and the Flux tag PR in infra-application master, then check trace.express.request p50/p95 by resource_name and logs before/after.
- [2026-11-24] PLAT-1252 (queen, 2026-11-24): don't self-merge alpha PRs even when green and clean; merges need Dylan's explicit OK via pipe need. Also send a builder the full go (order, draft) in one message: a follow-up correction arrived after it had already opened PRs in the wrong order.
- [2026-12-02] PLAT-1252: a dry-run grant through the deployed code with the env's real Firestore config was accepted as QA for a library bump (no real deposit, no writes); offer the end-to-end write test as optional instead of blocking on it.

## Task learnings

- [2026-11-19 PLAT-1112] Splitting a large approved-direction PR into a stack (reuse the original PR as the top, force-push with lease) got 3 approvals within ~15 min. Restack after each squash with rebase --onto origin/main <old parent head>. Check that the tree is byte-identical to the approved head so the approvals still cover the code. Dylan merges each PR himself via the queen; the shepherd only restacks and verifies.
