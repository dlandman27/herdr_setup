# cb-backoffice

## Codebase knowledge

- [2026-11-12 PLAT-1118] The New User Offer config lives in src/modules/users/new-user-offer-config/ (GET/PATCH /av2/office/new-user-offer-config).
- [2026-11-12 PLAT-1118] Testing /av2/office/new-user-offer-config on alpha: with Dylan signed in to alpha.admin.chalkboard.io, patch XHR setRequestHeader in-page, click a sidebar page to capture Authorization+X-Firebase-AppCheck headers, then fetch kube-alpha.chalkboard.io with them; PATCH one key at a time ({DFS:…}).

## Team patterns


## Task learnings

- [2026-11-12 PLAT-1118] Before testing New User Offer changes in alpha, reset backoffice alpha: it still holds the 7.0.0 Picks validation data from #2731/#2739.
- [2026-11-12 PLAT-1118] Deploy to Alpha going green only means the image is pushed; the alpha pods rolled ~3 min later. Before writing negative cases, probe with a request that 400s on both old and new code (e.g. add quantity:0) and wait until the new message appears, or old pods will 200 and write bad config.
