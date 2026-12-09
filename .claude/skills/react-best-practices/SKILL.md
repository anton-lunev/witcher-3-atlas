---
name: react-best-practices
description: React rules for this repository (React 19.3 with the React Compiler, TanStack Router, Effect atoms, OpenLayers, TanStack Hotkeys, no server). Use when writing, reviewing or refactoring React components and hooks in this repo, and when deciding whether logic belongs in render, an event handler, an atom, the URL, the shortcut registry or an Effect. Covers component structure, bundle size, re-renders, data and stored preferences, keyboard handling, long lists and measured hot paths.
---

# React Best Practices

A merge of Vercel's `react-best-practices` skill and an archive the owner supplied (with
component-structure rules from Mastra), rewritten for this project. Provenance, licences and
every dropped rule: `README.md`.

**About the examples.** Names in examples are illustrative unless a file path is given; planned
files are marked "planned". Translation keys in `t(…)` are illustrative too. Some examples keep a
literal string where it is not the point (a CSS class, a developer error message); visible text in
real code always goes through `t(…)`. This folder is excluded from lint (`.oxlintrc.json`,
`ignorePatterns`), so nothing checks the examples automatically.

**"Effect" has two meanings here.** A React Effect is `useEffect`. The Effect library is `effect`
4.2.1, used for the data service and atoms. Before writing Effect-library code, read
`node_modules/effect/AGENTS.md` (`AGENTS.md`, Learning more about Effect).

## This project

Checked in the repository on 2026-12-08:

- **React 19.3.1** with the **React Compiler** on: `react({ compiler: true })` in `vite.config.ts`
  (the Rust port, `oxc-transform-react` 0.156.0). Do not write `useMemo`, `useCallback` or
  `React.memo` without a measured reason; if a compiled component misbehaves, try
  `"use no memo"` on it (`docs/superpowers/plans/2026-12-07-atlas.md`, Global constraints).
- **TypeScript 7.0.2**, `strict`, `noUncheckedIndexedAccess`, `exactOptionalPropertyTypes`,
  `verbatimModuleSyntax`, `erasableSyntaxOnly`, target ES2023 (`tsconfig.json`). No `as` except
  `as const`, no `any`, no non-null `!` in `src/` and `tools/` (the plans' global rules). Relative
  imports carry `.ts` or `.tsx` (`AGENTS.md`).
- **Lint** (`.oxlintrc.json`): the React Compiler rules (`purity`, `refs`, `immutability`,
  `set-state-in-render`, `set-state-in-effect`, `static-components`,
  `no-deriving-state-in-effects`, …), `rules-of-hooks` and `exhaustive-deps` are errors;
  `react/jsx-no-literals` and `atlas/no-literal-user-text` (`tools/lint/atlas-plugin.ts`) reject
  visible text and literal `aria-label`, `alt`, `title`, `placeholder` and similar attributes.
- **No server.** A static client app: no Server Components, no SSR, no hydration.
- **Entry:** `src/main.tsx` renders in `<StrictMode>` and creates the router once.
- **Routing:** TanStack Router 1.171.0 with code-based routes in `src/router.tsx`. View state
  (region, camera, layer, selection, floor, quest) lives in the URL (`docs/stack.md`, Loading
  and storing data), read and written through `src/state/url.ts` (`parseRegionSearch`,
  `useRegionParam`, `useRegionSearch`).
- **Text:** i18next and react-i18next, set up in `src/i18n/i18n.ts`, catalog
  `src/i18n/locales/en/ui.json`. See the `i18n-best-practices` skill.
- **Data:** manifests and game strings load through the `AtlasData` service and its atoms in
  `src/data/atlas-data.ts`, read with `useDataAtom` from the same file. No TanStack Query or
  other HTTP client (roadmap, Global constraints).
- **Preferences:** locale, last view per region, filters and spoilers are `Atom.kvs` atoms in
  `src/state/preferences.ts` (planned, Plan 04).
- **Map:** OpenLayers under `src/map/`: `MapContext.ts` with `useMap()`, `AtlasMap.tsx`,
  `layers.ts`, `region.ts`. `tile-path.ts` and `layer-pixel.ts` are loaded by Node from `tools/`
  and tests, so they import nothing from `ol`; an override in `.oxlintrc.json` enforces it.
- **Keyboard:** TanStack Hotkeys from one typed registry (`docs/stack.md`, Keyboard shortcuts;
  Plan 04 introduces it, Plan 05 names `src/shortcuts/registry.ts` and `<MapShortcuts>`, planned).
- **Not yet dependencies** (`package.json`): `@tanstack/react-hotkeys`, MiniSearch, Tailwind,
  shadcn. Their APIs used here were checked in the prototypes `docs/stack.md` describes or in the
  package source, not in this repository. `@effect/atom-react`, `@effect/platform-browser` and
  `ol` are dependencies.

## Effects are escape hatches

Most component logic needs no `useEffect`. Before writing one, go down this list:

1. **A user did something?** The event handler (`rules/rerender-move-effect-to-event.md`).
2. **A value computed from props, state, atoms or the URL?** Calculate it during render
   (`rules/rerender-derived-state-no-effect.md`). The compiler caches it.
3. **Manifests, strings, any loaded data?** An atom from the data service
   (`rules/client-data-through-atoms.md`). Never `fetch` in an Effect.
4. **State another component or a reload needs?** View state in the URL through
   `src/state/url.ts`; preferences in their atom (`rules/client-localstorage-schema.md`); state of
   one component family stays local, lifted as far as needed.
5. **A key press?** A page command is an entry in the shortcut registry; a key that belongs to the
   focused element is its `onKeyDown` (`rules/client-hotkey-or-onkeydown.md`). Never a `keydown`
   listener in an Effect.
6. **Reset state when an id changes?** `key` on the child (`react-patterns.md`).
7. **Expensive pure calculation?** Compute it; the compiler memoises. A lagging render:
   `rules/rerender-use-deferred-value.md`.
8. **Synchronise with something outside React** (an OpenLayers map, layer or interaction, a
   browser API, a DOM listener React does not offer)? An Effect with cleanup (`react-patterns.md`).
9. **Non-reactive values inside that Effect?** `useEffectEvent`
   (`rules/advanced-event-handler-refs.md`).
10. **A mutable value that must not re-render?** A ref, never read or written during render.

**Not Effects:** derived values, notifying a parent, chains of Effects, loading data, keyboard
shortcuts, one-time app setup (`rules/advanced-init-once.md`).

## Not covered

- **Server rules** (Server Components, server actions, API routes, `React.cache`, `after()`,
  cross-request caches, RSC serialisation): the atlas has no server.
- **Hydration rules** (flicker-free client values, suppressing mismatch warnings): no SSR.
- **`<script defer>` and resource hints for server-rendered HTML:** Vite writes the entry
  (`index.html` uses `<script type="module">`, which is deferred by default).
- **SWR, TanStack Query and `better-all`:** not used; data goes through atoms, and `Promise.all`
  covers the rest.
- **Composition patterns** (compound components, boolean props, render props): the
  `vercel-composition-patterns` skill.
- **Keyboard API details:** the `react-hotkeys` and `hotkeys-core` skills. **Text:**
  `i18n-best-practices`. **UI review:** `web-design-guidelines`. **Tests:** `vitest`.

The full list of dropped rules with reasons is in `README.md`.

## Rules

Read `react-patterns.md` first when writing a new component. Then read only the one rule file
that matches the task. Sections and their impact: `rules/_sections.md`.

### 1. Component structure (HIGH)

- `structure-single-responsibility`: one component or hook per file; a route component composes
- `structure-narrow-apis`: narrow props and return values; an options object is not narrower
- `structure-jsx-helpers-are-components`: a `renderX()` that returns JSX becomes a component
- `structure-derive-dont-duplicate`: do not pass a value the receiver can derive
- `structure-extract-complex-derived-logic`: named helpers and guards instead of operator chains
- `structure-early-return-one-wrapper`: early returns for exclusive states, one layout wrapper
- `structure-compose-dont-config-map`: a fixed set of controls in JSX; `.map` for data lists

### 2. Bundle size (CRITICAL)

- `bundle-barrel-imports`: leaf modules of large libraries (`ol/Map`, not `ol`)
- `bundle-analyzable-paths`: import paths the bundler can resolve
- `bundle-dynamic-imports`: `lazy` for heavy views that are not on the first screen
- `bundle-conditional`: render a lazy feature only when it is used
- `bundle-preload`: start loading a lazy chunk on hover or focus

### 3. Re-renders (HIGH)

- `rerender-no-manual-memo`: no `useMemo`, `useCallback` or `memo`; the compiler does it
- `rerender-derived-state-no-effect`: derive during render, not in an Effect
- `rerender-move-effect-to-event`: interaction logic in the event handler
- `rerender-defer-reads`: do not subscribe to a value only a handler reads
- `rerender-extract-to-child`: move expensive work into the child that needs it
- `rerender-hoist-default-props`: hoist non-primitive defaults to module constants
- `rerender-dependencies`: Effect dependencies on primitives
- `rerender-derived-state`: subscribe to a derived boolean, not the raw value
- `rerender-functional-setstate`: updater functions when the next state depends on the last
- `rerender-lazy-state-init`: lazy `useState` initialiser for expensive initial values
- `rerender-split-combined-hooks`: one Effect per synchronisation
- `rerender-transitions`: `startTransition` for non-urgent local updates
- `rerender-use-deferred-value`: `useDeferredValue` when a render lags behind input
- `rerender-use-ref-transient-values`: refs for high-frequency values nothing renders
- `rerender-no-inline-components`: never define a component inside a component

### 4. Client data and events (HIGH)

- `client-data-through-atoms`: data through the `AtlasData` service and its atoms
- `client-parallel-loads`: independent loads in separate readers, verified with a fetch spy
- `client-localstorage-schema`: preferences through schema-checked `Atom.kvs` atoms
- `client-event-listeners`: one shared `window` or `document` listener via `useSyncExternalStore`
- `client-hotkey-or-onkeydown`: page commands in the shortcut registry; the focused element owns its keys
- `client-passive-event-listeners`: passive wheel and touch listeners unless they prevent default

### 5. Waterfalls (MEDIUM)

- `async-parallel`: start independent work together; `Effect.all` is sequential by default
- `async-dependencies`: start dependent work as soon as its input exists
- `async-defer-await`: await only in the branch that uses the result
- `async-cheap-condition-before-await`: test cheap synchronous conditions first

### 6. Rendering (MEDIUM)

- `rendering-content-visibility`: `content-visibility: auto` for long lists
- `rendering-conditional-render`: a ternary, not `&&`, when the left side can be a number
- `rendering-activity`: `Activity` for panels that toggle often; not around the map
- `rendering-usetransition-loading`: `isPending` instead of a manual loading flag
- `rendering-animate-svg-wrapper`: animate a wrapper, not the SVG element
- `rendering-svg-precision`: fewer decimals in SVG paths; no `npx`

### 7. JavaScript performance (LOW, measured hot paths only)

Only for the map's pointer and drag handlers, long lists and the search index, after a profile.

- `js-set-map-lookups`: a `Set` or `Map` for repeated membership checks
- `js-index-maps`: a `Map` instead of repeated `.find()`
- `js-tosorted-immutable`: `toSorted()`, never `.sort()` on shared data
- `js-flatmap-filter`: `flatMap` instead of `.map().filter(Boolean)`
- `js-combine-iterations`: one loop instead of several filters
- `js-early-exit`: return as soon as the answer is known
- `js-length-check-first`: compare lengths before an expensive comparison
- `js-min-max-loop`: a loop for the minimum or maximum, not a sort
- `js-hoist-regexp`: build a RegExp once, not per row
- `js-cache-function-results`: a bounded module-level `Map` for pure repeated calls
- `js-cache-property-access`: read deep properties once before a loop
- `js-batch-dom-css`: read layout, then write styles; prefer classes
- `js-request-idle-callback`: work nobody waits for in idle time

### 8. Advanced (LOW)

- `advanced-event-handler-refs`: `useEffectEvent` in Effects, `useLatest` in handlers, `useFocusRequest`
- `advanced-effect-event-deps`: an Effect Event never goes in a dependency array
- `advanced-init-once`: app-wide setup once, in the entry module

## How to use

1. Read this file.
2. Writing a new component: read `react-patterns.md`.
3. Read the one rule file that matches the task, for example `rules/client-hotkey-or-onkeydown.md`
   when adding a shortcut. Do not load the whole folder.
4. Reviewing: check the change against the "Effects are escape hatches" list, then the rules for
   what the change touches.

## Precedence

The project's lint rules (`.oxlintrc.json`, `tools/lint/atlas-plugin.ts`), the agent
instructions in `AGENTS.md` (the project keeps them there, not in a `CLAUDE.md`) and
`docs/stack.md` win over any rule here. `AGENTS.md` also lists the known conflicts between this
project and its skills.
