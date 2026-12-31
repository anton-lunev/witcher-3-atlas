# Stack decisions

Decided 2026-12-07, except where a section gives another date. Versions are the latest on npm on the day of the decision. Every claim below was checked against the published package or a throwaway prototype (Vite 8.4.1, React 19.3.1, TypeScript 7.0.2). Items that were not checked are listed as not verified. Re-measure before relying on a number.

## Chosen

| Area | Choice | Version checked |
|---|---|---|
| App shell | Vite single-page app with React | `vite` 8.4.4, `react` 19.3.1 |
| Language | TypeScript for the app, the extractor and the tile builder | `typescript` 7.0.2 |
| Automatic memoization | React Compiler, Rust port. Experimental | `oxc-transform-react` 0.156.0 through `@vitejs/plugin-react` 6.3.1 |
| Routing and URL state | TanStack Router | `@tanstack/react-router` 1.171.0 |
| Schemas, typed errors, streams, workers, CLI | Effect | `effect` 4.2.1 |
| Loading data | Browser `fetch` inside one Effect service, decoded with the manifest schemas, read in React through atoms | `effect` 4.2.1, `@effect/atom-react` 4.2.1 |
| Storing data | URL for view state, `localStorage` for preferences, IndexedDB for the save-folder handle | `@effect/platform-browser` 4.2.1, `idb-keyval` 6.3.0 |
| Map | OpenLayers | `ol` 10.11.0 |
| Atlas UI translations | i18next, native JSON format | `i18next` 27.2.13, `react-i18next` 18.0.3, `i18next-resources-to-backend` 1.3.1, `i18next-cli` 1.98.0 |
| Lint and format | oxlint and oxfmt. No ESLint | `oxlint` 1.98.0, `oxfmt` 0.83.0 |
| Logic tests | Vitest in Node, with `@effect/vitest` | `vitest` 5.1.2 |
| Component, map and storage tests | Vitest Browser Mode in headless Chromium | `@vitest/browser-playwright` 5.1.2, `vitest-browser-react` 2.3.0, `playwright` 1.66.0 |
| End-to-end and performance tests | Playwright Test against the built app | `@playwright/test` 1.66.0 |
| Search | MiniSearch with the atlas's own text normalisation, index built in the browser | `minisearch` 7.2.0 |
| Keyboard shortcuts | TanStack Hotkeys. See Keyboard shortcuts | `@tanstack/react-hotkeys` 1.0.0, which pins `@tanstack/hotkeys` 1.0.0 |
| Package manager | pnpm, settings in `pnpm-workspace.yaml`. See Package manager | `pnpm` 12.29.0 |
| Extractor and tools | TypeScript files run directly by Node, with `effect/cli` | `@effect/platform-node` 4.2.1, `@effect/vitest` 4.2.1 |
| Type check with Effect diagnostics | `effect-tsgo tsc` | `@effect/tsgo` 0.78.0 |
| Type-aware lint | `oxlint --type-aware` | `oxlint-tsgolint` 7.0.2009 |
| Styling and UI components | Tailwind CSS 4 with shadcn, UI SDK base, pointer cursors | `tailwindcss` 4.3.5, `@tailwindcss/vite` 4.3.5, `shadcn` CLI 4.24.1 |
| Image encoding | Sharp | `sharp` 0.35.6 |
| Fidelity check | `ssim.js` 5.0.1 with Sharp and Playwright | `ssim.js` 5.0.1 |
| Hosting and deployment | Cloudflare Workers Static Assets through Wrangler | `wrangler` 4.174.0 |

Use Node 26; `engines.node` with pnpm's `engineStrict` enforces it at install (see Package manager). Vite 8, Vitest 5 and Wrangler require Node 22.12 or newer, and `@effect/platform-node` 4.2.1 requires 22.19 or newer. Running the tools' `.ts` files directly with `node`, with `.ts` import specifiers, was checked on 26.14.0 only.

Pin every dependency to an exact version.

## Vite and TanStack Router

- The atlas is one client-rendered map application with a few routes. Astro, Next.js and TanStack Start were considered. They only earn their place if crawlable per-location or per-quest pages are wanted, and they are not: see the decisions at the end.
- Keep the region in the path. Keep camera, layer, selection, floor and quest in search params.
- Validate search params with a plain function that decodes each field on its own with an Effect schema (see the two prototype notes below). An earlier prototype passed one schema through `Schema.toStandardSchemaV1`; the router inferred the types, brands included, but one invalid field then fails the whole search, so that form is not used. Both need the router's `Register` module declaration.
- Routes: `/` world overview, `/$region`, `/all`, `/coverage` and `/about`, declared in one code-based route tree with `createRootRoute` and `createRoute`. Both prototypes used this form. File-based routing with the router plugin was not prototyped and is not used, so there is no generated route file.
- The quest journal is a panel over the map, selected by the `quest` search param. Crawlable pages come from the SEO plan (`docs/superpowers/plans/2026-12-11-seo.md`) without a framework: the build prerenders hubs with React's server renderer, and an entity's URL is the map with its entry open, written by the Worker (Hosting).
- `validateSearch` given a plain function was prototyped in Browser Mode on 2026-12-08. The router merges the raw URL search underneath the validated result, so a key the function omits keeps its raw, invalid value. The function must return every key, with `undefined` for one that is missing or invalid.
- In the same prototype, `route.useNavigate()` called with `search: (prev) => ({ ...prev, ...patch })` and `replace: true` rewrote the URL without adding a history entry. With the router's `Register` declaration, `prev` is typed.
- Prototyped on 2026-12-08, run in Browser Mode and type-checked under the project's strict options:
  - `getRouteApi("/$region")` gives `useSearch`, `useParams` and `useNavigate` typed for that route without importing the route object, so the module that holds the URL hooks does not import the router;
  - with every search key required in the validator's result, a `<Link to="/$region">` must pass all of them, unless the validator's parameter is typed `Partial<RegionSearch> & SearchSchemaInput`. With that marker type, which `@tanstack/react-router` exports, a link needs only `params`;
  - the static route `/about` wins over the parameter route `/$region`;
  - `Schema.Finite.check(Schema.isGreaterThan(0))` rejects 0, negative numbers, infinity and strings.
- Not verified: transforming fields, such as a comma-separated list, through the router.

### Entry bundle size

CI runs `tools/validate-dist.ts` after the fixture build. The limits in `tools/initial-assets.ts` count the gzip size of each built JavaScript and CSS response once per page, following the Vite manifest's static imports. The home, about, index, region, item and bestiary graphs include their own route chunks. The last three also include the map, with separate allowances for the phone sheet, Russian catalogue and WebMCP bridge where applicable. The font count and bytes cover the entire build. The JavaScript limits match a fixture build: for each route, the largest page less its allowances, rounded up to the next 1,000 bytes, plus 3%. The home limit has one extra 1,030-byte step for install support (see [Installable atlas and offline maps](#installable-atlas-and-offline-maps)). The 3D view's words in both catalogues, its URL fields and its schema field add up to 1,562 bytes to these pages, so on 2026-12-29 the home and about limits rose by 1,000 bytes and the index limit by 600; the renderer is a separate chunk that loads on first use. Before that, the about and index limits matched the build of 2026-12-14; the region, item and bestiary limits match the build of 2026-12-15 with the GL quest layer, which added about 4,450 bytes to each map page. The CSS limits are the 2026-12-18 build's sizes plus about 500 bytes, rounded up to the next 100: the save invitation and the Your progress dialog brought the CSS to 19,946 bytes on the home page, 19,295 on about and the index pages and 19,467 on the map pages, over the earlier 19,900, 19,200 and 19,400. Compared with UI SDK 0.1.0-beta.24, beta.25 moves shared modules into the startup chunk and adds 6,846 to 8,966 gzip bytes on desktop. Phone map pages also fetch the drawer driver immediately on mount. Including that dynamic import and its static dependencies brings the phone sheet to 19,162 bytes and total phone growth to 9,917 to 10,346 bytes. The Russian catalogue adds 16,810 bytes. WebMCP adds 20,605 bytes on map pages and 20,853 elsewhere because the map already imports some of its dependencies.

The prerender links the route styles and preloads its modules and first data files. Item and bestiary entries share a region frame, so hydration starts the matching dialog chunk and its data once the address identifies the entry type. The route waits for the map module while TanStack shows `RegionPending` during navigation. Direct visits keep the prerendered map header (`RegionShell`) or entry visible during that wait. Its picker label is seeded with the page, so it does not wait for the strings file. Modules and data are preloaded at low priority, behind the styles and font.

Measured on 2026-12-09 with `rollup-plugin-visualizer` 7.3.0. Run `ATLAS_BUNDLE_REPORT=1 pnpm run build` to write `reference/bundle/stats.yml`. The table sums module sizes in bytes, using the last `node_modules/` path segment to identify the package. The static graph includes the entry and all of its static JavaScript imports. The visualizer reports rendered module sizes before final minification and compresses each module separately.

| Package or source | Entry rendered | Entry gzip | Static graph rendered | Static graph gzip |
| --- | ---: | ---: | ---: | ---: |
| `react-dom` | 529,901 | 99,370 | 536,697 | 101,392 |
| `effect` | 0 | 0 | 415,265 | 121,741 |
| `@tanstack/router-core` | 204 | 160 | 114,714 | 31,695 |
| `i18next` | 0 | 0 | 87,663 | 21,632 |
| `@ui-sdk/core` | 0 | 0 | 66,204 | 23,650 |
| `cn` | 0 | 0 | 44,129 | 13,783 |
| `src/` | 10,682 | 4,451 | 39,223 | 14,217 |
| `@tanstack/react-router` | 18,411 | 7,361 | 37,682 | 14,325 |
| `@ui-sdk/react` | 0 | 0 | 23,855 | 7,609 |
| `react` | 0 | 0 | 17,902 | 5,452 |
| `react-i18next` | 227 | 178 | 11,057 | 4,549 |
| `@tanstack/history` | 0 | 0 | 10,022 | 2,712 |
| `scheduler` | 0 | 0 | 9,284 | 2,453 |
| `@tanstack/store` | 8,527 | 2,546 | 8,527 | 2,546 |
| `use-sync-external-store` | 0 | 0 | 4,787 | 1,897 |
| `@effect/atom-react` | 0 | 0 | 3,794 | 1,439 |
| `i18next-resources-to-backend` | 1,512 | 634 | 1,512 | 634 |
| `@tanstack/react-store` | 0 | 0 | 737 | 379 |
| Vite and Rolldown helpers | 1,913 | 944 | 6,576 | 2,804 |
| **Total** | **571,377** | **115,644** | **1,439,630** | **374,909** |

Keep Rolldown's automatic splitting and Vite's default 500 kB per-chunk warning limit. Vite reports the minified entry at 221.19 kB (70.50 kB gzip) and the largest emitted JavaScript file, `gameUi`, at 359.37 kB (124.62 kB gzip). The seven files in the static entry graph total 613.65 kB of emitted JavaScript. The normal build emits no chunk-size warning.

`ShortcutsProvider` is rendered by the lazy region route, so `@tanstack/hotkeys` is not in this graph. The package is in the lazy `SearchBox` chunk (79,367 rendered bytes), which the region page and the design page share. `@tanstack/react-hotkeys` and `@effect/platform-browser` left with it. The home page does not load that chunk.

`GameSymbol`, used by the map controls, imports `cn`, so the package stays in this graph by choice (measured on 2026-12-09: about 22 kB of the 613.65 kB; without it, 586.65 kB plus the hand-written class logic it needs). The package's `cn build` mode fits the tables to this project's classes and could shrink it later, at the cost of a generated tables file and a staleness check.

OpenLayers has 156 modules in the lazy `Region` chunk and 24 in `SearchBox`. The entry and its static imports contain zero OpenLayers modules. The UI SDK agent bridge in `src/agent.ts` is in a separate dynamic `agent` chunk at 57.91 kB (20.50 kB gzip). The entry calls the dynamic import after its render call.

## React Compiler, Rust port

- Enable it with `react({ compiler: true })` in `@vitejs/plugin-react`. The plugin loads `oxc-transform-react`, which runs the compiler, removes TypeScript syntax, transforms JSX and adds Fast Refresh in one native pass. Babel is not in the pipeline.
- It is experimental. The plugin README, the OXC documentation and the package README all say so, and the package README says to review generated output before production use. React's own documentation still recommends the Babel path for Vite and does not mention the Rust port.
- Origin: the React team merged a Rust port into `facebook/react` on 2026-06-09 (PR #36173), described there as experimental and work in progress. OXC vendors and maintains its own copy as the `oxc_react_compiler` crate. The npm package first appeared on 2026-08-04 and the plugin option on 2026-08-19 (6.1.0).
- Pin `oxc-transform-react` to exactly 0.156.0. The plugin's peer range is `>=0.152.0 <0.157.0`, and an install of the current latest, 0.158.0, failed under npm 10.8.1. Under pnpm 12.26.0 it fails the same way only because `strictPeerDependencies` is on (see Package manager). Later versions have open compiler regressions (oxc issues #30982 from 0.157, #30702 from 0.159). Upgrade the plugin and the compiler together and rerun the checks below. Still so on 2026-12-17: `@vitejs/plugin-react` 6.3.1 is the latest release and keeps that range, so `oxc-transform-react` 0.163.0 was not taken.
- Fallback: `babel({ presets: [reactCompilerPreset()] })` with `@rolldown/plugin-babel` and `babel-plugin-react-compiler` 1.0.0, the stable compiler. It is a change to the Vite config only.
- Measured on 300 generated components (Windows, Node 26.14.0, best of three warm builds):

  | Build | Time | Minified | Gzipped |
  |---|---|---|---|
  | No compiler | 59 ms | 282 KB | 9.4 KB |
  | Rust compiler | 141 ms | 475 KB | 16.1 KB |
  | Babel compiler | 2271 ms | 475 KB | 16.1 KB |

  The Rust and Babel builds were the same size, and their unminified output for one hand-written component was identical. Compiled component code was 68% larger before compression. The generated components are repetitive, so the gzipped figures are not a forecast for the app.
- Checked at runtime in jsdom with the compiled bundle: a `react-i18next` component re-rendered after `changeLanguage`, an `@effect/atom-react` `useAtomValue` component after a registry write, and TanStack Router `useParams` and `useSearch` components after navigation. Results matched the uncompiled and Babel-compiled bundles.
- Checked in dev mode: the served module had the memo cache, Fast Refresh registration and a source map.
- The Rust and Babel compilers skipped the same four of ten deliberately wrong components and compiled the same six. Both honour `"use no memo"`.
- Vitest runs components uncompiled in the `node` environment, because the plugin skips server-consumer environments (plugin issue #1535, open). In Browser Mode the component under test was the compiled one. Component tests run there; see Testing.
- Components that call a library the compiler knows it cannot memoize safely are skipped and reported. `useVirtualizer` from TanStack Virtual is one, in both compilers.
- Compiled components run in Chromium in Vitest Browser Mode. Other browsers and source-map accuracy remain unverified.

## Effect 4

- Effect 4 is stable (4.0.0 on 2026-10-01). Platform, CLI, RPC and workers are now inside the `effect` package. Do not install the v3-era `@effect/cli`, `@effect/rpc`, `@effect/platform` or `@effect/schema`.
- `effect` and every `@effect/*` package must be on the same version. Pin exact versions: `effect/cli`, `effect/rpc`, `effect/workers` and `effect/reactivity` are tagged unstable and may change in minor releases.
- Used for:
  - one schema layer for manifests, URL state and save snapshots, with branded IDs and units, tagged unions and JSON Schema export;
  - the extractor, with `effect/cli` and `@effect/platform-node`;
  - save synchronization as a stream (debounce, cancel stale decodes, retry partial reads);
  - the save decoder worker, with `effect/rpc` over `@effect/platform-browser`.
- Kept out of React components, the map render loop and inner binary-parsing loops. Parsers are plain synchronous functions wrapped at file or batch level.
- Not provided by Effect: a File System Access wrapper for the save folder, LZ4, and translations.
- `effect/ui` is experimental and is not used.
- Measured with Vite, minified and gzipped, React excluded: Effect core 12.5 KB, Schema 31.4 KB, a save service using Schema, Stream, Layer and a runtime 46.8 KB.
- Tooling: `@effect/tsgo` is the Effect language service for TypeScript 7. `@effect/vitest` requires Vitest 5.
- Type check: `effect-tsgo tsc -p tsconfig.json` runs the TypeScript 7.0.2 compiler with the Effect diagnostics added. Checked on a file with two planted mistakes: it reported the type error and an unused Effect value (`floatingEffect`), and exited with code 1. Plain `tsc` reported only the type error. The same probe gave the same result after the updates to `@effect/tsgo` 0.76.2 on 2026-12-12 and 0.78.0 on 2026-12-17. `@effect/tsgo` 0.78.0 was published 2026-12-13 and its README lists TypeScript 7.0.2 and `oxlint-tsgolint` 7.0.2009 as supported. Configure it with `effect-tsgo setup`. Effect's unstable APIs are allowed only through `allowedUnstableApis` in the plugin entry of `tsconfig.json`: `effect/reactivity`, `@effect/atom-react`, `effect/cli`, `@effect/platform-node/NodeRuntime`, `@effect/platform-node/NodeServices`, `@effect/platform-browser/BrowserKeyValueStore#layerLocalStorage`, and for the save decoder worker (Task 7) `effect/rpc`, `effect/workers/Transferable#Uint8Array`, `@effect/platform-browser/BrowserWorker#layer`, `@effect/platform-browser/BrowserWorkerRunner#layer` and `@effect/platform-browser/BrowserRuntime#runMain`; any other unstable API fails the type check.
- Lint stays on stock `oxlint --type-aware`. The Effect-patched oxlint in `@effect/tsgo` 0.78.0 supports oxlint 1.96.0 and 1.97.0 (its README), not this project's 1.98.0; it has not been tried here.
- Agent guidance: the official `effect-ts` skill is in `.claude/skills/effect-ts`. Once `effect` is installed, add its pointer to `node_modules/effect/AGENTS.md` in the repository's `AGENTS.md`.
- Worker RPC, checked 2026-12-10 in Chromium through Vitest Browser Mode (`tests/saves/decoder-worker.browser.test.ts`): the save decoder round trip, typed errors, a transferred (detached) buffer, one decode at a time, and a worker that fails to load becoming a defect. `vite build` emits the module worker as its own chunk (Vite's default `iife` format, 59 KB gzipped). The pool in `RpcClient.layerProtocolWorker` respawns a failed worker every second under the same id and never terminates a Worker, so `src/saves/decoder-client.ts` caps the spawns and terminates the Worker itself.
- Built app: `e2e/save-sync.spec.ts` imports a save through the worker in the built app under `vite preview`, in Chromium only (the Playwright config has one project). Not verified: the worker RPC in Firefox and WebKit.

## i18next

- Atlas UI strings use i18next's native JSON format: `{{name}}` parameters and one key per plural form (`_one`, `_few`, and so on). ICU was considered and is not required.
- Locales load on demand through `i18next-resources-to-backend`. `changeLanguage` switches without a page reload; checked in jsdom.
- Game text extracted from the game files stays outside i18next, as plain per-locale JSON keyed by string ID.
- `i18next-cli` generates the types and runs the checks, with no ESLint. Required in CI:
  - `i18next-cli types --ci` fails when generated types are stale;
  - `i18next-cli status` and `i18next-cli status --unused` fail on missing, empty and unused keys;
  - `i18next-cli lint` with `lint.checkTranslationPlaceholders: "error"`, because placeholder mismatches are warnings by default.
- Measured on 18 locales of 200 messages: 21.0 KB first load and about 5.5 KB per locale, gzipped, React excluded. Arabic produced all six plural forms.
- Known gaps:
  - a parameter passed to a message that takes none is not a type error;
  - a plural form a locale never uses is not reported;
  - `i18next-cli sync` rewrites files and added empty `_one` keys to Japanese, Korean and Chinese in the prototype, so do not run it unreviewed.
- `i18next-cli` was first published in September 2025 and had 69 releases in the 90 days before this decision. Pin it.
- Not verified: a real browser, `<Trans>` rich text, date and number arguments, real translations.
- Checked on 2026-12-10 for Russian (`2026-12-10-locales.md`, section 4): `_one`, `_few`, `_many` and `_other` resolve as `Intl.PluralRules` does; `i18next-cli status` fails on a Russian file without `_few` and `_many`; a bundle added with `addResourceBundle` before the locale's catalogue has loaded stops `i18next-resources-to-backend` from loading it, so load first, then add.

Rejected after prototypes:

| Library | Reason |
|---|---|
| use-intl 4.15.2 | Strictest typing and native ICU, but typed arguments outside Next.js rely on an undocumented route and it has no catalog validator of its own |
| Paraglide 3.5.0 | Bundles every locale into each message by default (84.1 KB); its one-locale mode emits a separate app build per locale and reloads the page to switch |
| Lingui 6.12.0 | `tsc` accepts a string plural count and a missing parameter; its linter needs the `eslint` package |
| react-intl 12.2.3 | Parameters are not type-checked |
| intlayer, wuchale, Tolgee, gt-react, `messageformat` | Library-specific format or a compile error at 200 messages; pre-1.0; platform-bound validation; account-bound default workflow; formatter only |

## Loading and storing data

The atlas has no server and no writes to a server. Everything it loads is a static file that never changes within a build, and everything it stores stays in the browser.

What loads what:

| Data | Loaded by |
|---|---|
| Map tiles and floor images | The map uses `fetch` and `createImageBitmap` for tiles and WebGL plans. Tile fallback, idle preloads and canvas plans use `<img>`. [Rendering measurements](performance.md#tiles) |
| Atlas UI translations | i18next, through a dynamic `import()` per locale |
| Region manifests, pins, quest index, game strings per locale | One Effect service that calls `fetch` and decodes with the schemas in `src/data/schema.ts` |

- React reads that service through `@effect/atom-react`: an `Atom.family` keyed by region or locale, read with `useAtomValue`. This settles how React reads Effect services.
- Checked in jsdom, with and without React Compiler: two components reading the same manifest caused one request; a remount inside the idle time caused none; a manifest with a wrong field type surfaced as a `SchemaError`; an HTTP 404 surfaced as a typed error after the configured single retry.
- Use plain `fetch` in the service, not `effect/http`. The prototype above used `HttpClient` and it works, but it adds 11.6 KB gzipped for GET requests of same-origin JSON, and the module is tagged unstable. The service is the only caller, so switching later changes one file.
- The plain-`fetch` form was then checked in Browser Mode, headless Chromium, as three passing tests: a service defined with `Context.Service` and provided with `Layer.succeed`, read through `Atom.runtime(layer)`, `runtime.atom(effect)`, `Atom.family` and `Atom.setIdleTTL("5 minutes")`. Two components reading one region caused one request. A wrong field type surfaced as the service's own decode error after one request. An HTTP 404 surfaced as its request error after two requests, with `Effect.retry({ times: 1, schedule: Schedule.spaced("300 millis") })` placed before the decode step. Inside an effect the service is read with `yield* AtlasData`; the class has no `asEffect` method.
- Manifest decode stays plain on the main thread, with no Web Worker and no yielding between decode steps (measured 2026-12-11, `docs/perf-survey-2026-12-11.md` step 8): the largest manifests decode in 10 to 20 ms, yielding left the longest block of opening Items at 90 ms either way, and a worker's `structuredClone` of the result costs about what the decode does. Regional `herbs.json` and `gwent.json` load when state needs them or at idle once the map exists (`useDeferredDataAtom`).
- No TanStack Query. It adds 8.0 KB gzipped on top of the atoms the app already carries, and its strengths (mutations, invalidation, refetching) have nothing to do here.
- TanStack Router's loader cache is not the data cache. It is bound to routes, and game strings follow the locale, not the route.
- Caching is the browser's HTTP cache. Give manifests and tiles content-hashed names and serve them with `Cache-Control: public, max-age=31536000, immutable` from a `_headers` file. Keep one small unhashed entry manifest that points at them. Cloudflare's default for static assets is `public, max-age=0, must-revalidate` with an ETag, and `_headers` allows up to 100 rules.
- Localisation keys in the game's text tables are looked up by hash: start at 0 and, for each UTF-8 byte of the key, `h = h × 31 + byte`, modulo 2^32. The hash is the same in every language table. Checked on 21 keys. The table layout is in the [data sources](data-sources.md) document, under Text tables and Pin resources.

What is stored where:

| Data | Where | How |
|---|---|---|
| Region, camera, layer, selection, floor, quest | URL | TanStack Router search params |
| Locale, last view per region, 3D mode (`atlas.scene`), filters, revealed spoilers | `localStorage` | `preference` (`src/state/preferences.ts`) over `BrowserKeyValueStore.layerLocalStorage`, one schema per key. It reads as `Atom.kvs` does but writes only a change, never a default it read (2026-12-18) |
| Save-folder handle | IndexedDB | `idb-keyval`, wrapped in the save-folder service |
| Decoded save progress | Memory | An atom fed by the save-sync stream |
| Manifests, game strings, search index | Memory | Atoms; refetching is served by the HTTP cache |

- Checked for `Atom.kvs`: the value was written to `localStorage`, a fresh registry read it back, and a stored value that failed the schema fell back to the default. It added 3.9 KB gzipped.
- A directory handle can only be kept in IndexedDB. Effect's `KeyValueStore` stores strings and bytes, so it cannot hold one. Three ways were checked with a non-JSON value under `fake-indexeddb`: `idb-keyval` (0.4 KB gzipped), a 15-line raw wrapper, and Effect's typed IndexedDB tables (5.8 KB, with migrations). All round-tripped. `idb-keyval` is chosen: first published 2016, no dependencies, five releases in the last year.
- After a reload the stored handle needs `queryPermission` and, on a user gesture, `requestPermission`. Chrome 122 and later can offer "Allow on every visit". `showDirectoryPicker` exists in Chrome and Edge from version 86 and not in Firefox or Safari, and `FileSystemObserver` is experimental and non-standard.
- Rejected for storage: Dexie 4.4.7 (35 KB gzipped for one record), `idb` 8.0.4 (more API than one key needs), localForage (no release since 2021).
- Checked in headless Chromium 159: a real `FileSystemDirectoryHandle` from the origin private file system went through `idb-keyval`, came back as the same entry, and still listed and read its file.
- Not verified: a handle granted through the folder picker and its permission prompt after a reload, `Atom.kvs` updates across tabs, preloading atoms from router loaders, and Suspense-based reads.

## Testing

One runner, Vitest, plus Playwright Test for whole-app journeys. No jsdom, no happy-dom and no Testing Library.

| Project | Runs in | Covers |
|---|---|---|
| `unit` | Node, with `@effect/vitest` | Extractor, binary parsers, schemas, search, save decoder, sync logic |
| `browser` | Vitest Browser Mode, headless Chromium through the Playwright provider | Every React component, the OpenLayers map, routing, IndexedDB and folder handles |
| `timing` | The same, one file at a time after the rest | Main-thread and frame budgets that miss on a loaded machine |
| Playwright Test | Chromium against `vite preview` and the deployed site | Journeys that reload or leave the page, the performance benchmark, the release smoke test |
| `pnpm test:changed` | Vitest files affected by changes since `main` | Local iteration (`docs/performance.md`, Changed tests) |

How the run is split, and why each setting is safe, is in `docs/performance.md`, Test speed.

- A simulated DOM cannot test this app. Under jsdom the OpenLayers test failed with `ResizeObserver is not defined`, and the folder-handle test failed because `navigator.storage` does not exist.
- Checked in Browser Mode, each as a passing test:
  - a component compiled by React Compiler, driven by a real click;
  - an OpenLayers map in a custom metre projection drawing a pin to a canvas, with the pin found by pixel and its colour read back;
  - a real directory handle stored in IndexedDB and reused;
  - TanStack Router on the real URL, with a link click and browser Back;
  - a screenshot comparison with `toMatchScreenshot`.
- It was faster than jsdom here. 40 test files with 120 component tests took 2.6 s in Browser Mode and 4.6 to 5.5 s in jsdom, wall time, three runs each. jsdom spent most of its time creating an environment per file.
- Write component tests with `render` from `vitest-browser-react`, locators from `vitest/browser` (`page.getByRole`), and `await expect.element(...)`.
- Text matching is by the whole text. Measured on Vitest 5.1.2 with an element containing `abc def`: `toHaveTextContent("abc def")` and `getByText("abc def")` passed, while `toHaveTextContent("abc")`, `toHaveTextContent(/abc/)` and `getByText("abc")` all failed. Give matchers and locators the full text, and for a partial match use `await expect.poll(() => locator.element().textContent).toContain(...)`. Why a regular expression fails was not investigated.
- Playwright Test is still needed. Vitest's documentation says Browser Mode "does not completely replace standalone end-to-end test runners". A test runs inside the page it is testing, so a reload should end the test; this was not tried. Tasks 4 and 8 need reloads, deep links, a production build and frame timing.
- Limits to plan around:
  - the native folder picker cannot be automated. Tests use a handle from the origin private file system; the picker path is checked by hand on the deployed site;
  - `alert` and `confirm` are not available, and ES module exports cannot be reassigned, so mocks use `vi.mock` with `{ spy: true }`;
  - screenshot references are per browser and operating system (the file was named `connect-button-chromium-win32.png`), and the first run without a reference fails by design. The plan uses no screenshot assertions.
- CI needs `playwright install chromium`.
- Rejected:
  - jsdom or happy-dom with Testing Library: cannot run the map or the folder APIs, and was slower in the measurement above;
  - Playwright component testing: the `@playwright/experimental-ct-*` packages were discontinued (last release 1.62.1 on 2026-07-30). The current approach serves a gallery page of stories and drives it from Node, so a test cannot pass props or objects to a component directly. Not prototyped;
  - Cypress 16.5.0: a second runner with 38 dependencies and no gain over the two above. Not prototyped.
- The first Browser Mode run after a test starts importing a new dependency can fail. Reproduced on 2026-12-07: with an existing Vite cache, a test that newly imported `ol/source/Cluster` failed with `Failed to fetch dynamically imported module` after Vite logged `optimized dependencies changed. reloading`. The rerun passed. With the cache deleted, as in CI, six test files with different imports passed on the first run. An earlier `Cannot read properties of null (reading 'useContext')` failure had the same trigger. Rerun once after adding an import; if it shows up in CI, list the dependencies in `optimizeDeps.include`.
- Checked in Browser Mode for the map, each as a passing test:
  - a tile grid in a metre projection with its origin at the top-left corner and uneven zoom steps (16, 4 and 2 metres per pixel). Tile coordinates are `[z, x, y]` with `y` growing downwards from the origin. Returning `undefined` from `tileUrlFunction` skips a tile, and only tiles inside the grid's extent were requested;
  - `ol/source/Cluster` at a distance of 40 pixels over a vector source, with `geometryFunction` returning `null` for a filtered-out feature and `refresh()` after the filter changes. A cluster's members are in its `features` property, and `view.fit` on their bounding extent separated them;
  - a component compiled by React Compiler that creates the map in an effect, with `new View({ projection, extent, minResolution, maxResolution, constrainOnlyCenter: true, showFullExtent: true })` and no resolution list. `view.fit(extent, { size: map.getSize() })` must run after the map has its target: before that, the fit used a 100-pixel default size and gave the wrong resolution. `moveend` reported the camera;
  - two tile layers with different resolution lists, switched with `setVisible` ten times. The view's centre and resolution were untouched;
  - React 19's `<Context value={…}>` and `use(Context)` handing the map to child components;
  - the view clamps what it is given: with the options above, a centre far outside the extent was moved to the extent's edge, a resolution above `maxResolution` or below `minResolution` was set to that limit, and `moveend` reported the clamped values. A fit that would need a finer resolution than `minResolution` stops at `minResolution`;
  - the layer option `extent` limited both drawing and tile requests to that extent;
  - a test can answer every tile request without a server by spying on the `src` setter of `HTMLImageElement.prototype` with `vi.spyOn(HTMLImageElement.prototype, "src", "set")` and assigning a 1 × 1 data-URL image through the original setter. The map then fires `rendercomplete`, and the recorded values are the tile URLs.
- `ol/tilegrid/TileGrid`, `ol/proj` and `ol/View` import and work in the Node `unit` project, so grid and camera arithmetic is tested there. A `View` built without `maxResolution` limits the resolution to the projection extent's larger side divided by 256.
- Not verified: `@effect/vitest` inside Browser Mode, Firefox and WebKit instances for the browsers without a folder picker, running Browser Mode on a Linux CI image, and whether screenshot comparison is stable enough for the game-menu likeness checks.

## Search

Re-evaluated on 2026-12-07 against the installed game's text, decoded from `content/content0/*.w3strings` for all 18 locales.

- Test corpus: about 13,800 short strings per locale (names and titles, 3 to 60 characters). This is larger and noisier than the atlas corpus will be, because it includes item names and descriptions.
- Test queries: 97 known place and pin names per locale, typed nine ways: full name, first half, lower case, upper case, without diacritics, two adjacent letters swapped, one letter replaced, last word only, and words reversed. A query passes when the place is in the first ten results. About 11,000 queries per configuration.
- Text normalisation decides the result, and no library does enough of it by default. The atlas owns about 20 lines that every option below needs:
  - fold with NFKD, remove combining marks except the Japanese voicing marks, lower-case, and map `ł ø đ ß ı æ œ ґ`;
  - split on anything that is not a letter, digit or mark, and index Chinese, Japanese and Korean words one character at a time.
- The game stores Arabic as pre-shaped presentation forms (99.5% of Arabic strings). A keyboard produces base letters, so without compatibility normalisation an Arabic query finds nothing: MiniSearch with defaults passed 5% of Arabic full-name queries, and 100% with the normalisation above.

Share of queries passed, all locales:

| Configuration | Full name | First half | No diacritics | Swap | Replace | Last word | Reversed | Query p95 | Gzip |
|---|---|---|---|---|---|---|---|---|---|
| MiniSearch, chosen settings | 100% | 96% | 100% | 90% | 96% | 98% | 100% | 1.4 ms | 6.7 KB |
| MiniSearch, defaults with prefix and fuzzy | 95% | 88% | 68% | 73% | 93% | 69% | 93% | 2.3 ms | 6.7 KB |
| No library, linear scan of about 50 lines | 100% | 98% | 100% | 96% | 96% | 92% | 100% | 3.5 ms | about 1 KB |
| uFuzzy, Unicode settings and folded text | 99% | 86% | 99% | 93% | 91% | 92% | 98% | 15 ms | 4.7 KB |
| Orama, custom tokenizer | 98% | 88% | 95% | 1% | 67% | 89% | 96% | 6.7 ms | 23.8 KB |
| FlexSearch, `full` tokenizer and custom encoder | 99% | 89% | 99% | 2% | 2% | 85% | 100% | 0.6 ms | 19.1 KB |
| fuzzysort | 99% | 97% | 66% | 2% | 2% | 96% | 99% | 0.7 ms | 8.9 KB |
| match-sorter | 94% | 88% | 93% | 0% | 0% | 78% | 0% | 19 ms | 3.9 KB |
| Fuse.js, defaults | 96% | 92% | 77% | 93% | 94% | 78% | 36% | 113 ms | 10.4 KB |

- Chosen MiniSearch settings: the tokenizer and fold above as `tokenize` and `processTerm`; search with `prefix: true`, `combineWith: "AND"`, `fuzzy` as a function (off under 4 characters, 1 edit under 6, otherwise 2) used only for a query that finds nothing without it, `weights: { fuzzy: 0.2, prefix: 0.6 }`, and `boostDocument` favouring shorter names. MiniSearch counts a swap as two edits, which is why fuzzy allows 2.
- Build the index in the browser from the locale's strings. It took 56 ms for 13,800 strings. A serialized index was larger than the strings it was built from (257 to 313 KB against 191 to 245 KB gzipped) and does not contain the display text, so do not ship one.
- Search can run on the main thread at this size.
- MiniSearch: first published 2018, no dependencies, written in TypeScript, 7.2 million weekly downloads. No release since 2025-09-16; the maintainer was still answering issues in autumn 2026.
- The no-library scan is the fallback. It matched or beat MiniSearch on every query type except last word, and it is the smallest option. It was not chosen because the atlas would own the ranking and typo code, and search will grow to several weighted fields (name, category, region, quest objective).
- Rejected:
  - Orama 3.1.18: rejects Polish and Korean as unsupported languages, its Chinese and Japanese tokenizers are marked experimental, one typo-tolerance setting applies to the whole query, two releases in twelve months, and it is the largest.
  - FlexSearch 0.8.212 and fuzzysort 4.0.2: no typo tolerance. fuzzysort also failed without-diacritics queries outside Latin.
  - uFuzzy 1.0.19: no typo tolerance for Korean, and single queries took up to 623 ms.
  - Fuse.js 7.5.0: actively maintained, but 35 ms median per query, and it ranked `Supercharged Glyphs` first for `Perch`. Only its default configuration completed the full run.
  - match-sorter 8.3.2: no typo tolerance and no word reordering.
  - Pagefind 1.6.0: builds chunked index files with a native binary for site search. Its documentation states no typo tolerance and lists no stemming or segmentation for Czech, Ukrainian or Korean. Not prototyped.
  - lunr, elasticlunr, js-search, fzf, quick-score: no release in over three years.
- Not verified: Arabic letters that differ between keyboards and the game text (the game uses Farsi yeh U+06CC where an Arabic keyboard types U+064A), Korean typed through an input method that composes syllables, search over quest objective text, and results on the final atlas corpus.

## Keyboard shortcuts

The owner chose TanStack Hotkeys on 2026-12-08. A throwaway prototype with React 19.3.1, React Compiler, TypeScript 7.0.2, Vitest 5.1.2 Browser Mode, oxlint 1.97.0 and OpenLayers 10.11.0 passed 63 browser tests, the type check (also with `skipLibCheck: false`) and lint with no suppression. Everything below was run in that prototype unless it says "read in the source".

- Peers are `react` and `react-dom` 18 or newer. The core has no runtime dependencies. MIT licence.
- A shortcut is a typed string: `"Mod+K"`, `"?"`, `"["`, `"L"`. TypeScript rejects `"Ctrl+K"`, `"Shift+/"`, lower-case letters and misspellings. The atlas uses chord strings. As of React Hotkeys 0.37.0 (still so in 1.0.0), chord objects also require a known `key` or `code`.
- `Mod` is Cmd on macOS and Control elsewhere.
- One registry, `as const satisfies ReadonlyArray<{ id; hotkey: HotkeyChord }>`, drives both `useHotkeys` and the list of shortcuts shown to the user. The library's `defineAppHotkeys`, which adds user rebinding, is not used.
- The hook keeps the latest callback without registering again, survives StrictMode, needs no provider and needs no `useCallback`. Components that use it are compiled by React Compiler.
- Defaults: a match calls `preventDefault` and `stopPropagation`, and a key that matches nothing is left alone. Single keys and Shift or Alt combinations do not fire in text inputs, textareas, selects, `role="textbox"`, `role="searchbox"` and contenteditable. Ctrl and Meta chords and `Escape` still fire there.
- Matching uses `event.key`. For a letter typed on a non-Latin layout it falls back to `event.code`, so a Russian `д` on the L key fires `L`. A symbol shortcut follows the character typed, so `/` on a German layout is Shift+7. Layouts were simulated with dispatched events, not real keyboards.
- A global `Escape` does not fire while a modal `<dialog>`, a popover, or an ARIA dialog or menu around the focus is open; the dialog closes by itself. An `Escape` targeted at the dialog element fires and, because of `preventDefault`, keeps the dialog open. Never target the dialog.
- OpenLayers keeps its arrow, `+` and `-` keys. A global shortcut on a key OpenLayers handles fires as well, after the map has moved, unless it sets `ignoreDefaultPrevented: true`. The atlas registers none of those keys.
- WCAG 2.1.4 (character key shortcuts): `<HotkeysProvider suspendCharacterKeys>` turns off the shortcuts made only of character keys and keeps modifier chords, `Escape` and shortcuts targeted at an element. A preference drives it.
- `useFormatForDisplay` gives `Ctrl+K` or `⌘ K`. `useFormatForAria` gives the value for `aria-keyshortcuts`, and returns `undefined` while the shortcut is not registered.
- Two registrations of the same key both fire, and the only signal is a warning in development. Mount the registry once and test for one registration per id.
- In tests, send `?` with `userEvent.keyboard("?")`; `{Shift>}/{/Shift}` sends `/`. Vitest inserts a non-US character as text with no `keydown`. Force the platform with `HotkeysProvider defaultOptions={{ platform }}`, and call `HotkeyManager.resetInstance()` and `KeyStateTracker.resetInstance()` after each test.
- With `exactOptionalPropertyTypes`, `enabled: boolean | undefined` is a type error.
- Cost: 12.0 KB gzipped for one `useHotkey`, and 15.0 KB for a provider, a nine-key registry and the formatters, measured against a bare React app and not the atlas.
- Risk: the library was beta at the decision, published about 50 versions in the 60 days before it, and shipped no breaking-change policy. Between 0.29.0 and 0.35.0 the signature of `useHotkey` was rewritten. 1.0.0 (2026-12-16) declares the public API stable and semver from then on. Its breaking change since 0.49.0, `getHotkeyManager().suspendCharacterKeys()` becoming `setSuspendCharacterKeys(suspended)` (0.50.0), does not touch the atlas, which passes the provider's `suspendCharacterKeys` prop; hints now wait 250 ms, and the atlas shows none. Pin the exact version and rerun the shortcut tests on every upgrade.
- `@tanstack/react-hotkeys-devtools` 0.14.36 is not used. It brings Solid and 31 packages, and `useHotkeyRegistrations()` gives the same data.
- Both packages ship agent skills (`skills/react-hotkeys/SKILL.md`, `skills/hotkeys-core/`).
- Not verified: macOS, Linux, Firefox, Safari, real non-US keyboards, IME composition (read in the source), a rebinding round trip, and the size inside the atlas.

## oxlint and oxfmt

- `react/jsx-no-literals` is built into oxlint. It runs with `noStrings` and `ignoreProps`, so it reports text written directly as a JSX child, either as plain text or as a lone string or template literal in braces, and no attribute. Probed on oxlint 1.97.0: it misses a literal inside an expression (`{open ? "Yes" : t("no")}`, `{count + " items"}`) and a literal in parentheses (`{("Yes")}`). The project's own rule covers those (see the `jsPlugins` item below).
- `oxlint --type-aware` with `oxlint-tsgolint` worked on TypeScript 7.
- oxlint has the React Compiler's checks built in, driven by the same Rust compiler. Enable `react/rules-of-hooks`, `react/exhaustive-deps`, `react/purity`, `react/refs`, `react/immutability`, `react/set-state-in-render`, `react/set-state-in-effect`, `react/static-components`, `react/preserve-manual-memoization`, `react/memo-dependencies`, `react/no-deriving-state-in-effects` and `react/incompatible-library` as errors. They caught nine of ten planted mistakes. The miss was `pins.push(...)` on a prop array, which neither compiler detects either. These rules are reported to be slow on very large components (oxc issue #30737, open).
- ESLint plugins are not used: oxlint can load them through `jsPlugins`, but installing one pulls in the `eslint` package. The project's own plugin, `tools/lint/atlas-plugin.ts`, is loaded through `jsPlugins` and needs no other package. Its rule `atlas/no-literal-user-text` covers what `react/jsx-no-literals` leaves:
  - children: literal text inside an expression in braces, through `?:`, `&&`, `||`, `??`, `+`, template literals, `as`, `satisfies` and `!`, and a literal in parentheses. A literal alone in the braces is left to `react/jsx-no-literals`, so it is reported once;
  - attributes: the ones that are shown or announced (`aria-label`, `aria-description`, `aria-placeholder`, `aria-roledescription`, `aria-valuetext`, `alt`, `title`, `placeholder`, `label`, and `value` on an `input` whose `type` is `submit`, `button` or `reset`), bare or in braces. `alt=""` marks a decorative image and passes.
- JS plugins are alpha in oxlint, so on every oxlint upgrade the rule's tests (`tests/tools/atlas-plugin.test.ts`) are rerun and `pnpm run lint` is checked to still report a planted literal through the plugin.
- `import/extensions` runs with `always`, `ignorePackages` and `checkTypeImports`, so a relative `import type` needs its extension too; without `checkTypeImports`, oxlint 1.97.0 skips `import type` declarations (probed in a scratch file).
- oxfmt formats JSON catalogs. It cannot sort JSON keys. It is still pre-1.0.

## Tailwind CSS and shadcn

- The product specification names shadcn's UI SDK base with pointer cursors. The `shadcn` CLI 4.24.1 (published 2026-12-04) lists `ui-sdk` among its `--base` values, next to `base`, `radix` and `aria`, and has a `--pointer` flag. This was read from the CLI's own help.
- shadcn's Vite installation guide installs `tailwindcss` and `@tailwindcss/vite`, replaces the global stylesheet with `@import "tailwindcss";`, and needs an `@/*` path alias in `tsconfig.json` and `vite.config.ts`. `@tailwindcss/vite` 4.3.5 accepts Vite 8 in its peer range. Tailwind CSS 4.0.0 was published 2025-01-21 and 4.3.5 on 2026-11-06.
- Components are copied into the repository under `src/components/ui/`, so they are the project's own code afterwards. They are excluded from linting.
- Set up on 2026-12-08 (Plan 04, Task 1) with `pnpm dlx shadcn@4.24.1 init -t vite -b ui-sdk -p nova --pointer --no-rtl --no-monorepo -y`, then `pnpm dlx shadcn@4.24.1 add dialog input checkbox -y`. Both exited 0 without a question. `init` needs `-p <preset>` to run without prompts (found in the plan's scratch prototype; here, with `-p`, no prompt appeared). It wrote `components.json` (`"style": "ui-sdk-nova"`), `src/components/ui/button.tsx` and `src/lib/utils.ts` (one line, `export { cn } from "cn"`, which passes lint and the type check as written), and rewrote `src/index.css`.
- The UI SDK base is `@ui-sdk/react` with `@ui-sdk/core`, a beta from `vercel-labs/ui`, Apache-2.0. The packages, all pinned without a range:

  | Package | Version | What it is |
  |---|---|---|
  | `@ui-sdk/core`, `@ui-sdk/react` | 0.1.0-beta.25 | The UI SDK primitives the generated components wrap |
  | `class-variance-authority` | 0.7.1 | Variant classes in `button.tsx` |
  | `cn` | 0.5.2 | Class merging; `src/lib/utils.ts` re-exports it |
  | `lucide-react` | 1.93.0 | Icons of the generated components |
  | `shadcn` | 4.24.1 | Provides `shadcn/tailwind.css` |
  | `tw-animate-css` | 1.5.0 | Imported by the stylesheet |
  | `@fontsource-variable/sofia-sans-condensed` | 5.3.1 | The atlas family, OFL-1.1 |
  | `@fontsource/barlow-condensed` | 5.3.1 | The alternative family, on the components page only, OFL-1.1 |

  English and Russian use the Latin, Latin Extended and Cyrillic WOFF2 files. The other script families in `docs/ui.md` section 3.2 are candidates for future locales.

  The CLI also added `@fontsource-variable/geist`, which the fonts replace and which was removed. `lucide-react` 1.89.0 (published 2026-12-08) was younger than `minimumReleaseAge`, so 1.88.0, the version the CLI installed, was pinned; it was updated to 1.90.0 on 2026-12-12, which changes only icons the atlas does not use (`mountain`, `mountain-snow`, the camcorder icons; compared in the published `dist/esm/icons`), and to 1.93.0 on 2026-12-17, which only adds icons (none of the 26 the atlas imports changed, compared the same way). `@ui-sdk/core` ships agent skills, which pnpm reported as awaiting approval; pnpm's linking is denied with a `skills: false` entry, as the Package manager section rules, and the `ui-sdk` skill is copied instead (see Agent skills).
- The generated `Button` and `Dialog` work compiled by React Compiler in Browser Mode (`tests/ui/shadcn.browser.test.tsx`): a real click, Escape closing the dialog, and focus returning to the opener.
- `dialog.tsx` contains the literal word `Close`; `i18next-cli lint` honours the extract ignore list, so `i18next.config.ts` has `ignore: ["src/components/ui/**"]` under `extract`.
- The stylesheet is `src/index.css`, outlined in `docs/ui.md` section 2.3. A generated component's own utilities come later in the output than the stylesheet's own `@utility` classes, and `cn` does not know that the two conflict, so such a class passed as `className` over a generated one needs the important modifier, as `w3-type-header!` would over a generated `text-sm`. The atlas's button looks are `buttonVariants` variants in `src/components/ui/button.tsx`, so a call site passes layout only.

### Agent bridge

`@ui-sdk/react/agent` 0.1.0-beta.25 exposes named UI SDK controls through WebMCP. When the browser provides `document.modelContext.registerTool`, the app loads the bridge at idle and registers `snapshot`, `query` and `act`. Its registry includes controls already mounted at that point. The tests verify late registration, the WebMCP tools, and named controls and actions across the region, phone and dialog views.

Vitest Browser Mode loads `tests/setup/ui-sdk-strict.ts` to turn UI SDK accessibility diagnostics into test failures. Tests use the same React components and keyboard, focus and dialog behavior as the app.

## Sharp

- Used by the extractor to encode tiles and floor images as WebP and to build coarser tile levels.
- `sharp` 0.35.6: first published 2013, seven stable releases in the last twelve months, the latest on 2026-11-28. Three dependencies, Apache-2.0, Node 20.9 or newer. It ships libvips 8.18.8 and libwebp 1.6.0 as prebuilt binaries.
- Checked on Windows with Node 26.14.0, from raw RGBA pixels:
  - WebP at quality 90 kept alpha exactly at 0 and 255;
  - encoding the same pixels twice gave byte-identical files, at quality 90 and lossless;
  - lossless WebP returned every visible pixel and every alpha value unchanged. The colour under fully transparent pixels is kept only with `exact: true`, which the atlas does not need;
  - halving with the Lanczos kernel worked. The atlas does not use it: coarser tile levels are built with a 2 × 2 box average in the extractor's own code, which cannot produce seams between tiles (Plan 03, Departures);
  - `sharp(buffer).raw()` returned three channels for a fully opaque WebP; `sharp(buffer).ensureAlpha().raw().toBuffer({ resolveWithObject: true })` always returns RGBA;
  - at quality 90 a flat colour came back within 1 per channel, but pixels beside a colour edge or an alpha edge moved by up to 139 levels on a synthetic image with hard edges (chroma subsampling). Tests sample the middle of a flat area.
- Measured on Velen's tiles on 2026-12-08, quality 90 against the decoded source: 36.7 to 39.4 dB over a whole tile and 35.6 to 38.5 dB on 256-pixel crops at a road fork, a town and a coastline; about 325 kB per 1,024-pixel painted tile and 86 kB per 512-pixel minimap tile. Lossless is 3.6 times larger (1.19 MB and 0.29 MB). Every Velen, Skellige and Toussaint map and minimap tile is fully opaque.
- Since 2026-12-17 the map tiles are WebP at quality 80 and effort 6 (`TILE_QUALITY`, `TILE_EFFORT`) and item icons, bestiary art and the world backdrop stay at 90 (`ART_QUALITY`). The measurements are in docs/performance.md, Tiles.
- Alternatives looked up and not prototyped: `@napi-rs/image` 1.16.1 (2022), `jimp` 2.3.0 (2014, JavaScript only) and `@jsquash/webp` 1.5.0 (WebAssembly, no release since 2025-08).
- Not verified: output on Linux, and whether a different Sharp version produces the same bytes. The content hashes depend on it, so Sharp is upgraded deliberately.

## Fidelity check

- `pnpm run fidelity` (`tools/fidelity/run.ts`) compares the built app's pins and interface elements with reference renders of the game's originals by the method of `docs/ui.md` section 11. Playwright captures each box of `/design` with its own alpha at device pixel ratios 1, 2 and 3; Sharp decodes the captures and the references and draws the triptychs and contact sheets.
- `ssim.js` 5.0.1: MIT, no dependencies, ships its types, published 2026-12-05. It gave the SSIM numbers of the fidelity prototype, which are section 11's.
- SSIM options: `{ ssim: "gaussian", downsample: false, windowSize: Math.min(11, width, height), bitDepth: 8, k1: 0.01, k2: 0.03, rgb2grayVersion: "integer" }`, the mean (`mssim`) over the compared window with both images put over the background colour; 1 when the window is narrower than 3 px.
- The reference folder (`ATLAS_FIDELITY_REFERENCE`) is made outside the repository from the game and stays outside it, like everything the check writes (`reference/fidelity` by default, git-ignored). Without `ATLAS_GAME_ROOT` and `ATLAS_FIDELITY_REFERENCE` the check says it was skipped and exits 0, so CI never runs it; the metric code is tested in CI with synthetic images.
- `pixelmatch` is not used: section 11's rule counts premultiplied channel differences, alpha included, above a threshold, which `tools/fidelity/metrics.ts` does itself.

## Hosting

Cloudflare Workers Static Assets through Wrangler. `wrangler.json` sets `main` to `src/seo/worker.ts`, binds `ASSETS` to `dist/` and runs the script first for the entity types the build does not prebuild (by default `/items/*` and `/ru/items/*`; `workerRoutes` in `src/seo/site.ts` derives the list and `tools/validate-dist.ts` refuses a `wrangler.json` that differs). Without `run_worker_first` such a path would never reach the script: under 404-page handling an unmatched navigation goes straight to `404.html`. Other routes use [asset-first routing](https://developers.cloudflare.com/workers/static-assets/routing/worker-script/). Matching files such as tiles and bestiary pages stay static. A miss can still invoke the script, which delegates to `ASSETS.fetch`. With the configured date and [404-page handling](https://developers.cloudflare.com/workers/static-assets/routing/static-site-generation/), unmatched browser navigations outside the two patterns go directly to the assets handler. Verified against Wrangler 4.171.1 (`config-schema.json`, `Assets`, and local fixture requests) on 2026-12-11. The SEO plan's section 10 has the measurements and the options compared.

| Fact | Value | Source |
|---|---|---|
| Files per Worker version | 20,000 on the free plan, 100,000 on the paid plan. Wrangler 4.34.0 or newer for the higher limit | [Limits](https://developers.cloudflare.com/workers/platform/limits/) |
| Size of one file | 25 MiB on both plans | [Limits](https://developers.cloudflare.com/workers/platform/limits/) |
| Requests to static assets | Free and unlimited | [Billing and limitations](https://developers.cloudflare.com/workers/static-assets/billing-and-limitations/) |
| Default caching | `Cache-Control: public, max-age=0, must-revalidate` | [Headers](https://developers.cloudflare.com/workers/static-assets/headers/) |
| `_headers` file | In the assets directory. Up to 100 rules, 2,000 characters per line. Applies to static asset responses | [Headers](https://developers.cloudflare.com/workers/static-assets/headers/) |
| Range requests | Not supported: the full file is returned with 200 | [Billing and limitations](https://developers.cloudflare.com/workers/static-assets/billing-and-limitations/) |
| A path that matches no file, with no Worker script | 404. Under `not_found_handling: "404-page"` the body is the nearest `404.html` as `text/html`, also for an image path; a matching `_headers` rule still applies (observed on the deployed origin, 2026-12-18) | [Static assets](https://developers.cloudflare.com/workers/static-assets/) |
| `/name` when `name.html` exists | Served with 200, under the default `html_handling` of `auto-trailing-slash` | [HTML handling](https://developers.cloudflare.com/workers/static-assets/routing/advanced/html-handling/) |
| `/name` when only `name/index.html` exists | Redirected with 307 to `/name/` | [HTML handling](https://developers.cloudflare.com/workers/static-assets/routing/advanced/html-handling/) |
| Worker requests, free plan | 100,000 a day, reset at midnight UTC. Requests matching `run_worker_first` always run the script; over the limit they get 429 instead of the asset | [Limits](https://developers.cloudflare.com/workers/platform/limits/), [Billing and limitations](https://developers.cloudflare.com/workers/static-assets/billing-and-limitations/) |
| CPU per request, free plan | 10 ms; memory 128 MB; startup 1 s | [Limits](https://developers.cloudflare.com/workers/platform/limits/) |
| Script size | 64 MiB uncompressed, no compressed limit, since 2026-09-04 | [Limits](https://developers.cloudflare.com/workers/platform/limits/) |
| `run_worker_first` | `true` or up to 100 glob patterns; `!` exclusions win | [Static assets binding](https://developers.cloudflare.com/workers/static-assets/binding/) |
| Cache API | Documented on custom domains; a hit still runs the script, which runs before the cache | [Cache](https://developers.cloudflare.com/workers/runtime-apis/cache/), [How the cache works](https://developers.cloudflare.com/workers/reference/how-the-cache-works/) |
| `_headers` | Not applied to responses the script returns | [Headers](https://developers.cloudflare.com/workers/static-assets/headers/) |

- `pnpm run build` prerenders: it builds the app, builds `src/seo/entry-server.tsx` for Node, and runs `tools/prerender.ts`, which writes the hubs, the prebuilt entity pages, the shards the script reads, the sitemaps, `robots.txt` and the root `404.html` used by `not_found_handling: "404-page"`. An unknown slug of a Worker type gets a localized 404 from the script. Both carry `noindex`. `tools/validate-dist.ts` checks the published pages, and `pnpm run deploy` runs it with `--deploy` before `wrangler deploy`.
- Do not set `not_found_handling` to `single-page-application`. On an assets-only Worker its routing diagram rewrites every unmatched request to `/index.html` with 200, which would answer a missing tile with the app's HTML. The documentation does not state the image case in words; this is read from the diagram.
- Every deep link is an address of the map: a region page, or an entity's URL, which opens the map with that entry's modal. For the types published as files the build writes the entity's HTML; for the other types the script produces the same HTML on request from `pages/<lang>/frames.json` (the map shell per region) and one entry file (`pages/<lang>/items/item-<slug>.entries.json` for items and `pages/<lang>/bestiary/<shard>.entries.json` for bestiary entries), read through the `ASSETS` binding, and caches it per build. Which types are files is `site.static` in `src/seo/site.ts`.
- `_redirects` can proxy with status 200, but its rules are always followed whether or not a file matches, so a `/:region` rule would also capture `/atlas.json`. It is used only for plain 301s the static side needs: a renamed entry's old slug of a prebuilt type, and, with the English prefix on, unprefixed paths to `/en/…`. The script answers the same moves for its own types from the shard's aliases.
- The atlas needs about 3,500 tiles and textures before generated levels, by the counts in the data sources document, which fits the free plan as long as source tiles are not re-cut into smaller ones. Task 0 adds a forecast from the real tile sizes. On build 5.0.0.1145604 the eight regions publish 3,134 tile files in 128.4 MB, and the whole `data/` folder 7,154 files (2026-12-17, WebP quality 80 with the level between the painted map's first two; 3,118 tile files and 273.9 MB before; docs/performance.md, Tiles).
- `wrangler` 4.174.0 is a dev dependency (updated from 4.171.1 on 2026-12-12 and from 4.173.1 on 2026-12-17; each time `wrangler deploy --dry-run` on the fixture build still passed without a login, and the CLI still reads `WRANGLER_SEND_METRICS`). The configuration is `wrangler.json`, in plain JSON so the build validator can read it. A configuration without `name` deploys under the project folder's name, so the validator refuses it. `wrangler deploy --dry-run --name <name>` passed without a login and reported reading 583 files from the fixture build's `dist/`. `WRANGLER_SEND_METRICS=false` turns off usage metrics, as verified in the installed 4.171.1 package.
- The owner deploys from a local build with real data. CI builds and tests on fixtures and never deploys.
- Web Analytics: the owner asked on 2026-12-18 to count visits with [Cloudflare Web Analytics](https://developers.cloudflare.com/web-analytics/), a beacon that reports visits to `cloudflareinsights.com` without cookies or `localStorage`. The `workers.dev` origin is not a proxied zone, so the build adds the manual snippet itself: with `ATLAS_WEB_ANALYTICS_TOKEN` set, `tools/web-analytics.ts` puts the beacon into Vite's `index.html`, from which the prerender derives every page, the 404 page and the Worker's frames, so the Worker's item pages carry it from the built output and need no variable of their own. The About page describes the beacon only in builds that include it. Without the token no page has it. A malformed token stops the build. The site sends no Content-Security-Policy, so none needs the beacon's hosts.
- On the first real deployment (2026-12-18, commit 2a356618) the deployed-origin tests in `e2e/smoke.spec.ts` passed: `/name` serves `name.html` with its query string, and a missing tile is a 404 with the prerendered 404 page, not the app. Whether the 20,000-file limit counts `_headers` is still unverified. [Release instructions](release.md#check)

### Installable atlas and offline maps

The English and Russian manifests share the app ID and scope `/`. They launch at `/` and `/ru` respectively (English launches at `/en` when prefixed). Sharp renders the compass from one SVG during prerendering. The production entry registers `/sw.js` after load. The worker needs only two fetch strategies and the build already walks Vite's manifest, so it uses the browser Cache API directly without another dependency.

- Install caches both prerendered home pages, the home and entry modules with their static imports and styles, both UI catalogues and the fonts. There are no tiles or game data in this list. When the worker first takes control, the page asks again for already requested atlas resources using the HTTP cache so a first visit can work offline too.
- The worker handles only same-origin GETs, skipping ranges and requests with cache mode `no-store`. It stores only direct, same-origin 200 responses without `Cache-Control: no-store`. If a shell response fails these checks, installation stops. Files under `/assets/` and `/data/` have immutable URLs, including the tiles. Read them from cache first and store successful misses. The cache holds 1,024 entries, trimming the oldest eighth when full to avoid enumerating it on every write. Only visited areas and zoom levels can work offline. Eviction or browser storage limits can shorten that history.
- Navigations, `/atlas.json` and `/pages/` try the network first. Up to 64 successful responses survive a disconnect, with the same trim rule. Map state in the query string is client-side, so the page key is its path. A missing navigation falls back to the app shell for that language. HTTP errors pass through. The worker never opens saved games, IndexedDB or OPFS.
- Before taking control, the worker copies old shell imports into the bounded shared asset cache. Chromium may start fetching on `controllerchange` before activation runs. After the new shell installs, `skipWaiting()` and `clients.claim()` switch open tabs without a reload. Activation retires earlier build IDs for HTML and page data. An old tab keeps its loaded code and can still request those exact bytes. New navigations get current HTML online. If an old tab asks for a lazy chunk it never downloaded and the host no longer has it, reload online. See [Recovery](release.md#service-worker-recovery).

On 2026-12-18 the same fixture build measured 387,690 gzip bytes of JavaScript on Russian home before install support and 388,015 after it. The 325-byte increase crossed the old 387,800-byte limit including the Russian allowance. The base home limit moves one step from 370,800 to 371,830 bytes. The Russian allowance stays at 17,000.

## Package manager

pnpm 12.26.0, the owner's choice on 2026-12-08, updated to 12.29.0 on 2026-12-12. It replaced npm 10.8.1, which installed everything up to then. Read from pnpm's 12.x documentation on pnpm.io on 2026-12-08.

- Version: 12.26.0 was the `latest` tag on 2026-12-08, published 2026-12-02; `next-12` (12.28.0) was not used. 12.29.0, published 2026-12-10, carried both the `latest` and `next-12` tags on 2026-12-12. The package accepts Node 18 or newer. Everything below was run on Node 26.14.0.
- Installing pnpm: Node 26 ships no Corepack, and pnpm's CI page says not to use it. pnpm 12 is a native executable. Its installation page recommends installing it through npm on Windows, because Windows Defender can block the standalone script. This machine used `npm install -g pnpm@12.26.0` (and needs the same with 12.29.0 after the update); this is the only npm command left in the project. On Linux and macOS the standalone script takes the version: `curl -fsSL https://get.pnpm.io/install.sh | env PNPM_VERSION=12.29.0 sh -`. CI uses `pnpm/action-setup` v6.1.1 (2026-11-03).
- The version is pinned in `package.json` as `devEngines.packageManager`, with `"onFail": "error"`. pnpm's documentation calls the `packageManager` field the legacy form, and its default reaction to a different pnpm is to download the pinned one. With `onFail: "error"`, a different pnpm stops with `ERR_PNPM_BAD_PM_VERSION` and names both versions; checked by pinning 12.25.0 under 12.26.0. pnpm records the pin in a first document of `pnpm-lock.yaml`, under `packageManagerDependencies`.
- Settings live in `pnpm-workspace.yaml`. pnpm 12 reads only authentication, registry, TLS and proxy settings from `.npmrc`, and nothing from a `pnpm` field in `package.json`, so the old `.npmrc` was removed. The settings:
  - `saveExact: true`, which replaces npm's `save-exact`. Checked: `pnpm add -D ms@2.1.3` and a bare `pnpm add sisteransi` both saved exact versions. A range in the request is kept, so `pnpm add kleur@4` saved `^4.1.5`: always name the exact version;
  - `engineStrict: true`, which replaces npm's `engine-strict`. It is what enforces "Use Node 26": an install under a Node that does not match the project's own `engines.node` (`^26`), or a dependency's, fails with `ERR_PNPM_UNSUPPORTED_ENGINE`. Without the setting pnpm only prints a warning; checked in a scratch project with `engines.node: "^25"`. `pnpm run` does not check the Node version either way;
  - `strictPeerDependencies: true`. pnpm's default only prints a warning for a peer range that is not met, and exits 0. With `oxc-transform-react` 0.158.0 next to `@vitejs/plugin-react` 6.3.1, the default printed `1 peer dependency has issues` and exited 0; with the setting on, the install failed with `ERR_PNPM_PEER_DEP_ISSUES`, as npm did. The check runs only when pnpm resolves versions, so it guards a version change and not the frozen install in CI; `pnpm peers check` checks an existing tree;
  - `minimumReleaseAge: 1440` and `minimumReleaseAgeStrict: true`. One day is pnpm's default, but its strict mode is on only when `minimumReleaseAge` is set explicitly, so both are written out. With the built-in defaults, a non-interactive `pnpm add seroval@1.9.0`, published 16 hours earlier, installed the version and wrote it into `minimumReleaseAgeExclude` by itself. With strict mode, the same command failed with `does not meet the minimumReleaseAge constraint`. A version younger than a day now needs an exclusion entry added by hand;
  - `permissions`, the decisions on dependencies' install scripts and agent skills. See the next item.
- Install scripts: pnpm 12 runs no dependency's install script unless it is allowed by name, and an install with an undecided one fails with `ERR_PNPM_IGNORED_BUILDS` (`strictDepBuilds` defaults to true). Each script below is denied because the package works without it.
  - `@swc/core` 1.16.22, from `i18next-cli`. Its `postinstall` only checks that the native binary from its platform package (`@swc/core-win32-x64-msvc` here) loads, and installs `@swc/wasm` with npm if it does not. `i18n:check` passed without it;
  - `fsevents` 2.3.3, an optional dependency of Vite, installed on macOS only. Its `install` script runs `node-gyp rebuild`, which recompiles the `fsevents.node` that its tarball already contains;
  - `esbuild` 0.28.2 and `workerd` 1.20261203.1, from Wrangler. Their `postinstall` scripts validate the binary version, optimize the launchers on some platforms, and try to fetch the binary if the platform dependency is missing. Both resolved their Windows binaries from the installed platform packages with the scripts disabled. `esbuild` transformed TypeScript, and `workerd --version` reported `2026-12-03`.
- Agent skills: pnpm 12.11 and later offer to link the skills a direct dependency ships into the repository's agent folders. `@tanstack/react-router` 1.171.0 ships three, `@ui-sdk/core` 0.1.0-beta.25 ships one (`skills/ui-sdk`) and `@tanstack/oracles` 0.0.7 ships five. pnpm's linking is denied for all three, so `.claude/skills` holds only the skills chosen for this project (see Agent skills); `ui-sdk` is among them, copied by hand. pnpm's linking makes symbolic links and covers direct dependencies only; checked with `@tanstack/react-hotkeys` in a scratch project, where it linked one of that library's three skills. A package that ships skills gets a `skills: false` entry when it is added.
- Strict `node_modules`: pnpm links only declared packages into `node_modules`. Every package the repository imports, names in a configuration file or runs is declared, so no hoisting setting is used. `@effect/language-service` in `tsconfig.json` is not a package: `@effect/tsgo` reads it. Checked after a clean install: `typecheck` reported a planted unused Effect value, `lint` reported a planted floating promise through `oxlint-tsgolint` and a planted `aria-label` text through the project's own plugin, and the browser tests ran through `@vitest/browser-playwright`.
- Lockfile: `pnpm import` converted `package-lock.json`. Every direct dependency kept its version. One transitive pair changed: `seroval` 1.9.0 and `seroval-plugins` 1.9.0, published on 2026-12-08, became 1.8.6 and 1.8.1, because `minimumReleaseAge` skips versions younger than a day. Both are still in `@tanstack/router-core`'s range `^1.6.7`.
- Running scripts: pnpm passes everything after the script name to the script, including `--`. `pnpm test --project unit tests/tools/hash.test.ts` ran one file; `pnpm test -- --project unit tests/tools/hash.test.ts` passed the `--` on to Vitest, which then ignored the filters and ran all 64 tests. Write arguments without `--`.
- `pnpm <script>` runs a script only when no built-in command has that name, so scripts and CI use `pnpm run <script>`. `pnpm test` is the built-in alias of `pnpm run test`.
- Before `pnpm run` and `pnpm exec`, pnpm checks that `node_modules` matches the lockfile and installs if it does not (`verifyDepsBeforeRun` defaults to `install`).
- CI: pnpm turns on `--frozen-lockfile` by itself when it detects CI. The workflow passes the flag anyway, so the install cannot resolve new versions if that detection or default changes. pnpm's own CI page now suggests `pnpm/setup`, which installs pnpm and Node in one step. It was not used, so that the existing `actions/setup-node` step, which reads `engines.node`, stays.
- CI actions are pinned by full commit SHA, with the release in a trailing comment (`uses: actions/checkout@<sha> # v7.0.1`), so a moved tag cannot change what runs. To update one, take the release's tag from `git ls-remote --tags https://github.com/<owner>/<repo>`, use the commit it names (for an annotated tag, the peeled `^{}` line), and change the SHA and the comment together.
- The workflow runs on pushes to `main`, on pull requests, and by hand (`workflow_dispatch`, the Run workflow button on the Actions page).
- `oxfmt` 0.83.0 skips `pnpm-lock.yaml` by itself, as it skipped `package-lock.json`, so `.oxfmtrc.json` is unchanged.
- Checked on Windows after deleting `node_modules`: `pnpm install --frozen-lockfile`, `pnpm check` (64 tests), `pnpm test:e2e` (3 tests), `pnpm build` and then `ATLAS_PREBUILT=1 pnpm test:e2e`, and `pnpm i18n:types`, which left the generated files unchanged.
- Not verified: the CI workflow, which has never run (the owner starts its first run by hand), the install on Linux and macOS, and the `fsevents` denial on macOS.

## Agent skills

The owner asked on 2026-12-08 for agent skills for the stack's libraries. They live in `.claude/skills/`, copied (not linked) by the `skills` CLI 1.10.1 at pinned commits, which `skills-lock.json` records. Each one was read completely before it was installed. The repository's `AGENTS.md` says which of their rules this project overrides.

| Skill | Source, pinned | Notes |
|---|---|---|
| `code-simplification` | `addyosmani/agent-skills` at `57d90c8`, MIT | Added on 2026-12-12 at the owner's request; one file, read in full, no scripts. `AGENTS.md` lists what this project overrides |
| `design-taste-frontend` | `Leonxlnx/taste-skill` at tag `v2.5.1` (`f6b7657`), MIT. The tag's skill folder is identical to `main` at `952435f` | Added on 2026-12-12 at the owner's request; `SKILL.md` was read in full, the scripts were searched for network and process use. 38 MB in 1,631 files, mostly sample photographs and renders. Its frontmatter adds a Stop hook that runs `scripts/gate.mjs --hook claude`, which exits 0 and writes nothing in a folder without an armed build (`.taste-skill/`, ignored by git). Its scripts need Node 22+ and Chrome; when run, `photos.mjs` searches Wikimedia Commons and downloads from it and Picsum, `icons.mjs` downloads icon sets from jsDelivr, and `consistency.mjs` fetches the page's links and Overpass. `AGENTS.md` lists what this project overrides |
| `effect-ts` | `Effect-TS/skills` at `155c50c` | A setup skill. Its step 1 (`pnpm add effect@latest`) is not followed: versions are pinned |
| `react-best-practices` | Merged by hand from `vercel-labs/agent-skills` at `5a37a63` and an archive the owner supplied. Not in `skills-lock.json` | See the skill's `README.md` for what was kept, adapted and dropped |
| `vercel-composition-patterns`, `web-design-guidelines` | `vercel-labs/agent-skills` at `5a37a63` | The second runs only when a UI review is asked for and uses its bundled copy of the rules |
| `i18n-best-practices` | `i18next/i18n-best-practices` at `b37816a` | One file |
| `react-hotkeys`, `hotkeys-core`, `app-hotkeys` | `TanStack/hotkeys` at `36b7e12` (the `@tanstack/react-hotkeys@1.0.0` and `@tanstack/hotkeys@1.0.0` release tag), identical to the skills inside npm 1.0.0 | Its `localStorage` example is not followed: preferences go through atoms |
| `vitest` | `antfu/skills` at `891e327`, written from Vitest 5.1 documentation | One example uses the old browser-provider form |
| `playwright-trace` | `microsoft/playwright` at tag `v1.66.0` | Its commands were rewritten from `npx playwright trace` to `pnpm exec playwright trace` |
| `shadcn` | `shadcn-ui/ui` at `c666d3c` | Changed locally, see below |
| `ui-sdk` | Copied unchanged from `node_modules/@ui-sdk/core/skills/ui-sdk` of `@ui-sdk/core` 0.1.0-beta.25, the pinned version, whose files the lockfile's integrity hash covers. Not in `skills-lock.json` | Added on 2026-12-09 at the owner's request. `AGENTS.md` lists what this project overrides. To update it, copy the folder again after the package is updated and read the diff |

- The `shadcn` skill as published runs `npx shadcn@latest info --json` every time it loads and pre-approves every `shadcn@latest` command, so each load would download and run the newest CLI without a prompt. The copy here runs `pnpm dlx shadcn@4.24.1` everywhere, the version this document pins, and pre-approves only `info`, `docs` and `search`. `pnpm dlx shadcn@4.24.1 info --json` was run in the repository before shadcn was set up: exit 0, no file changed. The CLI version in the skill changes together with the version in this document.
- Not installed, with the reason: TanStack Router's own skills (their examples use file-based routes and the Zod adapter, neither of which this project uses); TanStack Intent (runs `@latest` on every use); Vercel's `writing-guidelines` (fetches its rules from an unpinned address on every use); `i18next-localization` (setup only); Playwright's `playwright-cli` (asks for a global install); Cloudflare's `wrangler` and `workers-best-practices` (little on static assets); antfu's `vite` (about half applies; Vue examples) and `pnpm`; the migration skills of oxc and shadcn. No official skill was found for Tailwind CSS, OpenLayers, MiniSearch or sharp.
- `.claude/skills/` is excluded from oxlint and oxfmt, which both look inside dot-directories.
- To update a skill, run `pnpm dlx skills@1.10.1 add <source>@<new commit> --skill <name> --agent claude-code --copy --yes` with `DISABLE_TELEMETRY=1`, read the diff, and reapply the local changes named above. `skills update` keeps a pinned commit. `skills install` also writes an `.agents/` folder and is not used.
- Not verified: the installer's network traffic (telemetry was turned off as its source says), and each skill's behaviour beyond reading it.

## Decisions made on 2026-12-07

- The extractor, tile builder and save decoder are TypeScript.
- Package manager: npm. Every prototype of 2026-12-07 in this document was installed with npm 10.8.1, and its peer-dependency check is what exposed the `oxc-transform-react` range problem. pnpm and bun were not tried. Replaced by pnpm on 2026-12-08; see Package manager.
- Routes and the quest journal: see Vite and TanStack Router.
- The locale is a stored preference, not part of the URL. Its first value comes from `navigator.languages`, with `en` as the fallback.
- Decoded save progress is kept in memory only in the first release.
- No service worker in the first release.
- The review against CDPR's fan-content guidance happens before implementation, in Task 0, because it decides whether extracted artwork and text may be published at all.
- Atlas UI text in the 17 other languages reuses the game's own interface string where one matches exactly, and is otherwise drafted by the implementing agent and listed as unreviewed.
- LZ4 and DXT5 decoding are hand-written, one file each. No dependency was evaluated for either.
- No screenshot assertions. Whether screenshot comparison is stable enough was never verified, and nothing in the plan needs it.
