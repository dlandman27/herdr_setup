---
name: personal-github-account-ops
description: Any gh command or git push/pull against Dylan's personal dlandman27/* repos (herdr_setup, personal projects) - use his personal account without switching gh's active work account or hitting a 403.
---

# Personal GitHub (dlandman27) from this machine

gh's active account is the work one (dylan-chalkboard). For a repo owned by dlandman27:

- gh: prefix the command: `GH_TOKEN=$(gh auth token --user dlandman27) gh ...`. Never `gh auth switch`,
  never print the token.
- git push/pull: the gh credential helper still answers as the work account, so pass the token for
  that one command:
  `git -c credential.helper= -c http.extraheader="AUTHORIZATION: basic $(printf 'x-access-token:%s' "$(gh auth token --user dlandman27)" | base64)" push`
- Commit email for personal repos: `44104800+dlandman27@users.noreply.github.com` (repo-local git config).
- Before the first push of a repo, check its visibility; warn if it's public and holds work code.
- Push only when Dylan asks.
