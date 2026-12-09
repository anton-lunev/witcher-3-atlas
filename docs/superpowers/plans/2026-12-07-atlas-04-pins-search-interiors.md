# Atlas Pins, Search and Interiors Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** On `/$region` the pins are drawn filtered and clustered, a place is found by name, and a cave or building shows its floor plan in a hover preview and a dialog, from an interior index the extractor writes.

**Architecture:** The extractor gains a layer scan (`tools/extract/layers.ts`) that hands every placed entity of a region to visitors, an interior stage that turns interior trigger areas into an `InteriorIndex` with lossless WebP floor pictures, and a legend stage for pin type and category names. In the app, filtering, clustering, hit testing and hover timing live in plain OpenLayers functions (`src/map/features.ts`, `src/map/selection.ts`, `src/interiors/footprints.ts`); thin React components add them to the map. The URL owns the selection (`sel`) and the open floor (`floor`); `localStorage` owns the filters through schema-checked atoms. The look is the game's. [`docs/ui.md`](../../ui.md) is the specification. Task 1 builds its tokens, fonts and treatments on Tailwind CSS and shadcn components; Tasks 7 and 8 extract the game's pin symbols and interface elements from its Flash movies into the build output; Task 9 draws the symbols on the map; Task 16 measures the built app against the game's originals.

**Tech Stack:** As Plans 01 to 03, plus Tailwind CSS 4.3.5 with `@tailwindcss/vite` 4.3.5, the shadcn CLI 4.24.1 with the UI SDK base (`@ui-sdk/react` 0.1.0-beta.24), MiniSearch 7.2.0, `sharp` 0.35.6 for floor pictures, `@tanstack/react-hotkeys` 0.35.0 (a beta that pins `@tanstack/hotkeys` 0.47.0) for keyboard shortcuts, the font packages of Task 1 (Sofia Sans Condensed for the atlas, Noto and Nanum faces for other scripts), and `ssim.js` 5.0.1 for the local fidelity check (Task 16).

**Spec:** [Atlas roadmap](2026-12-07-atlas.md), Task 3, with its Data contract and Interfaces sections. The interior format and its measured counts are in [data sources](../../data-sources.md), section Interiors; pin types, filter groups and display names are in its section Pin resources. Versions and evidence are in [stack decisions](../../stack.md). The player-facing behaviour is in the [product specification](../../product.md), section Maps and places. The look, its values and the fidelity results are in the [interface specification](../../ui.md). This plan starts after Plan 03 is merged.

## Global Constraints

- Everything in the Global Constraints of Plans 01 and 02 still holds: Node 26, exact versions, `.ts` and `.tsx` extensions on relative imports, oxlint and oxfmt only, no jsdom, no screenshot assertions, the game root read-only, no byte of a game file in the repository, deterministic output. Task 16's fidelity check compares images, but it is a local tool run outside `pnpm check`, not a test assertion.
- Exception to Plan 02's "only asynchronous function" rule, as in Plan 03: `buildInteriors` returns a promise, because sharp encodes asynchronously. Readers, the collector and `buildInteriorIndex` stay synchronous.
- `pnpm check` (type check, lint, format check, i18n check, tests) must exit 0 before every commit, whatever subset of commands a step lists. Lint warnings and Effect diagnostics fail it.
- The project's agent skills are in `.claude/skills/`; `AGENTS.md` says which apply and which of their rules this project overrides.
- Every visible string and accessible name in `src/` comes from the i18next catalog. `react/jsx-no-literals` rejects a literal text child; the local rule `atlas/no-literal-user-text` rejects literal text in `aria-label`, `aria-description`, `aria-placeholder`, `aria-roledescription`, `aria-valuetext`, `alt`, `title`, `placeholder` and `label`. Literals in `className`, `role`, `type`, `name`, `to` and `key` are allowed. The rules are off for `tests/` and `e2e/`. A test that looks for a catalog text takes it from `src/i18n/locales/en/ui.json`, so a reworded text does not break it; a test's own harness may use literals.
- An interpolation value is never called `count`: i18next takes that name as a request for a plural form. The catalog uses `number` and `total`.
- Every catalog key is used as a literal: `t("filters.category.general")`, never a key built from a variable. `i18n:check` reports a key it cannot find in a literal call as unused.
- No `useMemo`, `useCallback` or `React.memo`. A value derived during render is written as a plain expression; React Compiler caches it.
- Filtering, clustering, hit testing and hover timing are done by the OpenLayers functions, not in React. A component only creates the layer or attaches the handlers, and forwards prop changes.
- The URL is the only owner of `sel` and `floor`. A component reads them with `useRegionSearch()` and changes them with `setSearch`. No component imports `regionRoute`; the region comes from `useRegionParam()`.
- History: in this plan's components, opening a floor adds a history entry, so Back closes the dialog. Every other change of `sel` or `floor` replaces the current entry: selecting, clearing the selection, choosing another floor, closing the dialog. Plan 05 adds navigation steps (choosing a quest or an objective) that push.
- A click that selects a feature and opens its floor is one `setSearch` call. Two calls in one event both start from the old URL, and the second undoes the first.
- Map clicks are handled on OpenLayers' `singleclick`, never `click`. OpenLayers treats two clicks within 250 ms as a double click and zooms, wherever they land. A test waits 300 ms between two clicks on a map.
- In Browser Mode a text matcher takes the element's whole text. A locator by role does not match an element that is not displayed; assert its absence with `not.toBeInTheDocument()`.
- Browser tests build their manifests inline and stub `fetch`. Unit tests that need extractor output build the fixture game with `fixtureGame()` and call `runExtract` into `emptyDir()`; every temporary folder is made with `tempDir`, `emptyDir` or `fixtureGame`, never with `mkdtempSync`. No unit or browser test reads `public/`.
- A browser test that opens the region page clears `localStorage` first, and no test asserts that a storage key is absent: an atom made with `Atom.kvs` writes its default the first time it is read.
- Decode a statically typed value with `Schema.decodeSync` and an `unknown` or deliberately invalid one with `Schema.decodeUnknownSync`, whatever a code block here shows (ledger ruling; effect-tsgo exits 1 otherwise). A branded value is produced by decoding, never by a cast.
- Plan 02's `tests/extraction/helpers.ts` holds `readJson`, `fixtureGame`, `emptyDir`, `tempDir`, `filesOf`, `contentsOf`, `loadAtlas`, `caught`, `corruptInput`, `save`, `text`, `hex`, `toHex`, `withStageContext`, `sourceRow`, `tileFile` and `decodeWebp`, and, from Task 2 as built, `gameOf(resources)` (a game of one fixture part's resources) and `gameWith(files)` (a game of depot paths and bytes); a test file imports them and never defines its own copy, whatever a code block here shows.
- The files under `src/components/ui/` are written by the shadcn CLI. They are formatted with oxfmt and otherwise not edited. The atlas's own components live in `src/ui/`, `src/map/`, `src/interiors/` and `src/shortcuts/` and import them with a relative path.
- A module in `src/` that a file in `tools/` imports (`src/map/categories.ts`, `src/interiors/model.ts`, `src/ui/ui-element-names.ts`) imports nothing from the browser, React or OpenLayers. The task that creates it adds its path to the `files` of the `.oxlintrc.json` override that already forbids every `ol` import in `src/map/tile-path.ts` and `src/map/layer-pixel.ts` (Plan 03), so lint keeps it that way.
- The entrance thresholds and the floor chosen where volumes overlap are the atlas's own choices, not game data. Each is a named constant, and the interior index says in `evidence` how a relation was resolved.
- The look follows `docs/ui.md`. A task names the section that holds a value and copies into the plan only the values its tests assert; where the plan and `docs/ui.md` differ, `docs/ui.md` wins. Colours come from the tokens of section 2.2; the canvas reads them through a probe element (section 7.3).
- The pin symbols and the interface elements are the game's, read by the extractor from the installed game into the build output (Tasks 7 and 8). The repository never holds game artwork, path data or bitmap bytes: tests draw synthetic symbols, and the real-game tests are skipped without `ATLAS_GAME_ROOT`.
- Pins are drawn at the map scale 1.984 and legend symbols at 1.8 (section 7.1). A filter is drawn with the app's own box blur, never the canvas `filter` property (sections 4.5 and 7.5).
- The map element keeps `role="application"` and its name `map.label`: Plan 03's review script `tools/review/layer-shots.ts` and the end-to-end tests find it that way.
- The region page is lazy. Nothing the entry chunk imports may import `ol` as a value; a component that needs OpenLayers is imported from the region page's side or from the components page. Base layers are `TileLayer<ListedTiles>` on `ol/source/ImageTile`; a new layer uses a class of `ol` 10.11.0 that is not deprecated.
- A new search param is one entry in `SEARCH_FIELDS` plus one line in `parseRegionSearch` (`src/state/url.ts`). `useRegionSearch()` returns `{ search, setSearch }`. `AtlasMap` applies a camera from the URL unless it is the echo of its own write, and already depends on the camera's three numbers (Plan 03). Children of `AtlasMap` reach the map through `useMap()`; the page, which is not a child, keeps the map `onMapReady` gives it. `viewExtent(manifest)` is the one rule for what the view may show, and `layerExtent(manifest)`, beside it in `src/map/region.ts`, the one rule for where the base layers draw (the region's bounds, or `viewExtent` when the bounds have no area). A new layer uses them; it does not compute its own.
- A data atom is made with Plan 03's `dataAtom` in `src/data/atlas-data.ts`, inside an `Atom.family` when it takes a key. Pages read a data atom through `useDataAtom<A, E>(atom: Atom.Atom<AsyncResult.AsyncResult<A, E>>): AsyncResult.AsyncResult<A, E>` from the same file (Plan 03's fix wave), never `useAtomValue`, so a page that mounts while the atom holds a failure asks again; `successOf` and `failureOf` read a result. JSON is decoded with `Schema.decodeEffect(Schema.fromJsonString(schema))`.
- Unstable Effect modules are allowed through `allowedUnstableApis` in `tsconfig.json`; no `@effect-diagnostics unstableApiUsage` directive anywhere.
- Browser tests import `PIXEL`, `LEVELS`, `layerOf`, `NO_ARTWORK`, `manifestOf`, `POINT_BOUNDS`, `quiet`, `fill` (Task 1), `wait` (Task 11), `serve`, `requestedUrls`, `urlOf` and `recordImages` from `tests/browser.ts`, and `openApp`, `saveUrl` and `restoreUrl` from `tests/open-app.ts`, whatever a code block here shows; they never paste their own copy. A fixture that differs from the shared one (other levels, an image stub that lets floor pictures through) keeps its own builder under its own name.
- A test builder or helper that a second test file needs (`feature(…)`, `rect`, `floor`, `interior`, `Registrations` and the like) is moved by the task that writes that second file into one shared test module, and both files import it from there; it is never pasted. The task changes the first file too and lists both in its Files and its commit. The shared modules:
  - `tests/builders.ts` holds the data builders: `featureJson` and `feature` (Task 3), and `rect`, `floor`, `entrance`, `interior` and `index` (Task 13). Unit tests and browser tests both import it, so it follows the line `tests/browser.ts` draws: no `node:` imports and no browser globals, and app-free, importing nothing but `effect` and the schemas of `src/data/schema.ts`. It never imports `tests/extraction/helpers.ts`, which is Node-side.
  - `tests/browser.ts` holds the browser-only helpers listed above, `fill` and `wait` among them.
  - `tests/hotkeys.tsx` holds `Registrations` and `resetHotkeys` (Task 15). It runs in the browser and imports only `@tanstack/react-hotkeys`, React and `vitest-browser-react`.
  - A builder whose output differs from the shared one (a footprint as an OpenLayers feature, a footprint with heights) keeps a local builder under its own name.
- Commands are `pnpm exec <binary>` or `pnpm run <script>`; the extractor runs as `node tools/extract/cli.ts …`. An end-to-end assertion on a file's status accepts 200 or 304, because `vite preview` answers a revalidated file with 304 (see `arrived` in `e2e/smoke.spec.ts`). Review images of real game artwork go to the git-ignored `reference/review/`; a review script that photographs places imports `layerShots` from `tools/review/layer-shots.ts` and passes its own places, and never edits or copies that file.
- From Task 16 on, a commit that changes how a pin or an element is drawn runs `pnpm run fidelity` again and updates `docs/ui.md` section 11.6 in the same commit.
- Keyboard shortcuts (Task 15) are entries of `src/shortcuts/registry.ts`, registered once by the region page's one `<MapShortcuts>`. No other component registers a hotkey or listens for `keydown` on the document or the window for a page command; Task 10's Escape for the preview is the one document listener, and Task 15 removes Task 12's `/` listener. A focused element keeps its own keys: the search field its arrows, Enter and Escape, a dialog its Escape, the map its Enter, arrows, `+` and `-`. None of those map keys is registered.
- Test files: `tests/extraction/*.test.ts`, `tests/map/*.test.ts`, `tests/interiors/*.test.ts`, `tests/search/*.test.ts`, `tests/fidelity/*.test.ts` in the `unit` project; `*.browser.test.{ts,tsx}` in the `browser` project.

## Review Focus

1. One building template placed twice, and the trigger component whose GUID 260 Velen caves share, must give separate interiors with distinct floor IDs and one shared picture file. Pinned by the index tests in Task 3 and the fixture run in Task 4.
2. Stacked floors overlap in plan and are told apart by height alone. A position must resolve to the right floor, and the dialog must open the floor named in the URL, not the first one. Pinned by `locateFloor` in Task 3 and the dialog tests in Task 13.
3. Nothing in the game links an entrance pin to an interior. The link is by position: inside the volume, or else the nearest volume within 15 m, and a pin farther away gets no link. Pinned by the entrance test in Task 3; the real counts are checked in Task 4, Step 7.
4. Filters are applied before clustering: a cluster's number is the count of visible members, a hidden category never appears inside a cluster, and a stored filter value that fails its schema falls back to the default. Pinned in Tasks 6 and 9.
5. The floor preview must not open after the pointer has left or the map has moved within the hover delay; Escape must close the dialog, return focus and leave the view where it was; with reduced motion nothing is animated, and a selection must not pull the map back to the view in the URL. Pinned in Tasks 10, 12 and 13.
6. A shortcut must never fire while the player types: in the search field a single key is text, and only `Mod+K` and `Escape` act there. Escape closes one thing at a time (an open dialog or result list first, then the preview, the card, the filter panel, the selection). Turning single-key shortcuts off stops `/`, `L`, `F`, `[`, `]` and `?`, keeps `Mod+K` and `Escape`, and survives a reload; each shortcut is registered once. Pinned in Task 15.
7. A pin is the game's symbol, read from the world map movie, at 1.984 on the map and 1.8 in the legend. A colour equal to a token's game value follows the token and any other colour stays; every `Filter` layer of the symbols file (QuestReturn's drop shadow and QuestAvailableBaW's glow) is drawn from the file with the app's own box blur, centred, never canvas `blur()`, and no glow is added by hand. A pin type without a symbol is drawn as a badge, not hidden. Pinned in Tasks 7 and 9.
8. No game artwork enters the repository: the fixture movies are synthetic, the extracted symbols, frames and bitmaps go to the build output, the review images and fidelity pictures to the git-ignored `reference/`. Pinned by Tasks 7, 8, 14 and 16.
9. The fidelity check uses the thresholds of `docs/ui.md` section 11 unchanged, fails on a pin or element box it does not compare, and reports QuestReturn's drop shadow as open with its numbers, never as within. Its numbers land in section 11.6 in the same commit. Task 16.

## Departures from the roadmap

| Roadmap, Task 3 | This plan | Why |
|---|---|---|
| The owner captures the game's menus and approves `docs/ui.md` before any component is built | `docs/ui.md` was written on 2026-12-08 from three measured fidelity phases against the game's own files. Task 1 builds it, Tasks 7 and 8 extract the game's artwork, Task 16 measures the app against the game. The owner's choices it lists (game artwork in a public deployment, the colours that fail contrast, the font family) are owner items that no task waits for | The owner required the Witcher design system, built from the game's interface and proven by image differences |
| Run `shadcn init` in a terminal and answer its prompts | One command with every answer given as a flag | The prompt that stopped the earlier attempt was the preset question. `-p nova` answers it; the command below ran to the end without input in a scratch project |
| `src/ui/theme.css` holds the tokens | Not created. The tokens are in `src/index.css`, the stylesheet of `docs/ui.md` section 2.3; the canvas reads them through a probe element (section 7.3, Task 9) | One stylesheet, as the specification has it |
| `InteriorIndex` has one record per placed instance with `sourceTag`, `template`, `position`, `yaw`, `scale`, one `footprint`, and floors with `originX`, `originY` | One record per placed entity. Each floor is one trigger area with its own `footprint`, Z range, picture, `centre` and `yaw` | In the game a floor is a trigger area with its own outline; an entity with several floors has several outlines. The picture is centred on a point and turned by a yaw, which is what the game's own code passes around. An interior has no tag |
| "The instance with a missing texture has no floors and is counted as unmapped" | It keeps its floor, with footprint and Z range, without an `image`; the floor is counted as unmapped | The footprint is still true and useful as a hover target; the dialog shows the missing-floor state |
| `floor` is ignored without `sel` | `floor` opens the dialog on its own | Only 28 of the 1,036 Velen and Novigrad floors have an entrance pin. A footprint has no feature to select |
| `tools/extract/interiors.ts` exports `readInteriors(region, sources)`; the stage is wired in `cli.ts` | It exports `createInteriorCollector`, `buildInteriorIndex` and `buildInteriors`; the stage is wired in `tools/extract/run.ts` | The layer scan is shared with Plan 05 through visitors, and `run.ts` is the pipeline since Plan 02 |
| `src/map/selection.ts` holds `select(id)` and `selectedAtom` | It holds `attachMapInteractions`. There is no selection atom | The URL owns the selection |
| A click on a cluster | A `singleclick`, which OpenLayers delivers 250 ms after the click | The double-click rule above |
| Categories are the game's groups and `other` | A fifth category, `hidden`, holds `Rift` and `Teleport` and is off by default | The game never sends those two types to its map |
| Locale: first value from `navigator.languages` | `localeAtom` defaults to `en` | Only English strings are shipped until roadmap Task 6, which adds the negotiation |
| Search test: seven query kinds | Eight, and 13 tests in the file | An apostrophe left out is the commonest real typo for these names |
| Search over feature names | Over the pins that have a name of their own, which in the game are the signposts and harbours. A pin that shows only the name of its type is not an entry | Hundreds of pins would otherwise be the same result, "Entrance" |
| A cluster of one category shows that category's icon | A cluster whose members all have one pin type shows that type's symbol with the count in a box; any other cluster is the badge of `docs/ui.md` section 12 | Section 12 says "single-category", but a category holds pin types with different symbols, so one symbol can stand only for one type |
| A tap selects the feature and shows a card with an Open button | The same, and a tap on a footprint that has no pin shows the preview pinned, with an Open button | Most floors have no entrance pin, so there is no feature to select |
| Fixture: "one building template placed twice, one interior with two overlapping floors, one cave with two entrances and one instance whose floor texture is missing" | The same four, plus four `Entrance` pins added to Plan 02's pin fixture | The entrances are pins, and pins come from the pin file |
| The slice run passes on the owner's sign-off | The agent captures twelve images with a script and checks them against a list in Task 14, and Task 16 compares the app with the game's originals and writes the pictures for the owner. The sign-off is an Owner step that nothing waits for | As the first row |
| (not in the roadmap) | Task 7 reads the pin symbols from the world map movie and Task 8 the game's frames, arrows, bands, pin glow and vignette from three menu movies, into the build output | The owner's requirement: every icon and element as close to the game's as possible |
| (not in the roadmap) | Task 16: a local check of the built app against reference renders, by the method and thresholds of `docs/ui.md` section 11, with its numbers in section 11.6 | Fidelity proven in the real app, not only in the prototype |
| Plan 03: `LayerSwitch` as radio buttons | A `fieldset` with previous and next arrows and an `output` (Task 1) | `docs/ui.md` section 6.6 |
| Ledger: `MapFilters` with a checkbox per row | One legend of rows, each a button with `aria-pressed` (Task 11) | `docs/ui.md` section 6.5 |
| A components page is not planned | `/design`, a lazy route not linked from the app, shows every element and state in a named box (Task 1) | The owner is shown screenshots of it, a browser test reads computed styles from it, and Task 16 compares its boxes |
| `/` focuses the search field | Task 15: eight shortcuts from one registry through TanStack Hotkeys (`/`, `Mod+K`, `Escape`, `L`, `F`, `[`, `]`, `?`), a list of them, and a switch for the single-key ones | The owner chose TanStack Hotkeys on 2026-12-08; the cross-plan ledger puts the task at the end of this plan |
| Ledger: `SearchBox({ entries, onChoose })` | `SearchBox({ entries, onChoose, ref, keyShortcuts })`, the two new props optional (Task 15) | The `/` and `Mod+K` shortcuts focus the field through the ref, and the field names its keys in `aria-keyshortcuts` |
| Plan 03: `LayerSwitch({ manifest, value, onChange })` | Gains the optional `keyShortcuts` (Task 15) | The layer switch names its key `L` in `aria-keyshortcuts` |
| Ledger: `MapFilters({ legend, counts })` | `MapFilters({ legend, strings, counts })`, `legend` and `strings` possibly `undefined` | A category's game name needs the strings file; the panel works while either file loads |

Files this plan adds beyond the roadmap's table: `src/index.css`, `src/fonts.ts`, `src/ui/classes.ts`, `src/ui/TopBar.tsx`, `src/ui/RegionName.tsx`, `src/ui/MessagePanel.tsx`, `src/ui/gameUi.tsx`, `src/ui/ui-element-names.ts`, `src/routes/Design.tsx`, `tools/extract/swf.ts`, `tools/extract/swf-shapes.ts`, `tools/extract/pin-symbols.ts`, `tools/extract/png.ts`, `tools/extract/ui-elements.ts`, `tools/fixtures/write-swf.ts`, `tools/fixtures/pin-symbols.ts`, `tools/fixtures/ui-elements.ts`, `src/map/tokens.ts`, `src/map/pin-symbols.ts`, `src/map/pin-art.ts`, `tools/fidelity/image.ts`, `tools/fidelity/metrics.ts`, `tools/fidelity/manifest.ts`, `tools/fidelity/sheets.ts`, `tools/fidelity/run.ts`, `tools/extract/transform.ts`, `tools/extract/layers.ts`, `tools/extract/legend.ts`, `tools/fixtures/write-layer.ts`, `tools/fixtures/interiors.ts`, `tools/review/capture-pins-interiors.ts`, `src/interiors/model.ts`, `src/interiors/footprints.ts`, `src/interiors/FootprintLayer.tsx`, `src/map/symbols.ts`, `src/map/filters.ts`, `src/map/motion.ts`, `src/map/FeatureLayer.tsx`, `src/map/MapInteractions.tsx`, `src/ui/FeatureCard.tsx`, `src/shortcuts/registry.ts`, `src/shortcuts/MapShortcuts.tsx`, `src/shortcuts/useShortcutAria.ts`, `src/shortcuts/ShortcutHelp.tsx`, `src/shortcuts/ShortcutsProvider.tsx`, `e2e/catalog.ts`, `e2e/interiors.spec.ts`.

Test files beyond the roadmap's list: `tests/ui/shadcn.browser.test.tsx`, `tests/ui/design-system.browser.test.tsx`, `tests/ui/design-page.browser.test.tsx`, `tests/ui/game-ui.browser.test.tsx`, `tests/extraction/swf.test.ts`, `tests/extraction/pin-symbols.test.ts`, `tests/extraction/ui-elements.test.ts`, `tests/map/pin-symbols.browser.test.ts`, `tests/fidelity/metrics.test.ts`, `tests/fidelity/manifest.test.ts`, `tests/extraction/transform.test.ts`, `tests/extraction/layers.test.ts`, `tests/extraction/interior-index.test.ts`, `tests/extraction/legend.test.ts`, `tests/interiors/model.test.ts`, `tests/interiors/footprints.browser.test.ts`, `tests/map/filters.test.ts`, `tests/map/features.browser.test.ts`, `tests/map/selection.browser.test.ts`, `tests/routes/region-pins.browser.test.tsx`, `tests/routes/region-interiors.browser.test.tsx`, `tests/shortcuts/shortcuts.browser.test.tsx`.

Changes to earlier plans' code that their tests pin: the shell, the home page and the region page take the game's look, and `LayerSwitch` becomes a switch with arrows (Task 1); `SEARCH_FIELDS` in `src/state/url.ts` gains `sel` and `floor`, each with its line in `parseRegionSearch` (Task 11); `atlas.json` gains `legend` (Task 5), `pinSymbols` (Task 7) and `uiElements` (Task 8); the coverage report gains the families `pin-symbols` and `ui-elements` (Tasks 7 and 8); the extractor's output gains the interior stage's files and coverage rows and four fixture pins (Task 4); Plan 03's `LayerSwitch` gains an optional `keyShortcuts` prop and `src/App.tsx` wraps the router in `ShortcutsProvider` (Task 15). Each task that changes one lists the earlier tests to edit in a table, test by test. The camera effect of `src/map/AtlasMap.tsx` already depends on the camera's three numbers: Plan 03 did that, and Task 12 no longer changes it.

Known limits, stated so nobody takes them for bugs:

- A building whose floors are separate entity-kind entities (`orianas_house_01`, `_02`) is one interior per floor. Nothing in the data groups them.
- Every picture is placed at its world's one scale, as the game does. 389 component-kind pictures in the game were drawn for another world's scale and do not fit their footprint. The atlas records this in the coverage report and does not correct it.
- Where two volumes overlap in plan and in height, which one the game picks is not known. The atlas picks the one with the smaller height range.
- QuestReturn's drop shadow differs from the reference render by 10 to 31 % of pixels (`docs/ui.md` sections 11.2 and 13). It is the one open fidelity item: a capture of the running game would settle it. Task 16 reports it as open with its numbers.
- A pin type whose symbol the game does not have, or a region without the extracted symbols, is drawn as the badge of section 12 with the count 1; the coverage report names each such type.
- The dimmed state of a pin (section 7.2, colours × 0.6) has no use in this plan; nothing draws a pin dimmed.

---

### Task 1: The Witcher design system

The specification is [`docs/ui.md`](../../ui.md), revised on 2026-12-08 and already in the repository. This task builds what it describes and does not edit it. It replaces the provisional specification that this task used to write.

**As built (commits 43c346e and a9ad5ca, after the task's last review).** Later tasks build on this state, not on the text below where the two differ:
- The region page (`src/routes/Region.tsx`) has two stage layers that share one `STAGE` constant: the first, before the map, holds the region box; the second, after it, holds the vignette and the layer switch. So the document order, the column's order below 64 rem and the keyboard's order are heading, map, layer switch. Each part is a `PART`, placed with section 9.2's numbers as written and carrying `pointer-events-auto`; the stage layer itself takes no pointer, so the map takes it wherever no part is.
- The header and the footer are `relative z-20` in `src/routes/Root.tsx`, above the full-screen stage layers, so nothing on the stage (the vignette included) covers the tab row or the notice.
- `isSettledFailure(result)` in `src/data/atlas-data.ts` is the one test for "failed and not being asked again"; a page uses it, never its own `AsyncResult.isFailure(…) && !….waiting`.
- `PAGE_GUTTER` (`p-[10px] lg:px-[59.2px]`) and `PAGE_HEADING` (`text-w3-title w3-type-title`) are in `src/ui/classes.ts`.
- On `/design`, a held focus is a descendant variant on the box, `[&_button]:w3-focus-held` (the utility `w3-focus-held` of `src/index.css`), never an `!` modifier.
- Changed by Task 8's review rounds (commits 0c9b3b1, c3cae44; `docs/ui.md` sections 2.3, 6.3, 9.1 and 9.2 as they now read). The tab row: the bar's origin at y 16, the tab icon's top at y 6.75 (`TopBar`'s `pt-[6.75px]`), the change-menu arrows' top at y 34 (`top-[34px]`); the header stays 110 px tall, which is the map area's top (`mcVisibleArea`), not the tab row's. The current Map tab draws `tabIconMapSelected` (black, 46.93 px, centred in the 46.92 px icon box) on `tabSelectedBand`; at rest it draws `tabIconMap`. The vignette is a box in the second stage layer, `absolute top-[95.75px] right-[2.25px] bottom-[104.25px] left-[-2.25px] w3-vignette max-lg:hidden`: the game's mask held at the stage's margins, so it is fitted to the map area and stretches with it, and `.w3-vignette` places the picture in fractions of that box. Over a 1920 px screen only its top and bottom bands show; it is not "over the map's left part". `GameUiProvider` wraps the whole layout of `Root.tsx` and adds no element.

What this task builds, from `docs/ui.md`:

- The tokens of section 2.2 as CSS custom properties, with Tailwind CSS 4 utilities through `@theme inline` (section 2.1). `src/index.css` is the stylesheet of section 2.3.
- The fonts of section 3: Sofia Sans Condensed for Latin and Cyrillic, and the five locale faces through `src/fonts.ts`.
- The shared treatments of sections 4, 5, 8 and 10: the frame classes, the selection pulse, the glow, the focus outline, the dialog backdrop, forced colours and reduced motion.
- The atlas's own elements of section 12 that Plan 03's pages use: the text button, the region box, the layer switch and the fan-work notice.
- The restyle of Plan 03's shell, home region list, region page, layer switch and map frame (sections 6.3, 6.6, 6.7, 6.15 and 9).
- A components page at `/design` that shows every element and state, and that Tasks 8 to 15 extend.

What this task does not build, and which task does:

- The game's frames, selection frames, arrows, tab icons and the vignette are game artwork. The extractor reads them from the installed game; the repository never holds them (section 1). Task 8 extracts them and sets the `--w3-frame-*`, `--w3-frame-*-slice` and `--w3-bitmap-*` properties the stylesheet already reads. Until Task 8 is merged those properties are unset: the frames are not drawn, and everything else of this task is.
- The pin symbols (section 7) come from Task 7 and are drawn by Task 9.
- The legend, search field, feature card, floor preview, interior dialog and shortcut list are styled by the tasks that build them (Tasks 11 to 15), from the sections each one names.

Prototype: the stylesheet of section 2.3 and the shadcn commands below ran in a scratch project on 2026-12-08 with this repository's versions (Vite 8.4.1, React 19.3.1, TypeScript 7.0.2, Tailwind CSS 4.3.5, the shadcn CLI 4.24.1 with the UI SDK base and the `nova` preset, React Compiler on). The generated components type-checked under the project's strict options. The font packages and their licences were read from the prototype's installed `package.json` files.

**Files:**
- Create, by the shadcn CLI: `components.json`, `src/lib/utils.ts`, `src/components/ui/button.tsx`, `src/components/ui/dialog.tsx`, `src/components/ui/input.tsx`, `src/components/ui/checkbox.tsx`
- Create: `src/index.css`, `src/fonts.ts`, `src/ui/classes.ts`, `src/ui/TopBar.tsx`, `src/ui/RegionName.tsx`, `src/ui/MessagePanel.tsx`, `src/routes/Design.tsx`
- Modify: `package.json`, `pnpm-lock.yaml`, `tsconfig.json`, `vite.config.ts`, `vitest.config.ts`, `i18next.config.ts`, `src/main.tsx`, `src/router.tsx`, `src/routes/Root.tsx`, `src/routes/Home.tsx`, `src/routes/Region.tsx`, `src/map/LayerSwitch.tsx`, `src/map/atlas-map.css`, `src/i18n/locales/en/ui.json`, `src/i18n/resources.d.ts`, `docs/stack.md`
- Modify, tests of Plans 01 and 03: `tests/map/layer-switch.browser.test.tsx`, `tests/routes/region.browser.test.tsx`, `e2e/smoke.spec.ts`
- Modify, test helpers: `tests/browser.ts` (adds `fill`, Step 9)
- Test: `tests/ui/shadcn.browser.test.tsx`, `tests/ui/design-system.browser.test.tsx`, `tests/ui/design-page.browser.test.tsx`

**Interfaces:**
- Produces: `Button`, `Dialog`, `DialogContent`, `DialogTitle`, `DialogDescription`, `Input`, `Checkbox` from `src/components/ui/`. `DialogContent` takes `showCloseButton`; the atlas always passes `false`, because the built-in close button's label is the literal word `Close` (section 6.2).
- Produces: the `@/*` alias for `src/*` in TypeScript, Vite and the Vitest `browser` project. Only the generated components use it.
- Produces, from `src/fonts.ts`: `export async function loadLocaleFont(lang: string): Promise<void>`, exactly the code of section 3.2. `src/main.tsx` calls it once with `i18n.language` before the first render; it resolves at once for English. Roadmap Task 6, which adds the other locales, calls it on a language change.
- Produces, from `src/ui/classes.ts`, the class lists the atlas's components share, each a string constant built from the utilities of section 2.3:

  ```ts
  export const PANEL: string        // section 4.2 panel fill and the map panel frame: "w3-frame bg-w3-panel"
  export const TEXT_BUTTON: string  // section 12, text buttons: frame 616 with the panel fill, w3-type-header, text-w3-muted, hover text-w3-bright, pressed w3-sel-map, disabled text-w3-disabled
  export const NOTICE: string       // section 12, fan-work notice: 16 px text-w3-tab
  export const QUIET_TEXT: string   // the atlas's own secondary text: w3-type-body text-w3-sub
  ```

  A component passes them as `className` to its own element or to a generated component (section 6.2). No file under `src/components/ui/` is edited.
- Produces, from `src/ui/TopBar.tsx`: `export function TopBar(): React.ReactNode`, the tab row of section 6.3, a `<nav>` of links (section 6.1). It holds one tab, Map (`nav.map`), a link to `/` with `aria-current="page"` on the home and region pages. The change-menu arrows of section 6.3 are drawn on both sides and are `aria-hidden`, because there is no second tab to change to. The tab icon, the selected bands and the arrows are Task 8's symbols `tabIconMap` (`tabIconMapSelected` on the current tab, as built), `tabSelectedBand` and `changeArrow`, which Task 8 draws here through its `GameSymbol`; until then each is an empty box of its size. The label is `w3-type-tab` in `text-w3-tab`, `#000000` on the selected tab. Below 64 rem the row is 110 px tall (section 9.4).
- Produces, from `src/ui/RegionName.tsx`: `export function RegionName(props: { readonly name: string }): React.ReactNode`, the region box of section 6.7: an `h2` in `PANEL`, 48.14 px tall, the name in `w3-type-header text-w3-muted`, its width the text's width plus 20 px.
- Produces, from `src/ui/MessagePanel.tsx`: `export function MessagePanel(props: { readonly children: React.ReactNode }): React.ReactNode`, the message dialog's body without backdrop, title and message of section 6.15, on the dialog body's fill, `#0e0d0c` at 0.949 (sections 4.1 and 6.10; section 2.2 has no token for it, so the class is `bg-[rgb(14_13_12/0.949)]` with a comment naming section 6.10), with `frameDialog` (`w3-frame-dialog`). The not-found, failed and no-data states of Plans 01 and 03 render inside it.
- Modifies `src/map/LayerSwitch.tsx` (Plan 03) to the switch of section 6.6. The props stay `{ manifest, value, onChange }`:
  - A `<fieldset>` whose `<legend>` holds `map.layerSwitch` and is visually hidden (`sr-only`), so the group keeps its name.
  - In it, in this order: a `<button>` named `map.layerPrevious`, an `<output>` holding the label of `value` (`map.layer.regional` or `map.layer.outdoor`), and a `<button>` named `map.layerNext`.
  - Each arrow calls `onChange` with the previous or the next available layer in manifest order, wrapping round. An unavailable layer is skipped. With fewer than two available layers, both arrows are disabled.
  - Each unavailable layer of the manifest has a visually hidden paragraph with `t("map.layer.unavailable", { name })`, `name` being the layer's label, and the fieldset names those paragraphs in `aria-describedby`.
  - The look: `PANEL` at 348.42 × 47.15 px; the arrows 35.35 × 33.25 px, drawn with Task 8's `mapCategoryArrowLeft` and `mapCategoryArrowRight` symbols, which Task 8 adds through its `GameSymbol` (until then each arrow is an empty button of that size with its accessible name); the value in `w3-type-select` and the colour `#ebe3d9`, centred. Keyboard focus shows `w3-sel-map` and the outline. Section 2.2 has no token for `#ebe3d9`; the class is `text-[#ebe3d9]` with a comment naming section 6.6.
  - The shape changes from radio buttons to arrows; the tests of Plan 03 that assert radios change in Step 9.
- Modifies `src/routes/Root.tsx`: `<header>` holds `<TopBar>` and the `h1` with `app.title`, which is visually hidden, because the game's build 5.0 has no screen title (section 6.3). `<main>` holds the outlet. `<footer>` is the notice of section 12 in `NOTICE`: `about.notice` and, after it, the link `nav.about`. The `nav.home` link of the header is gone; the Map tab is the way home. `Pending` renders a `QUIET_TEXT` paragraph; `NotFound` renders `notFound.message` and the home link (`nav.home`, a `TEXT_BUTTON`) in a `MessagePanel` (section 6.15, "No route").
- Modifies `src/routes/Home.tsx`: the intro is `QUIET_TEXT`; the heading `home.regions` is `w3-type-title text-w3-title`; each region link is a `TEXT_BUTTON`, one per line, in the list. `home.noData` renders in a `MessagePanel`, and only for a failure that is not being retried: `AsyncResult.isFailure(entry) && !entry.waiting`. While `useDataAtom` asks again (a failure with `waiting` set), the page shows what it shows during the first load, the intro alone, not the old failure text.
- Modifies `src/routes/Region.tsx` and `src/map/atlas-map.css`, the map frame of sections 9.1 and 9.2:
  - From 64 rem (Tailwind's `lg`, 1024 px): the region page is the game's map screen. The map area runs from 110 px below the top to 110 px above the bottom of the viewport, full width (`mcVisibleArea`, 0, 110 to 1920, 970). The parts are placed at the positions of section 9.2, in CSS pixels from the corner they are anchored to: a part anchored to the top left is at `left: x; top: y`, one anchored to the bottom left at `left: x; bottom: 1080 − y − height`. The region box is at (59.2, 116.7) and the layer switch at (47.84, 914). Tasks 11 to 13 place the search field, the legend and the card the same way.
  - Below 64 rem: one column of section 9.4: the tab row, the region box, the map at `62dvh`, then the rest of the page.
  - The vignette of section 9.2 (`w3-vignette`, Task 8's bitmap), with `pointer-events: none`. As built after Task 8 it sits in the game's mask and is fitted to the map area (the block above); the first text here, "over the map's left part, from x −524", was wrong.
  - `.atlas-map` becomes `width: 100%; height: 100%;` inside its positioned container.
  - The map element keeps `role="application"` and its accessible name `t("map.label")`. Plan 03's review script `tools/review/layer-shots.ts` and the end-to-end tests find the map by that role and name, so the restyle changes neither.
  - The loading, not-found and failed states are those of section 6.15: `region.loading` as a paragraph in `w3-type-body text-w3-body` (23 px `#b8aa98`) centred in the map area, the other two in a `MessagePanel`, with the home link as a `TEXT_BUTTON`.
  - A failure that is being retried is a load in progress. When the page mounts with a failed data atom, `useDataAtom` asks again, and while that retry is in flight the result is a failure with `waiting` set. The page shows `region.loading` then, not the old failure text: the loading branch becomes `if (!AsyncResult.isFailure(result) || result.waiting)`. The not-found and failed branches are unchanged, so a failure without a typed error still shows `region.loadFailed` once the retry has answered. Today `Region.tsx` and `Home.tsx` show the old failure until the retry answers (review note N1 of Plan 03).
- Produces, from `src/routes/Design.tsx`: `export function Design(): React.ReactNode`, the components page, loaded with `lazyRouteComponent` on the path `/design` like the region page. It is not linked from the app. Every element and every state the atlas draws is on it, each in its own box with `data-fidelity="<group>/<element>/<state>"`, the name Task 16 compares it under. Groups are `shell`, `button`, `layer`, `legend`, `search`, `card`, `preview`, `dialog`, `keys`, `pins`, `frames` and, from Task 8, `symbols`. A state the game draws on a timeline (the selection pulse) is pinned with `data-pulse-frame="first"` or `"lowest"`, the hooks section 2.3 already has. This task puts these on it:
  - `shell/tab/selected`, `shell/notice/rest`, `shell/region-name/rest`
  - `button/text/rest`, `button/text/hover`, `button/text/pressed`, `button/text/disabled`, `button/text/focus`
  - `layer/switch/regional`, `layer/switch/outdoor`, `layer/switch/one-available`, `layer/switch/focus`
  - `frames/<name>/rest` for each frame of section 4.1 that Plan 04 uses: `frameMap`, `frameInput`, `frameInputArea`, `frameDialog`, `frameKey`, `frameCheckRow`, `frameSelectMap`
  - one sample line of each type role of section 2.3, and the two families side by side: Sofia Sans Condensed and Barlow Condensed (section 3.1), so that the owner can choose. Only this page imports `@fontsource/barlow-condensed`, in its own chunk.

  The page uses the catalog for every word; sample text is catalog text under `design.*`.
- Catalog keys added: `nav.map` "Map", `map.layerPrevious` "Previous artwork", `map.layerNext` "Next artwork", `design.title` "Components", `design.sample` "The quick brown fox jumps over the lazy dog", `design.family.sofia` "Sofia Sans Condensed", `design.family.barlow` "Barlow Condensed". Catalog value changed: `map.layer.unavailable` becomes "{{name}} is not available". `nav.home` stays: the not-found states still link home.

The font choice is made in one place: the `--font-w3` token in the `@theme` block of `src/index.css` and the one `@import` of its package above it (section 2.3). Swapping to Barlow Condensed changes those two lines and nothing else. This is an owner item (section 13).

The colours that fail WCAG 2.2 stay as the game has them (sections 5.2 and 5.3): the failed quest title `#9c1509` (2.33:1), the hidden category label `#bf1f1f` (2.23 to 3.43:1), the done objective `#6b6a69` (3.60:1) and the quest row's second line `#7f7f7f` (4.15:1 over the light map). Each state also has text, not only a colour. Raising them is an owner item (section 13); the test of Step 7 pins the game's values, so a change is a visible decision, not a drift.

- [ ] **Step 1: Install Tailwind CSS and add the alias**

Run: `pnpm add -D tailwindcss@4.3.5 @tailwindcss/vite@4.3.5`
Expected: exits 0. If pnpm refuses a version as younger than a day, add exactly that `<name>@<version>` to `minimumReleaseAgeExclude` in `pnpm-workspace.yaml`, stage that file with the commit, and say so in the report. If pnpm prints `Packages awaiting approval: <package> skills`, the install has still succeeded; name the package in the report and leave the decision to the controller.

Create `src/index.css` with the single line `@import "tailwindcss";` for now; Step 4 replaces it.

In `tsconfig.json` add to `compilerOptions`: `"paths": { "@/*": ["./src/*"] }`. There is no `baseUrl`.

In `vite.config.ts` add the plugin and the alias to what Plan 03 left there:

```ts
import path from "node:path"
import tailwindcss from "@tailwindcss/vite"
import react from "@vitejs/plugin-react"
import { defineConfig } from "vite"

export default defineConfig({
  plugins: [react({ compiler: true }), tailwindcss()],
  resolve: { alias: { "@": path.resolve(import.meta.dirname, "./src") } },
})
```

In `vitest.config.ts` give the `browser` project the same `tailwindcss()` plugin and the same `resolve.alias`; a project does not inherit the root config.

In `src/main.tsx` add `import "./index.css"` as the first import.

- [ ] **Step 2: Run `shadcn init` and add the components**

Run: `pnpm dlx shadcn@4.24.1 init -t vite -b ui-sdk -p nova --pointer --no-rtl --no-monorepo -y`
Expected: exits 0 without asking anything. It writes `components.json` with `"style": "ui-sdk-nova"`, `"rsc": false`, `"tsx": true`, `"baseColor": "neutral"`, `"cssVariables": true`, `"iconLibrary": "lucide"`, `"rtl": false` and the aliases `@/components`, `@/lib/utils`, `@/components/ui`, `@/lib`, `@/hooks`. It creates `src/components/ui/button.tsx` and `src/lib/utils.ts`, and rewrites `src/index.css`; Step 4 replaces that file again. If it stops at a question, the flags are wrong for the CLI version in use: check `pnpm dlx shadcn@4.24.1 init --help` and do not answer by hand.

Run: `pnpm dlx shadcn@4.24.1 add dialog input checkbox -y`
Expected: exits 0 and creates `dialog.tsx`, `input.tsx` and `checkbox.tsx` in `src/components/ui/`.

Run `pnpm run lint` and `pnpm run typecheck` right after the CLI writes its files. If `src/lib/utils.ts` is reported, fix the file by hand (it is atlas code from then on); do not add it to an ignore list.

- [ ] **Step 3: Pin what the CLI installed, and add the fonts**

`package.json` must hold exactly these versions, with no `^`. The first six come with the CLI; the fonts replace the `@fontsource-variable/geist` the CLI adds, which is removed.

| Package | Version | What it is |
|---|---|---|
| `@ui-sdk/core`, `@ui-sdk/react` | 0.1.0-beta.24 | The UI SDK primitives the generated components wrap. A beta, from `vercel-labs/ui`, Apache-2.0 |
| `class-variance-authority` | 0.7.1 | Variant classes in `button.tsx` |
| `cn` | 0.5.2 | Class merging; `src/lib/utils.ts` re-exports it |
| `lucide-react` | 1.88.0 | Icons of the generated components |
| `shadcn` | 4.24.1 | Provides `shadcn/tailwind.css` |
| `tw-animate-css` | 1.4.0 | Imported by the stylesheet; section 6.2 removes the dialog's animation |
| `@fontsource-variable/sofia-sans-condensed` | 5.3.1 | The atlas family, OFL-1.1 |
| `@fontsource/barlow-condensed` | 5.3.1 | The alternative family, on the components page only, OFL-1.1 |
| `@fontsource-variable/noto-sans-arabic` | 5.3.1 | `ar`, OFL-1.1 |
| `@fontsource-variable/noto-serif-jp` | 5.3.2 | `ja`, OFL-1.1 |
| `@fontsource/nanum-myeongjo` | 5.3.1 | `ko`, OFL-1.1 |
| `@fontsource-variable/noto-sans-sc` | 5.3.2 | `zh-Hans`, OFL-1.1 |
| `@fontsource-variable/noto-sans-tc` | 5.3.2 | `zh-Hant`, OFL-1.1 |

Run: `pnpm remove @fontsource-variable/geist && pnpm add --save-exact @ui-sdk/core@0.1.0-beta.24 @ui-sdk/react@0.1.0-beta.24 class-variance-authority@0.7.1 cn@0.5.2 lucide-react@1.88.0 shadcn@4.24.1 tw-animate-css@1.4.0 @fontsource-variable/sofia-sans-condensed@5.3.1 @fontsource/barlow-condensed@5.3.1 @fontsource-variable/noto-sans-arabic@5.3.1 @fontsource-variable/noto-serif-jp@5.3.2 @fontsource/nanum-myeongjo@5.3.1 @fontsource-variable/noto-sans-sc@5.3.2 @fontsource-variable/noto-sans-tc@5.3.2`
Expected: exits 0; `git diff package.json` shows the packages without a range. The same rules for a refused version and for `Packages awaiting approval` apply as in Step 1.

- [ ] **Step 4: Write the stylesheet and `src/fonts.ts`**

`src/index.css` is the stylesheet of `docs/ui.md` section 2.3, copied whole, with one change: the two `@import "@fontsource/barlow-condensed/…"` lines are left out, because, as their comment says, the app imports the one chosen family. `src/routes/Design.tsx` imports them for the comparison.

`src/fonts.ts` is the code of section 3.2. `src/main.tsx` awaits `loadLocaleFont(i18n.language)` with the i18n instance's language before it renders.

`dialog.tsx` contains the literal word `Close`, which `i18next-cli lint` reports. In `i18next.config.ts` add to `extract`: `ignore: ["src/components/ui/**"]`. The lint step honours the extract ignore list; this was run against the generated `dialog.tsx` with `i18next-cli` 1.97.0.

Run: `pnpm run format`
Expected: the generated files are reformatted; nothing else changes.

- [ ] **Step 5: Write the test `tests/ui/shadcn.browser.test.tsx`**

This test is a check of generated code, not a driver for new code: it passes on its first run. It is the roadmap's "first shadcn component tested with a real click".

```tsx
import { useState } from "react"
import { expect, test } from "vitest"
import { page, userEvent } from "vitest/browser"
import { render } from "vitest-browser-react"
import "../../src/index.css"
import { Button } from "../../src/components/ui/button.tsx"
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "../../src/components/ui/dialog.tsx"

const OPEN = "open"
const SHUT = "shut"
const TITLE = "Floor"
const DESCRIPTION = "A dialog under test"

function Demo() {
  const [open, setOpen] = useState(false)
  const [count, setCount] = useState(0)
  const counter = `count ${count}`
  return (
    <div>
      <Button onClick={() => setCount(count + 1)}>{counter}</Button>
      <Button onClick={() => setOpen(true)}>{OPEN}</Button>
      <Dialog open={open} onOpenChange={(next) => setOpen(next)}>
        <DialogContent showCloseButton={false}>
          <DialogTitle>{TITLE}</DialogTitle>
          <DialogDescription>{DESCRIPTION}</DialogDescription>
          <Button onClick={() => setOpen(false)}>{SHUT}</Button>
        </DialogContent>
      </Dialog>
    </div>
  )
}

test("a shadcn button reacts to a real click, compiled", async () => {
  await render(<Demo />)
  await page.getByRole("button", { name: "count 0" }).click()
  await expect.element(page.getByRole("button", { name: "count 1" })).toBeVisible()
  expect(Demo.toString()).toContain("$[")
  expect(Button.toString()).toContain("$[")
  expect(DialogContent.toString()).toContain("$[")
})

test("a shadcn dialog opens, closes on Escape and returns focus to its opener", async () => {
  await render(<Demo />)
  const opener = page.getByRole("button", { name: OPEN })
  await opener.click()
  await expect.element(page.getByRole("dialog", { name: TITLE })).toBeVisible()
  await userEvent.keyboard("{Escape}")
  await expect.element(page.getByRole("dialog")).not.toBeInTheDocument()
  expect(document.activeElement).toBe(opener.element())
})

test("the stylesheet is applied: buttons have the pointer cursor", async () => {
  await render(<Demo />)
  expect(getComputedStyle(page.getByRole("button", { name: OPEN }).element()).cursor).toBe("pointer")
})
```

Run: `pnpm test --project browser tests/ui/shadcn.browser.test.tsx`
Expected: 3 tests pass. If the first run fails with `Failed to fetch dynamically imported module` or `Cannot read properties of null (reading 'useContext')`, run it once more: Vite was optimising the newly imported packages.

- [ ] **Step 6: Add the catalog keys**

Add the seven keys and change `map.layer.unavailable` as listed in the Interfaces.

Run: `pnpm run i18n:types`
Expected: exits 0; of the two generated files only `src/i18n/resources.d.ts` is expected to change.

- [ ] **Step 7: Write the failing tests: `tests/ui/design-system.browser.test.tsx` and the retry states of `tests/routes/region.browser.test.tsx`**

Every expected value below is a value of `docs/ui.md`, in the form `getComputedStyle` returns it. The test imports `src/ui/classes.ts`, which does not exist yet.

```tsx
/// <reference types="@vitest/browser-playwright" />
import { useState } from "react"
import { afterEach, beforeEach, expect, test } from "vitest"
import { cdp, page, userEvent } from "vitest/browser"
import { render } from "vitest-browser-react"
import "../../src/index.css"
import { Button } from "../../src/components/ui/button.tsx"
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "../../src/components/ui/dialog.tsx"
import { TEXT_BUTTON } from "../../src/ui/classes.ts"

const LABEL = "label"
const root = () => getComputedStyle(document.documentElement)
// The values are 1080p values, which hold from 48 rem; Vitest's default viewport is 414 px wide.
beforeEach(async () => {
  await page.viewport(1280, 800)
})
afterEach(async () => {
  await cdp().send("Emulation.setEmulatedMedia", { features: [] })
  await page.viewport(414, 896)
})

test("the page has the screen colour, the text colour and the atlas family (sections 2.2, 3.1, 3.3)", async () => {
  await render(<p>{LABEL}</p>)
  const body = getComputedStyle(document.body)
  expect([body.backgroundColor, body.color, body.fontVariantNumeric]).toEqual(["rgb(4, 4, 4)", "rgb(223, 222, 222)", "lining-nums"])
  expect(body.fontFamily.startsWith('"Sofia Sans Condensed Variable"')).toBe(true)
  expect(root().getPropertyValue("--font-w3").trim()).toBe('"Sofia Sans Condensed Variable", "Arial Narrow", sans-serif')
  expect(root().fontSizeAdjust).toBe("cap-height 0.707")
})

test("the type roles have the game's sizes and case, and shrink by 0.8 below 48 rem (sections 2.3, 3.4)", async () => {
  await page.viewport(1280, 800)
  await render(
    <>
      <span data-testid="select" className="w3-type-select">{LABEL}</span>
      <span data-testid="row" className="w3-type-row">{LABEL}</span>
      <span data-testid="header" className="w3-type-header">{LABEL}</span>
    </>,
  )
  const style = (id: string) => getComputedStyle(page.getByTestId(id).element())
  expect([style("select").fontSize, style("select").textTransform]).toEqual(["21px", "uppercase"])
  expect([style("row").fontSize, style("row").textTransform]).toEqual(["22px", "none"])
  expect([style("header").fontSize, style("header").textTransform]).toEqual(["24px", "uppercase"])
  await page.viewport(390, 844)
  await expect.poll(() => style("select").fontSize).toBe("16.8px")
})

test("a text button: panel fill, 24 px #a08968 in upper case, square; #ede0ce under the pointer, #635f5e disabled (section 12)", async () => {
  await render(
    <>
      <Button className={TEXT_BUTTON}>{LABEL}</Button>
      <Button className={TEXT_BUTTON} disabled>{LABEL}</Button>
    </>,
  )
  const [active, disabled] = page.getByRole("button").elements()
  const style = getComputedStyle(active!)
  expect([style.backgroundColor, style.color, style.fontSize, style.textTransform, style.borderRadius, style.cursor]).toEqual([
    "rgba(14, 13, 12, 0.898)", "rgb(160, 137, 104)", "24px", "uppercase", "0px", "pointer",
  ])
  expect(getComputedStyle(disabled!).color).toBe("rgb(99, 95, 94)")
  await userEvent.hover(active!)
  await expect.poll(() => getComputedStyle(active!).color).toBe("rgb(237, 224, 206)")
})

test("keyboard focus is a 2 px #ff9900 outline 2 px out (section 10)", async () => {
  await render(<Button className={TEXT_BUTTON}>{LABEL}</Button>)
  await userEvent.tab()
  const style = getComputedStyle(page.getByRole("button").element())
  expect([style.outlineStyle, style.outlineWidth, style.outlineColor, style.outlineOffset]).toEqual(["solid", "2px", "rgb(255, 153, 0)", "2px"])
})

test("the dialog's backdrop is black at 0.898 with no blur (sections 4.2, 6.2)", async () => {
  function Open() {
    const [open, setOpen] = useState(true)
    return (
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent showCloseButton={false}>
          <DialogTitle>{LABEL}</DialogTitle>
          <DialogDescription>{LABEL}</DialogDescription>
        </DialogContent>
      </Dialog>
    )
  }
  await render(<Open />)
  await expect.element(page.getByRole("dialog")).toBeVisible()
  const backdrop = getComputedStyle(document.querySelector('[data-slot="dialog-backdrop"]')!)
  expect([backdrop.backgroundColor, backdrop.backdropFilter]).toEqual(["rgba(0, 0, 0, 0.898)", "none"])
})

test("a selected row shows the map selection pulsing every 1.25 s, and reduced motion stops it (sections 4.6, 8)", async () => {
  await render(<div className="w3-sel-map" aria-selected="true" data-testid="row">{LABEL}</div>)
  const after = () => getComputedStyle(page.getByTestId("row").element(), "::after")
  expect([after().visibility, after().animationName, after().animationDuration]).toEqual(["visible", "w3-pulse-map", "1.25s"])
  await cdp().send("Emulation.setEmulatedMedia", { features: [{ name: "prefers-reduced-motion", value: "reduce" }] })
  await expect.poll(() => after().animationDuration).toBe("0s")
})

test("the colours that fail WCAG 2.2 are the game's (section 5.3, an owner choice)", () => {
  expect(["--w3-text-filter-off", "--w3-title-failed", "--w3-text-second-line"].map((name) => root().getPropertyValue(name).trim())).toEqual(["#bf1f1f", "#9c1509", "#7f7f7f"])
})
```

The done objective's `#6b6a69` is the fourth failing colour; section 2.2 has no token for it, and Plan 05's journal draws it.

Run: `pnpm test --project browser tests/ui/design-system.browser.test.tsx`
Expected: FAIL, cannot find `../../src/ui/classes.ts`.

Then rewrite the retry states in `tests/routes/region.browser.test.tsx`. Plan 03's test "a load that fails without a typed error says so instead of loading forever" asserts the failure text while a retry is in flight (its `fetch` stub never answers); that is the behaviour this task changes. Delete it and add the five tests below. The file already imports `Cause`, `Schema`, `AsyncResult`, `AtomRegistry`, `vi`, `regionAtom`, `RegionId`, `serve`, `requestedUrls`, `quiet` and `openApp`; add `Effect` and `Layer` from `effect`, and `AtlasData`, `atlasRuntime`, `entryAtom`, `ManifestRequestError` and the type `ManifestError` from `../../src/data/atlas-data.ts`.

```tsx
const FIXTURE_LAND = Schema.decodeSync(RegionId)("fixture-land")
const MANIFEST = "/data/regions/fixture-land/manifest.aaaaaaaaaaaaaaaa.json"
// A defect carries no typed error.
const DEFECT = Cause.die("boom")
// A data service whose every read dies, so a retry also fails without a typed error.
const DYING = Layer.succeed(
  AtlasData,
  AtlasData.of({
    entry: Effect.die("boom"),
    region: () => Effect.die("boom"),
    features: () => Effect.die("boom"),
    strings: () => Effect.die("boom"),
  }),
)
// A registry whose region atom already holds a failure, as after an earlier failed load.
// `useDataAtom` asks again when the page mounts with it.
const failedBefore = (cause: Cause.Cause<ManifestError>, layer?: Layer.Layer<AtlasData>) =>
  AtomRegistry.make({
    initialValues: [
      [regionAtom(FIXTURE_LAND), AsyncResult.failure(cause), { skipInitialRun: true }],
      ...(layer === undefined ? [] : [[atlasRuntime.layer, layer] as const]),
    ],
  })
const failedHeading = () => page.getByRole("heading", { level: 2, name: en.region.loadFailed })

test("while the retry of a failed load is in flight the page shows the loading state, not the old failure", async () => {
  // No request answers, so the retry stays in flight.
  vi.spyOn(globalThis, "fetch").mockImplementation(() => new Promise<Response>(() => {}))
  await openApp("/fixture-land", failedBefore(Cause.fail(new ManifestRequestError({ url: MANIFEST, status: 500 }))))
  await expect.element(page.getByText(en.region.loading)).toBeVisible()
  await quiet()
  expect(failedHeading().query()).toBeNull()
})

test("a retry that fails shows the failed load", async () => {
  const spy = serve(FILES, { [MANIFEST]: 500 })
  await openApp("/fixture-land", failedBefore(DEFECT))
  await expect.element(failedHeading()).toBeVisible()
  // the retry's request and the data service's own retry of it
  expect(requestedUrls(spy).filter((url) => url === MANIFEST)).toHaveLength(2)
})

test("a retry that fails without a typed error shows the failed load, not the loading state forever", async () => {
  await openApp("/fixture-land", failedBefore(DEFECT, DYING))
  await expect.element(failedHeading()).toBeVisible()
  expect(page.getByText(en.region.loading).query()).toBeNull()
})

test("a retry that succeeds shows the region", async () => {
  await openApp("/fixture-land", failedBefore(DEFECT))
  await expect.element(page.getByRole("heading", { level: 2, name: "Fixture Land" })).toBeVisible()
  expect(failedHeading().query()).toBeNull()
})

test("while the home page asks again for a failed entry manifest it does not show the old failure", async () => {
  vi.spyOn(globalThis, "fetch").mockImplementation(() => new Promise<Response>(() => {}))
  const registry = AtomRegistry.make({
    initialValues: [[entryAtom, AsyncResult.failure(DEFECT), { skipInitialRun: true }]],
  })
  await openApp("/", registry)
  await expect.element(page.getByText(en.home.intro)).toBeVisible()
  await quiet()
  expect(page.getByText(en.home.noData).query()).toBeNull()
})
```

`atlasRuntime.layer` is the atom that holds the runtime's layer (`AtomRuntime.layer: Atom<Layer.Layer<R, ER>>`, `node_modules/effect/src/reactivity/Atom.ts` line 752; the runtime reads it with `get(layerAtom)`, line 921), so a registry's `initialValues` can give one test its own service. Both were read in the installed Effect 4.2.1 source, not run. If the merged registry ignores the seeded layer, the third test fails by showing the page; report that instead of dropping the test. The first frame, before `useDataAtom`'s Effect starts the retry, still holds the old failure; no test asserts that frame.

Run: `pnpm test --project browser tests/routes/region.browser.test.tsx`
Expected: FAIL: the first and the last new tests find the old failure text (`region.loadFailed`, `home.noData`) while the retry is in flight; the other three pass.

- [ ] **Step 8: Write `src/ui/classes.ts`, the shell components and the restyled pages**

Write `src/ui/classes.ts`, `TopBar.tsx`, `RegionName.tsx` and `MessagePanel.tsx`, then change `Root.tsx`, `Home.tsx`, `Region.tsx`, `LayerSwitch.tsx` and `atlas-map.css` as the Interfaces say.

Run: `pnpm test --project browser tests/ui/design-system.browser.test.tsx tests/routes/region.browser.test.tsx`
Expected: 7 tests pass in the first file; in the second, the five retry tests pass, and the tests that still use the radio helper fail until Step 9.

- [ ] **Step 9: Update the tests of Plans 01 and 03 that assert the old look**

| File, test | Change |
|---|---|
| `tests/map/layer-switch.browser.test.tsx`, "two switches on one page are two radio groups" | Renamed "two switches on one page are two groups, each with its own value". Each switch is found as `page.getByRole("group", { name: en.map.layerSwitch }).nth(i)`; the first group's `status` has the text `en.map.layer.regional`, the second's `en.map.layer.outdoor` |
| Same file, new test "the arrows step to the other available layer and are disabled when there is none" | With both layers available, a click on `map.layerNext` and one on `map.layerPrevious` each call `onChange` with `"outdoor"` when the value is `"regional"`. With the manifest's outdoor layer `Unavailable`, both arrows are disabled and the group's accessible description is `fill(en.map.layer.unavailable, { name: en.map.layer.outdoor })` |
| Same file, new test "the value is 21 px #ebe3d9 in upper case (section 6.6)" | At a viewport of 1280 × 800 (`page.viewport(1280, 800)` at the start of the test, `page.viewport(414, 896)` in an `afterEach`; below 48 rem the type scale is 0.8), the `status`'s computed `fontSize`, `color` and `textTransform` are `"21px"`, `"rgb(235, 227, 217)"` and `"uppercase"`; the file imports `src/index.css` |
| `tests/routes/region.browser.test.tsx`, the helper `radio` | Replaced by `layerValue = () => page.getByRole("group", { name: en.map.layerSwitch }).getByRole("status")` and `nextLayer = () => page.getByRole("button", { name: en.map.layerNext })` |
| Same file, every `expect.element(radio(<label>)).toBeChecked()` | `expect.element(layerValue()).toHaveTextContent(<label>)` |
| Same file, every `radio(<label>).click()` | `nextLayer().click()`; in these tests the next layer is the one the old line clicked |
| Same file, `toBeDisabled()` and `toHaveAccessibleDescription(en.map.layer.unavailable)` on the unavailable regional layer | `expect.element(nextLayer()).toBeDisabled()` and `expect.element(page.getByRole("group", { name: en.map.layerSwitch })).toHaveAccessibleDescription(fill(en.map.layer.unavailable, { name: en.map.layer.regional }))`, with `fill` imported from `tests/browser.ts`, where this step adds it: `/** A catalog text with its {{name}} placeholders filled in, as i18next fills them. */ export const fill = (text: string, values: Readonly<Record<string, string | number>>): string => text.replace(/\{\{(\w+)\}\}/g, (_match, key: string) => String(values[key]))` |
| Same file, the helper `nav` and its two calls `nav(en.nav.home)` | `nav(en.nav.map)`: the header's `nav.home` link is gone and the Map tab, in the tab row's `nav`, is the way home |
| Same file, the call `nav(en.nav.about)` | `page.getByRole("contentinfo").getByRole("link", { name: en.nav.about })`: the About link is in the footer |
| `e2e/smoke.spec.ts`, the two `getByRole("radio", { name: "Outdoor minimap" })` lines | `expect(page.getByRole("group", { name: en.map.layerSwitch }).getByRole("status")).toHaveText(en.map.layer.outdoor)`, importing `en` from `./catalog.ts` once Task 13 has created it; until then the literal `"Outdoor minimap"` stays as the expected text |

No other assertion changes. `tests/app/shell.browser.test.tsx` passes unchanged: the `h1` is visually hidden but in the page, the footer still holds `about.notice`, and the About link is in it.

Run: `pnpm test --project browser tests/map tests/routes tests/app`
Expected: all pass: 3 tests in `layer-switch.browser.test.tsx`, 21 in `region.browser.test.tsx` (Plan 03 left 17; Step 7 replaced one by five), and the counts of Plan 03 elsewhere.

- [ ] **Step 10: Write the components page and its test `tests/ui/design-page.browser.test.tsx`**

Add the route `/design` to `src/router.tsx` with `lazyRouteComponent(() => import("./routes/Design.tsx"), "Design")`, listed before `regionRoute`, and write `Design.tsx` as the Interfaces say.

The test opens the app at `/design` with `openApp` from `tests/open-app.ts`, `saveUrl` in `beforeEach` and `restoreUrl` in `afterEach`:

- the heading `design.title` is shown;
- each `data-fidelity` name of the Interfaces' list is on the page exactly once (`document.querySelectorAll('[data-fidelity="…"]').length === 1`);
- the box `button/text/disabled` holds a disabled button, and `layer/switch/one-available` a switch whose two arrows are disabled;
- the `h1` `app.title` is in the page and the Map tab has `aria-current="page"` only on `/` and on a region page, not on `/design` and `/about`.

Run: `pnpm test --project browser tests/ui/design-page.browser.test.tsx`
Expected: 4 tests pass.

- [ ] **Step 11: Check that the entry chunk still holds no OpenLayers**

The region page and the components page are lazy. Nothing the entry chunk imports may import `ol` as a value. The files this task adds to the entry (`src/ui/*`, `src/fonts.ts`) and the shell routes import nothing from `ol` and no module of `src/map/`.

Run: `git grep --untracked -l -e 'from "ol' -e 'map/' -- src/ui src/fonts.ts src/routes/Root.tsx src/routes/Home.tsx src/routes/About.tsx src/main.tsx src/App.tsx`
Expected: no output, exit code 1.

Run: `pnpm run build`
Expected: exits 0. The output lists a CSS file, the entry chunk `index-*.js`, and separate chunks for `Region` and `Design`.

- [ ] **Step 12: Run the checks**

Run: `pnpm check && pnpm run build`
Expected: both exit 0.

Then: `pnpm run data:fixtures && pnpm run build && pnpm run test:e2e`
Expected: all end-to-end tests pass.

- [ ] **Step 13: Record the result in `docs/stack.md`**

In the section "Tailwind CSS and shadcn", replace the "Not verified" line with: the `init` command above and that it needs `-p <preset>` to run without prompts; the package table of Step 3; that the UI SDK base is `@ui-sdk/react`, a beta; that the generated `Button` and `Dialog` work compiled by React Compiler in Browser Mode, with a real click, Escape and focus return; that `i18next-cli lint` needs the ignore entry; and that the stylesheet of `docs/ui.md` section 2.3 is the one in use. In the React Compiler section, remove "shadcn components" from its "Not verified" line.

- [ ] **Step 14: Commit**

```bash
git add docs/stack.md components.json package.json pnpm-lock.yaml tsconfig.json vite.config.ts vitest.config.ts i18next.config.ts src tests/browser.ts tests/ui tests/map/layer-switch.browser.test.tsx tests/routes/region.browser.test.tsx e2e/smoke.spec.ts
git commit -m "feat: build the Witcher design system and restyle the shell, the home page and the region page"
```

Add `pnpm-workspace.yaml` to the commit if Step 1 or Step 3 changed it.

---

### Task 2: Transforms and the layer scan

Layout: [data sources](../../data-sources.md), section Interiors, parts "What marks an interior" and "The join" (b) for the rotation order; section Pin resources, "Container layout", for the resource container.

**As built (commits 745f87f, 9c80365, b332736, 2ced7e4).** Later tasks build on this state, not on the text below where the two differ:
- `transformOf` treats only `undefined` as not stored. Anything else must be a plain record (`isRecord`, now exported from `tools/extract/stored-fields.ts`) whose parts have finite components (`Schema.Finite`); a `RawValue`, `null`, a typed array or a `Map` throws `CorruptInput` with offset 0 and the reason `not an EngineTransform`.
- The one `TagList` reader (`tools/extract/cr2w-values.ts`) reads the single byte `0x80` as the empty list: 1,089 Novigrad entities store their tags that way. Any other signed count stays a `RawValue`, which `readLayer` refuses by name. `docs/data-sources.md` records it.
- `Vec3` is `Vector3` of `stored-fields.ts`, and `layers.ts` re-exports `Transform` from `transform.ts`.
- `FixtureEntity.tags` also takes `{ raw: Uint8Array }` (the stored bytes as they are), and `template` is `string | null | { readonly chunk: number }`.
- Shared test code: `gameOf(resources)` and `gameWith(files)` are in `tests/extraction/helpers.ts`; `optionalProp(name, type, value)` (no property when `value` is `undefined`) sits next to `prop` in `tools/fixtures/write-resource.ts`, and `write-layer.ts` and `tools/fixtures/regions.ts` use it.
- Files beyond the list: `tools/extract/cr2w-values.ts`, `docs/data-sources.md`, `tools/fixtures/write-resource.ts`, `tools/fixtures/regions.ts`, `tests/extraction/cr2w.test.ts`, `tests/extraction/helpers.ts`, `tests/extraction/regions.test.ts`.

**Files:**
- Create: `tools/extract/transform.ts`, `tools/extract/layers.ts`, `tools/fixtures/write-layer.ts`
- Modify: `tools/extract/stored-fields.ts` (adds `importPathOrNone`), `tests/extraction/real-game.test.ts`
- Test: `tests/extraction/transform.test.ts`, `tests/extraction/layers.test.ts`, `tests/extraction/stored-fields.test.ts`

**Interfaces:**
- Consumes: `parseResource`, `Cr2wChunk` from `tools/extract/cr2w.ts`; `vectorOf`, `chunkFields`, `StoredFields` from `tools/extract/stored-fields.ts`; `gamePaths` from `tools/extract/game.ts`; `tempDir` from `tests/extraction/helpers.ts`; `writeResource`, `prop`, `vector`, `FixtureTransform`, `FixtureProperty` from `tools/fixtures/write-resource.ts` (both Plan 02 Task 5); `Game`, `GameResource`, `openGame` from `tools/extract/game.ts`; `writeBundle` from `tools/fixtures/write-bundle.ts`; `CorruptInput` from `tools/extract/errors.ts`.
- Produces, in `StoredFields` of `tools/extract/stored-fields.ts`, one accessor:

  ```ts
  /** The depot path of a reference to an import; a reference that is null or names a chunk of the same file counts as not stored. */
  readonly importPathOrNone: (field: string) => string | undefined
  ```

  - It is `importPath` except that a handle to a chunk, `{ chunk }`, gives `undefined` instead of throwing. Any other value that is not a reference to an import still throws `CorruptInput` with the reason `<where>: <field> is not a reference to an import`.

- Produces, from `tools/extract/layers.ts`, exactly as the other plans expect it:

  ```ts
  export interface Transform {
    readonly position: { readonly x: number; readonly y: number; readonly z: number }
    readonly rotation: { readonly roll: number; readonly pitch: number; readonly yaw: number }   // degrees; 0 when not stored
    readonly scale: { readonly x: number; readonly y: number; readonly z: number }               // 1 when not stored
  }
  export interface LayerEntity {
    readonly layer: string                     // depot path of the .w2l
    readonly bundle: string
    readonly chunk: number
    readonly className: string
    readonly guid: string                      // "" when not stored
    readonly tags: ReadonlyArray<string>
    readonly transform: Transform
    readonly template: string | undefined      // depot path of the .w2ent the entity is created from
    readonly properties: Readonly<Record<string, unknown>>
    readonly components: ReadonlyArray<Cr2wChunk>   // chunks whose parent is this entity
  }
  export type LayerVisitor = (entities: ReadonlyArray<LayerEntity>, layer: GameResource) => void
  export function worldLayers(game: Game, worldDirs: ReadonlyArray<string>): ReadonlyArray<GameResource>
  export function readLayer(game: Game, layer: GameResource): ReadonlyArray<LayerEntity>
  export function scanLayers(game: Game, worldDirs: ReadonlyArray<string>, visitors: ReadonlyArray<LayerVisitor>): number
  ```

  - `worldLayers` returns the resources of `game.list(".w2l")` whose depot path, with a `/` put in front, contains `/levels/<dir>/` for one of `worldDirs`. The order is `game.list`'s, by path.
  - An entity is a chunk whose parent chunk has the class `CLayer`. `readLayer` returns them in chunk order. It reads the entity's fields through `const fields = chunkFields(resource, chunk)`: `guid` is `fields.string("guid") ?? ""`, `tags` is `fields.strings("tags") ?? []`, and `template` is `fields.importPathOrNone("template")`, the `import` path when the property is a reference to an import and `undefined` when it is not stored, null or a handle to a chunk. A field stored with another type throws `CorruptInput`, as every `StoredFields` accessor does. `properties` is the chunk's property record unchanged.
  - A layer without a `CLayer` chunk has no entities. A layer that does not parse throws what `parseResource` throws, with the depot path as `file`.
  - `scanLayers` reads every layer of `worldLayers` once, calls every visitor with its entities and the layer, in path order, and returns the number of layers read.

- Produces, from `tools/extract/transform.ts`:

  ```ts
  export interface Vec3 { readonly x: number; readonly y: number; readonly z: number }
  export type Matrix3 = readonly [readonly [number, number, number], readonly [number, number, number], readonly [number, number, number]]
  export function transformOf(value: unknown, file: string): Transform
  export function rotationMatrix(rotation: Transform["rotation"]): Matrix3
  export function multiply(a: Matrix3, b: Matrix3): Matrix3
  export function applyTransform(transform: Transform, point: Vec3): Vec3
  export function headingOf(matrix: Matrix3): number
  ```

  - `transformOf` turns a decoded `EngineTransform` (stored parts only) into a `Transform` with the defaults filled in. `undefined` gives the identity. Anything else that is not a plain record (`isRecord`), or a part whose components are not finite numbers, throws `CorruptInput` with `file`, offset 0 and the reason `not an EngineTransform`.
  - `rotationMatrix` is `Rz(yaw) · Rx(pitch) · Ry(roll)` for column vectors, angles in degrees, each a right-handed rotation about its axis.
  - `applyTransform` is `position + R · (scale × point)`, the scale applied per component.
  - `headingOf` is the direction of the rotated local +X axis seen from above: `atan2(m[1][0], m[0][0])` in degrees, from 0 up to but not including 360.

- Produces, from `tools/fixtures/write-layer.ts`:

  ```ts
  export type Triple = readonly [number, number, number]      // x, y, z
  export interface FixtureArea {
    readonly name: string
    readonly guid: string
    readonly transform?: FixtureTransform       // the type of tools/fixtures/write-resource.ts
    readonly localPoints: ReadonlyArray<Triple>
    readonly worldPoints: ReadonlyArray<Triple>
    readonly boundingBox: { readonly min: Triple; readonly max: Triple }
    readonly texture?: string
    readonly height?: number
  }
  export interface FixtureEntity {
    readonly className: string
    readonly guid?: string
    readonly tags?: ReadonlyArray<string>
    readonly transform?: FixtureTransform
    readonly template?: string      // depot path of a .w2ent
    readonly texture?: string
    readonly areas?: ReadonlyArray<FixtureArea>
  }
  export function writeLayer(entities: ReadonlyArray<FixtureEntity>): Uint8Array
  export function writeTemplate(areas: ReadonlyArray<FixtureArea>): Uint8Array
  ```

  - `writeLayer` writes chunk 0 as a `CLayer`, then each entity as a child of chunk 0, each followed at once by its areas as chunks of class `CR4InteriorAreaComponent` whose parent is the entity. Chunk numbers therefore follow from the list.
  - `writeTemplate` writes chunk 0 as a `CEntityTemplate`, chunk 1 as a `CEntity` whose parent is chunk 0, then the areas with parent 1.
  - Only what is given is stored: an entity without `guid` has no `guid` property, a transform without `scale` stores no scale.
  - Both are one call of `writeResource`. Property types, as the game stores them, with the writer's value for each: `transform` is `prop("transform", "EngineTransform", { transform })`; `guid` is `CGUID`, the printed form; `tags` is `TagList`; `template` is `prop("template", "handle:CEntityTemplate", { import: n })`, with one entry per distinct path in the resource's `imports`, in order of first use, of class `CEntityTemplate` and flags 0; `texture` and `name` are `String`; `height` is `Float`; `localPoints` and `worldPoints` are `array:2,0,Vector` of `vector(x, y, z)`; `boundingBox` is `prop("boundingBox", "Box", { struct: [prop("Min", "Vector", vector(…)), prop("Max", "Vector", vector(…))] })`.
  - Every number a fixture stores in a `Float` must be exactly representable in 32 bits (a multiple of a small power of two), because the tests compare with `toEqual`. 22.75 is; 22.9 is not.

Three facts measured on build `5.0.0.1145604` with the research reader, used by the real-game test: 15,871 layers belong to `novigrad` (13,754 in the base game, 1,946 under `dlc/ep1/`, 95 under `dlc/dlc7/`, 36 under `dlc/dlc15/`, 34 under `dlc/bob/`, 6 under `dlc/dlc10/`); they hold 126,874 entities; 44,803 of those have a template.

- [ ] **Step 1: Write the failing test `tests/extraction/transform.test.ts`**

```ts
import { expect, test } from "vitest"
import type { Transform } from "../../tools/extract/layers.ts"
import { type Vec3, applyTransform, headingOf, multiply, rotationMatrix, transformOf } from "../../tools/extract/transform.ts"
import { caught } from "./helpers.ts"

const IDENTITY: Transform = { position: { x: 0, y: 0, z: 0 }, rotation: { roll: 0, pitch: 0, yaw: 0 }, scale: { x: 1, y: 1, z: 1 } }
const rotate = (rotation: Transform["rotation"], point: Vec3): Vec3 => applyTransform({ ...IDENTITY, rotation }, point)
const close = (actual: Vec3, expected: readonly [number, number, number], digits = 6): void => {
  expect(actual.x).toBeCloseTo(expected[0], digits)
  expect(actual.y).toBeCloseTo(expected[1], digits)
  expect(actual.z).toBeCloseTo(expected[2], digits)
}

test("yaw turns +X towards +Y", () => {
  close(rotate({ roll: 0, pitch: 0, yaw: 90 }, { x: 1, y: 0, z: 0 }), [0, 1, 0])
})

test("the rotation is Rz(yaw) · Rx(pitch) · Ry(roll)", () => {
  close(rotate({ roll: 90, pitch: 0, yaw: 90 }, { x: 0, y: 0, z: 1 }), [0, 1, 0])
  close(rotate({ roll: 90, pitch: 0, yaw: 90 }, { x: 1, y: 0, z: 0 }), [0, 0, -1])
  close(rotate({ roll: 0, pitch: 90, yaw: 90 }, { x: 0, y: 1, z: 0 }), [0, 0, 1])
  close(rotate({ roll: 0, pitch: 90, yaw: 90 }, { x: 0, y: 0, z: 1 }), [1, 0, 0])
})

test("scale is applied first, then rotation, then position", () => {
  const transform: Transform = { position: { x: 10, y: 20, z: 30 }, rotation: { roll: 0, pitch: 0, yaw: 90 }, scale: { x: 2, y: 3, z: 4 } }
  close(applyTransform(transform, { x: 1, y: 1, z: 1 }), [7, 22, 34])
})

// The Crow's Perch werewolf lair, from docs/data-sources.md: a tilted entity and its trigger component reproduce the outline the layer stores.
test("an entity and a component transform compose to the stored outline of a tilted cave", () => {
  const entity: Transform = {
    position: { x: -375.8627014160156, y: 542.002197265625, z: -12.6157 },
    rotation: { roll: 0, pitch: 10.259659767150879, yaw: 327.9185485839844 },
    scale: { x: 25.492568969726562, y: 38.727046966552734, z: 7.5274152755737305 },
  }
  const component: Transform = { ...IDENTITY, scale: { x: 2, y: 2, z: 2 } }
  const world = (x: number, y: number): Vec3 => applyTransform(entity, applyTransform(component, { x, y, z: 0 }))
  close(world(-0.5, -0.5), [-417.7024, 523.2534, -19.5133], 2)
  close(world(0.5, -0.5), [-374.503, 496.174, -19.5133], 2)
  close(world(0.5, 0.5), [-334.023, 560.751, -5.718], 2)
  close(world(-0.5, 0.5), [-377.2224, 587.8304, -5.718], 2)
})

test("headingOf is the direction of local +X, from 0 up to 360", () => {
  const yaw = (degrees: number) => rotationMatrix({ roll: 0, pitch: 0, yaw: degrees })
  expect(headingOf(yaw(0))).toBe(0)
  expect(headingOf(multiply(yaw(60), yaw(30)))).toBeCloseTo(90, 9)
  expect(headingOf(multiply(yaw(300), yaw(100)))).toBeCloseTo(40, 9)
  expect(headingOf(rotationMatrix({ roll: 0, pitch: 10.259659767150879, yaw: 327.9185485839844 }))).toBeCloseTo(327.9185485839844, 9)
})

test("transformOf fills in what a file does not store", () => {
  expect(transformOf(undefined, "a.w2l")).toEqual(IDENTITY)
  expect(transformOf({}, "a.w2l")).toEqual(IDENTITY)
  expect(transformOf({ position: { x: 1, y: 2, z: 3 }, rotation: { roll: 0, pitch: 0, yaw: 45 } }, "a.w2l")).toEqual({
    position: { x: 1, y: 2, z: 3 },
    rotation: { roll: 0, pitch: 0, yaw: 45 },
    scale: { x: 1, y: 1, z: 1 },
  })
})

test("transformOf refuses a value of another shape and names the file", () => {
  for (const value of ["transform", 7, { position: { x: "1", y: 2, z: 3 } }])
    expect(caught(() => transformOf(value, "levels/fixture_land/a.w2l"))).toMatchObject({ _tag: "CorruptInput", file: "levels/fixture_land/a.w2l" })
})
```

- [ ] **Step 2: Run the test to verify it fails**

Run: `pnpm test tests/extraction/transform.test.ts`
Expected: FAIL, cannot find `../../tools/extract/transform.ts`.

- [ ] **Step 3: Write `tools/extract/transform.ts` and the `Transform` type**

Create `tools/extract/layers.ts` with the two interfaces and the `LayerVisitor` type only; the functions come in Step 7. `transform.ts` imports `Transform` with `import type`, so the two files do not depend on each other at run time.

- [ ] **Step 4: Run the test to verify it passes**

Run: `pnpm test tests/extraction/transform.test.ts`
Expected: 7 tests pass.

- [ ] **Step 5: Write the failing test `tests/extraction/layers.test.ts`**

```ts
import { mkdirSync, writeFileSync } from "node:fs"
import { join } from "node:path"
import { expect, test } from "vitest"
import { type Game, gamePaths, openGame } from "../../tools/extract/game.ts"
import { type LayerEntity, readLayer, scanLayers, worldLayers } from "../../tools/extract/layers.ts"
import { vectorOf } from "../../tools/extract/stored-fields.ts"
import { writeBundle } from "../../tools/fixtures/write-bundle.ts"
import { type Triple, writeLayer } from "../../tools/fixtures/write-layer.ts"
import { caught, tempDir } from "./helpers.ts"

const CAVE = "C0000000-00000000-00000000-00000001"
const HUT = "A0000000-00000000-00000000-00000001"
const TRIGGER = "F0000000-00000000-00000000-000000FF"
const SQUARE: ReadonlyArray<Triple> = [[-0.5, -0.5, 0], [0.5, -0.5, 0], [0.5, 0.5, 0], [-0.5, 0.5, 0]]
const xyz = (x: number, y: number, z: number) => ({ x, y, z })

const LAYER = writeLayer([
  { className: "CEntity" },
  {
    className: "CR4InteriorAreaEntity",
    guid: CAVE,
    tags: ["fx_cave", "Cave Entrance"],
    transform: { position: xyz(-80, -100, -5), rotation: { roll: 1, pitch: 2, yaw: 90 }, scale: xyz(20, 30, 5) },
    texture: "fixture_cave",
    areas: [
      {
        name: "InteriorTrigger",
        guid: TRIGGER,
        transform: { scale: xyz(2, 2, 2) },
        localPoints: SQUARE,
        worldPoints: [[-50, -120, -5], [-50, -80, -5], [-110, -80, -5], [-110, -120, -5]],
        boundingBox: { min: [-110, -120, -5], max: [-50, -80, 5] },
        height: 1,
      },
    ],
  },
  { className: "CEntity", guid: HUT, transform: { position: xyz(-180, -80, 10) }, template: "fixtures/buildings/hut_interior.w2ent" },
])
const EMPTY = writeLayer([])

function gameWith(files: Readonly<Record<string, Uint8Array>>): Game {
  const root = tempDir("atlas-layers-")
  const bundles = gamePaths(root).bundles
  mkdirSync(bundles, { recursive: true })
  writeFileSync(join(bundles, "world.bundle"), writeBundle(Object.entries(files).map(([path, bytes]) => ({ path, bytes, compression: 1 as const }))))
  return openGame(root)
}

test("worldLayers takes the layers under levels/<dir>/, wherever that segment is", () => {
  const game = gameWith({
    "levels/fixture_land/caves/cave.w2l": LAYER,
    "dlc/ep1/levels/fixture_land/extra.w2l": EMPTY,
    "levels/fixture_land_winter/snow.w2l": EMPTY,
    "levels/other/else.w2l": EMPTY,
    "sublevels/fixture_land/not_a_level.w2l": EMPTY,
    "levels/fixture_land/notes.txt": new Uint8Array([1]),
  })
  const paths = (dirs: ReadonlyArray<string>): ReadonlyArray<string> => worldLayers(game, dirs).map((layer) => layer.entry.path)
  expect(paths(["fixture_land"])).toEqual(["dlc/ep1/levels/fixture_land/extra.w2l", "levels/fixture_land/caves/cave.w2l"])
  expect(paths(["fixture_land", "fixture_land_winter"])).toEqual([
    "dlc/ep1/levels/fixture_land/extra.w2l",
    "levels/fixture_land/caves/cave.w2l",
    "levels/fixture_land_winter/snow.w2l",
  ])
  expect(paths(["nowhere"])).toEqual([])
  game.close()
})

test("readLayer returns the placed entities with defaults, stored values and their components", () => {
  const game = gameWith({ "levels/fixture_land/caves/cave.w2l": LAYER })
  const [layer] = worldLayers(game, ["fixture_land"])
  const [bare, cave, hut, ...rest] = readLayer(game, layer!)
  expect(rest).toEqual([])
  expect(bare).toMatchObject({
    layer: "levels/fixture_land/caves/cave.w2l",
    bundle: "world.bundle",
    chunk: 1,
    className: "CEntity",
    guid: "",
    tags: [],
    transform: { position: { x: 0, y: 0, z: 0 }, rotation: { roll: 0, pitch: 0, yaw: 0 }, scale: { x: 1, y: 1, z: 1 } },
    components: [],
  })
  expect(bare!.template).toBeUndefined()
  expect(cave).toMatchObject({
    chunk: 2,
    className: "CR4InteriorAreaEntity",
    guid: CAVE,
    tags: ["fx_cave", "Cave Entrance"],
    transform: { position: { x: -80, y: -100, z: -5 }, rotation: { roll: 1, pitch: 2, yaw: 90 }, scale: { x: 20, y: 30, z: 5 } },
  })
  expect(cave!.properties["texture"]).toBe("fixture_cave")
  expect(cave!.components.map((component) => [component.index, component.className, component.parent])).toEqual([[3, "CR4InteriorAreaComponent", 2]])
  const area = cave!.components[0]!.properties
  expect([area["name"], area["guid"], area["height"]]).toEqual(["InteriorTrigger", TRIGGER, 1])
  const points = area["worldPoints"]
  expect(Array.isArray(points) ? points.map(vectorOf) : points).toEqual([
    { x: -50, y: -120, z: -5 },
    { x: -50, y: -80, z: -5 },
    { x: -110, y: -80, z: -5 },
    { x: -110, y: -120, z: -5 },
  ])
  expect(hut).toMatchObject({ chunk: 4, guid: HUT, template: "fixtures/buildings/hut_interior.w2ent", transform: { position: { x: -180, y: -80, z: 10 }, scale: { x: 1, y: 1, z: 1 } } })
  game.close()
})

test("scanLayers reads each layer once and hands it to every visitor in path order", () => {
  const game = gameWith({ "levels/fixture_land/caves/cave.w2l": LAYER, "levels/fixture_land/a_empty.w2l": EMPTY, "levels/other/else.w2l": LAYER })
  const seen: Array<string> = []
  const counts: Array<number> = []
  const count = scanLayers(game, ["fixture_land"], [
    (entities, layer) => seen.push(`${layer.entry.path}:${entities.length}`),
    (entities: ReadonlyArray<LayerEntity>) => counts.push(entities.length),
  ])
  expect(count).toBe(2)
  expect(seen).toEqual(["levels/fixture_land/a_empty.w2l:0", "levels/fixture_land/caves/cave.w2l:3"])
  expect(counts).toEqual([0, 3])
  game.close()
})

test("a truncated layer stops the scan with the layer named", () => {
  const game = gameWith({ "levels/fixture_land/broken.w2l": LAYER.subarray(0, 40) })
  expect(caught(() => scanLayers(game, ["fixture_land"], []))).toMatchObject({ _tag: "CorruptInput", file: "levels/fixture_land/broken.w2l" })
  game.close()
})
```

Add this test to `tests/extraction/stored-fields.test.ts`:

```ts
test("importPathOrNone reads a reference to an import and passes over one to a chunk", () => {
  const fields = storedFields("levels/fixture_land/a.w2l", "chunk 2", {
    template: { import: "fixtures/buildings/hut_interior.w2ent", className: "CEntityTemplate" },
    none: null,
    local: { chunk: 3 },
    raw: new RawValue("handle:CEntityTemplate", Uint8Array.of(1), "cut short"),
  })
  expect(fields.importPathOrNone("template")).toBe("fixtures/buildings/hut_interior.w2ent")
  expect(fields.importPathOrNone("none")).toBeUndefined()
  expect(fields.importPathOrNone("local")).toBeUndefined()
  expect(fields.importPathOrNone("missing")).toBeUndefined()
  expect(caught(() => fields.importPathOrNone("raw"))).toMatchObject({
    _tag: "CorruptInput",
    file: "levels/fixture_land/a.w2l",
    reason: "chunk 2: raw is not a reference to an import",
  })
})
```

- [ ] **Step 6: Run the tests to verify they fail**

Run: `pnpm test tests/extraction/layers.test.ts tests/extraction/stored-fields.test.ts`
Expected: FAIL, cannot find `../../tools/fixtures/write-layer.ts`, and `fields.importPathOrNone` is not a function.

- [ ] **Step 7: Write `importPathOrNone`, `tools/fixtures/write-layer.ts` and the three functions in `tools/extract/layers.ts`**

`readLayer` calls `parseResource(game.read(layer.entry.path), layer.entry.path)`, `chunkFields(resource, chunk)` and `transformOf(chunk.properties["transform"], layer.entry.path)`.

- [ ] **Step 8: Run the tests to verify they pass**

Run: `pnpm test tests/extraction/layers.test.ts tests/extraction/transform.test.ts tests/extraction/stored-fields.test.ts`
Expected: 18 tests pass: 4 in `layers.test.ts`, 7 in `transform.test.ts`, and 7 in `stored-fields.test.ts`, the six of Plan 02 and the new one.

- [ ] **Step 9: Add the real layers to `tests/extraction/real-game.test.ts`**

Inside the `describe` block, with `scanLayers` imported:

```ts
test("the layers of Velen and Novigrad", { timeout: 300_000 }, () => {
  const game = openGame(root!)
  let entities = 0
  let templated = 0
  const layers = scanLayers(game, ["novigrad"], [
    (list) => {
      entities += list.length
      templated += list.filter((entity) => entity.template !== undefined).length
    },
  ])
  expect([layers, entities, templated]).toEqual([15871, 126874, 44803])
  game.close()
})
```

Run, with the game root set: `pnpm test tests/extraction/real-game.test.ts`
Expected: this test passes with the earlier ones. If the layer count is right and the entity count is not, compare the rule "parent chunk has class `CLayer`" with the "What marks an interior" part of the data sources document before changing anything.

- [ ] **Step 10: Run the checks and commit**

Run: `pnpm test && pnpm run typecheck && pnpm run lint && pnpm run format:check`
Expected: all pass.

```bash
git add tools/extract/transform.ts tools/extract/layers.ts tools/extract/stored-fields.ts tools/fixtures/write-layer.ts tests/extraction/transform.test.ts tests/extraction/layers.test.ts tests/extraction/stored-fields.test.ts tests/extraction/real-game.test.ts
git commit -m "feat: scan world layers for placed entities"
```

---

### Task 3: The interior schema, floor geometry and the index builder

Rules: [data sources](../../data-sources.md), section Interiors, parts "The join" and "From world position to picture pixel". This task is pure: its tests build entities by hand and need no game files.

**As built (commits d201903, 8ab212c, 976e17c, 3d7ce85, ed881c7).** Later tasks build on this state, not on the text below where the two differ:
- `StoredFields` gains `finite(field)`: a stored finite number, `undefined` when not stored, and `CorruptInput` with the reason `<where>: <field> is not a finite number` for NaN, an infinity or another type. `number` keeps passing NaN and the infinities, because Plan 03's map settings accept an infinite visible value on purpose. `interiors.ts` reads X, Y, Z and `height` through `finite`.
- `chunkFields(resource, chunk)` takes any object with a `file` (`Pick<Resource, "file">`); an area's fields are `chunkFields({ file }, area)`, `file` being the layer, or the template for an area from a template.
- An area without a stored `guid` gets `""`, as `LayerEntity.guid` does, so its floor ID is `<interior ID>.`, numbered `~1`, `~2` when one interior has two.
- A source with `fromTemplate` whose entity names no template throws `CorruptInput` naming the layer when it has areas; without areas both functions accept it.
- `tests/builders.ts` holds `featureJson` and `feature` and imports only `effect` and the schemas: no `ol`, no React, nothing Node-side. Task 13 adds the interior builders.

**Files:**
- Modify: `src/data/schema.ts`, `.oxlintrc.json` (add `src/interiors/model.ts` to the override that forbids `ol` imports)
- Create: `src/interiors/model.ts`, `tools/extract/interiors.ts`
- Create, a shared test module: `tests/builders.ts` (the Global Constraints; `feature` moves there from Plan 03's test, Step 6)
- Modify, a test of Plan 03: `tests/tiles/control-points.test.ts`
- Test: `tests/interiors/model.test.ts`, `tests/extraction/interior-index.test.ts`

**Interfaces:**
- Consumes: `LayerEntity`, `Transform` from Task 2; `transformOf`, `rotationMatrix`, `multiply`, `applyTransform`, `headingOf` from Task 2; `Cr2wChunk` from `tools/extract/cr2w.ts`; `storedFields`, `StoredFields` from `tools/extract/stored-fields.ts`; `expansionOf` from `tools/extract/regions.ts`; `CorruptInput`; `Feature`, `FeatureId`, `FloorId`, `RegionId`, `SourceRef`, `Expansion`, `WorldPoint`, `WorldPosition`, `WorldMetres` from `src/data/schema.ts`.
- Produces, in `src/data/schema.ts`, each an Effect schema with a type of the same name:
  - `InteriorId`: a brand on strings.
  - `FloorImage`: `path: string` (relative to the region manifest's folder, the base the app resolves it against), `width` and `height` in pixels, each a positive integer (`Schema.Int.check(Schema.isGreaterThan(0))`).
  - `InteriorFloor`: `id: FloorId`, `name: string` (the game's picture name, `""` when the area has none), optional `image: FloorImage`, `centre: WorldPoint`, `yaw: Schema.Finite` in degrees, `metresPerPixel: Schema.Finite`, `footprint: ReadonlyArray<WorldPoint>`, `minZ: WorldMetres`, `maxZ: WorldMetres`. A floor without `image` is unmapped.
  - `InteriorEntrance`: `featureId: FeatureId`, `floorId: FloorId`, `position: WorldPosition`, `link` literal `inside` or `nearest`, `distance: Schema.Finite` in metres, 0 for `inside`.
  - `Interior`: `id: InteriorId`, `kind` literal `entity` or `component`, `tags: ReadonlyArray<string>`, `position: WorldPosition`, `expansion: Expansion`, `floors: ReadonlyArray<InteriorFloor>`, `entrances: ReadonlyArray<InteriorEntrance>`, `source: SourceRef`, `evidence: { placement: "entity-position" | "component-position"; footprint: "stored" | "computed"; entrances: "position" }`.
  - `InteriorIndex`: `region: RegionId`, `interiors: ReadonlyArray<Interior>`.
- Produces, from `src/interiors/model.ts`:

  ```ts
  export type MappedFloor = InteriorFloor & { readonly image: FloorImage }
  export interface PlanePoint { readonly x: number; readonly y: number }
  export interface FloorPixel { readonly u: number; readonly v: number }   // u to the right, v down, from the picture's top-left corner
  export function isMapped(floor: InteriorFloor): floor is MappedFloor
  export function pointInPolygon(polygon: ReadonlyArray<PlanePoint>, point: PlanePoint): boolean
  export function distanceToPolygon(polygon: ReadonlyArray<PlanePoint>, point: PlanePoint): number
  export function worldToFloor(floor: MappedFloor, point: PlanePoint): FloorPixel
  export function floorToWorld(floor: MappedFloor, pixel: FloorPixel): PlanePoint
  export function locateFloor(index: InteriorIndex, position: { readonly x: number; readonly y: number; readonly z: number }): InteriorFloor | undefined
  export function findFloor(index: InteriorIndex, floor: FloorId): { readonly interior: Interior; readonly floor: InteriorFloor; readonly number: number } | undefined
  export function entranceFloors(index: InteriorIndex): ReadonlyMap<FeatureId, FloorId>
  ```

  - `pointInPolygon` is ray casting on the closed outline. `distanceToPolygon` is 0 inside and otherwise the distance to the nearest edge.
  - `worldToFloor`, with `w` and `h` the picture's size, `mpp` its metres per pixel and `yaw` in radians:

    ```
    dx = x − centre.x        dy = y − centre.y
    a  =  dx · cos(yaw) + dy · sin(yaw)
    b  = −dx · sin(yaw) + dy · cos(yaw)
    u  = w / 2 + a / mpp     v = h / 2 − b / mpp
    ```

    `floorToWorld` is its inverse: `a = (u − w / 2) · mpp`, `b = −(v − h / 2) · mpp`, `x = centre.x + a · cos(yaw) − b · sin(yaw)`, `y = centre.y + a · sin(yaw) + b · cos(yaw)`.
  - `locateFloor` returns the floor whose footprint contains the point and whose `minZ` to `maxZ` contains `z`, both ends included. Of several it returns the one with the smallest `maxZ − minZ`, then the smallest `id`.
  - `findFloor` also returns the floor's `number`: 1 for the first floor of its interior, in stored order.
  - `entranceFloors` maps each linked entrance pin to one floor: an `inside` link before a `nearest` one, then the smaller `distance`, then the smaller `floorId`.
  - This file imports only `src/data/schema.ts` types, so the extractor can use it.

- Produces, from `tools/extract/interiors.ts`:

  ```ts
  export const ENTRANCE_NEAREST_METRES = 15
  export const DEFAULT_AREA_HEIGHT = 2
  export interface InteriorSource {
    readonly entity: LayerEntity
    readonly areas: ReadonlyArray<Cr2wChunk>     // its CR4InteriorAreaComponent chunks: its own, or its template's
    readonly fromTemplate: boolean
    readonly layerHash: string                   // contentHash of the layer's bytes
  }
  export interface InteriorBuildInput {
    readonly region: RegionId
    readonly metresPerPixel: number
    readonly sources: ReadonlyArray<InteriorSource>
    readonly entrances: ReadonlyArray<Feature>   // the region's features; only pin type Entrance is used
    readonly imageOf: (textureName: string) => FloorImage | undefined
  }
  export interface InteriorBuildResult {
    readonly index: InteriorIndex
    readonly duplicates: ReadonlyArray<{ readonly guid: string; readonly ids: ReadonlyArray<InteriorId> }>
    readonly unmapped: ReadonlyArray<{ readonly floor: FloorId; readonly name: string; readonly reason: "missing-texture" | "no-texture-name" }>
    readonly unlinkedEntrances: ReadonlyArray<FeatureId>
  }
  export function textureNames(sources: ReadonlyArray<InteriorSource>): ReadonlyArray<string>
  export function buildInteriorIndex(input: InteriorBuildInput): InteriorBuildResult
  ```

The rules `buildInteriorIndex` follows. `Te`, `Re`, `Se` are the entity's transform; `Tc`, `Rc`, `Sc` the area's own `transform` property read with `transformOf`. The entity's properties are read through ``storedFields(entity.layer, `chunk ${entity.chunk}`, entity.properties)``, and an area's through `chunkFields({ file }, area)` (as built), where `file` is the layer, or the template for an area from a template. A missing field gives the default the table states; a field stored with another type throws `CorruptInput`, as every `StoredFields` accessor does.

| What | Rule |
|---|---|
| Kind | `entity` when the entity's class is `CR4InteriorAreaEntity`, otherwise `component` |
| Picture name | Entity kind: the entity's `string("texture") ?? ""`. Component kind: the area's `string("texture") ?? ""` |
| Centre and yaw, entity kind | The entity's position X and Y; yaw 0. The entity's own rotation is not used. Evidence `entity-position` |
| Centre and yaw, component kind | `applyTransform(entity, Tc)` X and Y; yaw `headingOf(multiply(Re, Rc))`. Evidence `component-position` |
| Footprint and height, not from a template | The area's `records("worldPoints")`, X and Y of each read with `finite("X") ?? 0` and `finite("Y") ?? 0` (as built; `number` would let NaN through); `minZ` and `maxZ` are the Z of `struct("boundingBox")`'s `vector("Min")` and `vector("Max")`. Evidence `stored`. Fewer than three `worldPoints`, or no `boundingBox`, throws `CorruptInput` with the layer as `file`, offset 0 |
| Footprint and height, from a template | Each of the area's `records("localPoints")`, read like `worldPoints` with Z as well, through `applyTransform(entity, applyTransform(area, point))`; `minZ` is the least Z of those points, `maxZ` the greatest plus `height × Sc.z × Se.z`, with `height` the area's `finite("height") ?? DEFAULT_AREA_HEIGHT`. The template's own `worldPoints` are in template space and are ignored. Evidence `computed`. Fewer than three `localPoints` throws `CorruptInput` with the template as `file` |
| Interior ID | The entity's GUID. Sources are sorted by layer path, then entity chunk. When several share a GUID, every one of them gets `~1`, `~2` and so on in that order, and the group is listed in `duplicates` |
| Floor order and ID | Floors are sorted by `minZ`, then `maxZ`, then the area's chunk number. The ID is `<interior ID>.<area GUID>`. When two floors of one interior share the area GUID they get `~1`, `~2` in that order |
| Picture | `imageOf(name)` for a non-empty name. Without a name the floor is unmapped with reason `no-texture-name`; with a name `imageOf` does not know, `missing-texture` |
| Entrances | For each feature of pin type `Entrance`, against every floor: `inside` is `pointInPolygon` on the footprint; `dz` is how far the pin's Z lies outside `minZ` to `maxZ`, 0 inside it; `d = hypot(inside ? 0 : distanceToPolygon, dz)`. The pin gets an `inside` link to every floor with `inside` and `dz = 0`. With no such floor it gets one `nearest` link to the floor with the smallest `d`, ties to the smaller floor ID, if that `d` is at most `ENTRANCE_NEAREST_METRES`. Otherwise it is listed in `unlinkedEntrances`. `distance` is `d` rounded to the millimetre |
| Other fields | `position` is the entity's; `tags` the entity's; `expansion` is `expansionOf(layer)`; `source` is the bundle, the layer path, the entity chunk as `recordIndex`, and `layerHash` |
| Order of the output | Interiors by ID, an interior's entrances by `featureId` then `floorId`, `unmapped` by floor, `unlinkedEntrances` and `duplicates` ascending. Strings compare by code unit |

`textureNames` returns the distinct non-empty picture names of all areas, sorted.

A GUID is a hex string with hyphens, so `.` and `~` cannot occur in one and an ID can be split again. Area GUIDs alone are not IDs: in Velen and Novigrad 260 `InteriorTrigger` components share one.

- [ ] **Step 1: Add the six schemas to `src/data/schema.ts`**

Write them from the Interfaces block, in the style of the file. `image` uses `Schema.optionalKey`.

- [ ] **Step 2: Write the failing test `tests/interiors/model.test.ts`**

```ts
import { Schema } from "effect"
import { expect, test } from "vitest"
import { FloorId, Interior, InteriorEntrance, InteriorFloor, InteriorIndex } from "../../src/data/schema.ts"
import { distanceToPolygon, entranceFloors, findFloor, floorToWorld, isMapped, locateFloor, pointInPolygon, worldToFloor } from "../../src/interiors/model.ts"

const rect = (minX: number, minY: number, maxX: number, maxY: number) => [
  { x: minX, y: minY },
  { x: maxX, y: minY },
  { x: maxX, y: maxY },
  { x: minX, y: maxY },
]
const CAVE = { id: "cave.t", name: "fixture_cave", centre: { x: -80, y: -100 }, yaw: 0, metresPerPixel: 0.125, footprint: rect(-110, -120, -50, -80), minZ: -5, maxZ: 5, image: { path: "floors-0/fixture_cave.webp", width: 480, height: 320 } }
const HUT_B = { id: "hutb.f", name: "fixture_hut", centre: { x: -140, y: -79 }, yaw: 90, metresPerPixel: 0.125, footprint: [{ x: -137, y: -83 }, { x: -137, y: -75 }, { x: -143, y: -75 }, { x: -143, y: -83 }], minZ: 12, maxZ: 15, image: { path: "floors-0/fixture_hut.webp", width: 64, height: 48 } }
const HOUSE_1 = { id: "house.1", name: "fixture_house_1", centre: { x: -100, y: -150 }, yaw: 90, metresPerPixel: 0.125, footprint: rect(-103, -153, -97, -147), minZ: 20, maxZ: 22.75, image: { path: "floors-0/fixture_house_1.webp", width: 48, height: 48 } }
const HOUSE_2 = { id: "house.2", name: "fixture_house_2", centre: { x: -100, y: -150 }, yaw: 90, metresPerPixel: 0.125, footprint: rect(-104, -154, -96, -146), minZ: 23, maxZ: 26, image: { path: "floors-0/fixture_house_2.webp", width: 64, height: 64 } }
const LOST = { id: "lost.t", name: "fixture_missing", centre: { x: -180, y: -180 }, yaw: 0, metresPerPixel: 0.125, footprint: rect(-190, -190, -170, -170), minZ: 0, maxZ: 4 }

const entrance = (tag: string, floorId: string, link: "inside" | "nearest", distance: number): typeof InteriorEntrance.Encoded => ({ featureId: `fixture-land/Entrance/${tag}`, floorId, position: { x: 0, y: 0, z: 0 }, link, distance })
const interior = (id: string, floors: ReadonlyArray<typeof InteriorFloor.Encoded>, entrances: ReadonlyArray<typeof InteriorEntrance.Encoded> = []): typeof Interior.Encoded => ({
  id,
  kind: "component",
  tags: [],
  position: { x: 0, y: 0, z: 0 },
  expansion: "base",
  floors,
  entrances,
  source: { bundle: "startup.bundle", depotPath: "levels/fixture_land/a.w2l", recordIndex: 1, contentHash: "0123456789abcdef" },
  evidence: { placement: "component-position", footprint: "stored", entrances: "position" },
})
const index = (interiors: ReadonlyArray<typeof Interior.Encoded>): InteriorIndex => Schema.decodeSync(InteriorIndex)({ region: "fixture-land", interiors })
const INDEX = index([
  interior("cave", [CAVE], [entrance("both", "cave.t", "nearest", 4), entrance("far", "cave.t", "nearest", 10)]),
  interior("house", [HOUSE_1, HOUSE_2], [entrance("both", "house.1", "inside", 0), entrance("twice", "house.2", "inside", 0), entrance("twice", "house.1", "inside", 0)]),
  interior("hutb", [HUT_B]),
  interior("lost", [LOST]),
])
const mapped = (value: typeof InteriorFloor.Encoded) => {
  const floor = Schema.decodeSync(InteriorFloor)(value)
  if (!isMapped(floor)) throw new Error("the test floor has no image")
  return floor
}

test("pointInPolygon handles a rectangle and a concave outline", () => {
  const cave = rect(-110, -120, -50, -80)
  expect(pointInPolygon(cave, { x: -108, y: -100 })).toBe(true)
  expect(pointInPolygon(cave, { x: -80, y: -74 })).toBe(false)
  const ell = [{ x: 0, y: 0 }, { x: 4, y: 0 }, { x: 4, y: 2 }, { x: 2, y: 2 }, { x: 2, y: 4 }, { x: 0, y: 4 }]
  expect(pointInPolygon(ell, { x: 1, y: 3 })).toBe(true)
  expect(pointInPolygon(ell, { x: 3, y: 1 })).toBe(true)
  expect(pointInPolygon(ell, { x: 3, y: 3 })).toBe(false)
})

test("distanceToPolygon is 0 inside and the distance to the nearest edge outside", () => {
  const cave = rect(-110, -120, -50, -80)
  expect(distanceToPolygon(cave, { x: -108, y: -100 })).toBe(0)
  expect(distanceToPolygon(cave, { x: -80, y: -74 })).toBeCloseTo(6, 9)
  expect(distanceToPolygon(cave, { x: -47, y: -76 })).toBeCloseTo(5, 9)
})

test("worldToFloor puts a world point on the picture, with u right and v down", () => {
  const at = (floor: typeof InteriorFloor.Encoded, x: number, y: number) => {
    const pixel = worldToFloor(mapped(floor), { x, y })
    return [Math.round(pixel.u * 1e6) / 1e6 + 0, Math.round(pixel.v * 1e6) / 1e6 + 0]
  }
  expect(at(CAVE, -108, -100)).toEqual([16, 160])
  expect(at(CAVE, -80, -74)).toEqual([240, -48])
  expect(at(HUT_B, -140, -79)).toEqual([32, 24])
  expect(at(HUT_B, -137, -83)).toEqual([0, 48])
  expect(at(HUT_B, -143, -75)).toEqual([64, 0])
  expect(at(HOUSE_1, -100, -152)).toEqual([8, 24])
})

test("floorToWorld is the inverse", () => {
  const corner = floorToWorld(mapped(HUT_B), { u: 0, v: 48 })
  expect(corner.x).toBeCloseTo(-137, 9)
  expect(corner.y).toBeCloseTo(-83, 9)
  const opposite = floorToWorld(mapped(HUT_B), { u: 64, v: 0 })
  expect(opposite.x).toBeCloseTo(-143, 9)
  expect(opposite.y).toBeCloseTo(-75, 9)
})

// From docs/data-sources.md: the entrance pin of the Crow's Perch werewolf lair lands on the north-west tip of the drawn cave.
test("the werewolf lair's entrance pin maps to pixel (397.9, 171.2) of its picture", () => {
  const lair = mapped({ id: "lair", name: "novigrad_cp10_werewolf_lair", centre: { x: -375.8627014160156, y: 542.002197265625 }, yaw: 0, metresPerPixel: 0.091552734375, footprint: rect(-420, 495, -330, 590), minZ: -19.5133, maxZ: 9.3368, image: { path: "floors-0/novigrad_cp10_werewolf_lair.webp", width: 992, height: 992 } })
  const pixel = worldToFloor(lair, { x: -384.84429931640625, y: 571.7430419921875 })
  expect(pixel.u).toBeCloseTo(397.897, 2)
  expect(pixel.v).toBeCloseTo(171.151, 2)
})

test("locateFloor tells stacked floors apart by height", () => {
  expect(locateFloor(INDEX, { x: -100, y: -150, z: 21 })?.id).toBe("house.1")
  expect(locateFloor(INDEX, { x: -100, y: -150, z: 24 })?.id).toBe("house.2")
  expect(locateFloor(INDEX, { x: -100, y: -150, z: 22.9 })).toBeUndefined()
  expect(locateFloor(INDEX, { x: -100, y: -150, z: 23 })?.id).toBe("house.2")
  expect(locateFloor(INDEX, { x: -103.5, y: -150, z: 24 })?.id).toBe("house.2")
  expect(locateFloor(INDEX, { x: -103.5, y: -150, z: 21 })).toBeUndefined()
  expect(locateFloor(INDEX, { x: 0, y: 0, z: 0 })).toBeUndefined()
  expect(isMapped(locateFloor(INDEX, { x: -180, y: -180, z: 1 })!)).toBe(false)
})

test("where volumes overlap, locateFloor takes the one with the smaller height range", () => {
  const tall = { ...CAVE, id: "tall", minZ: 0, maxZ: 10 }
  const low = { ...CAVE, id: "low", minZ: 2, maxZ: 5 }
  const overlapping = index([interior("a", [tall]), interior("b", [low])])
  expect(locateFloor(overlapping, { x: -80, y: -100, z: 3 })?.id).toBe("low")
  expect(locateFloor(overlapping, { x: -80, y: -100, z: 8 })?.id).toBe("tall")
})

test("findFloor returns the interior and the floor's number; entranceFloors picks one floor per pin", () => {
  const found = findFloor(INDEX, Schema.decodeSync(FloorId)("house.2"))
  expect([found?.interior.id, found?.floor.id, found?.number]).toEqual(["house", "house.2", 2])
  expect(findFloor(INDEX, Schema.decodeSync(FloorId)("nowhere"))).toBeUndefined()
  expect([...entranceFloors(INDEX)]).toEqual([
    ["fixture-land/Entrance/both", "house.1"],
    ["fixture-land/Entrance/far", "cave.t"],
    ["fixture-land/Entrance/twice", "house.1"],
  ])
})
```

- [ ] **Step 3: Run the test to verify it fails**

Run: `pnpm test tests/interiors/model.test.ts`
Expected: FAIL, cannot find `../../src/interiors/model.ts`.

- [ ] **Step 4: Write `src/interiors/model.ts`**

`entranceFloors` returns its entries sorted by feature ID.

- [ ] **Step 5: Run the test to verify it passes**

Run: `pnpm test tests/interiors/model.test.ts`
Expected: 8 tests pass.

- [ ] **Step 6: Write the failing test `tests/extraction/interior-index.test.ts`**

This is the second test file that builds decoded pins; Plan 03's `tests/tiles/control-points.test.ts` is the first. Move that builder into the new shared module `tests/builders.ts` (the Global Constraints), in a form every later test can use:

```ts
// Data builders shared by the unit and browser tests. No `node:` imports and no browser globals;
// app-free: it imports nothing but `effect` and the schemas.
import { Schema } from "effect"
import { Feature } from "../src/data/schema.ts"

interface PinOptions {
  readonly z?: number
  readonly expansion?: Feature["expansion"]
  readonly nameStringId?: string
}

/** A pin of the fixture region, encoded as the features file holds it. */
export const featureJson = (tag: string, pinType: string, x = 0, y = 0, { z = 0, expansion = "base", nameStringId }: PinOptions = {}): typeof Feature.Encoded => ({
  id: `fixture-land/${pinType}/${tag}`,
  sourceTag: tag,
  kind: "pin",
  pinType,
  position: { x, y, z },
  ...(nameStringId === undefined ? {} : { nameStringId }),
  expansion,
  source: { bundle: "startup.bundle", depotPath: "game/hub_pins/fixture_land.w2em", recordIndex: 0, contentHash: "0123456789abcdef" },
})

/** The same pin, decoded. */
export const feature = (...args: Parameters<typeof featureJson>): Feature => Schema.decodeSync(Feature)(featureJson(...args))
```

In `tests/tiles/control-points.test.ts`, delete the local `feature` and the now unused `Schema` import (`Feature` stays, as a type import, for `pointsOf`), import `feature` from `../builders.ts`, and keep the three call sites through one local line: `const crossing = (pinType: string) => feature("fixture_crossing", pinType, 100, 50, { z: 5 })`, with `feature("Harbor")` and `feature("RoadSign")` becoming `crossing("Harbor")` and `crossing("RoadSign")`. Its tests still pass unchanged.

```ts
import { Schema } from "effect"
import { expect, test } from "vitest"
import { Feature, InteriorIndex, RegionId } from "../../src/data/schema.ts"
import type { Cr2wChunk } from "../../tools/extract/cr2w.ts"
import { type InteriorSource, buildInteriorIndex, textureNames } from "../../tools/extract/interiors.ts"
import type { LayerEntity, Transform } from "../../tools/extract/layers.ts"
import { feature } from "../builders.ts"
import { caught } from "./helpers.ts"

const REGION = Schema.decodeSync(RegionId)("fixture-land")
const HUT_A = "A0000000-00000000-00000000-00000001"
const HUT_B = "A0000000-00000000-00000000-00000002"
const HOUSE = "B0000000-00000000-00000000-00000001"
const CAVE = "C0000000-00000000-00000000-00000001"
const LOST = "D0000000-00000000-00000000-00000001"
const HUT_FLOOR = "E0000000-00000000-00000000-00000001"
const HOUSE_FLOOR_1 = "E0000000-00000000-00000000-00000002"
const HOUSE_FLOOR_2 = "E0000000-00000000-00000000-00000003"
const TRIGGER = "F0000000-00000000-00000000-000000FF"
const TEMPLATE = "fixtures/buildings/hut_interior.w2ent"
const HUTS = "levels/fixture_land/town/huts.w2l"
const HOUSES = "levels/fixture_land/town/house.w2l"
const CAVES = "levels/fixture_land/caves/cave.w2l"

type Triple = readonly [number, number, number]
const xyz = ([x, y, z]: Triple) => ({ x, y, z })
const vector = ([x, y, z]: Triple) => ({ X: x, Y: y, Z: z, W: 1 })
const transform = (position: Triple, yaw = 0, scale: Triple = [1, 1, 1]): Transform => ({ position: xyz(position), rotation: { roll: 0, pitch: 0, yaw }, scale: xyz(scale) })
const UNIT_SQUARE = ([[-0.5, -0.5, 0], [0.5, -0.5, 0], [0.5, 0.5, 0], [-0.5, 0.5, 0]] as const).map(vector)
const rectAt = (minX: number, minY: number, maxX: number, maxY: number, z: number): ReadonlyArray<Triple> => [[minX, minY, z], [maxX, minY, z], [maxX, maxY, z], [minX, maxY, z]]
const stored = (points: ReadonlyArray<Triple>, minZ: number, maxZ: number) => ({
  worldPoints: points.map(vector),
  boundingBox: { Min: vector([0, 0, minZ]), Max: vector([0, 0, maxZ]) },
})
const area = (index: number, guid: string, properties: Readonly<Record<string, unknown>>): Cr2wChunk => ({
  index,
  className: "CR4InteriorAreaComponent",
  parent: 1,
  properties: { guid, localPoints: UNIT_SQUARE, ...properties },
  tail: new Uint8Array(0),
})
const entity = (fields: Partial<LayerEntity> & Pick<LayerEntity, "guid" | "layer">): LayerEntity => ({
  bundle: "startup.bundle",
  chunk: 1,
  className: "CEntity",
  tags: [],
  transform: transform([0, 0, 0]),
  template: undefined,
  properties: {},
  components: [],
  ...fields,
})
const source = (placed: LayerEntity, areas: ReadonlyArray<Cr2wChunk>, fromTemplate = false): InteriorSource => ({ entity: placed, areas, fromTemplate, layerHash: "0123456789abcdef" })

// One template with one floor: a box 8 m by 6 m, 3 m high, whose centre is 1 m along the entity's +X.
const HUT_AREA = area(2, HUT_FLOOR, {
  transform: { position: xyz([1, 0, 0]), scale: xyz([8, 6, 1]) },
  ...stored(rectAt(-3, -3, 5, 3, 0), 0, 3), // template space: must not be used
  height: 3,
  texture: "fixture_hut",
})
const hutA = source(entity({ guid: HUT_A, layer: HUTS, chunk: 1, transform: transform([-180, -80, 10]), template: TEMPLATE }), [HUT_AREA], true)
const hutB = source(entity({ guid: HUT_B, layer: HUTS, chunk: 2, transform: transform([-140, -80, 12], 90), template: TEMPLATE }), [HUT_AREA], true)
// Two floors, given upper floor first. The entity is turned 60 degrees and each area 30 more.
const house = source(entity({ guid: HOUSE, layer: HOUSES, transform: transform([-100, -150, 20], 60), tags: ["fx_house"] }), [
  area(3, HOUSE_FLOOR_2, { transform: { position: xyz([0, 0, 3]), rotation: { roll: 0, pitch: 0, yaw: 30 } }, ...stored(rectAt(-104, -154, -96, -146, 23), 23, 26), texture: "fixture_house_2" }),
  area(2, HOUSE_FLOOR_1, { transform: { rotation: { roll: 0, pitch: 0, yaw: 30 } }, ...stored(rectAt(-103, -153, -97, -147, 20), 20, 22.75), texture: "fixture_house_1" }),
])
// An entity-kind cave: the entity is turned 90 degrees, and the picture must not be.
const cave = source(
  entity({ guid: CAVE, layer: CAVES, chunk: 1, className: "CR4InteriorAreaEntity", transform: transform([-80, -100, -5], 90, [20, 30, 5]), properties: { texture: "fixture_cave" } }),
  [area(2, TRIGGER, { transform: { scale: xyz([2, 2, 2]) }, ...stored([[-50, -120, -5], [-50, -80, -5], [-110, -80, -5], [-110, -120, -5]], -5, 5), height: 1 })],
)
const lost = source(
  entity({ guid: LOST, layer: CAVES, chunk: 3, className: "CR4InteriorAreaEntity", transform: transform([-180, -180, 0]), properties: { texture: "fixture_missing" } }),
  [area(4, TRIGGER, { ...stored(rectAt(-190, -190, -170, -170, 0), 0, 4) })],
)

const SIZES: Readonly<Record<string, readonly [number, number]>> = { fixture_hut: [64, 48], fixture_house_1: [48, 48], fixture_house_2: [64, 64], fixture_cave: [480, 320] }
const imageOf = (name: string) => {
  const size = SIZES[name]
  return size === undefined ? undefined : { path: `floors-0000000000000000/${name}.webp`, width: size[0], height: size[1] }
}
const PINS = [
  feature("fixture_cave_mouth", "Entrance", -108, -100), // inside the cave
  feature("fixture_cave_back", "Entrance", -80, -74, { z: 13 }), // 6 m north of it and 8 m above: 10 m away
  feature("fixture_house_door", "Entrance", -100, -152, { z: 21 }), // inside both house outlines, in the lower floor's height range
  feature("fixture_far_door", "Entrance", -60, -190), // more than 15 m from everything
  feature("fixture_sign_in_cave", "RoadSign", -80, -100), // not an entrance
]

const build = (sources: ReadonlyArray<InteriorSource>, entrances: ReadonlyArray<Feature> = PINS) => buildInteriorIndex({ region: REGION, metresPerPixel: 0.125, sources, entrances, imageOf })
const result = build([lost, cave, house, hutB, hutA])
const byId = (id: string) => {
  const found = result.index.interiors.find((interior) => interior.id === id)
  if (found === undefined) throw new Error(`no interior ${id}`)
  return found
}
const round = (value: number): number => Math.round(value * 1e6) / 1e6 + 0
const points = (list: ReadonlyArray<{ readonly x: number; readonly y: number }>) => list.map((point) => [round(point.x), round(point.y)])

test("one template placed twice gives two interiors with their own places and one picture", () => {
  const a = byId(HUT_A)
  const b = byId(HUT_B)
  expect([a.kind, b.kind]).toEqual(["component", "component"])
  expect(a.floors.map((floor) => floor.id)).toEqual([`${HUT_A}.${HUT_FLOOR}`])
  expect(b.floors.map((floor) => floor.id)).toEqual([`${HUT_B}.${HUT_FLOOR}`])
  const [fa, fb] = [a.floors[0]!, b.floors[0]!]
  expect([round(fa.centre.x), round(fa.centre.y), round(fa.yaw)]).toEqual([-179, -80, 0])
  expect([round(fb.centre.x), round(fb.centre.y), round(fb.yaw)]).toEqual([-140, -79, 90])
  expect(points(fa.footprint)).toEqual([[-183, -83], [-175, -83], [-175, -77], [-183, -77]])
  expect(points(fb.footprint)).toEqual([[-137, -83], [-137, -75], [-143, -75], [-143, -83]])
  expect([fa.minZ, fa.maxZ, fb.minZ, fb.maxZ]).toEqual([10, 13, 12, 15])
  expect(fa.image).toEqual({ path: "floors-0000000000000000/fixture_hut.webp", width: 64, height: 48 })
  expect(fb.image).toEqual(fa.image)
  expect(a.evidence).toEqual({ placement: "component-position", footprint: "computed", entrances: "position" })
  expect(a.source).toEqual({ bundle: "startup.bundle", depotPath: HUTS, recordIndex: 1, contentHash: "0123456789abcdef" })
  expect(b.source.recordIndex).toBe(2)
})

test("stacked floors keep their stored outlines and are ordered by height", () => {
  const placed = byId(HOUSE)
  expect(placed.floors.map((floor) => floor.id)).toEqual([`${HOUSE}.${HOUSE_FLOOR_1}`, `${HOUSE}.${HOUSE_FLOOR_2}`])
  expect(placed.floors.map((floor) => [floor.minZ, floor.maxZ])).toEqual([[20, 22.75], [23, 26]])
  expect(placed.floors.map((floor) => [round(floor.centre.x), round(floor.centre.y), round(floor.yaw)])).toEqual([[-100, -150, 90], [-100, -150, 90]])
  expect(points(placed.floors[0]!.footprint)).toEqual([[-103, -153], [-97, -153], [-97, -147], [-103, -147]])
  expect(placed.floors.map((floor) => floor.image?.width)).toEqual([48, 64])
  expect(placed.evidence).toEqual({ placement: "component-position", footprint: "stored", entrances: "position" })
  expect([placed.tags, placed.position, placed.expansion]).toEqual([["fx_house"], { x: -100, y: -150, z: 20 }, "base"])
})

test("an entity-kind cave is centred on its entity and drawn along the world axes", () => {
  const placed = byId(CAVE)
  expect(placed.kind).toBe("entity")
  expect(placed.floors).toHaveLength(1)
  const floor = placed.floors[0]!
  expect([floor.id, floor.name]).toEqual([`${CAVE}.${TRIGGER}`, "fixture_cave"])
  expect([floor.centre.x, floor.centre.y, floor.yaw, floor.minZ, floor.maxZ, floor.metresPerPixel]).toEqual([-80, -100, 0, -5, 5, 0.125])
  expect(points(floor.footprint)).toEqual([[-50, -120], [-50, -80], [-110, -80], [-110, -120]])
  expect(placed.evidence).toEqual({ placement: "entity-position", footprint: "stored", entrances: "position" })
})

test("entrance pins are linked by position: inside, else the nearest within 15 m, else not at all", () => {
  expect(byId(CAVE).entrances).toEqual([
    { featureId: "fixture-land/Entrance/fixture_cave_back", floorId: `${CAVE}.${TRIGGER}`, position: { x: -80, y: -74, z: 13 }, link: "nearest", distance: 10 },
    { featureId: "fixture-land/Entrance/fixture_cave_mouth", floorId: `${CAVE}.${TRIGGER}`, position: { x: -108, y: -100, z: 0 }, link: "inside", distance: 0 },
  ])
  expect(byId(HOUSE).entrances).toEqual([
    { featureId: "fixture-land/Entrance/fixture_house_door", floorId: `${HOUSE}.${HOUSE_FLOOR_1}`, position: { x: -100, y: -152, z: 21 }, link: "inside", distance: 0 },
  ])
  expect([byId(HUT_A).entrances, byId(HUT_B).entrances, byId(LOST).entrances]).toEqual([[], [], []])
  expect(result.unlinkedEntrances).toEqual(["fixture-land/Entrance/fixture_far_door"])
})

test("a pin inside two volumes is linked to both", () => {
  const upper = source(
    entity({ guid: "C0000000-00000000-00000000-00000009", layer: CAVES, chunk: 5, className: "CR4InteriorAreaEntity", transform: transform([-80, -100, 0]), properties: { texture: "fixture_cave" } }),
    [area(6, TRIGGER, { ...stored(rectAt(-110, -120, -100, -80, -1), -1, 1) })],
  )
  const both = build([cave, upper], [PINS[0]!])
  expect(both.index.interiors.flatMap((interior) => interior.entrances.map((entry) => [entry.floorId, entry.link]))).toEqual([
    [`${CAVE}.${TRIGGER}`, "inside"],
    [`C0000000-00000000-00000000-00000009.${TRIGGER}`, "inside"],
  ])
})

test("a floor without a picture stays in the index and is reported", () => {
  const floor = byId(LOST).floors[0]!
  expect("image" in floor).toBe(false)
  expect([floor.id, floor.name]).toEqual([`${LOST}.${TRIGGER}`, "fixture_missing"])
  expect(result.unmapped).toEqual([{ floor: `${LOST}.${TRIGGER}`, name: "fixture_missing", reason: "missing-texture" }])
  const nameless = source(entity({ guid: "D0000000-00000000-00000000-00000002", layer: CAVES, chunk: 7 }), [area(8, HUT_FLOOR, { ...stored(rectAt(-70, -70, -60, -60, 0), 0, 4) })])
  expect(build([nameless], []).unmapped).toEqual([{ floor: `D0000000-00000000-00000000-00000002.${HUT_FLOOR}`, name: "", reason: "no-texture-name" }])
  expect(textureNames([lost, cave, house, hutB, hutA, nameless])).toEqual(["fixture_cave", "fixture_house_1", "fixture_house_2", "fixture_hut", "fixture_missing"])
})

test("entities that share a GUID, and areas that share one inside an entity, get numbered IDs", () => {
  const twin = (layer: string, chunk: number): InteriorSource =>
    source(entity({ guid: HOUSE, layer, chunk }), [
      area(chunk + 2, HUT_FLOOR, { ...stored(rectAt(-70, -70, -60, -60, 4), 4, 8), texture: "fixture_hut" }),
      area(chunk + 1, HUT_FLOOR, { ...stored(rectAt(-70, -70, -60, -60, 0), 0, 4), texture: "fixture_hut" }),
    ])
  const twins = build([twin("levels/fixture_land/b.w2l", 1), twin("levels/fixture_land/a.w2l", 9), twin("levels/fixture_land/a.w2l", 4)], [])
  expect(twins.index.interiors.map((interior) => [interior.id, interior.source.depotPath, interior.source.recordIndex])).toEqual([
    [`${HOUSE}~1`, "levels/fixture_land/a.w2l", 4],
    [`${HOUSE}~2`, "levels/fixture_land/a.w2l", 9],
    [`${HOUSE}~3`, "levels/fixture_land/b.w2l", 1],
  ])
  expect(twins.duplicates).toEqual([{ guid: HOUSE, ids: [`${HOUSE}~1`, `${HOUSE}~2`, `${HOUSE}~3`] }])
  expect(twins.index.interiors[0]!.floors.map((floor) => [floor.id, floor.minZ])).toEqual([
    [`${HOUSE}~1.${HUT_FLOOR}~1`, 0],
    [`${HOUSE}~1.${HUT_FLOOR}~2`, 4],
  ])
})

test("an inline area without a stored outline is refused, with the layer named", () => {
  const broken = source(entity({ guid: LOST, layer: CAVES, chunk: 3 }), [area(4, TRIGGER, { texture: "fixture_cave" })])
  expect(caught(() => build([broken], []))).toMatchObject({ _tag: "CorruptInput", file: CAVES })
})

test("the index is sorted by ID and survives its own schema", () => {
  expect(result.index.interiors.map((interior) => interior.id)).toEqual([HUT_A, HUT_B, HOUSE, CAVE, LOST])
  expect(result.duplicates).toEqual([])
  expect(Schema.decodeSync(InteriorIndex)(Schema.encodeSync(InteriorIndex)(result.index))).toEqual(result.index)
})
```

- [ ] **Step 7: Run the test to verify it fails**

Run: `pnpm test tests/extraction/interior-index.test.ts`
Expected: FAIL, cannot find `../../tools/extract/interiors.ts`.

- [ ] **Step 8: Write `textureNames` and `buildInteriorIndex` in `tools/extract/interiors.ts`**

Follow the rule table. Build the result as plain values and pass the index through `Schema.decodeSync(InteriorIndex)` once at the end, so the brands come from the schema and a wrong shape fails here.

- [ ] **Step 9: Run the tests to verify they pass**

Run: `pnpm test tests/extraction/interior-index.test.ts tests/interiors/model.test.ts`
Expected: 17 tests pass.

- [ ] **Step 10: Run the checks and commit**

Run: `pnpm test && pnpm run typecheck && pnpm run lint && pnpm run format:check`
Expected: all pass.

```bash
git add .oxlintrc.json src/data/schema.ts src/interiors/model.ts tools/extract/interiors.ts tests/builders.ts tests/tiles/control-points.test.ts tests/interiors/model.test.ts tests/extraction/interior-index.test.ts
git commit -m "feat: define the interior index and build it from placed entities"
```

---

### Task 4: The interior stage, its fixture and the real game

Layout and counts: [data sources](../../data-sources.md), section Interiors. The picture encoding ran in a prototype on 2026-12-08 with sharp 0.35.6: a 64 × 48 picture with a transparent corner block encoded twice to identical bytes and decoded back to the same pixels.

**As built (commits d87de2c, 47b4f1b; only facts a later task consumes are recorded here).**
- In `tools/extract/run.ts` the stage runs in the region loop directly after `buildRegionTiles` and before the manifest. The `interior-textures` row is added after the region loop, before the `pin-types` row, `buildPinSymbols` and `buildUiElements`.
- The task ran after Tasks 7 and 8 (order 1, 7, 8, 2, 3, 6, 4): Step 6's "a tag with a space …" row and Step 7's imports below are written for that order.
- `tests/tiles/stage.test.ts`, "a region without map settings skips its tile files and gets a box around its features", expects `{ minX: -109, minY: -191, maxX: 101, maxY: 51 }`: the four Entrance pins of `pinsPart` widen the box. The file joined the task's commit.
- The real-game test asserts that no floor ID ends in `.`: the installed game stores a `guid` on every interior area (Task 3's `""` rule). It also lists every unresolved kind the run reports (`interior-duplicate-guid`, `interior-scale`, `interior-texture`, `pin-custom-name`), so a later task whose stage reports a new kind adds it to that list.
- Shared code from the review (47b4f1b): `round(value)` (six decimals, `-0` as `0`) is exported from `tests/extraction/helpers.ts`, so a test imports it instead of defining the `round` the code blocks above show; `publishHashedDir(temporary, parent, prefix, members)` in `tools/hash.ts` renames a finished folder to `<prefix>-<directoryHash>`; `forEachLimited(items, limit, run)` and `encodesInFlight()` in `tools/concurrency.ts` encode pictures a thread pool at a time. The tile build and the floor pictures both use them.

**Files:**
- Create: `tools/fixtures/interiors.ts`
- Modify: `tools/extract/interiors.ts`, `tools/extract/run.ts`, `tools/fixtures/build.ts`, `tools/fixtures/pins.ts`
- Modify, tests of earlier plans: `tests/extraction/run.test.ts`, `tests/extraction/features.test.ts`, `tests/extraction/real-game.test.ts`, `tests/tiles/stage.test.ts` (as built)
- Test: `tests/extraction/interiors.test.ts`

**Interfaces:**
- Consumes: Tasks 2 and 3; `ExtractContext`, `runExtract` from `tools/extract/run.ts`; `RegionSource` from `tools/extract/regions.ts`; `readMapSettings` from `tools/extract/map-settings.ts` (Plan 03); `TextureCache`, `TextureEntry` from `tools/extract/textures.ts`; `contentHash`, `directoryHash`, `writeHashed` from `tools/hash.ts`; `stableJson` from `tools/extract/json.ts`; `FixturePart`, `FIXTURE_PARTS` from `tools/fixtures/build.ts`; `TextureFixture` from `tools/fixtures/write-texture-cache.ts`; `sharp`, installed by Plan 03.
- Produces, added to `tools/extract/interiors.ts`:

  ```ts
  export interface InteriorCollector {
    readonly visitor: LayerVisitor
    sources(): ReadonlyArray<InteriorSource>
  }
  export function createInteriorCollector(game: Game): InteriorCollector
  export function interiorTextures(textures: TextureCache): ReadonlyMap<string, TextureEntry>
  export interface RegionInteriors {
    readonly file: string                       // interiors.<hash>.json, in regionDir
    readonly index: InteriorIndex
    readonly textures: ReadonlyArray<string>    // the picture names written, sorted
  }
  export function buildInteriors(
    context: ExtractContext,
    region: RegionSource,
    regionDir: string,
    sources: ReadonlyArray<InteriorSource>,
    features: ReadonlyArray<Feature>,
  ): Promise<RegionInteriors | undefined>
  ```

  - The collector's visitor looks at every entity it is handed. An entity with components of class `CR4InteriorAreaComponent` is a source with those components, `fromTemplate` false. Otherwise, an entity with a `template` is a source when the template resource has chunks of that class, with those chunks as `areas` and `fromTemplate` true. A template the game does not have gives no source.
  - A template is read at most once per collector: keep the areas found, or their absence, in a map by depot path. Before parsing a template, search its bytes for the ASCII text `CR4InteriorAreaComponent` and skip it when the text is absent; Velen and Novigrad place 2,631 distinct templates and one of them holds an interior.
  - `layerHash` is `contentHash` of the layer's bytes, computed once per layer that has a source. `sources()` returns the sources in the order they were found.
  - `interiorTextures` maps a picture name to its texture: every entry whose path matches `/(^|\/)gameplay\/gui_new\/interiors\/[^/]+\.png$/`, keyed by the file name without `.png`, lower-cased. The first entry with a name wins. On build `5.0.0.1145604` the map has 1,025 entries, all of format 8 or 253 with one mip and one slice, which `TextureCache.decode` reads.
  - `buildInteriors` is the stage:
    1. `readMapSettings(context.game, region)`. Without settings, or with an `interiorTextureSize` of 0, it adds the unresolved row `{ kind: "interior-scale", reference: region.gameWorld, reason: "no map settings; interiors not extracted" }` and returns `undefined`.
    2. Metres per pixel is `worldSize / tileCount / interiorTextureSize`: 0.125 for the fixture, 8625 / 46 / 2048 = 0.091552734375 for Velen and Novigrad.
    3. For each name of `textureNames(sources)` that `interiorTextures` knows, looked up lower-cased: decode the texture, encode it with `sharp(rgba, { raw: { width, height, channels: 4 } }).webp({ lossless: true }).toBuffer()` and write it to `<regionDir>/floors.tmp/<name>.webp`, with `<name>` lower-cased. A name that does not match `/^[a-z0-9_-]+$/` after lower-casing is treated as unknown. When all are written the directory is renamed to `<regionDir>/floors-<hash>`, with `<hash>` the `directoryHash` of the members `{ path: "<name>.webp", hash: contentHash(bytes) }`. A `floors.tmp` left by an earlier failed run is removed first. With no picture, no directory is left. Keep only the size and the hash of each picture in memory, not its bytes.
    4. `buildInteriorIndex` with `imageOf` returning `{ path: "floors-<hash>/<name>.webp", width, height }` for a written picture.
    5. Write the index as `interiors.<hash>.json` with `writeHashed` and `stableJson`, encoded through `Schema.encodeSync(InteriorIndex)`.
    6. Coverage, below.
  - Coverage rows the stage adds:

    | Row | Content |
    |---|---|
    | `source`, family `interiors`, with the region | `found` the number of floors, `emitted` those with a picture, `skipped` the non-zero counts of `missing-texture` and `no-texture-name` |
    | `source`, family `interior-entrances`, with the region | `found` the number of features of pin type `Entrance`, `emitted` those with at least one link, `skipped` the rest as `farther-than-15-m` when not zero |
    | `unresolved`, kind `interior-duplicate-guid`, one per group of `duplicates` | `reference` the GUID, `reason` `shared by <n> entities` |
    | `unresolved`, kind `interior-texture`, one per distinct unknown picture name | `reference` the name, `reason` `not in the texture cache; floors: <n>` |
    | `unresolved`, kind `interior-scale`, one per region that has floors of kind `component` | `reference` the game world, `reason` `<n> floors of plain entities are placed at this world's scale; a picture drawn for another scale does not fit its footprint` |

- Modifies `tools/extract/run.ts`. In the region loop of `extractOpened(game, textures, out, detailRegions)`, for a region named in `detailRegions`, after the tile stage and before the manifest is written. `features` is the array the features stage returned, and the stage is called directly, as Plan 03 calls the tile stage:

  ```ts
  let interiors: RegionInteriors | undefined
  if (detailRegions.includes(region.id)) {
    const collector = createInteriorCollector(game)
    scanLayers(game, region.worldDirs, [collector.visitor])
    interiors = await buildInteriors(context, region, regionDir, collector.sources(), features)
  }
  ```

  The manifest's `files.interiors` is `interiors.file` when the stage returned a value; otherwise, and for a region not in `detailRegions`, the key is absent. Plan 05 adds its visitor to the same `scanLayers` call. After the region loop, when at least one region is in `detailRegions`, add one row `{ family: "interior-textures", found, emitted, skipped }`: `found` is the size of `interiorTextures(context.textures)`, `emitted` the number of distinct picture names written over all regions, and the difference, when not zero, is skipped as `not-used-by-an-extracted-region`. Plan 02's report already expects 1,025 for this family on the real build.

- Modifies `tools/fixtures/pins.ts`: four records are appended to the base pin file, so the entrance rule has pins to work on. Each has `entityName`, the same string as its only tag, `entityType` `Entrance` and `entityPosition`:

  | Record | `entityName` | `entityPosition` | What it is for |
  |---|---|---|---|
  | 3 | `fixture_cave_mouth` | −108, −100, 0 | Inside the cave |
  | 4 | `fixture_cave_back` | −80, −74, 13 | 6 m north of the cave and 8 m above it: 10 m away |
  | 5 | `fixture_house_door` | −100, −152, 21 | Inside both house outlines, in the lower floor's height range |
  | 6 | `fixture_far_door` | −60, −190, 0 | 70 m from the nearest interior |

- Produces, from `tools/fixtures/interiors.ts`:

  ```ts
  export interface FixtureRoom {
    readonly guid: string
    readonly texture: string
    readonly box: { readonly minX: number; readonly minY: number; readonly maxX: number; readonly maxY: number; readonly minZ: number; readonly maxZ: number }
    readonly tags?: ReadonlyArray<string>
  }
  export function roomEntity(room: FixtureRoom): FixtureEntity
  export function flatPicture(name: string, width: number, height: number, colour: readonly [number, number, number]): TextureFixture
  export const interiorsPart: FixturePart
  ```

  - `roomEntity` is a one-floor interior of the entity kind, for this fixture and for Plan 05's: a `CR4InteriorAreaEntity` at the centre of the box and at `minZ`, with the `texture`, and one area named `InteriorTrigger` with the GUID `F0000000-00000000-00000000-000000FF`, the unit square as `localPoints`, the four corners of the box at `minZ` as `worldPoints` (south-west, south-east, north-east, north-west) and the box as `boundingBox`.
  - `flatPicture` is the texture `gameplay/gui_new/interiors/<name>.png`, format 8, every pixel the colour and opaque, except the 4 × 4 block in the top-left corner, which is transparent black. The sides are multiples of 4 and each colour channel is 0 or 255, as the texture writer requires.
  - `interiorsPart` has no strings in this task. Its resources are all in `startup.bundle` with compression 1; a new bundle would change the bundle list other tests compare.

The fixture's interiors. `SQUARE` is the unit square `(−0.5, −0.5, 0)`, `(0.5, −0.5, 0)`, `(0.5, 0.5, 0)`, `(−0.5, 0.5, 0)`. Every number is exact in 32 bits.

| Resource | Content |
|---|---|
| `fixtures/buildings/hut_interior.w2ent` | `writeTemplate` of one area: name `hut_floor`, GUID `E0000000-00000000-00000000-00000001`, transform position (1, 0, 0) and scale (8, 6, 1), `localPoints` `SQUARE`, `height` 3, `texture` `fixture_hut`, and, as a cooked template has them, `worldPoints` (−3, −3, 0), (5, −3, 0), (5, 3, 0), (−3, 3, 0) with the `boundingBox` (−3, −3, 0) to (5, 3, 3). These are in template space and must not reach the index |
| `levels/fixture_land/town/huts.w2l` | `writeLayer` of two entities of class `CEntity` with `template` the path above: GUID `A0000000-00000000-00000000-00000001` at (−180, −80, 10); GUID `A0000000-00000000-00000000-00000002` at (−140, −80, 12) with yaw 90 |
| `levels/fixture_land/town/house.w2l` | `writeLayer` of one `CEntity`, GUID `B0000000-00000000-00000000-00000001`, tag `fixture_house`, at (−100, −150, 20) with yaw 60, with two areas, the upper one first. Area `floor_2`: GUID `E0000000-00000000-00000000-00000003`, transform position (0, 0, 3) and yaw 30, `texture` `fixture_house_2`, `worldPoints` the rectangle −104 to −96 by −154 to −146 at Z 23, `boundingBox` Z 23 to 26. Area `floor_1`: GUID `E0000000-00000000-00000000-00000002`, transform yaw 30, `texture` `fixture_house_1`, `worldPoints` the rectangle −103 to −97 by −153 to −147 at Z 20, `boundingBox` Z 20 to 22.75. Both have `localPoints` `SQUARE`; rectangles start south-west and go counter-clockwise |
| `levels/fixture_land/caves/cave.w2l` | `writeLayer` of two entities. First a `CR4InteriorAreaEntity`, GUID `C0000000-00000000-00000000-00000001`, tag `fixture_cave`, at (−80, −100, −5) with yaw 90 and scale (20, 30, 5), `texture` `fixture_cave`; its area `InteriorTrigger` has the GUID `F0000000-00000000-00000000-000000FF`, transform scale (2, 2, 2), `height` 1, `localPoints` `SQUARE`, `worldPoints` (−50, −120, −5), (−50, −80, −5), (−110, −80, −5), (−110, −120, −5) and `boundingBox` (−110, −120, −5) to (−50, −80, 5). Then `roomEntity({ guid: "D0000000-00000000-00000000-00000001", texture: "fixture_missing", box: { minX: -190, minY: -190, maxX: -170, maxY: -170, minZ: 0, maxZ: 4 } })`, which has no picture |

Chunk numbers follow from `writeLayer`: in `cave.w2l` the cave is chunk 1, its area 2, the room 3, its area 4; in `house.w2l` the house is 1, `floor_2` is 2, `floor_1` is 3; in `huts.w2l` the huts are 1 and 2; in the template the area is chunk 2.

Pictures, with `flatPicture`: `fixture_hut` 64 × 48 red (255, 0, 0); `fixture_house_1` 48 × 48 green (0, 255, 0); `fixture_house_2` 64 × 64 blue (0, 0, 255); `fixture_cave` 480 × 320 white. At 0.125 m per pixel each picture is exactly as large as its floor.

- [ ] **Step 1: Write the failing test `tests/extraction/interiors.test.ts`**

```ts
import { existsSync, readdirSync } from "node:fs"
import { dirname, join } from "node:path"
import { Schema } from "effect"
import sharp from "sharp"
import { expect, test } from "vitest"
import { InteriorIndex } from "../../src/data/schema.ts"
import { isMapped, worldToFloor } from "../../src/interiors/model.ts"
import { openGame } from "../../tools/extract/game.ts"
import { createInteriorCollector, interiorTextures } from "../../tools/extract/interiors.ts"
import { scanLayers } from "../../tools/extract/layers.ts"
import { runExtract } from "../../tools/extract/run.ts"
import { openTextureCache } from "../../tools/extract/textures.ts"
import { emptyDir, fixtureGame, loadAtlas, readJson } from "./helpers.ts"

const HUT_A = "A0000000-00000000-00000000-00000001"
const HUT_B = "A0000000-00000000-00000000-00000002"
const HOUSE = "B0000000-00000000-00000000-00000001"
const CAVE = "C0000000-00000000-00000000-00000001"
const LOST = "D0000000-00000000-00000000-00000001"
const HUT_FLOOR = "E0000000-00000000-00000000-00000001"
const HOUSE_FLOOR_1 = "E0000000-00000000-00000000-00000002"
const HOUSE_FLOOR_2 = "E0000000-00000000-00000000-00000003"
const TRIGGER = "F0000000-00000000-00000000-000000FF"
const HUTS = "levels/fixture_land/town/huts.w2l"
const HOUSES = "levels/fixture_land/town/house.w2l"
const CAVES = "levels/fixture_land/caves/cave.w2l"

const round = (value: number): number => Math.round(value * 1e6) / 1e6 + 0
const gameRoot = fixtureGame()

const run = async (detailRegions: ReadonlyArray<string>) => {
  const out = emptyDir()
  await runExtract({ gameRoot, out, detailRegions })
  const { atlas, manifest, coverage } = loadAtlas(out)
  const regionDir = dirname(join(out, atlas.regions[0]!.manifest))
  return { regionDir, manifest, coverage }
}
const detail = await run(["fixture-land"])
const index = Schema.decodeUnknownSync(InteriorIndex)(readJson(join(detail.regionDir, detail.manifest.files.interiors ?? "missing")))
const floors = index.interiors.flatMap((interior) => interior.floors)
const floor = (id: string) => {
  const found = floors.find((candidate) => candidate.id === id)
  if (found === undefined || !isMapped(found)) throw new Error(`no mapped floor ${id}`)
  return found
}
const pixelsOf = async (path: string) => {
  const { data, info } = await sharp(join(detail.regionDir, path)).ensureAlpha().raw().toBuffer({ resolveWithObject: true })
  const at = (x: number, y: number): Array<number> => [...data.subarray((y * info.width + x) * 4, (y * info.width + x) * 4 + 4)]
  return { size: [info.width, info.height, info.channels], at }
}

test("the collector finds the five interiors, two of them through one template that is read once", () => {
  const game = openGame(gameRoot)
  const collector = createInteriorCollector(game)
  expect(scanLayers(game, ["fixture_land"], [collector.visitor])).toBe(3)
  const sources = collector.sources()
  expect(sources.map((source) => [source.entity.layer, source.entity.chunk, source.entity.guid, source.fromTemplate, source.areas.map((area) => area.index)])).toEqual([
    [CAVES, 1, CAVE, false, [2]],
    [CAVES, 3, LOST, false, [4]],
    [HOUSES, 1, HOUSE, false, [2, 3]],
    [HUTS, 1, HUT_A, true, [2]],
    [HUTS, 2, HUT_B, true, [2]],
  ])
  expect(sources[3]!.areas[0]).toBe(sources[4]!.areas[0])
  expect(sources.every((source) => /^[0-9a-f]{16}$/.test(source.layerHash))).toBe(true)
  expect(sources[0]!.layerHash).toBe(sources[1]!.layerHash)
  const textures = openTextureCache(game.textureCache)
  expect([...interiorTextures(textures).keys()].toSorted()).toEqual(["fixture_cave", "fixture_house_1", "fixture_house_2", "fixture_hut"])
  textures.close()
  game.close()
})

test("the run writes the fixture's interiors with their floors and entrances", () => {
  expect(detail.manifest.files.interiors).toMatch(/^interiors\.[0-9a-f]{16}\.json$/)
  expect(index.region).toBe("fixture-land")
  expect(index.interiors.map((interior) => [interior.id, interior.kind, interior.evidence.footprint, interior.source.depotPath, interior.source.recordIndex])).toEqual([
    [HUT_A, "component", "computed", HUTS, 1],
    [HUT_B, "component", "computed", HUTS, 2],
    [HOUSE, "component", "stored", HOUSES, 1],
    [CAVE, "entity", "stored", CAVES, 1],
    [LOST, "entity", "stored", CAVES, 3],
  ])
  expect(floors.map((each) => [each.id, each.name, each.image?.width, each.image?.height, each.minZ, each.maxZ, round(each.centre.x), round(each.centre.y), round(each.yaw), each.metresPerPixel])).toEqual([
    [`${HUT_A}.${HUT_FLOOR}`, "fixture_hut", 64, 48, 10, 13, -179, -80, 0, 0.125],
    [`${HUT_B}.${HUT_FLOOR}`, "fixture_hut", 64, 48, 12, 15, -140, -79, 90, 0.125],
    [`${HOUSE}.${HOUSE_FLOOR_1}`, "fixture_house_1", 48, 48, 20, 22.75, -100, -150, 90, 0.125],
    [`${HOUSE}.${HOUSE_FLOOR_2}`, "fixture_house_2", 64, 64, 23, 26, -100, -150, 90, 0.125],
    [`${CAVE}.${TRIGGER}`, "fixture_cave", 480, 320, -5, 5, -80, -100, 0, 0.125],
    [`${LOST}.${TRIGGER}`, "fixture_missing", undefined, undefined, 0, 4, -180, -180, 0, 0.125],
  ])
  expect(index.interiors.flatMap((interior) => interior.entrances.map((entrance) => [entrance.featureId, entrance.floorId, entrance.link, entrance.distance]))).toEqual([
    ["fixture-land/Entrance/fixture_house_door", `${HOUSE}.${HOUSE_FLOOR_1}`, "inside", 0],
    ["fixture-land/Entrance/fixture_cave_back", `${CAVE}.${TRIGGER}`, "nearest", 10],
    ["fixture-land/Entrance/fixture_cave_mouth", `${CAVE}.${TRIGGER}`, "inside", 0],
  ])
  const mouth = worldToFloor(floor(`${CAVE}.${TRIGGER}`), { x: -108, y: -100 })
  expect([round(mouth.u), round(mouth.v)]).toEqual([16, 160])
})

test("floor pictures are lossless WebP files in one hashed folder, one per picture name", async () => {
  const folders = readdirSync(detail.regionDir).filter((name) => name.startsWith("floors"))
  expect(folders).toHaveLength(1)
  expect(folders[0]).toMatch(/^floors-[0-9a-f]{16}$/)
  expect(readdirSync(join(detail.regionDir, folders[0]!)).toSorted()).toEqual(["fixture_cave.webp", "fixture_house_1.webp", "fixture_house_2.webp", "fixture_hut.webp"])
  expect(floor(`${HUT_A}.${HUT_FLOOR}`).image.path).toBe(`${folders[0]}/fixture_hut.webp`)
  expect(floor(`${HUT_B}.${HUT_FLOOR}`).image.path).toBe(`${folders[0]}/fixture_hut.webp`)
  const cave = await pixelsOf(floor(`${CAVE}.${TRIGGER}`).image.path)
  expect(cave.size).toEqual([480, 320, 4])
  expect([cave.at(0, 0), cave.at(3, 3), cave.at(4, 4), cave.at(240, 160)]).toEqual([
    [0, 0, 0, 0],
    [0, 0, 0, 0],
    [255, 255, 255, 255],
    [255, 255, 255, 255],
  ])
  const hut = await pixelsOf(floor(`${HUT_A}.${HUT_FLOOR}`).image.path)
  expect([hut.size, hut.at(32, 24)]).toEqual([
    [64, 48, 4],
    [255, 0, 0, 255],
  ])
})

test("the coverage report counts floors, entrances and pictures, and names what is missing", () => {
  expect(detail.coverage.sources.filter((row) => row.family.startsWith("interior"))).toEqual([
    { family: "interior-entrances", found: 4, emitted: 3, skipped: [{ reason: "farther-than-15-m", count: 1 }] },
    { family: "interior-entrances", region: "fixture-land", found: 4, emitted: 3, skipped: [{ reason: "farther-than-15-m", count: 1 }] },
    { family: "interior-textures", found: 4, emitted: 4, skipped: [] },
    { family: "interiors", found: 6, emitted: 5, skipped: [{ reason: "missing-texture", count: 1 }] },
    { family: "interiors", region: "fixture-land", found: 6, emitted: 5, skipped: [{ reason: "missing-texture", count: 1 }] },
  ])
  expect(detail.coverage.unresolved.filter((row) => row.kind.startsWith("interior"))).toEqual([
    { kind: "interior-scale", reference: "fixture_land", reason: "4 floors of plain entities are placed at this world's scale; a picture drawn for another scale does not fit its footprint" },
    { kind: "interior-texture", reference: "fixture_missing", reason: "not in the texture cache; floors: 1" },
  ])
})

test("a region that is not a detail region gets no interiors", async () => {
  const plain = await run([])
  expect("interiors" in plain.manifest.files).toBe(false)
  expect(readdirSync(plain.regionDir).filter((name) => name.startsWith("floors") || name.startsWith("interiors"))).toEqual([])
  expect(existsSync(join(plain.regionDir, plain.manifest.files.features))).toBe(true)
  expect(plain.coverage.sources.filter((row) => row.family.startsWith("interior"))).toEqual([])
})
```

- [ ] **Step 2: Run the test to verify it fails**

Run: `pnpm test tests/extraction/interiors.test.ts`
Expected: FAIL, `tools/extract/interiors.ts` has no export named `createInteriorCollector`.

- [ ] **Step 3: Write the fixture**

Add the four records to `tools/fixtures/pins.ts`. Write `tools/fixtures/interiors.ts` from the tables above, with `writeLayer` and `writeTemplate` of Task 2, and add `interiorsPart` to `FIXTURE_PARTS` in `tools/fixtures/build.ts`.

- [ ] **Step 4: Write the collector, `interiorTextures` and `buildInteriors`, and call the stage from `tools/extract/run.ts`**

Import `ExtractContext` with `import type`, as the features stage does.

- [ ] **Step 5: Run the test to verify it passes**

Run: `pnpm test tests/extraction/interiors.test.ts`
Expected: 5 tests pass.

- [ ] **Step 6: Update the earlier tests that compare whole values**

Run: `pnpm test --project unit`
Expected: the tests in this table fail, and only they. Change exactly these lines and loosen nothing else.

| File, test | Change |
|---|---|
| `tests/extraction/run.test.ts`, "the output is atlas.json, the marker and hashed files under data" | Leave the paths that contain `/floors-` out of the compared list and out of the hash-in-name check, as Plan 03 did for `/tiles/`; the marker `data/.atlas-export` stays in the list and out of the hash check. The list gains `"data/regions/fixture-land/interiors.<hash>.json"`, after the features file |
| `tests/extraction/run.test.ts`, "the region manifest has the map's bounds and both layers" | `files` is `{ features: expect.stringMatching(/^features\.[0-9a-f]{16}\.json$/), interiors: expect.stringMatching(/^interiors\.[0-9a-f]{16}\.json$/) }` |
| `tests/extraction/run.test.ts`, "the two same-named pins become ~1 and ~2 with different sources and one collision entry" | The list of feature IDs gains, after the `ArmorRepairTable` entry: `"fixture-land/Entrance/fixture_cave_back"`, `"fixture-land/Entrance/fixture_cave_mouth"`, `"fixture-land/Entrance/fixture_far_door"`, `"fixture-land/Entrance/fixture_house_door"` |
| `tests/extraction/run.test.ts`, "a tag with a space and capitals is escaped in the ID and exact in sourceTag" | Compare `data.coverage.unresolved.filter((row) => row.kind === "pin-custom-name" \|\| row.kind === "ui-elements")` with the same one row and Task 8's three `ui-elements` rows, so that the narrowing does not drop them |
| `tests/extraction/run.test.ts`, "the coverage report counts every family" | `pin-types` is found 4, emitted 4. Both `pins` rows are found 8, emitted 8 |
| `tests/extraction/features.test.ts`, "the stage uses a custom name that the English table has" | The list of tags and names gains, after `["Repair Table", "2147483700"]`: `["fixture_cave_back", undefined]`, `["fixture_cave_mouth", undefined]`, `["fixture_far_door", undefined]`, `["fixture_house_door", undefined]`. Both `pins` rows are found 8, emitted 8 |

Plan 02's "a second run is byte-identical" stays as it is and now also covers the interior index and the pictures.

Run: `pnpm test --project unit && pnpm run typecheck && pnpm run lint && pnpm run format:check`
Expected: all pass.

Run: `pnpm run data:fixtures && ls public/data/regions/fixture-land`
Expected: the listing has `interiors.<hash>.json` and one `floors-<hash>` directory beside the features file, the manifest and `tiles`. `data:fixtures` still ends with the `note:` line on stderr after its success line, because the fixture build `0.0.0.1` has no measured counts.

- [ ] **Step 7: Check Velen and Novigrad in `tests/extraction/real-game.test.ts`**

In "the whole pipeline, twice", raise the timeout to `2_400_000`: each run now also reads 15,871 layers. Compare `coverage.unresolved.filter((row) => row.kind === "pin-custom-name")` with the same three rows as before. Then add, at the end of the test, with `InteriorIndex` and `RegionManifest` imported from the schema, `isMapped` and `worldToFloor` from `src/interiors/model.ts`, and `dirname` added to the `node:path` import (Task 7 already imports `readJson` and `join`):

```ts
  expect(coverage.sources.filter((row) => row.family.startsWith("interior"))).toEqual([
    { family: "interior-entrances", found: 29, emitted: 28, skipped: [{ reason: "farther-than-15-m", count: 1 }] },
    { family: "interior-entrances", region: "velen-novigrad", found: 29, emitted: 28, skipped: [{ reason: "farther-than-15-m", count: 1 }] },
    { family: "interior-textures", found: 1025, emitted: 413, expected: 1025, skipped: [{ reason: "not-used-by-an-extracted-region", count: 612 }] },
    { family: "interiors", found: 1036, emitted: 926, skipped: [{ reason: "missing-texture", count: 100 }, { reason: "no-texture-name", count: 10 }] },
    { family: "interiors", region: "velen-novigrad", found: 1036, emitted: 926, skipped: [{ reason: "missing-texture", count: 100 }, { reason: "no-texture-name", count: 10 }] },
  ])
  const kinds = coverage.unresolved.map((row) => row.kind)
  expect(["interior-duplicate-guid", "interior-scale", "interior-texture"].map((kind) => kinds.filter((each) => each === kind).length)).toEqual([1, 1, 26])

  const velen = entry.regions.find((region) => region.id === "velen-novigrad")!
  const regionDir = dirname(join(first, velen.manifest))
  const manifest = Schema.decodeUnknownSync(RegionManifest)(readJson(join(first, velen.manifest)))
  const interiors = Schema.decodeUnknownSync(InteriorIndex)(readJson(join(regionDir, manifest.files.interiors!)))
  const allFloors = interiors.interiors.flatMap((interior) => interior.floors)
  expect([interiors.interiors.length, interiors.interiors.filter((interior) => interior.kind === "entity").length]).toEqual([797, 272])
  expect([allFloors.length, allFloors.filter(isMapped).length, new Set(allFloors.filter(isMapped).map((floor) => floor.image.path)).size]).toEqual([1036, 926, 413])

  // The Crow's Perch werewolf lair: the worked example of the data sources document.
  const lair = interiors.interiors.find((interior) => interior.id === "E58C00C1-4ACF4FBD-C97987B0-85FED6F7")!
  const [den] = lair.floors
  expect([lair.kind, lair.floors.length, den!.id, den!.name, den!.yaw, den!.metresPerPixel]).toEqual([
    "entity",
    1,
    "E58C00C1-4ACF4FBD-C97987B0-85FED6F7.61A9E9EF-452F6EE7-5855D2A4-7F117EF2",
    "novigrad_cp10_werewolf_lair",
    0,
    0.091552734375,
  ])
  expect([den!.image?.width, den!.image?.height]).toEqual([992, 992])
  expect(den!.centre.x).toBeCloseTo(-375.8627, 3)
  expect(den!.centre.y).toBeCloseTo(542.0022, 3)
  expect(den!.minZ).toBeCloseTo(-19.5133, 3)
  expect(den!.maxZ).toBeCloseTo(9.3368, 3)
  expect(lair.entrances.map((entrance) => [entrance.featureId, entrance.link, entrance.distance])).toEqual([["velen-novigrad/Entrance/cave_entrance_01", "inside", 0]])
  if (!isMapped(den!)) throw new Error("the lair has no picture")
  const tip = worldToFloor(den, lair.entrances[0]!.position)
  expect(tip.u).toBeCloseTo(397.897, 1)
  expect(tip.v).toBeCloseTo(171.151, 1)

  // One house is stored twice under one GUID: once through its template, once inline.
  const twins = interiors.interiors.filter((interior) => interior.id.startsWith("C7304414-4EE7BA0B-CE3F1FAC-2C89166D"))
  expect(twins.map((interior) => [interior.id, interior.evidence.footprint, interior.source.recordIndex])).toEqual([
    ["C7304414-4EE7BA0B-CE3F1FAC-2C89166D~1", "computed", 27],
    ["C7304414-4EE7BA0B-CE3F1FAC-2C89166D~2", "stored", 34],
  ])
  const computed = twins[0]!.floors
  expect(computed.map((floor) => [floor.name, floor.image?.width])).toEqual([
    ["poor_woodenroof_med_interior_1", 108],
    ["poor_woodenroof_med_interior_2", 140],
  ])
  expect(computed[0]!.minZ).toBeCloseTo(37.6518, 3)
  expect(computed[0]!.maxZ).toBeCloseTo(42.6189, 3)
  expect(computed[0]!.yaw).toBeCloseTo(77.752243, 4)
  expect(computed[1]!.centre.x).toBeCloseTo(1421.9694, 3)
  expect(computed[1]!.centre.y).toBeCloseTo(-166.6361, 3)
```

Run, with the game root set: `pnpm test tests/extraction/real-game.test.ts`
Expected: all its tests pass. The numbers are the data sources document's, measured with the research reader. A different number is a finding: report it with the interior or the picture name it concerns, and change neither the rule table of Task 3 nor an expected value without the reviewer's agreement.

- [ ] **Step 8: Commit**

```bash
git add tools/extract/interiors.ts tools/extract/run.ts tools/fixtures/interiors.ts tools/fixtures/build.ts tools/fixtures/pins.ts tests/extraction
git commit -m "feat: extract interiors with lossless floor pictures"
```

---

### Task 5: Categories, the legend and what the app loads

Source: [data sources](../../data-sources.md), section Pin resources, parts "Pin types", "Filter groups" and "Display names". Measured on build `5.0.0.1145604` on 2026-12-08: the pin files hold 32 pin types; 31 of their name keys resolve (`Teleport` has none), to 30 distinct strings because the two stash types share one key; the three category keys resolve; one of those 33 strings, 1084980 "Grindstone", is already shipped as the name of the pins called `Whetstone`. The strings file therefore grows from 259 to 291 entries.

**Files:**
- Create: `src/map/categories.ts`, `tools/extract/legend.ts`
- Modify: `src/data/schema.ts`, `src/data/names.ts`, `src/data/atlas-data.ts`, `tools/extract/run.ts`, `tools/fixtures/pins.ts`, `.oxlintrc.json` (add `src/map/categories.ts` to the override that forbids `ol` imports)
- Modify, tests of earlier plans: `tests/data/schema.test.ts`, `tests/data/names.test.ts`, `tests/data/atlas-data.browser.test.tsx`, `tests/routes/region.browser.test.tsx`, `tests/extraction/run.test.ts`, `tests/extraction/fixture-game.test.ts`, `tests/extraction/real-game.test.ts`
- Test: `tests/map/categories.test.ts`, `tests/extraction/legend.test.ts`

**Interfaces:**
- Consumes: `textOf` from `src/data/names.ts` and `AtlasData`, `atlasRuntime`, `ManifestError`, `MANIFEST_IDLE` from `src/data/atlas-data.ts` (Plan 03); `ExtractContext`, `runExtract` from `tools/extract/run.ts`; `writeHashed`; `stableJson`; `InteriorIndex` from Task 3.
- Produces, from `src/map/categories.ts`, which imports nothing:

  ```ts
  export type CategoryId = "general" | "exploration" | "buffs" | "other" | "hidden"
  export const CATEGORIES: ReadonlyArray<{ readonly id: CategoryId; readonly labelKey: string | undefined }>
  export const KNOWN_PIN_TYPES: ReadonlyArray<string>
  export function categoryOf(pinType: string): CategoryId
  export function isKnownPinType(pinType: string): boolean
  export function pinTypeLabelKey(pinType: string): string
  ```

  - `CATEGORIES`, in this order: `general` with `map_category_general`, `exploration` with `map_category_exploration`, `buffs` with `map_category_buffs`, `other` and `hidden` with `undefined`.
  - The 32 known types and their categories:

    | Category | Pin types |
    |---|---|
    | `general` | RoadSign, NoticeBoard, Harbor, PlayerStash, PlayerStashDiscoverable |
    | `exploration` | TreasureHuntMappin, Entrance, BossAndTreasure, Contraband, BanditCampfire, MonsterNest, RescuingTown, DungeonCrawl, BanditCamp, SpoilsOfWar, InfestedVineyard, Plegmund, WineContract, Hideout, KnightErrant, SignalingStake |
    | `buffs` | Whetstone, ArmorRepairTable, PlaceOfPower, AlchemyTable, Bookshelf, MutagenDismantle |
    | `other` | MagicLamp, Bed, WitcherHouse |
    | `hidden` | Rift, Teleport |

  - `categoryOf` of any other string is `other`. `isKnownPinType` is true for the 32.
  - `pinTypeLabelKey`: `map_location_playerstash` for both stash types, `map_location_armor_repair_table` for ArmorRepairTable, `map_location_noticeboard` for NoticeBoard, and `map_location_` followed by the lower-cased type for every other string.

- Produces, in `src/data/schema.ts`:
  - `LegendFile`: `pinTypes: ReadonlyArray<{ pinType: string; nameStringId?: StringId }>`, `categories: ReadonlyArray<{ id: string; nameStringId?: StringId }>`. Both optional fields use `Schema.optionalKey`.
  - `AtlasEntry` gains the required field `legend: string`, the path of the legend file relative to `atlas.json`.

- Produces, from `tools/extract/legend.ts`:

  ```ts
  export function legendFor(
    pinTypes: ReadonlyArray<string>,
    useKey: (key: string) => StringId | undefined,
  ): { readonly legend: LegendFile; readonly unknown: ReadonlyArray<string> }
  export function buildLegend(context: Pick<ExtractContext, "dataDir" | "coverage" | "useKey">, pinTypes: ReadonlyArray<string>): string
  ```

  - `legendFor`: one entry per distinct pin type, sorted by code unit, with `nameStringId` when `useKey(pinTypeLabelKey(type))` returns one; then the five categories in `CATEGORIES` order, with `nameStringId` when the category has a label key and `useKey` resolves it. `unknown` is the given types for which `isKnownPinType` is false, distinct and sorted.
  - `buildLegend` calls `legendFor` with `context.useKey`, adds one unresolved row `{ kind: "pin-type", reference: <type>, reason: "not a known pin type; drawn under other" }` per unknown type, writes the legend as `legend.<hash>.json` into `context.dataDir` and returns the file name.

- Modifies `tools/extract/run.ts`: after the `pin-types` row and before the strings file is written, `const legend = buildLegend(context, <the distinct pinType values of all regions>)`. `atlas.json` gains `legend: "data/<file name>"`. Because `buildLegend` goes through `useKey`, the names it uses are in the strings file and in the `strings` row.
- Modifies `tools/fixtures/pins.ts`: `pinsPart.strings` gains 9000200 "Entrance" with key `map_location_entrance`, 9000201 "Signpost" with key `map_location_roadsign`, 9000210 "General" with key `map_category_general`, 9000211 "Exploration" with key `map_category_exploration`, 9000212 "Buffs" with key `map_category_buffs`. The fixture's other two pin types, Whetstone and ArmorRepairTable, have no name, so the fallback is exercised.

- Produces, added to `src/data/names.ts`:

  ```ts
  export function pinTypeName(pinType: string, strings: StringsFile | undefined, legend: LegendFile | undefined): string | undefined
  export function categoryName(category: CategoryId, strings: StringsFile | undefined, legend: LegendFile | undefined): string | undefined
  export function featureLabel(feature: Feature, strings: StringsFile | undefined, legend: LegendFile | undefined): string
  ```

  `featureLabel` is the feature's own name, else the name of its pin type, else its `sourceTag`. The ledger's signature took loaded values only; `undefined` is accepted so that a label can be drawn while the strings or the legend are still loading, as `textOf` and `regionName` do. `categoryName` is the game's name of a category, or `undefined` for `other`, `hidden` and a legend that is not loaded; the filter panel then uses its own catalog text.

- Produces, added to `src/data/atlas-data.ts`:
  - The service gains `readonly legend: Effect.Effect<LegendFile, ManifestError>` and `interiors(id: RegionId): Effect.Effect<InteriorIndex, ManifestError>`.
  - `legend` requests `<base>` followed by the entry's `legend`. `interiors(id)` loads the region and requests `files.interiors` against its `baseUrl`. When the manifest has no `files.interiors` it succeeds with `{ region: id, interiors: [] }` and makes no request.
  - `export const legendAtom = dataAtom((data) => data.legend)` and `export const interiorsAtom = Atom.family((id: RegionId) => dataAtom((data) => data.interiors(id)))`, in the form of `entryAtom` and `featuresAtom`: Plan 03's `dataAtom` sets the idle time. Pages read them through `useDataAtom`, as the test harness below does.

- [ ] **Step 1: Write the failing test `tests/map/categories.test.ts`**

```ts
import { expect, test } from "vitest"
import { CATEGORIES, type CategoryId, KNOWN_PIN_TYPES, categoryOf, isKnownPinType, pinTypeLabelKey } from "../../src/map/categories.ts"

const GROUPS: Readonly<Record<CategoryId, ReadonlyArray<string>>> = {
  general: ["RoadSign", "NoticeBoard", "Harbor", "PlayerStash", "PlayerStashDiscoverable"],
  exploration: [
    "TreasureHuntMappin", "Entrance", "BossAndTreasure", "Contraband", "BanditCampfire", "MonsterNest", "RescuingTown", "DungeonCrawl",
    "BanditCamp", "SpoilsOfWar", "InfestedVineyard", "Plegmund", "WineContract", "Hideout", "KnightErrant", "SignalingStake",
  ],
  buffs: ["Whetstone", "ArmorRepairTable", "PlaceOfPower", "AlchemyTable", "Bookshelf", "MutagenDismantle"],
  other: ["MagicLamp", "Bed", "WitcherHouse"],
  hidden: ["Rift", "Teleport"],
}

test("each of the game's 32 pin types has its category", () => {
  for (const [category, types] of Object.entries(GROUPS)) {
    for (const type of types) expect([type, categoryOf(type)]).toEqual([type, category])
  }
  expect([...KNOWN_PIN_TYPES].toSorted()).toEqual(Object.values(GROUPS).flat().toSorted())
  expect(KNOWN_PIN_TYPES).toHaveLength(32)
})

test("an unknown type is drawn under other and is not known", () => {
  expect([categoryOf("Zeppelin"), isKnownPinType("Zeppelin")]).toEqual(["other", false])
  expect([categoryOf("roadsign"), isKnownPinType("roadsign")]).toEqual(["other", false])
  expect([categoryOf(""), isKnownPinType("RoadSign"), isKnownPinType("Bed")]).toEqual(["other", true, true])
})

test("the categories are in the game's menu order, with the game's label keys", () => {
  expect(CATEGORIES).toEqual([
    { id: "general", labelKey: "map_category_general" },
    { id: "exploration", labelKey: "map_category_exploration" },
    { id: "buffs", labelKey: "map_category_buffs" },
    { id: "other", labelKey: undefined },
    { id: "hidden", labelKey: undefined },
  ])
})

test("a pin type's label key follows the game's rule", () => {
  expect(["RoadSign", "BanditCampfire", "PlayerStash", "PlayerStashDiscoverable", "ArmorRepairTable", "NoticeBoard", "Zeppelin"].map(pinTypeLabelKey)).toEqual([
    "map_location_roadsign",
    "map_location_banditcampfire",
    "map_location_playerstash",
    "map_location_playerstash",
    "map_location_armor_repair_table",
    "map_location_noticeboard",
    "map_location_zeppelin",
  ])
})
```

- [ ] **Step 2: Write the failing test `tests/extraction/legend.test.ts`**

```ts
import { join } from "node:path"
import { Schema } from "effect"
import { expect, test } from "vitest"
import { AtlasEntry, LegendFile, StringId, StringsFile } from "../../src/data/schema.ts"
import { buildLegend, legendFor } from "../../tools/extract/legend.ts"
import { createCoverage } from "../../tools/extract/report.ts"
import { runExtract } from "../../tools/extract/run.ts"
import { emptyDir, fixtureGame, readJson } from "./helpers.ts"

const IDS: Readonly<Record<string, string>> = {
  map_location_entrance: "9000200",
  map_location_roadsign: "9000201",
  map_location_playerstash: "9000300",
  map_category_general: "9000210",
  map_category_exploration: "9000211",
  map_category_buffs: "9000212",
}
const asked: Array<string> = []
const useKey = (key: string): StringId | undefined => {
  asked.push(key)
  const id = IDS[key]
  return id === undefined ? undefined : Schema.decodeSync(StringId)(id)
}
const CATEGORY_ROWS = [{ id: "general", nameStringId: "9000210" }, { id: "exploration", nameStringId: "9000211" }, { id: "buffs", nameStringId: "9000212" }, { id: "other" }, { id: "hidden" }]

test("the legend lists each pin type once, sorted, with the name its key resolves to", () => {
  const { legend, unknown } = legendFor(["RoadSign", "Whetstone", "Entrance", "RoadSign", "PlayerStashDiscoverable", "PlayerStash"], useKey)
  expect(legend.pinTypes).toEqual([
    { pinType: "Entrance", nameStringId: "9000200" },
    { pinType: "PlayerStash", nameStringId: "9000300" },
    { pinType: "PlayerStashDiscoverable", nameStringId: "9000300" },
    { pinType: "RoadSign", nameStringId: "9000201" },
    { pinType: "Whetstone" },
  ])
  expect(legend.categories).toEqual(CATEGORY_ROWS)
  expect(unknown).toEqual([])
  expect(asked).toContain("map_location_whetstone")
  expect(asked.filter((key) => key.startsWith("map_category_")).toSorted()).toEqual(["map_category_buffs", "map_category_exploration", "map_category_general"])
})

test("a type the atlas does not know is written, drawn under other and reported", () => {
  const dataDir = emptyDir()
  const coverage = createCoverage()
  const name = buildLegend({ dataDir, coverage, useKey }, ["Zeppelin", "RoadSign", "Zeppelin"])
  expect(name).toMatch(/^legend\.[0-9a-f]{16}\.json$/)
  const legend = Schema.decodeUnknownSync(LegendFile)(readJson(join(dataDir, name)))
  expect(legend.pinTypes).toEqual([{ pinType: "RoadSign", nameStringId: "9000201" }, { pinType: "Zeppelin" }])
  expect(coverage.build("0.0.0.1").unresolved).toEqual([{ kind: "pin-type", reference: "Zeppelin", reason: "not a known pin type; drawn under other" }])
})

test("a run writes the legend, names it in atlas.json and ships its strings", async () => {
  const gameRoot = fixtureGame()
  const out = emptyDir()
  const entry = await runExtract({ gameRoot, out, detailRegions: ["fixture-land"] })
  const atlas = Schema.decodeUnknownSync(AtlasEntry)(readJson(join(out, "atlas.json")))
  expect(atlas.legend).toMatch(/^data\/legend\.[0-9a-f]{16}\.json$/)
  expect(entry.legend).toBe(atlas.legend)
  const legend = Schema.decodeUnknownSync(LegendFile)(readJson(join(out, atlas.legend)))
  expect(legend).toEqual({
    pinTypes: [{ pinType: "ArmorRepairTable" }, { pinType: "Entrance", nameStringId: "9000200" }, { pinType: "RoadSign", nameStringId: "9000201" }, { pinType: "Whetstone" }],
    categories: CATEGORY_ROWS,
  })
  const strings = Schema.decodeUnknownSync(StringsFile)(readJson(join(out, atlas.locales[0]!.strings)))
  expect(strings.strings).toEqual({
    "9000000": "Fixture Land",
    "9000001": "Fixture Crossing",
    "9000200": "Entrance",
    "9000201": "Signpost",
    "9000210": "General",
    "9000211": "Exploration",
    "9000212": "Buffs",
  })
})
```

- [ ] **Step 3: Run the tests to verify they fail**

Run: `pnpm test tests/map/categories.test.ts tests/extraction/legend.test.ts`
Expected: FAIL, cannot find `../../src/map/categories.ts` and `../../tools/extract/legend.ts`.

- [ ] **Step 4: Write `src/map/categories.ts`, the schema changes, `tools/extract/legend.ts`, the call in `run.ts` and the five fixture strings**

- [ ] **Step 5: Run the tests to verify they pass**

Run: `pnpm test tests/map/categories.test.ts tests/extraction/legend.test.ts`
Expected: 4 and 3 tests pass.

- [ ] **Step 6: Add the failing tests for the names to `tests/data/names.test.ts`**

Add `LegendFile` to the schema import, the three functions to the import from `names.ts`, `import { feature } from "../builders.ts"` (Task 3), and:

```ts
const legend = Schema.decodeSync(LegendFile)({
  pinTypes: [{ pinType: "RoadSign", nameStringId: "9000201" }, { pinType: "Whetstone" }, { pinType: "Entrance", nameStringId: "77" }],
  categories: [{ id: "general", nameStringId: "9000210" }, { id: "exploration", nameStringId: "78" }, { id: "other" }],
})
const legendStrings = Schema.decodeSync(StringsFile)({ locale: "en", strings: { "9000001": "Fixture Crossing", "9000201": "Signpost", "9000210": "General" } })
const pin = (pinType: string, tag: string, nameStringId?: string) => feature(tag, pinType, 0, 0, nameStringId === undefined ? {} : { nameStringId })

test("a feature is labelled with its own name, else its type's name, else its tag", () => {
  expect(featureLabel(pin("RoadSign", "fixture_crossing", "9000001"), legendStrings, legend)).toBe("Fixture Crossing")
  expect(featureLabel(pin("RoadSign", "unnamed_sign"), legendStrings, legend)).toBe("Signpost")
  expect(featureLabel(pin("RoadSign", "lost_name", "55"), legendStrings, legend)).toBe("Signpost")
  expect(featureLabel(pin("Whetstone", "Whetstone"), legendStrings, legend)).toBe("Whetstone")
  expect(featureLabel(pin("Entrance", "cave_door"), legendStrings, legend)).toBe("cave_door")
  expect(featureLabel(pin("Zeppelin", "zeppelin_1"), legendStrings, legend)).toBe("zeppelin_1")
})

test("while the strings or the legend are loading the label is the tag", () => {
  expect(featureLabel(pin("RoadSign", "fixture_crossing", "9000001"), undefined, legend)).toBe("fixture_crossing")
  expect(featureLabel(pin("RoadSign", "unnamed_sign"), legendStrings, undefined)).toBe("unnamed_sign")
})

test("pin types and categories have the game's name when the legend and the strings hold it", () => {
  expect([pinTypeName("RoadSign", legendStrings, legend), pinTypeName("Whetstone", legendStrings, legend), pinTypeName("Entrance", legendStrings, legend)]).toEqual(["Signpost", undefined, undefined])
  expect([categoryName("general", legendStrings, legend), categoryName("exploration", legendStrings, legend), categoryName("other", legendStrings, legend), categoryName("buffs", legendStrings, legend)]).toEqual(["General", undefined, undefined, undefined])
  expect([pinTypeName("RoadSign", undefined, legend), categoryName("general", legendStrings, undefined)]).toEqual([undefined, undefined])
})
```

- [ ] **Step 7: Add the failing tests for the data service to `tests/data/atlas-data.browser.test.tsx`**

Add `interiorsAtom`, `legendAtom` and `useDataAtom` to the import from `atlas-data.ts` (the harness reads the atoms as a page does), and below the existing constants:

```tsx
const FIRST = "first"
const SECOND = "second"
const LEGEND_URL = "/data/legend.eeeeeeeeeeeeeeee.json"
const INTERIORS_URL = "/data/regions/fixture-land/interiors.ffffffffffffffff.json"
const LEGEND = { pinTypes: [{ pinType: "RoadSign", nameStringId: "9000201" }, { pinType: "Whetstone" }], categories: [{ id: "general" }] }
const INTERIORS = {
  region: "fixture-land",
  interiors: [
    {
      id: "C0000000-00000000-00000000-00000001",
      kind: "entity",
      tags: [],
      position: { x: -80, y: -100, z: -5 },
      expansion: "base",
      floors: [],
      entrances: [],
      source: { bundle: "startup.bundle", depotPath: "levels/fixture_land/caves/cave.w2l", recordIndex: 1, contentHash: "0123456789abcdef" },
      evidence: { placement: "entity-position", footprint: "stored", entrances: "position" },
    },
  ],
}
const WITH_INTERIORS = {
  ...ALL,
  "/data/regions/fixture-land/manifest.aaaaaaaaaaaaaaaa.json": { ...MANIFEST, files: { ...MANIFEST.files, interiors: "interiors.ffffffffffffffff.json" } },
  [INTERIORS_URL]: INTERIORS,
}

function Legend({ label }: { label: string }) {
  const result = useDataAtom(legendAtom)
  const text = AsyncResult.isSuccess(result) ? `${label}: ${result.value.pinTypes.length} types` : `${label}: waiting`
  return <p>{text}</p>
}
function Interiors({ id }: { id: RegionId }) {
  const result = useDataAtom(interiorsAtom(id))
  const text = AsyncResult.isSuccess(result) ? `interiors: ${result.value.interiors.length} in ${result.value.region}` : "interiors: waiting"
  return <p>{text}</p>
}

test("two readers of the legend cause one request", async () => {
  const spy = serve({ ...ALL, [LEGEND_URL]: LEGEND })
  await show(
    <>
      <Legend label={FIRST} />
      <Legend label={SECOND} />
    </>,
  )
  await expect.element(page.getByText("first: 2 types")).toBeVisible()
  await expect.element(page.getByText("second: 2 types")).toBeVisible()
  expect(urls(spy)).toEqual(["/atlas.json", LEGEND_URL])
})

test("the interiors of a region come from the file its manifest names", async () => {
  const spy = serve(WITH_INTERIORS)
  await show(<Interiors id={region("fixture-land")} />)
  await expect.element(page.getByText("interiors: 1 in fixture-land")).toBeVisible()
  expect(urls(spy)).toEqual(["/atlas.json", INTERIORS_URL, "/data/regions/fixture-land/manifest.aaaaaaaaaaaaaaaa.json"])
})

test("a region without an interiors file has an empty index and causes no request for one", async () => {
  const spy = serve(ALL)
  await show(<Interiors id={region("fixture-land")} />)
  await expect.element(page.getByText("interiors: 0 in fixture-land")).toBeVisible()
  expect(urls(spy)).toEqual(["/atlas.json", "/data/regions/fixture-land/manifest.aaaaaaaaaaaaaaaa.json"])
})
```

In the same file, `ENTRY` gains `legend: "data/legend.eeeeeeeeeeeeeeee.json"`.

- [ ] **Step 8: Run the tests to verify they fail**

Run: `pnpm test tests/data/names.test.ts && pnpm test --project browser tests/data/atlas-data.browser.test.tsx`
Expected: FAIL. `names.ts` has no export named `featureLabel`, and `atlas-data.ts` has no export named `legendAtom`.

- [ ] **Step 9: Write the three name functions and the two service methods with their atoms**

- [ ] **Step 10: Update the earlier tests that compare whole values**

Run: `pnpm test`
Expected: the tests in this table fail, and only they. Change exactly these lines.

| File, test | Change |
|---|---|
| `tests/data/schema.test.ts`, "an unknown layer tag and an unknown schema version fail" | The entry literal gains `legend: "l.json"`, so the version is its only fault |
| `tests/data/names.test.ts`, the `entry` constant | Gains `legend: "l.json"` |
| `tests/routes/region.browser.test.tsx`, the `/atlas.json` value in `FILES` | Gains `legend: "data/legend.eeeeeeeeeeeeeeee.json"`. The file itself is not served; the page must work without it |
| `tests/extraction/fixture-game.test.ts`, "the fixture has an obfuscated English table and a plain second table" | The list of English strings gains `[9000200, "Entrance"]`, `[9000201, "Signpost"]`, `[9000210, "General"]`, `[9000211, "Exploration"]`, `[9000212, "Buffs"]` after the third entry. `en.keys.size` is 7 |
| `tests/extraction/run.test.ts`, "the output is atlas.json, the marker and hashed files under data" | The file list gains `"data/legend.<hash>.json"`, after the coverage file. The expected `atlas.json` gains `legend: expect.stringMatching(/^data\/legend\.[0-9a-f]{16}\.json$/)` |
| `tests/extraction/run.test.ts`, "the strings file holds only the strings a manifest refers to" | Rename it "the strings file holds only the strings a manifest or the legend refers to". The expected `strings` gain `"9000200": "Entrance"`, `"9000201": "Signpost"`, `"9000210": "General"`, `"9000211": "Exploration"`, `"9000212": "Buffs"` |
| `tests/extraction/run.test.ts`, "the coverage report counts every family" | `strings` is found 7, emitted 7 |

The type check also needs one change no test run shows: in `tests/routes/region.browser.test.tsx`, Task 1's `DYING` service gains `legend: Effect.die("boom")` and `interiors: () => Effect.die("boom")`, because `AtlasData.of` takes every member of the service.

Run: `pnpm test && pnpm run typecheck && pnpm run lint && pnpm run format:check`
Expected: 3 + 3 new tests pass with the rest; every command exits 0.

- [ ] **Step 11: Check the real legend in `tests/extraction/real-game.test.ts`**

In "the whole pipeline, twice": the `strings` row is `{ family: "strings", found: 291, emitted: 291, skipped: [] }`, and `Object.keys(strings.strings)` has length 291. Add, with `LegendFile` imported:

```ts
  const legend = Schema.decodeUnknownSync(LegendFile)(readJson(join(first, entry.legend)))
  expect(legend.pinTypes).toHaveLength(32)
  expect(legend.pinTypes.filter((row) => row.nameStringId === undefined).map((row) => row.pinType)).toEqual(["Teleport"])
  const typeName = (pinType: string): string | undefined => {
    const id = legend.pinTypes.find((row) => row.pinType === pinType)?.nameStringId
    return id === undefined ? undefined : strings.strings[id]
  }
  expect(["RoadSign", "Whetstone", "BanditCamp", "BanditCampfire", "DungeonCrawl", "PlayerStashDiscoverable", "Entrance"].map(typeName)).toEqual([
    "Signpost",
    "Grindstone",
    "Person(s) in Distress",
    "Bandit Camp",
    "Monster Den",
    "Stash",
    "Entrance",
  ])
  expect(legend.categories.map((row) => [row.id, row.nameStringId === undefined ? undefined : strings.strings[row.nameStringId]])).toEqual([
    ["general", "General"],
    ["exploration", "Exploration"],
    ["buffs", "Buffs"],
    ["other", undefined],
    ["hidden", undefined],
  ])
  expect(coverage.unresolved.filter((row) => row.kind === "pin-type")).toEqual([])
```

Run, with the game root set: `pnpm test tests/extraction/real-game.test.ts`
Expected: all its tests pass.

- [ ] **Step 12: Commit**

```bash
git add .oxlintrc.json src/map/categories.ts src/data tools/extract/legend.ts tools/extract/run.ts tools/fixtures/pins.ts tests
git commit -m "feat: add pin categories and a legend of the game's names"
```

---

### Task 6: Preferences in `localStorage`

Prototype: this test ran in Browser Mode on 2026-12-08 against these exact atom forms, with `effect` 4.2.1, `@effect/atom-react` 4.2.1 and `@effect/platform-browser` 4.2.1. One thing it showed: an atom writes its default to storage when it is first read, so a key can hold the text `null` before anything was chosen. No test may assert that a key is absent.

**As built (commits e4c38cd, bc63801).** `tsconfig.json` is in the task's files: its `allowedUnstableApis` gains `"@effect/platform-browser/BrowserKeyValueStore#layerLocalStorage"`, the narrowest entry (the type check reports `layerLocalStorage` as an unstable API otherwise), and `docs/stack.md` lists it with the other allowed entries. Later code that uses another unstable export adds its own `#export` entry.

**Files:**
- Create: `src/state/preferences.ts`
- Modify: `tsconfig.json`, `docs/stack.md` (as built)
- Test: `tests/state/preferences.browser.test.tsx`

**Interfaces:**
- Consumes: `Expansion`, `LayerKind`, `LocaleTag`, `QuestId`, `RegionId` from `src/data/schema.ts`; `DEFAULT_LOCALE` from `src/data/atlas-data.ts`.
- Produces, from `src/state/preferences.ts`:

  ```ts
  export const Filters = Schema.Struct({
    hiddenCategories: Schema.Array(Schema.String),
    hiddenExpansions: Schema.Array(Expansion),
  })
  export type Filters = typeof Filters.Type
  export const DEFAULT_FILTERS: Filters            // { hiddenCategories: ["hidden"], hiddenExpansions: [] }
  export const StoredView = Schema.Struct({
    x: Schema.Finite,
    y: Schema.Finite,
    res: Schema.Finite.check(Schema.isGreaterThan(0)),
    layer: Schema.optionalKey(LayerKind),
  })
  export type StoredView = typeof StoredView.Type

  const runtime = Atom.runtime(BrowserKeyValueStore.layerLocalStorage)
  export const filtersAtom = Atom.kvs({ runtime, key: "atlas.filters", schema: Filters, defaultValue: () => DEFAULT_FILTERS })
  export const localeAtom = Atom.kvs({ runtime, key: "atlas.locale", schema: LocaleTag, defaultValue: () => DEFAULT_LOCALE })
  export const lastViewAtom = Atom.family((region: RegionId) =>
    Atom.kvs({ runtime, key: `atlas.view.${region}`, schema: Schema.UndefinedOr(StoredView), defaultValue: () => undefined }),
  )
  export const spoilersAtom = Atom.kvs({ runtime, key: "atlas.spoilers", schema: Schema.Array(QuestId), defaultValue: (): ReadonlyArray<QuestId> => [] })
  ```

  - `Atom` is from `effect/reactivity`, `BrowserKeyValueStore` from `@effect/platform-browser`.
  - `hiddenCategories` is an array of strings, not of `CategoryId`, so a value stored by a later version with more categories still decodes. Plan 05 adds `hiddenQuestTypes` to `Filters`.
  - A stored value that is not JSON, or that does not decode, reads as the default. The atom does this itself; nothing in this file catches an error.
  - `StoredView` is Plan 03's `Camera` plus the layer that was shown. `layer` is absent for a region without artwork.
  - Nothing reads `localeAtom` or `spoilersAtom` yet: the first is for roadmap Task 6, the second for Plan 05.

- [ ] **Step 1: Write the failing test `tests/state/preferences.browser.test.tsx`**

```tsx
import { RegistryContext, useAtom, useAtomValue } from "@effect/atom-react"
import { Schema } from "effect"
import { AtomRegistry } from "effect/reactivity"
import { beforeEach, expect, test } from "vitest"
import { page } from "vitest/browser"
import { render } from "vitest-browser-react"
import { RegionId } from "../../src/data/schema.ts"
import { DEFAULT_FILTERS, filtersAtom, lastViewAtom, localeAtom, spoilersAtom } from "../../src/state/preferences.ts"

const FIXTURE = Schema.decodeSync(RegionId)("fixture-land")
const OTHER = Schema.decodeSync(RegionId)("other-land")
const HIDE_BUFFS = "hide buffs"
const MOVE = "move"

function Panel() {
  const [filters, setFilters] = useAtom(filtersAtom)
  const [view, setView] = useAtom(lastViewAtom(FIXTURE))
  const other = useAtomValue(lastViewAtom(OTHER))
  const locale = useAtomValue(localeAtom)
  const spoilers = useAtomValue(spoilersAtom)
  const lines = [
    `hidden: ${filters.hiddenCategories.join(",")} / ${filters.hiddenExpansions.join(",")}`,
    `view: ${view === undefined ? "none" : `${view.x},${view.y},${view.res},${view.layer ?? "no layer"}`}`,
    `other view: ${other === undefined ? "none" : "some"}`,
    `locale: ${locale}`,
    `spoilers: ${spoilers.length}`,
  ]
  return (
    <div>
      {lines.map((line) => (
        <p key={line}>{line}</p>
      ))}
      <button onClick={() => setFilters({ ...filters, hiddenCategories: [...filters.hiddenCategories, "buffs"] })}>{HIDE_BUFFS}</button>
      <button onClick={() => setView({ x: 12.5, y: -3, res: 2, layer: "outdoor" })}>{MOVE}</button>
    </div>
  )
}
const mount = () =>
  render(
    <RegistryContext.Provider value={AtomRegistry.make()}>
      <Panel />
    </RegistryContext.Provider>,
  )

beforeEach(() => {
  localStorage.clear()
})

test("the filters start at the default, and a change is stored and survives a new registry", async () => {
  const first = await mount()
  await expect.element(page.getByText("hidden: hidden /")).toBeVisible()
  expect(DEFAULT_FILTERS).toEqual({ hiddenCategories: ["hidden"], hiddenExpansions: [] })
  await page.getByRole("button", { name: HIDE_BUFFS }).click()
  await expect.element(page.getByText("hidden: hidden,buffs /")).toBeVisible()
  expect(JSON.parse(localStorage.getItem("atlas.filters") ?? "null")).toEqual({ hiddenCategories: ["hidden", "buffs"], hiddenExpansions: [] })
  await first.unmount()
  await mount()
  await expect.element(page.getByText("hidden: hidden,buffs /")).toBeVisible()
})

test("a stored value that fails its schema, or is not JSON, falls back to the default", async () => {
  localStorage.setItem("atlas.filters", JSON.stringify({ hiddenCategories: "all", hiddenExpansions: [] }))
  localStorage.setItem("atlas.view.fixture-land", "{not json")
  localStorage.setItem("atlas.locale", JSON.stringify(7))
  localStorage.setItem("atlas.spoilers", JSON.stringify({ quest: 1 }))
  await mount()
  await expect.element(page.getByText("hidden: hidden /")).toBeVisible()
  await expect.element(page.getByText("view: none")).toBeVisible()
  await expect.element(page.getByText("locale: en")).toBeVisible()
  await expect.element(page.getByText("spoilers: 0")).toBeVisible()
})

test("an expansion that does not exist makes the whole stored filter invalid", async () => {
  localStorage.setItem("atlas.filters", JSON.stringify({ hiddenCategories: ["general"], hiddenExpansions: ["thronebreaker"] }))
  await mount()
  await expect.element(page.getByText("hidden: hidden /")).toBeVisible()
})

test("the last view is kept for each region on its own", async () => {
  const first = await mount()
  await expect.element(page.getByText("view: none")).toBeVisible()
  await page.getByRole("button", { name: MOVE }).click()
  await expect.element(page.getByText("view: 12.5,-3,2,outdoor")).toBeVisible()
  await expect.element(page.getByText("other view: none")).toBeVisible()
  expect(JSON.parse(localStorage.getItem("atlas.view.fixture-land") ?? "null")).toEqual({ x: 12.5, y: -3, res: 2, layer: "outdoor" })
  await first.unmount()
  await mount()
  await expect.element(page.getByText("view: 12.5,-3,2,outdoor")).toBeVisible()
})

test("stored values with the right shape are read", async () => {
  localStorage.setItem("atlas.locale", JSON.stringify("pl"))
  localStorage.setItem("atlas.spoilers", JSON.stringify(["q1", "q2"]))
  localStorage.setItem("atlas.filters", JSON.stringify({ hiddenCategories: [], hiddenExpansions: ["blood-and-wine"] }))
  await mount()
  await expect.element(page.getByText("locale: pl")).toBeVisible()
  await expect.element(page.getByText("spoilers: 2")).toBeVisible()
  await expect.element(page.getByText("hidden: / blood-and-wine")).toBeVisible()
})
```

- [ ] **Step 2: Run the test to verify it fails**

Run: `pnpm test --project browser tests/state/preferences.browser.test.tsx`
Expected: FAIL, cannot find `../../src/state/preferences.ts`.

- [ ] **Step 3: Write `src/state/preferences.ts`**

Exactly the Interfaces block, with its imports.

- [ ] **Step 4: Run the test to verify it passes**

Run: `pnpm test --project browser tests/state/preferences.browser.test.tsx`
Expected: 5 tests pass.

- [ ] **Step 5: Run the checks and commit**

Run: `pnpm test && pnpm run typecheck && pnpm run lint && pnpm run format:check`
Expected: all pass.

```bash
git add src/state/preferences.ts tests/state/preferences.browser.test.tsx tsconfig.json docs/stack.md
git commit -m "feat: keep filters, locale, last view and spoilers in localStorage"
```

---

### Task 7: Pin symbols from the world map movie

Layout and counts: [data sources](../../data-sources.md), section Flash movies and map pin symbols. What the app does with the symbols: [`docs/ui.md`](../../ui.md), section 7. This task writes the file; Task 9 draws it.

**As built (commits 9eb3030, dbe2bbf, 857ba6c, 6f405a8, 61a3191, c00290f, then Task 8).** The byte-level `readSwfTextures` named below does not exist: a stage parses a movie's resource once and reads it with `swfMovieOf` and `swfTexturesOf` (`tools/extract/swf.ts`), through `loadMovie(game, file)` in `tools/extract/pin-symbols.ts` since Task 8. `readSwfResource` remains for the font movie. `SWF_VERSIONS` is `[12, 15]` for every movie (Task 8; no `FONT_SWF_VERSIONS`). The symbols file holds every `Filter` layer the movie has, QuestAvailableBaW's glow among them.

The task needs the distinct pin types that Task 5 hands to `buildLegend`, and the Entrance pins that Task 4 adds to the fixture. The repository holds no game artwork: the fixture movie below is the atlas's own drawing (squares, a dome and a rectangle as the one glyph), and the test against the real movie is skipped without `ATLAS_GAME_ROOT`.

The prototype ran on 2026-12-08. It was a scratch reader and model in plain JavaScript, written from that section, and it read the installed game.

- **Size.** The 130 vector symbols came to 286,135 bytes of JSON (the prototype skipped filters, so QuestAvailableBaW was among them without its glow), or 76,065 bytes with gzip at level 9. Two runs were byte-identical.
- **Accuracy.** Each symbol was drawn with `Path2D` (even-odd) in Chromium through Playwright 1.65.2, at 8 and at 16 times its size, and compared with an SVG of the same frame written by an earlier reader. The largest channel difference was 148 of 255 at 8×. At 16×, 0.108 % of inked pixels differed by more than 64; these are anti-aliasing seams one pixel wide.
- **Fixture.** The fixture movie of this task was written by a JavaScript copy of the writer specified below and read back by the same prototype. Every path string, viewBox and byte offset in Step 1 comes from that run.
- **The six frames that are not vector (fidelity phase 3).** The 136 frames are 130 vector frames (QuestAvailableBaW among them: vector paths under a glow), five bitmap frames and QuestReturn, a text field under a drop shadow; counting QuestReturn's glyph as vector gives 131 and 5, the same partition. A second scratch stage read the six frames of the installed game and wrote them in the layer kinds `Image` and `Filter` below. A Chromium canvas drew them, and they were compared with JPEXS 26.6.0 renders of the same frames at the map scale ×1.984 and the legend scale ×1.8, at device pixel ratios 1, 2 and 3. The five bitmap frames came within the harness's thresholds at every scale and ratio, and their model matched the game's frames on 0.00 % of pixels. QuestReturn's glyph matched (3.11 % and 3.23 % of pixels without the filter, anti-aliasing), but its drop shadow differed from JPEXS's by 10–31 % of pixels. This is not settled: JPEXS draws that filter differently on a text field than on a shape, and neither JPEXS's blur nor the canvas's is known to be Scaleform's. The fixture's QuestReturn test pins the filter's values, not its look.
- **The fixture's bitmap and text frames.** The new byte offsets come from the same JavaScript writer, extended by the rules below (sub-image, external image, edit text, colour transform, filters). The expected layers of the two frames were worked out by the rules of this task, not read back by a prototype reader; the scratch stage that drew the game's frames used the same rules.

Not prototyped: the TypeScript code, the CR2W wrapper of the fixture, the fixture's texture chunk, font movie and `fonts.xml`.

**Files:**
- Create: `tools/extract/swf.ts`, `tools/extract/swf-shapes.ts`, `tools/extract/pin-symbols.ts`, `tools/extract/png.ts`, `tools/fixtures/write-swf.ts`, `tools/fixtures/pin-symbols.ts`
- Modify: `src/data/schema.ts`, `tools/extract/dxt.ts`, `tools/extract/run.ts`, `tools/fixtures/build.ts`
- Modify, tests of earlier tasks: `tests/extraction/run.test.ts`, `tests/extraction/real-game.test.ts`, and each test the table of Step 6 names
- Test: `tests/extraction/swf.test.ts`, `tests/extraction/pin-symbols.test.ts`

**Interfaces:**
- Consumes: `ByteReader` from `tools/extract/bytes.ts`; `CorruptInput`, `UnsupportedVersion` and `MissingResource` from `tools/extract/errors.ts`; `Game` from `tools/extract/game.ts`; `parseResource` and `Cr2wChunk` from `tools/extract/cr2w.ts`, whose `tail` is the bytes after a chunk's property list, a view of the caller's bytes; `chunkFields` from `tools/extract/stored-fields.ts`; `ExtractContext` and `runExtract` from `tools/extract/run.ts`; `contentHash` and `writeHashed` from `tools/hash.ts`; `stableJson` from `tools/extract/json.ts`; `FixturePart` and `FIXTURE_PARTS` from `tools/fixtures/build.ts`; `writeResource` and `prop` from `tools/fixtures/write-resource.ts`, which already writes an enum type as its name; `SourceRef` from `src/data/schema.ts`; `decodeDxt5` from `tools/extract/dxt.ts`; `caught`, `corruptInput`, `fixtureGame`, `emptyDir`, `loadAtlas`, `readJson`, `sourceRow` and `withStageContext` from `tests/extraction/helpers.ts`. From Task 5: the distinct `pinType` values that `run.ts` hands to `buildLegend`.
- No change to `tools/extract/cr2w.ts`: `Cr2wChunk.tail` already holds each chunk's tail as a view of the resource's bytes.

- Produces, added to `src/data/schema.ts`:

  ```ts
  const PATH_NUMBER = String.raw`-?\d+(?:\.\d)?`
  const POINT = `${PATH_NUMBER} ${PATH_NUMBER}`
  export const PinPath = Schema.String.check(
    Schema.isPattern(new RegExp(`^(?:M${POINT}(?:L${POINT}|Q${POINT} ${POINT}|M${POINT}|Z)*)+$`)),
  ).pipe(Schema.brand("PinPath"))
  export type PinPath = typeof PinPath.Type

  export const PinSymbolId = Schema.String.check(Schema.isPattern(/^[A-Za-z][A-Za-z0-9_]*$/)).pipe(Schema.brand("PinSymbolId"))
  export type PinSymbolId = typeof PinSymbolId.Type

  export const PinPaintRole = Schema.Literals(["glyph", "dark", "disabled", "quest", "questAvailable", "travel", "heartsOfStone", "bloodAndWine"])
  export type PinPaintRole = typeof PinPaintRole.Type

  export const PinPaint = Schema.Struct({
    colour: Schema.String.check(Schema.isPattern(/^#[0-9a-f]{6}$/)),
    role: Schema.optionalKey(PinPaintRole),
  })
  export type PinPaint = typeof PinPaint.Type

  const fill = { d: PinPath, paint: PinPaint }
  const stroke = {
    d: PinPath,
    paint: PinPaint,
    width: Schema.Int.check(Schema.isGreaterThan(0)),
    cap: Schema.Literals(["round", "butt", "square"]),
    join: Schema.Literals(["round", "bevel", "miter"]),
    miterLimit: Schema.optionalKey(Schema.Finite.check(Schema.isGreaterThan(0))),
  }
  export const PinPaintLayer = Schema.TaggedUnion({ Fill: fill, Stroke: stroke })
  export type PinPaintLayer = typeof PinPaintLayer.Type

  const image = {
    href: Schema.String.check(Schema.isPattern(/^data\/pin-bitmap\.[0-9a-f]{16}\.png$/)),
    width: Schema.Int.check(Schema.isGreaterThan(0)),
    height: Schema.Int.check(Schema.isGreaterThan(0)),
    matrix: Schema.Tuple([Schema.Finite, Schema.Finite, Schema.Finite, Schema.Finite, Schema.Finite, Schema.Finite]),
    clip: PinPath,
    smooth: Schema.Boolean,
  }
  export const PinFilter = Schema.Struct({
    type: Schema.Literals(["dropShadow", "glow"]),
    colour: Schema.String.check(Schema.isPattern(/^#[0-9a-f]{6}$/)),
    alpha: Schema.Finite.check(Schema.isBetween({ minimum: 0, maximum: 1 })),
    blurX: Schema.Finite.check(Schema.isGreaterThanOrEqualTo(0)),
    blurY: Schema.Finite.check(Schema.isGreaterThanOrEqualTo(0)),
    passes: Schema.Int.check(Schema.isBetween({ minimum: 1, maximum: 31 })),
    strength: Schema.Finite.check(Schema.isGreaterThanOrEqualTo(0)),
    angle: Schema.Finite,
    distance: Schema.Finite,
    knockout: Schema.Boolean,
  })
  export type PinFilter = typeof PinFilter.Type
  export const PinFilteredLayer = Schema.TaggedUnion({ Fill: fill, Stroke: stroke, Image: image })
  export type PinFilteredLayer = typeof PinFilteredLayer.Type
  export const PinLayer = Schema.TaggedUnion({
    Fill: fill,
    Stroke: stroke,
    Image: image,
    Clip: { clips: Schema.NonEmptyArray(PinPath), layers: Schema.NonEmptyArray(PinPaintLayer) },
    Filter: { filters: Schema.NonEmptyArray(PinFilter), layers: Schema.NonEmptyArray(PinFilteredLayer) },
  })
  export type PinLayer = typeof PinLayer.Type

  export const PinSymbol = Schema.Struct({
    id: PinSymbolId,
    frame: Schema.Natural,
    viewBox: Schema.Tuple([Schema.Int, Schema.Int, Schema.Int.check(Schema.isGreaterThan(0)), Schema.Int.check(Schema.isGreaterThan(0))]),
    layers: Schema.NonEmptyArray(PinLayer),
  })
  export type PinSymbol = typeof PinSymbol.Type

  export const PinSymbolsFile = Schema.Struct({
    source: SourceRef,
    spriteClass: Schema.String,
    symbols: Schema.Array(PinSymbol),
  })
  export type PinSymbolsFile = typeof PinSymbolsFile.Type
  ```

  - **Units.** Every coordinate is in twips, the movie's unit: 20 twips are 1 pixel of the game's 1920 × 1080 stage. `viewBox` is `[minX, minY, width, height]`, the bounds rounded outward to whole twips. The point (0, 0) is the pin's anchor.
  - **Path data.** `d` holds only `M`, `L`, `Q` and `Z` with absolute coordinates. A number has at most one decimal, no trailing zero, and is never `-0`.
  - **Layers.** A layer is drawn in order, each `Fill` with the even-odd rule. A `Clip` intersects all of its `clips` paths (each one even-odd) and draws its `layers` inside them. Clips do not nest: a clip inside a clip becomes one `Clip` whose `clips` list both paths. The schema is not recursive for that reason; on the real game a group has at most two paths.
  - **Images.** An `Image` draws the PNG at `href` (relative to `atlas.json`, like `pinSymbols`), `width` by `height` pixels, through `matrix` `[a, b, c, d, tx, ty]` from bitmap pixels to twips, inside its `clip` path (even-odd), sampled smoothly when `smooth` is set. The colour transform of the placement is already applied to the PNG's pixels, which are unpremultiplied RGBA. Outside the bitmap and inside the clip, the bitmap's edge pixels repeat: a clipped bitmap fill in Flash extends its edges.
  - **Filters.** A `Filter` draws its `layers` into a layer of its own and applies its `filters` in order, as Flash does: the filters are in stage pixels (1 stage pixel = 20 twips) and are not scaled by the symbol's matrix, only by the stage's scale on screen. `alpha` is the filter colour's alpha divided by 255. A Filter holds no Clip and no Filter, so the schema stays flat. On the real game two Filters, QuestReturn's drop shadow and QuestAvailableBaW's glow, each hold one Fill. The view box includes a filter's reach (the bounds rule below), so the app needs no room for it.
  - **Stroke widths** are whole twips, at least 1.
  - **Paint.** `colour` is always the literal colour, so the file can be drawn with no theme. `role` is present when the colour belongs to a group of `PAINT_ROLES`. The app does not draw from the role: by `docs/ui.md` section 7.3 it replaces a colour equal to a token's game value with the token's value and draws every other colour as it is (Task 9). The role stays in the file for the coverage of colours and for the real-game test.
  - **Source.** `source` is the movie's resource: `recordIndex` is the index of the `CSwfResource` chunk (0), `contentHash` the `contentHash` of the resource's bytes. `frame` is the frame index in the sprite, so a symbol can be traced to the movie.
  - **The manifest field.** `AtlasEntry` gains `pinSymbols: Schema.optionalKey(Schema.String)`, the path of the file relative to `atlas.json`. The field is absent when the game has no usable movie; Task 9 then draws each pin as the atlas's badge of `docs/ui.md` section 12, and the coverage report says why. The PNG files of `Image` layers are not listed in `atlas.json`; the symbols file names them.

- Produces, from `tools/extract/swf.ts`:

  ```ts
  export const SWF_SIGNATURE = "CFX"
  export const SWF_VERSIONS: ReadonlyArray<number> = [12]
  export interface SwfRect { readonly xMin: number; readonly yMin: number; readonly xMax: number; readonly yMax: number }
  export interface SwfMatrix { readonly a: number; readonly b: number; readonly c: number; readonly d: number; readonly tx: number; readonly ty: number }
  export interface SwfColourTransform {
    readonly multiply: readonly [number, number, number, number]   // already divided by 256
    readonly add: readonly [number, number, number, number]
  }
  export type SwfFilter =
    | {
        readonly type: "dropShadow" | "glow"
        readonly rgba: readonly [number, number, number, number]
        readonly blurX: number
        readonly blurY: number
        readonly angle: number            // 0 for a glow
        readonly distance: number         // 0 for a glow
        readonly strength: number
        readonly inner: boolean
        readonly knockout: boolean
        readonly passes: number
      }
    | { readonly type: "other"; readonly filterId: number }
  export interface SwfPlacement {
    readonly depth: number
    readonly characterId: number
    readonly matrix: SwfMatrix
    readonly colourTransform?: SwfColourTransform
    readonly clipDepth?: number
    readonly name?: string
    readonly filters?: ReadonlyArray<SwfFilter>
  }
  export interface SwfFrame {
    readonly index: number
    readonly label?: string
    readonly display: ReadonlyArray<SwfPlacement>                 // sorted by depth
  }
  export type SwfCharacter =
    | { readonly kind: "shape"; readonly id: number; readonly version: 1 | 2 | 3 | 4; readonly bounds: SwfRect; readonly shape: SwfShape }
    | { readonly kind: "sprite"; readonly id: number; readonly frames: ReadonlyArray<SwfFrame> }
    | { readonly kind: "subImage"; readonly id: number; readonly imageId: number; readonly x1: number; readonly y1: number; readonly x2: number; readonly y2: number }
    | {
        readonly kind: "text"
        readonly id: number
        readonly bounds: SwfRect
        readonly fontId?: number
        readonly fontClass?: string
        readonly height: number                                     // twips
        readonly rgba?: readonly [number, number, number, number]
        readonly align: number                                      // 0 left, 1 right, 2 centre, 3 justify; 0 without a layout
        readonly leftMargin: number
        readonly indent: number
        readonly html: boolean
        readonly text: string
      }
    | {
        readonly kind: "font"
        readonly id: number
        readonly name: string
        readonly bold: boolean
        readonly italic: boolean
        readonly ascent: number                                     // glyph units, 20480 per em
        readonly glyphs: ReadonlyArray<{ readonly code: number; readonly advance: number; readonly shape: SwfShape }>
      }
    | { readonly kind: "other"; readonly id: number; readonly code: number }
  export interface SwfExternalImage { readonly id: number; readonly fileName: string; readonly width: number; readonly height: number }
  export interface SwfMovie {
    readonly file: string
    readonly version: number
    readonly frame: SwfRect
    readonly frameRate: number
    readonly frameCount: number
    readonly characters: ReadonlyMap<number, SwfCharacter>
    readonly classes: ReadonlyMap<string, number>                  // SymbolClass name → character id
    readonly externalImages: ReadonlyMap<number, SwfExternalImage> // DefineExternalImage2 by its u32 id
  }
  export interface SwfTexture { readonly linkageName: string; readonly width: number; readonly height: number; readonly rgba: Uint8Array }
  export function readSwfTail(tail: Uint8Array, file: string): { readonly version: number; readonly body: Uint8Array }
  export function parseMovie(body: Uint8Array, version: number, file: string): SwfMovie
  export function readSwfResource(bytes: Uint8Array, file: string): SwfMovie
  export function readSwfTextures(bytes: Uint8Array, file: string): ReadonlyMap<string, SwfTexture>
  ```

  - `readSwfTail` reads the tail layout of the data sources section with a `ByteReader` over `tail`, so its offsets count from the start of the tail.
    - A signature other than `CFX` throws `UnsupportedVersion { file, found: "signature <sig>", supported: "signature CFX" }`. A version byte not in `SWF_VERSIONS` throws `UnsupportedVersion { file, found: "SWF <n>", supported: "SWF 12" }`. Only version 12 tags were checked against the game; a new version is a finding, not something to guess at.
    - A size field that runs past the tail throws `CorruptInput` at offset 0.
    - The stream is `tail.subarray(12, 4 + size)`, inflated with `inflateSync` from `node:zlib`. A failed inflate throws `CorruptInput` at offset 12 whose reason starts with `zlib stream: `.
    - Inflated data shorter than `declared length − 8` throws `CorruptInput` at offset 8 with the reason `declares <declared> bytes; the stream holds <inflated + 8>`.
    - `body` is the first `declared length − 8` bytes of the inflated data. The padding after it is not checked, because it is not zero in the game's files.
  - `parseMovie` reads the header and the tags, with every offset counted from the start of `body`.
    - It decodes the tags and structures of the data sources section: the shape tags 2, 22, 32 and 83 through `readShape`, DefineSprite 39 with its own tag list, PlaceObject2 26, PlaceObject3 70, RemoveObject2 28, ShowFrame 1, FrameLabel 43, SymbolClass 76 and End 0.
    - It also decodes, from the SWF File Format Specification v19 and the Scaleform tags as the game stores them:
      - DefineEditText 37 into a `text` character: the id, the bounds RECT, two flag bytes, then the font id (HasFont), the font class string (HasFontClass, Scaleform), the height u16 when either is set, the RGBA (HasTextColor), the max length u16 (HasMaxLength), the layout (HasLayout: align u8, left and right margins u16, indent u16, leading s16), the variable name string, and the initial text string (HasText). `html` is the HTML flag.
      - DefineFont3 75 into a `font` character: the flags byte, the language byte, the name (u8 length, then bytes, trailing NULs dropped), the glyph count, the offset table (u32 when WideOffsets is set, else u16) and the code table offset, the glyph shapes (`readGlyphShape` over each glyph's span), the code table (u16 when WideCodes is set, else u8), and when HasLayout is set the ascent, descent, leading, the advance table and the bounds table; the kerning table is skipped by the tag length. Glyph coordinates are in units of 1/20480 em.
      - GFx DefineSubImage 1008 into a `subImage` character: id, image id, then x1, y1, x2, y2, all u16; the rectangle is in pixels of the image.
      - GFx DefineExternalImage2 1009 into `externalImages`: the u32 id, the u16 bitmap format, the u16 target width and height, the export name and the file name (each a u8 length and that many bytes). It is not a character: the game's ids carry 9 in their high half (`0x9 << 16 | n` for the atlas that sub-images cut up), and the low half would collide with character 0.
      - The PlaceObject3 filter list (HasFilterList) into the placement's `filters`. DropShadow (id 0) is RGBA, blurX, blurY, angle and distance as 16.16 fixed, strength as 8.8 fixed, then one byte: inner, knockout, composite source, and five bits of passes. Glow (id 2) is RGBA, blurX, blurY, strength and the same byte. Every other filter id is read to its length (Blur 9 bytes, Bevel 27, ColorMatrix 80, Convolution and the two gradient filters by their counts) and kept as `other`.
    - For each tag of `OTHER_CHARACTER_TAGS` = `[6, 7, 10, 11, 14, 20, 21, 33, 34, 35, 36, 46, 48, 60, 84, 87, 90]` it records the first u16 as an `other` character with the tag's code.
    - Every other tag is skipped by its length.
    - A decoded tag that does not end exactly at its length throws `CorruptInput` at the tag's start with the reason `tag <code>: decoded <n> of <length> bytes`. A tag whose length runs past the end of the enclosing list throws at the tag's start with the reason `tag <code> runs past <end>`. A list without an End tag throws at the list's end with the reason `no End tag`. A read past the end of a tag throws at the offset of the byte that was missing.
    - A tag header uses the short or the long form; both are accepted everywhere.
    - The movie's own display list is not built. A sprite's frames are built by the display list rules of the data sources section:
      - A PlaceObject without move on an occupied depth throws `CorruptInput` at the tag's start, and so does a move on an empty depth.
      - Clip actions, and the PlaceObject3 fields after the filter list (blend mode, bitmap cache), are skipped by the tag length.
      - A frame's `label` is the last FrameLabel before its ShowFrame.
  - `readSwfResource` takes the chunk of class `CSwfResource` from `parseResource(bytes, file)` and reads its `tail`. It calls `readSwfTail(tail, file)`, then `parseMovie(body, version, \`${file}:movie\`)`. A resource without such a chunk throws `MissingResource { depotPath: file }`.
  - `readSwfTextures` reads every chunk of class `CSwfTexture` of the same resource through `chunkFields(resource, chunk)`: `linkageName` with `fields.string`, `width` and `height` with `fields.number`, and `compression` with `fields.string`, because the reader decodes an enum as its name (`TCM_DXTAlpha` for DXT5, `TCM_DXTNoAlpha` for DXT1). Each of the four is read with `fields.required`. The chunk's `tail` is a u32 that is not read, a u32 mip count, and per mip five u32 (width, height, pitch, size, one more) and `size` bytes. Only mip 0 is decoded: DXT5 through `decodeDxt5`, DXT1 through a `decodeDxt1` added next to it in `tools/extract/dxt.ts` (the DXT1 texture of the world map movie is not used by a pin; the decoder is there so a new build is not a crash). A tail that does not end exactly after the last mip throws `CorruptInput` at the tail's end. Another compression throws `UnsupportedVersion { file, found: "texture <compression>", supported: "TCM_DXTAlpha, TCM_DXTNoAlpha" }`. On the real game's world map movie there are five such chunks, each with one mip; the pins use `panel-worldmap{aba26261}_i1.dds`, 1024 × 1016, DXT5.

- Produces, from `tools/extract/swf-shapes.ts`:

  ```ts
  export type SwfFillStyle =
    | { readonly kind: "solid"; readonly rgba: readonly [number, number, number, number] }
    | { readonly kind: "gradient"; readonly type: 0x10 | 0x12 | 0x13 }
    | { readonly kind: "bitmap"; readonly bitmapId: number }
  export interface SwfLineStyle {
    readonly width: number
    readonly rgba: readonly [number, number, number, number]
    readonly cap: "round" | "butt" | "square"
    readonly join: "round" | "bevel" | "miter"
    readonly miterLimit?: number
    readonly hasFill: boolean
    readonly noScale: boolean          // no horizontal or no vertical scale
  }
  export interface SwfStyleSet { readonly fills: ReadonlyArray<SwfFillStyle>; readonly lines: ReadonlyArray<SwfLineStyle> }
  export interface SwfEdge {
    readonly set: number
    readonly fill0: number
    readonly fill1: number
    readonly line: number
    readonly x0: number
    readonly y0: number
    readonly x1: number
    readonly y1: number
    readonly control?: { readonly x: number; readonly y: number }
  }
  export interface SwfShape { readonly styleSets: ReadonlyArray<SwfStyleSet>; readonly edges: ReadonlyArray<SwfEdge> }
  export class BitReader {
    constructor(bytes: Uint8Array, file: string, start: number, end: number)
    get offset(): number
    ub(width: number): number
    sb(width: number): number
    fb(width: number): number
    align(): void
    u8(): number
    u16(): number
    rect(): SwfRect
    matrix(): SwfMatrix
    colourTransform(): SwfColourTransform
    string(): string
  }
  export function readShape(reader: BitReader, version: 1 | 2 | 3 | 4): SwfShape
  export function readGlyphShape(reader: BitReader): SwfShape
  export function fillContours(shape: SwfShape, set: number, fill: number): ReadonlyArray<ReadonlyArray<SwfEdge>>
  export function lineRuns(shape: SwfShape, set: number, line: number): ReadonlyArray<ReadonlyArray<SwfEdge>>
  export function pathData(runs: ReadonlyArray<ReadonlyArray<SwfEdge>>, matrix: SwfMatrix, close: boolean): string
  export function formatTwips(value: number): string
  ```

  - `BitReader` reads within `[start, end)` of `bytes`. A read that needs a byte at or past `end` throws `CorruptInput { file, offset: <that byte's offset> }`. `rect`, `matrix`, `colourTransform`, `u8`, `u16` and `string` start on a byte boundary; `string` is NUL-terminated UTF-8.
  - `readShape` reads one SHAPEWITHSTYLE through the end record. A new styles record adds a style set, and the edges after it carry the new set's index. The selections in a record are read with the widths in force before its new arrays. A new styles flag in a version 1 shape throws `CorruptInput` at the record.
  - `readGlyphShape` reads a SHAPE (a font glyph): the fill and line index widths, then the records through the end record, as one style set with one solid fill and no line style. A glyph's edges use fill 1 on one side.
  - `fillContours` is the assembly of the data sources section:
    1. Take the edges of `set` in stored order. An edge whose `fill1` is `fill` is taken as is. An edge whose `fill0` is `fill` is taken reversed (start and end swapped, control kept). An edge with both is taken twice.
    2. Walk from the first unused edge. At each end point, continue with the first unused edge, in that list order, that starts there. Stop when the walk is back at its start point, or when no edge continues (the contour stays open).
    3. Points are compared as exact integers.
  - `lineRuns` groups the edges of `set` whose `line` is `line` into runs. A run continues while each edge starts where the previous one ended.
  - `pathData` applies `matrix` to every point and writes `M` at each contour's start, and again where an edge does not start at the previous end. It writes `L` for a straight edge, `Q` for a curve, and `Z` after each contour when `close` is set. When the matrix mirrors (negative determinant) and `close` is set, each contour is reversed first.
  - `formatTwips` rounds to one decimal, `Math.round(value * 10) / 10`, and prints the shortest form, with `0` for `-0`.

- Produces, from `tools/extract/pin-symbols.ts`:

  ```ts
  export const PIN_MOVIE = "gameplay/gui_new/swf/worldmap/panel_worldmap.redswf"
  export const PIN_SPRITE_CLASS = "panel_worldmap_fla.PinIcon_122"
  export const PAINT_ROLES: ReadonlyMap<string, PinPaintRole>
  export const FONTS_XML = "gameplay/gui_new/fonts.xml"
  export const FONT_LANGUAGE = "EN"
  export const SKIP_REASONS = ["label not a symbol id", "bitmap fill", "gradient fill", "line with a fill", "translucent paint", "text field", "filter", "other character", "empty viewBox"] as const
  export type SkipReason = (typeof SKIP_REASONS)[number]
  export interface SkippedFrame { readonly label: string; readonly frame: number; readonly reason: SkipReason }
  /** A PNG an Image layer names: `href` is `data/pin-bitmap.<contentHash(png)>.png`. */
  export interface PinBitmap { readonly href: string; readonly png: Uint8Array }
  export interface PinSources {
    readonly textures: ReadonlyMap<string, SwfTexture>
    /** The font movie of FONT_LANGUAGE and its class names, from fonts.xml; undefined when either is missing. */
    readonly fonts?: { readonly movie: SwfMovie; readonly classes: ReadonlyMap<string, { readonly name: string; readonly bold: boolean; readonly italic: boolean }> }
  }
  export interface PinSymbolSet {
    readonly symbols: ReadonlyArray<PinSymbol>
    readonly skipped: ReadonlyArray<SkippedFrame>
    readonly bitmaps: ReadonlyArray<PinBitmap>               // distinct, sorted by href
  }
  export function pinSymbols(movie: SwfMovie, className: string, sources: PinSources): PinSymbolSet
  export function buildPinSymbols(context: ExtractContext, pinTypes: ReadonlyArray<string>): string | undefined
  ```

  `tools/extract/png.ts`:

  ```ts
  export function encodePng(rgba: Uint8Array, width: number, height: number): Uint8Array
  ```

  - 8-bit RGBA, no interlace, filter 0 on every row, one IDAT deflated with `deflateSync(raw, { level: 9 })`, CRCs from `crc32` of `node:zlib`, no ancillary chunks. The same pixels give the same bytes, so a second run stays byte-identical.

  - `PAINT_ROLES` maps the colours as read from this build:
    - `#ffffff` to `glyph`
    - `#1d1d1b`, `#292925`, `#292929`, `#30302f`, `#333333`, `#343433`, `#353535` and `#373535` to `dark`
    - `#999999` to `disabled`
    - `#ff9900` to `quest`, `#ffcc00` to `questAvailable` and `#89d889` to `travel`
    - `#55aae3` to `heartsOfStone` and `#fb712f` to `bloodAndWine`

    Any other colour has no role.
  - `pinSymbols` finds the sprite through `movie.classes.get(className)`. A missing class, or a class whose character is not a sprite, throws `MissingResource { depotPath: \`${movie.file}#${className}\` }`.
    - Each labelled frame becomes one symbol or one skipped frame. The display list is walked depth by depth with the matrix and the colour transform composed parent first. A nested sprite draws its frame 0. A placement with a clip depth opens a clip that covers the depths above it up to that depth, and its character's fills become one clip path.
    - For a shape, in style set order and within a set in style order: one `Fill` per fill style with at least one contour, then one `Stroke` per line style with at least one run.
    - A stroke's width is `round(width × √|det(matrix)|)` twips, at least 1. A style with no-scale set keeps its stored width.
    - A colour is `#rrggbb` after the colour transform, each channel `round(v × multiply + add)` clamped to 0 to 255.
    - **A bitmap fill** (types `0x41` clipped smoothed and `0x43` clipped not smoothed) becomes one `Image` in the fill's place among the shape's layers:
      - Its bitmap must be a `subImage` character. Its image is the external image `0x9 << 16 | imageId`, whose `fileName` must be the `linkageName` of one of `sources.textures`. The pixels are the rectangle x1, y1 to x2, y2 of that texture's mip 0.
      - Each pixel's four channels pass through the placement's composed colour transform, `round(v × multiply + add)` clamped to 0 to 255, on unpremultiplied RGBA. Then `encodePng`, `width` = x2 − x1, `height` = y2 − y1.
      - `matrix` is the composed placement matrix times the fill's matrix, both in twips: a, b, c, d rounded to 5 decimals, tx, ty to one decimal, `-0` written as `0`.
      - `clip` is the fill style's contours through the placement matrix, as a `Fill`'s `d` would be. `smooth` is true for `0x41`.
      - The colour transform is applied to the pixels and not kept, so two placements of one sub-image with different transforms give two PNGs, and the same crop and transform give one.
    - **A text field** (a `text` character) becomes one `Fill` per glyph, all with the text colour after the colour transform:
      - It needs a font class that `sources.fonts.classes` maps to a font name (the field's `$NormalFont` names the element `NormalFont`; the map is keyed by the element name), a `font` character of `sources.fonts.movie` with that name and the same bold and italic flags, `html` false, align 0 (left), and a text that, after a trailing `\r` and anything after it is removed, is one line whose every character has a glyph. A field with a font id instead of a class, or any other case, is skipped as `text field`.
      - The layout is a Flash text field's: `k = height / 20480` twips per glyph unit, the first glyph's origin at `x = bounds.xMin + 40 + leftMargin + indent`, `y = bounds.yMin + 40 + ascent × k` (a 2 px gutter is 40 twips), each next glyph `advance × k` further; kerning is not applied. A glyph point (gx, gy) is at (x + gx × k, y + gy × k) in the field, then through the placement matrix.
      - A glyph's `d` is its fill 1 contours, closed, through that transform, written with `pathData`'s rules.
    - **A placement with filters** wraps the layers of its character in one `Filter`. Every filter must be `dropShadow` or `glow` with `inner` false; anything else skips the frame as `filter`. A filter's `colour` is its RGB, `alpha` its A / 255; `blurX`, `blurY`, `angle`, `distance` and `strength` as read; `passes`; `knockout`. A filtered placement inside another, or a filter over a clip, skips the frame as `filter` (the schema has no nesting; the real game has neither).
    - **Paint and filter colours** with no role keep their literal value, as before: the QuestReturn glyph colour `#d9b495` and the EnemyDead cross `#000000` have none.
    - `viewBox` comes from the shapes' bounds through their matrices. The union is taken over the drawn layers, a clip's group counting as the intersection of its content's bounds with the mask's edge bounds (the bounds for shapes before version 4). An `Image` counts its clip path's bounds, a glyph `Fill` its path's points. A `Filter` grows its content's bounds by `max(blurX, blurY) / 2 × passes + distance` stage pixels, times 20, on every side. It is rounded outward.
    - A frame is skipped with the first reason that applies, in `SKIP_REASONS` order:
      - a bitmap fill that is repeating, or whose bitmap is not a sub-image of a texture of the same resource
      - a gradient fill
      - a line style with a fill
      - an alpha below 255 after the colour transform, in a paint or in an Image's colour transform multiplier
      - a text field the rules above do not take
      - a filter the rules above do not take
      - a placed character that is neither a shape, a sprite nor a text field
    - A frame that draws nothing is skipped as `other character`.
    - The skip reasons are short phrases, as the coverage report's other reasons are ("world file not in the build", "not in the English table").
    - Symbols are sorted by `id`, skipped frames by frame.
  - `buildPinSymbols` is the stage:
    1. `context.game.find(PIN_MOVIE)`. When the movie is absent, add the unresolved row `{ kind: "pin-symbols", reference: PIN_MOVIE, reason: "not in any bundle; pins are drawn as badges" }` and return `undefined`.
    2. `readSwfResource` and `readSwfTextures` of `context.game.load(PIN_MOVIE).bytes`; `load` also gives the bundle for `source`. Then the fonts: `context.game.find(FONTS_XML)`, its `<lang name="EN" fontlib="…">` element, the class elements inside it (`<NormalFont font="PF Din Text Cond Pro"/>`, with `bold="1"` or `italic="1"` when set), and `readSwfResource` of the `fontlib` movie. When `fonts.xml`, the language or the font movie is missing, `fonts` is left out and the frames with text are skipped as `text field`. Then `pinSymbols(movie, PIN_SPRITE_CLASS, sources)`. A `MissingResource` from `pinSymbols` adds the unresolved row `{ kind: "pin-symbols", reference: "<PIN_MOVIE>#<PIN_SPRITE_CLASS>", reason: "the movie has no such sprite; pins are drawn as badges" }` and returns `undefined`. `UnsupportedVersion` and `CorruptInput` are not caught: like every other reader, they stop the run.
    3. The source row through `context.coverage.source({ family: "pin-symbols", found: <labelled frames>, emitted: <symbols>, skipped: <one { reason, count } per reason that occurs> })`. The family has no entry in `EXPECTED` of `tools/extract/report.ts`, so a new build's difference shows in `found` and in the real-game test.
    4. For each distinct entry of `pinTypes`, sorted, that is not the `id` of a symbol, one unresolved row `{ kind: "pin-symbol", reference: <pin type>, reason }`. The reason is `frame skipped: <reason>; drawn as a badge` when a skipped frame has that label, and `no frame with this label; drawn as a badge` otherwise.
    5. Write each of `bitmaps` with `writeHashed(context.dataDir, "pin-bitmap", "png", png)`. The name it returns must be the `href` without `data/`; the stage throws an `Error` naming both when it is not, because that is a fault of this code, not of the game's data.
    6. Write `{ source, spriteClass: PIN_SPRITE_CLASS, symbols }` through `Schema.encodeSync(PinSymbolsFile)` and `stableJson`, with `writeHashed(context.dataDir, "pin-symbols", "json", bytes)`, and return the file name.

    Import `ExtractContext` with `import type`.

- Modifies `tools/extract/run.ts`: directly after `buildLegend`, `const pinSymbols = buildPinSymbols(context, <the same distinct pinType values>)`. `atlas.json` gains `pinSymbols: "data/<file name>"` when the stage returned a name; otherwise the key is absent.

- Produces, from `tools/fixtures/write-swf.ts`:

  ```ts
  export type FixtureRect = readonly [xMin: number, yMin: number, xMax: number, yMax: number]
  export type FixtureRgba = readonly [number, number, number, number]
  export interface FixtureMatrix { readonly scale?: number; readonly tx?: number; readonly ty?: number }
  export type FixtureFill = { readonly kind: "solid"; readonly rgba: FixtureRgba } | { readonly kind: "bitmap"; readonly bitmapId: number; readonly matrix?: FixtureMatrix }
  export interface FixtureFilter { readonly rgba: FixtureRgba; readonly blurX: number; readonly blurY: number; readonly angle: number; readonly distance: number; readonly strength: number; readonly passes: number }
  export interface FixtureLine { readonly width: number; readonly rgba: FixtureRgba; readonly cap: 0 | 1 | 2; readonly join: 0 | 1 | 2; readonly miterLimit?: number }
  export type FixtureShapeRecord =
    | { readonly kind: "style"; readonly moveTo?: readonly [number, number]; readonly fill0?: number; readonly fill1?: number; readonly line?: number }
    | { readonly kind: "line"; readonly dx: number; readonly dy: number }
    | { readonly kind: "curve"; readonly cdx: number; readonly cdy: number; readonly adx: number; readonly ady: number }
  export type FixtureControl =
    | { readonly kind: "place"; readonly depth: number; readonly charId: number; readonly matrix?: FixtureMatrix; readonly colourTransform?: { readonly multiply: FixtureRgba; readonly add: FixtureRgba }; readonly clipDepth?: number; readonly name?: string; readonly version?: 2 | 3; readonly blendMode?: number; readonly filters?: ReadonlyArray<FixtureFilter> }
    | { readonly kind: "remove"; readonly depth: number }
    | { readonly kind: "label"; readonly name: string }
    | { readonly kind: "show" }
  export type FixtureCharacter =
    | { readonly kind: "shape"; readonly version: 1 | 2 | 3 | 4; readonly id: number; readonly bounds: FixtureRect; readonly edgeBounds?: FixtureRect; readonly fills: ReadonlyArray<FixtureFill>; readonly lines: ReadonlyArray<FixtureLine>; readonly records: ReadonlyArray<FixtureShapeRecord>; readonly longHeader?: boolean; readonly dropLastBytes?: number }
    | { readonly kind: "sprite"; readonly id: number; readonly tags: ReadonlyArray<FixtureControl>; readonly dropLastBytes?: number }
    | { readonly kind: "opaque"; readonly code: number; readonly id: number; readonly rest: ReadonlyArray<number> }
    | { readonly kind: "subImage"; readonly id: number; readonly imageId: number; readonly rect: FixtureRect }
    | { readonly kind: "externalImage"; readonly id: number; readonly format: number; readonly width: number; readonly height: number; readonly exportName: string; readonly fileName: string }
    | { readonly kind: "editText"; readonly id: number; readonly bounds: FixtureRect; readonly fontClass: string; readonly height: number; readonly rgba: FixtureRgba; readonly leading: number; readonly text: string }
    | { readonly kind: "font"; readonly id: number; readonly name: string; readonly ascent: number; readonly descent: number; readonly glyphs: ReadonlyArray<{ readonly code: number; readonly advance: number; readonly records: ReadonlyArray<FixtureShapeRecord> }> }
  export interface MovieFixture {
    readonly frame: FixtureRect
    readonly frameRate: number
    readonly characters: ReadonlyArray<FixtureCharacter>
    readonly symbols: ReadonlyArray<readonly [id: number, name: string]>
  }
  export interface TailOptions {
    readonly version?: number          // 12
    readonly signature?: string        // "CFX"
    readonly declaredLength?: number   // body length + 8
    readonly padTo?: number            // 4096
    readonly padByte?: number          // 0x5a
    readonly stream?: Uint8Array       // replaces the deflated stream
  }
  export function writeMovie(movie: MovieFixture): Uint8Array
  export function writeSwfTail(body: Uint8Array, options?: TailOptions): Uint8Array
  ```

  - `writeMovie` returns a SWF body: the frame RECT, the frame rate as 8.8, a frame count of 1, then one tag per character in the given order, then SymbolClass, ShowFrame and End. Writer rules, which the offsets in the tests depend on:
    - **Field widths.** A signed field uses the fewest bits that hold every value it shares a width with. A RECT, the move of a style record and a matrix's scale or translation each share one width. An edge's width is that minimum, but at least 2.
    - **Fill and line index widths** are the fewest unsigned bits that hold the number of styles. A shape never has new styles.
    - **Straight edges.** An edge with both deltas non-zero is a general line; otherwise it is a vertical or a horizontal line.
    - **Style records** carry only the fields given.
    - **Fill styles.** A solid fill is RGB in versions 1 and 2. A bitmap fill is type `0x41` with its matrix, written by the matrix rule below (identity when none is given).
    - **Line styles.** A line is LINESTYLE2 in version 4, with the start and end cap both `cap`, no flags, and a miter limit when `join` is 2. In versions 1 to 3 it is LINESTYLE.
    - **Version 4 shapes** have the flags byte `0x01`: scaling strokes only.
    - **Matrices.** A matrix with scale 1 has no scale. A matrix never has rotation. A matrix with no translation writes a translation width of 0.
    - **PlaceObject.** A PlaceObject2 sets only the flags of the fields given, in the specification's order: depth, character, matrix, colour transform, name, clip depth. A colour transform is a CXFORMWITHALPHA with both the add and the multiply terms, all eight values sharing the fewest signed bits. With `version: 3` it is a PlaceObject3 whose second flag byte has `0x02` when `blendMode` is given and `0x01` when `filters` are; after the clip depth come the filter list, then the blend byte.
    - **Filters** are DropShadow filters (id 0): RGBA, blurX, blurY, angle and distance as `round(v × 65536)` in a u32, strength as `round(v × 256)` in a u16, then one byte: composite source set, inner and knockout clear, `passes` in the low five bits.
    - **Sub-images** (tag 1008) are the u16 id, the u16 image id and the rectangle's x1, y1, x2, y2 as u16.
    - **External images** (tag 1009) are the u32 id, the u16 format, the u16 width and height, then the export name and the file name, each a u8 length and its bytes.
    - **Edit texts** (tag 37) are the id, the bounds RECT, the flag bytes `0xac` (HasText, Multiline, ReadOnly, HasTextColor) and `0xb5` (HasFontClass, HasLayout, NoSelect, WasStatic, UseOutlines), the font class string, the height u16, the RGBA, the layout (align 0, margins 0, indent 0, `leading` as s16), an empty variable name and the text, each string NUL-terminated. These are the flags of the game's QuestReturn field.
    - **Fonts** (DefineFont3, tag 75) have the flags `0x84` (HasLayout, WideCodes), language 0, the name with a u8 length, the glyph count, u16 offsets, the glyphs as SHAPE records (fill and line index widths 1 and 0), u16 codes, then ascent, descent, leading 0, the advances as s16, one empty RECT per glyph and a kerning count of 0.
    - **Sprites.** A sprite's frame count is its number of `show` entries, and its tag list ends with End.
    - **Opaque characters** are written as the u16 id followed by `rest`.
    - **Tag headers.** A tag uses the long header when `longHeader` is set or its body is 63 bytes or longer. `dropLastBytes` removes that many bytes from the end of the tag body and writes the header for the shorter body.
  - `writeSwfTail` writes the tail layout. The body is padded with `padByte` up to a multiple of `padTo` and deflated with `deflateSync(padded, { level: 9 })`. Then come the u32 size (8 + stream length), the signature, the version byte, the u32 declared length, the stream and 4 zero bytes.

- Produces, from `tools/fixtures/pin-symbols.ts`:

  ```ts
  export const FIXTURE_MOVIE: MovieFixture
  export const FIXTURE_FONT_MOVIE: MovieFixture
  export const pinSymbolsPart: FixturePart
  ```

  - `pinSymbolsPart` has three resources, all in bundle `startup.bundle` with compression 1. A new bundle would change the bundle list that other tests compare. It has no texture-cache textures and no strings.
    - `PIN_MOVIE`: `writeResource` of two chunks. Chunk 0 is `CSwfResource` with `prop("linkageName", "String", "panel-worldmap{fixture}.gfx")` and the tail `writeSwfTail(writeMovie(FIXTURE_MOVIE))`. Chunk 1 is `CSwfTexture` with `linkageName` (`String`) `panel-worldmap{fixture}_i1.dds`, `width` and `height` (`Uint32`) 8, `compression` (`ETextureCompression`) `TCM_DXTAlpha`, and a tail of u32 0, u32 1 (one mip), the mip's u32 width 8, height 8, pitch 32, size 64 and 0, then four DXT5 blocks of 16 bytes in row order. Block 0 (the top-left 4 × 4 pixels) has alpha 255, 255 with zero alpha indices, colours `0xffff`, `0xffff` and zero colour indices: opaque white. Blocks 1 to 3 have alpha 255, 255 and colours `0x0000`, `0x0000`: opaque black. `writeResource` writes the enum as its name already (a named type, chosen from the shape of the value).
    - `FONTS_XML`, raw UTF-8: `<fonts fontlib="gfxfontlib">` `<lang name="EN" fontlib="gameplay/gui_new/swf/witcher3/fonts_en.redswf">` `<NormalFont font="Fixture Sans"/>` `</lang>` `</fonts>`, one element per line.
    - `gameplay/gui_new/swf/witcher3/fonts_en.redswf`: `writeResource` of one `CSwfResource` chunk with `linkageName` `fonts_en{fixture}.gfx` and the tail `writeSwfTail(writeMovie(FIXTURE_FONT_MOVIE))`. `FIXTURE_FONT_MOVIE` has the frame `[0, 0, 2000, 1000]`, 24 frames per second, no symbol classes, and one character: font 1, `Fixture Sans`, ascent 18432, descent 4096, one glyph for code 63 (`?`) with advance 10240: move to (2048, −16384), fill 1 = 1, lines (8192, 0), (0, 16384), (−8192, 0), (0, −16384). A rectangle, the atlas's own glyph, not the game font's.

The fixture movie. It is the atlas's own drawing: squares and a dome, not game artwork. The frame is `[0, 0, 2000, 1000]` at 24 frames per second. Coordinates are in twips.

| Character | Kind | Content |
|---|---|---|
| 1 | DefineShape | Bounds −100, −100 to 100, 100. Fill 1 solid `#ffffff`. Outer square: move to (−100, −100), fill 1 = 1, lines (200, 0), (0, 200), (−200, 0), (0, −200). Inner square: move to (−40, −40), fill 0 = 1 and fill 1 = 0, lines (80, 0), (0, 80), (−80, 0), (0, −80). Both squares run clockwise on screen, so the hole uses the other fill side |
| 2 | DefineShape2, long header | Bounds −60, −30 to 60, 30. Fills `#ff9900` and `#123456`. Move to (0, −30), fill 0 = 2 and fill 1 = 1, line (0, 60): the shared middle edge. Then fill 0 = 0 and lines (−60, 0), (0, −60), (60, 0). Then fill 1 = 2 and lines (60, 0), (0, 60), (−60, 0) |
| 3 | DefineShape4 | Bounds −66, −66 to 66, 6; edge bounds −60, −60 to 60, 0. Fill `#89d889`. Line: width 12, `#343433`, cap 1 (none), join 2 (miter), miter limit 3. Move to (−60, 0), fill 0 = 1, line (120, 0); then line style 1, curve with control (−60, −120) and anchor (−60, 120) |
| 4 | DefineShape | Bounds −50, −50 to 50, 50. Fill `#ff0000`. Move to (−50, −50), fill 1 = 1, lines (100, 0), (0, 100), (−100, 0), (0, −100). The mask |
| — | External image, tag 1009 | Id `0x90000`, format 14, 8 × 8, export name empty, file name `panel-worldmap{fixture}_i1.dds`. Not a character |
| 7 | Sub-image, tag 1008 | Image 0, rectangle 0, 0 to 4, 4: the white block of the texture |
| 5 | DefineShape2 | Bounds −20, −20 to 20, 20. Fill: bitmap 7 with scale 10 and translation (−20, −20), so the 4 pixels span the 40 twips. Move to (−20, −20), fill 1 = 1, a 40-twip square clockwise |
| 8 | Edit text, tag 37 | Bounds −40, −40 to 400, 800. Font class `$NormalFont`, height 720, RGBA `#d9b495ff`, leading 40, text `?\r` |
| 10 | Sprite, 1 frame | Character 3 at depth 1 with scale 0.5, translation (40, −10) |
| 20 | Sprite, 6 frames | Below |

Sprite 20, the pin sprite, in tag order. `SymbolClass` has `[0, "fixture.MapMenu"]` and `[20, "panel_worldmap_fla.PinIcon_122"]`.

| Frame | Label | Tags before its ShowFrame |
|---|---|---|
| 0 | RoadSign | Place 1 at depth 1 |
| 1 | none | Nothing: frame 1 repeats frame 0 |
| 2 | Whetstone | Remove depth 1; PlaceObject3 of 2 at depth 1, translation (10, −20), blend mode 1 |
| 3 | ArmorRepairTable | Remove depth 1; place 4 at depth 1 with clip depth 2; place 10 at depth 2 with name `mcInner`; place 1 at depth 3 with scale 0.25 |
| 4 | Entrance | Remove depths 1, 2 and 3; place 5 at depth 1 with the colour transform multiply (79, 79, 79, 256) / 256 and add (176, 0, 0, 0): the game's Enemy tint |
| 5 | QuestReturn | Remove depth 1; PlaceObject3 of 8 at depth 1 with scale 0.5 and one DropShadow: `#333333ff`, blur 2 × 2, angle 0.785385, distance 0, strength 20, 1 pass. The game's QuestReturn values |

The body is 618 bytes. Its first tag starts at offset 11, after the 11-byte header. Shape 1 starts at offset 11 with its body at 13 to 52, the external image at 169, the sub-image at 213, shape 5 at 227, the edit text at 262, and sprite 20 at offset 331 with its body at 337 to 559. The End tag's header is at 616.

- [ ] **Step 1: Write the failing tests**

`tests/extraction/swf.test.ts`:

```ts
import { deflateSync, inflateSync } from "node:zlib"
import { expect, test } from "vitest"
import { MissingResource, UnsupportedVersion } from "../../tools/extract/errors.ts"
import { type PinSources, pinSymbols } from "../../tools/extract/pin-symbols.ts"
import { parseMovie, readSwfTail } from "../../tools/extract/swf.ts"
import { FIXTURE_FONT_MOVIE, FIXTURE_MOVIE } from "../../tools/fixtures/pin-symbols.ts"
import { type MovieFixture, writeMovie, writeSwfTail } from "../../tools/fixtures/write-swf.ts"
import { caught, corruptInput } from "./helpers.ts"

const FILE = "fixture.redswf"
const CLASS = "panel_worldmap_fla.PinIcon_122"
const body = writeMovie(FIXTURE_MOVIE)
// the fixture texture: 8 x 8, the top-left 4 x 4 white, the rest black, all opaque
const texture = new Uint8Array(8 * 8 * 4).map((_, i) => (i % 4 === 3 || (Math.floor(i / 32) < 4 && (i % 32) < 16) ? 255 : 0))
const SOURCES: PinSources = {
  textures: new Map([["panel-worldmap{fixture}_i1.dds", { linkageName: "panel-worldmap{fixture}_i1.dds", width: 8, height: 8, rgba: texture }]]),
  fonts: { movie: parseMovie(writeMovie(FIXTURE_FONT_MOVIE), 12, "fonts.redswf"), classes: new Map([["NormalFont", { name: "Fixture Sans", bold: false, italic: false }]]) },
}
const symbolsOf = (fixture: MovieFixture, sources: PinSources = SOURCES) => pinSymbols(parseMovie(writeMovie(fixture), 12, FILE), CLASS, sources)
const fixtureSet = symbolsOf(FIXTURE_MOVIE)
const symbol = (id: string) => fixtureSet.symbols.find((each) => each.id === id)
const dropping = (id: number, bytes: number): MovieFixture => ({
  ...FIXTURE_MOVIE,
  characters: FIXTURE_MOVIE.characters.map((character) => ((character.kind === "shape" || character.kind === "sprite") && character.id === id ? { ...character, dropLastBytes: bytes } : character)),
})
const failure = (run: () => unknown) => {
  const { file, offset, reason } = corruptInput(run)
  return { file, offset, reason }
}

test("the tail gives the body back without its padding", () => {
  const tail = writeSwfTail(body)
  expect(body.length).toBe(618)
  expect([...tail.subarray(4, 8)]).toEqual([0x43, 0x46, 0x58, 12])
  expect(tail.length - 12 - 4).toBe(new DataView(tail.buffer, tail.byteOffset).getUint32(0, true) - 8)
  const read = readSwfTail(tail, FILE)
  expect(read.version).toBe(12)
  expect(Buffer.compare(read.body, body)).toBe(0)
})

test("the movie header, the characters and the class names", () => {
  const movie = parseMovie(body, 12, FILE)
  expect([movie.frame, movie.frameRate, movie.frameCount]).toEqual([{ xMin: 0, yMin: 0, xMax: 2000, yMax: 1000 }, 24, 1])
  expect([...movie.characters.values()].map((character) => [character.id, character.kind])).toEqual([
    [1, "shape"], [2, "shape"], [3, "shape"], [4, "shape"], [7, "subImage"], [5, "shape"], [8, "text"], [10, "sprite"], [20, "sprite"],
  ])
  expect([...movie.classes]).toEqual([["fixture.MapMenu", 0], [CLASS, 20]])
  expect([...movie.externalImages.values()]).toEqual([{ id: 0x90000, fileName: "panel-worldmap{fixture}_i1.dds", width: 8, height: 8 }])
  const sprite = movie.characters.get(20)
  if (sprite?.kind !== "sprite") throw new Error("no pin sprite")
  expect(sprite.frames.map((frame) => [frame.index, frame.label, frame.display.map((placement) => [placement.depth, placement.characterId, placement.clipDepth])])).toEqual([
    [0, "RoadSign", [[1, 1, undefined]]],
    [1, undefined, [[1, 1, undefined]]],
    [2, "Whetstone", [[1, 2, undefined]]],
    [3, "ArmorRepairTable", [[1, 4, 2], [2, 10, undefined], [3, 1, undefined]]],
    [4, "Entrance", [[1, 5, undefined]]],
    [5, "QuestReturn", [[1, 8, undefined]]],
  ])
  expect(sprite.frames[3]!.display[1]!.name).toBe("mcInner")
  expect(sprite.frames[3]!.display[2]!.matrix).toEqual({ a: 0.25, b: 0, c: 0, d: 0.25, tx: 0, ty: 0 })
})

test("a square with a hole: the hole's edges carry the fill on their other side and are walked reversed", () => {
  expect(symbol("RoadSign")).toEqual({
    id: "RoadSign",
    frame: 0,
    viewBox: [-100, -100, 200, 200],
    layers: [{ _tag: "Fill", d: "M-100 -100L100 -100L100 100L-100 100L-100 -100ZM40 -40L-40 -40L-40 40L40 40L40 -40Z", paint: { colour: "#ffffff", role: "glyph" } }],
  })
})

test("two fills share an edge, and a colour without a role keeps only its literal value", () => {
  expect(symbol("Whetstone")).toEqual({
    id: "Whetstone",
    frame: 2,
    viewBox: [-50, -50, 120, 60],
    layers: [
      { _tag: "Fill", d: "M10 -50L10 10L-50 10L-50 -50L10 -50Z", paint: { colour: "#ff9900", role: "quest" } },
      { _tag: "Fill", d: "M10 10L10 -50L70 -50L70 10L10 10Z", paint: { colour: "#123456" } },
    ],
  })
})

test("a curved edge in a nested sprite, clipped by a mask, under a shape above the mask", () => {
  expect(symbol("ArmorRepairTable")).toEqual({
    id: "ArmorRepairTable",
    frame: 3,
    viewBox: [-25, -43, 75, 68],
    layers: [
      {
        _tag: "Clip",
        clips: ["M-50 -50L50 -50L50 50L-50 50L-50 -50Z"],
        layers: [
          { _tag: "Fill", d: "M70 -10L10 -10Q40 -70 70 -10Z", paint: { colour: "#89d889", role: "travel" } },
          { _tag: "Stroke", d: "M70 -10Q40 -70 10 -10", paint: { colour: "#343433", role: "dark" }, width: 6, cap: "butt", join: "miter", miterLimit: 3 },
        ],
      },
      { _tag: "Fill", d: "M-25 -25L25 -25L25 25L-25 25L-25 -25ZM10 -10L-10 -10L-10 10L10 10L10 -10Z", paint: { colour: "#ffffff", role: "glyph" } },
    ],
  })
})

test("a tinted sub-image becomes an Image of its crop, with the colour transform in its pixels", () => {
  expect(fixtureSet.symbols.map((each) => each.id)).toEqual(["ArmorRepairTable", "Entrance", "QuestReturn", "RoadSign", "Whetstone"])
  expect(fixtureSet.skipped).toEqual([])
  const entrance = symbol("Entrance")
  expect(entrance).toEqual({
    id: "Entrance",
    frame: 4,
    viewBox: [-20, -20, 40, 40],
    layers: [{ _tag: "Image", href: expect.stringMatching(/^data\/pin-bitmap\.[0-9a-f]{16}\.png$/), width: 4, height: 4, matrix: [10, 0, 0, 10, -20, -20], clip: "M-20 -20L20 -20L20 20L-20 20L-20 -20Z", smooth: true }],
  })
  expect(fixtureSet.bitmaps.map((each) => each.href)).toEqual([entrance?.layers[0]?._tag === "Image" ? entrance.layers[0].href : ""])
  const png = fixtureSet.bitmaps[0]!.png
  expect([...png.subarray(0, 8)]).toEqual([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])
  // 255 × 79/256 + 176 = 254.7 → 255; 255 × 79/256 = 78.7 → 79: every pixel of the white block, none of the black ones
  // signature 8, IHDR 25, then the one IDAT's length and type: its data runs to its CRC, before the 12-byte IEND
  const pixels = inflateSync(png.subarray(41, png.length - 12 - 4))
  expect([...pixels]).toEqual(Array.from({ length: 4 }, () => [0, ...Array.from({ length: 4 }, () => [255, 79, 79, 255]).flat()]).flat())
})

test("a text field becomes its font's glyph, laid out as Flash lays out a field, under its drop shadow", () => {
  const questReturn = symbol("QuestReturn")
  expect(questReturn).toEqual({
    id: "QuestReturn",
    frame: 5,
    viewBox: [16, 16, 184, 328],
    layers: [
      {
        _tag: "Filter",
        filters: [{ type: "dropShadow", colour: "#333333", alpha: 1, blurX: 2, blurY: 2, passes: 1, strength: 20, angle: 51471 / 65536, distance: 0, knockout: false }],
        layers: [{ _tag: "Fill", d: "M36 36L180 36L180 324L36 324L36 36Z", paint: { colour: "#d9b495" } }],
      },
    ],
  })
  expect(symbolsOf(FIXTURE_MOVIE, { textures: SOURCES.textures }).skipped).toEqual([{ label: "QuestReturn", frame: 5, reason: "text field" }])
  expect(symbolsOf(FIXTURE_MOVIE, { textures: new Map() }).skipped).toEqual([
    { label: "Entrance", frame: 4, reason: "bitmap fill" },
    { label: "QuestReturn", frame: 5, reason: "text field" },
  ])
})

test("a fill drawn on the side the convention does not expect still gives its area", () => {
  const mirrored: MovieFixture = {
    frame: [0, 0, 2000, 1000],
    frameRate: 24,
    symbols: [[20, CLASS]],
    characters: [
      {
        kind: "shape", version: 1, id: 1, bounds: [-50, -50, 50, 50], fills: [{ kind: "solid", rgba: [255, 255, 255, 255] }], lines: [],
        records: [{ kind: "style", moveTo: [-50, -50], fill1: 1 }, { kind: "line", dx: 0, dy: 100 }, { kind: "line", dx: 100, dy: 0 }, { kind: "line", dx: 0, dy: -100 }, { kind: "line", dx: -100, dy: 0 }],
      },
      { kind: "sprite", id: 20, tags: [{ kind: "label", name: "Bed" }, { kind: "place", depth: 1, charId: 1 }, { kind: "show" }] },
    ],
  }
  expect(symbolsOf(mirrored).symbols).toEqual([
    { id: "Bed", frame: 0, viewBox: [-50, -50, 100, 100], layers: [{ _tag: "Fill", d: "M-50 -50L-50 50L50 50L50 -50L-50 -50Z", paint: { colour: "#ffffff", role: "glyph" } }] },
  ])
})

test("truncation at each level names the file and the offset", () => {
  const tail = writeSwfTail(body)
  const padded = new Uint8Array(4096).fill(0x5a)
  padded.set(body)
  expect(failure(() => readSwfTail(tail.subarray(0, 10), FILE))).toMatchObject({ file: FILE, offset: 8 })
  expect(failure(() => readSwfTail(tail.subarray(0, tail.length - 20), FILE))).toMatchObject({ file: FILE, offset: 0 })
  const stream = failure(() => readSwfTail(writeSwfTail(body, { stream: deflateSync(padded, { level: 9 }).subarray(0, 20) }), FILE))
  expect(stream).toMatchObject({ file: FILE, offset: 12 })
  expect(stream.reason).toMatch(/^zlib stream: /)
  expect(failure(() => readSwfTail(writeSwfTail(body, { declaredLength: body.length + 8 + 4096 }), FILE))).toEqual({ file: FILE, offset: 8, reason: "declares 4722 bytes; the stream holds 4104" })
  expect(failure(() => parseMovie(body.subarray(0, body.length - 1), 12, FILE))).toMatchObject({ file: FILE, offset: 616 })
  expect(failure(() => parseMovie(body.subarray(0, 20), 12, FILE))).toEqual({ file: FILE, offset: 11, reason: "tag 2 runs past 20" })
  expect(failure(() => parseMovie(writeMovie(dropping(1, 1)), 12, FILE))).toMatchObject({ file: FILE, offset: 51 })
  expect(failure(() => parseMovie(writeMovie(dropping(20, 2)), 12, FILE))).toEqual({ file: FILE, offset: 557, reason: "no End tag" })
})

test("an unknown signature or SWF version is reported, not guessed at", () => {
  expect(caught(() => readSwfTail(writeSwfTail(body, { version: 13 }), FILE))).toEqual(new UnsupportedVersion({ file: FILE, found: "SWF 13", supported: "SWF 12" }))
  expect(caught(() => readSwfTail(writeSwfTail(body, { signature: "CWS" }), FILE))).toEqual(new UnsupportedVersion({ file: FILE, found: "signature CWS", supported: "signature CFX" }))
})

test("a movie without the pin sprite's class is a missing resource", () => {
  const movie = parseMovie(body, 12, FILE)
  expect(caught(() => pinSymbols(movie, "panel_worldmap_fla.NoSuchIcon", SOURCES))).toEqual(new MissingResource({ depotPath: `${FILE}#panel_worldmap_fla.NoSuchIcon` }))
  expect(caught(() => pinSymbols(movie, "fixture.MapMenu", SOURCES))).toEqual(new MissingResource({ depotPath: `${FILE}#fixture.MapMenu` }))
})
```

`fixture.MapMenu` names character 0. That character is not in `characters`, so it is not a sprite, and the second expectation pins that case.

`tests/extraction/pin-symbols.test.ts`:

```ts
import { existsSync, readFileSync } from "node:fs"
import { join } from "node:path"
import { Schema } from "effect"
import { expect, test } from "vitest"
import { PinSymbolsFile } from "../../src/data/schema.ts"
import { parseResource } from "../../tools/extract/cr2w.ts"
import { openGame } from "../../tools/extract/game.ts"
import { PIN_MOVIE, buildPinSymbols } from "../../tools/extract/pin-symbols.ts"
import { runExtract } from "../../tools/extract/run.ts"
import { readSwfTextures } from "../../tools/extract/swf.ts"
import { contentHash } from "../../tools/hash.ts"
import { emptyDir, filesOf, fixtureGame, loadAtlas, readJson, sourceRow, withStageContext } from "./helpers.ts"

// One run that the read-only tests share.
const gameRoot = fixtureGame()
const out = emptyDir()
await runExtract({ gameRoot, out, detailRegions: ["fixture-land"] })
const { atlas, coverage } = loadAtlas(out)
const symbolsFile = () => Schema.decodeUnknownSync(PinSymbolsFile)(readJson(join(out, atlas.pinSymbols!)))

test("the movie is the first chunk's tail, and the texture chunk decodes", () => {
  const game = openGame(gameRoot)
  try {
    const bytes = game.read(PIN_MOVIE)
    const resource = parseResource(bytes, PIN_MOVIE)
    expect(resource.chunks.map((chunk) => chunk.className)).toEqual(["CSwfResource", "CSwfTexture"])
    expect([...resource.chunks[0]!.tail.subarray(4, 8)]).toEqual([0x43, 0x46, 0x58, 12])
    const texture = readSwfTextures(bytes, PIN_MOVIE).get("panel-worldmap{fixture}_i1.dds")
    expect([texture?.width, texture?.height, [...texture!.rgba.subarray(0, 4)], [...texture!.rgba.subarray(16, 20)]]).toEqual([8, 8, [255, 255, 255, 255], [0, 0, 0, 255]])
  } finally {
    game.close()
  }
})

test("the run writes the pin symbols and names them in atlas.json", () => {
  expect(atlas.pinSymbols).toMatch(/^data\/pin-symbols\.[0-9a-f]{16}\.json$/)
  const file = symbolsFile()
  expect(file.source).toMatchObject({ bundle: "startup.bundle", depotPath: PIN_MOVIE, recordIndex: 0 })
  expect(file.spriteClass).toBe("panel_worldmap_fla.PinIcon_122")
  expect(file.symbols.map((symbol) => [symbol.id, symbol.frame, symbol.viewBox])).toEqual([
    ["ArmorRepairTable", 3, [-25, -43, 75, 68]],
    ["Entrance", 4, [-20, -20, 40, 40]],
    ["QuestReturn", 5, [16, 16, 184, 328]],
    ["RoadSign", 0, [-100, -100, 200, 200]],
    ["Whetstone", 2, [-50, -50, 120, 60]],
  ])
  expect(readFileSync(join(out, atlas.pinSymbols!), "utf8")).not.toMatch(/\s/)
})

test("the run writes each Image's PNG under the name the symbols file gives it", () => {
  const images = symbolsFile().symbols.flatMap((symbol) => symbol.layers.flatMap((layer) => (layer._tag === "Image" ? [layer.href] : [])))
  expect(images).toEqual([expect.stringMatching(/^data\/pin-bitmap\.[0-9a-f]{16}\.png$/)])
  const png = readFileSync(join(out, images[0]!))
  expect(images[0]).toBe(`data/pin-bitmap.${contentHash(png)}.png`)
  expect(filesOf(join(out, "data")).filter((name) => name.startsWith("pin-bitmap."))).toEqual([images[0]!.slice("data/".length)])
})

test("the coverage report counts the frames, and every pin type has a symbol", () => {
  expect(sourceRow(coverage, "pin-symbols", undefined)).toEqual({ family: "pin-symbols", found: 5, emitted: 5, skipped: [] })
  expect(coverage.unresolved.filter((row) => row.kind.startsWith("pin-symbol"))).toEqual([])
})

test("a game without the movie gets a coverage row and no file", async () => {
  await withStageContext({}, (context) => {
    expect(buildPinSymbols({ ...context, game: { ...context.game, find: () => undefined } }, ["RoadSign"])).toBeUndefined()
    const report = context.coverage.build("0.0.0.1")
    expect(report.unresolved).toEqual([{ kind: "pin-symbols", reference: PIN_MOVIE, reason: "not in any bundle; pins are drawn as badges" }])
    expect(report.sources).toEqual([])
    expect(existsSync(context.dataDir)).toBe(false)
  })
})
```

The offsets in the truncation test follow from the writer rules above: 616 is the start of the End tag's header, 11 the first tag, 51 the first byte cut from shape 1 and 557 the end of sprite 20's shortened body. The two declared lengths are 618 + 8 + 4,096 = 4,722 and 4,096 + 8 = 4,104. The body still fits in one 4,096-byte padding block. A different offset means the writer departs from its rules. Fix the writer, not the number.

- [ ] **Step 2: Run the tests to verify they fail**

Run: `pnpm test tests/extraction/swf.test.ts tests/extraction/pin-symbols.test.ts`
Expected: FAIL. `tools/fixtures/pin-symbols.ts` and `tools/extract/swf.ts` cannot be found.

- [ ] **Step 3: Write the fixture writer and the fixture**

Write `tools/fixtures/write-swf.ts` from the writer rules, and `tools/fixtures/pin-symbols.ts` from the two tables. Add `pinSymbolsPart` to `FIXTURE_PARTS` in `tools/fixtures/build.ts`.

- [ ] **Step 4: Write the readers, the stage and the schema**

Add the schema of the Interfaces to `src/data/schema.ts`. Write `tools/extract/swf-shapes.ts`, `tools/extract/swf.ts` and `tools/extract/pin-symbols.ts`, and call the stage from `tools/extract/run.ts`.

- [ ] **Step 5: Run the tests to verify they pass**

Run: `pnpm test tests/extraction/swf.test.ts tests/extraction/pin-symbols.test.ts`
Expected: 16 tests pass, 11 in `swf.test.ts` and 5 in `pin-symbols.test.ts`.

- [ ] **Step 6: Update the earlier tests that compare whole values**

Run: `pnpm test --project unit`
Expected: the tests in this table fail, and only they. Change exactly these lines and loosen nothing else.

| File, test | Change |
|---|---|
| `tests/extraction/run.test.ts`, "the output is atlas.json, the marker and hashed files under data" | The file list gains `"data/pin-bitmap.<hash>.png"` and `"data/pin-symbols.<hash>.json"`, after the legend file. The expected `atlas.json` gains `pinSymbols: expect.stringMatching(/^data\/pin-symbols\.[0-9a-f]{16}\.json$/)` |
| `tests/extraction/run.test.ts`, "the coverage report counts every family" | `families` gains `"pin-symbols"`, and the sources gain `{ family: "pin-symbols", found: 5, emitted: 5, skipped: [] }` in family order. The unresolved rows gain nothing |
| Any test of Plans 02 to 04 that lists the entries of the fixture's `startup.bundle` (search `tests/extraction` for `startup.bundle`) | The list gains `gameplay/gui_new/fonts.xml`, `gameplay/gui_new/swf/witcher3/fonts_en.redswf` and `gameplay/gui_new/swf/worldmap/panel_worldmap.redswf` in path order |

Plan 02's "a second run is byte-identical" stays as it is and now also covers the pin symbols.

Run: `pnpm test --project unit && pnpm run typecheck && pnpm run lint && pnpm run format:check`
Expected: all pass.

- [ ] **Step 7: Check the real movie in `tests/extraction/real-game.test.ts`**

At the end of "the whole pipeline, twice", with `PinSymbolsFile` imported from the schema:

```ts
  expect(coverage.sources.filter((row) => row.family === "pin-symbols")).toEqual([
    { family: "pin-symbols", found: 136, emitted: 136, skipped: [] },
  ])
  expect(coverage.unresolved.filter((row) => row.kind.startsWith("pin-symbol"))).toEqual([])

  const pins = Schema.decodeUnknownSync(PinSymbolsFile)(readJson(join(first, entry.pinSymbols!)))
  expect(pins.source).toMatchObject({ bundle: "r4gui.bundle", depotPath: "gameplay/gui_new/swf/worldmap/panel_worldmap.redswf", recordIndex: 0 })
  const ids = pins.symbols.map((symbol) => symbol.id)
  expect(ids.length).toBe(136)
  const layers = pins.symbols.flatMap((symbol) => symbol.layers)
  const drawn = layers.flatMap((layer) => (layer._tag === "Clip" || layer._tag === "Filter" ? layer.layers : [layer]))
  const painted = drawn.flatMap((layer) => (layer._tag === "Image" ? [] : [layer]))
  expect([painted.filter((layer) => layer._tag === "Fill").length, painted.filter((layer) => layer._tag === "Stroke").length, layers.filter((layer) => layer._tag === "Clip").length]).toEqual([805, 77, 37])
  const kinds = (id: string) => pins.symbols.find((symbol) => symbol.id === id)!.layers.map((layer) => (layer._tag === "Filter" ? `Filter(${layer.layers.map((inner) => inner._tag).join("+")})` : layer._tag)).join(" ")
  expect(["Enemy", "EnemyDead", "HorseRacingNPC", "QuestObjective", "QuestObjectiveOther", "QuestReturn", "QuestAvailableBaW"].map(kinds)).toEqual(["Image", "Stroke Image", "Image", "Image", "Image", "Filter(Fill)", "Filter(Fill) Fill"])
  expect(pins.symbols.filter((symbol) => symbol.layers.some((layer) => layer._tag === "Filter")).map((symbol) => symbol.id)).toEqual(["QuestAvailableBaW", "QuestReturn"])
  const images = drawn.flatMap((layer) => (layer._tag === "Image" ? [layer] : []))
  expect([images.length, new Set(images.map((image) => image.href)).size]).toEqual([5, 4])
  expect(images.map((image) => [image.width, image.height])).toEqual([[32, 32], [32, 32], [32, 32], [128, 128], [128, 128]])
  const questReturn = pins.symbols.find((symbol) => symbol.id === "QuestReturn")!
  expect(questReturn.viewBox).toEqual([-97, -149, 194, 301])
  expect(questReturn.layers[0]).toMatchObject({ _tag: "Filter", filters: [{ type: "dropShadow", colour: "#333333", alpha: 1, blurX: 2, blurY: 2, passes: 1, strength: 20, distance: 0, knockout: false }] })
  const baw = pins.symbols.find((symbol) => symbol.id === "QuestAvailableBaW")!
  expect(baw.viewBox).toEqual([-172, -299, 343, 587])
  expect(baw.layers[0]).toMatchObject({ _tag: "Filter", filters: [{ type: "glow", colour: "#fe864b", alpha: 1, blurX: 7, blurY: 7, passes: 2, strength: 634 / 256, angle: 0, distance: 0, knockout: false }] })
  expect(pins.symbols.filter((symbol) => symbol.layers.some((layer) => layer._tag === "Clip")).length).toBe(20)
  expect(Math.max(...layers.map((layer) => (layer._tag === "Clip" ? layer.clips.length : 0)))).toBe(2)
  const roles = new Map<string, number>()
  for (const layer of painted) roles.set(layer.paint.role ?? "literal", (roles.get(layer.paint.role ?? "literal") ?? 0) + 1)
  expect(Object.fromEntries([...roles].toSorted(([a], [b]) => (a < b ? -1 : 1)))).toEqual({
    bloodAndWine: 1, dark: 319, disabled: 28, glyph: 394, heartsOfStone: 1, literal: 117, quest: 9, questAvailable: 9, travel: 4,
  })
  const strokes = painted.flatMap((layer) => (layer._tag === "Stroke" ? [`${layer.cap}/${layer.join}/${layer.miterLimit ?? ""}`] : []))
  expect([strokes.filter((key) => key === "round/round/").length, strokes.filter((key) => key === "butt/miter/10").length]).toEqual([58, 19])
  expect(pins.symbols.every(({ viewBox: [x, y, width, height] }) => x <= 0 && y <= 0 && x + width >= 0 && y + height >= 0)).toBe(true)
  expect([Math.min(...pins.symbols.map((symbol) => symbol.viewBox[2])), Math.max(...pins.symbols.map((symbol) => symbol.viewBox[2]))]).toEqual([72, 473])
  expect([Math.min(...pins.symbols.map((symbol) => symbol.viewBox[3])), Math.max(...pins.symbols.map((symbol) => symbol.viewBox[3]))]).toEqual([111, 587])
  const unfiltered = pins.symbols.filter((symbol) => !symbol.layers.some((layer) => layer._tag === "Filter"))
  expect(Math.max(...unfiltered.map((symbol) => symbol.viewBox[3]))).toBe(459)
  const same = (a: string, b: string) => JSON.stringify(pins.symbols.find((s) => s.id === a)!.layers) === JSON.stringify(pins.symbols.find((s) => s.id === b)!.layers)
  expect([same("SideQuest", "StoryQuest"), same("HorseRace", "NonQuestHorseRace"), same("PlayerStash", "PlayerStashDiscoverable"), same("QuestBelgard", "QuestVermentino"), same("Entrance", "RoadSign")]).toEqual([true, true, true, true, false])
```

The Fill and Stroke counts include the layers inside clips and filters: 805 and 77 painted layers in all (the vector frames' 804 and 76, QuestAvailableBaW's filtered Fill among them, plus QuestReturn's glyph and EnemyDead's cross), and 37 clip groups. Two symbols carry a Filter: QuestReturn (its drop shadow over the glyph) and QuestAvailableBaW (a glow `#fe864b`, blur 7 × 7, strength 634/256 = 2.4765625, 2 passes, on its depth 1 sprite; its depth 3 shape has none). The tallest symbol, 587, is QuestAvailableBaW with its glow's reach of 7 stage pixels (140 twips) on each side, 307 without it; the tallest without a Filter layer is Player at 459, and the widest is Enchanter at 473. The two new literal colours are that glyph's `#d9b495` and that cross's `#000000`. Enemy and EnemyDead share one PNG (the same crop and red tint); HorseRacingNPC has the blue tint; the two objectives are 128-pixel crops drawn through a 45° matrix.

Run, with `ATLAS_GAME_ROOT` set to the installed game: `pnpm test tests/extraction/real-game.test.ts`
Expected: all its tests pass. Without `ATLAS_GAME_ROOT` the file is skipped, as it is in continuous integration (CI). The numbers are the data sources document's, measured with the prototype reader.

The prototype's file was 286,135 bytes, without the `source`, `spriteClass` and `frame` fields this file adds. The written file should be within a few kilobytes of that; check it by hand and do not assert it. A different number is a finding: report it with the label it concerns, and change neither `PAINT_ROLES` nor an expected value without the reviewer's agreement.

- [ ] **Step 8: Run the full check**

Run: `pnpm check`
Expected: passes.

- [ ] **Step 9: Commit**

```bash
git add src/data/schema.ts tools/extract/dxt.ts tools/extract/png.ts tools/extract/swf.ts tools/extract/swf-shapes.ts tools/extract/pin-symbols.ts tools/extract/run.ts tools/fixtures/write-swf.ts tools/fixtures/pin-symbols.ts tools/fixtures/build.ts tests/extraction
git commit -m "feat: extract the map pin symbols from the world map movie"
```

---

### Task 8: Interface elements from the menu movies

What is extracted and why: [`docs/ui.md`](../../ui.md), sections 1, 4.1, 4.3 and 4.4. The game's frames, selection frames, arrows, check box, tab icon and bands, dialog header, pin glow and vignette are game artwork. The extractor reads them from the installed game into the build output; the repository never holds them. The stylesheet of Task 1 already reads them through custom properties (`--w3-frame-*`, `--w3-frame-*-slice`, `--w3-bitmap-*`); this task sets those properties.

This task extracts the elements Plan 04's components use, listed in `UI_ELEMENTS` below. The table is the extension point: a later plan that needs another element (the journal's for Plan 05) adds a row and its test, and changes nothing else.

The stage reuses Task 7's reader and its frame walk. Each element is drawn from the same layer model as a pin symbol, so the app has one renderer. The element model of the scratch reader (`drafts/ui-elements.md`, section 7) has gradient, text and nine-slice layers as well; none of the elements below needs them, so the model stays the pin model with one addition, a paint's `alpha`.

Prototype: the scratch build of 2026-12-08 (`game-ui/build.mjs` in the fidelity work) read these elements from the installed game, drew them as SVG, and the fidelity harness compared them with JPEXS renders and model renders (`docs/ui.md` section 11.3). The element names, the placement paths, the frame labels, the sizes and the slices were that build's. Not prototyped: the TypeScript stage, its fixture and the app module.

**As built (commits c88c0c5, 364dd4d, d7778a8, 0c9b3b1, 48d5e6f, 27f139a, c3cae44, 01f25a6).** Every row was checked against build 5.0.0.1145604 with the real reader. Five sources (`frameKey`, `legendDisabled`, `changeArrow`, `tabIconMap`, `tabSelectedBand`) and the sizes of `frameDialog`, `mapLegendArrowUp`, `mapLegendArrowDown` and `pinGlow` differ from the prototype's table; `tabIconMapSelected` was added. The table, the interfaces and the steps below are corrected to the code; the comment above `UI_ELEMENTS` names the rows that differ. A later plan adds its rows in this form.

**Files:**
- Create: `tools/extract/ui-elements.ts`, `tools/fixtures/ui-elements.ts`, `src/ui/gameUi.tsx`, `src/ui/ui-element-names.ts`
- Modify: `.oxlintrc.json` (add `src/ui/ui-element-names.ts` to the override that forbids `ol` imports), `src/data/schema.ts`, `src/data/atlas-data.ts`, `tools/extract/swf.ts`, `tools/extract/pin-symbols.ts`, `tools/extract/run.ts`, `tools/fixtures/write-swf.ts` (`MovieFixture` gains an optional `root`, the root timeline's controls), `src/routes/Root.tsx`, `src/routes/Design.tsx`
- Modify, components of Task 1: `src/map/LayerSwitch.tsx`, `src/ui/TopBar.tsx`; in the review rounds also `src/routes/Region.tsx`, `src/index.css` and `docs/ui.md` sections 2.3, 6.3, 9.1 and 9.2 (the tab row's height, the selected icon, the vignette fitted to the map area)
- Modify, tests of earlier tasks: `tests/extraction/helpers.ts`, `tests/extraction/swf.test.ts`, `tests/extraction/run.test.ts`, `tests/extraction/real-game.test.ts`, `tests/data/atlas-data.browser.test.tsx`, `tests/ui/design-page.browser.test.tsx`, `tests/routes/region.browser.test.tsx`
- Test: `tests/extraction/ui-elements.test.ts`, `tests/ui/game-ui.browser.test.tsx`

**Interfaces:**
- Consumes, from Task 7 as built: `parseMovie`, `swfMovieOf`, `swfTexturesOf`, `swfChunk`, `SwfMovie`, `SwfFrame`, `SwfPlacement`, `SwfTexture` from `tools/extract/swf.ts` (there is no `readSwfTextures`: a stage parses a movie's resource once); `PinLayer`, `PinPaint`, `PinSymbolId` from `src/data/schema.ts`; `encodePng`; the fixture writers `writeMovie`, `writeSwfTail`. From the code: `parseResource`, `writeResource`, `prop`, `writeHashed`, `stableJson`, `contentHash`, `ExtractContext`, and from `tests/extraction/helpers.ts` `withStageContext`, `readJson`, `sourceRow`. From Task 1: `src/routes/Design.tsx` and its `data-fidelity` boxes.
- Modifies `tools/extract/swf.ts`: `SWF_VERSIONS` becomes `[12, 15]` for every movie, and the error's `supported` text is `"SWF 12, 15"`. Task 7's `FONT_SWF_VERSIONS` and the per-call versions parameter go: the font movie is read through the same list. The interface movies are version 15 (`drafts/ui-elements.md` section 1.2: the same tags and layouts as version 12). A PlaceObject3 reads its class name only when HasClassName is set; the game's version 15 movies set HasImage and HasCharacter without a class name, and the tag lengths fit only when none is read (same section). DefineScalingGrid stays skipped by its length: the slices are the table's.
- Modifies `tools/extract/pin-symbols.ts`: the walk that turns one frame of a sprite into layers and a view box, and the pieces both stages share, are exported (as built):

  ```ts
  export const TWIPS_PER_PIXEL = 20
  export interface FrameWalkOptions {
    /** Keeps a placement and everything under it when it returns true for its path from the walk's start; all when absent. */
    readonly keep?: (path: ReadonlyArray<string>) => boolean
    /** A paint below alpha 255 becomes a paint with `alpha` instead of skipping the frame. */
    readonly allowAlpha: boolean
    /** A text field is left out instead of being drawn from the font or skipping the frame. */
    readonly dropText: boolean
    /** Leaves out a fill or line whose colour, after the colour transform, it returns false for. */
    readonly paint?: (rgba: SwfRgba, kind: "fill" | "line") => boolean
    /** The frame a placed sprite at `path` is drawn at; frame 0 when absent or undefined. */
    readonly spriteFrame?: (frames: ReadonlyArray<SwfFrame>, path: ReadonlyArray<string>) => SwfFrame | undefined
    /** Starts the hashed name of each PNG. */
    readonly bitmapStem: string
  }
  export interface WalkedFrame {
    readonly layers: Arr.NonEmptyReadonlyArray<typeof PinLayer.Encoded>
    readonly bounds: SwfRect                                        // the exact bounds of the kept layers, in twips
    readonly viewBox: readonly [number, number, number, number]    // those bounds rounded out to whole twips
    readonly bitmaps: ReadonlyArray<PinBitmap>                      // one per href
  }
  export function walkFrame(movie: SwfMovie, display: ReadonlyArray<SwfPlacement>, sources: PinSources, options: FrameWalkOptions): WalkedFrame | { readonly skipped: SkipReason }
  export function findPlacement(movie: SwfMovie, display: ReadonlyArray<SwfPlacement>, test: (path: ReadonlyArray<string>, placement: SwfPlacement) => boolean, spriteFrame: NonNullable<FrameWalkOptions["spriteFrame"]>): SwfPlacement | undefined
  export const hex: (rgba: SwfRgba) => string
  export const distinctBitmaps: (bitmaps: Iterable<PinBitmap>) => ReadonlyArray<PinBitmap>
  export function writeBitmaps(dataDir: string, stem: string, bitmaps: ReadonlyArray<PinBitmap>): void
  export function loadMovie(game: Game, file: string): { readonly movie: SwfMovie; readonly textures: ReadonlyMap<string, SwfTexture>; readonly source: SourceRef }
  ```

  A path segment is the placement's instance name, or `#<depth>` when it has none. A shape's bounds are the union of the layers kept; an Image layer's bounds are its clip intersected with the transformed bitmap rectangle; a stroke adds half its width. `findPlacement` returns the first placement of `display` in depth order, searched depth first through placed sprites at the frames `spriteFrame` picks, with the matrices and colour transforms above it applied. `loadMovie` is `game.load`, one `parseResource`, `swfMovieOf` and `swfTexturesOf`, with the movie's `SourceRef`; both stages use it. `writeBitmaps` writes each PNG with `writeHashed` and throws an `Error` when a name differs from its `href`. `pinSymbols` calls `walkFrame` with `allowAlpha: false`, `dropText: false`, no `keep` and the stem `pin-bitmap`, so its output does not change: on the real game, Task 7's symbols file and its five PNGs are byte-identical before and after.
- Modifies `src/data/schema.ts`:
  - `PinPaint` gains `alpha: Schema.optionalKey(Schema.Finite.check(Schema.isBetween({ minimum: 0, maximum: 1 })))`. It is written only when below 1, as the colour's alpha divided by 255, rounded to 4 decimals. A pin symbol never has it.
  - The `href` pattern of an `Image` layer becomes `/^data\/(?:pin|ui)-bitmap\.[0-9a-f]{16}\.png$/`.
  - New:

    ```ts
    export const UiElementName = Schema.String.check(Schema.isPattern(/^[a-z][A-Za-z0-9]*$/)).pipe(Schema.brand("UiElementName"))
    export const UiSymbol = Schema.Struct({ name: UiElementName, viewBox: PinSymbol.fields.viewBox, layers: Schema.NonEmptyArray(PinLayer) })
    export const UiFrame = Schema.Struct({
      ...UiSymbol.fields,
      slice: Schema.Finite.check(Schema.isGreaterThan(0)),   // stage pixels from each edge
      fill: Schema.Boolean,                                   // the centre slice is drawn too
    })
    export const UiBitmap = Schema.Struct({
      name: UiElementName,
      href: Schema.String.check(Schema.isPattern(/^data\/ui-bitmap\.[0-9a-f]{16}\.png$/)),
      width: Schema.Int.check(Schema.isGreaterThan(0)),
      height: Schema.Int.check(Schema.isGreaterThan(0)),
    })
    export const UiElementsFile = Schema.Struct({
      sources: Schema.Array(SourceRef),                       // one per movie read: worldmap, overlay, common
      frames: Schema.Array(UiFrame),
      symbols: Schema.Array(UiSymbol),
      bitmaps: Schema.Array(UiBitmap),
    })
    ```

  - `AtlasEntry` gains `uiElements: Schema.optionalKey(Schema.String)`, absent when the game has none of the movies.
- Produces, from `tools/extract/ui-elements.ts`:

  ```ts
  export const UI_MOVIES: Readonly<Record<"worldmap" | "overlay" | "common", string>>
  export interface UiElementSource {
    /** The sprite of this SymbolClass name; the movie's root timeline when absent. */
    readonly className?: string
    /** The frame of that sprite (frame 0 when absent). */
    readonly label?: string
    /** Inside it, the first placement in depth order whose path, joined with "/", matches. */
    readonly child?: RegExp
    /** That placement's sprite, at the frame with this label; a placement whose sprite has no such frame does not match. */
    readonly childLabel?: string
    /** The search for `child` passes through a sprite whose path matches one of these at the frame with its label, and through any other sprite at its frame labelled `up`. */
    readonly frames?: ReadonlyArray<readonly [RegExp, string]>
  }
  export interface UiElementEntry {
    readonly name: string
    readonly kind: "frame" | "symbol" | "bitmap"
    readonly movie: keyof typeof UI_MOVIES
    readonly source: UiElementSource
    /** Keeps the placements whose path, joined with "/", matches one of these, with everything under them; all when absent. */
    readonly keep?: ReadonlyArray<RegExp>
    /** Leaves out the fills of this colour and alpha (`#rrggbbaa`): a frame whose panel fill is the host's background. */
    readonly withoutFill?: string
    /** Keeps only the paints of this colour (`#rrggbb`). */
    readonly onlyColour?: string
    /** The size in stage pixels; another size is a finding. */
    readonly size: readonly [number, number]
    readonly slice?: number
    readonly fill?: boolean
  }
  /** A row of `UI_ELEMENTS`. A symbol row's name is a `UiSymbolName` and a bitmap row's a `UiBitmapName` (`src/ui/ui-element-names.ts`), so a name the browser draws cannot be misspelled in the table, and a frame row has a slice; `uiElements` and the tests take any `UiElementEntry`. */
  export type UiElementRow = UiElementEntry & ({ readonly kind: "symbol"; readonly name: UiSymbolName } | { readonly kind: "bitmap"; readonly name: UiBitmapName } | { readonly kind: "frame"; readonly slice: number })
  export const UI_ELEMENTS: ReadonlyArray<UiElementRow>
  /** A movie of `UI_MOVIES` and what its bitmap fills draw from. */
  export interface UiMovie { readonly movie: SwfMovie; readonly sources: PinSources }
  export interface UiElementSet {
    readonly frames: ReadonlyArray<UiFrame>
    readonly symbols: ReadonlyArray<UiSymbol>
    readonly bitmaps: ReadonlyArray<UiBitmap>
    /** The PNGs of every element's Image layers, distinct and sorted by href. */
    readonly imageFiles: ReadonlyArray<PinBitmap>
    readonly missing: ReadonlyArray<{ readonly movie: string; readonly name: string; readonly reason: string }>
  }
  export function uiElements(movies: ReadonlyMap<string, UiMovie>, entries: ReadonlyArray<UiElementEntry>): UiElementSet
  export function buildUiElements(context: ExtractContext, entries?: ReadonlyArray<UiElementEntry>): string | undefined
  ```

  - `UI_MOVIES`: `worldmap` is `gameplay/gui_new/swf/worldmap/panel_worldmap.redswf` (Task 7's `PIN_MOVIE`), `overlay` is `gameplay/gui_new/swf/overlay/panel_overlay.redswf`, `common` is `gameplay/gui_new/swf/common/panel_common.redswf`.
  - Finding an element: the sprite of `className` at `label`, or the root timeline's first frame, which `parseMovie` does not build today: this task adds `root: ReadonlyArray<SwfFrame>` to `SwfMovie`, built by the same display-list rules as a sprite's frames. Then, when `child` is given, the placement it names (`findPlacement`), searched through each sprite at the frame `frames` gives its path or else at its frame labelled `up`, and drawn at `childLabel` when given. Character ids are never used to find an element, because an unexported character's id changes between builds (`drafts/ui-elements.md` section 7).
  - A nested sprite is drawn at its frame labelled `up` when it has one, and at frame 0 otherwise, as the prototype did.
  - The walk is `walkFrame` with `allowAlpha: true`, `dropText: true`, the stem `ui-bitmap` and `keep` built from the entry's `keep`. Through `paint`, a fill whose colour and alpha equal `withoutFill` (`#rrggbbaa`) is left out, and with `onlyColour` only the paints of that colour are kept. A layer left out, and a text field, do not count toward the bounds.
  - A frame or symbol is the walk's layers and view box. A bitmap entry is the one `Image` layer its walk gives: its `href`, `width` and `height`, the PNG's own; the PNG goes into `imageFiles` with the others. No crop is made.
  - The size check uses the exact bounds of the kept layers (`WalkedFrame.bounds` over 20, rounded to 2 decimals), which must equal `size` within 0.05 px in each direction. The view box, which the browser draws, is those bounds rounded out to whole twips, up to 0.1 px larger. Otherwise the element is missing with the reason `size <w> × <h>, expected <size>`. The other reasons: `no class <className>`, `no frame <label>`, `no child matches <pattern>` (with ` with a frame <childLabel>` when given), `nothing matches <patterns>`, `skipped: <SkipReason>` and `<n> Image layers, expected 1`.
  - Results are sorted by `name`; `imageFiles` (the PNGs of `Image` layers) are distinct and sorted by `href`.
  - `buildUiElements` is the stage:
    1. For each movie of `UI_MOVIES` in the order worldmap, overlay, common: when `context.game.find` does not find it, add the unresolved row `{ kind: "ui-elements", reference: <depot path>, reason: "not in any bundle; its elements are not drawn" }`. Otherwise `loadMovie(context.game, file)`, and record the movie's `SourceRef`.
    2. `uiElements(movies, entries ?? UI_ELEMENTS)`, given only the entries of the movies found. For each movie with missing elements, add one unresolved row `{ kind: "ui-elements", reference: <depot path>, reason: "missing <name>: <reason>; <name>: <reason>; not drawn" }`, the names sorted.
    3. The source row `{ family: "ui-elements", found: <entries of the movies found>, emitted: <frames + symbols + bitmaps>, skipped: [] }`. A missing element is an unresolved row, not a skip, because its reason is specific to it.
    4. When `emitted` is 0, write nothing and return `undefined`: an empty file would only hide that nothing was found.
    5. `writeBitmaps(context.dataDir, "ui-bitmap", imageFiles)`; a returned name that differs from the `href` is an `Error`, as in Task 7. Then write the file with `Schema.encodeSync(UiElementsFile)` and `stableJson` as `ui-elements.<hash>.json`, and return its name.
  - `UI_ELEMENTS`, the elements Plan 04 uses, as `tools/extract/ui-elements.ts` holds them. A path segment `#n` is the unnamed placement at depth n. The sizes are build 5.0.0.1145604's in stage pixels, as the size check measures them.

    In the Source column, `root child P` is `{ child: /^P$/ }` (the root timeline's first frame), `class C` is `{ className: C }`, `label L` adds `label: L`, `child P` adds `child: /^P$/`, `childLabel L` adds `childLabel: L`, and a slash inside P is escaped in the code. In the Keep column, a name N is the pattern `/^N(\/|$)/`, and "contains N" is `/N/`.

    | Name | Kind | Movie | Source | Keep, fill or colour | Size | Slice | Used by |
    |---|---|---|---|---|---|---|---|
    | `frameMap` | frame | worldmap | root child `mcWorldMapButton/mcBackground` | all; `withoutFill` `#0e0d0ce5` | 283.2 × 58.15 | 8 | `w3-frame` (Task 1); panels of Tasks 11 to 13 |
    | `frameSelectMap` | frame | worldmap | class `HubMapPinCategoryListRendererRef`, child `mcSelectionAnim` | all | 348.3 × 35.84 | 9 | `w3-sel-map` |
    | `frameKey` | frame, `fill: true` | worldmap | class `InputFeedbackButtonRef`, label `up`, child `mcKeyboardIcon` (the key cap as the button hint places it, at 0.75) | all (its text field is left out) | 37.58 × 31.52 | 8 | `w3-key` (Task 15) |
    | `frameDialog` | frame | overlay | class `ConfirmationPopupRef` | `mcBackground`; `onlyColour` `#423831` | 513.55 × 252.74 (the prototype's 252.65 left out half the stroke width) | 12 | `w3-frame-dialog` (Task 1's `MessagePanel`; Tasks 13, 15) |
    | `frameInputArea` | frame | overlay | class `ConfirmationPopupRef` | `mcInputBackground`; `onlyColour` `#241d17` | 340.75 × 49.45 | 9 | `w3-frame-input-area` |
    | `frameInput` | frame | overlay | class `MC_TextInput` | `mcBorder` | 299.99 × 50 | 8 | `w3-frame-input` (Task 12) |
    | `frameCheckRow` | frame | overlay | class `ModuleFilters_CheckboxListItem`, label `selected_up` | `mcSelection` | 759.83 × 42.3 | 9 | `w3-sel-check` (Task 15) |
    | `legendArrowLeft`, `legendArrowRight` | symbol | worldmap | class `HubMapPinCategoryListRendererRef`, label `up` | contains `ArrowLeft`; contains `ArrowRight` | 24.75 × 24.75 | — | legend rows (Task 11) |
    | `legendDisabled` | symbol | worldmap | the same | contains `mcDisabled` (its path is `mcIconContainer/mcDisabled`) | 17 × 17 | — | a hidden category's icon (Task 11) |
    | `mapCategoryArrowLeft`, `mapCategoryArrowRight` | symbol | worldmap | root child `mcHubMapPinPanel/mcHubMapPinCategoryButton/mcArrowLeft`, `…/mcArrowRight` | all | 35.35 × 33.25 | — | layer switch (Task 1) |
    | `mapLegendArrowUp`, `mapLegendArrowDown` | symbol | worldmap | root child `mcHubMapPinPanel/mcHubMapPinArrowUp`, `…/mcHubMapPinArrowDown` | all | 38.95 × 24 | — | legend scrolling (Task 11) |
    | `tooltipDelimiter` | symbol | worldmap | class `TooltipMap` | `delimiterLine` | 615.25 × 42.9 | — | feature card (Task 11) |
    | `pinGlow` | symbol | worldmap | class `PinGlow` | all | 33.85 × 33.85 (the 31 × 30 of `docs/ui.md` section 7.2 is the glow bitmap inside it) | — | the selected pin (Task 9) |
    | `checkOff`, `checkOn` | symbol | overlay | class `ModuleFilters_CheckboxListItem`, child `/./` with childLabel `off`; the same with `on` | all | 33 × 31.5 | — | the single-key switch (Task 15) |
    | `dialogHeader` | symbol | overlay | class `ConfirmationPopupRef` | `mcHeader` | 512 × 64 | — | dialogs (Tasks 13, 15) |
    | `changeArrow` | symbol | common | class `btnChangeMenu`, label `up` | `#3` (the arrow without the button's transparent hit box, which made it 300 × 40) | 29 × 26 | — | the top bar (Task 1) |
    | `tabSelectedBand` | symbol | common | root child `mcPlayerDetails/mcTopBar/mcTestElem`, childLabel `selected_up` (the tab the top bar places, at the bar's scale 0.552) | `mcTestElem/#2` | 121.03 × 76.19 | — | the selected tab (Task 1) |
    | `tabIconMap` | symbol | common | root child `mcPlayerDetails/mcTopBar/mcTestElem/mcIcon`, childLabel `MapMenu` (the bar's scale and the tab's at-rest colour transform apply) | all | 46.93 × 46.93 | — | the Map tab at rest (Task 1) |
    | `tabIconMapSelected` | symbol | common | as `tabIconMap`, with `frames: [[/^mcPlayerDetails\/mcTopBar\/mcTestElem$/, "selected_up"]]` (another sprite: a 78 px bitmap at scale 1.0897 with colour multiply 0, so black at the at-rest size) | all | 46.93 × 46.93 | — | the selected Map tab (Task 1) |
    | `vignette` | bitmap | worldmap | root child `#182` | all | 2930.5 × 1053.5 as placed; its PNG is 512 × 256 px | — | `w3-vignette` (Task 1) |

    24 elements: 7 frames, 16 symbols, 1 bitmap. 13 rows read the world map movie, which `run.test.ts`'s fixture source row counts as `found: 13`. A later plan adds its rows in this form, its symbol and bitmap names to `src/ui/ui-element-names.ts`, and a reason in the comment above `UI_ELEMENTS` for any row whose source or size it had to change after reading the game.
- Produces, added to `src/data/atlas-data.ts`: the service gains `readonly uiElements: Effect.Effect<UiElementsFile | undefined, ManifestError>`, which requests `<base>` followed by the entry's `uiElements` and succeeds with `undefined`, with no request, when the entry has none. It keeps no cache of its own; the atom keeps the value. `export const uiElementsAtom = dataAtom((data) => data.uiElements)`.
- Produces, from `src/ui/ui-element-names.ts`, the names of the table's symbols and bitmaps, written once for the browser and for `tools/` (tools import from `src/`, never the other way; the Global Constraints). It imports nothing, and its path joins the `.oxlintrc.json` override that forbids `ol` imports:

  ```ts
  export const UI_SYMBOL_NAMES = ["legendArrowLeft", "legendArrowRight", "legendDisabled", "mapCategoryArrowLeft", "mapCategoryArrowRight", "mapLegendArrowUp", "mapLegendArrowDown", "tooltipDelimiter", "pinGlow", "checkOff", "checkOn", "dialogHeader", "changeArrow", "tabSelectedBand", "tabIconMap", "tabIconMapSelected"] as const
  export type UiSymbolName = (typeof UI_SYMBOL_NAMES)[number]
  export const UI_BITMAP_NAMES = ["vignette"] as const
  export type UiBitmapName = (typeof UI_BITMAP_NAMES)[number]
  ```

  The type alone does not prove the lists complete, so the table test asserts that the symbol and bitmap names of `UI_ELEMENTS` are these lists. A later plan's symbol or bitmap row adds its name here and its row to the table.
- Produces, from `src/ui/gameUi.tsx`, which imports nothing from OpenLayers (as built):

  ```ts
  export interface GameUi {
    readonly frames: ReadonlyArray<UiFrame>
    readonly symbols: ReadonlyArray<UiSymbol>
    /** Each PNG the frames and symbols name, as a data URL, so that an SVG used as an image can show it. */
    readonly images: ReadonlyMap<string, string>
    /** Drawn by the stylesheet, which loads each PNG itself. */
    readonly bitmaps: ReadonlyArray<UiBitmap>
  }
  export function loadGameUi(file: UiElementsFile, base: string, fetchImage: (url: string) => Promise<Blob>): Promise<GameUi>
  export function layersSvg(layers: ReadonlyArray<PinLayer>, viewBox: PinSymbol["viewBox"], images: GameUi["images"], hairline: number): string
  export function frameProperty(name: string): string
  export function installGameUi(ui: GameUi, root: HTMLElement, pixelRatio: number, base: string): void
  export interface SymbolImage { readonly src: string; readonly width: number; readonly height: number }
  export function symbolImages(ui: GameUi, pixelRatio: number): ReadonlyMap<string, SymbolImage>
  export const GameUiContext: React.Context<ReadonlyMap<string, SymbolImage> | undefined>
  export function GameSymbol(props: { readonly name: UiSymbolName; readonly scale?: number; readonly className?: string }): React.ReactNode
  export function GameUiProvider(props: { readonly children: React.ReactNode }): React.ReactNode
  ```

  - `loadGameUi` fetches only the PNGs of frames and symbols, from `base` + href, as data URLs. A bitmap's PNG is not fetched here.
  - `layersSvg` writes one SVG document in stage pixels: `viewBox` divided by 20, the paths scaled by 1/20, each `Fill` a `path` with `fill-rule="evenodd"`, `fill` the colour and `fill-opacity` the alpha; each `Stroke` a `path` with its width, cap, join and miter limit, at least `hairline` stage pixels wide; a `Clip` a `clipPath` of its paths; an `Image` an `image` with the data URL, its matrix and its clip; a `Filter` an SVG `filter` whose Gaussian blur has σ = √(passes × (blur² − 1) / 12) stage pixels, the variance rule of `docs/ui.md` section 4.5. No colour is changed: the interface's colours are the game's (section 2.2).
  - `frameProperty("frameSelectMap")` is `--w3-frame-select-map`: the name without its `frame` prefix, in kebab case, after `--w3-frame-`. A bitmap's property is `--w3-bitmap-<kebab name>`.
  - `installGameUi` sets on `root.style`, for each frame, `<frameProperty>` to `url("data:image/svg+xml,<encoded layersSvg>")` and `<frameProperty>-slice` to the slice, and for each bitmap `--w3-bitmap-<kebab name>` to `url("<base><href>")`, the PNG's file URL, so that the browser fetches it only where it is drawn. The hairline is one device pixel in stage pixels at `pixelRatio`: Flash draws a line thinner than a pixel one pixel wide (section 4.1).
  - `symbolImages` draws each symbol once per pixel ratio: its SVG as a data URL and its view box in stage pixels.
  - `GameSymbol` is an `img` with `alt=""`, `aria-hidden="true"` and the class `block max-w-none` (with `className` added), the symbol's data URL, sized to the view box in stage pixels times `scale` (default 1). `max-w-none` keeps a symbol wider than its box from shrinking at 390 px. It renders nothing while the elements load or when the name is missing; the element it decorates still has its text.
  - The images are fetched in an atom, never in a React effect: a private `gameUiAtom` (`atlasRuntime.atom`) reads `entryAtom`, then `uiElementsAtom`, then `loadGameUi(file, import.meta.env.BASE_URL, fetch)`. It logs (`Effect.logError`) only a failure of its own file or of a PNG; a failure of the entry is shown by the page that reads the entry and is not logged again.
  - `GameUiProvider` reads `gameUiAtom` through `useDataAtom`, the pixel ratio through `useSyncExternalStore` over a `matchMedia` listener on the current resolution, calls `installGameUi(ui, document.documentElement, ratio, import.meta.env.BASE_URL)` in an effect, and provides `symbolImages(ui, ratio)` to `GameSymbol` through `GameUiContext` (exported for the browser test). It adds no element. `Root.tsx` wraps its whole layout in it, header and footer included, because the top bar draws symbols too. A failed request leaves every property unset: the pages keep working without frames.
  - The entry chunk may import `src/ui/gameUi.tsx`: it imports nothing from `ol`.
- Modifies `src/routes/Design.tsx`: each `frames/<name>/rest` box of Task 1 shows its frame at the element's size, and a `symbols/<name>/rest` box is added for each name of `UI_SYMBOL_NAMES`, through `GameSymbol`; the page imports the list from `src/ui/ui-element-names.ts`, never from `tools/`. With no extraction (the fixture app), the boxes are empty and still on the page.

The fixture interface movie. It is the atlas's own drawing, not game artwork, and holds only what the unit test needs.

`FIXTURE_UI_MOVIE`, version 15, frame `[0, 0, 2000, 1000]`, 24 frames per second:

| Character | Kind | Content |
|---|---|---|
| 1 | DefineShape | Task 7's character 1: the white square with a square hole |
| 2 | DefineShape3 | Bounds −50, −50 to 50, 50. Fill RGBA `#0e0d0ce5`. Move to (−50, −50), fill 1 = 1, lines (100, 0), (0, 100), (−100, 0), (0, −100) |
| 3 | Edit text | Task 7's character 8 |
| 10 | Sprite, 1 frame, class `MC_TextInput` | Place 2 at depth 1 named `mcFill`; place 1 at depth 2 named `mcBorder`; place 3 at depth 3 named `tfText`; show |

As built, the root timeline places character 10 at depth 1 named `mcInput` at scale 0.5 (`MovieFixture.root`), for the test of a root child.

`uiElementsPart` writes it at `UI_MOVIES.overlay` in `startup.bundle` with compression 1, as one `CSwfResource` chunk with `linkageName` `panel-overlay{fixture}.gfx`. It is not added to `FIXTURE_PARTS`: the fixture game of the other tests stays as it is, and the unit test builds its own game through the parts parameter `withStageContext` gains in Step 1.

- [ ] **Step 1: Write the failing test `tests/extraction/ui-elements.test.ts`**

```ts
import { join } from "node:path"
import { Schema } from "effect"
import { expect, test } from "vitest"
import { UiElementsFile } from "../../src/data/schema.ts"
import { UI_BITMAP_NAMES, UI_SYMBOL_NAMES } from "../../src/ui/ui-element-names.ts"
import { parseMovie } from "../../tools/extract/swf.ts"
import { UI_ELEMENTS, UI_MOVIES, type UiElementEntry, buildUiElements, uiElements } from "../../tools/extract/ui-elements.ts"
import { FIXTURE_PARTS } from "../../tools/fixtures/build.ts"
import { FIXTURE_UI_MOVIE, uiElementsPart } from "../../tools/fixtures/ui-elements.ts"
import { writeMovie } from "../../tools/fixtures/write-swf.ts"
import { readJson, sourceRow, withStageContext } from "./helpers.ts"

const RING = "M-100 -100L100 -100L100 100L-100 100L-100 -100ZM40 -40L-40 -40L-40 40L40 40L40 -40Z"
const SQUARE = "M-50 -50L50 -50L50 50L-50 50L-50 -50Z"
const movie = parseMovie(writeMovie(FIXTURE_UI_MOVIE), 15, "overlay.redswf")
const movies = new Map([[UI_MOVIES.overlay, { movie, sources: { textures: new Map() } }]])
const entry = (name: string, rest: Partial<UiElementEntry>): UiElementEntry => ({
  name, kind: "symbol", movie: "overlay", source: { className: "MC_TextInput" }, size: [10, 10], ...rest,
})

test("a frame keeps the placements under its path, and a text field is left out", () => {
  const result = uiElements(movies, [entry("frameInput", { kind: "frame", keep: [/^mcBorder/], slice: 8, fill: false })])
  expect(result.frames).toEqual([
    { name: "frameInput", viewBox: [-100, -100, 200, 200], slice: 8, fill: false, layers: [{ _tag: "Fill", d: RING, paint: { colour: "#ffffff", role: "glyph" } }] },
  ])
  expect(result.missing).toEqual([])
})

test("a translucent fill keeps its alpha, and withoutFill leaves it out", () => {
  const whole = uiElements(movies, [entry("inputWhole", {})])
  expect(whole.symbols[0]?.layers).toEqual([
    { _tag: "Fill", d: SQUARE, paint: { colour: "#0e0d0c", alpha: 0.898 } },
    { _tag: "Fill", d: RING, paint: { colour: "#ffffff", role: "glyph" } },
  ])
  const framed = uiElements(movies, [entry("inputFramed", { withoutFill: "#0e0d0ce5" })])
  expect(framed.symbols[0]?.layers).toEqual([{ _tag: "Fill", d: RING, paint: { colour: "#ffffff", role: "glyph" } }])
})

test("an absent class, a wrong size and an empty path are missing, each with its reason", () => {
  const result = uiElements(movies, [
    entry("noClass", { source: { className: "NoSuchClass" } }),
    entry("wrongSize", { keep: [/^mcFill/], size: [6, 5] }),
    entry("noPath", { keep: [/^mcNothing/] }),
  ])
  expect(result.symbols).toEqual([])
  expect(result.missing).toEqual([
    { movie: UI_MOVIES.overlay, name: "noClass", reason: "no class NoSuchClass" },
    { movie: UI_MOVIES.overlay, name: "noPath", reason: "nothing matches /^mcNothing/" },
    { movie: UI_MOVIES.overlay, name: "wrongSize", reason: "size 5 × 5, expected 6 × 5" },
  ])
})

const frameInput = entry("frameInput", { kind: "frame", keep: [/^mcBorder/], slice: 8, fill: false })

test("a game without the interface movies gets a row per movie and no file", async () => {
  await withStageContext({}, (context) => {
    expect(buildUiElements(context, [frameInput])).toBeUndefined()
    const report = context.coverage.build("0.0.0.1")
    expect(report.unresolved).toEqual([
      { kind: "ui-elements", reference: UI_MOVIES.common, reason: "not in any bundle; its elements are not drawn" },
      { kind: "ui-elements", reference: UI_MOVIES.overlay, reason: "not in any bundle; its elements are not drawn" },
    ])
    expect(sourceRow(report, "ui-elements", undefined)).toEqual({ family: "ui-elements", found: 0, emitted: 0, skipped: [] })
  })
})

test("the stage writes the file of the elements it found", async () => {
  await withStageContext(
    {},
    (context) => {
      const name = buildUiElements(context, [frameInput])
      expect(name).toMatch(/^ui-elements.[0-9a-f]{16}.json$/)
      const file = Schema.decodeUnknownSync(UiElementsFile)(readJson(join(context.dataDir, name!)))
      expect(file.sources.map((source) => [source.bundle, source.depotPath, source.recordIndex])).toEqual([
        ["startup.bundle", UI_MOVIES.worldmap, 0],
        ["startup.bundle", UI_MOVIES.overlay, 0],
      ])
      expect([file.frames.map((frame) => frame.name), file.symbols, file.bitmaps]).toEqual([["frameInput"], [], []])
    },
    [...FIXTURE_PARTS, uiElementsPart],
  )
})

test("the table names only the three movies, and its symbols and bitmaps are the browser's lists", () => {
  expect(new Set(UI_ELEMENTS.map((each) => each.movie))).toEqual(new Set(["worldmap", "overlay", "common"]))
  expect(UI_ELEMENTS.map((each) => each.name)).toEqual([...new Set(UI_ELEMENTS.map((each) => each.name))])
  const named = (kind: string) => new Set(UI_ELEMENTS.filter((each) => each.kind === kind).map((each) => each.name))
  expect([named("symbol"), named("bitmap")]).toEqual([new Set(UI_SYMBOL_NAMES), new Set(UI_BITMAP_NAMES)])
})
```

`withStageContext` gains an optional third parameter, the fixture parts (`FIXTURE_PARTS` by default), passed to `fixtureGame`; no existing call changes. As built the file has one more test, "a root child is found by its path and drawn with the matrices above it" (the fixture root's `mcInput` at half size), and the slice of a frame row is checked by `UiElementRow`'s type instead of an assertion.

- [ ] **Step 2: Run the test to verify it fails**

Run: `pnpm test tests/extraction/ui-elements.test.ts`
Expected: FAIL, `tools/extract/ui-elements.ts` cannot be found.

- [ ] **Step 3: Write the reader changes, the walk, the stage, the schema and the fixture**

Change `swf.ts` (versions, the class-name rule, `root`), export `walkFrame` from `pin-symbols.ts` and make `pinSymbols` use it, add the schema, write `tools/fixtures/ui-elements.ts` and `tools/extract/ui-elements.ts` with the table, and call `buildUiElements(context)` in `run.ts` directly after `buildPinSymbols`. `atlas.json` gains `uiElements: "data/<file name>"` when the stage returns a name.

Run: `pnpm test tests/extraction/ui-elements.test.ts tests/extraction/swf.test.ts tests/extraction/pin-symbols.test.ts`
Expected: the new tests pass; in `swf.test.ts` only "an unknown signature or SWF version is reported, not guessed at" fails, because its `supported` text is now `"SWF 12, 15"`. Change that one expectation; version 13 stays unsupported.

- [ ] **Step 4: Update the earlier tests that compare whole values**

Run: `pnpm test --project unit`
Expected: only these fail. Change exactly these lines.

| File, test | Change |
|---|---|
| `tests/extraction/run.test.ts`, "the coverage report counts every family" | `families` gains `"ui-elements"`; the sources gain `{ family: "ui-elements", found: 13, emitted: 0, skipped: [] }`: the 13 world-map rows of `UI_ELEMENTS`, none of which the fixture's world map movie holds. No file is written, so the file list and `atlas.json` of "the output is atlas.json, the marker and hashed files under data" do not change |
| `tests/extraction/run.test.ts`, "a tag with a space and capitals is escaped in the ID and exact in sourceTag" | The expected unresolved rows gain, in the report's order, `{ kind: "ui-elements", reference: UI_MOVIES.common, reason: "not in any bundle; its elements are not drawn" }`, the same for `UI_MOVIES.overlay`, and the one row for `UI_MOVIES.worldmap` whose reason lists its 13 missing elements with the reasons the stage gives, written out in full |

- [ ] **Step 5: Write the failing browser test `tests/ui/game-ui.browser.test.tsx`**

The test builds a `UiElementsFile` inline with the fixture's two layers (no file is read from `public/`), and:

1. `layersSvg` of the ring at a hairline of 0.5 gives a document whose `viewBox` is `-5 -5 10 10` and whose path has `fill-rule="evenodd"` and `fill="#ffffff"`; the square's path has `fill-opacity="0.898"`.
2. `installGameUi` with a frame `frameSelectMap` (slice 9) sets `--w3-frame-select-map` to a value that starts with `url("data:image/svg+xml,` and `--w3-frame-select-map-slice` to `9`, and a bitmap's property to `url("<base><href>")`.
3. With that frame installed and `src/index.css` imported, a `div` with `class="w3-sel-map" aria-selected="true"` has a computed `::after` `border-image-source` that starts with `url("data:image/svg+xml,`, and `border-image-slice` `9`.
4. `GameSymbol` of a name the file lacks renders nothing, and of a present symbol an `img` with `alt=""`, width and height the view box divided by 20.

As built there are six tests: these four, "loadGameUi reads each PNG of a frame or symbol as a data URL, and no bitmap" and "GameSymbol draws nothing while the elements load"; `GameUiContext` supplies the drawn symbols.

Run: `pnpm test --project browser tests/ui/game-ui.browser.test.tsx`
Expected: FAIL, `src/ui/gameUi.tsx` cannot be found.

- [ ] **Step 6: Write `src/ui/gameUi.tsx`, the atom, and wire the provider**

Write the module, add `uiElements` and `uiElementsAtom` to `src/data/atlas-data.ts`, wrap the whole layout of `Root.tsx` in `GameUiProvider`, which adds no element (the header and the footer stay `relative z-20`, Task 1 as built), and add the symbol boxes to `Design.tsx`. Draw the symbols Task 1's components name through `GameSymbol`: `mapCategoryArrowLeft` and `mapCategoryArrowRight` in the arrows of `LayerSwitch.tsx`, and `changeArrow` (twice), `tabSelectedBand`, and `tabIconMap` or, on the current tab, `tabIconMapSelected` in `TopBar.tsx`. Task 1 left those places as empty boxes of their size, because `GameSymbol` did not exist yet.

`tests/routes/region.browser.test.tsx`: Task 1's `DYING` service gains `uiElements: Effect.die("boom")`, because `AtlasData.of` takes every member of the service.

`tests/data/atlas-data.browser.test.tsx` gains, as built: an entry without `uiElements` resolves `uiElements` to `undefined` with no request; "the interface elements the entry names are requested and decoded" (requests `["/atlas.json", "/data/ui-elements.….json"]`); and "a body that is not an interface elements file is a decode error". The two share `UI_PATH`, `UI_URL` and a `serveUi(body)` helper. `tests/ui/design-page.browser.test.tsx`'s list of `data-fidelity` names gains `` UI_SYMBOL_NAMES.map((name) => `symbols/${name}/rest`) ``, with the list imported from `src/ui/ui-element-names.ts`.

Run: `pnpm test --project browser tests/ui tests/data`
Expected: all pass.

- [ ] **Step 7: Check the real movies in `tests/extraction/real-game.test.ts`**

At the end of "the whole pipeline, twice":

```ts
    expect(coverage.sources.filter((row) => row.family === "ui-elements")).toEqual([
      { family: "ui-elements", found: UI_ELEMENTS.length, emitted: UI_ELEMENTS.length, skipped: [] },
    ])
    expect(coverage.unresolved.filter((row) => row.kind === "ui-elements")).toEqual([])
    const ui = Schema.decodeUnknownSync(UiElementsFile)(readJson(join(first, entry.uiElements!)))
    expect(ui.sources.map((source) => [source.bundle, source.depotPath])).toEqual([
      ["r4gui.bundle", UI_MOVIES.worldmap],
      ["r4gui.bundle", UI_MOVIES.overlay],
      ["r4gui.bundle", UI_MOVIES.common],
    ])
    expect(ui.frames.map((frame) => [frame.name, frame.slice, frame.fill])).toEqual(
      UI_ELEMENTS.filter((each) => each.kind === "frame").map((each) => [each.name, each.slice, each.fill ?? false]).toSorted(([a], [b]) => (String(a) < String(b) ? -1 : 1)),
    )
    expect(ui.bitmaps.map((bitmap) => [bitmap.name, bitmap.width, bitmap.height])).toEqual([["vignette", 512, 256]])
```

The size check of the stage pins every element's size; this test pins that every element of the table was found in build 5.0.0.1145604. A missing element is a finding: report its reason, and change neither the table nor this test without the reviewer's agreement.

Run, with `ATLAS_GAME_ROOT` set: `pnpm test tests/extraction/real-game.test.ts`
Expected: all its tests pass. Without the variable the file is skipped.

Then build the app on the real game's extraction and look at the components page:

```bash
node tools/extract/cli.ts --game-root "$ATLAS_GAME_ROOT" --out public
pnpm run build
pnpm exec vite preview --port 4173
```

Open `http://localhost:4173/design`. Expected: every `frames/…` and `symbols/…` box shows the game's element; the text buttons, the layer switch and the region box of Task 1 now have their frames. Stop the server. `public/atlas.json` and `public/data/` are git-ignored.

- [ ] **Step 8: Run the full check**

Run: `pnpm check`
Expected: passes.

- [ ] **Step 9: Commit**

```bash
git add .oxlintrc.json src/data/schema.ts src/data/atlas-data.ts src/ui/gameUi.tsx src/ui/ui-element-names.ts src/ui/TopBar.tsx src/map/LayerSwitch.tsx src/routes/Root.tsx src/routes/Design.tsx tools/extract/swf.ts tools/extract/pin-symbols.ts tools/extract/ui-elements.ts tools/extract/run.ts tools/fixtures/ui-elements.ts tests/extraction tests/ui tests/data tests/routes/region.browser.test.tsx
git commit -m "feat: extract the interface frames and symbols from the menu movies and install them"
```

---

### Task 9: Draw the pins: filter, then cluster, then draw the game's symbols

What the pins look like: [`docs/ui.md`](../../ui.md), section 7 (symbols, scale, selection, labels, how colours reach the canvas) and section 12 (the cluster badge). This task draws the file Task 7 writes; there is no symbol set in the repository (section 7.4), and the tests draw synthetic symbols in the model's form.

Prototype: the clustering test below ran on 2026-12-08 against a throwaway implementation with `ol` 10.11.0. The OpenLayers forms it relies on: a `Cluster` source whose `geometryFunction` returns `null` leaves that feature out of every cluster; `cluster.refresh()` clusters again after the filter changed; a cluster sits at the mean position of its members; and two features fall into one cluster when both their X and their Y distance are within `distance` pixels. The drawing (symbols into a canvas shown as an `Icon` at `scale: 1 / pixelRatio`, the badge, the token probe, the box blur) is the fidelity prototype's (`proto-w3`, `src/map/pinStyles.ts` and `src/map/tokens.ts`), whose renders are the results of section 11.2. `Icon` takes a canvas as `img` with its `size` (`node_modules/ol/style/Icon.d.ts`, lines 50 and 94), and hit-detects an untainted canvas by its own pixels (`node_modules/ol/style/IconImage.js`, lines 210 to 234), so a pin is hit where it is drawn.

**Files:**
- Create: `src/map/tokens.ts`, `src/map/pin-symbols.ts`, `src/map/symbols.ts`, `src/map/filters.ts`, `src/map/features.ts`, `src/map/pin-art.ts`
- Modify: `src/data/atlas-data.ts`, `src/routes/Design.tsx`, `src/i18n/locales/en/ui.json`, `src/i18n/resources.d.ts`
- Modify, tests of earlier tasks: `tests/data/atlas-data.browser.test.tsx`, `tests/ui/design-page.browser.test.tsx`, `tests/routes/region.browser.test.tsx`
- Test: `tests/map/filters.test.ts`, `tests/map/pin-symbols.browser.test.ts`, `tests/map/features.browser.test.ts`

**Interfaces:**
- Consumes: `Feature`, `FeatureId`, `Expansion`, `PinSymbolsFile`, `PinSymbol`, `PinLayer`, `UiSymbol`, `UiElementsFile` from `src/data/schema.ts`; `CategoryId`, `categoryOf` from Task 5; the type `Filters` from Task 6; `uiElementsAtom` from Task 8; the custom properties of `src/index.css` (Task 1).
- Produces, from `src/map/tokens.ts`, the interface of `docs/ui.md` section 7.3:

  ```ts
  export interface MapTokens { /* glyph, outline, detail, ground, travel, accent, quest, hos, baw, disabled, label, shadow, badgeFill, badgeText, badgeEdge, font: each a string */ }
  export const GAME_COLOURS: Readonly<Record<Exclude<keyof MapTokens, "font" | "badgeFill" | "badgeText" | "badgeEdge" | "label" | "shadow">, string>>
  export function readMapTokens(root: HTMLElement): MapTokens
  export function paintColour(colour: string, tokens: MapTokens): string
  ```

  - `readMapTokens` resolves each colour through a hidden probe element's computed `color`, with `var(<name>)` from: `glyph` `--w3-pin-glyph`, `outline` `--w3-pin-outline`, `detail` `--w3-pin-detail`, `ground` `--w3-pin-ground`, `travel` `--w3-pin-travel`, `accent` `--w3-accent`, `quest` `--w3-quest`, `hos` `--w3-hos`, `baw` `--w3-baw`, `disabled` `--w3-pin-disabled`, `label` `--w3-pin-label`, `shadow` `--w3-pin-shadow`, `badgeFill` `--w3-row`, `badgeText` `--w3-text-title`, `badgeEdge` `--w3-frame`. `font` is the trimmed value of `--font-w3` on `root`.
  - `GAME_COLOURS` is each token's game value from section 2.2: glyph `#ffffff`, outline `#373535`, detail `#343433`, ground `#1d1d1b`, travel `#89d889`, accent `#ff9900`, quest `#ffcc00`, hos `#55aae3`, baw `#fb712f`, disabled `#999999`.
  - `paintColour` returns the token's current value when `colour` equals that token's game value, and `colour` otherwise. So the default theme draws every colour exactly as the file has it, and a changed token changes the pins that use its game colour (section 7.3). The file's `role` is not used.
- Produces, from `src/map/pin-symbols.ts`:

  ```ts
  export const MAP_SCALE = (1.5 * 86686) / 65536       // 1.984, section 7.1
  export const LEGEND_SCALE = 117964 / 65536           // 1.8, section 7.1
  export const GLOW_ROOM = 8                           // CSS px round each sprite for the selection glow (Task 8's pinGlow), section 7.1
  export interface PinArt {
    readonly symbols: ReadonlyMap<string, PinSymbol>
    /** Each PNG an Image layer names, decoded, by href. */
    readonly images: ReadonlyMap<string, CanvasImageSource>
    /** Task 8's `pinGlow`, drawn under the selected pin; undefined when the interface elements are missing. */
    readonly glow: UiSymbol | undefined
  }
  export function drawPinSymbol(context: CanvasRenderingContext2D, layers: ReadonlyArray<PinLayer>, devicePerStage: number, art: PinArt, tokens: MapTokens): void
  export function boxBlurAlpha(alpha: Float32Array, width: number, height: number, boxX: number, boxY: number, passes: number): Float32Array
  export interface Sprite { readonly canvas: HTMLCanvasElement; readonly anchor: readonly [number, number] }
  export function symbolSprite(symbol: PinSymbol, art: PinArt, tokens: MapTokens, pixelRatio: number, scale: number, selected: boolean): Sprite
  ```

  - `drawPinSymbol` draws the layers in order, the caller's transform mapping twips to device pixels. Fills are even-odd. A stroke is at least one device pixel wide (section 7.1). A `Clip` is `save`, one `clip(new Path2D(d), "evenodd")` per path, its layers, `restore`. An `Image` is `save`, `clip` by its path, `transform(...matrix)`, `imageSmoothingEnabled = smooth` with `imageSmoothingQuality = "low"`, `drawImage` of a copy padded by one pixel that repeats the edge pixels, at (−1, −1), then `restore`. Every colour goes through `paintColour`.
  - A `Filter` draws its layers into an offscreen canvas with the same transform. Per filter, the alpha channel (shifted by `distance` along `angle` for a drop shadow) goes through `boxBlurAlpha` with boxes of `blurX` and `blurY` stage pixels times `devicePerStage`, is multiplied by `strength × alpha` and clamped to 1, and is filled with the filter's colour; the layers are drawn over it unless `knockout`. The context's `filter` property is never set: Chromium's canvas `blur()` leaves an image unchanged for σ up to 0.6 and draws σ 0.8 and σ 1 alike, and QuestReturn's blur is σ = 0.5 stage pixels (sections 4.5 and 7.5).
  - `boxBlurAlpha` runs `passes` times a horizontal then a vertical box of the given widths in device pixels, centred, each end pixel weighted by its overlap; a width of 1 or less leaves the channel as it is.
  - Every `Filter` layer is drawn from the file as the `Filter` item above says; on the game that is QuestReturn's drop shadow and QuestAvailableBaW's glow (`#fe864b`, 7 × 7, strength 634/256, 2 passes; section 4.5), both written by Task 7. Nothing adds a filter the file does not hold, so no glow is drawn twice.
  - `symbolSprite` makes a canvas of the view box in stage pixels (twips / 20) times `scale × pixelRatio`, plus `GLOW_ROOM × pixelRatio` on each side for the selection glow, and draws the symbol into it. A `Filter`'s reach is already inside the view box (Task 7's bounds rule), so it needs no room of its own: QuestAvailableBaW's glow reaches 7 stage pixels, 13.9 CSS px on the map, which `GLOW_ROOM` would not have held. When `selected` and `art.glow` is defined, the glow symbol is drawn first, centred on the anchor, at the pin's scale and no other factor: Task 8's `pinGlow` is 33.85 × 33.85 stage pixels, and its glow bitmap (31 × 30) is already placed at 0.8516 inside it, beside the four `#ff9900` arcs of the class (section 7.2). The anchor is the model's origin.
- Produces, from `src/map/symbols.ts`:

  ```ts
  export const BADGE_DIAMETER = 30        // CSS px, section 12
  export const BADGE_TEXT = 20            // CSS px
  export const BADGE_LINE = 0.9           // CSS px, at least one device pixel
  export const LABEL_SIZE = 22            // CSS px, section 7.2
  export class PinStyles {
    constructor(art: PinArt | undefined, tokens: MapTokens, pixelRatio: number)
    setArt(art: PinArt | undefined): void
    setTokens(tokens: MapTokens): void
    pin(pinType: string, selected: boolean): Style
    cluster(count: number, pinType: string | undefined, selected: boolean): Style
    label(text: string, pinType: string, selected: boolean): Style
  }
  ```

  - `pin`: an `Icon` of `symbolSprite(symbol, art, tokens, pixelRatio, MAP_SCALE, selected)` with `scale: 1 / pixelRatio` and the anchor in pixels. A selected pin has `zIndex` 1, every other style 0: the selected pin is drawn above the others (section 7.2).
  - `cluster` with a `pinType` (every member has that type and it has a symbol) is that symbol with the count in a box of the badge's look at its top inline-end corner; without one, the badge of section 12: a disc `BADGE_DIAMETER` across in `badgeFill`, a `BADGE_LINE` ring in `badgeEdge`, the count `BADGE_TEXT` px in `badgeText` and the `font` token, centred.
  - A pin whose type has no symbol, or any pin while `art` is `undefined`, is the badge with the count 1. The coverage report already names each such type (Task 7).
  - `label`: the text `LABEL_SIZE` px in `label` and the `font` token, centred under the symbol's view box 1 px down, with the shadow of section 7.2: `shadow`, blur 2 px, offset 1 px at 45°, drawn twice.
  - Each method returns the same `Style` object for the same arguments until `setArt` or `setTokens` clears the cache.
- Produces, from `src/map/filters.ts`, which imports no browser module (`Filters` is imported with `import type`):

  ```ts
  export interface FeatureCounts {
    readonly total: number
    readonly visible: number
    readonly categories: Readonly<Record<CategoryId, number>>
    readonly expansions: Readonly<Record<Expansion, number>>
  }
  export function isVisible(feature: Feature, filters: Filters): boolean
  export function countFeatures(features: ReadonlyArray<Feature>, filters: Filters): FeatureCounts
  ```

  - `isVisible`: the feature's category is not in `hiddenCategories` and its expansion is not in `hiddenExpansions`.
  - `countFeatures`: `categories[c]` counts the features of category `c` whose expansion is shown; `expansions[e]` counts the features of expansion `e` whose category is shown. So the number on a legend row is what showing it would add or what hiding it would remove. `visible` counts the features for which `isVisible` holds.

- Produces, from `src/map/features.ts`:

  ```ts
  export const PIN_OVERLAY = "pins"
  export const CLUSTER_DISTANCE = 40
  export function createFeatureLayer(features: ReadonlyArray<Feature>, filters: Filters, art: PinArt | undefined): VectorLayer<Cluster>
  export function setLayerFilters(layer: VectorLayer<Cluster>, filters: Filters): void
  export function setLayerSelection(layer: VectorLayer<Cluster>, selected: FeatureId | undefined): void
  export function setLayerArt(layer: VectorLayer<Cluster>, art: PinArt | undefined): void
  export function setLayerLabels(layer: VectorLayer<Cluster>, labels: ReadonlyMap<FeatureId, string>): void
  export function refreshLayerTokens(layer: VectorLayer<Cluster>): void
  export function clusterMembers(cluster: FeatureLike): ReadonlyArray<FeatureId>
  export function clusterExtent(cluster: FeatureLike): Extent
  ```

  - `VectorLayer` is `ol/layer/Vector`, `Cluster` is `ol/source/Cluster`, `FeatureLike` is a type export of `ol/Feature`, `Extent` of `ol/extent`. None is deprecated in `ol` 10.11.0.
  - `createFeatureLayer` makes one OpenLayers point feature per atlas feature, at `[position.x, position.y]`, with the feature's ID as its ID and its `pinType` as a property, in a `VectorSource`; a `Cluster` over it with `distance: CLUSTER_DISTANCE`; and a `VectorLayer` over the cluster with `zIndex: 20` and the property `overlay` set to `PIN_OVERLAY`. Other code finds the pin layer by that property, never by a reference. The layer holds one `PinStyles` made with `readMapTokens(document.documentElement)` and `window.devicePixelRatio`, read when the layer is made (the map's pixel ratio is fixed then, section 7.3).
  - The cluster's `geometryFunction` returns the point when the feature `isVisible` under the layer's current filters or is the selected feature, and `null` otherwise. That is the whole filter: nothing hidden reaches a cluster, and a cluster's count is its visible members.
  - The style of a cluster with one member is `pin(pinType, selected)`, and with a label in the layer's labels also `label(text, pinType, selected)`; with more, `cluster(count, <the shared pin type, or undefined>, selected)`. `selected` is true when the selected feature is among the members.
  - `setLayerFilters`, `setLayerSelection` and `setLayerLabels` store the new value and call `refresh()` on the cluster source. `setLayerArt` hands the art to `PinStyles` and calls `layer.changed()`. `refreshLayerTokens` reads the tokens again, hands them to `PinStyles` and calls `layer.changed()` (section 7.3). The current values live in one object the layer holds; they are not React state.
  - `clusterMembers` returns the IDs of a cluster feature's members in source order, each made with `Schema.decodeUnknownSync(FeatureId)`; for anything that is not a cluster feature it returns an empty list. `clusterExtent` is `boundingExtent` of the members' coordinates.
- Produces, added to `src/data/atlas-data.ts`: the service gains `readonly pinSymbols: Effect.Effect<PinSymbolsFile | undefined, ManifestError>`, which requests `<base>` followed by the entry's `pinSymbols` and succeeds with `undefined`, with no request, when the entry has none. `export const pinSymbolsAtom = dataAtom((data) => data.pinSymbols)`.
- Produces, from `src/map/pin-art.ts`: `export const pinArtAtom`, an atom that resolves to `PinArt | undefined` once `pinSymbolsAtom` and `uiElementsAtom` have resolved and every PNG the symbols name is decoded with `createImageBitmap` (drawing is synchronous, so the images are ready before the first draw). It is `undefined` when the entry has no `pinSymbols`. It is imported only from the region page's side and the components page, never from the entry chunk. Pages read it, like every data atom, through `useDataAtom` of `src/data/atlas-data.ts` (Plan 03's fix wave), so a page that mounts while the atom holds a failure asks again.
- Modifies `src/routes/Design.tsx`: the `pins` group of Task 1 gets, once `pinArtAtom` has resolved, one box per symbol of the file at each scale, `data-fidelity="pins/<symbol id>/map"` and `"pins/<symbol id>/legend"`, each a canvas from `symbolSprite` at `MAP_SCALE` or `LEGEND_SCALE` and `window.devicePixelRatio`, shown at `1 / devicePixelRatio`, with the glow room cut off so the box is the view box; one `pins/<symbol id>/selected` box per symbol at the map scale with `selected` true; and the boxes `pins/badge/rest` (the badge with the count 12), `pins/cluster-one-type/rest` (the first symbol of the file with the count 3) and `pins/label/rest` (the label "Novigrad" under the first symbol), drawn by `PinStyles` into a canvas the size of the style's image. With no extraction (the fixture app), only the badge box is drawn and the others are still on the page, empty. Task 16 compares these boxes.

- [ ] **Step 1: Write the failing test `tests/map/filters.test.ts`**

```ts
import { expect, test } from "vitest"
import { countFeatures, isVisible } from "../../src/map/filters.ts"
import type { Filters } from "../../src/state/preferences.ts"
import { feature } from "../builders.ts"

const FEATURES = [
  feature("a", "RoadSign"),
  feature("b", "Harbor"),
  feature("c", "Whetstone"),
  feature("d", "RoadSign"),
  feature("e", "Rift"),
  feature("f", "Entrance", 0, 0, { expansion: "hearts-of-stone" }),
]
const DEFAULT: Filters = { hiddenCategories: ["hidden"], hiddenExpansions: [] }

test("a feature is visible unless its category or its expansion is hidden", () => {
  const [a, , , , e, f] = FEATURES
  expect([isVisible(a!, DEFAULT), isVisible(e!, DEFAULT), isVisible(f!, DEFAULT)]).toEqual([true, false, true])
  expect(isVisible(f!, { hiddenCategories: [], hiddenExpansions: ["hearts-of-stone"] })).toBe(false)
  expect(isVisible(f!, { hiddenCategories: ["exploration"], hiddenExpansions: [] })).toBe(false)
  expect(isVisible(e!, { hiddenCategories: [], hiddenExpansions: [] })).toBe(true)
  expect(isVisible(a!, { hiddenCategories: ["a category of a later version"], hiddenExpansions: [] })).toBe(true)
})

test("with the default filters the hidden category is counted but not visible", () => {
  expect(countFeatures(FEATURES, DEFAULT)).toEqual({
    total: 6,
    visible: 5,
    categories: { general: 3, exploration: 1, buffs: 1, other: 0, hidden: 1 },
    expansions: { base: 4, "hearts-of-stone": 1, "blood-and-wine": 0 },
  })
})

test("hiding an expansion changes the category counts, and hiding a category the expansion counts", () => {
  expect(countFeatures(FEATURES, { hiddenCategories: ["hidden"], hiddenExpansions: ["hearts-of-stone"] })).toEqual({
    total: 6,
    visible: 4,
    categories: { general: 3, exploration: 0, buffs: 1, other: 0, hidden: 1 },
    expansions: { base: 4, "hearts-of-stone": 1, "blood-and-wine": 0 },
  })
  expect(countFeatures(FEATURES, { hiddenCategories: ["hidden", "general"], hiddenExpansions: [] })).toEqual({
    total: 6,
    visible: 2,
    categories: { general: 3, exploration: 1, buffs: 1, other: 0, hidden: 1 },
    expansions: { base: 1, "hearts-of-stone": 1, "blood-and-wine": 0 },
  })
})

test("an unknown pin type counts as other, and no features give zeros", () => {
  expect(countFeatures([feature("z", "Zeppelin", "blood-and-wine")], DEFAULT)).toEqual({
    total: 1,
    visible: 1,
    categories: { general: 0, exploration: 0, buffs: 0, other: 1, hidden: 0 },
    expansions: { base: 0, "hearts-of-stone": 0, "blood-and-wine": 1 },
  })
  expect(countFeatures([], DEFAULT).visible).toBe(0)
})
```

- [ ] **Step 2: Write the failing test `tests/map/pin-symbols.browser.test.ts`**

The symbols are synthetic, in the model's form: the squares of Task 7's fixture, not game shapes.

```ts
import { Schema } from "effect"
import { afterEach, expect, test } from "vitest"
import { PinSymbol } from "../../src/data/schema.ts"
import { LEGEND_SCALE, MAP_SCALE, type PinArt, boxBlurAlpha, drawPinSymbol, symbolSprite } from "../../src/map/pin-symbols.ts"
import { readMapTokens } from "../../src/map/tokens.ts"
import "../../src/index.css"

const symbol = (value: unknown) => Schema.decodeUnknownSync(PinSymbol)(value)
const RING = symbol({ id: "RoadSign", frame: 0, viewBox: [-100, -100, 200, 200], layers: [
  { _tag: "Fill", d: "M-100 -100L100 -100L100 100L-100 100L-100 -100ZM40 -40L-40 -40L-40 40L40 40L40 -40Z", paint: { colour: "#ffffff", role: "glyph" } },
] })
const TWO = symbol({ id: "Whetstone", frame: 2, viewBox: [-50, -50, 120, 60], layers: [
  { _tag: "Fill", d: "M10 -50L10 10L-50 10L-50 -50L10 -50Z", paint: { colour: "#ff9900", role: "quest" } },
  { _tag: "Fill", d: "M10 10L10 -50L70 -50L70 10L10 10Z", paint: { colour: "#123456" } },
] })
const SHADOWED = symbol({ id: "QuestReturn", frame: 5, viewBox: [-200, -200, 600, 600], layers: [
  { _tag: "Filter", filters: [{ type: "dropShadow", colour: "#333333", alpha: 1, blurX: 2, blurY: 2, passes: 1, strength: 20, angle: 0.785385, distance: 0, knockout: false }],
    layers: [{ _tag: "Fill", d: "M0 0L200 0L200 200L0 200L0 0Z", paint: { colour: "#d9b495" } }] },
] })
const ART: PinArt = { symbols: new Map([[RING.id, RING], [TWO.id, TWO]]), images: new Map(), glow: undefined }
afterEach(() => document.documentElement.style.removeProperty("--w3-accent"))

const pixel = (canvas: HTMLCanvasElement, x: number, y: number) => [...canvas.getContext("2d")!.getImageData(x, y, 1, 1).data]

test("the scales are the game's", () => {
  expect([MAP_SCALE.toFixed(4), LEGEND_SCALE.toFixed(4)]).toEqual(["1.9841", "1.8000"])
})

test("a symbol is drawn at its view box times the scale, even-odd, with room for the glow", () => {
  const sprite = symbolSprite(RING, ART, readMapTokens(document.documentElement), 1, 2, false)
  // 200 twips are 10 stage px, times 2, plus 8 px each side
  expect([sprite.canvas.width, sprite.canvas.height, ...sprite.anchor]).toEqual([36, 36, 18, 18])
  expect(pixel(sprite.canvas, 18, 18)).toEqual([0, 0, 0, 0])
  expect(pixel(sprite.canvas, 25, 18)).toEqual([255, 255, 255, 255])
})

test("a colour equal to a token's game value follows the token, any other colour stays", () => {
  const before = symbolSprite(TWO, ART, readMapTokens(document.documentElement), 1, 2, false)
  expect([pixel(before.canvas, 8 + 2, 8 + 6), pixel(before.canvas, 8 + 14, 8 + 6)]).toEqual([[255, 153, 0, 255], [18, 52, 86, 255]])
  document.documentElement.style.setProperty("--w3-accent", "#00ff00")
  const after = symbolSprite(TWO, ART, readMapTokens(document.documentElement), 1, 2, false)
  expect([pixel(after.canvas, 8 + 2, 8 + 6), pixel(after.canvas, 8 + 14, 8 + 6)]).toEqual([[0, 255, 0, 255], [18, 52, 86, 255]])
})

test("a drop shadow is the box blur of the alpha, not the canvas blur filter", () => {
  const canvas = document.createElement("canvas")
  canvas.width = 600
  canvas.height = 600
  const context = canvas.getContext("2d")!
  context.translate(200, 200)
  // one device pixel per twip: 20 device pixels per stage pixel, so the blur box is 40 px wide
  drawPinSymbol(context, SHADOWED.layers, 20, ART, readMapTokens(document.documentElement))
  expect(context.filter).toBe("none")
  expect(pixel(canvas, 200 + 210, 300)).toEqual([51, 51, 51, 255])
  expect(pixel(canvas, 200 + 230, 300)[3]).toBe(0)
  expect(pixel(canvas, 300, 300)).toEqual([217, 180, 149, 255])
})

test("a box blur spreads a column over its width and keeps the sum", () => {
  const alpha = new Float32Array(9)
  alpha[4] = 1
  const blurred = boxBlurAlpha(alpha, 9, 1, 3, 1, 1)
  expect([...blurred].map((value) => Math.round(value * 1000) / 1000)).toEqual([0, 0, 0, 0.333, 0.333, 0.333, 0, 0, 0])
})
```

At 10 px outside the square the box of 40 px covers 10 of its 40 px, a quarter; times the strength 20 the alpha clamps to 1. At 30 px outside the box no longer reaches the square.

- [ ] **Step 3: Write the failing test `tests/map/features.browser.test.ts`**

```ts
import { Schema } from "effect"
import OlMap from "ol/Map"
import View from "ol/View"
import type VectorLayer from "ol/layer/Vector"
import { Projection } from "ol/proj"
import type Cluster from "ol/source/Cluster"
import { afterEach, expect, test } from "vitest"
import { FeatureId, PinSymbol, UiSymbol } from "../../src/data/schema.ts"
import { CLUSTER_DISTANCE, PIN_OVERLAY, clusterExtent, clusterMembers, createFeatureLayer, refreshLayerTokens, setLayerFilters, setLayerSelection } from "../../src/map/features.ts"
import type { PinArt } from "../../src/map/pin-symbols.ts"
import type { Filters } from "../../src/state/preferences.ts"
import "../../src/index.css"
import { feature } from "../builders.ts"

const FEATURES = [
  feature("a", "RoadSign", 0, 0),
  feature("b", "RoadSign", 30, 0),
  feature("c", "Whetstone", 100, 100),
  feature("d", "RoadSign", 102, 100),
  feature("e", "Rift", -100, 100),
  feature("f", "Entrance", -100, -100, { expansion: "hearts-of-stone" }),
]
const ring = (id: string) => Schema.decodeUnknownSync(PinSymbol)({ id, frame: 0, viewBox: [-100, -100, 200, 200], layers: [
  { _tag: "Fill", d: "M-100 -100L100 -100L100 100L-100 100L-100 -100ZM40 -40L-40 -40L-40 40L40 40L40 -40Z", paint: { colour: "#ff9900", role: "quest" } },
] })
const GLOW = Schema.decodeUnknownSync(UiSymbol)({ name: "pinGlow", viewBox: [-310, -300, 620, 600], layers: [
  { _tag: "Fill", d: "M-310 -300L310 -300L310 300L-310 300L-310 -300Z", paint: { colour: "#123456" } },
] })
// Entrance has no symbol here: it is drawn as a badge of one
const ART: PinArt = { symbols: new Map(["RoadSign", "Whetstone", "Rift"].map((id) => [id, ring(id)])), images: new Map(), glow: GLOW }
const DEFAULT: Filters = { hiddenCategories: ["hidden"], hiddenExpansions: [] }

const mounted: Array<{ map: OlMap; target: HTMLElement }> = []
afterEach(() => {
  for (const { map, target } of mounted.splice(0)) {
    map.setTarget(undefined)
    target.remove()
  }
  document.documentElement.style.removeProperty("--w3-accent")
})
const settled = (map: OlMap): Promise<void> => new Promise((resolve) => map.once("rendercomplete", () => resolve()))
const mount = async (filters: Filters = DEFAULT) => {
  const target = document.createElement("div")
  target.style.cssText = "width:400px;height:400px;position:absolute;left:0;top:0"
  document.body.append(target)
  const layer = createFeatureLayer(FEATURES, filters, ART)
  const view = new View({ projection: new Projection({ code: "atlas:test", units: "m", extent: [-256, -256, 256, 256] }), center: [0, 0], resolution: 1 })
  const map = new OlMap({ target, view, controls: [], layers: [layer] })
  mounted.push({ map, target })
  await settled(map)
  const redraw = async (change: () => void): Promise<void> => {
    change()
    await settled(map)
  }
  /** The colour, with alpha, drawn `right` CSS pixels to the right of a world position. */
  const colourAt = (x: number, y: number, right: number): Array<number> => {
    const canvas = target.querySelector("canvas")!
    const ratio = canvas.width / 400
    const [px, py] = map.getPixelFromCoordinate([x, y])
    return [...canvas.getContext("2d")!.getImageData(Math.round((px! + right) * ratio), Math.round(py! * ratio), 1, 1).data]
  }
  return { layer, redraw, colourAt }
}
/** The clusters as strings of their members' tags, such as "ab". */
const groups = (layer: VectorLayer<Cluster>): Array<string> =>
  layer
    .getSource()!
    .getFeatures()
    .map((cluster) =>
      clusterMembers(cluster)
        .map((id) => id.split("/").at(-1))
        .join(""),
    )
    .sort()
const ORANGE = [255, 153, 0, 255]
const BADGE = [0, 0, 0, 191]

test("filters are applied before clustering", async () => {
  const { layer, redraw } = await mount()
  expect(groups(layer)).toEqual(["ab", "cd", "f"])
  await redraw(() => setLayerFilters(layer, { hiddenCategories: ["hidden", "general"], hiddenExpansions: [] }))
  expect(groups(layer)).toEqual(["c", "f"])
  await redraw(() => setLayerFilters(layer, { hiddenCategories: ["hidden"], hiddenExpansions: ["hearts-of-stone"] }))
  expect(groups(layer)).toEqual(["ab", "cd"])
  await redraw(() => setLayerFilters(layer, { hiddenCategories: [], hiddenExpansions: [] }))
  expect(groups(layer)).toEqual(["ab", "cd", "e", "f"])
})

test("a pin is its symbol at the map scale; a cluster of one type shows that symbol, a mixed cluster the badge", async () => {
  const { layer, redraw, colourAt } = await mount({ hiddenCategories: ["hidden", "buffs"], hiddenExpansions: [] })
  expect(groups(layer)).toEqual(["ab", "d", "f"])
  // the ring spans 40 to 100 twips from the centre: 3.97 to 9.92 CSS px at 1.984
  expect([colourAt(102, 100, 0), colourAt(102, 100, 7)]).toEqual([[0, 0, 0, 0], ORANGE])
  expect(colourAt(15, 0, 7)).toEqual(ORANGE)
  await redraw(() => setLayerFilters(layer, DEFAULT))
  expect(colourAt(101, 100, 10)).toEqual(BADGE)
})

test("a pin type without a symbol is a badge of one", async () => {
  const { colourAt } = await mount()
  expect(colourAt(-100, -100, 10)).toEqual(BADGE)
})

test("the selected feature stays drawn when its category is hidden, over the game's glow", async () => {
  const { layer, redraw, colourAt } = await mount()
  expect(colourAt(-100, 100, 7)).toEqual([0, 0, 0, 0])
  await redraw(() => setLayerSelection(layer, Schema.decodeSync(FeatureId)("fixture-land/Rift/e")))
  expect(groups(layer)).toEqual(["ab", "cd", "e", "f"])
  expect([colourAt(-100, 100, 7), colourAt(-100, 100, 0)]).toEqual([ORANGE, [18, 52, 86, 255]])
  await redraw(() => setLayerSelection(layer, undefined))
  expect(groups(layer)).toEqual(["ab", "cd", "f"])
})

test("after a token change the layer redraws with the new colour", async () => {
  const { layer, redraw, colourAt } = await mount({ hiddenCategories: ["hidden", "buffs"], hiddenExpansions: [] })
  document.documentElement.style.setProperty("--w3-accent", "#00ff00")
  await redraw(() => refreshLayerTokens(layer))
  expect(colourAt(102, 100, 7)).toEqual([0, 255, 0, 255])
})

test("the layer is marked as the pin overlay and a cluster knows its members and their extent", async () => {
  const { layer } = await mount()
  expect([layer.get("overlay"), PIN_OVERLAY, CLUSTER_DISTANCE]).toEqual(["pins", "pins", 40])
  const pair = layer
    .getSource()!
    .getFeatures()
    .find((cluster) => clusterMembers(cluster).some((id) => id.endsWith("/a")))
  expect(clusterMembers(pair!)).toEqual(["fixture-land/RoadSign/a", "fixture-land/RoadSign/b"])
  expect(clusterExtent(pair!)).toEqual([0, 0, 30, 0])
})
```

`[0, 0, 0, 0]` is a transparent canvas pixel. The ring is sampled 7 CSS px from a centre, inside its band; the badge 10 px from its centre, inside the 15 px disc and clear of the count's digits. `#000000` at 0.749 reads back as alpha 191. The glow is a synthetic square in `#123456`, seen through the ring's hole.

- [ ] **Step 4: Run the tests to verify they fail**

Run: `pnpm test tests/map/filters.test.ts tests/map/pin-symbols.browser.test.ts tests/map/features.browser.test.ts`
Expected: FAIL, cannot find `../../src/map/filters.ts`, `../../src/map/pin-symbols.ts` and `../../src/map/features.ts`.

- [ ] **Step 5: Write `src/map/tokens.ts`, `src/map/pin-symbols.ts`, `src/map/symbols.ts`, `src/map/filters.ts`, `src/map/features.ts` and `src/map/pin-art.ts`, and the atom**

Add `pinSymbols` and `pinSymbolsAtom` to `src/data/atlas-data.ts`, and the pin boxes to `src/routes/Design.tsx`. In `tests/routes/region.browser.test.tsx`, Task 1's `DYING` service gains `pinSymbols: Effect.die("boom")`, because `AtlasData.of` takes every member of the service. `tests/data/atlas-data.browser.test.tsx` gains one test: an entry without `pinSymbols` resolves to `undefined` with no request; one with it requests `<base>data/pin-symbols.<hash>.json` once. The list of names in `tests/ui/design-page.browser.test.tsx` gains `pins/badge/rest`, `pins/cluster-one-type/rest` and `pins/label/rest`, and one more check: under the fixture app the `pins/badge/rest` box holds a canvas whose centre pixel is `[0, 0, 0, 191]`. The words "Novigrad" and the count come through `t(…)`: the label is `t("design.sampleLabel")`, a new catalog key.

- [ ] **Step 6: Run the tests to verify they pass**

Run: `pnpm test tests/map tests/data`
Expected: 4 tests in `filters.test.ts`, 5 in `pin-symbols.browser.test.ts`, 6 in `features.browser.test.ts`, and the data tests, pass.

- [ ] **Step 7: Run the checks and commit**

Run: `pnpm check`
Expected: passes.

```bash
git add src/map/tokens.ts src/map/pin-symbols.ts src/map/symbols.ts src/map/filters.ts src/map/features.ts src/map/pin-art.ts src/data/atlas-data.ts src/routes/Design.tsx src/i18n/locales/en/ui.json src/i18n/resources.d.ts tests/map tests/data/atlas-data.browser.test.tsx tests/ui/design-page.browser.test.tsx tests/routes/region.browser.test.tsx
git commit -m "feat: draw the game's pin symbols, filtered, then clustered"
```

---

### Task 10: Clicks, taps, hover and keys on the map

This task is plain OpenLayers and DOM code with no React in it, so that every rule of selection and of the hover preview is tested against a real map with real pointer events. Task 11 and Task 13 connect it to the URL and to the components.

Prototype: the test below ran three times in a row on 2026-12-08 against a throwaway implementation of this interface. What it established:

- `map.on("singleclick")` fires about 250 ms after the click, because OpenLayers waits to rule out a double click. A test therefore polls for the effect of a click, and leaves 300 ms between two clicks so that they are not taken for a double click.
- `MapBrowserEvent.originalEvent` is a `PointerEvent`; its `pointerType` tells a touch from a mouse. A synthetic touch tap is a `pointerdown` dispatched on `map.getViewport()` followed by a `pointerup` dispatched on `document`, both with `pointerType: "touch"`.
- `view.fit(extent, { duration: 0 })` still reports `getAnimating()` as true inside the change event, so the test for reduced motion counts the `change:resolution` events instead: exactly one, carrying the final value.
- `cdp().send("Emulation.setEmulatedMedia", …)` from `vitest/browser` switches `prefers-reduced-motion`; its types need the line `/// <reference types="@vitest/browser-playwright" />` at the top of the test file. The setting outlives the test, so `afterEach` resets it.
- `userEvent.hover(element, { position })` moves the real pointer, and hovering another element fires `pointerleave` on the map's viewport.
- A dialog opened from a `keydown` of Enter was closed again by the same key press, through the button that took focus, until the handler called `preventDefault()`.

**Files:**
- Create: `src/map/motion.ts`, `src/map/selection.ts`
- Test: `tests/map/selection.browser.test.ts`

**Interfaces:**
- Consumes: `PIN_OVERLAY`, `clusterMembers`, `clusterExtent`, `createFeatureLayer` from Task 9; `FeatureId`, `FloorId` from `src/data/schema.ts`.
- Produces, from `src/map/motion.ts`:

  ```ts
  export const MOVE_DURATION_MS = 250
  export function prefersReducedMotion(): boolean
  export function moveTo(view: View, centre: readonly [number, number]): void
  export function fitTo(view: View, extent: Extent, padding: number): void
  ```

  - `prefersReducedMotion`: `matchMedia("(prefers-reduced-motion: reduce)").matches`, read at each call.
  - `moveTo`: `view.setCenter` under reduced motion, else `view.animate({ center, duration: MOVE_DURATION_MS })`.
  - `fitTo`: `view.fit(extent, { padding: [padding, padding, padding, padding], duration })` with duration 0 under reduced motion, else `MOVE_DURATION_MS`.
  - These two are the only places in the app that move the camera with an animation.

- Produces, from `src/map/selection.ts`:

  ```ts
  export const FOOTPRINT_OVERLAY = "footprints"
  export const HOVER_DELAY_MS = 350
  export const CLUSTER_FIT_PADDING = 80
  export const HIT_TOLERANCE = 4
  export interface PreviewTarget {
    readonly floor: FloorId
    readonly clientX: number
    readonly clientY: number
    readonly pinned: boolean
  }
  export interface MapHandlers {
    readonly floorOf: (feature: FeatureId) => FloorId | undefined
    readonly onSelect: (feature: FeatureId | undefined) => void
    readonly onOpen: (floor: FloorId, feature: FeatureId | undefined) => void
    readonly onPreview: (preview: PreviewTarget | undefined) => void
    readonly onEnter: () => void
  }
  export function attachMapInteractions(map: OlMap, handlers: MapHandlers): () => void
  ```

  The function looks layers up when an event arrives, by their `overlay` property: `PIN_OVERLAY` for pins and `FOOTPRINT_OVERLAY` for footprints. So it works whichever layer is added first and whether or not a region has interiors. A footprint feature has a `FloorId` as its ID and its floor's lowest height in the property `minZ`; Task 13 creates them. The returned function removes every listener and cancels a pending preview.

  The pin under a pixel is the first feature there on the pin layer, with `hitTolerance: HIT_TOLERANCE`. The floor under a pixel is, of the footprint features there, the one with the lowest `minZ`, and of equal ones the one with the smaller ID.

  On `singleclick`:

  | Under the pointer | Mouse or pen | Touch |
  |---|---|---|
  | a cluster of several pins | `fitTo` the members' extent with `CLUSTER_FIT_PADDING`; nothing is selected | the same |
  | one pin for which `floorOf(id)` gives a floor | `onOpen(floor, id)` and nothing else | `onSelect(id)` |
  | one pin without a floor | `onSelect(id)` | `onSelect(id)` |
  | no pin, a footprint | `onOpen(floor, undefined)` | `onPreview({ floor, clientX, clientY, pinned: true })` |
  | neither | `onSelect(undefined)` | the same |

  Every click first cancels a pending preview and hides a shown one. A click on an entrance reports the feature and the floor in one call, so that the page can put both in the URL with one navigation; two navigations in a row could each start from the same old URL.

  On `pointermove`, for a pointer that is not touch and not dragging: the hover target is the floor that `floorOf` gives for the single pin under the pointer, or, when no pin is under it, the floor under it. When the target differs from the previous one, a pending preview is cancelled and a shown one hidden with `onPreview(undefined)`; then, for a target, a timer of `HOVER_DELAY_MS` starts, and when it ends `onPreview({ floor, clientX, clientY, pinned: false })` is called with the pointer's last client position. A pinned preview is not replaced by hovering.

  A pending preview is cancelled and a shown one hidden by: `pointerleave` on the map's viewport, unless the preview is pinned; the map's `movestart`; any click; and the Escape key anywhere in the document. `onPreview(undefined)` is called only when a preview was shown.

  A `keydown` of Enter whose target is the map's target element itself calls `event.preventDefault()` and then `onEnter`. Enter on a control inside the map does neither. The `preventDefault` is needed: a dialog opened by `onEnter` moves focus to its first button before the key press is over, and without it the same key press activates that button and closes the dialog again.

- [ ] **Step 1: Write the failing test `tests/map/selection.browser.test.ts`**

```ts
/// <reference types="@vitest/browser-playwright" />
import { Schema } from "effect"
import OlFeature from "ol/Feature"
import OlMap from "ol/Map"
import View from "ol/View"
import Polygon from "ol/geom/Polygon"
import VectorLayer from "ol/layer/Vector"
import { Projection } from "ol/proj"
import VectorSource from "ol/source/Vector"
import { Fill, Style } from "ol/style"
import { afterEach, expect, test } from "vitest"
import { cdp, userEvent } from "vitest/browser"
import { FloorId } from "../../src/data/schema.ts"
import { clusterMembers, createFeatureLayer } from "../../src/map/features.ts"
import { MOVE_DURATION_MS, moveTo } from "../../src/map/motion.ts"
import { CLUSTER_FIT_PADDING, FOOTPRINT_OVERLAY, HOVER_DELAY_MS, attachMapInteractions } from "../../src/map/selection.ts"
import { feature } from "../builders.ts"

const FEATURES = [feature("a", "RoadSign", 0, 0), feature("b", "Harbor", 30, 0), feature("door", "Entrance", -100, -100), feature("sign", "RoadSign", 100, 100)]
const DOOR = "fixture-land/Entrance/door"
const SIGN = "fixture-land/RoadSign/sign"
const CAVE = Schema.decodeSync(FloorId)("cave.t")
const olFootprint = (id: string, minX: number, minY: number, maxX: number, maxY: number, minZ: number): OlFeature<Polygon> => {
  const ring = [
    [minX, minY],
    [maxX, minY],
    [maxX, maxY],
    [minX, maxY],
    [minX, minY],
  ]
  const footprint = new OlFeature({ geometry: new Polygon([ring]) })
  footprint.setId(id)
  footprint.set("minZ", minZ)
  return footprint
}
const wait = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms))

const mounted: Array<() => void> = []
afterEach(async () => {
  for (const undo of mounted.splice(0)) undo()
  await cdp().send("Emulation.setEmulatedMedia", { features: [] })
})
const mount = async () => {
  const target = document.createElement("div")
  target.style.cssText = "width:400px;height:400px;position:absolute;left:0;top:0"
  target.tabIndex = 0
  const outside = document.createElement("button")
  outside.style.cssText = "position:absolute;left:450px;top:10px;width:40px;height:40px"
  document.body.append(target, outside)
  const pins = createFeatureLayer(FEATURES, { hiddenCategories: [], hiddenExpansions: [] }, undefined)
  const footprints = new VectorLayer({
    properties: { overlay: FOOTPRINT_OVERLAY },
    source: new VectorSource({
      features: [olFootprint("cave.t", -200, 50, -150, 100, -5), olFootprint("house.2", -60, -160, -20, -120, 23), olFootprint("house.1", -60, -160, -20, -120, 20)],
    }),
    style: new Style({ fill: new Fill({ color: "rgba(0,0,0,0.01)" }) }),
  })
  const view = new View({
    projection: new Projection({ code: "atlas:test", units: "m", extent: [-256, -256, 256, 256] }),
    center: [0, 0],
    resolution: 1,
    minResolution: 0.0625,
    maxResolution: 4,
  })
  const map = new OlMap({ target, view, controls: [], layers: [footprints, pins] })
  await new Promise<void>((resolve) => map.once("rendercomplete", () => resolve()))
  const log: Array<string> = []
  const detach = attachMapInteractions(map, {
    floorOf: (id) => (id === DOOR ? CAVE : undefined),
    onSelect: (id) => log.push(`select:${id ?? "none"}`),
    onOpen: (floor, feature) => log.push(`open:${floor}:${feature ?? "none"}`),
    onPreview: (preview) => log.push(preview === undefined ? "preview:none" : `preview:${preview.floor}:${preview.pinned ? "pinned" : "hover"}`),
    onEnter: () => log.push("enter"),
  })
  mounted.push(() => {
    detach()
    map.setTarget(undefined)
    target.remove()
    outside.remove()
  })
  /** The click or hover position, inside the map element, of a world position. */
  const at = (x: number, y: number) => {
    const [px, py] = map.getPixelFromCoordinate([x, y])
    return { position: { x: Math.round(px!), y: Math.round(py!) } }
  }
  const tap = (x: number, y: number): void => {
    const { position } = at(x, y)
    const init = { bubbles: true, cancelable: true, clientX: position.x, clientY: position.y, pointerId: 7, pointerType: "touch", isPrimary: true, button: 0 }
    map.getViewport().dispatchEvent(new PointerEvent("pointerdown", init))
    document.dispatchEvent(new PointerEvent("pointerup", init))
  }
  const groups = (): Array<string> =>
    pins
      .getSource()!
      .getFeatures()
      .map((cluster) =>
        clusterMembers(cluster)
          .map((id) => id.split("/").at(-1))
          .join(""),
      )
      .sort()
  return { target, outside, view, log, at, tap, groups, detach }
}

test("a click on a pin selects it, and on an entrance with a floor opens the floor with the entrance", async () => {
  const { target, log, at } = await mount()
  await userEvent.click(target, at(100, 100))
  await expect.poll(() => log).toEqual([`select:${SIGN}`])
  await wait(300)
  await userEvent.click(target, at(-100, -100))
  await expect.poll(() => log).toEqual([`select:${SIGN}`, `open:cave.t:${DOOR}`])
})

test("a touch tap on an entrance selects it without opening anything", async () => {
  const { log, tap } = await mount()
  tap(-100, -100)
  await expect.poll(() => log).toEqual([`select:${DOOR}`])
  await wait(300)
  expect(log).toEqual([`select:${DOOR}`])
})

test("a click on a cluster zooms, animated, until its members separate, and selects nothing", async () => {
  const { target, view, log, at, groups } = await mount()
  expect(groups()).toEqual(["ab", "door", "sign"])
  const steps: Array<number | undefined> = []
  view.on("change:resolution", () => steps.push(view.getResolution()))
  await userEvent.click(target, at(15, 0))
  // the 30 m between the two pins must fill 400 - 2 x 80 pixels
  await expect.poll(() => view.getResolution()).toBe(30 / (400 - 2 * CLUSTER_FIT_PADDING))
  expect(view.getCenter()).toEqual([15, 0])
  expect(steps.length).toBeGreaterThan(1)
  await expect.poll(() => groups()).toContain("a")
  expect(log).toEqual([])
})

test("with reduced motion the zoom and a move are not animated", async () => {
  await cdp().send("Emulation.setEmulatedMedia", { features: [{ name: "prefers-reduced-motion", value: "reduce" }] })
  const { target, view, at } = await mount()
  const steps: Array<number | undefined> = []
  view.on("change:resolution", () => steps.push(view.getResolution()))
  await userEvent.click(target, at(15, 0))
  await expect.poll(() => view.getResolution()).toBe(0.125)
  expect(steps).toEqual([0.125])
  moveTo(view, [50, 50])
  expect([view.getCenter(), view.getAnimating()]).toEqual([[50, 50], false])
})

test("without reduced motion a move is animated and ends at the target", async () => {
  const { view } = await mount()
  moveTo(view, [50, 50])
  expect(view.getAnimating()).toBe(true)
  await expect.poll(() => view.getCenter()).toEqual([50, 50])
  expect(MOVE_DURATION_MS).toBe(250)
})

test("hovering a footprint shows its preview after the delay and not before", async () => {
  const { target, log, at } = await mount()
  await userEvent.hover(target, at(-175, 75))
  await wait(HOVER_DELAY_MS - 150)
  expect(log).toEqual([])
  await expect.poll(() => log).toEqual(["preview:cave.t:hover"])
  await userEvent.hover(target, at(-175, 150))
  await expect.poll(() => log).toEqual(["preview:cave.t:hover", "preview:none"])
})

test("the preview does not open when the pointer leaves the map within the delay", async () => {
  const { target, outside, log, at } = await mount()
  await userEvent.hover(target, at(-175, 75))
  await userEvent.hover(outside)
  await wait(HOVER_DELAY_MS + 150)
  expect(log).toEqual([])
})

test("the preview does not open when the map moves within the delay, and a move hides a shown one", async () => {
  const { target, view, log, at } = await mount()
  await userEvent.hover(target, at(-175, 75))
  view.setCenter([5, 5])
  await wait(HOVER_DELAY_MS + 150)
  expect(log).toEqual([])
  await userEvent.hover(target, at(-40, -140))
  await expect.poll(() => log).toEqual(["preview:house.1:hover"])
  view.setCenter([0, 0])
  await expect.poll(() => log).toEqual(["preview:house.1:hover", "preview:none"])
})

test("hovering an entrance previews its floor, and a pin without a floor previews nothing", async () => {
  const { target, log, at } = await mount()
  await userEvent.hover(target, at(-100, -100))
  await expect.poll(() => log).toEqual(["preview:cave.t:hover"])
  await userEvent.hover(target, at(100, 100))
  await wait(HOVER_DELAY_MS + 150)
  expect(log).toEqual(["preview:cave.t:hover", "preview:none"])
})

test("where footprints overlap the lowest floor is taken, and a click opens it", async () => {
  const { target, log, at } = await mount()
  await userEvent.click(target, at(-40, -140))
  await expect.poll(() => log).toContain("open:house.1:none")
  expect(log.filter((line) => line.startsWith("open:") || line.startsWith("select:"))).toEqual(["open:house.1:none"])
})

test("a touch tap on a footprint pins a preview, and Escape closes it", async () => {
  const { log, tap } = await mount()
  tap(-175, 75)
  await expect.poll(() => log).toEqual(["preview:cave.t:pinned"])
  await userEvent.keyboard("{Escape}")
  expect(log).toEqual(["preview:cave.t:pinned", "preview:none"])
})

test("a click on the empty map clears the selection", async () => {
  const { target, log, at } = await mount()
  await userEvent.click(target, at(150, -150))
  await expect.poll(() => log).toEqual(["select:none"])
})

test("Enter on the focused map is reported, and nothing is reported after detaching", async () => {
  const { target, log, at, detach } = await mount()
  const prevented: Array<boolean> = []
  target.addEventListener("keydown", (event) => prevented.push(event.defaultPrevented))
  target.focus()
  await userEvent.keyboard("{Enter}")
  expect(log).toEqual(["enter"])
  expect(prevented).toEqual([true])
  detach()
  await userEvent.keyboard("{Enter}")
  await userEvent.click(target, at(100, 100))
  await wait(400)
  expect(log).toEqual(["enter"])
  expect(prevented).toEqual([true, false])
})
```

The map element sits at the page's top left corner, so a position inside the element is also a client position; `tap` relies on that. With no pin art every pin is Task 9's badge, a disc 30 px across, so a pin is hit within 15 px of its centre plus `HIT_TOLERANCE`; every position the tests click is either a pin's centre or more than 40 px from every pin. In the test "where footprints overlap", the filter leaves out the hover preview that a real pointer may start on its way to the click.

- [ ] **Step 2: Run the test to verify it fails**

Run: `pnpm test tests/map/selection.browser.test.ts`
Expected: FAIL, cannot find `../../src/map/motion.ts`.

- [ ] **Step 3: Write `src/map/motion.ts` and `src/map/selection.ts`**

Keep the pending timer, the hovered target and the shown preview in variables inside `attachMapInteractions`. Read the pointer type and client position from `event.originalEvent` after an `instanceof PointerEvent` check; treat anything else as a mouse. Make each floor ID with `Schema.decodeUnknownSync(FloorId)` from the footprint feature's ID, and read `minZ` through a `typeof` check, not a cast.

- [ ] **Step 4: Run the test to verify it passes**

Run: `pnpm test tests/map/selection.browser.test.ts`
Expected: 13 tests pass. Run it three times: every wait in it is longer than the delay it waits for by at least 100 ms, and a failure in one run of three is a defect to fix, not to retry.

- [ ] **Step 5: Run the checks and commit**

Run: `pnpm test && pnpm run typecheck && pnpm run lint && pnpm run format:check`
Expected: all pass.

```bash
git add src/map/motion.ts src/map/selection.ts tests/map/selection.browser.test.ts
git commit -m "feat: select, zoom into clusters and preview floors on the map"
```

---

### Task 11: The filter panel, the pins on the region page, the selection in the URL and the last view

The look: [`docs/ui.md`](../../ui.md), sections 6.5 (the legend), 6.8 (the feature card), 9.1, 9.2 and 9.4 (the layout) and 12 (the filter list on phones).

Prototype, 2026-12-08, in a scratch project with the shadcn components of Task 1 and the throwaway layer code of Tasks 9 and 10:

- The filter panel test passed against a throwaway `MapFilters` with checkboxes, with a stand-in for `t`. The rows are now buttons with `aria-pressed` (section 6.5), the form the fidelity prototype's legend rows took; the test below is the same test with each checkbox query replaced by the row's button.
- A React page with an OpenLayers map, a `FeatureLayer` and a `MapInteractions` component in the form described below passed the click idiom of the region test: `clickMapUntil` with the camera centred on the pin, at 1280 × 800 and at 390 × 844.
- A stored preference is read synchronously: the first render of a component already sees the value in `localStorage`. The last view can therefore be restored during render, without an effect.
- `page.viewport(width, height)` from `vitest/browser` resizes the test frame, and Tailwind's responsive variants follow it (the prototype used `md:`; this plan's breakpoint is `lg:`, 64 rem, section 9.1). The default is 414 × 896.

Not prototyped: the wiring in `Region.tsx` itself, because Plan 03's code does not exist yet. The region test below was written from the interfaces.

**Files:**
- Create: `src/ui/MapFilters.tsx`, `src/ui/FeatureCard.tsx`, `src/map/FeatureLayer.tsx`, `src/map/MapInteractions.tsx`
- Modify: `src/state/url.ts`, `src/routes/Region.tsx`, `src/routes/Design.tsx`, `src/i18n/locales/en/ui.json`, `src/i18n/resources.d.ts`
- Modify, tests of Plan 03 and Task 1: `tests/state/url.test.ts`, `tests/routes/region.browser.test.tsx`, `tests/ui/design-page.browser.test.tsx`
- Modify, test helpers and a test of Task 10: `tests/browser.ts` (gains `wait`, Step 7), `tests/map/selection.browser.test.ts` (imports it instead of its own copy)
- Modify, a shared test module: `tests/open-app.ts` gains the legend locators the two test files of this task share: `row(name, number)`, `showing(visible, total)`, `SHOWN` and `HIDDEN`, exactly as the code blocks below define them (they read the catalog through `fill` and `en`). Both files import them from `../open-app.ts` and do not define their own copy, whatever the code blocks show.
- Test: `tests/ui/filters.browser.test.tsx`, `tests/routes/region-pins.browser.test.tsx`

**Interfaces:**
- Consumes: `featuresAtom`, `legendAtom`, `stringsAtom`, `entryAtom`, `regionAtom` and Plan 03's fix-wave hook `useDataAtom` from `src/data/atlas-data.ts`; `featureLabel`, `categoryName`, `textOf` from `src/data/names.ts`; `CATEGORIES`, `CategoryId` from Task 5; `filtersAtom`, `lastViewAtom`, `Filters` from Task 6; `countFeatures`, `FeatureCounts`, `createFeatureLayer`, `setLayerFilters`, `setLayerSelection`, `setLayerArt`, `setLayerLabels`, `pinArtAtom`, `PinArt`, `symbolSprite`, `LEGEND_SCALE` from Task 9; `GameSymbol` from Task 8; `attachMapInteractions`, `MapHandlers` from Task 10; `useMap`, `AtlasMap`, `LayerSwitch`, `useRegionParam`, `useRegionSearch`, `cameraOf`, `effectiveLayer` from Plan 03; `Button`, `Checkbox` from Task 1.
- Modifies `src/state/url.ts`: `SEARCH_FIELDS` gains `sel: FeatureId` and `floor: FloorId`, after `layer`, and `parseRegionSearch` gains one line for each: `sel: pick(SEARCH_FIELDS.sel, input["sel"])` and `floor: pick(SEARCH_FIELDS.floor, input["floor"])`. `RegionSearch` follows from the table; the type check fails until both lines exist.
- Produces, from `src/ui/MapFilters.tsx`:

  ```ts
  export function MapFilters(props: {
    readonly legend: LegendFile | undefined
    readonly strings: StringsFile | undefined
    readonly counts: FeatureCounts
    readonly art: PinArt | undefined
  }): React.ReactNode
  ```

  - It reads and writes `filtersAtom` with `useAtom`. The counts are a prop because they depend on the region's features, which the page has.
  - A paragraph with `filters.showing`, then the legend of section 6.5: one list in which the categories come first and the expansions after them (Plan 05 adds the quest types after those). Each group is a `<div role="group">` named by its first row, a header row `<p id>` with `filters.categories` or `filters.expansions` (`aria-labelledby`), followed by one row per entry of `CATEGORIES` or one for each of `base`, `hearts-of-stone` and `blood-and-wine`.
  - A row is a `<button type="button" aria-pressed={shown} aria-label={t("filters.option", { name, number })}>`; `shown` is true when the category or expansion is not in the hidden list. Inside it, in the places of section 6.5: the icon, the left and right arrows (Task 8's `legendArrowLeft` and `legendArrowRight`, `aria-hidden`; they do nothing in the atlas), the counter with `number`, and the label `<span data-part="label">` with `name`. A hidden row's label is `#bf1f1f` and its icon carries Task 8's `legendDisabled` over it (section 6.5). Keyboard focus shows `w3-sel-map` and the outline.
  - A category's icon is the symbol of the first pin type of the legend file in that category that has a symbol in `art`, drawn by `symbolSprite` at `LEGEND_SCALE` into a canvas `aria-hidden` in the 29.75 px box; with no such symbol the box is empty. An expansion row has no icon.
  - The list shows six rows at a time, the first row at the bottom (`flex-direction: column-reverse`, row 1 at section 9.2's place); rows above the six are reached by scrolling the list, by the up and down arrows of section 6.5 (Task 8's `mapLegendArrowUp` and `mapLegendArrowDown`, `<button>`s named `filters.scrollUp` and `filters.scrollDown` with `tabIndex={-1}`, shown only while there is something to scroll to), and by Tab, which scrolls the focused row into view. The reading and Tab order is the list's order: the first row first.
  - A category's `name` is `categoryName(id, strings, legend)`, the game's own word, and otherwise the catalog's `filters.category.<id>`. Each of the five catalog texts is read with its own literal `t(...)` call into an object keyed by `CategoryId`; the three expansion names likewise.
  - Unticking appends the ID to its hidden list, ticking removes it. The other list is passed on unchanged.
  - The interpolation value is called `number`, not `count`: i18next treats `count` as a request for a plural form.

- Produces, from `src/ui/FeatureCard.tsx`:

  ```ts
  export function FeatureCard(props: {
    readonly title: string
    readonly onOpen: (() => void) | undefined      // undefined: the feature has no floor plan
    readonly onClose: () => void
  }): React.ReactNode
  ```

  A `<section aria-label={t("feature.card")}>` with the title in an `<h3>`, a `Button` with `feature.open` when `onOpen` is given, and a `Button` with `feature.close`. The look is the game's tooltip of section 6.8: `frameMap` with the panel fill, the title band, the title 24.96 px `#ffffff` centred and upper case, Task 8's `tooltipDelimiter` under it, the buttons under it as the atlas's text buttons. The tracked tag of section 6.8 is Plan 05's.

- Produces, from `src/map/FeatureLayer.tsx`:

  ```ts
  export function FeatureLayer(props: {
    readonly features: ReadonlyArray<Feature>
    readonly filters: Filters
    readonly selected: FeatureId | undefined
    readonly art: PinArt | undefined
    readonly labels: ReadonlyMap<FeatureId, string>
  }): null
  ```

  `const [layer] = useState(() => createFeatureLayer(props.features, props.filters, props.art))`. One effect adds the layer to `useMap()` and its cleanup removes it; a second calls `setLayerFilters(layer, props.filters)`; a third calls `setLayerSelection(layer, props.selected)`; a fourth `setLayerArt(layer, props.art)`; a fifth `setLayerLabels(layer, props.labels)`. The layer keeps the features it was created with, so the caller gives the component a `key` that changes with them: the region ID.

- Produces, from `src/map/MapInteractions.tsx`: `export function MapInteractions(props: MapHandlers): null`. Each of the five handlers is wrapped with `useEffectEvent`, and one effect that depends on the map alone returns `attachMapInteractions(map, { floorOf: (feature) => floorOf(feature), onSelect: (feature) => onSelect(feature), onOpen: (floor, feature) => onOpen(floor, feature), … })`. The handlers given to OpenLayers are arrow functions made inside the effect, because an effect event may be called from an effect but not handed out of one. The listeners are attached once for each map and always call the latest props.

- Modifies `src/routes/Region.tsx`. The loaded page becomes:
  - It also reads `featuresAtom(id)`, `legendAtom`, `stringsAtom(locale)` and `pinArtAtom` through `useDataAtom`, `useAtomValue(filtersAtom)` and `useAtom(lastViewAtom(id))`. A features file, a legend or pin art that is loading or has failed counts as none; the map and the layer switch still work, and the pins are badges until the art arrives. Plan 03's region tests serve none of these files and must keep passing.
  - Layout, on Task 1's frame as built (two stage layers sharing `STAGE` in `Region.tsx`, each part a `PART` with `pointer-events-auto`, placed by section 9.2's numbers as written): the parts follow `docs/ui.md` section 6.12's Tab order. The parts that precede the map there go into the first stage layer, before the map in the DOM: the Filters button and the legend section, after the region box (Task 12 puts the search field between the two). The feature card goes into the second stage layer, after the map, with the layer switch as built. From 64 rem (`lg:`), the legend section `<section aria-label={t("filters.heading")}>` holding `<MapFilters>` sits over the map at the place of section 9.2, anchored to the bottom left (row 1 at x 60.05, y 856.6), and the card's bottom at y 974.22 with its left edge at x 642.27 (section 6.8). Below 64 rem, the column of section 9.4: before the map a `Button` labelled `filters.heading`, carrying `aria-expanded` and shown only there (`lg:hidden`), opens the legend section in the panel fill (section 12, filter list on phones); the section has the classes `hidden lg:block` until the button opens it; the card is full width less 10 px each side, under the map. Task 12 puts the search field at section 9.2's place, above the legend section in the reading order. `src/map/atlas-map.css` keeps Task 1's rules.
  - The pins' labels: `labels` is a map from the ID of each loaded feature with a name of its own (`textOf(strings, feature.nameStringId)` resolves) to that name. These are the signposts and harbours, the pins the game labels on its map (section 7.2).
  - Inside `<AtlasMap>`: `<FeatureLayer key={id} features={…} filters={filters} selected={search.sel} art={art} labels={labels} />` once the features are loaded, and `<MapInteractions floorOf={() => undefined} onSelect={(feature) => setSearch({ sel: feature }, { replace: true })} onOpen={() => {}} onPreview={() => {}} onEnter={() => {}} />`. Task 13 replaces the four placeholders.
  - The card is shown when `search.sel` is the ID of a loaded feature, with `featureLabel(feature, strings, legend)` as its title, `onOpen={undefined}` until Task 13, and `onClose={() => setSearch({ sel: undefined }, { replace: true })}`. A `sel` that names no loaded feature shows no card and stays in the URL.
  - The last view. `const restored = cameraOf(search) === undefined && search.layer === undefined ? lastView : undefined`: the stored view counts only when the URL names neither a view nor a layer, so a link always shows what it says. The map gets `camera={cameraOf(search) ?? restored}` and `layer={effectiveLayer(manifest, search.layer ?? restored?.layer)}`. `onCameraChange` writes the camera to the URL as before, together with `restored.layer` when there is one, in the same `setSearch` call; and it stores the camera through the atom's setter, with `layer` added only when a layer is in effect: `layer === undefined ? camera : { ...camera, layer }`. A layer switch stores the new layer too when the URL holds a camera.
- Catalog keys added: `filters.heading` "Filters", `filters.categories` "Categories", `filters.expansions` "Expansions", `filters.option` "{{name}} ({{number}})", `filters.showing` "{{visible}} of {{total}} shown", `filters.category.general` "General", `filters.category.exploration` "Exploration", `filters.category.buffs` "Buffs", `filters.category.other` "Other", `filters.category.hidden` "Not on the game's map", `filters.expansion.base` "Base game", `filters.expansion.heartsOfStone` "Hearts of Stone", `filters.expansion.bloodAndWine` "Blood and Wine", `feature.card` "Selected place", `feature.open` "Open floor plan", `feature.close` "Close", `filters.scrollUp` "Earlier rows", `filters.scrollDown` "Later rows".
- Modifies `src/routes/Design.tsx`: the `legend` group gets the boxes `legend/row/shown`, `legend/row/hidden`, `legend/row/focus` and `legend/arrows/rest` (a list of eight rows, scrolled to show the arrows), and the `card` group `card/feature/rest`, each with fixture names and counts from the catalog. `tests/ui/design-page.browser.test.tsx`'s list of names gains them. A `…/focus` box holds its focus the way Task 1's boxes do: a descendant variant on the box, such as `[&_button]:w3-focus-held` (the utility `w3-focus-held` of `src/index.css`), never an `!` modifier.

- [ ] **Step 1: Add the catalog keys**

Add the eighteen keys to `src/i18n/locales/en/ui.json`.

Run: `pnpm run i18n:types`
Expected: exits 0; of the two generated files only `src/i18n/resources.d.ts` is expected to change.

- [ ] **Step 2: Write the failing test `tests/ui/filters.browser.test.tsx`**

```tsx
import { RegistryContext, useAtomValue } from "@effect/atom-react"
import { Schema } from "effect"
import { AtomRegistry } from "effect/reactivity"
import { Suspense } from "react"
import { beforeEach, expect, test } from "vitest"
import { page } from "vitest/browser"
import { render } from "vitest-browser-react"
import "../../src/index.css"
import "../../src/i18n/i18n.ts"
import { LegendFile, StringsFile } from "../../src/data/schema.ts"
import en from "../../src/i18n/locales/en/ui.json" with { type: "json" }
import { countFeatures } from "../../src/map/filters.ts"
import { filtersAtom } from "../../src/state/preferences.ts"
import { MapFilters } from "../../src/ui/MapFilters.tsx"
import { fill } from "../browser.ts"
import { feature } from "../builders.ts"

const FEATURES = [
  feature("a", "RoadSign"),
  feature("b", "Harbor"),
  feature("c", "Whetstone"),
  feature("d", "RoadSign"),
  feature("e", "Rift"),
  feature("f", "Entrance", 0, 0, { expansion: "hearts-of-stone" }),
]
// the legend names three categories; the strings hold two of those names
const LEGEND = Schema.decodeSync(LegendFile)({
  pinTypes: [],
  categories: [{ id: "general", nameStringId: "9000210" }, { id: "exploration", nameStringId: "77" }, { id: "buffs", nameStringId: "9000212" }, { id: "other" }, { id: "hidden" }],
})
const STRINGS = Schema.decodeSync(StringsFile)({ locale: "en", strings: { "9000210": "Common places", "9000212": "Workshops" } })

function Harness({ named }: { named: boolean }) {
  const filters = useAtomValue(filtersAtom)
  return <MapFilters legend={named ? LEGEND : undefined} strings={named ? STRINGS : undefined} counts={countFeatures(FEATURES, filters)} art={undefined} />
}
const mount = (named = true) =>
  render(
    <Suspense fallback={null}>
      <RegistryContext.Provider value={AtomRegistry.make()}>
        <Harness named={named} />
      </RegistryContext.Provider>
    </Suspense>,
  )
const row = (name: string, number: number) => page.getByRole("button", { name: fill(en.filters.option, { name, number }) })
const SHOWN = ["aria-pressed", "true"] as const
const HIDDEN = ["aria-pressed", "false"] as const
const showing = (visible: number, total: number) => page.getByText(fill(en.filters.showing, { visible, total }))
const stored = (): unknown => JSON.parse(localStorage.getItem("atlas.filters") ?? "null")

beforeEach(() => {
  localStorage.clear()
})

test("each category and expansion has a row with its name and count, and the hidden category starts hidden", async () => {
  await mount()
  await expect.element(showing(5, 6)).toBeVisible()
  await expect.element(page.getByRole("group", { name: en.filters.categories })).toBeVisible()
  await expect.element(page.getByRole("group", { name: en.filters.expansions })).toBeInTheDocument()
  // the game's name where the legend and the strings have one, the catalog's otherwise
  await expect.element(row("Common places", 3)).toHaveAttribute(...SHOWN)
  await expect.element(row(en.filters.category.exploration, 1)).toHaveAttribute(...SHOWN)
  await expect.element(row("Workshops", 1)).toHaveAttribute(...SHOWN)
  await expect.element(row(en.filters.category.other, 0)).toHaveAttribute(...SHOWN)
  await expect.element(row(en.filters.category.hidden, 1)).toHaveAttribute(...HIDDEN)
  await expect.element(row(en.filters.expansion.base, 4)).toHaveAttribute(...SHOWN)
  await expect.element(row(en.filters.expansion.heartsOfStone, 1)).toHaveAttribute(...SHOWN)
  await expect.element(row(en.filters.expansion.bloodAndWine, 0)).toHaveAttribute(...SHOWN)
  expect(document.querySelectorAll("button[aria-pressed]")).toHaveLength(8)
})

test("a hidden row's label is #bf1f1f, a shown one's is not (section 6.5)", async () => {
  await mount()
  const label = (name: string, number: number) => getComputedStyle(row(name, number).element().querySelector("[data-part=label]")!).color
  await expect.element(row(en.filters.category.hidden, 1)).toBeInTheDocument()
  expect(label(en.filters.category.hidden, 1)).toBe("rgb(191, 31, 31)")
  expect(label("Common places", 3)).not.toBe("rgb(191, 31, 31)")
})

test("hiding a category is stored and changes the summary and the expansion counts", async () => {
  await mount()
  await row("Common places", 3).click()
  await expect.element(row("Common places", 3)).toHaveAttribute(...HIDDEN)
  await expect.element(showing(2, 6)).toBeVisible()
  await expect.element(row(en.filters.expansion.base, 1)).toHaveAttribute(...SHOWN)
  expect(stored()).toEqual({ hiddenCategories: ["hidden", "general"], hiddenExpansions: [] })
  await row(en.filters.category.hidden, 1).click()
  await expect.element(showing(3, 6)).toBeVisible()
  await expect.element(row(en.filters.expansion.base, 2)).toHaveAttribute(...SHOWN)
  expect(stored()).toEqual({ hiddenCategories: ["general"], hiddenExpansions: [] })
})

test("hiding an expansion is stored and changes the category counts", async () => {
  await mount()
  await row(en.filters.expansion.heartsOfStone, 1).click()
  await expect.element(row(en.filters.expansion.heartsOfStone, 1)).toHaveAttribute(...HIDDEN)
  await expect.element(row(en.filters.category.exploration, 0)).toHaveAttribute(...SHOWN)
  await expect.element(showing(4, 6)).toBeVisible()
  expect(stored()).toEqual({ hiddenCategories: ["hidden"], hiddenExpansions: ["hearts-of-stone"] })
})

test("the choice survives a remount with a new registry", async () => {
  const first = await mount()
  await row("Workshops", 1).click()
  await expect.element(row("Workshops", 1)).toHaveAttribute(...HIDDEN)
  await first.unmount()
  await mount()
  await expect.element(row("Workshops", 1)).toHaveAttribute(...HIDDEN)
  await expect.element(showing(4, 6)).toBeVisible()
})

test("without the legend the catalog's names are used, and a click on the label toggles the row", async () => {
  await mount(false)
  await expect.element(row(en.filters.category.general, 3)).toHaveAttribute(...SHOWN)
  await page.getByText(en.filters.category.buffs, { exact: true }).click()
  await expect.element(row(en.filters.category.buffs, 1)).toHaveAttribute(...HIDDEN)
})

test("the panel was compiled by React Compiler", () => {
  expect(MapFilters.toString()).toContain("$[")
})
```

A row keeps its name while it is toggled: a category's count does not depend on the hidden categories, and an expansion's not on the hidden expansions. The expansions group is checked with `toBeInTheDocument`, because with six rows showing at a time its rows may lie below the list's fold.

- [ ] **Step 3: Run the test to verify it fails**

Run: `pnpm test --project browser tests/ui/filters.browser.test.tsx`
Expected: FAIL, cannot find `../../src/ui/MapFilters.tsx`.

- [ ] **Step 4: Write `src/ui/MapFilters.tsx`**

- [ ] **Step 5: Run the test to verify it passes**

Run: `pnpm test --project browser tests/ui/filters.browser.test.tsx`
Expected: 7 tests pass.

- [ ] **Step 6: Add the two search params, test first**

In `tests/state/url.test.ts` make the changes of this table and add the test under it.

| File, test | Change |
|---|---|
| `tests/state/url.test.ts`, the constant `EMPTY` | Gains `sel: undefined, floor: undefined` |
| `tests/state/url.test.ts`, "valid fields are kept and every key is always present" | The expected key list is `["floor", "layer", "res", "sel", "x", "y"]` |
| `tests/state/url.test.ts`, "a camera needs all three numbers" | The two object literals become `{ ...EMPTY, x: 1, y: 2, res: 3 }` and `{ ...EMPTY, x: 1, y: 2, layer: "outdoor" }`, because a `RegionSearch` now has six keys |

```ts
test("a selection and a floor are kept when they are strings", () => {
  expect(parseRegionSearch({ sel: "fixture-land/RoadSign/fixture_crossing", floor: "cave.t" })).toEqual({ ...EMPTY, sel: "fixture-land/RoadSign/fixture_crossing", floor: "cave.t" })
  expect(parseRegionSearch({ sel: 5, floor: ["cave.t"] })).toEqual(EMPTY)
  expect(parseRegionSearch({ x: 1, y: 2, res: 3, floor: "cave.t" })).toEqual({ ...EMPTY, x: 1, y: 2, res: 3, floor: "cave.t" })
})
```

Run: `pnpm test --project unit tests/state/url.test.ts`
Expected: FAIL: the key list lacks `floor` and `sel`.

Add the two entries to `SEARCH_FIELDS` and their two lines to `parseRegionSearch`.

Run: `pnpm test --project unit tests/state/url.test.ts`
Expected: 4 tests pass.

- [ ] **Step 7: Write the failing test `tests/routes/region-pins.browser.test.tsx`**

This is the second file that waits a set time; Task 10's `tests/map/selection.browser.test.ts` is the first. Move its `wait` into `tests/browser.ts`, below `quiet`, and import it there instead of the local copy:

```ts
/** Waits `ms` milliseconds: for a reaction that comes after a known delay. */
export const wait = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms))
```

```tsx
import { afterEach, beforeEach, expect, test, vi } from "vitest"
import { page } from "vitest/browser"
import "../../src/index.css"
import en from "../../src/i18n/locales/en/ui.json" with { type: "json" }
import { fill, layerOf, manifestOf, quiet, recordImages, serve, wait } from "../browser.ts"
import { featureJson as pin } from "../builders.ts"
import { openApp, restoreUrl, saveUrl } from "../open-app.ts"

// At 2 m per pixel a cluster spans 80 m. No two of these pins are within 80 m of each other on both axes, so none cluster.
const FEATURES = [
  pin("fixture_crossing", "RoadSign", 100, 50, { nameStringId: "9000001" }),
  pin("fixture_mill", "RoadSign", -100, 150),
  pin("old_quay", "Harbor", 200, 150),
  pin("Whetstone", "Whetstone", 150, -100, { expansion: "hearts-of-stone" }),
  pin("rift_1", "Rift", 0, -200),
  pin("fixture_cave_mouth", "Entrance", -108, -100),
]
const CROSSING = "fixture-land/RoadSign/fixture_crossing"
const MILL = "fixture-land/RoadSign/fixture_mill"
const FILES: Readonly<Record<string, unknown>> = {
  "/atlas.json": {
    schemaVersion: 1,
    gameBuild: "0.0.0.1",
    regions: [{ id: "fixture-land", manifest: "data/regions/fixture-land/manifest.aaaaaaaaaaaaaaaa.json", nameStringIds: ["9000000"] }],
    locales: [{ tag: "en", table: "en", strings: "data/strings/en.cccccccccccccccc.json" }],
    coverage: "data/coverage.dddddddddddddddd.json",
    legend: "data/legend.eeeeeeeeeeeeeeee.json",
  },
  "/data/regions/fixture-land/manifest.aaaaaaaaaaaaaaaa.json": manifestOf("fixture-land", [layerOf("regional"), layerOf("outdoor")]),
  "/data/regions/fixture-land/features.0000000000000000.json": { region: "fixture-land", features: FEATURES },
  "/data/legend.eeeeeeeeeeeeeeee.json": {
    pinTypes: [{ pinType: "Entrance", nameStringId: "9000200" }, { pinType: "Harbor" }, { pinType: "Rift" }, { pinType: "RoadSign", nameStringId: "9000201" }, { pinType: "Whetstone" }],
    categories: [{ id: "general", nameStringId: "9000210" }, { id: "exploration", nameStringId: "9000211" }, { id: "buffs", nameStringId: "9000212" }, { id: "other" }, { id: "hidden" }],
  },
  "/data/strings/en.cccccccccccccccc.json": {
    locale: "en",
    strings: { "9000000": "Fixture Land", "9000001": "Fixture Crossing", "9000200": "Entrance", "9000201": "Signpost", "9000210": "Common places", "9000211": "Exploration", "9000212": "Workshops" },
  },
}

beforeEach(async () => {
  saveUrl()
  localStorage.clear()
  await page.viewport(1280, 800)
  serve(FILES)
  recordImages()
})
afterEach(async () => {
  vi.restoreAllMocks()
  restoreUrl()
  await page.viewport(414, 896)
})
const open = async (url: string) => (await openApp(url)).screen
const map = () => page.getByRole("application", { name: en.map.label })
const sel = (): string | null => new URLSearchParams(location.search).get("sel")
const row = (name: string, number: number) => page.getByRole("button", { name: fill(en.filters.option, { name, number }) })
const SHOWN = ["aria-pressed", "true"] as const
const HIDDEN = ["aria-pressed", "false"] as const
const showing = (visible: number, total: number) => page.getByText(fill(en.filters.showing, { visible, total }))
const layerValue = () => page.getByRole("group", { name: en.map.layerSwitch }).getByRole("status")
const card = () => page.getByRole("region", { name: en.feature.card })
const storedView = (): unknown => JSON.parse(localStorage.getItem("atlas.view.fixture-land") ?? "null")
/** Clicks the middle of the map until `done` holds. The pins are drawn a frame after they arrive, and the map reports a click 250 ms after it happens. */
const clickMapUntil = async (done: () => boolean): Promise<void> => {
  for (let attempt = 0; attempt < 5 && !done(); attempt++) {
    await map().click()
    await wait(500)
  }
  expect(done()).toBe(true)
}

test("the filter panel shows the game's category names and the counts of the region's pins", async () => {
  await open("/fixture-land?x=100&y=50&res=2")
  await expect.element(page.getByRole("region", { name: en.filters.heading })).toBeVisible()
  await expect.element(showing(5, 6)).toBeVisible()
  await expect.element(row("Common places", 3)).toHaveAttribute(...SHOWN)
  await expect.element(row("Exploration", 1)).toHaveAttribute(...SHOWN)
  await expect.element(row("Workshops", 1)).toHaveAttribute(...SHOWN)
  await expect.element(row(en.filters.category.hidden, 1)).toHaveAttribute(...HIDDEN)
  await expect.element(row(en.filters.expansion.base, 4)).toHaveAttribute(...SHOWN)
  await expect.element(page.getByRole("button", { name: en.filters.heading })).not.toBeInTheDocument()
})

test("a click on a pin puts it in the URL without a new history entry and shows its card, and Close clears it", async () => {
  await open("/fixture-land?x=100&y=50&res=2")
  await expect.element(showing(5, 6)).toBeVisible()
  const entries = history.length
  await clickMapUntil(() => sel() === CROSSING)
  await expect.element(card().getByRole("heading", { level: 3, name: "Fixture Crossing" })).toBeVisible()
  await expect.element(card().getByRole("button", { name: en.feature.open })).not.toBeInTheDocument()
  expect(history.length).toBe(entries)
  expect(new URLSearchParams(location.search).get("x")).toBe("100")
  await card().getByRole("button", { name: en.feature.close }).click()
  await expect.poll(sel).toBeNull()
  await expect.element(card()).not.toBeInTheDocument()
})

test("a selection in the URL shows the card, with the type's name for a pin without a name of its own", async () => {
  await open(`/fixture-land?x=0&y=0&res=2&sel=${MILL}`)
  await expect.element(card().getByRole("heading", { level: 3, name: "Signpost" })).toBeVisible()
  expect(sel()).toBe(MILL)
})

test("a click on the empty map clears the selection", async () => {
  await open(`/fixture-land?x=0&y=0&res=2&sel=${MILL}`)
  await expect.element(card()).toBeVisible()
  await clickMapUntil(() => sel() === null)
  await expect.element(card()).not.toBeInTheDocument()
})

test("a pin of a hidden category cannot be clicked, and can again once the category is shown", async () => {
  await open("/fixture-land?x=100&y=50&res=2")
  await clickMapUntil(() => sel() === CROSSING)
  await card().getByRole("button", { name: en.feature.close }).click()
  await expect.poll(sel).toBeNull()
  await row("Common places", 3).click()
  await expect.element(showing(2, 6)).toBeVisible()
  await quiet()
  await map().click()
  await wait(500)
  expect(sel()).toBeNull()
  await row("Common places", 3).click()
  await clickMapUntil(() => sel() === CROSSING)
})

test("on a phone the filter panel is closed until the Filters button is pressed", async () => {
  await page.viewport(390, 844)
  await open("/fixture-land?x=100&y=50&res=2")
  const button = page.getByRole("button", { name: en.filters.heading })
  await expect.element(button).toHaveAttribute("aria-expanded", "false")
  await expect.element(page.getByRole("region", { name: en.filters.heading })).not.toBeInTheDocument()
  await expect.element(map()).toBeVisible()
  await button.click()
  await expect.element(button).toHaveAttribute("aria-expanded", "true")
  await expect.element(row("Common places", 3)).toHaveAttribute(...SHOWN)
  await clickMapUntil(() => sel() === CROSSING)
})

test("a move stores the view with its layer, and a later visit without a view returns to it", async () => {
  const first = await open("/fixture-land?x=100&y=50&res=4&layer=outdoor")
  await expect.poll(storedView).toEqual({ x: 100, y: 50, res: 4, layer: "outdoor" })
  await first.unmount()
  await open("/fixture-land")
  await expect.poll(() => location.search).toBe("?x=100&y=50&res=4&layer=outdoor")
  await expect.element(layerValue()).toHaveTextContent(en.map.layer.outdoor)
})

test("a link that names a view or a layer is not replaced by the stored view", async () => {
  localStorage.setItem("atlas.view.fixture-land", JSON.stringify({ x: 100, y: 50, res: 4, layer: "outdoor" }))
  const first = await open("/fixture-land?x=-50&y=20&res=8")
  await expect.element(layerValue()).toHaveTextContent(en.map.layer.regional)
  await expect.poll(storedView).toEqual({ x: -50, y: 20, res: 8, layer: "regional" })
  expect(location.search).toBe("?x=-50&y=20&res=8")
  await first.unmount()
  localStorage.setItem("atlas.view.fixture-land", JSON.stringify({ x: 100, y: 50, res: 4, layer: "outdoor" }))
  await open("/fixture-land?layer=regional")
  await expect.poll(() => location.search).toBe("?x=0&y=0&res=2&layer=regional")
})
```

Notes for the expectations:

- The camera in each URL is centred on the pin the test clicks, so the pin is in the middle of the map element whatever the layout is. `locator.click()` clicks the middle of an element.
- `sel` is read through `URLSearchParams` because the router percent-encodes the slashes of a feature ID.
- The stylesheet is imported because the app's own import of it is in `src/main.tsx`, which a test does not run; without it the `lg:` classes do nothing. At 1280 × 800 the page has the map screen's layout (from 64 rem), at 390 × 844 the phone's.
- The fixture serves no pin symbols, so every pin is Task 9's badge; a click in the middle of the map hits the pin the camera is centred on.
- In the last test the fitted view is `x=0&y=0&res=2`, as in Plan 03's region test: the layers limit the view to 2 m per pixel and finer is not allowed.

- [ ] **Step 8: Run the test to verify it fails**

Run: `pnpm test --project browser tests/routes/region-pins.browser.test.tsx`
Expected: FAIL: the first test finds no region named "Filters".

- [ ] **Step 9: Write `FeatureCard.tsx`, `FeatureLayer.tsx`, `MapInteractions.tsx`, the wiring in `Region.tsx` and the boxes in `Design.tsx`**

- [ ] **Step 10: Update Plan 03's region test**

| File, test | Change |
|---|---|
| `tests/routes/region.browser.test.tsx`, `beforeEach` | Gains `localStorage.clear()` as its first line. The page now stores the last view, and "without a view the fitted view is written to the URL" would otherwise open at the view an earlier test left |

No assertion of that file changes: the selection and the last view add nothing to a URL that has a view and no selection.

- [ ] **Step 11: Run the checks**

Run: `pnpm test --project browser tests/routes tests/ui`
Expected: 8 tests pass in `region-pins.browser.test.tsx`, 21 in `region.browser.test.tsx`, 7 in `filters.browser.test.tsx`, and the other files of `tests/ui` as before.

Run: `pnpm test && pnpm run typecheck && pnpm run lint && pnpm run format:check && pnpm run i18n:check`
Expected: all pass. `i18n:check` reports no unused key: each of the eighteen is read in a literal `t(...)` call.

- [ ] **Step 12: Commit**

```bash
git add src tests/browser.ts tests/map/selection.browser.test.ts tests/ui/filters.browser.test.tsx tests/ui/design-page.browser.test.tsx tests/routes tests/state/url.test.ts
git commit -m "feat: show filterable pins on the region page with the selection in the URL"
```

---

### Task 12: Search

Settings and measurements: [stack decisions](../../stack.md), section Search. The place names in the unit test are invented for the test; the expected results were produced by running these exact settings on this exact list.

Prototype, 2026-12-08:

- The component test below passed against a throwaway `SearchBox` over the real search functions, with a stand-in for `t`. A shadcn `Input` accepts `role="combobox"` and the ARIA attributes, and `locator.fill` drives its `onChange`.
- A page that changes the selection and moves the view in one handler was run against two forms of the map's camera effect. When the effect depended on the camera object, a new object with the old numbers arrived with the selection and, under reduced motion, put the map back where it had been. When it depended on the three numbers, the map ended on the chosen place with and without reduced motion. Plan 03 already made `AtlasMap.tsx` depend on the three numbers, so this task does not change it; the reduced-motion test below guards it.

The look: [`docs/ui.md`](../../ui.md), section 6.4 (the field and the result list) and 9.2 (its place: x 59.2, y 178, 329.2 × 50 px).

**Files:**
- Modify: `package.json`, `pnpm-lock.yaml`
- Create: `src/search/normalize.ts`, `src/search/index.ts`, `src/ui/SearchBox.tsx`
- Modify: `src/routes/Region.tsx`, `src/routes/Design.tsx`, `src/i18n/locales/en/ui.json`, `src/i18n/resources.d.ts`, `tests/routes/region-pins.browser.test.tsx`, `tests/ui/design-page.browser.test.tsx`
- Test: `tests/search/search.test.ts`, `tests/ui/search.browser.test.tsx`

**Interfaces:**
- Consumes: `featuresAtom(id)` and `stringsAtom(locale)` from Plan 03, read through `useDataAtom`; `textOf` from `src/data/names.ts`; `moveTo` from Task 10; `useRegionSearch` from Plan 03; `Input` from Task 1. The selection is set with `setSearch({ sel })`; there is no `select` function.
- Produces, from `src/search/normalize.ts`:

  ```ts
  export function fold(text: string): string
  export function tokenize(text: string): ReadonlyArray<string>
  ```

- Produces, from `src/search/index.ts`:

  ```ts
  export const SEARCH_RESULT_LIMIT = 10
  export interface SearchEntry {
    readonly id: string
    readonly text: string
    readonly kind: "feature" | "quest"
  }
  export interface SearchIndex {
    readonly size: number
  }
  export function buildIndex(entries: ReadonlyArray<SearchEntry>): SearchIndex
  export function search(index: SearchIndex, query: string): ReadonlyArray<SearchEntry>
  ```

  `search` returns at most `SEARCH_RESULT_LIMIT` entries, best first, and an empty list for a query with no tokens. Plan 05 adds quest titles as entries of kind `quest`.

- Produces, from `src/ui/SearchBox.tsx`:

  ```ts
  export function SearchBox(props: {
    readonly entries: ReadonlyArray<SearchEntry>
    readonly onChoose: (entry: SearchEntry) => void
  }): React.ReactNode
  ```

  - State: the query, the index of the active result, and whether the list is open. `const results = open ? search(buildIndex(props.entries), query) : []`, written as plain expressions in render; React Compiler rebuilds the index only when `entries` is a new array.
  - The field is the shadcn `Input` with `role="combobox"`, `aria-label` and `placeholder` from the catalog, `aria-autocomplete="list"`, `autoComplete="off"`, `aria-expanded` true while results are listed, `aria-controls` the list's ID from `useId()`, and `aria-activedescendant` the active option's ID while results are listed.
  - Typing sets the query, makes the first result active and opens the list.
  - The list is a `<ul role="listbox">` named `search.results`, rendered only while there are results, with one `<li role="option">` for each result carrying an ID, `aria-selected` and the entry's text. A click on an option chooses it.
  - Keys in the field: Down and Up move the active result and stop at the ends, and their default action is prevented; Enter chooses the active result, and does nothing without one; Escape empties the field and closes the list.
  - Choosing puts the entry's text in the field, closes the list and calls `onChoose`.
  - While the list is open, the query is not blank and there is no result, a `<p role="status">` shows `search.noResults`.
  - One effect listens for `keydown` on the document: `/` focuses the field and its default action is prevented, unless the event's target is an `input`, a `textarea` or editable content, or Ctrl, Meta or Alt is held.
  - The look of section 6.4: the field in `w3-frame-input` (Task 8's `frameInput`), 50 px high, `#ffffff` at 0.098 inside, 28 px text in `#cba084`, the placeholder at 0.4; keyboard focus shows `w3-sel-map`, pulsing, and the outline. The list uses the legend row's look: the row band, 22 px `#dfdede`, `w3-sel-map` on the active option.
- Modifies `src/routes/Design.tsx`: the `search` group gets `search/field/rest`, `search/field/focus`, `search/field/placeholder` and `search/list/active`. `tests/ui/design-page.browser.test.tsx`'s list of names gains them. A `…/focus` box holds its focus the way Task 1's boxes do: a descendant variant on the box, such as `[&_button]:w3-focus-held` (the utility `w3-focus-held` of `src/index.css`), never an `!` modifier.
- Modifies `src/routes/Region.tsx`:
  - `<SearchBox>` comes before the legend section in the reading order: it is a `PART` of the first stage layer in `Region.tsx` (Task 1 as built), after the region box and before the map. From 64 rem it is at section 9.2's place (x 59.2, y 178) and 329.2 px wide; below, it follows the region box at the head of the column of section 9.4.
  - Its entries are the loaded features whose own name resolves: `{ id: feature.id, text, kind: "feature" }` with `text = textOf(strings, feature.nameStringId)`. A pin that shows only the name of its type is not an entry; there would be hundreds of identical results.
  - The page keeps the map it gets from `AtlasMap`'s `onMapReady` in state: the page is not a child of `AtlasMap`, so it cannot call `useMap()`. Choosing an entry finds the feature with that ID, calls `setSearch({ sel: feature.id }, { replace: true })` and `moveTo(map.getView(), [feature.position.x, feature.position.y])`. The URL's view follows when the move ends, as for any move.
- Catalog keys added: `search.label` "Search places", `search.placeholder` "Search…", `search.noResults` "No places found", `search.results` "Search results".

The two functions of `normalize.ts`, exactly. They are the 20 lines the stack decisions say the atlas owns:

```ts
const SPECIAL: Readonly<Record<string, string>> = { ł: "l", ø: "o", đ: "d", ß: "ss", ı: "i", æ: "ae", œ: "oe", ð: "d", þ: "th", ґ: "г" }
const KEPT_MARKS = new Set(["゙", "゚"]) // Japanese voicing marks: ガ must not become カ
const CJK = /[\p{scx=Han}\p{scx=Hira}\p{scx=Kana}\p{scx=Hang}]/u

export function fold(text: string): string {
  return text
    .normalize("NFKD")
    .replace(/\p{M}/gu, (mark) => (KEPT_MARKS.has(mark) ? mark : ""))
    .toLowerCase()
    .replace(/[łøđßıæœðþґ]/g, (letter) => SPECIAL[letter] ?? letter)
}

export function tokenize(text: string): ReadonlyArray<string> {
  const tokens: Array<string> = []
  for (const word of text.normalize("NFKC").split(/[^\p{L}\p{N}\p{M}]+/u)) {
    if (word === "") continue
    if (CJK.test(word)) tokens.push(...word)
    else tokens.push(word)
  }
  return tokens
}
```

MiniSearch settings, exactly:

- Index: `fields: ["text"]`, `storeFields: ["text", "kind", "length"]`, `tokenize: (text) => [...tokenize(text)]`, `processTerm: (term) => fold(term) || null`. Each document also carries `length`, the length of its text.
- Query: `prefix: true`, `combineWith: "AND"`, `fuzzy: (term) => (term.length < 4 ? false : term.length < 6 ? 1 : 2)`, `weights: { fuzzy: 0.2, prefix: 0.6 }`, `boostDocument: (_id, _term, stored) => 1 + 4 / (4 + stored.length)`.

- [ ] **Step 1: Install MiniSearch**

Run: `pnpm add minisearch@7.2.0`
Expected: exits 0. If pnpm refuses the version as younger than a day, add exactly `minisearch@7.2.0` to `minimumReleaseAgeExclude` in `pnpm-workspace.yaml`, stage that file with the commit, and say so in the report. If pnpm prints `Packages awaiting approval: <package> skills`, the install has still succeeded; name the package in the report and leave the decision to the controller.

- [ ] **Step 2: Write the failing test `tests/search/search.test.ts`**

```ts
import { expect, test } from "vitest"
import { SEARCH_RESULT_LIMIT, type SearchEntry, buildIndex, search } from "../../src/search/index.ts"
import { fold, tokenize } from "../../src/search/normalize.ts"

const NAMES = [
  "Raven's Perch", "Lower Warren", "Upper Warren", "Miller's Ford", "Old Salt Harbour", "Gallows Crossroads",
  "Wolf Hill Lighthouse", "Hermit's Hollow", "Burnt Mill", "Drowned Chapel", "Stonecutters' Camp", "Widow's Grotto",
  "Heron Marsh", "Blackwater Ferry", "Thornfield Inn", "Abandoned Watchtower", "Harbour Notice Board", "Smugglers' Cache",
  "Whispering Barrow", "Northern Gate", "Southern Gate", "Bridge of the Three Sisters", "Ashen Grove", "Kingfisher Inn",
  "Raven's Ford", "Perch Street Market", "Salt Works", "Lighthouse Keeper's Hut", "Mill Pond", "Crossroads Shrine",
]
const entries: ReadonlyArray<SearchEntry> = NAMES.map((text, index) => ({ id: `fixture-land/RoadSign/n${index}`, text, kind: "feature" }))
const index = buildIndex(entries)
const texts = (query: string): ReadonlyArray<string> => search(index, query).map((entry) => entry.text)

test("fold removes marks, lower-cases and maps the letters NFKD leaves alone", () => {
  expect(fold("Żółw")).toBe("zolw")
  expect(fold("Straße")).toBe("strasse")
  expect(fold("ガード")).toBe("ガード".normalize("NFKD"))
  expect(fold("ﺍﻟﻌﺮﺑﻴﺔ")).toBe("العربية")
})

test("tokenize splits on punctuation and splits CJK words into characters", () => {
  expect(tokenize("Raven's Perch")).toEqual(["Raven", "s", "Perch"])
  expect(tokenize("古い砦")).toEqual(["古", "い", "砦"])
  expect(tokenize(" - ' ")).toEqual([])
})

test.each([
  ["a full name", "Wolf Hill Lighthouse", "Wolf Hill Lighthouse"],
  ["a half-typed name", "Gallows Cro", "Gallows Crossroads"],
  ["the wrong case", "oLD sALT hARBOUR", "Old Salt Harbour"],
  ["two adjacent letters swapped", "Drwoned Chapel", "Drowned Chapel"],
  ["one letter replaced", "Whispering Barriw", "Whispering Barrow"],
  ["the last word only", "Watchtower", "Abandoned Watchtower"],
  ["the words reversed", "Sisters Three the of Bridge", "Bridge of the Three Sisters"],
  ["an apostrophe left out", "ravens perch", "Raven's Perch"],
])("%s finds the place first", (_label, query, expected) => {
  expect(texts(query)[0]).toBe(expected)
})

test("a word shared by two places returns both", () => {
  expect(texts("perch")).toEqual(["Raven's Perch", "Perch Street Market"])
})

test("no tokens and no match both return nothing", () => {
  expect(texts("")).toEqual([])
  expect(texts("'-")).toEqual([])
  expect(texts("zzzz")).toEqual([])
})

test("results are capped and carry the entry", () => {
  const many = buildIndex(Array.from({ length: 40 }, (_, n): SearchEntry => ({ id: `r/Rift/${n}`, text: `Rift ${n}`, kind: "feature" })))
  const results = search(many, "rift")
  expect(results).toHaveLength(SEARCH_RESULT_LIMIT)
  expect(results[0]).toMatchObject({ kind: "feature" })
  expect(results[0]?.id.startsWith("r/Rift/")).toBe(true)
  expect(many.size).toBe(40)
})
```

- [ ] **Step 3: Run the test to verify it fails**

Run: `pnpm test --project unit tests/search/search.test.ts`
Expected: FAIL, cannot find `../../src/search/index.ts`.

- [ ] **Step 4: Write `src/search/normalize.ts` and `src/search/index.ts`**

`SearchIndex` wraps the MiniSearch instance; the instance itself is not exported. The values MiniSearch hands back are untyped: read `text`, `kind` and `length` through `typeof` checks, not casts.

- [ ] **Step 5: Run the test to verify it passes**

Run: `pnpm test --project unit tests/search/search.test.ts`
Expected: 13 tests pass: two, the eight rows of the table, and three.

- [ ] **Step 6: Add the catalog keys**

Add the four keys to `src/i18n/locales/en/ui.json`.

Run: `pnpm run i18n:types`
Expected: exits 0.

- [ ] **Step 7: Write the failing test `tests/ui/search.browser.test.tsx`**

```tsx
import { Suspense } from "react"
import { afterEach, expect, test } from "vitest"
import { page, userEvent } from "vitest/browser"
import { render } from "vitest-browser-react"
import "../../src/index.css"
import "../../src/i18n/i18n.ts"
import en from "../../src/i18n/locales/en/ui.json" with { type: "json" }
import type { SearchEntry } from "../../src/search/index.ts"
import { SearchBox } from "../../src/ui/SearchBox.tsx"

const ENTRIES: ReadonlyArray<SearchEntry> = [
  { id: "fixture-land/RoadSign/fixture_crossing", text: "Fixture Crossing", kind: "feature" },
  { id: "fixture-land/RoadSign/fixture_mill", text: "Fixture Mill", kind: "feature" },
  { id: "fixture-land/Harbor/old_quay", text: "Old Quay", kind: "feature" },
]
const chosen: Array<string> = []
afterEach(() => {
  chosen.length = 0
})
const mount = () =>
  render(
    <Suspense fallback={null}>
      <button>elsewhere</button>
      <SearchBox entries={ENTRIES} onChoose={(entry) => chosen.push(entry.id)} />
    </Suspense>,
  )
const field = () => page.getByRole("combobox", { name: en.search.label })
const options = (): Array<string | null> =>
  page
    .getByRole("option")
    .elements()
    .map((option) => option.textContent)
const option = (name: string) => page.getByRole("option", { name })

test("typing lists the matching places, best first, with the first one active", async () => {
  await mount()
  await expect.element(field()).toHaveAttribute("aria-expanded", "false")
  await expect.element(field()).toHaveAttribute("placeholder", en.search.placeholder)
  await field().fill("fixture")
  await expect.element(page.getByRole("listbox", { name: en.search.results })).toBeVisible()
  expect(options()).toEqual(["Fixture Mill", "Fixture Crossing"])
  await expect.element(option("Fixture Mill")).toHaveAttribute("aria-selected", "true")
  await expect.element(option("Fixture Crossing")).toHaveAttribute("aria-selected", "false")
  await expect.element(field()).toHaveAttribute("aria-expanded", "true")
  expect(field().element().getAttribute("aria-activedescendant")).toBe(option("Fixture Mill").element().id)
  expect(field().element().getAttribute("aria-controls")).toBe(page.getByRole("listbox").element().id)
})

test("Down and Up move through the results without leaving them, and Enter chooses", async () => {
  await mount()
  await field().fill("fixture")
  await userEvent.keyboard("{ArrowDown}")
  await expect.element(option("Fixture Crossing")).toHaveAttribute("aria-selected", "true")
  await userEvent.keyboard("{ArrowDown}")
  await expect.element(option("Fixture Crossing")).toHaveAttribute("aria-selected", "true")
  await userEvent.keyboard("{ArrowUp}{ArrowUp}")
  await expect.element(option("Fixture Mill")).toHaveAttribute("aria-selected", "true")
  await userEvent.keyboard("{ArrowDown}{Enter}")
  expect(chosen).toEqual(["fixture-land/RoadSign/fixture_crossing"])
  await expect.element(page.getByRole("listbox")).not.toBeInTheDocument()
  await expect.element(field()).toHaveValue("Fixture Crossing")
  await expect.element(field()).toHaveFocus()
})

test("a click on a result chooses it", async () => {
  await mount()
  await field().fill("quay")
  await option("Old Quay").click()
  expect(chosen).toEqual(["fixture-land/Harbor/old_quay"])
  await expect.element(page.getByRole("listbox")).not.toBeInTheDocument()
})

test("a misspelt and a half-typed name still find the place", async () => {
  await mount()
  await field().fill("crosing")
  await expect.element(option("Fixture Crossing")).toBeVisible()
  expect(options()).toEqual(["Fixture Crossing"])
  await field().fill("fixture cro")
  await expect.poll(options).toEqual(["Fixture Crossing"])
})

test("no match says so, Enter then chooses nothing, and Escape clears the field", async () => {
  await mount()
  await field().fill("zzzz")
  await expect.element(page.getByRole("status")).toHaveTextContent(en.search.noResults)
  await expect.element(page.getByRole("listbox")).not.toBeInTheDocument()
  await userEvent.keyboard("{Enter}")
  expect(chosen).toEqual([])
  await userEvent.keyboard("{Escape}")
  await expect.element(field()).toHaveValue("")
  await expect.element(page.getByRole("status")).not.toBeInTheDocument()
})

test("the slash key focuses the field from elsewhere and is an ordinary character inside it", async () => {
  await mount()
  await page.getByRole("button", { name: "elsewhere" }).click()
  await userEvent.keyboard("/")
  await expect.element(field()).toHaveFocus()
  await expect.element(field()).toHaveValue("")
  await userEvent.keyboard("a/b")
  await expect.element(field()).toHaveValue("a/b")
})

test("the field is the game's text input: 50 px high, 28 px text in #cba084 (section 6.4)", async () => {
  await mount()
  const style = getComputedStyle(field().element())
  expect([style.height, style.fontSize, style.color]).toEqual(["50px", "28px", "rgb(203, 160, 132)"])
})

test("the search box was compiled by React Compiler", () => {
  expect(SearchBox.toString()).toContain("$[")
})
```

"Fixture Mill" comes before "Fixture Crossing" for the query `fixture` because the settings favour the shorter name.

- [ ] **Step 8: Run the test to verify it fails**

Run: `pnpm test --project browser tests/ui/search.browser.test.tsx`
Expected: FAIL, cannot find `../../src/ui/SearchBox.tsx`.

- [ ] **Step 9: Write `src/ui/SearchBox.tsx`**

- [ ] **Step 10: Run the test to verify it passes**

Run: `pnpm test --project browser tests/ui/search.browser.test.tsx`
Expected: 8 tests pass.

- [ ] **Step 11: Add the failing region tests to `tests/routes/region-pins.browser.test.tsx`**

Make `/// <reference types="@vitest/browser-playwright" />` the first line of the file, import `cdp` and `userEvent` from `vitest/browser` beside `page`, add `await cdp().send("Emulation.setEmulatedMedia", { features: [] })` to `afterEach`, and add:

```tsx
const chooseCrossing = async (): Promise<void> => {
  await expect.element(showing(5, 6)).toBeVisible()
  await page.getByRole("combobox", { name: en.search.label }).fill("crossing")
  await expect.element(page.getByRole("option", { name: "Fixture Crossing" })).toBeVisible()
  await userEvent.keyboard("{Enter}")
}

test("choosing a search result with the keyboard selects the place and centres the map on it", async () => {
  await open("/fixture-land?x=-100&y=-100&res=2")
  const entries = history.length
  await chooseCrossing()
  await expect.poll(sel).toBe(CROSSING)
  await expect.poll(() => location.search.startsWith("?x=100&y=50&res=2&sel=")).toBe(true)
  await expect.element(card().getByRole("heading", { level: 3, name: "Fixture Crossing" })).toBeVisible()
  expect(history.length).toBe(entries)
})

test("with reduced motion the map also ends on the chosen place", async () => {
  await cdp().send("Emulation.setEmulatedMedia", { features: [{ name: "prefers-reduced-motion", value: "reduce" }] })
  await open("/fixture-land?x=-100&y=-100&res=2")
  await chooseCrossing()
  await expect.poll(sel).toBe(CROSSING)
  await expect.poll(() => location.search.startsWith("?x=100&y=50&res=2&sel=")).toBe(true)
})

test("a pin without a name of its own is not in the search", async () => {
  await open("/fixture-land?x=0&y=0&res=2")
  await expect.element(showing(5, 6)).toBeVisible()
  await page.getByRole("combobox", { name: en.search.label }).fill("signpost")
  await expect.element(page.getByText(en.search.noResults)).toBeVisible()
})
```

The message is found by its text, not as the page's one `status`: since Task 1 the layer switch's `<output>` is a `status` too.

Run: `pnpm test --project browser tests/routes/region-pins.browser.test.tsx`
Expected: FAIL: the three new tests find no combobox.

- [ ] **Step 12: Wire the search into `Region.tsx` and add its boxes to `Design.tsx`**

- [ ] **Step 13: Run the checks**

Run: `pnpm test --project browser tests/routes tests/map`
Expected: 11 tests pass in `region-pins.browser.test.tsx`; the tests of `atlas-map.browser.test.tsx` and `region.browser.test.tsx` pass unchanged. The reduced-motion test is the one that would fail if the camera effect depended on the camera object.

Run: `pnpm test && pnpm run typecheck && pnpm run lint && pnpm run format:check && pnpm run i18n:check`
Expected: all pass.

- [ ] **Step 14: Commit**

```bash
git add package.json pnpm-lock.yaml src tests/search tests/ui/search.browser.test.tsx tests/ui/design-page.browser.test.tsx tests/routes/region-pins.browser.test.tsx
git commit -m "feat: find a place by name"
```

---

### Task 13: Footprints, the floor preview and the interior dialog

Prototype, 2026-12-08, in the scratch project of Task 11:

- The footprint test and the dialog test below passed against throwaway implementations, with a stand-in for `t`.
- A shadcn `Dialog` whose `open` prop is driven from outside, with its content rendered only while open, closes on Escape through `onOpenChange(false)` and returns focus to the element that had it, a plain button or the map's element.
- A footprint filled with `rgba(0,0,0,0.01)` is found by `getFeaturesAtPixel` anywhere inside its outline; without a fill only the outline is.
- On a page with the map, the layers and the handlers of Task 10: a click on an entrance opened the dialog and Escape put focus back on the map; Enter on the map then opened it again, once the Enter handler prevented the default action; hovering the middle of the map showed the preview and hovering another element hid it; a synthetic touch tap pinned a preview whose Open button opened the dialog.

Not prototyped: the wiring in `Region.tsx`, the region test and the end-to-end test, which need Plan 03's code and the built fixture data.

The look: [`docs/ui.md`](../../ui.md), sections 6.9 (the floor preview), 6.10 (the interior dialog) and 6.2 (skinning the generated `Dialog`).

**Files:**
- Create: `src/interiors/footprints.ts`, `src/interiors/FootprintLayer.tsx`, `src/interiors/FloorPreview.tsx`, `src/interiors/InteriorDialog.tsx`, `e2e/catalog.ts`, `e2e/interiors.spec.ts`
- Modify: `src/routes/Region.tsx`, `src/routes/Design.tsx`, `src/i18n/locales/en/ui.json`, `src/i18n/resources.d.ts`, `tests/ui/design-page.browser.test.tsx`
- Modify, shared test modules and tests of earlier tasks: `tests/builders.ts` (gains `rect`, `floor`, `entrance`, `interior` and `index`, Step 2), `tests/interiors/model.test.ts` (imports them instead of its own copies), `e2e/smoke.spec.ts` (takes its catalog texts from `e2e/catalog.ts`, Step 11)
- Modify, a shared test module: `tests/open-app.ts` gains `dialog(name = en.interior.title)`, `floorButton(number)` and `picture(number)`, which `tests/interiors/dialog.browser.test.tsx` and `tests/routes/region-interiors.browser.test.tsx` share, and `map()` and `card()`, which `tests/routes/region-interiors.browser.test.tsx` shares with Task 11's `tests/routes/region-pins.browser.test.tsx` (that file imports them too). Each is moved exactly as the code blocks below define it; no test file defines its own copy, whatever the code blocks show.
- Test: `tests/interiors/footprints.browser.test.ts`, `tests/interiors/dialog.browser.test.tsx`, `tests/routes/region-interiors.browser.test.tsx`

**Interfaces:**
- Consumes: `InteriorIndex`, `Interior`, `InteriorFloor`, `FloorId` from the schema; `findFloor`, `entranceFloors`, `isMapped`, `worldToFloor` from Task 3; `interiorsAtom` from Task 5; `FOOTPRINT_OVERLAY`, `PreviewTarget` from Task 10; `readMapTokens` from Task 9; `FeatureCard`, `MapInteractions` from Task 11; `GameSymbol` from Task 8; `featureLabel`; `Button`, `Dialog`, `DialogContent`, `DialogTitle`, `DialogDescription` from Task 1.
- Produces, from `src/interiors/footprints.ts`:

  ```ts
  export function createFootprintLayer(index: InteriorIndex): VectorLayer<VectorSource<OlFeature<Polygon>>>
  export function setFootprintHover(layer: VectorLayer<VectorSource<OlFeature<Polygon>>>, floor: FloorId | undefined): void
  ```

  One polygon for each floor of each interior: its ring is the floor's `footprint` with the first point repeated at the end, its ID the floor's ID, and its property `minZ` the floor's. The layer has `zIndex: 10`, below the pins, and the property `overlay` set to `FOOTPRINT_OVERLAY`. The look is `docs/ui.md` section 7.2: every footprint has a fill of `rgba(0,0,0,0.01)` and a 1 px stroke in the `outline` token (`--w3-pin-outline`); the hovered one a 2 px stroke in the `accent` token (`--w3-accent`). The colours come from `readMapTokens(document.documentElement)` when the layer is made, as the pin layer's do (Task 9); no colour is written in the module. The layer's style is a function of the feature that returns one of the two styles. `setFootprintHover` stores the hovered floor in the state the layer holds and calls `layer.changed()`; `undefined` hovers none.

- Produces, from `src/interiors/FootprintLayer.tsx`: `export function FootprintLayer(props: { readonly index: InteriorIndex; readonly hovered: FloorId | undefined }): null`, in the form of `FeatureLayer`: the layer is made once in `useState`, an effect adds it to `useMap()` and removes it, another calls `setFootprintHover(layer, props.hovered)` when `hovered` changes, and the caller gives the component the region ID as `key`.

- Produces, from `src/interiors/InteriorDialog.tsx`:

  ```ts
  export type OpenFloor = NonNullable<ReturnType<typeof findFloor>>   // the interior, the floor and its number
  export function FloorPicture(props: { readonly open: OpenFloor; readonly baseUrl: string }): React.ReactNode
  export function InteriorDialog(props: {
    readonly open: OpenFloor | undefined           // undefined: closed
    readonly baseUrl: string                       // the region's baseUrl; picture paths are relative to it
    readonly name: string | undefined              // shown as the title; undefined: the catalog's title
    readonly onFloorChange: (floor: FloorId) => void
    readonly onClose: () => void
  }): React.ReactNode
  ```

  - `InteriorDialog` always renders `<Dialog open={props.open !== undefined} onOpenChange={(next) => { if (!next) props.onClose() }}>`, and inside it, only while open, `<DialogContent showCloseButton={false}>` at most 720 px wide. The root stays mounted so that the dialog can return focus when it closes.
  - The look is the game's message dialog of section 6.10, through the overrides of section 6.2: body `#0e0d0c` at 0.949 in `w3-frame-dialog`, the header of section 6.10 (Task 8's `dialogHeader` symbol, through `GameSymbol`), the title 24 px `#888478` centred and upper case with letter spacing 1 px (section 3.3), the description 24 px `#eddec1` centred, the buttons in `w3-frame-input-area`; floor buttons are the atlas's text buttons with `aria-pressed`. The backdrop is Task 1's (black at 0.898, no blur, no animation).
  - In the content: `<DialogTitle>` with `props.name ?? t("interior.title")`; `<DialogDescription>` with `interior.description`; when the interior has more than one floor, a `<div role="group">` named `interior.floors` with one `Button` for each floor in stored order, labelled `interior.floor` with its number, with `aria-pressed` true on the open floor, calling `onFloorChange` with the floor's ID; then `<FloorPicture>`; then a `Button` with `interior.close` that calls `onClose`.
  - `FloorPicture` of a floor without an image is a paragraph with `interior.missing`. Otherwise it is a `relative` box holding `<img src={baseUrl + image.path} width={image.width} height={image.height} alt={t("interior.imageAlt", { number })} />` and one marker for each entrance of the interior whose `floorId` is this floor and whose pixel, from `worldToFloor(floor, entrance.position)`, lies inside the picture. A marker is a `<span role="img">` named `interior.entrance`, positioned with `left` and `top` in percent of the picture's size, carrying the pixel rounded to one decimal in `data-u` and `data-v`. An entrance linked as `nearest` usually lies outside the picture and is not drawn.

- Produces, from `src/interiors/FloorPreview.tsx`:

  ```ts
  export const PREVIEW_OFFSET = 12
  export function FloorPreview(props: {
    readonly found: OpenFloor
    readonly baseUrl: string
    readonly clientX: number
    readonly clientY: number
    readonly pinned: boolean
    readonly onOpen: () => void
  }): React.ReactNode
  ```

  The look of section 6.9: the panel frame and fill, the picture at its own aspect ratio, the caption 20 px `#cccccc`. A `<figure>` named `interior.preview`, with `position: fixed`, `left` and `top` the client position plus `PREVIEW_OFFSET`, and `pointer-events: none` unless pinned, so that it can never come between the pointer and the map and end the hover that shows it. It holds `<FloorPicture open={found} baseUrl={baseUrl} />`, so the picture, its `alt`, the entrance marks and the missing state are the dialog's; a `<figcaption>` with `interior.description`; and, when pinned, a `Button` with `feature.open` that calls `onOpen`.

- Modifies `src/routes/Region.tsx`:
  - It reads `interiorsAtom(id)` through `useDataAtom`. While the index is loading, and when it has failed, the page behaves as if the region had no interiors: no footprints, no entrance has a floor, and `floor` opens nothing. Plan 03's region tests serve no interiors file and must keep passing.
  - `floors` is `entranceFloors(index)` of the loaded index, and an empty map otherwise. Inside `<AtlasMap>`, `<FootprintLayer key={id} index={index} hovered={preview?.floor} />` once the index is loaded: the floor of the preview, hovered or pinned, is the hovered footprint.
  - The preview is page state: `const [preview, setPreview] = useState<PreviewTarget>()`.
  - `<MapInteractions>` now gets `floorOf={(feature) => floors.get(feature)}`, `onOpen={(floor, feature) => setSearch(feature === undefined ? { floor } : { sel: feature, floor })}`, `onPreview={setPreview}` and an `onEnter` that calls `setSearch({ floor })` with the floor of the selected feature when it has one.
  - The card's `onOpen` is `() => setSearch({ floor })` for a selected feature with a floor, and `undefined` otherwise.
  - `<FloorPreview>` is rendered when `preview` is set and `findFloor(index, preview.floor)` finds the floor. Its `onOpen` clears the preview and calls `setSearch({ floor: preview.floor })`. It is a part of the second stage layer of `Region.tsx` (Task 1 as built), after the feature card, so a pinned preview's button follows the map and the card's buttons in the Tab order of `docs/ui.md` section 6.12. The dialog is a portal and keeps its own place.
  - `<InteriorDialog open={search.floor === undefined ? undefined : findFloor(index, search.floor)} …>`. `name` is the label of the selected feature when that feature is one of the open interior's entrances. `onFloorChange` is `setSearch({ floor }, { replace: true })` and `onClose` is `setSearch({ floor: undefined }, { replace: true })`.
  - History: opening a floor adds an entry, so Back closes the dialog. Changing the floor and closing replace the entry. `floor` works without `sel`. A `floor` the index does not know opens nothing and stays in the URL.
- Catalog keys added: `interior.title` "Floor plan", `interior.description` "Floor {{number}} of {{total}}", `interior.floors` "Floors", `interior.floor` "Floor {{number}}", `interior.imageAlt` "Plan of floor {{number}}", `interior.missing` "The game has no plan of this floor.", `interior.entrance` "Entrance", `interior.close` "Close", `interior.preview` "Floor plan preview".
- Modifies `src/routes/Design.tsx`: the `preview` group gets `preview/floor/rest` and `preview/floor/pinned`, the `dialog` group `dialog/interior/rest` and `dialog/interior/missing`, with a synthetic picture (a grey square drawn in a canvas). `tests/ui/design-page.browser.test.tsx`'s list of names gains them.

- [ ] **Step 1: Add the catalog keys**

Add the nine keys to `src/i18n/locales/en/ui.json`.

Run: `pnpm run i18n:types`
Expected: exits 0.

- [ ] **Step 2: Move the interior builders into `tests/builders.ts` and write the failing test `tests/interiors/footprints.browser.test.ts`**

This test is the second file that builds an interior index; Task 3's `tests/interiors/model.test.ts` is the first. Move its `rect`, `entrance`, `interior` and `index` into `tests/builders.ts`, add `floor`, which the three test files of this task share, and delete the copies in `model.test.ts`, which imports the four instead (its schema import keeps `FloorId` and `InteriorFloor`). Add to `tests/builders.ts`, with `FloorId`, `Interior`, `InteriorEntrance`, `InteriorFloor` and `InteriorIndex` added to its schema import:

```ts
/** A footprint: the rectangle's four corners, counter-clockwise from the south-west. */
export const rect = (minX: number, minY: number, maxX: number, maxY: number) => [
  { x: minX, y: minY },
  { x: maxX, y: minY },
  { x: maxX, y: maxY },
  { x: minX, y: maxY },
]

/** A floor as the interior index holds it; with `size`, it has a picture of that size named after `name`. */
export const floor = (id: string, name: string, centre: { readonly x: number; readonly y: number }, yaw: number, footprint: typeof InteriorFloor.Encoded["footprint"], minZ: number, maxZ: number, size?: readonly [number, number]): typeof InteriorFloor.Encoded => ({
  id,
  name,
  centre,
  yaw,
  metresPerPixel: 0.125,
  footprint,
  minZ,
  maxZ,
  ...(size === undefined ? {} : { image: { path: `floors-0/${name}.webp`, width: size[0], height: size[1] } }),
})

/** An entrance link of the entrance pin `tag`, at the origin unless `position` is given. */
export const entrance = (tag: string, floorId: string, link: "inside" | "nearest", distance: number, position = { x: 0, y: 0, z: 0 }): typeof InteriorEntrance.Encoded => ({ featureId: `fixture-land/Entrance/${tag}`, floorId, position, link, distance })

/** A component-kind interior of the fixture region. */
export const interior = (id: string, floors: ReadonlyArray<typeof InteriorFloor.Encoded>, entrances: ReadonlyArray<typeof InteriorEntrance.Encoded> = []): typeof Interior.Encoded => ({
  id,
  kind: "component",
  tags: [],
  position: { x: 0, y: 0, z: 0 },
  expansion: "base",
  floors,
  entrances,
  source: { bundle: "startup.bundle", depotPath: "levels/fixture_land/a.w2l", recordIndex: 1, contentHash: "0123456789abcdef" },
  evidence: { placement: "component-position", footprint: "stored", entrances: "position" },
})

/** The fixture region's interior index, decoded. */
export const index = (interiors: ReadonlyArray<typeof Interior.Encoded>): InteriorIndex => Schema.decodeSync(InteriorIndex)({ region: "fixture-land", interiors })
```

Run: `pnpm test --project unit tests/interiors/model.test.ts`
Expected: its tests pass as before.

```ts
import { Schema } from "effect"
import type { Style } from "ol/style"
import { expect, test } from "vitest"
import "../../src/index.css"
import { FloorId } from "../../src/data/schema.ts"
import { createFootprintLayer, setFootprintHover } from "../../src/interiors/footprints.ts"
import { readMapTokens } from "../../src/map/tokens.ts"
import { FOOTPRINT_OVERLAY } from "../../src/map/selection.ts"
import { floor, index, interior, rect } from "../builders.ts"

const plain = (id: string, footprint: ReturnType<typeof rect>, minZ: number, maxZ: number) => floor(id, "", { x: 0, y: 0 }, 0, footprint, minZ, maxZ)
const HOUSE = interior("house", [plain("house.1", rect(-103, -153, -97, -147), 20, 22.75), plain("house.2", rect(-104, -154, -96, -146), 23, 26)])

test("each floor becomes one closed outline with its ID and its lowest height", () => {
  const layer = createFootprintLayer(index([interior("cave", [plain("cave.t", rect(-110, -120, -50, -80), -5, 5)]), HOUSE]))
  const source = layer.getSource()!
  expect(
    source
      .getFeatures()
      .map((footprint) => `${footprint.getId()} from ${footprint.get("minZ")}`)
      .sort(),
  ).toEqual(["cave.t from -5", "house.1 from 20", "house.2 from 23"])
  expect(source.getFeatureById("cave.t")?.getGeometry()?.getCoordinates()).toEqual([
    [
      [-110, -120],
      [-50, -120],
      [-50, -80],
      [-110, -80],
      [-110, -120],
    ],
  ])
  expect([layer.get("overlay"), FOOTPRINT_OVERLAY, layer.getZIndex()]).toEqual(["footprints", "footprints", 10])
})

test("an index without interiors gives an empty layer", () => {
  expect(createFootprintLayer(index([])).getSource()?.getFeatures()).toEqual([])
})

test("a footprint is a 1 px line in the outline token, and 2 px in the accent token while hovered (docs/ui.md section 7.2)", () => {
  const layer = createFootprintLayer(index([HOUSE]))
  const tokens = readMapTokens(document.documentElement)
  const stroke = (id: string) => {
    const style = layer.getStyleFunction()!(layer.getSource()!.getFeatureById(id)!, 1) as Style
    return [style.getStroke()?.getColor(), style.getStroke()?.getWidth()]
  }
  expect([stroke("house.1"), stroke("house.2")]).toEqual([[tokens.outline, 1], [tokens.outline, 1]])
  setFootprintHover(layer, Schema.decodeSync(FloorId)("house.2"))
  expect([stroke("house.1"), stroke("house.2")]).toEqual([[tokens.outline, 1], [tokens.accent, 2]])
  setFootprintHover(layer, undefined)
  expect(stroke("house.2")).toEqual([tokens.outline, 1])
})
```

- [ ] **Step 3: Write the failing test `tests/interiors/dialog.browser.test.tsx`**

```tsx
import { Schema } from "effect"
import { Suspense, useState } from "react"
import { afterEach, expect, test } from "vitest"
import { page, userEvent } from "vitest/browser"
import { render } from "vitest-browser-react"
import "../../src/index.css"
import "../../src/i18n/i18n.ts"
import { FloorId } from "../../src/data/schema.ts"
import en from "../../src/i18n/locales/en/ui.json" with { type: "json" }
import { FloorPreview } from "../../src/interiors/FloorPreview.tsx"
import { InteriorDialog } from "../../src/interiors/InteriorDialog.tsx"
import { findFloor } from "../../src/interiors/model.ts"
import { fill } from "../browser.ts"
import { entrance, floor, index, interior, rect } from "../builders.ts"

const INDEX = index([
  interior(
    "cave",
    [floor("cave.t", "fixture_cave", { x: -80, y: -100 }, 0, rect(-110, -120, -50, -80), -5, 5, [480, 320])],
    [entrance("fixture_cave_back", "cave.t", "nearest", 10, { x: -80, y: -74, z: 13 }), entrance("fixture_cave_mouth", "cave.t", "inside", 0, { x: -108, y: -100, z: 0 })],
  ),
  interior(
    "house",
    [
      floor("house.1", "fixture_house_1", { x: -100, y: -150 }, 90, rect(-103, -153, -97, -147), 20, 22.75, [48, 48]),
      floor("house.2", "fixture_house_2", { x: -100, y: -150 }, 90, rect(-104, -154, -96, -146), 23, 26, [64, 64]),
    ],
    [entrance("fixture_house_door", "house.1", "inside", 0, { x: -100, y: -152, z: 21 })],
  ),
  interior("lost", [floor("lost.t", "fixture_missing", { x: -180, y: -180 }, 0, rect(-190, -190, -170, -170), 0, 4)], []),
])
const BASE = "/data/regions/fixture-land/"
const id = (text: string): FloorId => Schema.decodeSync(FloorId)(text)
const log: Array<string> = []
afterEach(() => {
  log.length = 0
})

function Harness({ first, name }: { first: string | undefined; name?: string }) {
  const [open, setOpen] = useState(first)
  return (
    <Suspense fallback={null}>
      <button onClick={() => setOpen("house.2")}>opener</button>
      <InteriorDialog
        open={open === undefined ? undefined : findFloor(INDEX, id(open))}
        baseUrl={BASE}
        name={name}
        onFloorChange={(next) => {
          log.push(`floor:${next}`)
          setOpen(next)
        }}
        onClose={() => {
          log.push("close")
          setOpen(undefined)
        }}
      />
    </Suspense>
  )
}
const preview = (floorId: string, pinned: boolean) => (
  <Suspense fallback={null}>
    <FloorPreview found={findFloor(INDEX, id(floorId))!} baseUrl={BASE} clientX={100} clientY={60} pinned={pinned} onOpen={() => log.push("open")} />
  </Suspense>
)
const dialog = (name: string = en.interior.title) => page.getByRole("dialog", { name })
const floorButton = (number: number) => page.getByRole("button", { name: fill(en.interior.floor, { number }) })
const picture = (number: number) => page.getByRole("img", { name: fill(en.interior.imageAlt, { number }) })
const marks = (): Array<Array<string | null>> =>
  page
    .getByRole("img", { name: en.interior.entrance })
    .elements()
    .map((mark) => [mark.getAttribute("data-u"), mark.getAttribute("data-v")])

test("closed, no dialog is rendered", async () => {
  await render(<Harness first={undefined} />)
  await expect.element(page.getByRole("button", { name: "opener" })).toBeVisible()
  await expect.element(page.getByRole("dialog")).not.toBeInTheDocument()
})

test("the dialog shows the floor it is given, not the first one", async () => {
  await render(<Harness first="house.2" />)
  await expect.element(dialog()).toBeVisible()
  await expect.element(dialog()).toHaveAccessibleDescription(fill(en.interior.description, { number: 2, total: 2 }))
  await expect.element(page.getByRole("group", { name: en.interior.floors })).toBeVisible()
  await expect.element(floorButton(2)).toHaveAttribute("aria-pressed", "true")
  await expect.element(floorButton(1)).toHaveAttribute("aria-pressed", "false")
  await expect.element(picture(2)).toHaveAttribute("src", "/data/regions/fixture-land/floors-0/fixture_house_2.webp")
  await expect.element(picture(2)).toHaveAttribute("width", "64")
  expect(marks()).toEqual([])
})

test("choosing another floor reports it and shows that floor with its entrance", async () => {
  await render(<Harness first="house.2" />)
  await floorButton(1).click()
  expect(log).toEqual(["floor:house.1"])
  await expect.element(picture(1)).toHaveAttribute("src", "/data/regions/fixture-land/floors-0/fixture_house_1.webp")
  await expect.element(floorButton(1)).toHaveAttribute("aria-pressed", "true")
  await expect.element(picture(2)).not.toBeInTheDocument()
  expect(marks()).toEqual([["8", "24"]])
})

test("an entrance outside the picture is not drawn, and a single floor has no floor buttons", async () => {
  await render(<Harness first="cave.t" name="Fixture Cave" />)
  await expect.element(dialog("Fixture Cave")).toBeVisible()
  await expect.element(picture(1)).toHaveAttribute("height", "320")
  expect(marks()).toEqual([["16", "160"]])
  await expect.element(page.getByRole("group", { name: en.interior.floors })).not.toBeInTheDocument()
})

test("a floor without a picture shows the missing state", async () => {
  await render(<Harness first="lost.t" />)
  await expect.element(dialog()).toBeVisible()
  await expect.element(page.getByText(en.interior.missing)).toBeVisible()
  await expect.element(picture(1)).not.toBeInTheDocument()
})

test("Escape closes the dialog and returns focus to where it was, and so does Close", async () => {
  await render(<Harness first={undefined} />)
  const opener = page.getByRole("button", { name: "opener" })
  await opener.click()
  await expect.element(dialog()).toBeVisible()
  await userEvent.keyboard("{Escape}")
  await expect.element(page.getByRole("dialog")).not.toBeInTheDocument()
  expect(log).toEqual(["close"])
  await expect.element(opener).toHaveFocus()
  await opener.click()
  await page.getByRole("button", { name: en.interior.close }).click()
  await expect.element(page.getByRole("dialog")).not.toBeInTheDocument()
  expect(log).toEqual(["close", "close"])
  await expect.element(opener).toHaveFocus()
})

test("a hover preview shows the floor beside the pointer and lets the pointer through", async () => {
  await render(preview("house.2", false))
  const figure = page.getByRole("figure", { name: en.interior.preview })
  await expect.element(figure).toBeVisible()
  await expect.element(picture(2)).toHaveAttribute("src", "/data/regions/fixture-land/floors-0/fixture_house_2.webp")
  await expect.element(page.getByText(fill(en.interior.description, { number: 2, total: 2 }))).toBeVisible()
  const style = getComputedStyle(figure.element())
  expect([style.position, style.left, style.top, style.pointerEvents]).toEqual(["fixed", "112px", "72px", "none"])
  await expect.element(page.getByRole("button", { name: en.feature.open })).not.toBeInTheDocument()
})

test("a pinned preview has an Open button, and a floor without a picture says so", async () => {
  await render(preview("lost.t", true))
  await expect.element(page.getByRole("figure", { name: en.interior.preview })).toBeVisible()
  await expect.element(page.getByText(en.interior.missing)).toBeVisible()
  await page.getByRole("button", { name: en.feature.open }).click()
  expect(log).toEqual(["open"])
})

test("the dialog was compiled by React Compiler", () => {
  expect(InteriorDialog.toString()).toContain("$[")
})
```

The entrance of the house lies at (−100, −152); with the floor turned 90° and 0.125 m per pixel that is pixel (8, 24) of the 48 × 48 picture, as in Task 3's `worldToFloor` test. The cave's back entrance maps to (240, −48), above the picture. The pictures are not served in this test; an `<img>` with an `alt` and a size is in the page whether or not it loads.

- [ ] **Step 4: Run the tests to verify they fail**

Run: `pnpm test --project browser tests/interiors`
Expected: FAIL, cannot find `../../src/interiors/footprints.ts` and `../../src/interiors/FloorPreview.tsx`.

- [ ] **Step 5: Write `footprints.ts`, `FootprintLayer.tsx`, `InteriorDialog.tsx` and `FloorPreview.tsx`**

- [ ] **Step 6: Run the tests to verify they pass**

Run: `pnpm test --project browser tests/interiors`
Expected: 3 and 9 tests pass.

- [ ] **Step 7: Write the failing test `tests/routes/region-interiors.browser.test.tsx`**

```tsx
import { afterEach, beforeEach, expect, test, vi } from "vitest"
import { page, userEvent } from "vitest/browser"
import "../../src/index.css"
import en from "../../src/i18n/locales/en/ui.json" with { type: "json" }
import { PIXEL, fill, manifestOf, quiet, serve, wait } from "../browser.ts"
import { featureJson, floor, interior, rect } from "../builders.ts"
import { openApp, restoreUrl, saveUrl } from "../open-app.ts"

// Not the shared fixture: levels of 1 and 0.5 m per pixel, so the view may go down to 0.25. At 0.5 a cluster spans 20 m and the two entrances, 52 m apart, stay separate.
const FINE_LEVELS = [
  { z: 0, minX: 0, maxX: 1, minY: 0, maxY: 1, absent: [] },
  { z: 1, minX: 0, maxX: 3, minY: 0, maxY: 3, absent: [] },
]
const fineLayerOf = (kind: string) => ({ _tag: "Available", kind, urlTemplate: `tiles/${kind}-0000000000000000/{z}/{x}/{y}.webp`, tileSize: 256, origin: { x: -256, y: 256 }, resolutions: [1, 0.5], levels: FINE_LEVELS })
const MOUTH = "fixture-land/Entrance/fixture_cave_mouth"
const DOOR = "fixture-land/Entrance/fixture_house_door"
const FILES: Readonly<Record<string, unknown>> = {
  "/atlas.json": {
    schemaVersion: 1,
    gameBuild: "0.0.0.1",
    regions: [{ id: "fixture-land", manifest: "data/regions/fixture-land/manifest.aaaaaaaaaaaaaaaa.json", nameStringIds: ["9000000"] }],
    locales: [{ tag: "en", table: "en", strings: "data/strings/en.cccccccccccccccc.json" }],
    coverage: "data/coverage.dddddddddddddddd.json",
    legend: "data/legend.eeeeeeeeeeeeeeee.json",
  },
  "/data/regions/fixture-land/manifest.aaaaaaaaaaaaaaaa.json": {
    ...manifestOf("fixture-land", [fineLayerOf("regional"), fineLayerOf("outdoor")]),
    files: { features: "features.0000000000000000.json", interiors: "interiors.9999999999999999.json" },
  },
  "/data/regions/fixture-land/features.0000000000000000.json": {
    region: "fixture-land",
    features: [
      featureJson("fixture_crossing", "RoadSign", 100, 50, { nameStringId: "9000001" }),
      featureJson("fixture_cave_mouth", "Entrance", -108, -100),
      featureJson("fixture_house_door", "Entrance", -100, -152, { z: 21 }),
    ],
  },
  "/data/regions/fixture-land/interiors.9999999999999999.json": {
    region: "fixture-land",
    interiors: [
      interior(
        "cave",
        [floor("cave.t", "fixture_cave", { x: -80, y: -100 }, 0, rect(-110, -120, -50, -80), -5, 5, [480, 320])],
        [{ featureId: MOUTH, floorId: "cave.t", position: { x: -108, y: -100, z: 0 }, link: "inside", distance: 0 }],
      ),
      interior(
        "house",
        [
          floor("house.1", "fixture_house_1", { x: -100, y: -150 }, 90, rect(-103, -153, -97, -147), 20, 22.75, [48, 48]),
          floor("house.2", "fixture_house_2", { x: -100, y: -150 }, 90, rect(-104, -154, -96, -146), 23, 26, [64, 64]),
        ],
        [{ featureId: DOOR, floorId: "house.1", position: { x: -100, y: -152, z: 21 }, link: "inside", distance: 0 }],
      ),
      interior("lost", [floor("lost.t", "fixture_missing", { x: -180, y: -180 }, 0, rect(-190, -190, -170, -170), 0, 4)], []),
    ],
  },
  "/data/legend.eeeeeeeeeeeeeeee.json": {
    pinTypes: [{ pinType: "Entrance", nameStringId: "9000200" }, { pinType: "RoadSign", nameStringId: "9000201" }],
    categories: [{ id: "general" }, { id: "exploration" }, { id: "buffs" }, { id: "other" }, { id: "hidden" }],
  },
  "/data/strings/en.cccccccccccccccc.json": { locale: "en", strings: { "9000000": "Fixture Land", "9000001": "Fixture Crossing", "9000200": "Entrance", "9000201": "Signpost" } },
}

beforeEach(async () => {
  saveUrl()
  localStorage.clear()
  await page.viewport(1280, 800)
  serve(FILES)
  // Not recordImages: tiles get the transparent pixel, a floor picture keeps its own source so its src can be asserted
  const descriptor = Object.getOwnPropertyDescriptor(HTMLImageElement.prototype, "src")!
  vi.spyOn(HTMLImageElement.prototype, "src", "set").mockImplementation(function (this: HTMLImageElement, value: string) {
    descriptor.set!.call(this, value.includes("/tiles/") ? PIXEL : value)
  })
})
afterEach(async () => {
  vi.restoreAllMocks()
  restoreUrl()
  await page.viewport(414, 896)
})
const map = () => page.getByRole("application", { name: en.map.label })
const param = (name: string): string | null => new URLSearchParams(location.search).get(name)
const dialog = (name: string = en.interior.title) => page.getByRole("dialog", { name })
const floorButton = (number: number) => page.getByRole("button", { name: fill(en.interior.floor, { number }) })
const picture = (number: number) => page.getByRole("img", { name: fill(en.interior.imageAlt, { number }) })
const figure = () => page.getByRole("figure", { name: en.interior.preview })
const card = () => page.getByRole("region", { name: en.feature.card })
/** Opens the page and waits until the pins and the footprints are drawn: the panel shows the counts once the features are there, and the layers draw a frame later. */
const open = async (url: string): Promise<void> => {
  await openApp(url)
  await expect.element(page.getByText(fill(en.filters.showing, { visible: 3, total: 3 }))).toBeVisible()
  await quiet()
}
const repeatUntil = async (act: () => Promise<void> | void, done: () => boolean): Promise<void> => {
  for (let attempt = 0; attempt < 5 && !done(); attempt++) {
    await act()
    await wait(500)
  }
  expect(done()).toBe(true)
}
const tapMap = (): void => {
  const box = map().element().getBoundingClientRect()
  const init = { bubbles: true, cancelable: true, clientX: box.left + box.width / 2, clientY: box.top + box.height / 2, pointerId: 7, pointerType: "touch", isPrimary: true, button: 0 }
  map().element().querySelector(".ol-viewport")?.dispatchEvent(new PointerEvent("pointerdown", init))
  document.dispatchEvent(new PointerEvent("pointerup", init))
}

test("a URL with a floor opens the dialog on that floor, and another floor replaces it in the URL", async () => {
  await open("/fixture-land?x=-100&y=-150&res=0.5&floor=house.2")
  await expect.element(dialog()).toBeVisible()
  await expect.element(floorButton(2)).toHaveAttribute("aria-pressed", "true")
  await expect.element(picture(2)).toHaveAttribute("src", "/data/regions/fixture-land/floors-0/fixture_house_2.webp")
  expect(param("sel")).toBeNull()
  const entries = history.length
  await floorButton(1).click()
  await expect.poll(() => param("floor")).toBe("house.1")
  await expect.element(picture(1)).toHaveAttribute("src", "/data/regions/fixture-land/floors-0/fixture_house_1.webp")
  expect(history.length).toBe(entries)
})

test("Escape closes the dialog and leaves the view and the selection, and the card opens it again", async () => {
  await open(`/fixture-land?x=-100&y=-150&res=0.5&sel=${DOOR}&floor=house.1`)
  await expect.element(dialog("Entrance")).toBeVisible()
  const entries = history.length
  await userEvent.keyboard("{Escape}")
  await expect.element(page.getByRole("dialog")).not.toBeInTheDocument()
  await expect.poll(() => param("floor")).toBeNull()
  expect([param("x"), param("y"), param("res"), param("sel")]).toEqual(["-100", "-150", "0.5", DOOR])
  expect(history.length).toBe(entries)
  await card().getByRole("button", { name: en.feature.open }).click()
  await expect.element(dialog("Entrance")).toBeVisible()
  expect(param("floor")).toBe("house.1")
  expect(history.length).toBe(entries + 1)
})

test("a click on an entrance selects it and opens its floor; Escape puts focus back on the map and Enter opens it again", async () => {
  await open("/fixture-land?x=-108&y=-100&res=0.5")
  const entries = history.length
  await repeatUntil(
    () => map().click(),
    () => param("floor") === "cave.t",
  )
  expect(param("sel")).toBe(MOUTH)
  expect(history.length).toBe(entries + 1)
  await expect.element(dialog("Entrance")).toBeVisible()
  await userEvent.keyboard("{Escape}")
  await expect.element(page.getByRole("dialog")).not.toBeInTheDocument()
  await expect.element(map()).toHaveFocus()
  expect(param("sel")).toBe(MOUTH)
  await userEvent.keyboard("{Enter}")
  await expect.element(dialog("Entrance")).toBeVisible()
  expect(param("floor")).toBe("cave.t")
})

test("hovering a footprint shows the preview, and leaving the map hides it", async () => {
  await open("/fixture-land?x=-80&y=-100&res=0.5")
  await map().hover()
  await expect.element(figure()).toBeVisible()
  await expect.element(picture(1)).toHaveAttribute("src", "/data/regions/fixture-land/floors-0/fixture_cave.webp")
  await expect.element(page.getByRole("button", { name: en.feature.open })).not.toBeInTheDocument()
  await page.getByRole("combobox", { name: en.search.label }).hover()
  await expect.element(page.getByRole("figure")).not.toBeInTheDocument()
  expect(param("floor")).toBeNull()
})

test("a click on a footprint opens its floor without selecting anything", async () => {
  await open("/fixture-land?x=-80&y=-100&res=0.5")
  await repeatUntil(
    () => map().click(),
    () => param("floor") === "cave.t",
  )
  await expect.element(dialog()).toBeVisible()
  expect(param("sel")).toBeNull()
})

test("a touch tap on a footprint pins a preview whose Open button opens the floor", async () => {
  await open("/fixture-land?x=-80&y=-100&res=0.5")
  await repeatUntil(tapMap, () => figure().elements().length > 0)
  await figure().getByRole("button", { name: en.feature.open }).click()
  await expect.element(dialog()).toBeVisible()
  expect(param("floor")).toBe("cave.t")
  await expect.element(page.getByRole("figure")).not.toBeInTheDocument()
})

test("a floor without a picture shows the missing state", async () => {
  await open("/fixture-land?x=-180&y=-180&res=0.5&floor=lost.t")
  await expect.element(dialog()).toBeVisible()
  await expect.element(page.getByText(en.interior.missing)).toBeVisible()
  await userEvent.keyboard("{Escape}")
  await expect.element(page.getByRole("dialog")).not.toBeInTheDocument()
})

test("a floor the region does not have opens nothing", async () => {
  await open("/fixture-land?x=0&y=0&res=0.5&floor=nowhere")
  await expect.element(page.getByRole("dialog")).not.toBeInTheDocument()
  await expect.element(map()).toBeVisible()
})
```

Notes for the expectations:

- The camera of each URL is centred on what the test clicks, taps or hovers, and `locator.click()` and `locator.hover()` act on the middle of the map element.
- `open` waits for the pins before a test clicks. Without the wait, a click in the third test could arrive before the entrance is drawn, hit the cave's footprint under it and open the floor without the selection.
- The dialog's name is "Entrance" when the selected feature is an entrance of the open interior: the pin has no name of its own and shows the name of its type.
- `param` reads through `URLSearchParams`, because the router percent-encodes the slashes of a feature ID.
- The stub of the image `src` setter differs from Plan 03's: it replaces tile addresses only. React 19 sets an `<img>`'s `src` through the same property, so Plan 03's stub would give every floor picture the one-pixel image as its address; this ran in a prototype on 2026-12-08. Nothing serves the pictures here, and the tests assert the address, not that the picture loaded.

- [ ] **Step 8: Run the test to verify it fails**

Run: `pnpm test --project browser tests/routes/region-interiors.browser.test.tsx`
Expected: FAIL: no dialog appears in the first test.

- [ ] **Step 9: Wire the footprints, the preview and the dialog into `Region.tsx`**

- [ ] **Step 10: Run the browser tests**

Run: `pnpm test --project browser tests/routes tests/interiors`
Expected: 8 tests pass in `region-interiors.browser.test.tsx`, 11 in `region-pins.browser.test.tsx` and 21 in `region.browser.test.tsx`; 3 and 9 in `tests/interiors`. Run `region-interiors.browser.test.tsx` three times in a row; all three runs must pass.

- [ ] **Step 11: Write `e2e/catalog.ts` and `e2e/interiors.spec.ts`**

`e2e/catalog.ts` is the one helper through which every end-to-end spec reads catalog text (Plan 05's journey imports it too). Its JSON import form was tested on 2026-12-08 in a scratch project with the repository's installed Playwright Test 1.65.2: a spec importing the helper passed, and effect-tsgo, oxlint and oxfmt accepted the file. `resolveJsonModule` in `tsconfig.json` types `en` from the file, so no `as` is needed.

```ts
import en from "../src/i18n/locales/en/ui.json" with { type: "json" }

/** The English catalog, for the accessible names an end-to-end test looks up. */
export { en }
```

```ts
import { expect, test } from "@playwright/test"
import { en } from "./catalog.ts"

const MOUTH = "fixture-land/Entrance/fixture_cave_mouth"
const CAVE_FLOOR = "C0000000-00000000-00000000-00000001.F0000000-00000000-00000000-000000FF"
const param = (url: string, name: string): string | null => new URL(url).searchParams.get(name)

test("an entrance's floor plan opens from its card with a real picture, and Back, a reload and Escape behave", async ({ page }) => {
  const pictures: Array<number> = []
  page.on("response", (response) => {
    if (/^\/data\/regions\/fixture-land\/floors-[0-9a-f]{16}\/fixture_cave\.webp$/.test(new URL(response.url()).pathname)) pictures.push(response.status())
  })
  await page.goto(`/fixture-land?x=-108&y=-100&res=2&sel=${MOUTH}`)
  const card = page.getByRole("region", { name: en.feature.card })
  await expect(card.getByRole("heading", { level: 3, name: "Entrance" })).toBeVisible()
  await card.getByRole("button", { name: en.feature.open }).click()
  const dialog = page.getByRole("dialog", { name: "Entrance" })
  await expect(dialog).toBeVisible()
  await expect(dialog.getByRole("img", { name: en.interior.imageAlt.replace("{{number}}", "1") })).toBeVisible()
  await expect.poll(() => pictures).toEqual([200])
  expect(param(page.url(), "floor")).toBe(CAVE_FLOOR)

  await page.goBack()
  await expect(dialog).toBeHidden()
  expect(param(page.url(), "floor")).toBeNull()
  await page.goForward()
  await expect(dialog).toBeVisible()

  await page.reload()
  await expect(dialog).toBeVisible()
  await page.keyboard.press("Escape")
  await expect(dialog).toBeHidden()
  expect(param(page.url(), "floor")).toBeNull()
  expect(param(page.url(), "sel")).toBe(MOUTH)
})
```

The floor ID is the cave's entity GUID and its trigger's GUID from Task 4's fixture. "Entrance" is game text from the fixture's strings, not catalog text, so it stays a literal.

Then change `e2e/smoke.spec.ts` to take its catalog texts from the new helper: `import { en } from "./catalog.ts"`, and replace each literal with its key: `"The Witcher 3 Atlas"` (the heading and the title) with `en.app.title`, `"About"` with `en.nav.about`, `"About this atlas"` with `en.about.heading`, the intro sentence with `en.home.intro`, `"Map"` with `en.map.label`, `"Artwork"` with `en.map.layerSwitch` and `"Outdoor minimap"` with `en.map.layer.outdoor` (the literals Task 1 Step 9 left). `"Fixture Land"` is game text from the fixture's strings and stays a literal. The smoke tests keep their names and their number.

- [ ] **Step 12: Run the built fixture app**

Run: `pnpm run data:fixtures && pnpm run build && pnpm run test:e2e`
Expected: 6 tests pass: the five of Plans 01 to 03 and this one.

- [ ] **Step 13: Run the checks and commit**

Run: `pnpm test && pnpm run typecheck && pnpm run lint && pnpm run format:check && pnpm run i18n:check`
Expected: all pass.

```bash
git add src e2e/catalog.ts e2e/interiors.spec.ts e2e/smoke.spec.ts tests/builders.ts tests/open-app.ts tests/interiors tests/routes/region-interiors.browser.test.tsx tests/routes/region-pins.browser.test.tsx tests/ui/design-page.browser.test.tsx
git commit -m "feat: preview and open the floor plan of a cave or building"
```

---

### Task 14: The Velen slice with one calibrated entrance and its floor

The calibrated entrance is the one the data sources document works through: the pin `cave_entrance_01` of the Crow's Perch werewolf lair, at world (−384.84, 571.74), which lands on pixel (397.9, 171.2) of the lair's 992 × 992 picture. Task 3 pins the arithmetic and Task 4 the extracted values; this task shows them in the running app.

Prototype, 2026-12-08, with `@playwright/test` 1.65.2 from Node: `chromium.launch()`, `browser.newPage({ viewport: { width: 390, height: 844 }, hasTouch: true })`, `page.touchscreen.tap(x, y)` on such a page arrives as a pointer event of type `touch`, `locator.boundingBox()`, `locator.getAttribute(name)` and `page.screenshot({ path })` behave as this task uses them. Not prototyped: the script against the real Velen data, which needs the code of this plan.

**Files:**
- Create: `tools/review/capture-pins-interiors.ts`
- Not committed: `reference/review/pins-interiors/*.png`

**Interfaces:**
- Consumes: the built app on a local preview server with real Velen data; the catalog `src/i18n/locales/en/ui.json`, imported `with { type: "json" }`, for every accessible name the script looks up.
- Consumes, besides: `layerShots` and `Place` from Plan 03's `tools/review/layer-shots.ts`, imported, not copied or edited.
- Produces: `node tools/review/capture-pins-interiors.ts --base-url <origin> --out <directory>`. It writes the twelve images of the table below and calls `layerShots({ baseUrl, out, places: [{ name: "lair-entrance", x: -384.84, y: 571.74 }] })`, which writes `lair-entrance-<kind>.png` for each base layer with its crosshair on the entrance and fails, naming the shot, on a page, map, tile or crosshair fault (Plan 03, Task 8). It prints one line for each image and the line `entrance mark <data-u> <data-v>` for each of the two dialog captures, and exits 1 when a mark is not `397.9 171.2` or a step times out.

  ```ts
  const LAIR_FLOOR = "E58C00C1-4ACF4FBD-C97987B0-85FED6F7.61A9E9EF-452F6EE7-5855D2A4-7F117EF2"
  const LAIR_ENTRANCE = "velen-novigrad/Entrance/cave_entrance_01"
  const AT_ENTRANCE = "x=-384.84&y=571.74&res=0.5"
  const AT_LAIR = "x=-375.86&y=542&res=0.5"          // the middle of the lair's picture, away from the pin
  const SIZES = [
    { name: "desktop", options: { viewport: { width: 1920, height: 1080 } } },
    { name: "phone", options: { viewport: { width: 390, height: 844 }, hasTouch: true } },
  ]
  ```

  One new page for each capture, so that no capture depends on the one before it. `localStorage` is empty on each new page, so the filters are the defaults. After `page.goto`, wait for `page.waitForLoadState("networkidle")`.

  | Image, `<size>-<name>.png` | URL after `/velen-novigrad` | Then, before the screenshot |
  |---|---|---|
  | `overview` | none | Nothing: the fitted view, pins clustered |
  | `filters` | none | Phone: click the button named `filters.heading`. Both: click the first button of the group named `filters.categories`, and wait for the `filters.showing` text to change |
  | `search` | none | Fill the combobox named `search.label` with `downwaren`, one letter short, and wait for the list box named `search.results` |
  | `selected` | `?` + `AT_ENTRANCE` + `&sel=` + `LAIR_ENTRANCE` | Wait for the region named `feature.card` |
  | `dialog` | the same with `&floor=` + `LAIR_FLOOR` | Wait for the dialog and for its picture to load (`img.complete && img.naturalWidth === 992`), read the entrance mark's `data-u` and `data-v` |
  | `preview` | `?` + `AT_LAIR` | Desktop: `hover()` on the map. Phone: `page.touchscreen.tap` on the middle of the map's bounding box. Wait for the figure named `interior.preview` |

  Every screenshot is of the whole viewport: `page.screenshot({ path })`.

- [ ] **Step 1: Write `tools/review/capture-pins-interiors.ts`**

Run: `pnpm run typecheck && pnpm run lint && pnpm run format:check`
Expected: all pass.

- [ ] **Step 2: Build the app with real Velen data**

`data:fixtures` and `extract` both write `public/`, and each replaces the earlier output once the game has been checked; `public/data` carries the marker `.atlas-export`, so neither refuses the other's output.

Run:

```bash
node tools/extract/cli.ts --game-root "$ATLAS_GAME_ROOT"
pnpm run build
```

Expected: both exit 0. The extract now also scans the layers and writes 413 floor pictures; allow it the time Task 4's real-game test took for one run. It prints no `warning:` line after its success line; a warning names a family whose count differs from the measured counts in `EXPECTED`, such as `interior-textures`, which this plan's stage now reports, and is a finding to report.

- [ ] **Step 3: Capture**

Start `pnpm run preview` as a background process, then run:

```bash
node tools/review/capture-pins-interiors.ts --base-url http://localhost:4173 --out reference/review/pins-interiors
```

Expected: exit code 0, twelve images and the two `lair-entrance-<kind>.png` layer shots in `reference/review/pins-interiors/`, and the line `entrance mark 397.9 171.2` twice. Stop the preview server afterwards.

If the phone `preview` capture times out because the tap opened the dialog, the tap did not arrive as a touch: report it, and do not change the click table of Task 10 to make the capture pass.

- [ ] **Step 4: Check the images against `docs/ui.md`**

View every image. Each line is a pass criterion; a line that fails is a finding to report with the image, not something to adjust the script around.

| Image | Must show |
|---|---|
| `desktop-overview` | The map screen of `docs/ui.md` section 9.2: the tab row, the region box, the search field under it, the legend rows at the bottom left with the layer switch under them, the vignette's dark bands at the top and the bottom of the map area (Task 1 as built: fitted to the map area); the game's pin symbols; clusters as badges or as one symbol with a count, and no overlapping heap of single pins; no zoom buttons |
| `phone-overview` | The column of section 9.4: the tab row, the region box, the map, the search field and the Filters button; the legend closed; the map visible without scrolling |
| `desktop-filters`, `phone-filters` | The first category hidden, its label red and its icon crossed by the disabled overlay; the shown count lower than the total; on the phone the legend open under the layer switch |
| `desktop-search`, `phone-search` | A result list under the field whose first entry is Downwarren, the signpost Plan 02's real-game test pins by name, found although the query misses a letter |
| `desktop-selected`, `phone-selected` | The card in the game's tooltip look with the pin's label, an Open floor plan button and a Close button; the selected pin drawn over the game's pin glow, above the other pins, in the middle of the map; on the phone the card under the map |
| `desktop-dialog`, `phone-dialog` | The game's message dialog, centred, at most 720 px wide and within the phone's width; the lair's plan; one entrance mark on the north-west tip of the drawn cave, which is where the data sources document places it |
| `lair-entrance-regional`, `lair-entrance-outdoor` | The crosshair on the cave entrance on both base layers |
| `desktop-preview` | The lair's plan beside the pointer, with its caption and no button |
| `phone-preview` | The plan with an Open floor plan button |

Compare `desktop-dialog` with the owner's capture of an interior minimap under `reference/`, if one exists: the plan must be the same drawing, the same way up.

- [ ] **Step 5: Commit**

```bash
pnpm run data:fixtures
git add tools/review/capture-pins-interiors.ts
git commit -m "test: add the capture script for pins, search and interiors on Velen"
```

`reference/` is not committed. Put the outcome of Step 4, with each finding, in the commit message body.

- [ ] **Step 6: Owner step: sign off the slice against `docs/ui.md`**

The owner opens the local preview on real Velen at 1920 × 1080 and on a phone, looks through the images next to their own captures under `reference/` and, once Task 16 has run, its contact sheets under `reference/fidelity/`, and either approves or lists what differs from `docs/ui.md`. The roadmap makes this sign-off the pass criterion of Task 3. Plan 05 does not wait for it; what the owner lists becomes a follow-up change to `docs/ui.md` and the components.

---

### Task 15: Keyboard shortcuts

The owner chose TanStack Hotkeys on 2026-12-08; the cross-plan ledger puts this task last in Plan 04, and Plan 05 adds its `quests` shortcut to the registry made here.

Prototype, 2026-12-08, in a scratch project with this repository's versions (React 19.3.1 with React Compiler, TypeScript 7.0.2, Vitest 5.1.2 Browser Mode with Playwright chromium, the shadcn components of Task 1, `effect` 4.2.1) and `@tanstack/react-hotkeys` 0.35.0:

- The registry, `MapShortcuts`, `useShortcutAria`, the preference atom, `ShortcutHelp`, the `SearchBox` with its two new props and the body of `ShortcutsProvider` below (as a component inside the scratch app's shell), on a small page standing in for the region page, passed 19 Browser Mode tests, the TypeScript type check with the project's compiler options, and oxlint with the project's React rules. The components used a stand-in for `t`. The shortcut test of Step 3 ran in this form, against these components, and passed.
- What the runs showed, and the steps rely on:
  - A single key or a Shift combination does not fire while a text field has focus; `Mod+K` and `Escape` do. A global `Escape` does not fire while the UI SDK `Dialog` is open, nor while the search field's result list is open (a combobox with `aria-expanded="true"`); the dialog or the field handles it.
  - The floor keys work while focus is inside the open interior dialog. The shortcuts fire while the map's `role="application"` element has focus.
  - `<HotkeysProvider suspendCharacterKeys>` turns off `/`, `L`, `F`, `[`, `]` and `?` and keeps `Mod+K` and `Escape`. `useFormatForAria` then gives no value for a suspended key, so `aria-keyshortcuts` names only the keys that work.
  - A test's outer `<HotkeysProvider defaultOptions={{ platform }}>` reaches the app's own provider: with `"mac"`, `Meta+K` fires and `Control+K` does not, and the help shows `⌘ K`.
  - A `keydown` listener on the document still receives an `Escape` that the `close` shortcut handled, so Task 10's Escape for the preview keeps working.
  - `useHotkeyRegistrations()` lists every registration with `options.meta.name` and `options.enabled`, also from outside the app's provider.
  - The atom reads a stored `false` on the first render and stores `false` when the switch is turned off.
  - pnpm refused 0.35.0 on 2026-12-08 as younger than a day, together with the core it pins, `@tanstack/hotkeys` 0.47.0 (both published on 2026-12-07 at 20:02 UTC). With both excluded, the install printed `Packages awaiting approval: @tanstack/react-hotkeys skills`.
- In Vitest 5 Browser Mode, `toHaveTextContent` with a string compares the whole text; `userEvent.keyboard("[[")` types `[` (a lone `[` opens a key descriptor), and `userEvent.keyboard("?")` types `?`.

Not prototyped: the wiring in `Region.tsx`, the region tests and the end-to-end test, which need Plan 03's code and the built fixture data.

The package is a beta with no breaking-change policy. If `node_modules/@tanstack/react-hotkeys/package.json` is not version 0.35.0, or its dependency `@tanstack/hotkeys` is not 0.47.0, stop and report instead of adapting the code below.

**Files:**
- Create: `src/shortcuts/registry.ts`, `src/shortcuts/MapShortcuts.tsx`, `src/shortcuts/useShortcutAria.ts`, `src/shortcuts/ShortcutHelp.tsx`, `src/shortcuts/ShortcutsProvider.tsx`
- Modify: `package.json`, `pnpm-lock.yaml`, `src/state/preferences.ts`, `src/App.tsx`, `src/ui/SearchBox.tsx`, `src/map/LayerSwitch.tsx`, `src/routes/Region.tsx`, `src/routes/Design.tsx`, `src/i18n/locales/en/ui.json`, `src/i18n/resources.d.ts`, `tests/ui/design-page.browser.test.tsx`
- Modify, tests of earlier tasks: `tests/ui/search.browser.test.tsx`, `tests/routes/region-interiors.browser.test.tsx`, `e2e/interiors.spec.ts`
- Create, a shared test module: `tests/hotkeys.tsx` (`Registrations` and `resetHotkeys`, which this task's two test files share; Step 3)
- Modify, a shared test module: `tests/open-app.ts` gains `field()`, the search combobox locator that Task 12's `tests/ui/search.browser.test.tsx` and this task's `tests/shortcuts/shortcuts.browser.test.tsx` both define; both import it and neither keeps its own copy, whatever the code blocks show.
- Test: `tests/shortcuts/shortcuts.browser.test.tsx`

**Interfaces:**
- Consumes: `useHotkeys`, `HotkeysProvider`, `useFormatForDisplay`, `useFormatForAria`, `HotkeyChord` from `@tanstack/react-hotkeys`; `SearchBox` from Task 12; `LayerSwitch`, `availableLayers`, `effectiveLayer` from Plan 03; `findFloor` from Task 3; the preferences of Task 6; `GameSymbol` from Task 8; `Button`, `Checkbox`, `Dialog`, `DialogContent`, `DialogTitle`, `DialogDescription` from Task 1.
- Produces, exactly as Plan 05 expects it:

  ```ts
  // src/shortcuts/registry.ts
  import type { HotkeyChord } from "@tanstack/react-hotkeys"
  export const shortcuts = [
    { id: "search", hotkey: "/" },
    { id: "searchPalette", hotkey: "Mod+K" },
    { id: "close", hotkey: "Escape" },
    { id: "layer", hotkey: "L" },
    { id: "filters", hotkey: "F" },
    { id: "floorDown", hotkey: "[" },
    { id: "floorUp", hotkey: "]" },
    { id: "help", hotkey: "?" },
  ] as const satisfies ReadonlyArray<{ readonly id: string; readonly hotkey: HotkeyChord }>
  export type ShortcutId = (typeof shortcuts)[number]["id"]

  // src/shortcuts/MapShortcuts.tsx: registers every entry once; an entry whose handler is undefined is registered disabled.
  export function MapShortcuts(props: {
    readonly handlers: Readonly<Record<ShortcutId, (() => void) | undefined>>
  }): null
  ```

  - `Mod` is Command on macOS and Control elsewhere. TypeScript rejects a misspelt key in the string form, which is why the registry uses strings.
  - Plan 05 adds `{ id: "quests", hotkey: "Q" }` to `shortcuts`, the key `shortcuts.quests`, the `quests` handler where the region page renders `<MapShortcuts>`, and the label in `ShortcutHelp`, whose `Record<ShortcutId, string>` makes a missing label a type error.
- Produces, from `src/shortcuts/useShortcutAria.ts`: `export function useShortcutAria(): (ids: ReadonlyArray<ShortcutId>) => string | undefined`. The returned function gives the `aria-keyshortcuts` value of those entries, joined by spaces, and `undefined` when none of them is registered, enabled and not suspended.
- The look of the shortcut list: the game's message dialog, as Task 13's (`docs/ui.md` sections 6.10 and 6.11). Each key is a key hint: `<kbd className="w3-key">` (Task 8's `frameKey`, the key cap of section 4.4) and its label. The single-key switch is a check box row of overlay 406: the row in `w3-sel-check` on keyboard focus with `w3-pulse-check`, Task 8's `checkOff` or `checkOn` symbol drawn as the box, `aria-hidden`, and the shadcn `Checkbox` kept for its role and name with its own box made transparent through `className` (section 6.2: the generated file is not edited).
- Modifies `src/routes/Design.tsx`: the `keys` group gets `keys/hint/rest` (one key hint), the `dialog` group `dialog/shortcuts/rest`, `dialog/checkRow/off`, `dialog/checkRow/on` and `dialog/checkRow/focus`. `tests/ui/design-page.browser.test.tsx`'s list of names gains them. A `…/focus` box holds its focus the way Task 1's boxes do: a descendant variant on the box, such as `[&_button]:w3-focus-held` (the utility `w3-focus-held` of `src/index.css`), never an `!` modifier.
- Produces, from `src/shortcuts/ShortcutHelp.tsx`: `export function ShortcutHelp(props: { readonly open: boolean; readonly onClose: () => void }): React.ReactNode`, a dialog that lists every registry entry with its label and key, and holds the switch for single-key shortcuts.
- Produces, in `src/state/preferences.ts`: `export const singleKeyShortcutsAtom = Atom.kvs({ runtime, key: "atlas.singleKeyShortcuts", schema: Schema.Boolean, defaultValue: () => true })`, beside the other preference atoms and with the same `runtime`.
- Modifies `src/ui/SearchBox.tsx` (Task 12): the document `keydown` effect for `/` is deleted; the shortcuts do its work. The props become:

  ```ts
  export function SearchBox(props: {
    readonly entries: ReadonlyArray<SearchEntry>
    readonly onChoose: (entry: SearchEntry) => void
    readonly ref?: Ref<HTMLInputElement> | undefined
    readonly keyShortcuts?: string | undefined
  }): React.ReactNode
  ```

  The `Input` gets `ref={props.ref}` and `aria-keyshortcuts={props.keyShortcuts}`. React 19 passes `ref` to a function component as a prop, and the shadcn `Input` hands it to the `<input>`.
- Modifies `src/map/LayerSwitch.tsx` (Plan 03): the props gain `readonly keyShortcuts?: string | undefined`, and the `<fieldset>` gets `aria-keyshortcuts={props.keyShortcuts}`.
- Produces, from `src/shortcuts/ShortcutsProvider.tsx`, the provider that the preference drives:

  ```tsx
  export function ShortcutsProvider(props: { readonly children: ReactNode }): React.ReactNode {
    const singleKeys = useAtomValue(singleKeyShortcutsAtom)
    return <HotkeysProvider suspendCharacterKeys={!singleKeys}>{props.children}</HotkeysProvider>
  }
  ```

- Modifies `src/App.tsx`: inside `<RegistryContext.Provider>`, the `Suspense` and the router are wrapped in `<ShortcutsProvider>`. The provider reads an atom, so it sits inside the registry's provider.

- Modifies `src/routes/Region.tsx`, in the loaded page:
  - `const searchField = useRef<HTMLInputElement>(null)`, `const ariaKeys = useShortcutAria()` and `const [helpOpen, setHelpOpen] = useState(false)`.
  - `<SearchBox ref={searchField} keyShortcuts={ariaKeys(["search", "searchPalette"])} …>`, the Filters button with `aria-keyshortcuts={ariaKeys(["filters"])}`, and `<LayerSwitch keyShortcuts={ariaKeys(["layer"])} …>`.
  - After the layer switch, a `Button variant="outline"` labelled `shortcuts.open`, with `aria-keyshortcuts={ariaKeys(["help"])}`, that calls `setHelpOpen(true)`; and `<ShortcutHelp open={helpOpen} onClose={() => setHelpOpen(false)} />`.
  - One `<MapShortcuts handlers={…}>`, with these handlers:

    | Id | Handler | `undefined` when |
    |---|---|---|
    | `search`, `searchPalette` | `() => searchField.current?.focus()` | never |
    | `close` | The first that applies: the card is shown, so `setSearch({ sel: undefined }, { replace: true })`; the filter panel is open, so close it; `search.sel` is set, so clear it in the same way | the preview is shown (Task 10's own Escape hides it), or none of the three applies |
    | `layer` | The page's layer change, the function `<LayerSwitch onChange>` gets, with the kind that follows the layer in effect in `availableLayers(manifest)`, wrapping round | fewer than two layers are available |
    | `filters` | Toggles the open state of the filter panel that the Filters button toggles | never |
    | `floorDown`, `floorUp` | `setSearch({ floor }, { replace: true })` with the ID of `open.interior.floors[open.number - 2]` or `[open.number]`, where `open` is the `findFloor` result the dialog shows | no floor is open, or there is no floor below or above |
    | `help` | `() => setHelpOpen(true)` | never |

  - Each Escape therefore closes one thing: an open dialog or result list handles it before any shortcut, then the preview, the card, the filter panel and the selection, in that order. Escape in the search field with its list closed empties the field (Task 12) and also runs `close`; this is deliberate, and the fourth test of Step 3 pins it. From 64 rem (1024 px, `lg:`, Task 11) the filter panel is always shown, so `F` changes nothing visible there.
- Catalog keys added: `shortcuts.heading` "Keyboard shortcuts", `shortcuts.open` "Show keyboard shortcuts", `shortcuts.description` "Single-key shortcuts do nothing while you type in a field.", `shortcuts.closeDialog` "Close", `shortcuts.singleKeys` "Single-key shortcuts", `shortcuts.search` "Go to the search field", `shortcuts.searchPalette` "Go to the search field, even from another field", `shortcuts.close` "Close the card or the filter panel, or clear the selection", `shortcuts.layer` "Switch to the next map layer", `shortcuts.filters` "Open or close the filter panel", `shortcuts.floorDown` "Floor below", `shortcuts.floorUp` "Floor above", `shortcuts.help` "Show this list".

- [ ] **Step 1: Install TanStack Hotkeys**

Run: `pnpm add @tanstack/react-hotkeys@0.35.0`
Expected: exits 0, and `package.json` has `"@tanstack/react-hotkeys": "0.35.0"` in `dependencies`. If pnpm refuses a version as younger than a day, add exactly the refused `<name>@<version>` entries (on 2026-12-08 they were `@tanstack/react-hotkeys@0.35.0` and `@tanstack/hotkeys@0.47.0`) to `minimumReleaseAgeExclude` in `pnpm-workspace.yaml`, stage that file with the commit, and say so in the report. pnpm prints `Packages awaiting approval: @tanstack/react-hotkeys skills`; the install has still succeeded. Name it in the report and leave the decision to the controller: do not run `pnpm approve` or `@tanstack/intent`, and do not edit `permissions`.

- [ ] **Step 2: Add the catalog keys**

Add the thirteen keys to `src/i18n/locales/en/ui.json`.

Run: `pnpm run i18n:types`
Expected: exits 0; of the two generated files only `src/i18n/resources.d.ts` is expected to change.

- [ ] **Step 3: Write the shared `tests/hotkeys.tsx` and the failing test `tests/shortcuts/shortcuts.browser.test.tsx`**

This test and Step 8's region tests both list the registrations and reset the hotkey singletons, so the two pieces live in one shared module (the Global Constraints):

```tsx
// Hotkey helpers shared by the browser tests. Runs in the browser; imports no app code.
import { HotkeyManager, KeyStateTracker, useHotkeyRegistrations } from "@tanstack/react-hotkeys"
import { cleanup } from "vitest-browser-react"

/** Lists every registration as `name:on` or `name:off`, sorted, in a paragraph with the test ID `registrations`. */
export function Registrations() {
  const names = useHotkeyRegistrations().map((registration) => `${registration.options.meta?.name ?? "?"}:${registration.options.enabled === false ? "off" : "on"}`)
  return <p data-testid="registrations">{names.toSorted().join(",")}</p>
}

/** Unmounts what the test rendered, then resets the hotkey singletons; the first line of `afterEach`. */
export const resetHotkeys = async (): Promise<void> => {
  await cleanup()
  HotkeyManager.resetInstance()
  KeyStateTracker.resetInstance()
}
```

```tsx
import { RegistryContext } from "@effect/atom-react"
import { type HotkeyPlatform, HotkeysProvider } from "@tanstack/react-hotkeys"
import { AtomRegistry } from "effect/reactivity"
import { type ReactNode, Suspense } from "react"
import { afterEach, beforeEach, expect, test } from "vitest"
import { page, userEvent } from "vitest/browser"
import { render } from "vitest-browser-react"
import "../../src/index.css"
import "../../src/i18n/i18n.ts"
import en from "../../src/i18n/locales/en/ui.json" with { type: "json" }
import type { SearchEntry } from "../../src/search/index.ts"
import { MapShortcuts } from "../../src/shortcuts/MapShortcuts.tsx"
import type { ShortcutId } from "../../src/shortcuts/registry.ts"
import { ShortcutHelp } from "../../src/shortcuts/ShortcutHelp.tsx"
import { SearchBox } from "../../src/ui/SearchBox.tsx"
import { Registrations, resetHotkeys } from "../hotkeys.tsx"

const ENTRIES: ReadonlyArray<SearchEntry> = [{ id: "fixture-land/RoadSign/fixture_crossing", text: "Fixture Crossing", kind: "feature" }]
const calls: Array<ShortcutId> = []
const record = (id: ShortcutId) => (): void => {
  calls.push(id)
}
const ALL: Readonly<Record<ShortcutId, (() => void) | undefined>> = {
  search: record("search"),
  searchPalette: record("searchPalette"),
  close: record("close"),
  layer: record("layer"),
  filters: record("filters"),
  floorDown: record("floorDown"),
  floorUp: record("floorUp"),
  help: record("help"),
}
beforeEach(() => {
  localStorage.clear()
})
afterEach(async () => {
  await resetHotkeys()
  calls.length = 0
})
const withKeys = (node: ReactNode, platform: HotkeyPlatform = "windows") =>
  render(
    <RegistryContext.Provider value={AtomRegistry.make()}>
      <HotkeysProvider defaultOptions={{ platform }}>
        <Suspense fallback={null}>{node}</Suspense>
        <Registrations />
      </HotkeysProvider>
    </RegistryContext.Provider>,
  )
const field = () => page.getByRole("combobox", { name: en.search.label })

test("MapShortcuts registers each entry once, and an entry without a handler as disabled", async () => {
  await withKeys(<MapShortcuts handlers={{ ...ALL, floorDown: undefined, floorUp: undefined }} />)
  await expect.element(page.getByTestId("registrations")).toHaveTextContent("close:on,filters:on,floorDown:off,floorUp:off,help:on,layer:on,search:on,searchPalette:on")
  await userEvent.keyboard("[[]")
  expect(calls).toEqual([])
})

test("each key calls its handler", async () => {
  await withKeys(<MapShortcuts handlers={ALL} />)
  await userEvent.keyboard("/{Control>}k{/Control}{Escape}lf[[]?")
  expect(calls).toEqual(["search", "searchPalette", "close", "layer", "filters", "floorDown", "floorUp", "help"])
})

test("the shortcuts fire while the map's element has focus", async () => {
  await withKeys(
    <>
      <div role="application" aria-label="map" tabIndex={0} style={{ width: 100, height: 100 }} />
      <MapShortcuts handlers={ALL} />
    </>,
  )
  const map = page.getByRole("application", { name: "map" })
  map.element().focus()
  await userEvent.keyboard("lf?{Escape}")
  expect(calls).toEqual(["layer", "filters", "help", "close"])
  await expect.element(map).toHaveFocus()
})

test("in the search field a single key is text, Mod+K and Escape still fire, and Escape yields to an open result list", async () => {
  await withKeys(
    <>
      <SearchBox entries={ENTRIES} onChoose={() => {}} />
      <MapShortcuts handlers={ALL} />
    </>,
  )
  await field().click()
  await userEvent.keyboard("l/f?[[]")
  await expect.element(field()).toHaveValue("l/f?[]")
  expect(calls).toEqual([])
  await userEvent.keyboard("{Control>}k{/Control}")
  expect(calls).toEqual(["searchPalette"])
  await userEvent.keyboard("{Escape}")
  expect(calls).toEqual(["searchPalette", "close"])
  await expect.element(field()).toHaveValue("")
  await field().fill("fixture")
  await expect.element(page.getByRole("listbox")).toBeVisible()
  await userEvent.keyboard("{Escape}")
  await expect.element(page.getByRole("listbox")).not.toBeInTheDocument()
  expect(calls).toEqual(["searchPalette", "close"])
})

test("the help lists every shortcut with its key, and its checkbox stores the choice", async () => {
  await withKeys(<ShortcutHelp open={true} onClose={() => {}} />)
  const help = page.getByRole("dialog", { name: en.shortcuts.heading })
  await expect.element(help).toBeVisible()
  const rows = [...help.element().querySelectorAll("dt")].map((term) => [term.textContent, term.nextElementSibling?.textContent])
  expect(rows).toEqual([
    [en.shortcuts.search, "/"],
    [en.shortcuts.searchPalette, "Ctrl+K"],
    [en.shortcuts.close, "Esc"],
    [en.shortcuts.layer, "L"],
    [en.shortcuts.filters, "F"],
    [en.shortcuts.floorDown, "["],
    [en.shortcuts.floorUp, "]"],
    [en.shortcuts.help, "?"],
  ])
  const box = page.getByRole("checkbox", { name: en.shortcuts.singleKeys })
  await expect.element(box).toBeChecked()
  await box.click()
  await expect.element(box).not.toBeChecked()
  expect(localStorage.getItem("atlas.singleKeyShortcuts")).toBe("false")
})

test("on macOS Mod+K is Command+K, and the help shows it so", async () => {
  await withKeys(
    <>
      <ShortcutHelp open={true} onClose={() => {}} />
      <MapShortcuts handlers={ALL} />
    </>,
    "mac",
  )
  const help = page.getByRole("dialog", { name: en.shortcuts.heading })
  await expect.element(help).toBeVisible()
  expect([...help.element().querySelectorAll("kbd")].map((key) => key.textContent)[1]).toBe("⌘ K")
  await userEvent.keyboard("{Control>}k{/Control}")
  expect(calls).toEqual([])
  await userEvent.keyboard("{Meta>}k{/Meta}")
  expect(calls).toEqual(["searchPalette"])
})

test("the components were compiled by React Compiler", () => {
  expect(ShortcutHelp.toString()).toContain("$[")
  expect(MapShortcuts.toString()).toContain("$[")
})
```

Notes for the expectations:

- `resetHotkeys` runs `cleanup` before the two resets: vitest-browser-react unmounts at the start of the next test, which is too late for a reset of the singletons.
- The fourth test still renders Task 12's `SearchBox`, whose `/` listener focuses the field; the test types inside the field, so the listener does not change its result. Step 7 removes the listener.

- [ ] **Step 4: Run the test to verify it fails**

Run: `pnpm test --project browser tests/shortcuts/shortcuts.browser.test.tsx`
Expected: FAIL, cannot find `../../src/shortcuts/MapShortcuts.tsx`.

- [ ] **Step 5: Write the registry, `MapShortcuts`, `useShortcutAria`, `ShortcutHelp` and the preference atom**

`src/shortcuts/registry.ts` is the block in the Interfaces above. The other three files, as they ran (with `useTranslation` in place of the stand-in):

```tsx
// src/shortcuts/MapShortcuts.tsx
import { useHotkeys } from "@tanstack/react-hotkeys"
import { type ShortcutId, shortcuts } from "./registry.ts"

export function MapShortcuts(props: { readonly handlers: Readonly<Record<ShortcutId, (() => void) | undefined>> }): null {
  useHotkeys(
    shortcuts.map((shortcut) => ({
      hotkey: shortcut.hotkey,
      callback: () => props.handlers[shortcut.id]?.(),
      options: { enabled: props.handlers[shortcut.id] !== undefined, meta: { name: shortcut.id } },
    })),
  )
  return null
}
```

```ts
// src/shortcuts/useShortcutAria.ts
import { useFormatForAria } from "@tanstack/react-hotkeys"
import { type ShortcutId, shortcuts } from "./registry.ts"

export function useShortcutAria(): (ids: ReadonlyArray<ShortcutId>) => string | undefined {
  const formatForAria = useFormatForAria()
  return (ids) => {
    const values = shortcuts
      .filter((shortcut) => ids.includes(shortcut.id))
      .flatMap((shortcut) => {
        const value = formatForAria(shortcut.hotkey)
        return value === undefined ? [] : [value]
      })
    return values.length === 0 ? undefined : values.join(" ")
  }
}
```

```tsx
// src/shortcuts/ShortcutHelp.tsx
import { useAtom } from "@effect/atom-react"
import { useFormatForDisplay } from "@tanstack/react-hotkeys"
import { useTranslation } from "react-i18next"
import { Button } from "../components/ui/button.tsx"
import { Checkbox } from "../components/ui/checkbox.tsx"
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "../components/ui/dialog.tsx"
import { singleKeyShortcutsAtom } from "../state/preferences.ts"
import { type ShortcutId, shortcuts } from "./registry.ts"

export function ShortcutHelp(props: { readonly open: boolean; readonly onClose: () => void }): React.ReactNode {
  const { t } = useTranslation()
  const formatForDisplay = useFormatForDisplay()
  const [singleKeys, setSingleKeys] = useAtom(singleKeyShortcutsAtom)
  const labels: Readonly<Record<ShortcutId, string>> = {
    search: t("shortcuts.search"),
    searchPalette: t("shortcuts.searchPalette"),
    close: t("shortcuts.close"),
    layer: t("shortcuts.layer"),
    filters: t("shortcuts.filters"),
    floorDown: t("shortcuts.floorDown"),
    floorUp: t("shortcuts.floorUp"),
    help: t("shortcuts.help"),
  }
  return (
    <Dialog
      open={props.open}
      onOpenChange={(next) => {
        if (!next) props.onClose()
      }}
    >
      {props.open ? (
        <DialogContent showCloseButton={false}>
          <DialogTitle>{t("shortcuts.heading")}</DialogTitle>
          <DialogDescription>{t("shortcuts.description")}</DialogDescription>
          <dl className="grid grid-cols-[1fr_auto] gap-x-4 gap-y-1">
            {shortcuts.map((shortcut) => (
              <div key={shortcut.id} className="contents">
                <dt>{labels[shortcut.id]}</dt>
                <dd>
                  <kbd dir="ltr">{formatForDisplay(shortcut.hotkey)}</kbd>
                </dd>
              </div>
            ))}
          </dl>
          <label className="flex items-center gap-2">
            <Checkbox checked={singleKeys} onCheckedChange={(checked) => setSingleKeys(checked === true)} />
            <span>{t("shortcuts.singleKeys")}</span>
          </label>
          <Button onClick={() => props.onClose()}>{t("shortcuts.closeDialog")}</Button>
        </DialogContent>
      ) : null}
    </Dialog>
  )
}
```

- The code is the behaviour that ran in the prototype. The look of the Interfaces (the game's message dialog, `<kbd className="w3-key">`, the check box row with `checkOff` or `checkOn`) is added to it; the tests above read roles, names and text, so the look changes none of them.
- The `Checkbox` reports `boolean | "indeterminate"`, hence `checked === true`.
- The dialog's root stays mounted and its content renders only while open, as in `InteriorDialog`, so that it returns focus when it closes.
- Add `singleKeyShortcutsAtom` to `src/state/preferences.ts` as given in the Interfaces.

- [ ] **Step 6: Run the test to verify it passes**

Run: `pnpm test --project browser tests/shortcuts/shortcuts.browser.test.tsx`
Expected: 7 tests pass.

- [ ] **Step 7: Move the slash key out of `SearchBox` and name the keys on the controls**

In `tests/ui/search.browser.test.tsx` (Task 12), delete `<button>elsewhere</button>` from `mount` and replace the test "the slash key focuses the field from elsewhere and is an ordinary character inside it" with:

```tsx
test("the slash key is an ordinary character in the field", async () => {
  await mount()
  await field().click()
  await userEvent.keyboard("a/b")
  await expect.element(field()).toHaveValue("a/b")
})
```

Then change `src/ui/SearchBox.tsx` and `src/map/LayerSwitch.tsx` as the Interfaces say.

Run: `pnpm test --project browser tests/ui/search.browser.test.tsx tests/shortcuts`
Expected: 8 tests pass in `search.browser.test.tsx` and 7 in `shortcuts.browser.test.tsx`.

- [ ] **Step 8: Add the failing region tests to `tests/routes/region-interiors.browser.test.tsx`**

Import `HotkeysProvider` from `@tanstack/react-hotkeys`, and `Registrations` and `resetHotkeys` from `../hotkeys.tsx` (Step 3). Make this the first line of `afterEach`:

```tsx
  await resetHotkeys()
```

Replace `open` with `mount` and `open` below, keeping the comment on `open`, and add the helpers and the tests. This `mount` renders the app inside a provider, which `openApp` cannot do, so the file imports `App` from `src/App.tsx`, `createAppRouter` from `src/router.tsx`, `AtomRegistry` from `effect/reactivity` and `render` from `vitest-browser-react` for it:

```tsx
const mount = (url: string) => {
  history.replaceState(null, "", url)
  return render(
    <HotkeysProvider defaultOptions={{ platform: "windows" }}>
      <App router={createAppRouter()} registry={AtomRegistry.make()} />
      <Registrations />
    </HotkeysProvider>,
  )
}
const open = async (url: string): Promise<void> => {
  await mount(url)
  await expect.element(page.getByText(fill(en.filters.showing, { visible: 3, total: 3 }))).toBeVisible()
  await quiet()
}
const registrations = () => page.getByTestId("registrations")
const searchField = () => page.getByRole("combobox", { name: en.search.label })
const layerSwitch = () => page.getByRole("group", { name: en.map.layerSwitch })
const blur = (): void => {
  if (document.activeElement instanceof HTMLElement) document.activeElement.blur()
}
const registered = (on: ReadonlyArray<string>): string =>
  ["close", "filters", "floorDown", "floorUp", "help", "layer", "search", "searchPalette"].map((id) => `${id}:${on.includes(id) ? "on" : "off"}`).join(",")
const UNLESS_FLOORS = ["filters", "help", "layer", "search", "searchPalette"]

test("/ and Ctrl+K go to the search field, and keys typed there stay text", async () => {
  await open("/fixture-land?x=-100&y=-150&res=0.5")
  await userEvent.keyboard("/")
  await expect.element(searchField()).toHaveFocus()
  await expect.element(searchField()).toHaveValue("")
  await userEvent.keyboard("l?f")
  await expect.element(searchField()).toHaveValue("l?f")
  await expect.element(page.getByRole("dialog")).not.toBeInTheDocument()
  expect(param("layer")).toBeNull()
  blur()
  await userEvent.keyboard("{Control>}k{/Control}")
  await expect.element(searchField()).toHaveFocus()
})

test("L switches to the next layer and replaces the history entry", async () => {
  await open("/fixture-land?x=-100&y=-150&res=0.5")
  const entries = history.length
  await userEvent.keyboard("l")
  await expect.poll(() => param("layer")).toBe("outdoor")
  await expect.element(layerSwitch().getByRole("status")).toHaveTextContent(en.map.layer.outdoor)
  await userEvent.keyboard("l")
  await expect.poll(() => param("layer")).toBe("regional")
  expect(history.length).toBe(entries)
})

test("on a phone F opens and closes the filter panel, and Escape closes the card first, then the panel", async () => {
  await page.viewport(390, 844)
  await mount(`/fixture-land?x=-108&y=-100&res=0.5&sel=${MOUTH}`)
  await expect.element(card()).toBeVisible()
  const button = page.getByRole("button", { name: en.filters.heading })
  await expect.element(button).toHaveAttribute("aria-keyshortcuts", "F")
  await userEvent.keyboard("f")
  await expect.element(button).toHaveAttribute("aria-expanded", "true")
  await userEvent.keyboard("f")
  await expect.element(button).toHaveAttribute("aria-expanded", "false")
  await userEvent.keyboard("f")
  await expect.element(button).toHaveAttribute("aria-expanded", "true")
  await userEvent.keyboard("{Escape}")
  await expect.element(card()).not.toBeInTheDocument()
  await expect.poll(() => param("sel")).toBeNull()
  await expect.element(button).toHaveAttribute("aria-expanded", "true")
  await userEvent.keyboard("{Escape}")
  await expect.element(button).toHaveAttribute("aria-expanded", "false")
  await expect.element(registrations()).toHaveTextContent(registered(UNLESS_FLOORS))
})

test("[ and ] change the floor of the open interior and stop at the ends; Escape closes only the dialog", async () => {
  await open(`/fixture-land?x=-100&y=-150&res=0.5&sel=${DOOR}&floor=house.1`)
  await expect.element(dialog("Entrance")).toBeVisible()
  await expect.element(registrations()).toHaveTextContent(registered(["close", "floorUp", ...UNLESS_FLOORS]))
  const entries = history.length
  await userEvent.keyboard("]]")
  await expect.poll(() => param("floor")).toBe("house.2")
  await expect.element(floorButton(2)).toHaveAttribute("aria-pressed", "true")
  await expect.element(registrations()).toHaveTextContent(registered(["close", "floorDown", ...UNLESS_FLOORS]))
  await userEvent.keyboard("[[")
  await expect.poll(() => param("floor")).toBe("house.1")
  expect(history.length).toBe(entries)
  await userEvent.keyboard("{Escape}")
  await expect.element(page.getByRole("dialog")).not.toBeInTheDocument()
  expect(param("sel")).toBe(DOOR)
  await expect.element(card()).toBeVisible()
})

test("? lists every shortcut, and Escape closes only the list", async () => {
  await open(`/fixture-land?x=-108&y=-100&res=0.5&sel=${MOUTH}`)
  await userEvent.keyboard("?")
  const help = page.getByRole("dialog", { name: en.shortcuts.heading })
  await expect.element(help).toBeVisible()
  expect([...help.element().querySelectorAll("kbd")].map((key) => key.textContent)).toEqual(["/", "Ctrl+K", "Esc", "L", "F", "[", "]", "?"])
  await userEvent.keyboard("{Escape}")
  await expect.element(page.getByRole("dialog")).not.toBeInTheDocument()
  expect(param("sel")).toBe(MOUTH)
})

test("turning single-key shortcuts off keeps Ctrl+K and Escape, and the controls name only those", async () => {
  await open(`/fixture-land?x=-108&y=-100&res=0.5&sel=${MOUTH}`)
  await page.getByRole("button", { name: en.shortcuts.open }).click()
  const box = page.getByRole("checkbox", { name: en.shortcuts.singleKeys })
  await box.click()
  await expect.element(box).not.toBeChecked()
  expect(localStorage.getItem("atlas.singleKeyShortcuts")).toBe("false")
  await page.getByRole("dialog", { name: en.shortcuts.heading }).getByRole("button", { name: en.shortcuts.closeDialog }).click()
  await expect.element(page.getByRole("dialog")).not.toBeInTheDocument()
  await expect.element(searchField()).toHaveAttribute("aria-keyshortcuts", "Control+K")
  expect(layerSwitch().element().hasAttribute("aria-keyshortcuts")).toBe(false)
  blur()
  await userEvent.keyboard("/l?")
  await expect.element(searchField()).not.toHaveFocus()
  await expect.element(page.getByRole("dialog")).not.toBeInTheDocument()
  expect(param("layer")).toBeNull()
  await userEvent.keyboard("{Control>}k{/Control}")
  await expect.element(searchField()).toHaveFocus()
  blur()
  await userEvent.keyboard("{Escape}")
  await expect.poll(() => param("sel")).toBeNull()
})

test("a stored choice of off is read when the page opens", async () => {
  localStorage.setItem("atlas.singleKeyShortcuts", "false")
  await open("/fixture-land?x=-100&y=-150&res=0.5")
  await expect.element(searchField()).toHaveAttribute("aria-keyshortcuts", "Control+K")
  expect(layerSwitch().element().hasAttribute("aria-keyshortcuts")).toBe(false)
})

test("each shortcut is registered once, and the controls name their keys", async () => {
  await open(`/fixture-land?x=-108&y=-100&res=0.5&sel=${MOUTH}`)
  await expect.element(registrations()).toHaveTextContent(registered(["close", ...UNLESS_FLOORS]))
  await expect.element(searchField()).toHaveAttribute("aria-keyshortcuts", "/ Control+K")
  await expect.element(page.getByRole("button", { name: en.shortcuts.open })).toHaveAttribute("aria-keyshortcuts", "?")
  await expect.element(layerSwitch()).toHaveAttribute("aria-keyshortcuts", "L")
})
```

Notes for the expectations:

- The probe is a `<p>`, not an `<output>`, because an `<output>` has the role `status`, which the layer switch's value already has.
- The phone test uses `mount`, because `open` waits for the filter panel's text, which a phone hides until the panel opens. The Filters button is not displayed from 64 rem, so its `aria-keyshortcuts` is checked on the phone.
- A registration list is compared whole: `toHaveTextContent` with a string matches the element's whole text in Vitest 5.
- The house's two floors are `house.1` and `house.2`, so `]` at floor 2 and `[` at floor 1 have no handler, which the registration list shows.

Run: `pnpm test --project browser tests/routes/region-interiors.browser.test.tsx`
Expected: FAIL: the new tests find no shortcut registered (the probe is empty) and the search field has no `aria-keyshortcuts`.

- [ ] **Step 9: Wire the shortcuts into `App.tsx` and `Region.tsx`**

Write `src/shortcuts/ShortcutsProvider.tsx` as the Interfaces show it, with `useAtomValue` from `@effect/atom-react`, `HotkeysProvider` from `@tanstack/react-hotkeys`, `ReactNode` as a type from `react` and `singleKeyShortcutsAtom` from `../state/preferences.ts`. Then wrap the router in `src/App.tsx` and wire `Region.tsx` as the Interfaces say.

- [ ] **Step 10: Run the browser tests**

Run: `pnpm test --project browser tests/routes tests/interiors tests/ui tests/shortcuts`
Expected: 16 tests pass in `region-interiors.browser.test.tsx`, 11 in `region-pins.browser.test.tsx` and 21 in `region.browser.test.tsx`; 3 and 9 in `tests/interiors`; 8 in `search.browser.test.tsx`; 7 in `shortcuts.browser.test.tsx`; the other files in `tests/ui` as before. Run `region-interiors.browser.test.tsx` three times in a row; all three runs must pass.

- [ ] **Step 11: Add the end-to-end test**

Add to `e2e/interiors.spec.ts`:

```ts
test("the slash key focuses the search field once the page has loaded", async ({ page }) => {
  await page.goto("/fixture-land")
  const field = page.getByRole("combobox", { name: en.search.label })
  await expect(field).toBeVisible()
  await page.keyboard.press("/")
  await expect(field).toBeFocused()
  await expect(field).toHaveValue("")
})
```

Run: `pnpm run data:fixtures && pnpm run build && pnpm run test:e2e`
Expected: 7 tests pass: the five of Plans 01 to 03 and the two in `e2e/interiors.spec.ts`.

- [ ] **Step 12: Check the shortcuts against `docs/ui.md`**

`docs/ui.md` already lists the shortcut list (sections 6.1 and 6.11) and every key binding (section 6.12, Plan 05's `Q` row included); this task does not edit it. Compare the registry, the help list and the Tab order with the table of section 6.12, row by row. A difference is a finding to report to the controller, not a change to `docs/ui.md`.

- [ ] **Step 13: Run the checks and commit**

Run: `pnpm check`
Expected: exits 0.

```bash
git add package.json pnpm-lock.yaml src tests/hotkeys.tsx tests/open-app.ts tests/shortcuts tests/ui/search.browser.test.tsx tests/ui/design-page.browser.test.tsx tests/routes/region-interiors.browser.test.tsx e2e/interiors.spec.ts
git commit -m "feat: add keyboard shortcuts with a help list and a switch for single keys"
```

---

### Task 16: Fidelity in the real app

The owner asked for every icon and element to be as close to the game's original as possible, proven by image differences. The prototype proved it for its own code ([`docs/ui.md`](../../ui.md), section 11). This task proves it for the app: a local check renders the built app's pins and elements, compares them with reference renders of the game's originals by the method and thresholds of section 11, writes the numbers into section 11, and writes the pictures for the owner to a git-ignored folder.

The check needs the game and the reference renders, which are game artwork and never enter the repository. It runs on a machine that has both, as the real-game extraction test does. Without them it prints that it was skipped and exits 0, so CI never runs it. The metric code is tested in CI with synthetic images.

Prototype: the method is the prototype harness's (`proto-w3`, `fidelity/metrics.ts`), whose numbers are section 11. `ssim.js` 5.0.1 (MIT, published 2026-12-05, no dependencies, ships its types) gave those SSIM numbers with the options below. `sharp` 0.35.6 and `playwright` 1.65.2 are already in the repository.

**Files:**
- Create: `tools/fidelity/image.ts`, `tools/fidelity/metrics.ts`, `tools/fidelity/manifest.ts`, `tools/fidelity/sheets.ts`, `tools/fidelity/run.ts`
- Modify: `package.json`, `pnpm-lock.yaml`, `docs/ui.md`, `docs/stack.md`
- Test: `tests/fidelity/metrics.test.ts`, `tests/fidelity/manifest.test.ts`

**Interfaces:**
- Consumes: the `data-fidelity` boxes of `/design` (Tasks 1, 8, 9, 11 to 15); `runExtract` is not called: the step runs the extractor's command line.
- Produces, from `tools/fidelity/image.ts`:

  ```ts
  export interface Rgba { readonly width: number; readonly height: number; readonly data: Uint8Array }
  export interface Box { readonly x: number; readonly y: number; readonly width: number; readonly height: number }
  export function blank(width: number, height: number, fill?: readonly [number, number, number, number]): Rgba
  export function readPng(file: string): Promise<Rgba>          // sharp(file).ensureAlpha().raw()
  export function decodePng(bytes: Uint8Array): Promise<Rgba>
  export function writePng(file: string, image: Rgba): Promise<void>
  export function crop(image: Rgba, box: Box): Rgba
  export function padTo(image: Rgba, width: number, height: number): Rgba   // transparent, at the top left
  export function over(image: Rgba, background: readonly [number, number, number]): Rgba
  export function borderMedian(image: Rgba): readonly [number, number, number]
  ```

- Produces, from `tools/fidelity/metrics.ts`, the method of section 11:

  ```ts
  export const PIXEL = 24
  export const SCREENSHOT = { pixel: 48, share: 0.2, ssim: 0.8 } as const
  export const MODEL_FAULT = { pixel: 24, share: 0.03, ssim: 0.995 } as const
  export const CALIBRATION_MARGIN = { share: 0.02, ssim: 0.005 } as const
  export interface CompareOptions {
    readonly pixel: number
    readonly align: "anchor" | "search"
    readonly radius: number
    readonly background: readonly [number, number, number]
    readonly opaque: boolean
  }
  export interface Metrics {
    readonly offset: readonly [number, number]
    readonly inked: number
    readonly differing: number
    readonly share: number
    readonly ssim: number
    readonly window: Box
  }
  export interface Comparison { readonly metrics: Metrics; readonly reference: Rgba; readonly app: Rgba; readonly heat: Rgba }
  export type Judgement =
    | { readonly _tag: "Fixed"; readonly pixel: number; readonly share: number; readonly ssim: number }
    | { readonly _tag: "Calibrated"; readonly pixel: number; readonly calibration: { readonly share: number; readonly ssim: number } }
  export function compare(reference: Rgba, app: Rgba, options: CompareOptions): Comparison
  export function judge(metrics: Pick<Metrics, "share" | "ssim">, judgement: Judgement): ReadonlyArray<string>
  ```

  - `compare` pads both images to the larger width and height. Channels are compared premultiplied by alpha, so two transparent pixels are equal whatever their colour.
  - Registration: the whole-pixel shift of the app's image within `radius` on each axis with the least sum of absolute premultiplied differences; a tie goes to the shorter shift. `offset` is that shift. `"anchor"` measures at no shift (an element is where the app places it); `"search"` measures at `offset` (a crop of a screenshot, whose place is not exact).
  - A pixel differs when its largest channel difference, alpha included, is above `pixel`. `inked` counts the pixels where either image has alpha above 0; `share` is `differing / inked`, and 0 when `inked` is 0.
  - With `opaque` (a screenshot reference), the app's image is put over `background` after the shift, and only its footprint is compared: the pixels where its alpha is above 0, grown by 2 px. The reference's terrain and labels around it are not counted.
  - SSIM is `ssim(a, b, { ssim: "gaussian", downsample: false, windowSize: Math.min(11, width, height), bitDepth: 8, k1: 0.01, k2: 0.03, rgb2grayVersion: "integer" }).mssim` from `ssim.js`, over the compared window with both images put over `background`; 1 when the window is narrower than 3 px.
  - `heat` colours each pixel's largest difference from black through blue, red and yellow to white.
  - `judge` returns the failures as text, empty when within. `Fixed`: share at most `share` and SSIM at least `ssim`. `Calibrated`: share at most the calibration's share plus `CALIBRATION_MARGIN.share`, and SSIM at least the calibration's SSIM minus `CALIBRATION_MARGIN.ssim`.

- Produces, from `tools/fidelity/manifest.ts`, the form of the reference folder:

  ```ts
  export const FidelityRatio = Schema.Literals([1, 2, 3])
  const BoxSchema = Schema.Struct({ x: Schema.Finite, y: Schema.Finite, width: Schema.Finite, height: Schema.Finite })
  export const FidelityTarget = Schema.TaggedUnion({
    Box: { name: Schema.String },                                      // a data-fidelity name on /design
    Screen: { path: Schema.String, crop: BoxSchema },                  // a region of an app page at 1920 × 1080, CSS px
  })
  export const FidelityJudgement = Schema.TaggedUnion({
    Fixed: { pixel: Schema.Int, share: Schema.Finite, ssim: Schema.Finite },
    Calibrated: { pixel: Schema.Int, calibration: Schema.Record(Schema.Literals(["1", "2", "3"]), Schema.Struct({ share: Schema.Finite, ssim: Schema.Finite })) },
  })
  export const FidelityEntry = Schema.Struct({
    id: Schema.String,
    group: Schema.String,
    /** A PNG in the folder; `{ratio}` is replaced by 1, 2 or 3. */
    reference: Schema.String,
    ratios: Schema.NonEmptyArray(FidelityRatio),
    target: FidelityTarget,
    align: Schema.Literals(["anchor", "search"]),
    radius: Schema.Int,
    judgement: FidelityJudgement,
    /** A known open item: its numbers are reported under "open" with this text, never as within. */
    open: Schema.optionalKey(Schema.String),
  })
  export const FidelityManifest = Schema.Struct({ version: Schema.Literal(1), entries: Schema.Array(FidelityEntry) })
  export function loadManifest(folder: string): Promise<FidelityManifest>
  ```

  - `loadManifest` reads `<folder>/manifest.json` with `Schema.decodeEffect(Schema.fromJsonString(FidelityManifest))`. It rejects two entries with one `id`, a `Calibrated` entry without the numbers of one of its ratios, and a reference file that does not exist for one of its ratios, each with the entry's `id` in the message.
  - Groups follow section 11.1 with the prefix `app`: `app pins map`, `app pins legend`, `app bitmap and text pins map`, `app bitmap and text pins legend`, `app ui parts vs JPEXS` (JPEXS is the JPEXS Free Flash Decompiler, version 26.6.0, which section 11 uses), `app composites vs model render`, `app screenshot map pins`, `app screens`. Each entry against a JPEXS or model render is `Calibrated` with the calibration numbers of section 11 for the same element; each against a screenshot is `Fixed` with `SCREENSHOT`.
  - The reference folder is made outside the repository from the game: the reference renders of section 11 (the extraction's renderer validated against JPEXS 26.6.0, JPEXS renders, crops of the game's screenshots) and their calibration numbers. The fidelity prototype's harness writes exactly these. `ATLAS_FIDELITY_REFERENCE` names the folder, which is `reference/fidelity-reference/`, made from the git-ignored `reference/ui-reference/`. It is never `reference/fidelity`, the default `--out`, which the run empties.
  - The baselines are the app as it is after Task 8's last commit (`01f25a6`): its tab row, vignette and interface elements, with Tasks 9 to 15 on top. The ledger also records the shell as it was after 43c346e; the run compares only the current app.

- Produces, from `tools/fidelity/sheets.ts`:
  - `triptych(comparison, caption): Promise<Uint8Array>`: the reference, the app's image and the heat map side by side at their pixel size on a checkerboard, 8 px apart, with the caption (id, ratio, share, SSIM, result) under them, rendered with sharp from an SVG text layer.
  - `contactSheet(triptychs): Promise<Uint8Array>`: the triptychs of one group and ratio in rows, at most 1920 px wide.

- Produces, from `tools/fidelity/run.ts`: `node tools/fidelity/run.ts --base-url <origin> [--out <folder>] [--group <regular expression>]`, run through the script `"fidelity": "node tools/fidelity/run.ts"`.
  - When `ATLAS_GAME_ROOT` or `ATLAS_FIDELITY_REFERENCE` is not set, it prints `fidelity skipped: set ATLAS_GAME_ROOT and ATLAS_FIDELITY_REFERENCE` and exits 0.
  - `--out` defaults to `reference/fidelity`, which `.gitignore` already covers through `reference/`. The folder is emptied first.
  - Per ratio 1, 2 and 3: a Chromium context of 1920 × 1080 CSS px at that device scale factor. It opens `/design`, waits for `document.fonts.ready` and every image to be decoded, and makes `html`, `body` and `main` transparent, so each box is captured with its own alpha (`locator.screenshot({ omitBackground: true, animations: "disabled" })`). A `Screen` target opens its path, waits until the map (role `application`, name `map.label` of the English catalog) is visible and the network is idle, and captures its crop. Each capture is compared with `compare` and judged with `judge`.
  - Coverage: every `pins/…`, `frames/…` and `symbols/…` box on `/design` must have an entry for each ratio. A box without one is listed as "not compared" and fails the run, so a new symbol or element cannot slip past the check.
  - It writes `results.json` (every entry, ratio and number), `results.md` (the tables of section 11.6 below), one triptych per entry and ratio under `<group>/`, one contact sheet per group and ratio under `sheets/`, and full-page screenshots of `/design` and of the region page at the start camera under `screens/`, at each ratio: the pictures for the owner.
  - The exit code is 1 when an entry is outside its thresholds and has no `open`, or a box is not compared. An entry with `open` is counted as open and shown with its numbers and its text.

- QuestReturn's drop shadow is the one known open item (sections 7.5, 11.2 and 13). Its entries carry `open` with the text: "QuestReturn's drop shadow: JPEXS draws this filter differently under a text field than under a shape, and neither JPEXS's blur nor the canvas's is known to be Scaleform's; a capture of the running game would settle it." Its thresholds are those of every other symbol; the shadow is not hidden by a wider one, and its numbers are written into section 11.6 as they come out.
- QuestAvailableBaW's glow is the file's `Filter` layer (Task 7), drawn by Task 9's box blur like QuestReturn's shadow. Section 11.2's numbers for that symbol were measured on the prototype, whose canvas added the glow from a table of its own; this run is the first measurement of the glow the file carries. Its entries carry no `open`: outside its thresholds it is a fault in the app's drawing, like any other entry.

- [ ] **Step 1: Add the dependency**

Run: `pnpm add -D --save-exact ssim.js@5.0.1`
Expected: exits 0, and `package.json` lists `"ssim.js": "5.0.1"` without a range. If pnpm refuses it as younger than a day, the rule of Task 1, Step 1 applies.

Add the script `"fidelity": "node tools/fidelity/run.ts"` to `package.json`.

- [ ] **Step 2: Write the failing test `tests/fidelity/metrics.test.ts`**

```ts
import { expect, test } from "vitest"
import { blank, type Rgba } from "../../tools/fidelity/image.ts"
import { CALIBRATION_MARGIN, type CompareOptions, MODEL_FAULT, PIXEL, SCREENSHOT, compare, judge } from "../../tools/fidelity/metrics.ts"

type Colour = readonly [number, number, number, number]
const paint = (image: Rgba, size: number, at: readonly [number, number], colour: Colour): Rgba => {
  for (let y = at[1]; y < at[1] + size; y++) for (let x = at[0]; x < at[0] + size; x++) image.data.set(colour, (y * image.width + x) * 4)
  return image
}
const square = (at: readonly [number, number], colour: Colour): Rgba => paint(blank(20, 20), 10, at, colour)
const WHITE: Colour = [255, 255, 255, 255]
const OPTIONS: CompareOptions = { pixel: PIXEL, align: "anchor", radius: 2, background: [138, 115, 80], opaque: false }

test("the thresholds are section 11's", () => {
  expect([PIXEL, SCREENSHOT, MODEL_FAULT, CALIBRATION_MARGIN]).toEqual([
    24,
    { pixel: 48, share: 0.2, ssim: 0.8 },
    { pixel: 24, share: 0.03, ssim: 0.995 },
    { share: 0.02, ssim: 0.005 },
  ])
})

test("an image against itself has no differing pixel and an SSIM of 1", () => {
  const { metrics } = compare(square([5, 5], WHITE), square([5, 5], WHITE), OPTIONS)
  expect([metrics.inked, metrics.differing, metrics.share, metrics.offset]).toEqual([100, 0, 0, [0, 0]])
  expect(metrics.ssim).toBeCloseTo(1, 6)
})

test("a pixel differs above the threshold, and transparent pixels are equal whatever their colour", () => {
  const near = compare(square([5, 5], WHITE), square([5, 5], [231, 255, 255, 255]), OPTIONS).metrics
  const far = compare(square([5, 5], WHITE), square([5, 5], [230, 255, 255, 255]), OPTIONS).metrics
  const clear = compare(square([5, 5], [255, 0, 0, 0]), square([5, 5], [0, 0, 255, 0]), OPTIONS).metrics
  expect([near.differing, far.differing, far.share, clear.inked, clear.share]).toEqual([0, 100, 1, 0, 0])
})

test("an anchored element is measured where it is placed, a searched one where it fits best", () => {
  const anchored = compare(square([5, 5], WHITE), square([6, 5], WHITE), OPTIONS).metrics
  const searched = compare(square([5, 5], WHITE), square([6, 5], WHITE), { ...OPTIONS, align: "search" }).metrics
  expect([anchored.offset, anchored.differing, searched.offset, searched.differing]).toEqual([[-1, 0], 20, [-1, 0], 0])
})

test("against an opaque reference only the app's footprint is compared", () => {
  const reference = paint(paint(blank(20, 20, [138, 115, 80, 255]), 10, [5, 5], WHITE), 2, [0, 0], [0, 0, 0, 255])
  const { metrics } = compare(reference, square([5, 5], WHITE), { ...OPTIONS, pixel: 48, opaque: true })
  // the 10 px square grown by 2 px on each side; the dark mark in the corner is outside it
  expect([metrics.inked, metrics.differing]).toEqual([196, 0])
})

test("a calibrated entry may be 2 points of share and 0.005 of SSIM worse than its calibration, and no more", () => {
  const calibrated = { _tag: "Calibrated", pixel: 24, calibration: { share: 0.05, ssim: 0.9 } } as const
  const failures = [
    judge({ share: 0.069, ssim: 0.9 }, calibrated),
    judge({ share: 0.071, ssim: 0.9 }, calibrated),
    judge({ share: 0.05, ssim: 0.8951 }, calibrated),
    judge({ share: 0.05, ssim: 0.8949 }, calibrated),
  ]
  expect(failures.map((list) => list.length)).toEqual([0, 1, 0, 1])
  expect(judge({ share: 0.2, ssim: 0.8 }, { _tag: "Fixed", ...SCREENSHOT })).toEqual([])
  expect(judge({ share: 0.21, ssim: 0.8 }, { _tag: "Fixed", ...SCREENSHOT })).toHaveLength(1)
})
```

- [ ] **Step 3: Write the failing test `tests/fidelity/manifest.test.ts`**

The PNGs are synthetic, written by the test into a temporary folder; no game artwork.

```ts
import { mkdirSync, writeFileSync } from "node:fs"
import { dirname, join } from "node:path"
import sharp from "sharp"
import { expect, test } from "vitest"
import { loadManifest } from "../../tools/fidelity/manifest.ts"
import { tempDir } from "../extraction/helpers.ts"

const png = () => sharp({ create: { width: 2, height: 2, channels: 4, background: { r: 0, g: 0, b: 0, alpha: 0 } } }).png().toBuffer()
const ENTRY = {
  id: "pins/Whetstone/map",
  group: "app pins map",
  reference: "pins/Whetstone-map@{ratio}.png",
  ratios: [1, 2],
  target: { _tag: "Box", name: "pins/Whetstone/map" },
  align: "anchor",
  radius: 2,
  judgement: { _tag: "Calibrated", pixel: 24, calibration: { "1": { share: 0.05, ssim: 0.9 }, "2": { share: 0.04, ssim: 0.92 } } },
}
const folderWith = async (entries: ReadonlyArray<unknown>, files: ReadonlyArray<string>): Promise<string> => {
  // removed when the test file ends (Global Constraints: never mkdtempSync)
  const folder = tempDir("fidelity-")
  writeFileSync(join(folder, "manifest.json"), JSON.stringify({ version: 1, entries }))
  for (const file of files) {
    const path = join(folder, file)
    mkdirSync(dirname(path), { recursive: true })
    writeFileSync(path, await png())
  }
  return folder
}
const BOTH = ["pins/Whetstone-map@1.png", "pins/Whetstone-map@2.png"]

test("a folder with its manifest and every reference loads", async () => {
  const manifest = await loadManifest(await folderWith([ENTRY], BOTH))
  expect(manifest.entries.map((entry) => entry.id)).toEqual(["pins/Whetstone/map"])
})

test("two entries with one ID, a missing calibration and a missing file are refused by name", async () => {
  await expect(loadManifest(await folderWith([ENTRY, ENTRY], BOTH))).rejects.toThrow("pins/Whetstone/map")
  const noCalibration = { ...ENTRY, judgement: { _tag: "Calibrated", pixel: 24, calibration: { "1": { share: 0.05, ssim: 0.9 } } } }
  await expect(loadManifest(await folderWith([noCalibration], BOTH))).rejects.toThrow("pins/Whetstone/map")
  await expect(loadManifest(await folderWith([ENTRY], BOTH.slice(0, 1)))).rejects.toThrow("pins/Whetstone/map")
})
```

- [ ] **Step 4: Run the tests to verify they fail**

Run: `pnpm test tests/fidelity`
Expected: FAIL, cannot find `../../tools/fidelity/image.ts`, `metrics.ts` and `manifest.ts`.

- [ ] **Step 5: Write `tools/fidelity/image.ts`, `metrics.ts`, `manifest.ts`, `sheets.ts` and `run.ts`**

As the Interfaces say. `run.ts` imports nothing from `src/` except the English catalog for the map's name, with `import en from "../../src/i18n/locales/en/ui.json" with { type: "json" }`, as `tools/review/layer-shots.ts` does.

- [ ] **Step 6: Run the tests to verify they pass**

Run: `pnpm test tests/fidelity`
Expected: 6 tests in `metrics.test.ts` and 2 in `manifest.test.ts` pass.

Run: `pnpm run fidelity -- --base-url http://localhost:4173` in a shell without the two variables.
Expected: prints `fidelity skipped: set ATLAS_GAME_ROOT and ATLAS_FIDELITY_REFERENCE` and exits 0.

- [ ] **Step 7: Run the check against the game**

On the machine with the game and the reference folder, with `ATLAS_GAME_ROOT` and `ATLAS_FIDELITY_REFERENCE` set:

```bash
node tools/extract/cli.ts --game-root "$ATLAS_GAME_ROOT"
pnpm run build
pnpm run preview
```

Leave the preview running and, in a second shell:

Run: `pnpm run fidelity -- --base-url http://localhost:4173`
Expected: one line per group and ratio, `<group> @<ratio>: within <n> of <m>, open <k>`, then exit 0. A box listed as "not compared" gets its entry in the reference folder; an entry outside its thresholds is a fault in the app's drawing, fixed in the task's code, never by a wider threshold. QuestReturn's entries are listed as open with their numbers. Stop the preview.

If either variable cannot be set on the machine running the plan, the task is not done: stop and report it to the controller. The numbers of Step 8 come only from a run.

- [ ] **Step 8: Write the numbers into `docs/ui.md`**

- Add section "11.6 The app" after 11.5: one sentence naming the check (`pnpm run fidelity`, this task) and the date of the run, then the tables of `reference/fidelity/results.md`: per group and ratio, within of compared and open; per entry outside or open, its numbers and its cause.
- Add the `app …` groups as rows of the table in section 11.1.
- In section 13, the QuestReturn item gains the app's numbers; it stays open.
- Add one sentence to the end of section 11's first paragraph: "The app's own check compares the built app with the same references; its results are in section 11.6."

From this task on, a commit that changes how a pin or an element is drawn runs the check again and updates section 11.6 in the same commit.

- [ ] **Step 9: Show the owner**

The pictures for the owner are in `reference/fidelity/`: `sheets/` (one contact sheet per group and ratio), `<group>/` (one triptych per entry: reference, app, difference) and `screens/` (the components page and the region page at ratios 1, 2 and 3). The folder is git-ignored. Report its path and the totals to the controller, who shows them to the owner.

- [ ] **Step 10: Record the library and commit**

In `docs/stack.md`, add a row "Fidelity check | `ssim.js` 5.0.1 with Sharp and Playwright" to the table of the chosen stack, and a section "Fidelity check": `ssim.js` 5.0.1, MIT, no dependencies, ships its types, published 2026-12-05; the SSIM options of this task; the reference folder stays outside the repository; and that `pixelmatch` is not used because section 11's rule counts premultiplied channel differences, which `metrics.ts` does itself.

Run: `pnpm check`
Expected: passes.

```bash
git add tools/fidelity tests/fidelity package.json pnpm-lock.yaml docs/ui.md docs/stack.md
git commit -m "feat: compare the app's pins and elements with the game's originals"
```

---

## Out of scope

- Interiors of the regions other than Velen and Novigrad, and a correction for the 389 pictures drawn for another world's scale: roadmap Task 5.
- Grouping floors that the game stores as separate entities into one building.
- Search over quests, and a search index built ahead of time: Plan 05 and roadmap Task 5.
- Translated names and choosing the locale from the browser: roadmap Task 6.
- Discovered and undiscovered pins from a save: roadmap Task 7.
- Zoom buttons. The game has no zoom control and `docs/ui.md` section 6.12 adds none.
