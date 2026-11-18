# qa

## Codebase knowledge


## Team patterns

- [2026-11-13] A green GitHub 'Deploy to Alpha' run only pushes the image. Wait for the Flux image-tag commit in infra-application alpha before testing, or the old pod answers and you report a false fail.
- [2026-11-15] A read-only page guard that aborts every non-GET call also kills the Firebase token refresh (securetoken.googleapis.com POST), so the admin session expires mid-QA and Okta then needs Dylan's full sign-in. Allowlist securetoken/identitytoolkit and block only the app's own API writes.

## Task learnings

- [2026-11-17] Beta QA page guard: allow Firebase auth hosts (securetoken.googleapis.com, identitytoolkit, firebaseappcheck, recaptcha) from the start while blocking admin API non-GETs; blocking the token refresh expires the session and forces Dylan's full Okta sign-in.
