# react-best-practices: provenance

This skill was merged by hand on 2026-12-08 from two sources and rewritten for this repository.
It is not installed by a skills CLI and not tracked in `skills-lock.json` (`docs/stack.md`, Agent
skills).

## Sources

| Source | Version | What came from it |
| --- | --- | --- |
| Vercel, `vercel-labs/agent-skills`, folder `skills/react-best-practices/` (skill name `vercel-react-best-practices`) | commit `5a37a6329fbad3666c3207392a6a7c0110e92efb`; its `metadata.json` says version 1.0.0, "January 2026" | 70 rules plus `rules/_sections.md` and `rules/_template.md` |
| An archive of a `react-best-practices` skill, supplied by the owner | no version or date in the files; read on 2026-12-08 | 65 rules plus `_sections.md`, `_template.md`, `SKILL.md`, `README.md`, `react-patterns.md` |

The archive is itself a merge: Vercel's rules filtered for client-rendered React, an Effect and
ref guide (`react-patterns.md`), and component-structure rules whose upstream its `README.md`
names as Mastra's skill:
https://github.com/mastra-ai/mastra/blob/main/.claude/skills/react-best-practices/SKILL.md

Vercel's `AGENTS.md` (a compiled copy of all rules in one file) was not carried over; every rule
in it is in a rule file. Vercel's `README.md` and the archive's `README.md` were not carried over
either.

## Licence

As found: both sources' `SKILL.md` frontmatter says `license: MIT`. Neither skill folder contains
a licence file, and the Vercel repository has no `LICENSE` file at its root at that commit. The
Mastra rules carry no separate licence statement in the archive.

## Terms

- **Kept:** the guidance is unchanged; examples were tightened for this project's TypeScript
  settings, lint and i18n.
- **Adapted:** the guidance changed for this stack (React Compiler, atoms, URL state, the shortcut
  registry, no server).
- **Merged:** the rule's content now lives in another rule file.
- **Dropped:** not applicable here.

| Source | Kept | Adapted | Merged | Dropped | Total |
| --- | --- | --- | --- | --- | --- |
| Vercel | 19 | 29 | 7 | 15 | 70 |
| Archive | 23 | 34 | 6 | 2 | 65 |

Two rule files are new merge targets: `rerender-no-manual-memo` and `client-data-through-atoms`.
The result is 59 rule files.

## Dropped

| Rule | Source | Reason |
| --- | --- | --- |
| `async-api-routes` | Vercel | API route handlers; no server |
| `async-suspense-boundaries` | Vercel | Suspense around async Server Components; no server |
| `rendering-hydration-no-flicker` | both | Hydration; no SSR |
| `rendering-hydration-suppress-warning` | both | Hydration; no SSR |
| `rendering-resource-hints` | Vercel | React DOM resource hints for server-rendered HTML; Vite writes `index.html` |
| `rendering-script-defer-async` | Vercel | Script tags in server-rendered HTML; the entry is a `type="module"` script, deferred by default |
| `server-after-nonblocking` | Vercel | Next.js `after()`; no server |
| `server-auth-actions` | Vercel | Server actions; no server |
| `server-cache-lru` | Vercel | Cross-request LRU cache; no server |
| `server-cache-react` | Vercel | `React.cache()` for Server Components; no server |
| `server-dedup-props` | Vercel | RSC prop serialisation; no server |
| `server-hoist-static-io` | Vercel | Server-side file reads; no server |
| `server-no-shared-module-state` | Vercel | Request isolation on a server; no server |
| `server-parallel-fetching` | Vercel | Server Component composition; no server |
| `server-serialization` | Vercel | RSC serialisation; no server |

## Merged

| Rule | Source | Now in |
| --- | --- | --- |
| `bundle-defer-third-party` | both | `bundle-conditional` (the atlas has no analytics; the loading pattern stays) |
| `client-swr-dedup` | Vercel | `client-data-through-atoms` (no SWR) |
| `client-query-dedup` | archive | `client-data-through-atoms` (no TanStack Query) |
| `js-cache-storage` | both | `client-localstorage-schema` (read through the atom, never `localStorage`) |
| `rendering-hoist-jsx` | both | `rerender-no-manual-memo` (the compiler hoists static JSX) |
| `rerender-simple-expression-in-memo` | both | `rerender-no-manual-memo` |
| `advanced-use-latest` | both | `advanced-event-handler-refs` |
| `server-parallel-nested-fetching` | Vercel | `async-dependencies` (the per-item chaining point) |

## Renamed

| Old name | New name | Why |
| --- | --- | --- |
| `rerender-memo` | `rerender-extract-to-child` | No `memo()`; the point is moving work into a child |
| `rerender-memo-with-default-value` | `rerender-hoist-default-props` | Same, without `memo()` |
| `client-suspense-parallel` (archive) | `client-parallel-loads` | Atoms, not suspending queries |

## Taken from the archive, not in Vercel

- The seven `structure-*` rules (Mastra).
- `client-hotkey-or-onkeydown`, rewritten for the TanStack Hotkeys registry and corrected: a
  hotkey fires even after `preventDefault()` unless it sets `ignoreDefaultPrevented: true`
  (`docs/stack.md`, Keyboard shortcuts).
- `client-suspense-parallel`, now `client-parallel-loads`.
- `react-patterns.md` and the "Effects are escape hatches" list in `SKILL.md`.
- The archive's versions of `advanced-event-handler-refs` (`useEffectEvent`, `useLatest`,
  `useFocusRequest`), `rendering-usetransition-loading` (local updates only),
  `async-defer-await` and `async-dependencies`, and its `_sections.md` order (structure first,
  client impact levels).

## Rules for this project that neither source had

- `rerender-no-manual-memo`, `client-data-through-atoms`, the `Atom.kvs` form of
  `client-localstorage-schema`, and the "measured hot paths only" scope line on every `js-*` rule.

## Safety notes on the sources

Nothing from either source was executed. Instructions found in them and not carried over:

- `rendering-svg-precision` (both, and Vercel's `AGENTS.md`): `npx svgo --precision=1 --multipass
  icon.svg`, which downloads and runs a package.
- Vercel's `README.md`: maintainer build steps (`pnpm install`, `pnpm build`, validate, extract
  tests) for scripts that are not in the skill folder.
- The archive's `README.md`: copy the folder into `~/.claude/skills/` "for every project", a
  user-level install.

Examples in Vercel's rules mention analytics SDKs as illustrations; there are no instructions to
send data anywhere, change git or shell configuration, or install packages beyond the above.

## Updating

Maintained by hand. To pick up upstream changes:

1. Read the upstream diff since commit `5a37a63` in `vercel-labs/agent-skills`
   (`skills/react-best-practices/`), and any new version of the archive the owner supplies.
2. For each changed or new rule, decide keep, adapt, merge or drop with the terms above; check
   every example against `.oxlintrc.json`, `tsconfig.json` and `docs/stack.md`.
3. Update the rule index in `SKILL.md`, the tables in this file, and the commit and date at the
   top.
4. Do not install the upstream skill with a skills CLI next to this one: two skills with
   overlapping triggers give conflicting advice.
