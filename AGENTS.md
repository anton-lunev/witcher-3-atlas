# The Witcher 3 Atlas

- `pnpm check` must pass before a commit. CI runs the same checks, then the build and the end-to-end tests.
- Use `pnpm test:changed` while iterating to run tests affected by changes since `main`.
- Relative imports carry their `.ts` or `.tsx` extension because Node runs the files in `tools/` directly; `lint` enforces it.
- Read `docs/superpowers/plans/2026-12-07-atlas.md` before changing a schema.
- Comments follow the `ui-sdk` skill's rule: no JSDoc on app code; a comment names a browser quirk or a trade-off in one or two lines. Where a number would otherwise look arbitrary, a one-line pointer to its `docs/ui.md` section is allowed; the derivation itself lives in `docs/ui.md`.
- The atlas exposes its interface to AI agents through UI SDK's agent bridge. Controls are UI SDK parts with unique names, and the agent test covers every control.
- Do not test styles or animations (owner, 2026-12-18): no assertions on CSS, sizes, positions, spacing, colours, screenshots or animation timing; test behaviour, semantics and data.

# Skills

The skills in `.claude/skills/<name>/SKILL.md` were chosen for this stack (`docs/stack.md`, Agent skills). An agent whose tool does not load that folder by itself reads the skill that matches its task. This file, the lint rules and `docs/stack.md` win over a skill. Known conflicts:

- Every skill: commands are `pnpm exec <binary>` or `pnpm dlx <package>@<exact version>`, never `npx`, `npm` or `@latest`. Examples with literal English text in JSX do not pass lint here; text goes through `t(…)`.
- `effect-ts`: skip its step 1 (`pnpm add effect@latest`). Versions are pinned.
- `react-hotkeys`, `hotkeys-core`, `app-hotkeys`: do not run `@tanstack/intent`. Preferences are stored through atoms, not `localStorage` directly.
- `vercel-composition-patterns`: the examples are written for React Native. The React Compiler is on, so do not add `useMemo`, `useCallback` or `memo`.
- `i18n-best-practices`: this project has no `extract` step and does not use Locize.
- `vitest`: the browser provider is `playwright()` with `instances`, as in `vitest.config.ts`.
- `web-design-guidelines`: ignore its hydration, Next.js and nuqs items and its Title Case rule.
- `shadcn`: use the pinned CLI version written in the skill.
- `code-simplification`: read `AGENTS.md` where it says CLAUDE.md. When the owner asks for a folder or the whole codebase, that is the scope, not only recently changed code. Comments still follow the rule above, and the React Compiler rule (no `useMemo`, `useCallback` or `memo`) holds.
- `design-taste-frontend` (Taste Skill): it is written for marketing websites; the atlas is a map app whose look is `docs/ui.md`, which wins. Do not deal its palettes, fonts or heroes, add stand-in photographs, shader effects or dealt moments, set its `data-type` and page metas, copy its kit into `public/`, or lay screens out one section per screen; skip its run (steps 0 to 7) and its gate. Use it for its craft rules: equal edges, hover and press feedback, headings and buttons that name things, keyboard, focus and contrast. Its scripts run only when the owner asks, as `node .claude/skills/design-taste-frontend/scripts/<script>.mjs`.
- `ui-sdk` (`references/testing.md`, A real browser and Contrast) and `vitest` (`toMatchScreenshot`): placement, layout, contrast and screenshots are not asserted in tests here (the rule above); measure them in a scratch script when needed.
- `ui-sdk`: this project uses no jsdom, so skip the skill's jsdom setup and its `npm i -D` line; tests run in Vitest Browser Mode, as in `vitest.config.ts`. Type-check with `pnpm check`, not `npx tsc`. The game's look in `docs/ui.md` replaces `web.css`. Never file or comment on an issue upstream.

# Learning more about Effect

This repository uses the Effect Typescript library.

Before writing any Effect code, first read `node_modules/effect/AGENTS.md`
**completely**, and follow the links in the file when required.

If you need to learn more about particular Effect apis and concepts that the
guide doesn't cover, search through the source code in `node_modules/effect/src`.
