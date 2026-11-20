# Dylan's Herdr fork

The Herdr app itself (Rust) is forked in its own repo: **https://github.com/dlandman27/herdr-fork**
(private), on top of Herdr `v0.1.16`. Local checkout: `~/Documents/projects/herdr-app`, branch
`divider-hover`, which tracks `fork/divider-hover`; `main` there is the same branch.

What it adds: `occlude()` for mods, snapping panels (drag freely, ease to a stop, click to step, slide
open and shut), wavy scrollbar thumbs, divider hover fixes and the mod drag ghost.

Remotes in the checkout: `fork` = dlandman27/herdr-fork (push here, with the dlandman27 token);
`origin` = upstream herdrdev/herdr-app (never push).

Fresh machine: `git clone https://github.com/dlandman27/herdr-fork.git ~/Documents/projects/herdr-app`,
add upstream as `origin`, then build and install per the `herdr-custom-build` skill.
