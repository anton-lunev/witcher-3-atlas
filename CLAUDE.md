# The Witcher 3 Atlas

- Checks: `npm run typecheck`, `npm run lint`, `npm run format:check` and `npm test` must all pass before a commit.
- Write every relative import with its `.ts` or `.tsx` extension; Node runs the files in `tools/` directly and needs it.
- Read `docs/superpowers/plans/2026-12-07-atlas.md` before changing a schema.

# Learning more about Effect

This repository uses the Effect Typescript library.

Before writing any Effect code, first read `node_modules/effect/AGENTS.md`
**completely**, and follow the links in the file when required.

If you need to learn more about particular Effect apis and concepts that the
guide doesn't cover, search through the source code in `node_modules/effect/src`.
