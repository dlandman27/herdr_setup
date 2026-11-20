---
name: herdr-custom-build
description: Rebuild, install and relaunch Dylan's forked Herdr app (~/Documents/projects/herdr-app) after changing its Rust source or moving the fork to a new Herdr release. Mod-only changes never need this.
---

# Rebuilding the Herdr fork

Fork: `~/Documents/projects/herdr-app`, branch `divider-hover`, backed up to its own private repo
**dlandman27/herdr-fork** (remote `fork`; push there with the dlandman27 token, per the
personal-github-account-ops skill, after committing fork changes). **`origin` is upstream herdrdev:
never push it.**

1. Toolchain: rustup 1.95.0 override in the repo; Zig 0.16.0 exactly (brew's zig is too new); check
   PATH order so those win.
2. New Herdr release: branch from the matching release tag and re-apply the local commits.
3. Test: `cargo test --bin herdr-app -- <filter>`.
4. Build: `cargo build --release`. Install by swapping only `Contents/MacOS/Herdr` into
   `~/Applications/Herdr.app`, then `codesign --force --sign - ~/Applications/Herdr.app`.
5. Keep `CFBundleIdentifier` = `dev.herdr.app.custom` (install-macos resets it to `dev.herdr.app`,
   and LaunchServices then opens /Applications' copy).
6. Relaunch: ask Dylan first (it restarts every terminal's view). `osascript -e 'quit app id
   "dev.herdr.app.custom"'`, `open ~/Applications/Herdr.app`, verify with `ps` and `herdr-app status`.
