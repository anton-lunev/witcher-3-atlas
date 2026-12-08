# The Witcher 3 Atlas

- `npm run check` must pass before a commit. CI runs the same checks, then the build and the end-to-end tests.
- Relative imports carry their `.ts` or `.tsx` extension because Node runs the files in `tools/` directly; `lint` enforces it.
- Read `docs/superpowers/plans/2026-12-07-atlas.md` before changing a schema.

# Learning more about Effect

This repository uses the Effect Typescript library.

Before writing any Effect code, first read `node_modules/effect/AGENTS.md`
**completely**, and follow the links in the file when required.

If you need to learn more about particular Effect apis and concepts that the
guide doesn't cover, search through the source code in `node_modules/effect/src`.
