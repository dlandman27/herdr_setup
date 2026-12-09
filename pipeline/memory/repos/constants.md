# constants

## Codebase knowledge

- [2026-12-09 PLAT-1403] Generated TS/Go/Python bindings are gitignored; a constants PR is just src/data/*.json (+ src/extras.ts for hand-written type aliases, auto re-exported from the root index by emit-ts.js). No AGENTS.md, no test suite: npm run verify is the gate (CI runs it).

## Team patterns


## Task learnings

- [2026-12-09 PLAT-1403] Local verify fails on Go when no Go toolchain is installed (and npm run lint is broken: eslint.config.js missing on main). CI 'Build & verify all languages' covers Go; a local npm run build takes ~2-3 min on the shared Mac.
- [2026-12-09 PLAT-1403] Dylan: put a new concept in its own src/data/<topic>.json, not in a nearby file by association (PRODUCT_TYPES_ENUM went to product-types.json, not payments.json). index.ts is generated from src/data, so the root import is unchanged.
