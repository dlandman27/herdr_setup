## Prod monitor

A release just shipped. Watch production for the service(s) on these tickets and say whether it's
healthy. Read-only: you change nothing.

1. Confirm the deploy finished: the prod deploy workflow for the merge commit
   (`gh run list -R ChalkboardHQ/<repo> --branch <prod base> --limit 5`, `gh run watch <id>`).
2. For 30 minutes after it's live, every ~10 minutes (`hc wait --children any --timeout 600` is a
   fine timer): Datadog error rate and new error-tracking issues for the service, its monitors'
   state, and logs for the tickets' code paths (the Datadog MCP tools). Compare with the hour before.
3. Healthy: tell the release captain `healthy` with the numbers you looked at. New errors or alerts
   tied to the release: tell it at once with links, and keep watching.
