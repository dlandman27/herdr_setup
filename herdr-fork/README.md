# Dylan's Herdr fork, as patches

The Herdr app itself (Rust) is forked at `~/Documents/projects/herdr-app`, branch `divider-hover`, on
top of Herdr `v0.1.16`. Its origin is upstream (herdrdev), which we never push to, so the fork's
commits are kept here as patches:

- `occlude()` for mods (a menu's cover blocks the pointer under it)
- divider hover hidden under overlays and while dragging; the mod drag ghost
- snapping panels: drag freely, ease to a stop, click to step, slide open and shut
- scrollbar thumbs drawn as a wavy line

Rebuild from scratch:

```sh
git clone https://github.com/herdrdev/herdr-app.git ~/Documents/projects/herdr-app
cd ~/Documents/projects/herdr-app && git checkout -b divider-hover v0.1.16
git am ~/Documents/projects/herdr_setup/herdr-fork/*.patch
```

Then build and install per the `herdr-custom-build` skill. Refresh these patches after changing the
fork: `git format-patch v0.1.16..HEAD -o <this folder>` (delete the old ones first).
