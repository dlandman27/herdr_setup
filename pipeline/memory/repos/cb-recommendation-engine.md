# cb-recommendation-engine

## Codebase knowledge

- [2026-11-12 PLAT-1099] To call GET new-user-offer on alpha you need a test user's Firebase UID; the bruno collection mints tokens from kube-alpha /v2/catalog?uid= (VPN). The user's app types come from users/<uid> forceAppAvailability + lastAvailableAppTypes. Ask the shepherd/Dylan for UIDs up front; don't scan other repos' .env files (the permission check denies it).

## Team patterns


## Task learnings

- [2026-11-12 PLAT-1099] Alpha new_user_offer_configs/default can be read in the Firebase console (taild-alpha) without any token handling; as of 2026-11-12 DFS/SWEEPS are saved enabled:false, so only the disabled Picks shape is testable there without a config change.
