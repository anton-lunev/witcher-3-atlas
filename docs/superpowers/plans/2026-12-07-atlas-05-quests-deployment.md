# Atlas Quests and Deployment Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A player searches for a quest, follows its objectives to an entrance, opens the floor and finds the indoor objective, with every position traced to a game file; and the build can be checked and deployed as static files.

**Architecture:** `tools/extract/quests.ts` reads every quest journal once per run, joins each map pin's tag to a placed entity, a cooked quest pin or a community of the region, and writes one `QuestIndex` per detail region. `tools/extract/quest-starts.ts` reads the quest graphs for the two kinds of start marker. The app loads the index through `questsAtom`, keeps the chosen quest in the `quest` search param, derives markers with pure functions in `src/quests/model.ts`, and draws them in one OpenLayers layer. Deployment is three small tools: route pages, a build validator and the Wrangler configuration.

**Tech Stack:** TypeScript 7.0.2 on Node 26, Effect 4.2.1, React 19.3.1 with React Compiler, TanStack Router 1.171.0, OpenLayers 10.11.0, i18next 27.2.11, Vitest 5.1.2 (unit and Browser Mode), Playwright Test 1.65.2, `@tanstack/react-hotkeys` 0.35.0 (added by Plan 04). New dependency: `wrangler` 4.171.1 (dev).

**Spec:** [Atlas roadmap](2026-12-07-atlas.md), Task 4. The quest data is described in [data sources](../../data-sources.md), section Quests; hosting facts are in [stack decisions](../../stack.md), section Hosting; the address rule is in the [distribution review](../../distribution.md). This plan starts after Plans 01 to 04 are merged.

## Global Constraints

- The game root is read-only. No byte of a game file is copied into the repository, a fixture or a test. Fixture values are written by hand; real-game expected values are the numbers measured in the research and are named as such.
- A location has a position only when a game file stores that position. Never use the map origin, an action point, a spawn point or the quest giver's home as a stand-in. A pin without a stored position is `Unresolved` or a `MobileTarget` with no known positions.
- Every resolved location carries its evidence: the join used, the bundle, the depot path and the index of the chunk or record.
- An objective is keyed by its quest and its GUID. Objective GUIDs repeat across quests in this build (3,374 distinct among 3,380).
- Output is deterministic: quests sorted by ID, objectives in journal order, locations in pin order, positions sorted by X, then Y, then Z.
- Depot paths are written with forward slashes. Every relative import is written with its `.ts` or `.tsx` extension. Strings are compared by code unit (`<`), never with `localeCompare`.
- Every visible string goes through i18next with the prefix `quests.`, except the shortcut label `shortcuts.quests`. Game text (quest titles, objective text) comes from the strings file through `textOf`.
- No `useMemo`, `useCallback` or `React.memo`: React Compiler does that work.
- In Browser Mode a text locator matches the whole text. For a partial match use `expect.poll(() => locator.element().textContent).toContain(...)`.
- Unit tests that need extractor output build the fixture game with `fixtureGame()` and `await runExtract(...)` into `emptyDir()`. Test files import `readJson`, `fixtureGame`, `emptyDir`, `tempDir`, `filesOf`, `contentsOf`, `loadAtlas`, `caught`, `corruptInput`, `save`, `text`, `hex`, `toHex`, `round`, `gameOf` and `gameWith` from `tests/extraction/helpers.ts`, never define their own copy and never call `mkdtempSync`; the helpers remove their folders when the test file ends. Unit and browser tests never read `public/`. Browser tests build values inline. Only Playwright tests use the built fixture app.
- The URL is the only owner of `quest`, `sel` and `floor`. Components call `setSearch`. A new search param is one entry in `SEARCH_FIELDS` plus one line in `parseRegionSearch` (`src/state/url.ts`); the type check fails until that line exists.
- A data atom is made with `dataAtom` in `src/data/atlas-data.ts`, inside an `Atom.family` when it takes a key, and a component reads it with `useDataAtom` from the same file, never `useAtomValue`, so a page that mounts with a failed load asks again. `useAtomValue` stays right for atoms that are not data-service results (preferences, plain state). `successOf` and `failureOf` read a result; a region or locale the entry does not list fails with `ManifestNotListedError`.
- Browser tests take their shared pieces from `tests/browser.ts` (`serve`, `requestedUrls`, `recordImages`, `PIXEL`, `LEVELS`, `layerOf`, `manifestOf`, `quiet`, `fill`, `wait`), `tests/open-app.ts` (`saveUrl`, `restoreUrl`, `openApp`, and the catalog locators Plan 04 moves there: `row`, `showing`, `SHOWN`, `HIDDEN`, `map`, `card`, `dialog`, `floorButton`, `picture`, `field`; a locator this plan's second file needs moves there too), `tests/builders.ts` (`feature`, `featureJson`, `rect`, `floor`, `entrance`, `interior`, `index`) and `tests/hotkeys.tsx` (`Registrations`, `resetHotkeys`), never their own copy; Plan 04's Global Constraint on shared test modules holds here too. A test that counts requests uses `requestedUrls`.
- A module in `src/` that a file in `tools/` imports imports nothing from the browser, React or OpenLayers, and its path is in the `files` of the `.oxlintrc.json` override that forbids `ol` imports (Plan 03 put `src/map/tile-path.ts` and `src/map/layer-pixel.ts` there; Plan 04 adds `src/map/categories.ts` and `src/interiors/model.ts`).
- Commands are `pnpm run <script>`, `pnpm exec <binary>` or `node <file>`; never `npx`, `npm` or `@latest`. An agent runs the extractor as `node tools/extract/cli.ts --game-root "$ATLAS_GAME_ROOT"`; `pnpm run extract` runs the same file and is the form `docs/release.md` gives the owner.
- A tile answer in an end-to-end test may be 200 or 304 (a revalidated tile; Plan 03's `arrived` in `e2e/smoke.spec.ts`). Review screenshots go to the git-ignored `reference/review/`.
- History extends Plan 04's rule: choosing a quest or an objective is a navigation step and pushes a history entry; a `sel` change made by the map, the card or a feature search result still replaces.
- A keyboard command of the page is an entry of Plan 04's shortcut registry, `src/shortcuts/registry.ts`, handled where the region page renders `<MapShortcuts>`. No component adds its own `keydown` listener.
- An agent never runs `wrangler deploy` and never chooses the Worker name. Both are Owner steps.
- `pnpm check` (type check, lint, format check, i18n check, tests) must exit 0 before every commit, whatever subset of commands a step lists before it.
- No `as` assertions except `as const`, tests included. Decode a statically typed value with `Schema.decodeSync` and an `unknown` one with `Schema.decodeUnknownSync`.
- The project's agent skills are in `.claude/skills/`; `AGENTS.md` says which apply and which of their rules this project overrides.
- Strict typing: no `any`, no non-null assertion in `src/` or `tools/` code (tests may use `!`), exhaustive `switch` on `_tag` with no `default`.
- Test files: `tests/data/*.test.ts`, `tests/extraction/*.test.ts`, `tests/quests/*.test.ts`, `tests/tools/*.test.ts` in the `unit` project; `tests/quests/*.browser.test.tsx` and `tests/routes/region-quests.browser.test.tsx` in the `browser` project; `e2e/*.spec.ts` for Playwright.

## Review Focus

1. A pin whose tag is found nowhere, or only as a spawned character without a cached position, must never become a marker, least of all at (0, 0). Pinned by the tests "nothing is placed without a stored position" in Task 2 and "an unresolved objective is listed without a marker" in Task 5.
2. Two quests that share an objective GUID must yield two distinct objective IDs, and a reveal or selection of one must not touch the other. Pinned by the shared-GUID test in Task 2 and by the test "a chosen quest shows its start and its visible objectives, and later stages only once revealed" in Task 4.
3. Text and positions of a stage that has not been revealed must not reach the DOM, the map layer or the search index. Pinned in Task 4 (`visibleObjectives`, `questEntries`) and Task 5 (the panel and the layer before and after reveal).
4. The quest, the selection and the floor must survive a reload and be undone by Back, one step at a time. Pinned by the journey in Task 6.
5. A deployed deep link must be a real file and a missing tile a real 404; no game archive may be in `dist/`; the Worker name must not contain the game's or the company's name. Pinned in Tasks 7, 8 and 9.

## Departures from the roadmap

Each departure follows from what the Quests research found, or from the ledger of shared interfaces.

| Roadmap | This plan | Reason |
|---|---|---|
| `readQuests(region, sources)` | `readQuestSources(game, regions)` once per run, then the stage `buildQuests(context, region, regionDir, input)` around the pure `resolveQuests` | The stage signature the other plans use; journals and communities are not per region; the pure function can be run against the game without the tile stage |
| One `location` per objective | `locations`, a list | 508 objectives have more than one map pin, and one pin can match several placed entities (49 pins) |
| `evidence` on the objective | `evidence` on each location | Each location has its own join |
| Optional `start` | `starts`, a list of `{ marker, graph, location }` | A quest can be offered at several notice boards |
| Optional `parent` | Left out | The journal stores no parent between objectives |
| Optional `textStringId` | Required; an objective with no English text is left out and counted as `no-text` | Those are debug entries (13 of 1,473 in Velen and Novigrad); a quest without an English title is left out the same way |
| `branch` on exclusive stages | Only from the stored `mutuallyExclusive` flag, numbering the flagged objectives of one phase from 1 | The graph's branches cannot be read mechanically. The flag is on 15 objectives of one Blood and Wine quest, so no objective of the Velen slice carries a branch |
| `ConditionalTarget` (condition, target) | `condition` is the single literal `disabled-at-start` | The stored fact is `enabledAtStartup` false (1,442 pins). What enables the pin later is spread over graph blocks and 774 script calls and is not derived |
| `MobileTarget` with an optional last known position | `knownPositions`, the stored `cachedMapPinPosition` values of the communities that spawn the tag | A character has one cached position per story phase; which phase applies when is not known, so none is called "last" |
| Resolve "from journal, to graph and phase, to objective tag, to world instance" | The graph is read only for start markers (Task 3) | The journal already names the tag. Using the graph's Activate blocks as a filter would hide real objectives: three objectives of the demonstration quest have none |
| `stage` | The position of the objective's phase among the quest's phases that have at least one listed objective, from 0 | The journal's own grouping; nothing finer is stored |
| Join rules 3 and 5 of the research (template or component tag, encounter) | Not searched; such a pin is `Unresolved` with `not-found` | 0, 0 and 6 pins of the Velen slice. Roadmap Task 5 can add them |
| A character's cached position | Used only when the community file names no world outside the region | The stored position has no world. 126 pins of the Velen slice have cached positions only in files that also name another world; they are counted as `mobile-other-world` and get no position. (The research measured 121: its regex read only `…;levels\<folder>\<world>` layer names and dropped Toussaint's `…;dlc\bob\data\levels\bob\bob`, so it missed Palmerin's 3 pins and Milton's 2 of q701ahook. Corrected in the Task 2 review.) |
| An objective in another region than its quest | `Unresolved` with `other-region` | Cross-region objectives (16 pins in the Velen slice) need every region's layers, which arrive with roadmap Task 5 |
| A quest in every region's list | A quest belongs to the region of its stored `world`; the 26 quests that store none are in no region and are listed in the coverage report | The journal is the only source of a quest's region |
| "Inside an interior" | Tested against every floor of Plan 04's `InteriorIndex` | The research tested entity-kind areas only; its count of 793 indoor pins is a lower bound and is not used as an expected value |
| `locationOf(objective)` in `src/quests/model.ts` | `markersOf(objective)` | It follows from `locations` being a list |
| "Run the same journey by hand on real Velen" | The agent runs it with Playwright against the real-data build and saves screenshots; the owner's look at them is an Owner step | Ledger, Owner-gated steps |
| `tools/validate-dist.ts` checks | Also checks the route pages, `_headers`, the legend file, the floor pictures and, with `--deploy`, the Worker name | The hosting facts and the distribution review |
| `wrangler.jsonc` with a `name` | `wrangler.json`, plain JSON, committed without a `name`; the owner adds it | The validator reads the name with `JSON.parse` and needs no JSONC parser. Without a name Wrangler 4.171.1 deploys under the folder's name, which contains the game's name, so the validator refuses a configuration that has none |
| Marker tests in the `browser` project ("only starts are shown at first", "a `SearchArea` draws a circle of its radius") | Tests of the OpenLayers layer in the `unit` project; the panel's tests stay in `browser` | The ledger: OpenLayers geometry and sources run in Node, and a layer's features can be read there without a canvas |
| Quest starts as part of the quest reader | Their own task and file, `tools/extract/quest-starts.ts` | Which quest a script block belongs to is the atlas's rule, not a stored fact; a reviewer can judge it apart from the joins |

## Interfaces this plan builds on

Plans 01, 02 and 03 were read as written on 2026-12-08, and every name this plan uses from them is theirs: the resource reader and writer, `FixturePart` and `FIXTURE_PARTS`, `ExtractContext` and the stage calls, which Plan 03 makes directly in the region loop of `extractOpened(game, textures, out, detailRegions)` with its locals `features` and `detailRegions`, awaiting only a stage that returns a promise, the coverage collector, `RegionSource`, `AtlasData` and its atoms, `SEARCH_FIELDS`, `useRegionSearch`, `useRegionParam`, `AtlasMap`, `useMap`, `LayerSwitch`, and the test helpers of `tests/data/atlas-data.browser.test.tsx`. Plan 03's fix wave, read in the code at commit 1f7e2f4, adds: `dataAtom` and `useDataAtom<A, E>(atom: Atom.Atom<AsyncResult.AsyncResult<A, E>>): AsyncResult.AsyncResult<A, E>`, `successOf`, `failureOf` and `ManifestNotListedError` (`url`, `id`) in `src/data/atlas-data.ts`, so `ManifestError = ManifestRequestError | ManifestDecodeError | ManifestNotListedError`; `tilePath(urlTemplate, z, x, y)` and `isListedTile(layer, z, x, y)` in `src/map/tile-path.ts`, which imports nothing from `ol`; `layerExtent(manifest)` and `viewExtent` in `src/map/region.ts`; and the shared browser-test helpers of `tests/browser.ts` and `tests/open-app.ts`.

Plan 04 was not written when this plan was first finished. The rows on search, the filter panel, the keyboard shortcuts and `e2e/catalog.ts` were then checked against Plan 04 as written on 2026-12-08 and name its files, exports, catalog keys and tests exactly; the other rows come from the ledger of shared interfaces or are assumed. Before starting a task, read the merged code for the rows that name it. Where the merged code differs, adapt this plan's call site or fixture to it. Do not change an expected value in a test to make it pass.

| From Plan 04 | Used in | If it differs |
|---|---|---|
| `scanLayers(game, worldDirs, visitors)` and `LayerVisitor` in `tools/extract/layers.ts` hand a visitor every entity of every layer of the region's world folders, with its `tags`, its `transform.position`, the layer's bundle and depot path and the entity's chunk index (ledger) | Task 2 | The real-game counts in Task 2 need every `CGameplayEntity` whose parent is the layer's `CLayer`. No count changes if members of a `CEntityGroup` are also handed over: no pin of the Velen slice is resolved by one |
| `InteriorIndex` is `{ region; interiors }`; `Interior` has `floors` (each with `id`, `footprint`, `minZ`, `maxZ`, an optional picture) and `entrances` (`featureId`, `floorId`, `position`, `link`, `distance`) | Tasks 2, 4, 5, 8 | Use the merged field names in `floorAt`, `entranceFor` and `validateDist`; their tests keep their expected results |
| `locateFloor(index, position)` in `src/interiors/model.ts` returns the floor a world position lies on, choosing the smallest height range where floors overlap; the file imports only schema types, so `tools/` can import it | Task 2 | Call the merged function; do not write a second point-in-floor test |
| The interiors stage, `buildInteriors`, returns a `RegionInteriors` or `undefined`; its `index` is the `InteriorIndex` it wrote (Plan 04, Task 4) | Task 2 | Pass `interiors?.index` |
| `roomEntity(room)` and `flatPicture(name, width, height, colour)` in `tools/fixtures/interiors.ts` and `writeLayer(entities)` in `tools/fixtures/write-layer.ts` build a one-floor fixture interior, its picture and its layer; an entrance pin is linked to an interior by a rule this plan's vault can satisfy with a pin at (145, −170, 5) beside a footprint that starts at X 150 (a `nearest` link at 5 m) | Task 2 | Import the helpers; do not copy them. If the entrance rule needs the pin elsewhere, move the pin and change the three places that state (145, −170): the fixture table, `tests/quests/data.ts` and `e2e/quest-journey.spec.ts` |
| `interiorsAtom(id)` in `src/data/atlas-data.ts`, `Atom.family((id) => dataAtom(...))` like `featuresAtom`, read with `useDataAtom` | Task 5 | Use the merged name |
| `InteriorDialog` and `FloorPicture` in `src/interiors/InteriorDialog.tsx`: `FloorPicture` draws one floor picture and its entrance marks, placed with `worldToFloor` from a world position to a pixel of that picture | Task 5 | Task 5 Step 7 says what to add |
| `SearchEntry` in `src/search/index.ts` is `{ readonly id: string; readonly text: string; readonly kind: "feature" or "quest" }` (Plan 04, Task 12). `Region.tsx` builds the feature entries as `{ id: feature.id, text, kind: "feature" }` and renders `SearchBox({ entries, onChoose, ref, keyShortcuts })`, the last two props from Plan 04's Task 15 | Tasks 4, 5 | Add the quest entries after the feature entries, in the same `entries` array |
| `filtersAtom`, `spoilersAtom` (`Schema.Array(QuestId)` under the key `atlas.spoilers`) and the `Filters` schema in `src/state/preferences.ts` (Plan 04, Task 6); `MapFilters({ legend, strings, counts, art })` in `src/ui/MapFilters.tsx`, the legend of `docs/ui.md` section 6.5: eight rows, five categories and three expansions, each a `<button aria-pressed>` named by `filters.option`, in groups named by their header row (Plan 04, Task 11) | Task 5 | Use the merged names |
| The keyboard shortcuts of Plan 04, Task 15. `shortcuts` and `ShortcutId` in `src/shortcuts/registry.ts`, `as const satisfies ReadonlyArray<{ readonly id: string; readonly hotkey: HotkeyChord }>`, with eight entries in this order: `search` `/`, `searchPalette` `Mod+K`, `close` `Escape`, `layer` `L`, `filters` `F`, `floorDown` `[`, `floorUp` `]`, `help` `?`. `MapShortcuts({ handlers })` in `src/shortcuts/MapShortcuts.tsx`, `handlers` a `Readonly<Record<ShortcutId, …>>` holding a function or `undefined` per ID; it registers every entry once and an entry whose handler is `undefined` disabled. `useShortcutAria()` in `src/shortcuts/useShortcutAria.ts`, whose returned function (the region page's `ariaKeys`) gives the `aria-keyshortcuts` value of the IDs it is given, or `undefined` when none of them is registered, enabled and not suspended. `ShortcutHelp({ open, onClose })` in `src/shortcuts/ShortcutHelp.tsx`, the dialog named by `shortcuts.heading` and opened by `?`: one `<dt>` per entry in registry order with its label from `labels`, a `Readonly<Record<ShortcutId, string>>` of literal `t("shortcuts.<id>")` calls, and a `<dd>` with the key in `<kbd>`. `ShortcutsProvider` in `src/shortcuts/ShortcutsProvider.tsx`, round the router in `src/App.tsx`, suspends the single-character keys while `singleKeyShortcutsAtom` (key `atlas.singleKeyShortcuts`) is `false` | Tasks 5, 6 | Use the merged names; the `quests` entry, its handler and its label are added the way Plan 04 adds its own, and Task 5 Step 8 lists every file of Plan 04 that names all the entries |
| The layer switch (Plan 04, Task 1) is a group named `map.layerSwitch` holding the buttons `map.layerPrevious` and `map.layerNext` and an `<output>` (role `status`) with the current layer's label | Task 6 | Use the merged names in the journey |
| The search field is a combobox named by `search.label`; it takes focus on `/`, the `search` entry of the shortcut registry; typing makes the first result active and Enter chooses it. The button that opens an interior is the feature card's button named by the catalog key `feature.open` | Task 6 | Use the merged keys and catalog key in the two journey specs; keep the journey's steps |
| `e2e/catalog.ts` (Plan 04, Task 13, Step 11) imports `../src/i18n/locales/en/ui.json` with `{ type: "json" }` and re-exports the whole catalog as `export { en }`, typed through `resolveJsonModule` without an `as` assertion | Task 6 | Nothing to add: a key is in `en` as soon as it is in `ui.json` |
| `AtlasEntry.legend` names the legend file (ledger) | Task 8 | Check whatever file the entry names |

Plan 04's Tasks 1 to 8 are built (to commit 01f25a6, with Task 4's review in 47b4f1b and Task 5 in 54d826a). These rows name what exists; each Plan 04 task's "As built" block holds the rest:

| Built in Plan 04 | Used in | Where |
|---|---|---|
| `UI_ELEMENTS: ReadonlyArray<UiElementRow>` in `tools/extract/ui-elements.ts`. A row is `UiElementEntry` (`name`, `kind`, `movie`, `source`, `keep?`, `withoutFill?` as `#rrggbbaa`, `onlyColour?` as `#rrggbb`, `size`, `slice?`, `fill?`) narrowed by kind: a symbol's name is a `UiSymbolName`, a bitmap's a `UiBitmapName`, and a frame row needs `slice`. `UiElementSource` is `{ className?, label?, child?: RegExp, childLabel?, frames?: ReadonlyArray<readonly [RegExp, string]> }`; `keep` is a list of path patterns. `size` is the exact bounds of the kept layers in stage pixels, checked within 0.05. `UI_MOVIES` is a `Record<"worldmap" \| "overlay" \| "common", string>`; a new movie widens that key type. `UI_SYMBOL_NAMES` and `UI_BITMAP_NAMES` are in `src/ui/ui-element-names.ts`; frame names have no list there | Task 5 | Plan 04 Task 8, "As built" |
| `GameSymbol({ name, scale?, className? })` and `GameUiProvider` in `src/ui/gameUi.tsx` (the provider wraps the whole layout of `Root.tsx`); a frame is drawn by the classes of `src/index.css` through `--w3-frame-<name>` and `--w3-frame-<name>-slice`, which `installGameUi` sets | Task 5 | Plan 04 Tasks 1 and 8 |
| `src/routes/Region.tsx` has two stage layers sharing `STAGE`, each part a `PART` (`pointer-events-auto z-10 px-[10px] lg:absolute lg:px-0`). Parts before the map in `docs/ui.md` section 6.12's Tab order (the search field, the quest toggle and panel, the Filters button, the legend) are in the first layer, before the map; the parts after it (the card, the layer switch, the vignette box) in the second | Task 5 | Plan 04 Task 1, "As built"; Tasks 11 to 13 |
| `DYING` in `tests/routes/region.browser.test.tsx` lists one failing value for each `AtlasData` member; a new member gains an entry | Task 5 | Plan 04 Task 9 |
| `tests/builders.ts` imports only `effect` and the schemas; `StoredFields.finite(field)` reads a stored finite number; `chunkFields(resource: Pick<Resource, "file">, chunk)`; `gameOf(resources)` and `gameWith(files)` in `tests/extraction/helpers.ts` | Tasks 2, 3 | Plan 04 Tasks 2 and 3, "As built" |
| The real-game test lists every unresolved kind of the run; a stage that reports a new kind adds it there | Tasks 2, 3 | Plan 04 Task 4, "As built" |
| `tsconfig.json`'s `allowedUnstableApis` lists each unstable export by `#name` (Plan 04 Task 6 added `@effect/platform-browser/BrowserKeyValueStore#layerLocalStorage`) | Any task that uses an unstable export | Plan 04 Task 6, "As built" |

---

### Task 1: The quest schemas

**Files:**
- Modify: `src/data/schema.ts`
- Test: `tests/data/quest-schema.test.ts`

**Interfaces:**
- Consumes, from `src/data/schema.ts` (Plan 01): `QuestId`, `ObjectiveId`, `RegionId`, `FeatureId`, `FloorId`, `StringId`, `WorldMetres`, `WorldPosition`, `Expansion`.
- Produces, in `src/data/schema.ts`, each as an Effect schema with a type of the same name:
  - `QuestType`: literals `main`, `secondary`, `contract`, `treasure-hunt`.
  - `QuestEvidence`: `join` literal `layer-entity`, `cooked-quest-pin` or `community`, and from the quest starts `community-phase` (a quest giver placed from its community story phase, `index` the community entry) or `container` (a container that always holds a readable, `index` its layer chunk); `bundle: string`; `depotPath: string`; `index: number` (an integer: the chunk index in a layer, the record index in a `.w2qm`, or the index in a community's `communityTable`).
  - `QuestPoint`, tag `Point`: `tag: string`, `position: WorldPosition`, optional `featureId: FeatureId`, optional `floorId: FloorId`, `evidence: QuestEvidence`.
  - `QuestSearchArea`, tag `SearchArea`: `tag: string`, `centre: WorldPosition`, `radius: WorldMetres`, optional `floorId: FloorId`, `evidence: QuestEvidence`.
  - `QuestMobileTarget`, tag `MobileTarget`: `entityTag: string`, `knownPositions: ReadonlyArray<WorldPosition>`, `evidence: ReadonlyArray<QuestEvidence>`.
  - `QuestUnresolved`, tag `Unresolved`: optional `tag: string`, `reason` literal `no-map-pin`, `no-tag`, `other-region` or `not-found`.
  - `DirectLocation`: the union of the four above.
  - `QuestConditionalTarget`, tag `ConditionalTarget`: `condition` literal `disabled-at-start`, `target: DirectLocation`. A conditional target cannot hold another conditional target.
  - `QuestLocation`: the union of the five.
  - `QuestStart`: `marker` literal `notice-board` or `quest-available`, and from the quest starts `readable`, `trigger-area` or `conversation`; `graph: { bundle: string; depotPath: string; index: number }`, the script block that sets the marker or the block that gives the clue; `location: QuestLocation`; and from the quest starts optional `pin` (`QuestAvailable`, `QuestAvailableHoS` or `QuestAvailableBaW`, the pin a quest-available marker's type names), optional `attribution` (`playing-graph` or `quest-code`) and optional `phase: { name: string; rule: "graph-setter" | "community-default"; setter?: { bundle; depotPath; index } }` (docs/data-sources.md, Where a quest starts).
  - `QuestObjective`: `id: ObjectiveId`, `order: number`, `stage: number`, optional `branch: number`, `textStringId: StringId`, optional `count: number`, `locations: ReadonlyArray<QuestLocation>`. `order`, `stage`, `branch` and `count` are integers.
  - `Quest`: `id: QuestId`, `type: QuestType`, `titleStringId: StringId`, `expansion: Expansion`, `journal: { bundle: string; depotPath: string }`, `starts: ReadonlyArray<QuestStart>`, `objectives: ReadonlyArray<QuestObjective>`, and from the collectibles optional `level` (an integer above 0, the suggested level of `quest_levels.csv`) and optional `descriptionStringIds: NonEmptyReadonlyArray<StringId>` (the journal description entries in order), and from the quest starts optional `after: NonEmptyReadonlyArray<{ quest: QuestId; titleStringId: StringId }>` (the quests whose success the graph shows just before this one).
  - `QuestIndex`: `region: RegionId`, `quests: ReadonlyArray<Quest>`, and from the collectibles optional `levelLabelStringId: StringId` (`panel_item_required_level`).
- ID formats. A `QuestId` is the quest's journal GUID as stored, for example `5C8108FD-45D9966D-21960981-F9AFBBD2`. An `ObjectiveId` is `<quest GUID>/<objective GUID>`. The brands from Plan 01 stay as they are; the extractor is what guarantees the format.

API forms, run in the scratch project `effect-probe` on 2026-12-08 with Effect 4.2.1 and type-checked with `strict`, `noUncheckedIndexedAccess`, `exactOptionalPropertyTypes` and `noImplicitReturns`: `Schema.TaggedStruct("Point", { ... })`; `Schema.Union([A, B, C])`; `Schema.Literal("disabled-at-start")`; `Schema.Literals([...])`; `Schema.Int`; `Schema.optionalKey`. A `switch` over `_tag` with one `case` per member and no `default` compiles as exhaustive, and a struct nested in a union member decodes and encodes unchanged. `Schema.TaggedUnion({ ... })` from Plan 01 is not used here because `ConditionalTarget` has to refer to the union of the other four members.

- [ ] **Step 1: Write the failing test `tests/data/quest-schema.test.ts`**

```ts
import { Schema } from "effect"
import { expect, test } from "vitest"
import { Quest, QuestIndex, QuestLocation } from "../../src/data/schema.ts"

const layer = { join: "layer-entity", bundle: "startup.bundle", depotPath: "levels/fixture_land/quests/fixture_errand.w2l", index: 2 }
const community = { join: "community", bundle: "startup.bundle", depotPath: "gameplay/community/fixture_courier.w2comm", index: 0 }
const QUEST = "A0000000-00000000-00000000-00000001"

const quest = {
  id: QUEST,
  type: "secondary",
  titleStringId: "9000400",
  expansion: "base",
  journal: { bundle: "startup.bundle", depotPath: "gameplay/journal/quests/fixture_errand.journal" },
  starts: [
    {
      marker: "notice-board",
      graph: { bundle: "startup.bundle", depotPath: "gameplay/quests/fixture_errand.w2phase", index: 5 },
      location: { _tag: "Point", tag: "fq_board", position: { x: 60, y: -60, z: 5 }, featureId: "fixture-land/NoticeBoard/fixture_quest_board", evidence: { ...layer, index: 1 } },
    },
  ],
  objectives: [
    {
      id: `${QUEST}/B0000000-00000000-00000000-00000002`,
      order: 0,
      stage: 0,
      textStringId: "9000402",
      count: 3,
      locations: [{ _tag: "SearchArea", tag: "fq_orchard", centre: { x: 120, y: -80, z: 6 }, radius: 25, evidence: layer }],
    },
    {
      id: `${QUEST}/B0000000-00000000-00000000-00000003`,
      order: 1,
      stage: 1,
      branch: 1,
      textStringId: "9000403",
      locations: [
        {
          _tag: "ConditionalTarget",
          condition: "disabled-at-start",
          target: { _tag: "Point", tag: "fq_door", position: { x: 180, y: -160, z: 5 }, floorId: "vault-floor", evidence: { ...layer, index: 6 } },
        },
        { _tag: "MobileTarget", entityTag: "fq_courier", knownPositions: [{ x: 110, y: -100, z: 5 }], evidence: [community] },
        { _tag: "Unresolved", tag: "fq_nowhere", reason: "not-found" },
        { _tag: "Unresolved", reason: "no-map-pin" },
      ],
    },
  ],
}
const index = { region: "fixture-land", quests: [quest] }

test("a quest index round-trips with all five location variants", () => {
  const decoded = Schema.decodeUnknownSync(QuestIndex)(index)
  expect(Schema.encodeSync(QuestIndex)(decoded)).toEqual(index)
  const tags = decoded.quests[0]!.objectives.flatMap((objective) => objective.locations.map((location) => location._tag))
  expect(tags).toEqual(["SearchArea", "ConditionalTarget", "MobileTarget", "Unresolved", "Unresolved"])
  expect(decoded.quests[0]!.starts[0]!.location._tag).toBe("Point")
})

test("optional keys stay absent", () => {
  const decoded = Schema.decodeUnknownSync(Quest)(quest)
  expect("branch" in decoded.objectives[0]!).toBe(false)
  expect("count" in decoded.objectives[1]!).toBe(false)
  const area = decoded.objectives[0]!.locations[0]!
  expect(area._tag === "SearchArea" && "floorId" in area).toBe(false)
})

test("a conditional target cannot wrap another conditional target", () => {
  const inner = { _tag: "ConditionalTarget", condition: "disabled-at-start", target: { _tag: "Unresolved", reason: "no-tag" } }
  expect(() => Schema.decodeUnknownSync(QuestLocation)(inner)).not.toThrow()
  expect(() => Schema.decodeUnknownSync(QuestLocation)({ _tag: "ConditionalTarget", condition: "disabled-at-start", target: inner })).toThrow()
})

test("an unknown reason, quest type, join or a missing coordinate fails", () => {
  expect(() => Schema.decodeUnknownSync(QuestLocation)({ _tag: "Unresolved", reason: "origin" })).toThrow()
  expect(() => Schema.decodeUnknownSync(Quest)({ ...quest, type: "errand" })).toThrow(/type/)
  expect(() => Schema.decodeUnknownSync(QuestLocation)({ _tag: "Point", tag: "t", position: { x: 1, y: 2, z: 3 }, evidence: { ...layer, join: "guess" } })).toThrow()
  expect(() => Schema.decodeUnknownSync(QuestLocation)({ _tag: "Point", tag: "t", position: { x: 1, y: 2 }, evidence: layer })).toThrow(/position/)
  expect(() => Schema.decodeUnknownSync(QuestLocation)({ _tag: "SearchArea", tag: "t", centre: { x: 1, y: 2, z: 3 }, evidence: layer })).toThrow(/radius/)
})

test("locations are matched exhaustively", () => {
  const describe = (location: QuestLocation): string => {
    switch (location._tag) {
      case "Point":
        return `point ${location.position.x}`
      case "SearchArea":
        return `area ${location.radius}`
      case "MobileTarget":
        return `mobile ${location.knownPositions.length}`
      case "Unresolved":
        return `unresolved ${location.reason}`
      case "ConditionalTarget":
        return `conditional ${describe(location.target)}`
    }
  }
  const locations = Schema.decodeUnknownSync(QuestIndex)(index).quests[0]!.objectives.flatMap((objective) => objective.locations)
  expect(locations.map(describe)).toEqual(["area 25", "conditional point 180", "mobile 1", "unresolved not-found", "unresolved no-map-pin"])
})
```

- [ ] **Step 2: Run the test to verify it fails**

Run: `pnpm test tests/data/quest-schema.test.ts`
Expected: FAIL, `src/data/schema.ts` has no export `QuestIndex`.

- [ ] **Step 3: Add the schemas to `src/data/schema.ts` from the Interfaces block**

Export each schema as a `const` and its type with `export type X = typeof X.Type`, as the file already does. Define `DirectLocation` before `QuestConditionalTarget`, and `QuestLocation` as `Schema.Union([QuestPoint, QuestSearchArea, QuestMobileTarget, QuestUnresolved, QuestConditionalTarget])`.

- [ ] **Step 4: Run the checks**

Run: `pnpm test tests/data/quest-schema.test.ts && pnpm run typecheck && pnpm run lint && pnpm run format:check`
Expected: 5 tests pass; the other commands exit 0. `typecheck` passing is what proves the `switch` in the last test is exhaustive: the function is annotated `: string`, so a missing `case` is error TS2366 (the function lacks an ending return statement).

- [ ] **Step 5: Commit**

```bash
git add src/data/schema.ts tests/data/quest-schema.test.ts
git commit -m "feat: define the quest index and its location variants"
```

---

### Task 2: Read the journals and join map pins to the world

Layout and join rules: [data sources](../../data-sources.md), section Quests, subsections Journal layout and The join to the world.

**Files:**
- Create: `tools/extract/quests.ts`, `tools/fixtures/quests.ts`
- Modify: `tools/fixtures/build.ts`, `tools/fixtures/pins.ts` (exports `pinRecord`), `tools/extract/run.ts`, `tools/extract/report.ts`, `tools/extract/regions.ts`, `tools/extract/stored-fields.ts` (adds `boolean`, `chunk` and `chunks`), `tests/extraction/fixture-game.test.ts`, `tests/extraction/run.test.ts`, `tests/extraction/regions.test.ts`, `tests/extraction/legend.test.ts`, `tests/extraction/interiors.test.ts`
- Test: `tests/extraction/quests.test.ts`, `tests/extraction/stored-fields.test.ts`, `tests/extraction/real-game.test.ts`

**Interfaces:**
- Consumes: `parseResource`, `Cr2wChunk` from `tools/extract/cr2w.ts`; `vectorOf`, `storedFields`, `chunkFields`, `rootFields`, `StoredFields` from `tools/extract/stored-fields.ts`; `Game` from `tools/extract/game.ts`; `RegionSource`, `AreaRecord`, `readAreas`, `discoverRegions` from `tools/extract/regions.ts`; `locateFloor` from `src/interiors/model.ts` (Plan 04); `writeLayer` from `tools/fixtures/write-layer.ts` and `roomEntity`, `flatPicture` from `tools/fixtures/interiors.ts` (Plan 04); `LayerVisitor`, `LayerEntity`, `scanLayers` from `tools/extract/layers.ts`; `ExtractContext`, `runExtract` from `tools/extract/run.ts`; `SourceCount`, `EXPECTED` from `tools/extract/report.ts`; `StringTable`, `readStringTable` from `tools/extract/locales.ts`; `stableJson` from `tools/extract/json.ts`; `writeHashed` from `tools/hash.ts`; `CorruptInput` from Plan 02 Task 1; `FixturePart`, `FIXTURE_PARTS` from `tools/fixtures/build.ts`; `prop`, `vector`, `writeResource` from `tools/fixtures/write-resource.ts`; `pinsMounter`, `pinFile` from `tools/fixtures/regions.ts` and `pinRecord` from `tools/fixtures/pins.ts`; `fixtureGame`, `emptyDir`, `readJson`, `caught` from `tests/extraction/helpers.ts`; the schemas of Task 1 and `Feature`, `InteriorIndex`, `RegionManifest`, `CoverageReport`, `StringsFile` from `src/data/schema.ts`.
- Produces, from `tools/extract/quests.ts`:

  ```ts
  export interface JournalPin {
    readonly tag: string | undefined          // mapPinID
    readonly radius: number                   // 0 when not stored
    readonly enabledAtStartup: boolean        // true when not stored
  }
  export interface JournalObjective {
    readonly guid: string
    readonly titleStringId: number | undefined
    readonly count: number | undefined
    readonly mutuallyExclusive: boolean
    readonly area: number | undefined         // the stored world minus one; undefined when not stored
    readonly pins: ReadonlyArray<JournalPin>
  }
  export interface JournalQuest {
    readonly guid: string
    readonly bundle: string
    readonly depotPath: string
    readonly titleStringId: number | undefined
    readonly type: QuestType
    readonly expansion: Expansion
    readonly area: number | undefined         // the stored world; undefined when not stored
    readonly phases: ReadonlyArray<ReadonlyArray<JournalObjective>>
  }
  export interface TaggedPlace {
    readonly position: WorldPosition
    readonly bundle: string
    readonly depotPath: string
    readonly chunk: number
  }
  export interface TagIndex {
    readonly visitor: LayerVisitor
    find(tag: string): ReadonlyArray<TaggedPlace>     // sorted by depotPath, then chunk
  }
  export interface CommunitySpawn {
    readonly bundle: string
    readonly depotPath: string
    readonly entry: number                            // index in communityTable
    readonly worlds: ReadonlyArray<string>            // world folders the file names, sorted
    readonly positions: ReadonlyArray<WorldPosition>  // stored cachedMapPinPosition values, in phase order
  }
  export interface CookedQuestPin {                   // one SQuestMapPinInfo record of a .w2qm file
    readonly tag: string
    readonly bundle: string
    readonly depotPath: string
    readonly index: number                            // index in mappinsInfo
    readonly positions: ReadonlyArray<WorldPosition>
  }
  export interface QuestSources {
    readonly journals: ReadonlyArray<JournalQuest>                              // sorted by guid
    readonly areas: ReadonlyMap<number, RegionId>                               // area number to region
    readonly spawns: ReadonlyMap<string, ReadonlyArray<CommunitySpawn>>         // spawn tag to entries, sorted by depotPath, then entry
    readonly questPins: ReadonlyMap<string, ReadonlyArray<CookedQuestPin>>      // the records of each region's questPinFiles, by the file's depot path, in record order
  }
  export const QUEST_PINS_CLASS = "CQuestMapPinsResource"  // chunk 0 of a .w2qm; tools/fixtures/regions.ts imports it
  export interface QuestStageInput {
    readonly sources: QuestSources
    readonly places: TagIndex
    readonly features: ReadonlyArray<Feature>
    readonly interiors: InteriorIndex | undefined
  }
  export interface ResolvedQuests {
    readonly index: QuestIndex
    readonly rows: ReadonlyArray<SourceCount>
    readonly unresolved: ReadonlyArray<{ readonly kind: string; readonly reference: string; readonly reason: string }>
  }
  export function floorAt(interiors: InteriorIndex, position: WorldPosition): FloorId | undefined
  export function createTagIndex(): TagIndex
  export function readQuestSources(game: Game, regions: ReadonlyArray<RegionSource>): QuestSources
  export function resolveQuests(region: RegionSource, input: QuestStageInput, english: StringTable): ResolvedQuests
  export function buildQuests(context: ExtractContext, region: RegionSource, regionDir: string, input: QuestStageInput): string
  export function skipQuests(context: ExtractContext, region: RegionSource, sources: QuestSources): void
  export function reportQuestsWithoutRegion(context: ExtractContext, sources: QuestSources): void
  ```

- Produces, from `tools/fixtures/quests.ts`: `export const questsPart: FixturePart`, added as one more entry of `FIXTURE_PARTS`.
- Produces, in `StoredFields` of `tools/extract/stored-fields.ts`, four accessors in the style of the others (`vectors` was added in the review fixes; `tools/extract/interiors.ts` uses it in place of its own `pointsOf`):

  ```ts
  readonly boolean: (field: string) => boolean | undefined
  /** The index of the chunk a handle points at; a null handle counts as not stored. */
  readonly chunk: (field: string) => number | undefined
  /** The chunk indexes of an array of handles; one that is not stored is empty. */
  readonly chunks: (field: string) => ReadonlyArray<number>
  /** Each `Vector` of an array, a component that is not stored as 0 and one that is not finite refused; an array that is not stored is empty. */
  readonly vectors: (field: string) => ReadonlyArray<Vector3>
  ```

  - `boolean` throws `CorruptInput` with the reason `<where>: <field> is not a boolean` for a value of another type.
  - `chunk` reads a decoded handle `{ chunk }`. Any other value, a reference to an import among them, throws `CorruptInput` with the reason `<where>: <field> is not a reference to a chunk`.
  - `chunks` throws `CorruptInput` with the reason `<where>: <field> is not a list of references to chunks` for anything other than an array whose every element is a handle `{ chunk }`.
- Modifies `tools/fixtures/pins.ts` (Plan 02): `pinRecord(name, type, tags, position, other?)` is exported, so this part writes its pin records the way `pinsPart` does.
- Modifies `tools/extract/regions.ts` (Plan 02): `AreaRecord` gains `readonly areaType: number`, the record's stored `areaType`, 0 when not stored.
- Produces: `RegionManifest.files.quests` is set for a detail region; `EXPECTED["5.0.0.1145604"]` gains `quests: 416`, `quest-objectives: 3380`, `quest-pins: 4715`.

**Reading a journal.** `readQuestSources` takes every resource of `game.list(".journal")`. A file is a quest when chunk 0 is a `CJournalResource` whose `entry` points at a `CJournalQuest` chunk; every other journal file is skipped without a report (groups, characters, the bestiary).

| Value | From | When not stored |
|---|---|---|
| `guid` | `guid` of the `CJournalQuest` | `CorruptInput` |
| `titleStringId` | `title.stringId` | `undefined` |
| `type` | `type`: `Story` and `Chapter` are `main`, `Side` is `secondary`, `MonsterHunt` is `contract`, `TreasureHunt` is `treasure-hunt` | `main` (the default is `Story`) |
| `expansion` | `contentType`: `EJCT_Vanilla` is `base`, `EJCT_EP1` is `hearts-of-stone`, `EJCT_EP2` is `blood-and-wine` | `base` |
| `area` | `world` | `undefined` |
| `phases` | The quest's `children` whose chunk class is `CJournalQuestPhase`, in array order; each phase is its `children` of class `CJournalQuestObjective`, in array order | |
| Objective `guid` | `guid` | `CorruptInput` |
| Objective `titleStringId`, `count`, `mutuallyExclusive` | `title.stringId`, `count`, `mutuallyExclusive` | `undefined`, `undefined`, `false` |
| Objective `area` | `world` minus one | `undefined` |
| Pins | The objective's `children` of class `CJournalQuestMapPin`, in array order: `mapPinID`, `radius`, `enabledAtStartup` | `undefined`, 0, `true` |

A `type` or `contentType` outside the table, or a `children` entry that is not a pointer to a chunk of the file, throws `CorruptInput` for that journal. The folder a journal lies in decides nothing.

Every value is read through `chunkFields(resource, chunk)`: `guid`, `type`, `contentType` and `mapPinID` with `string`; `world`, `count` and `radius` with `number`; a title with `struct("title")?.number("stringId")`; `mutuallyExclusive` and `enabledAtStartup` with `boolean`; `entry` with `chunk`; and `children` with `chunks`. A missing field gives the default in the table; a field stored with another type throws `CorruptInput`, as every `StoredFields` accessor does. The communities and the `.w2qm` records below are read the same way, through `chunkFields` and `records`. A `Vector` field is read with `vector`; `cachedMapPinPosition` counts only when `struct("cachedMapPinPosition")?.number("X")` is stored; the vectors of an array, such as `positions`, come from `vectors`, which reads each component with `finite("X") ?? 0` and likewise for Y and Z, so a non-finite component throws `CorruptInput`.

**Areas.** `areas` maps each `areaType` of `game/world.w2am` (`CAreaMapPinsResource.mappinsInfo[]`) to the region whose `areaNames` contain that record's `areaName`, and adds 11 for the region whose `areaNames` contain `AN_Bob` (the number comes from `commonMapManager.ws` lines 619–652; Toussaint is not in `world.w2am`). An area with no such region is left out of the map. Add `areaType: number` (0 when not stored) to Plan 02's `AreaRecord` in `readAreas`, and build `areas` from the records `readAreas(game)` returns, the reader `discoverRegions` uses, so the area file has one parser: only records whose `source` is `game/world.w2am` give an area number. In `tests/extraction/regions.test.ts`, "areas come in area order, expansions last, with the missing world marked", the expected records gain `areaType`: 1 for `AN_One`, 2 for `AN_Two`, 3 for `AN_OneWinter`, 4 for `AN_Ghost` (the values the test's `world.w2am` stores) and 0 for `AN_Beta`, whose `.reddlc` record stores none.

**Communities.** `spawns` is built from every resource of `game.list(".w2comm")` whose chunk 0 is a `CCommunity`:

- One `CommunitySpawn` per element of `communityTable`, registered under every tag of every `entities[].entitySpawnTags` of that element.
- `positions`: for each of the element's `storyPhases`, the `cachedMapPinPosition` when the property is stored and has a stored `X`. Nothing else is a position: not `spawnPointTags`, not the action points of a timetable.
- `worlds`: every string under `storyPhaseTimetable[].actionCategies[].actions[].layerName.layerName` (the misspelt `actionCategies` is the stored name) has the form `<layer>;levels\<folder>\<world>`. `worlds` is the distinct `<folder>` values of the file. Many files name none. (Corrected in the Task 2 review: names without `;` name no world, and Toussaint's are `…;dlc\bob\data\levels\bob\bob`. The folder is the second-to-last segment after the `;`; see `docs/data-sources.md`, Quests, "The worlds a community names".)

**The tag index.** `createTagIndex().visitor` records, for every entity a layer scan hands it and every one of the entity's `tags`, a `TaggedPlace` with the entity's `transform.position`, the layer's bundle and depot path and the entity's chunk index. Components and templates are not looked at.

**Resolving.** `resolveQuests(region, input, english)`:

1. The region's quests are the journals with `areas.get(quest.area) === region.id`.
2. A quest whose `titleStringId` is `undefined` or not a key of `english.strings` is left out (`no-title`), with its objectives (`quest-no-title`) and pins (`objective-not-listed`).
3. An objective whose `titleStringId` is `undefined` or not in `english.strings` is left out (`no-text`), with its pins (`objective-not-listed`).
4. `stage` counts the phases that have at least one listed objective, from 0. `order` counts the quest's listed objectives from 0, across phases. `branch` numbers the listed objectives of one phase that store `mutuallyExclusive`, from 1; other objectives have no `branch`.
5. `id` is `<quest guid>/<objective guid>`.
6. An objective with no pin has the single location `Unresolved` with reason `no-map-pin`. Otherwise each pin, in order, gives one or more locations:

   | Case, first match wins | Location | Pin counted as |
   |---|---|---|
   | No `tag` | `Unresolved`, `no-tag`, no `tag` key | skipped `no-tag` |
   | The objective's `area` is stored and `areas.get(area)` is not this region | `Unresolved`, `other-region` | skipped `other-region` |
   | `places.find(tag)` is not empty | One location per distinct position, sorted by X, Y, Z. `SearchArea` with the journal's radius when it is above 0, else `Point`. Evidence `layer-entity`: the bundle, depot path and chunk of the first place at that position | emitted |
   | A record of one of the region's `questPinFiles` (`CQuestMapPinsResource.mappinsInfo[]`) has this `tag` | The same, from the `positions` of every record of the region's files with this `tag`: one location per distinct position, each with the evidence of the first record at that position. The radius is the journal's, never the record's. Evidence `cooked-quest-pin`: the file and that record's index | emitted |
   | `spawns.get(tag)` is not empty | One `MobileTarget`. `knownPositions`: the distinct positions, sorted, of the entries whose `worlds` are all among `region.worldDirs` (an entry with no `worlds` qualifies). `evidence`: one `community` entry per spawn entry, qualifying or not, in the map's order | emitted when `knownPositions` is not empty; else skipped `mobile-other-world` when some entry has positions, else `mobile-no-position` |
   | Otherwise | `Unresolved`, `not-found` | skipped `not-found` |

   A pin with `enabledAtStartup` false wraps each of its locations in a `ConditionalTarget`.
7. `featureId` is set on a `Point` when exactly one of `input.features` lies within 0.01 m of the position on each axis. `floorId` is `floorAt(input.interiors, position)` on a `Point` or `SearchArea` when `input.interiors` is given.
8. `rows` are three rows for the region: families `quests`, `quest-objectives`, `quest-pins`, with `found` the count before any rule, and `emitted` and `skipped` as above. `unresolved` has one entry of kind `quest-pin` per location whose reason is `no-tag`, `other-region` or `not-found`, with `reference` `<objective id>#<tag>` (`#` alone without a tag), and one of kind `quest` and reason `no-title` per quest left out, with the journal's depot path as `reference`.
9. `starts` is `[]` in this task; Task 3 fills it.

`floorAt` is `locateFloor(interiors, position)?.id`, with `locateFloor` imported from `src/interiors/model.ts` (Plan 04), so the extractor and the app pick the same floor where floors overlap. Every floor of the index is a candidate; nothing is filtered by how Plan 04 found the interior.

**The stage.** `buildQuests` calls `resolveQuests` with `context.english`, calls `context.useString` for every title and objective text in the index, passes the rows to `context.coverage.source` and the entries to `context.coverage.unresolved`, encodes the index with the `QuestIndex` schema, writes `<regionDir>/quests.<hash>.json` the way the features stage writes its file, and returns the file name. `skipQuests` is for a region outside `detailRegions`: it reports the same three rows with `emitted` 0 and everything skipped as `region-not-extracted`. `reportQuestsWithoutRegion` reports, without a region, the quests whose `area` is `undefined` (`no-world`) or not in `areas` (`unknown-area`): the three rows, and one `unresolved` entry of kind `quest` per quest.

**The fixture.** `tools/fixtures/quests.ts` adds the files below. GUIDs are written `A0000000-00000000-00000000-0000000N` for quests and `B0000000-00000000-00000000-0000000N` for objectives; the tables give `N`.

Strings (no keys): 9000400 "The Fixture Errand", 9000401 "Read the notice at the crossing.", 9000402 "Search the old orchard.", 9000403 "Side with the miller.", 9000404 "Side with the baker.", 9000405 "Find the strongbox in the vault.", 9000406 "Wait until dusk.", 9000407 "Talk to the courier.", 9000408 "Follow the wandering trader.", 9000409 "Open the sealed door.", 9000410 "Report to the outpost.", 9000411 "Check the ferry landing.", 9000413 "The Fixture Contract", 9000414 "Track the beast.", 9000415 "The Wide World", 9000416 "Travel on.". IDs 9000597, 9000598 and 9000599 are used below and are deliberately in no table.

Journals:

| File (bundle) | Quest `N` | `title` | `type` | `contentType` | `world` |
|---|---|---|---|---|---|
| `gameplay/journal/quests/fixture_errand.journal` (`startup.bundle`) | 1 | 9000400 | `Side` | not stored | 1 |
| `dlc/ep1/journal/quests/fixture_contract.journal` (`ep1.bundle`) | 2 | 9000413 | `MonsterHunt` | `EJCT_EP1` | 1 |
| `gameplay/journal/quests/fixture_wide_world.journal` (`startup.bundle`) | 3 | 9000415 | not stored | not stored | not stored |
| `gameplay/journal/quests/fixture_debug.journal` (`startup.bundle`) | 4 | 9000599 | `TreasureHunt` | not stored | 1 |
| `gameplay/journal/quests/fixture_group.journal` (`startup.bundle`) | a `CJournalQuestGroup`, not a quest | | | | |

Every quest's `children` start with one `CJournalQuestDescriptionGroup`. Quest 2 has one phase with one objective, `N` = 1 (the same GUID as quest 1's first objective), title 9000414, one pin `fq_tracks` with `radius` 12. Quest 3 has one phase with objective `N` = E, title 9000416, no pin. Quest 4 has one phase with objective `N` = F, title 9000598, no pin.

Quest 1, in `children` order:

| Phase | Objective `N` | `title` | Other stored properties | Pins, in order: `mapPinID` (stored properties) |
|---|---|---|---|---|
| 1 | 1 | 9000401 | | `fq_board` |
| 1 | 2 | 9000402 | `count` 3 | `fq_orchard` (`radius` 25) |
| 2 | 3 | 9000403 | `mutuallyExclusive` true | `fq_miller` |
| 2 | 4 | 9000404 | `mutuallyExclusive` true | `fq_baker` |
| 3 | 5 | 9000405 | | `fq_strongbox` |
| 3 | 6 | 9000406 | | none |
| 3 | 7 | 9000407 | | `fq_courier` |
| 3 | 8 | 9000408 | | `fq_trader` |
| 3 | 9 | 9000409 | | `fq_door` (`enabledAtStartup` false) |
| 3 | A | 9000410 | `world` 3 | `fq_outpost` |
| 3 | B | 9000411 | | `fq_ferry`; `fq_nowhere`; a pin with no `mapPinID`; `fq_roaster` |
| 3 | C | 9000598 | | `fq_board` |
| 4 | D | 9000597 | | none |

Layer `levels/fixture_land/quests/fixture_errand.w2l` (`startup.bundle`): chunk 0 the `CLayer`, then one `CGameplayEntity` per row with parent 0, each storing `prop("tags", "TagList", [tag])` and `prop("transform", "EngineTransform", { transform: { position } })`. Write the layer with Plan 04's `writeLayer`:

| Chunk | Tag | Position |
|---|---|---|
| 1 | `fq_board` | (60, −60, 5) |
| 2 | `fq_orchard` | (120, −80, 6) |
| 3 | `fq_miller` | (90, −120, 4) |
| 4 | `fq_baker` | (160, −180, 20) |
| 5 | `fq_strongbox` | (170, −170, 5) |
| 6 | `fq_door` | (180, −160, 5) |
| 7 | `fq_ferry` | (75, −185, 2) |
| 8 | `fq_ferry` | (70, −180, 2) |

Layer `levels/other_land/quests/far.w2l` (`startup.bundle`): one `CGameplayEntity`, chunk 1, tag `fq_nowhere`, position (1, 1, 1). `other_land` is no region's folder, so the tag must stay unfound.

Pins, in a pin file of this part, mounted for `fixture_land` the way `pinsPart` mounts its expansion file. Both files are in `startup.bundle`, so the fixture keeps its two bundles, and both have paths of their own, so no file of another part is touched:

| Depot path | Compression | Content |
|---|---|---|
| `dlc/fixturequests/fixturequests.reddlc` | 0 | `pinsMounter("levels/fixture_land/fixture_land.w2w", "dlc/fixturequests/data/game/hub_pins/fixture_land.w2em")` from `tools/fixtures/regions.ts`: chunk 0 `CDLCDefinition` with `mounters` pointing at chunk 1, chunk 1 `CR4MappinsDLCMounter` with `worldFilePath` and `mappinsFilePath` to its two imports, both with flags 4, as `pinsPart` mounts its expansion file |
| `dlc/fixturequests/data/game/hub_pins/fixture_land.w2em` | 1 | `pinFile([pinRecord("fixture_quest_board", "NoticeBoard", ["fixture_quest_board"], [60, -60, 5]), pinRecord("fixture_quest_vault_entrance", "Entrance", ["fixture_quest_vault_entrance"], [145, -170, 5])])`, with `pinFile` from `tools/fixtures/regions.ts` and `pinRecord` from `tools/fixtures/pins.ts`: one `CEntityMapPinsResource` whose `mappinsInfo` holds the two records, property types as in `pinsPart` |

`expansionOf` makes both pins `base`. Neither has a name string.

Interior: `roomEntity({ guid: "90000000-00000000-00000000-00000001", texture: "fixture_quest_vault", box: { minX: 150, minY: -190, minZ: 0, maxX: 190, maxY: -150, maxZ: 10 } })` in `levels/fixture_land/quests/fixture_vault.w2l` (`startup.bundle`), written with Plan 04's `writeLayer`. The GUID `90000000-00000000-00000000-00000001` is one no Plan 04 fixture entity uses, so Plan 04's interior IDs get no `~1`/`~2`. Picture: `flatPicture("fixture_quest_vault", 320, 320, [255, 255, 0])`, the texture `gameplay/gui_new/interiors/fixture_quest_vault.png` (40 m at 0.125 m per pixel). The entrance pin above, at (145, −170, 5), is 5 m from the footprint, so Plan 04's entrance rule links it to this interior as `nearest`.

Communities (`startup.bundle`); "Names" lists the `layerName` strings of the file's one timetable:

| File | `communityTable` element: spawn tags; cached positions of its phases, in order | Names |
|---|---|---|
| `gameplay/community/fixture_courier.w2comm` | 0: `fq_courier`; (110, −100, 5), (112, −102, 5), (110, −100, 5), not stored | `quests\courier;levels\fixture_land\fixture_land` |
| | 1: `fq_bystander`; (1, 1, 1) | |
| `gameplay/community/fixture_courier_road.w2comm` | 0: `fq_courier`; (114, −104, 5) | none |
| `gameplay/community/fixture_trader.w2comm` | 0: `fq_trader`; (150, −60, 5) | `quests\trader;levels\fixture_land\fixture_land` and `quests\trader;levels\other_land\other_land` |
| `gameplay/community/fixture_roaster.w2comm` | 0: `fq_roaster`; not stored | `quests\roaster;levels\fixture_land\fixture_land` |

Cooked quest pins: `game/hub_pins/fixture_land.w2qm` in `startup.bundle`, compression 1, where `discoverRegions` looks for it. No earlier part writes this file. It is one `CQuestMapPinsResource` chunk whose `mappinsInfo` is `array:2,0,SQuestMapPinInfo`; a record stores `tag` (`CName`), `type` (`CName`), `radius` (`Float`) and `positions` (`array:2,0,Vector`, each made with `vector`). Records, in this order: `fq_tracks`, type `MonsterQuest`, one position (130, −140, 3), `radius` 9; then `fq_orchard`, type `SideQuest`, one position (0.5, 0.5, 0.5), `radius` 99. The layout is in data sources, section Pin resources, subsection Quest pins: `.w2qm`.

- [ ] **Step 1: Read the merged code this task builds on**

Read `tools/fixtures/write-resource.ts`, `tools/fixtures/write-layer.ts`, `tools/fixtures/pins.ts`, `tools/fixtures/interiors.ts`, `tools/extract/layers.ts`, `tools/extract/interiors.ts`, `tools/extract/regions.ts`, `src/interiors/model.ts`, the `InteriorIndex` schema and the region loop of `tools/extract/run.ts`. Check each row of "Interfaces this plan assumes" that names Task 2 and note what differs before writing anything.

- [ ] **Step 2: Write the failing test `tests/extraction/quests.test.ts`**

```ts
import { dirname, join } from "node:path"
import { Schema } from "effect"
import { beforeAll, expect, test } from "vitest"
import { type AtlasEntry, CoverageReport, InteriorIndex, QuestIndex, type QuestLocation, RegionManifest, StringsFile } from "../../src/data/schema.ts"
import { runExtract } from "../../tools/extract/run.ts"
import { emptyDir, fixtureGame, readJson } from "./helpers.ts"

const Q1 = "A0000000-00000000-00000000-00000001"
const Q2 = "A0000000-00000000-00000000-00000002"
const objective = (quest: string, n: string): string => `${quest}/B0000000-00000000-00000000-0000000${n}`
const LAYER = "levels/fixture_land/quests/fixture_errand.w2l"
const layer = (index: number) => ({ join: "layer-entity", bundle: "startup.bundle", depotPath: LAYER, index })

interface Extracted {
  readonly entry: AtlasEntry
  readonly quests: QuestIndex
  readonly interiors: InteriorIndex
  readonly coverage: CoverageReport
  readonly strings: StringsFile
  readonly questsFile: string
}
const extract = async (): Promise<Extracted> => {
  const out = emptyDir()
  const entry = await runExtract({ gameRoot: fixtureGame(), out, detailRegions: ["fixture-land"] })
  const manifestPath = join(out, entry.regions.find((region) => region.id === "fixture-land")!.manifest)
  const manifest = Schema.decodeUnknownSync(RegionManifest)(readJson(manifestPath))
  const file = (name: string | undefined): unknown => readJson(join(dirname(manifestPath), name!))
  return {
    entry,
    quests: Schema.decodeUnknownSync(QuestIndex)(file(manifest.files.quests)),
    interiors: Schema.decodeUnknownSync(InteriorIndex)(file(manifest.files.interiors)),
    coverage: Schema.decodeUnknownSync(CoverageReport)(readJson(join(out, entry.coverage))),
    strings: Schema.decodeUnknownSync(StringsFile)(readJson(join(out, entry.locales[0]!.strings))),
    questsFile: manifest.files.quests!,
  }
}

let data: Extracted
beforeAll(async () => {
  data = await extract()
}, 120_000)

const quest = (id: string) => data.quests.quests.find((candidate) => candidate.id === id)!
const locations = (questId: string, n: string): ReadonlyArray<QuestLocation> =>
  quest(questId).objectives.find((candidate) => candidate.id === objective(questId, n))!.locations

test("a quest is listed with its type, expansion, title and journal; quests without a region or a title are not", () => {
  expect(data.quests.region).toBe("fixture-land")
  expect(data.quests.quests.map(({ id, type, expansion, titleStringId, journal }) => ({ id, type, expansion, titleStringId, journal }))).toEqual([
    { id: Q1, type: "secondary", expansion: "base", titleStringId: "9000400", journal: { bundle: "startup.bundle", depotPath: "gameplay/journal/quests/fixture_errand.journal" } },
    { id: Q2, type: "contract", expansion: "hearts-of-stone", titleStringId: "9000413", journal: { bundle: "ep1.bundle", depotPath: "dlc/ep1/journal/quests/fixture_contract.journal" } },
  ])
})

test("objectives keep the journal's order, and stage and branch come from the phases and the stored flag", () => {
  expect(quest(Q1).objectives.map(({ id, order, stage, branch, textStringId, count }) => ({ id, order, stage, branch, textStringId, count }))).toEqual([
    { id: objective(Q1, "1"), order: 0, stage: 0, branch: undefined, textStringId: "9000401", count: undefined },
    { id: objective(Q1, "2"), order: 1, stage: 0, branch: undefined, textStringId: "9000402", count: 3 },
    { id: objective(Q1, "3"), order: 2, stage: 1, branch: 1, textStringId: "9000403", count: undefined },
    { id: objective(Q1, "4"), order: 3, stage: 1, branch: 2, textStringId: "9000404", count: undefined },
    { id: objective(Q1, "5"), order: 4, stage: 2, branch: undefined, textStringId: "9000405", count: undefined },
    { id: objective(Q1, "6"), order: 5, stage: 2, branch: undefined, textStringId: "9000406", count: undefined },
    { id: objective(Q1, "7"), order: 6, stage: 2, branch: undefined, textStringId: "9000407", count: undefined },
    { id: objective(Q1, "8"), order: 7, stage: 2, branch: undefined, textStringId: "9000408", count: undefined },
    { id: objective(Q1, "9"), order: 8, stage: 2, branch: undefined, textStringId: "9000409", count: undefined },
    { id: objective(Q1, "A"), order: 9, stage: 2, branch: undefined, textStringId: "9000410", count: undefined },
    { id: objective(Q1, "B"), order: 10, stage: 2, branch: undefined, textStringId: "9000411", count: undefined },
  ])
})

test("two quests that share an objective GUID get two objective IDs", () => {
  expect(quest(Q2).objectives.map((candidate) => candidate.id)).toEqual([objective(Q2, "1")])
  const ids = data.quests.quests.flatMap((candidate) => candidate.objectives.map((entry) => entry.id))
  expect(new Set(ids).size).toBe(ids.length)
  expect(ids).toHaveLength(12)
})

test("a point pin takes the placed entity's position, its evidence and the feature standing there", () => {
  expect(locations(Q1, "1")).toEqual([
    { _tag: "Point", tag: "fq_board", position: { x: 60, y: -60, z: 5 }, featureId: "fixture-land/NoticeBoard/fixture_quest_board", evidence: layer(1) },
  ])
  expect(locations(Q1, "3")).toEqual([{ _tag: "Point", tag: "fq_miller", position: { x: 90, y: -120, z: 4 }, evidence: layer(3) }])
})

test("a pin with a radius is a search area, and a placed entity wins over the cooked record", () => {
  expect(locations(Q1, "2")).toEqual([{ _tag: "SearchArea", tag: "fq_orchard", centre: { x: 120, y: -80, z: 6 }, radius: 25, evidence: layer(2) }])
})

test("a pin inside an interior carries the floor, and one above it does not", () => {
  const vault = data.interiors.interiors.find((interior) =>
    interior.entrances.some((entrance) => entrance.featureId === "fixture-land/Entrance/fixture_quest_vault_entrance"),
  )!
  const floorId = vault.floors[0]!.id
  expect(locations(Q1, "5")).toEqual([{ _tag: "Point", tag: "fq_strongbox", position: { x: 170, y: -170, z: 5 }, floorId, evidence: layer(5) }])
  expect(locations(Q1, "4")).toEqual([{ _tag: "Point", tag: "fq_baker", position: { x: 160, y: -180, z: 20 }, evidence: layer(4) }])
})

test("a pin that starts disabled is a conditional target around its location", () => {
  const [door] = locations(Q1, "9")
  expect(door?._tag).toBe("ConditionalTarget")
  expect(door?._tag === "ConditionalTarget" && door.condition).toBe("disabled-at-start")
  expect(door?._tag === "ConditionalTarget" && door.target._tag === "Point" && door.target.position).toEqual({ x: 180, y: -160, z: 5 })
  expect(door?._tag === "ConditionalTarget" && door.target._tag === "Point" && door.target.floorId).toBeTypeOf("string")
})

test("a spawned character is a mobile target with the cached positions of files that name no other world", () => {
  expect(locations(Q1, "7")).toEqual([
    {
      _tag: "MobileTarget",
      entityTag: "fq_courier",
      knownPositions: [{ x: 110, y: -100, z: 5 }, { x: 112, y: -102, z: 5 }, { x: 114, y: -104, z: 5 }],
      evidence: [
        { join: "community", bundle: "startup.bundle", depotPath: "gameplay/community/fixture_courier.w2comm", index: 0 },
        { join: "community", bundle: "startup.bundle", depotPath: "gameplay/community/fixture_courier_road.w2comm", index: 0 },
      ],
    },
  ])
  expect(locations(Q1, "8")).toEqual([
    {
      _tag: "MobileTarget",
      entityTag: "fq_trader",
      knownPositions: [],
      evidence: [{ join: "community", bundle: "startup.bundle", depotPath: "gameplay/community/fixture_trader.w2comm", index: 0 }],
    },
  ])
})

test("one pin placed twice gives two points; the other pins of the objective keep their order", () => {
  expect(locations(Q1, "B")).toEqual([
    { _tag: "Point", tag: "fq_ferry", position: { x: 70, y: -180, z: 2 }, evidence: layer(8) },
    { _tag: "Point", tag: "fq_ferry", position: { x: 75, y: -185, z: 2 }, evidence: layer(7) },
    { _tag: "Unresolved", tag: "fq_nowhere", reason: "not-found" },
    { _tag: "Unresolved", reason: "no-tag" },
    {
      _tag: "MobileTarget",
      entityTag: "fq_roaster",
      knownPositions: [],
      evidence: [{ join: "community", bundle: "startup.bundle", depotPath: "gameplay/community/fixture_roaster.w2comm", index: 0 }],
    },
  ])
})

test("nothing is placed without a stored position", () => {
  expect(locations(Q1, "6")).toEqual([{ _tag: "Unresolved", reason: "no-map-pin" }])
  expect(locations(Q1, "A")).toEqual([{ _tag: "Unresolved", tag: "fq_outpost", reason: "other-region" }])
  const text = JSON.stringify(data.quests)
  expect(text).not.toContain('{"x":0,"y":0,"z":0}')
  expect(text).not.toContain('{"x":1,"y":1,"z":1}')
  expect(text).not.toContain('{"x":150,"y":-60,"z":5}')
  expect(text).not.toContain('{"x":0.5,"y":0.5,"z":0.5}')
})

test("the cooked quest pin is the fallback, with the journal's radius", () => {
  const [tracks] = locations(Q2, "1")
  expect(tracks?._tag === "SearchArea" && { tag: tracks.tag, centre: tracks.centre, radius: tracks.radius, join: tracks.evidence.join }).toEqual({
    tag: "fq_tracks",
    centre: { x: 130, y: -140, z: 3 },
    radius: 12,
    join: "cooked-quest-pin",
  })
})

test("the coverage report counts what was found, listed and left out, and why", () => {
  const pinsSkipped = [
    { reason: "mobile-no-position", count: 1 },
    { reason: "mobile-other-world", count: 1 },
    { reason: "no-tag", count: 1 },
    { reason: "not-found", count: 1 },
    { reason: "objective-not-listed", count: 1 },
    { reason: "other-region", count: 1 },
  ]
  const rows = data.coverage.sources.filter((source) => ["quests", "quest-objectives", "quest-pins"].includes(source.family))
  expect(rows).toEqual([
    { family: "quest-objectives", found: 16, emitted: 12, skipped: [{ reason: "no-text", count: 2 }, { reason: "no-world", count: 1 }, { reason: "quest-no-title", count: 1 }] },
    { family: "quest-objectives", region: "fixture-land", found: 15, emitted: 12, skipped: [{ reason: "no-text", count: 2 }, { reason: "quest-no-title", count: 1 }] },
    { family: "quest-pins", found: 15, emitted: 9, skipped: pinsSkipped },
    { family: "quest-pins", region: "fixture-land", found: 15, emitted: 9, skipped: pinsSkipped },
    { family: "quests", found: 4, emitted: 2, skipped: [{ reason: "no-title", count: 1 }, { reason: "no-world", count: 1 }] },
    { family: "quests", region: "fixture-land", found: 3, emitted: 2, skipped: [{ reason: "no-title", count: 1 }] },
  ])
  const unresolved = data.coverage.unresolved.filter((entry) => entry.kind === "quest" || entry.kind === "quest-pin")
  expect(unresolved).toEqual([
    { kind: "quest", reference: "gameplay/journal/quests/fixture_debug.journal", reason: "no-title" },
    { kind: "quest", reference: "gameplay/journal/quests/fixture_wide_world.journal", reason: "no-world" },
    { kind: "quest-pin", reference: `${objective(Q1, "A")}#fq_outpost`, reason: "other-region" },
    { kind: "quest-pin", reference: `${objective(Q1, "B")}#`, reason: "no-tag" },
    { kind: "quest-pin", reference: `${objective(Q1, "B")}#fq_nowhere`, reason: "not-found" },
  ])
})

test("listed text is shipped and text that is not listed is not", () => {
  expect(data.strings.strings["9000400"]).toBe("The Fixture Errand")
  expect(data.strings.strings["9000411"]).toBe("Check the ferry landing.")
  expect(data.strings.strings["9000414"]).toBe("Track the beast.")
  expect("9000415" in data.strings.strings).toBe(false)
  expect("9000416" in data.strings.strings).toBe(false)
})

test("a second run writes the same quest file", { timeout: 120_000 }, async () => {
  expect((await extract()).questsFile).toBe(data.questsFile)
  expect(data.questsFile).toMatch(/^quests\.[0-9a-f]{16}\.json$/)
})
```

Add to `tests/extraction/stored-fields.test.ts`:

```ts
test("boolean, chunk and chunks read flags and pointers to chunks of the same file", () => {
  const fields = storedFields("fixture_errand.journal", "chunk 4", {
    flag: true,
    entry: { chunk: 2 },
    none: null,
    children: [{ chunk: 5 }, { chunk: 6 }],
    imported: { import: "a.w2ent", className: "CEntityTemplate" },
    mixed: [{ chunk: 5 }, null],
    word: "yes",
  })
  expect([fields.boolean("flag"), fields.boolean("missing")]).toEqual([true, undefined])
  expect([fields.chunk("entry"), fields.chunk("none"), fields.chunk("missing")]).toEqual([2, undefined, undefined])
  expect([fields.chunks("children"), fields.chunks("missing")]).toEqual([[5, 6], []])
  expect(caught(() => fields.boolean("word"))).toMatchObject({ _tag: "CorruptInput", reason: "chunk 4: word is not a boolean" })
  expect(caught(() => fields.chunk("imported"))).toMatchObject({ reason: "chunk 4: imported is not a reference to a chunk" })
  expect(caught(() => fields.chunks("mixed"))).toMatchObject({ reason: "chunk 4: mixed is not a list of references to chunks" })
})
```

- [ ] **Step 3: Run the tests to verify they fail**

Run: `pnpm test tests/extraction/quests.test.ts tests/extraction/stored-fields.test.ts`
Expected: FAIL, cannot find `../../tools/extract/quests.ts`, and `fields.boolean is not a function`.

- [ ] **Step 4: Write `tools/fixtures/quests.ts` and add it to the list in `tools/fixtures/build.ts`**

Build every file from the tables in this task with the resource writer; write no bytes by hand. Export `pinRecord` from `tools/fixtures/pins.ts` for the pin file, and change nothing else in that file. Class and property names are the stored ones named in this task and in data sources, section Quests. The journal tree is `CJournalResource.entry` → `CJournalQuest.children` → `CJournalQuestPhase.children` → `CJournalQuestObjective.children` → `CJournalQuestMapPin`, each child a pointer to a chunk whose parent is the entry above it.

Add `questsPart` to `FIXTURE_PARTS`. The fixture now has two more pins, one more pin file, a quest pin file, one more interior and its picture, and, once Step 6 wires the stage, a quest file, 14 more shipped strings and five more unresolved rows. Tests of earlier plans that compare whole values change as follows; change exactly these lines and loosen nothing to a range. The rows that follow from the fixture (its files, pins, strings and the vault) change with this step, the rest when Step 6 wires the stage; make all the edits in Step 6 and run the whole suite in Step 9.

| File, test | Change |
|---|---|
| `tests/extraction/fixture-game.test.ts`, "the fixture game root opens like an installed game" | `game.list(".w2em")` gains `["startup.bundle", "dlc/fixturequests/data/game/hub_pins/fixture_land.w2em", 1]` between the two entries; `pinFiles` gains `{ depotPath: "dlc/fixturequests/data/game/hub_pins/fixture_land.w2em", expansion: "base" }` between the two entries; `questPinFiles` is `["game/hub_pins/fixture_land.w2qm"]`. `game.bundles` does not change |
| `tests/extraction/run.test.ts`, "the two same-named pins become ~1 and ~2 with different sources and one collision entry" | The list of feature IDs gains `"fixture-land/Entrance/fixture_quest_vault_entrance"` and `"fixture-land/NoticeBoard/fixture_quest_board"`, in code-unit order (after `ArmorRepairTable`, before `RoadSign`) |
| `tests/extraction/run.test.ts`, "the output is atlas.json, the marker and hashed files under data" | The file list gains `"data/regions/fixture-land/quests.<hash>.json"`, after the manifest; the marker `data/.atlas-export` stays in the list and out of the hash check |
| `tests/extraction/run.test.ts`, "a tag with a space and capitals is escaped in the ID and exact in sourceTag" | Compare `data.coverage.unresolved.filter((row) => row.kind === "pin-custom-name")` with the same one row. The quest rows have their own test in this task |
| `tests/extraction/run.test.ts`, "the strings file holds only the strings a manifest or the legend refers to" | The expected `strings` gain the 14 entries 9000400 to 9000411, 9000413 and 9000414 with the texts in the list above. 9000415 and 9000416 stay out |
| `tests/extraction/run.test.ts`, "the coverage report counts every family" | `pins`: 10 in the total row and in the `fixture-land` row (Plan 04 left 8). `pin-types`: 1 more (`NoticeBoard`), 5 in all; Plan 04's fixture already has `Entrance` pins. `strings`: 14 more found and emitted |
| `tests/extraction/run.test.ts`, "the region manifest has the map's bounds and both layers" | `files` gains `quests: expect.stringMatching(/^quests\.[0-9a-f]{16}\.json$/)` |
| `tests/extraction/legend.test.ts`, "a run writes the legend, names it in atlas.json and ships its strings" | `pinTypes` gains `{ pinType: "NoticeBoard" }` between `Entrance` and `RoadSign`; `strings.strings` gains the 14 entries of the strings row above |
| `tests/extraction/fixture-game.test.ts`, "the fixture has an obfuscated English table and a plain second table" | The English list gains the 16 entries 9000400 to 9000411 and 9000413 to 9000416, in ID order; `en.keys.size` stays 7, because the quest strings have no keys |
| `tests/extraction/interiors.test.ts`, "the collector finds the five interiors, two of them through one template that is read once"; "the run writes the fixture's interiors with their floors and entrances"; "floor pictures are lossless WebP files in one hashed folder, one per picture name"; "the coverage report counts floors, entrances and pictures, and names what is missing" | The vault adds one interior with one floor and one picture, and one `nearest` entrance; the errand and vault layers add two layers to the scan of `fixture_land`. Change the `scanLayers` count, the `sources` indexes, the interior, floor and entrance lists and the `interior-entrances`, `interiors` and `interior-textures` rows to the hand-counted new values |

Those are the numbers against Plan 02's fixture. Plans 03 and 04 changed some of the same lines before this plan, and Plan 04 has tests of its own that count the fixture's pins, legend types, interiors or search entries: run `pnpm test`, and for every other test that fails only because of the two pins, the vault interior, the quest file or the quest strings, set the expected value to the hand-counted new one. Name each such test in the commit message.

- [ ] **Step 5: Write `tools/extract/quests.ts` from the Interfaces block**

First add `boolean`, `chunk` and `chunks` to `storedFields` in `tools/extract/stored-fields.ts`, as the Interfaces block gives them. Validate every stored value before use and throw `CorruptInput` with the journal's or community's depot path on a wrong shape. Brand positions and IDs with `Schema.decodeSync`, as the features stage does, never with a cast. `english.strings` is a `Map` keyed by number; "in the English table" is `english.strings.has(id)`. `buildQuests` calls `context.useString` only for IDs that passed that check, so it adds no `string` row to the unresolved list.

- [ ] **Step 6: Wire the stage into `tools/extract/run.ts` and add the expected counts**

- Before the region loop: `const questSources = readQuestSources(context.game, regions)`.
- In a detail region: create `const places = createTagIndex()` before the layer scan and add `places.visitor` to the visitors of the one `scanLayers` call. After the features and interiors stages, set `files.quests` to `buildQuests(context, region, regionDir, { sources: questSources, places, features, interiors: interiors?.index })`, with `features`, the array the features stage returned, and the `InteriorIndex` of the `RegionInteriors` that `buildInteriors` returned. `buildQuests` returns no promise, so it is not awaited.
- In any other region: `skipQuests(context, region, questSources)`.
- After the loop: `reportQuestsWithoutRegion(context, questSources)`.
- In `tools/extract/report.ts`, add `quests: 416`, `"quest-objectives": 3380` and `"quest-pins": 4715` to the entry for build `5.0.0.1145604`.

- [ ] **Step 7: Run the test to verify it passes**

Run: `pnpm test tests/extraction/quests.test.ts tests/extraction/stored-fields.test.ts`
Expected: 22 tests pass: 14 in `quests.test.ts` and 8 in `stored-fields.test.ts`.

- [ ] **Step 8: Add the real game to `tests/extraction/real-game.test.ts`**

Inside the `describe` block. The expected values are the research's measurements of build 5.0.0.1145604, recomputed on 2026-12-08 under this task's rules from the research's per-pin table. Positions are given to four decimals.

```ts
const SQ107 = "5C8108FD-45D9966D-21960981-F9AFBBD2"
const near = (actual: { readonly x: number; readonly y: number; readonly z: number } | undefined, x: number, y: number, z: number): void => {
  expect(actual?.x).toBeCloseTo(x, 3)
  expect(actual?.y).toBeCloseTo(y, 3)
  expect(actual?.z).toBeCloseTo(z, 3)
}

test("quests of Velen and Novigrad", { timeout: 900_000 }, () => {
  const game = openGame(root!)
  const regions = discoverRegions(game)
  const region = regions.find((candidate) => candidate.id === "velen-novigrad")!
  const sources = readQuestSources(game, regions)
  const objectives = sources.journals.flatMap((journal) => journal.phases.flat())
  expect(sources.journals).toHaveLength(416)
  expect(sources.journals.filter((journal) => journal.area === undefined)).toHaveLength(26)
  expect(objectives).toHaveLength(3380)
  expect(new Set(objectives.map((entry) => entry.guid)).size).toBe(3374)
  expect(objectives.flatMap((entry) => entry.pins)).toHaveLength(4715)
  expect([1, 9, 2, 11].map((area) => sources.areas.get(area))).toEqual(["velen-novigrad", "velen-novigrad", "skellige", "toussaint"])

  const places = createTagIndex()
  scanLayers(game, region.worldDirs, [places.visitor])
  const english = readStringTable(game.stringTable("en"))
  const { index, rows } = resolveQuests(region, { sources, places, features: [], interiors: undefined }, english)
  const sorted = rows.map((row) => ({ ...row, skipped: [...(row.skipped ?? [])].sort((a, b) => (a.reason < b.reason ? -1 : a.reason > b.reason ? 1 : 0)) }))
  expect(sorted).toEqual([
    { family: "quests", region: "velen-novigrad", found: 185, emitted: 185, skipped: [] },
    { family: "quest-objectives", region: "velen-novigrad", found: 1473, emitted: 1460, skipped: [{ reason: "no-text", count: 13 }] },
    {
      family: "quest-pins",
      region: "velen-novigrad",
      found: 2108,
      // The research measured 1604 and 121, but its regex dropped the
      // `…;dlc\bob\data\levels\bob\bob` layer names: Palmerin (3 pins) and Milton (2)
      // of q701ahook come from communities that also name Toussaint.
      emitted: 1599,
      skipped: [
        { reason: "mobile-no-position", count: 247 },
        { reason: "mobile-other-world", count: 126 },
        { reason: "no-tag", count: 2 },
        { reason: "not-found", count: 96 },
        { reason: "objective-not-listed", count: 22 },
        { reason: "other-region", count: 16 },
      ],
    },
  ])
  const tags = new Map<string, number>()
  for (const quest of index.quests) for (const entry of quest.objectives) for (const location of entry.locations) tags.set(location._tag, (tags.get(location._tag) ?? 0) + 1)
  expect(Object.fromEntries(tags)).toEqual({ ConditionalTarget: 654, MobileTarget: 526, Point: 374, SearchArea: 467, Unresolved: 217 })
  expect(index.quests.filter((quest) => quest.objectives.some((entry) => entry.branch !== undefined))).toHaveLength(0)

  const quest = index.quests.find((candidate) => candidate.id === SQ107)!
  expect({ type: quest.type, expansion: quest.expansion, title: quest.titleStringId, journal: quest.journal.depotPath }).toEqual({
    type: "secondary",
    expansion: "base",
    title: "521042",
    journal: "dlc/dlc7/journal/quests/sq107pigs.journal",
  })
  expect(quest.objectives.map((entry) => entry.textStringId)).toEqual([
    "521043", "521044", "521601", "526785", "533215",
    "524097", "524127", "524128", "524470", "533342",
    "529315", "531257", "531306", "533240", "1073487",
  ])
  expect(quest.objectives.map((entry) => entry.stage)).toEqual([0, 0, 0, 0, 0, 1, 1, 1, 1, 1, 2, 2, 2, 2, 2])
  expect(quest.objectives[0]!.id).toBe(`${SQ107}/E3990709-4717D71E-E7E323BF-E028BD9D`)
  expect(quest.objectives[5]!.count).toBe(9)
  const at = (order: number): ReadonlyArray<QuestLocation> => quest.objectives[order]!.locations

  const [hut] = at(2)
  expect(hut?._tag === "Point" && { tag: hut.tag, ...hut.evidence, bundle: "" }).toEqual({
    tag: "sq107_pin_vault",
    join: "layer-entity",
    bundle: "",
    depotPath: "dlc/dlc7/levels/novigrad/sq107/vault/mappins/sq107_vault_location.w2l",
    index: 1,
  })
  near(hut?._tag === "Point" ? hut.position : undefined, 1547.8201, -31.4197, 11.1537)

  const [windmill, ...pigs] = at(5)
  expect(windmill?._tag === "SearchArea" && windmill.radius).toBe(15)
  near(windmill?._tag === "SearchArea" ? windmill.centre : undefined, 1253.4077, 84.836, 30.9993)
  expect(pigs.map((pig) => pig._tag === "MobileTarget" && pig.knownPositions.length)).toEqual([1, 1, 1, 1, 1, 1, 1, 1, 1])

  const [herd] = at(0)
  expect(herd?._tag === "MobileTarget" && herd.entityTag).toBe("sq107_pig")
  expect(herd?._tag === "MobileTarget" && herd.knownPositions.length).toBe(16)
  near(herd?._tag === "MobileTarget" ? herd.knownPositions[0] : undefined, 1216.4509, 31.5135, 36.3942)
  expect(herd?._tag === "MobileTarget" && [...new Set(herd.evidence.map((entry) => entry.depotPath))]).toEqual([
    "dlc/dlc7/data/spawnsets/sq107_pigs_house01.w2comm",
    "dlc/dlc7/data/spawnsets/sq107_pigs_house02.w2comm",
    "dlc/dlc7/data/spawnsets/sq107_pigs_house03.w2comm",
    "dlc/dlc7/data/spawnsets/sq107_temple_pigs.w2comm",
  ])

  const [fool] = at(1)
  expect(fool?._tag === "MobileTarget" && fool.knownPositions.length).toBe(2)
  near(fool?._tag === "MobileTarget" ? fool.knownPositions[0] : undefined, 1240.8069, 96.6763, 28.8824)
  near(fool?._tag === "MobileTarget" ? fool.knownPositions[1] : undefined, 1447.72, -96.4271, 4.9466)

  expect(at(3).map((wolf) => wolf._tag === "MobileTarget" && wolf.knownPositions.length)).toEqual([1, 1, 1])
  expect(at(4)).toMatchObject([{ _tag: "MobileTarget", entityTag: "sq107_harassers", knownPositions: [] }])
  for (const order of [6, 8, 9]) expect(at(order)).toEqual([{ _tag: "Unresolved", reason: "no-map-pin" }])

  const [reward] = at(10)
  near(reward?._tag === "Point" ? reward.position : undefined, 1234.6592, 47.9304, 33.1604)
  const [clues] = at(11)
  expect(clues?._tag === "SearchArea" && clues.radius).toBe(38)
  near(clues?._tag === "SearchArea" ? clues.centre : undefined, 1461.0352, -89.8829, 7.6641)
  expect(at(12).map((location) => location._tag)).toEqual(["MobileTarget", "SearchArea"])
  const [, circle] = at(12)
  expect(circle?._tag === "SearchArea" && circle.radius).toBe(5)
  near(circle?._tag === "SearchArea" ? circle.centre : undefined, 1443.6134, -94.6772, 4.9466)
  const [gate] = at(13)
  near(gate?._tag === "Point" ? gate.position : undefined, 1494.2748, -81.5791, 7.5671)
  const [vaultPig] = at(14)
  near(vaultPig?._tag === "MobileTarget" ? vaultPig.knownPositions[0] : undefined, 1464.0315, -87.595, 7.6641)
  game.close()
})
```

Add the imports the block needs: `discoverRegions`, `scanLayers`, `readStringTable` (from `tools/extract/locales.ts`), `createTagIndex`, `readQuestSources`, `resolveQuests` and the type `QuestLocation`. The bundle of the hog hut's layer is blanked in the comparison because one layer can be in more than one bundle and Plan 02's rule picks the first by name.

Plan 02's test "the whole pipeline, twice" in the same file compares three whole values that the quest stage changes. Change exactly these:

| Assertion | Change |
|---|---|
| `coverage.unresolved` equals the three `pin-custom-name` rows | Compare `coverage.unresolved.filter((row) => row.kind === "pin-custom-name")` with the same three rows. The quest stage adds rows of kind `quest` and `quest-pin` |
| The `strings` row, found and emitted | 1,642 more than the value the test holds before this task: Velen's 185 quest titles and 1,460 objective texts are 1,642 distinct string IDs (three objective texts, 433860, 1059807 and 1103274, are each used twice), and none of them is a place name (measured on 2026-12-08 against the 262 name IDs of the pins and regions). Against Plan 04's 291 that is 1,933, provided none of the quest strings is one of the legend's names; if the test shows less, count the overlap before changing the value |
| `Object.keys(strings.strings)` has that many entries | The same new number |

Plan 03 already narrowed that test's comparison of `coverage.sources` to four families, so the quest rows do not touch it. If the new `strings` count is not the old one plus 1,642, do not edit the number: list the string IDs that are shared or missing and report them.

Run, with the owner's game root set in `ATLAS_GAME_ROOT`: `pnpm test tests/extraction/real-game.test.ts`
Expected: this test passes with the earlier ones. It reads every layer of the `novigrad` world, which takes minutes.

If a count differs, do not edit the number. List the pins that differ, by reason, and compare them with data sources, section Quests. The difference is either a rule this task states wrongly or a reader that decodes a file differently from the research. Report it to the owner with the list.

Run: `pnpm test tests/extraction/real-game.test.ts`
Expected: without the variable, every test in the file is skipped.

- [ ] **Step 9: Run the checks and commit**

Run: `pnpm test && pnpm run typecheck && pnpm run lint && pnpm run format:check`
Expected: all pass.

```bash
git add tools/extract/quests.ts tools/extract/run.ts tools/extract/report.ts tools/extract/regions.ts tools/extract/stored-fields.ts tools/fixtures/quests.ts tools/fixtures/build.ts tools/fixtures/pins.ts tests/extraction
git commit -m "feat: resolve journal map pins to placed entities, cooked pins and communities"
```

---

### Task 3: Quest starts from the quest graphs

Rules: [data sources](../../data-sources.md), section Quests, subsections Quest graph and Where a quest starts. This is its own task because it rests on one rule that the game does not state: which quest a script block belongs to. A reviewer can reject this task without touching Task 2.

**Files:**
- Create: `tools/extract/quest-starts.ts`
- Modify: `tools/extract/quests.ts`, `tools/extract/report.ts`, `tools/fixtures/quests.ts`, `tools/fixtures/write-resource.ts`, `tests/extraction/cr2w.test.ts`
- Test: `tests/extraction/quest-starts.test.ts`, `tests/extraction/real-game.test.ts`

**Interfaces:**
- Consumes: Task 2's `QuestSources` (with its `questPins` field, the cooked `.w2qm` records `resolveQuests` falls back to; a `QuestSources` literal names it), `resolveQuests`, `reportQuestsWithoutRegion`; `parseResource`, which returns a stored `CVariant` as `null` or `{ variantType: string; value: unknown }`; `chunkFields` and `StoredFields` from `tools/extract/stored-fields.ts`, with Task 2's `boolean`, `chunk` and `chunks`; `Game`; `FixtureValue`, `prop`, `writeResource` from `tools/fixtures/write-resource.ts`; `fixtureGame`, `emptyDir`, `readJson` from `tests/extraction/helpers.ts`.
- Produces, from `tools/extract/quest-starts.ts`:

  ```ts
  export interface StartMarker {
    readonly quest: string                                  // quest GUID
    readonly marker: "notice-board" | "quest-available"
    readonly tag: string
    readonly bundle: string
    readonly depotPath: string
    readonly chunk: number                                  // the script block
  }
  export interface UnattributedMarker {
    readonly depotPath: string
    readonly chunk: number
    readonly tag: string
    readonly reason: "ambiguous" | "no-journal-reference"
  }
  export interface StartScan {
    readonly markers: ReadonlyArray<StartMarker>            // sorted by depotPath, then chunk
    readonly unattributed: ReadonlyArray<UnattributedMarker> // sorted the same way
  }
  export function readStartMarkers(game: Game, questGuids: ReadonlySet<string>): StartScan
  ```

- Produces, added to `FixtureValue` in `tools/fixtures/write-resource.ts`: `| { readonly variant: { readonly type: string; readonly value: FixtureValue } }`. It is written for a property of type `CVariant` as a `u16` name index of `type`, a `u32` size that counts itself and the value, then the value written as a value of type `type`. `type` joins the names table where the value's other names do. Plan 02's writer has no kind for a variant; its own test writes one with `{ raw }`.
- Produces: `QuestSources` gains `readonly starts: StartScan`, filled by `readQuestSources`; `Quest.starts` is filled; the coverage report gains the family `quest-starts`; `EXPECTED["5.0.0.1145604"]` gains `"quest-starts": 330`.

**Markers.** `readStartMarkers` reads every resource of `game.list(".w2quest")` and `game.list(".w2phase")`. A marker is a `CQuestScriptBlock` chunk whose `functionName` (`CName`) and `parameters` are one of the rows below. `parameters` is stored as `array:2,0,QuestScriptParam`; each element has `name` (`CName`) and `value` (`CVariant`), so the parameter's value is `element.value.value` and a `null` variant is a parameter that is not stored. In build 5.0.0.1145604 the variant types are `CName` for `tag` and `boardTag`, `Bool` for `enable`, the enum `EDM_MappinType` for `type`, and `array:2,0,ErrandDetailsList` for `errandDetails`, whose elements store `errandStringKey` and `newQuestFact` as `String` and `displayAsFluff` as `Bool` (read from `dlc/dlc7/data/sq107_pigs.w2phase` chunk 402 and `dlc/bob/data/quests/main_quests/quest_files/q704b_fairy_tale/phases/q704_02b_fairy_tale_land.w2phase` chunks 1336 and 1631 on 2026-12-08).

| `functionName` | Condition on the parameters, by `name` | Marker | Tag |
|---|---|---|---|
| `EnableDynamicMappin` | `enable` is true, and `type` contains the text `QuestAvailable` or is not stored | `quest-available` | `tag` |
| `AddErrandsToTheNoticeBoard` | `errandDetails` has an element with a non-empty `newQuestFact` whose `displayAsFluff` is not true | `notice-board` | `boardTag` |

Every value is read through `chunkFields(resource, chunk)`: `functionName` with `string`, `parameters` with `records`, and in each record `name` with `string` and the variant with `struct("value")`. `struct` throws on `null`, so a record whose stored `value` is `null`, a parameter that is not stored, is passed over before `struct` is called. The variant's own `value` is read with `string` for a `CName` or an enum, `boolean` for `Bool` and `records` for `errandDetails` (`newQuestFact` with `string`, `displayAsFluff` with `boolean`). Pointers are read with `chunk` (`graph`, and `child` of a `CJournalPath`) and `chunks` (`graphBlocks`), and a `guid` with `string`. A missing field counts as not stored; a field stored with another type throws `CorruptInput`. Besides the `null` variant, the one exception is the list of properties under Attribution: a chunk refers through one of them only when its value is a handle `{ chunk }` to a `CJournalPath` chunk, and any other value, stored by a class that gives the name another type, is no reference and no error.

**Attribution.** This is the atlas's rule, not a stored fact:

- A chunk refers to a quest when one of its properties `questEntry`, `mappinEntry`, `manualObjective`, `objectiveEntry`, `entry`, `manualQuest`, `questHuntingTag`, `creatureHuntingClue` or `journalEntryToBeOpened` points at a `CJournalPath` chunk, and the chain of that path (`guid`, then `child`, up to 16 links) contains a GUID of `questGuids`. `CJournalPath` chunks themselves are not counted.
- The scope of a chunk is the list of its ancestors of class `CQuestGraph`, innermost first, found by walking `parent`.
- For a marker, take the innermost graph of its scope that is in the scope of at least one referring chunk. If the referring chunks under that graph name exactly one quest, the marker belongs to it. If they name several, the marker is `ambiguous`. If no graph of the scope qualifies, it is `no-journal-reference`.

**Resolving.** In `resolveQuests`, a listed quest's `starts` are its markers in order, keeping the first of each pair of marker and tag. `graph` is the marker's bundle, depot path and chunk. `location` is what the pin table of Task 2 gives for that tag with radius 0 and enabled at startup, from its third row on (placed entity, cooked record, community, else `not-found`), with `featureId` and `floorId` by the same rules.

**Coverage.** `reportQuestsWithoutRegion` also reports one row without a region, family `quest-starts`: `found` is every marker, `emitted` the attributed ones, `skipped` the two reasons. It adds one `unresolved` entry of kind `quest-start` per unattributed marker, with `reference` `<depotPath>#<chunk>`.

**The fixture.** Three graph files in `startup.bundle`, added to `tools/fixtures/quests.ts`. "→ n" is a pointer to chunk n. Pointers are `ptr:` values: `graph` is `ptr:CQuestGraph`, `graphBlocks` is `array:2,0,ptr:CGraphBlock`, `questEntry` and `child` are `ptr:CJournalPath`, and `guid` is a `CGUID`. A script block stores `functionName` and `parameters` with the types named under Markers, each parameter value written with the `{ variant }` kind of Step 1; a parameter the table does not list is not stored.

`gameplay/quests/fixture_errand.w2phase`:

| Chunk | Class | Parent | Stored |
|---|---|---|---|
| 0 | `CQuestPhase` | none | `graph` → 1 |
| 1 | `CQuestGraph` | 0 | `graphBlocks` → 2, 5, 6, 7, 8 |
| 2 | `CJournalQuestBlock` | 1 | `questEntry` → 3 |
| 3 | `CJournalPath` | 2 | `guid` of quest 1; `child` → 4 |
| 4 | `CJournalPath` | 3 | `guid` of quest 1's objective 1 |
| 5 | `CQuestScriptBlock` | 1 | `AddErrandsToTheNoticeBoard`: `boardTag` `fq_board`; `errandDetails` one element, `errandStringKey` `fixture_errand`, `newQuestFact` `fixture_errand_taken` |
| 6 | `CQuestScriptBlock` | 1 | `AddErrandsToTheNoticeBoard`: `boardTag` `fq_board`; `errandDetails` one element, `errandStringKey` `fixture_gossip`, `displayAsFluff` true |
| 7 | `CQuestScriptBlock` | 1 | `EnableDynamicMappin`: `tag` `fq_miller`, `enable` false, `type` `EDM_QuestAvailable` |
| 8 | `CQuestPhaseBlock` | 1 | |
| 9 | `CQuestGraph` | 8 | `graphBlocks` → 10, 11, 12 |
| 10 | `CQuestScriptBlock` | 9 | `EnableDynamicMappin`: `tag` `fq_roaster`, `enable` true, `type` `EDM_QuestAvailable` |
| 11 | `CQuestScriptBlock` | 9 | `EnableDynamicMappin`: `tag` `fq_baker`, `enable` true, `type` `EDM_FixtureOther` |
| 12 | `CQuestScriptBlock` | 9 | `AddErrandsToTheNoticeBoard`: `boardTag` `fq_board`; `errandDetails` one element, `newQuestFact` `fixture_errand_again` |

`gameplay/quests/fixture_shared.w2phase`: 0 `CQuestPhase`; 1 `CQuestGraph` (parent 0); 2 `CJournalQuestBlock` (parent 1), `questEntry` → 3; 3 `CJournalPath` (parent 2), `guid` of quest 1; 4 `CJournalQuestBlock` (parent 1), `questEntry` → 5; 5 `CJournalPath` (parent 4), `guid` of quest 2; 6 `CQuestScriptBlock` (parent 1), `EnableDynamicMappin`: `tag` `fq_orchard`, `enable` true, `type` `EDM_EP1QuestAvailable`.

`gameplay/quests/fixture_loose.w2quest`: 0 `CQuest`; 1 `CQuestGraph` (parent 0); 2 `CQuestScriptBlock` (parent 1), `EnableDynamicMappin`: `tag` `fq_miller`, `enable` true, `type` `EDM_QuestAvailable`.

- [ ] **Step 1: Teach the resource writer to write a `CVariant`**

The layout is in data sources, section Pin resources, subsection Container layout, and in Plan 02 Task 5: a `u16` type name index, a `u32` size that counts itself, then a value of that type. Type index 0 with size 4 is an empty variant, which the reader returns as `null`.

In `tests/extraction/cr2w.test.ts`, add to the properties of the test "every value the writer can write comes back":

```ts
prop("variantName", "CVariant", { variant: { type: "CName", value: "fq_board" } }),
prop("variantFlag", "CVariant", { variant: { type: "Bool", value: true } }),
prop("variantKind", "CVariant", { variant: { type: "EFixtureKind", value: "EFK_First" } }),
prop("variantList", "CVariant", { variant: { type: "array:2,0,SFixtureErrand", value: [{ struct: [prop("newQuestFact", "String", "taken")] }] } }),
```

and to its expected properties:

```ts
variantName: { variantType: "CName", value: "fq_board" },
variantFlag: { variantType: "Bool", value: true },
variantKind: { variantType: "EFixtureKind", value: "EFK_First" },
variantList: { variantType: "array:2,0,SFixtureErrand", value: [{ newQuestFact: "taken" }] },
```

Run: `pnpm test tests/extraction/cr2w.test.ts`
Expected: FAIL, the writer throws a plain `Error` for a value it cannot write.

Add the kind to `FixtureValue` and to the writer. Do not change `tools/extract/cr2w.ts`.

Run: `pnpm test tests/extraction/cr2w.test.ts`
Expected: every test of the file passes. If `variantKind` or `variantList` comes back as `{ type, raw }`, the writer wrote the payload differently from the game; compare its bytes with the chunks named under Markers before touching the reader.

```bash
git add tools/fixtures/write-resource.ts tests/extraction/cr2w.test.ts
git commit -m "test: let the resource writer write variant values"
```

- [ ] **Step 2: Write the failing test `tests/extraction/quest-starts.test.ts`**

```ts
import { dirname, join } from "node:path"
import { Schema } from "effect"
import { beforeAll, expect, test } from "vitest"
import { CoverageReport, QuestIndex, RegionManifest } from "../../src/data/schema.ts"
import { openGame } from "../../tools/extract/game.ts"
import { readStartMarkers, type StartScan } from "../../tools/extract/quest-starts.ts"
import { runExtract } from "../../tools/extract/run.ts"
import { emptyDir, fixtureGame, readJson } from "./helpers.ts"

const Q1 = "A0000000-00000000-00000000-00000001"
const Q2 = "A0000000-00000000-00000000-00000002"
const GRAPH = "gameplay/quests/fixture_errand.w2phase"

let scan: StartScan
let quests: QuestIndex
let coverage: CoverageReport
beforeAll(async () => {
  const gameRoot = fixtureGame()
  const game = openGame(gameRoot)
  scan = readStartMarkers(game, new Set([Q1, Q2]))
  game.close()
  const out = emptyDir()
  const entry = await runExtract({ gameRoot, out, detailRegions: ["fixture-land"] })
  const manifestPath = join(out, entry.regions.find((region) => region.id === "fixture-land")!.manifest)
  const manifest = Schema.decodeUnknownSync(RegionManifest)(readJson(manifestPath))
  quests = Schema.decodeUnknownSync(QuestIndex)(readJson(join(dirname(manifestPath), manifest.files.quests!)))
  coverage = Schema.decodeUnknownSync(CoverageReport)(readJson(join(out, entry.coverage)))
}, 120_000)

test("a marker belongs to the quest its nearest graph refers to, looking outward", () => {
  expect(scan.markers).toEqual([
    { quest: Q1, marker: "notice-board", tag: "fq_board", bundle: "startup.bundle", depotPath: GRAPH, chunk: 5 },
    { quest: Q1, marker: "quest-available", tag: "fq_roaster", bundle: "startup.bundle", depotPath: GRAPH, chunk: 10 },
    { quest: Q1, marker: "notice-board", tag: "fq_board", bundle: "startup.bundle", depotPath: GRAPH, chunk: 12 },
  ])
})

test("fluff errands, disabled pins and other pin types are not markers", () => {
  expect(scan.markers.map((marker) => marker.chunk)).not.toContain(6)
  expect(scan.markers.map((marker) => marker.chunk)).not.toContain(7)
  expect(scan.markers.map((marker) => marker.chunk)).not.toContain(11)
})

test("a marker under a graph that names two quests, or none, is reported and not guessed", () => {
  expect(scan.unattributed).toEqual([
    { depotPath: "gameplay/quests/fixture_loose.w2quest", chunk: 2, tag: "fq_miller", reason: "no-journal-reference" },
    { depotPath: "gameplay/quests/fixture_shared.w2phase", chunk: 6, tag: "fq_orchard", reason: "ambiguous" },
  ])
})

test("a quest's starts are resolved like pins, once per marker and tag", () => {
  expect(quests.quests.find((quest) => quest.id === Q1)!.starts).toEqual([
    {
      marker: "notice-board",
      graph: { bundle: "startup.bundle", depotPath: GRAPH, index: 5 },
      location: {
        _tag: "Point",
        tag: "fq_board",
        position: { x: 60, y: -60, z: 5 },
        featureId: "fixture-land/NoticeBoard/fixture_quest_board",
        evidence: { join: "layer-entity", bundle: "startup.bundle", depotPath: "levels/fixture_land/quests/fixture_errand.w2l", index: 1 },
      },
    },
    {
      marker: "quest-available",
      graph: { bundle: "startup.bundle", depotPath: GRAPH, index: 10 },
      location: {
        _tag: "MobileTarget",
        entityTag: "fq_roaster",
        knownPositions: [],
        evidence: [{ join: "community", bundle: "startup.bundle", depotPath: "gameplay/community/fixture_roaster.w2comm", index: 0 }],
      },
    },
  ])
  expect(quests.quests.find((quest) => quest.id === Q2)!.starts).toEqual([])
})

test("the coverage report counts markers and lists the ones left out", () => {
  expect(coverage.sources.filter((source) => source.family === "quest-starts")).toEqual([
    { family: "quest-starts", found: 5, emitted: 3, skipped: [{ reason: "ambiguous", count: 1 }, { reason: "no-journal-reference", count: 1 }] },
  ])
  expect(coverage.unresolved.filter((entry) => entry.kind === "quest-start")).toEqual([
    { kind: "quest-start", reference: "gameplay/quests/fixture_loose.w2quest#2", reason: "no-journal-reference" },
    { kind: "quest-start", reference: "gameplay/quests/fixture_shared.w2phase#6", reason: "ambiguous" },
  ])
})
```

- [ ] **Step 3: Run the test to verify it fails**

Run: `pnpm test tests/extraction/quest-starts.test.ts`
Expected: FAIL, cannot find `../../tools/extract/quest-starts.ts`.

- [ ] **Step 4: Add the graph files to the fixture, write `tools/extract/quest-starts.ts` and fill `starts`**

`readQuestSources` calls `readStartMarkers(game, new Set(journals.map((journal) => journal.guid)))`. Add `"quest-starts": 330` to `EXPECTED`.

- [ ] **Step 5: Run the tests**

Run: `pnpm test tests/extraction/quest-starts.test.ts tests/extraction/quests.test.ts`
Expected: 5 and 14 tests pass.

- [ ] **Step 6: Add the real game**

In `tests/extraction/real-game.test.ts`, in the test "quests of Velen and Novigrad", before `game.close()`. The counts are the research's: 330 marker blocks, 266 attributed, 20 ambiguous, 44 with no journal reference; 67 quests of this region have a marker, and 38 have one with a stored position under Task 2's rules.

```ts
expect(sources.starts.markers).toHaveLength(266)
expect(sources.starts.unattributed.filter((marker) => marker.reason === "ambiguous")).toHaveLength(20)
expect(sources.starts.unattributed.filter((marker) => marker.reason === "no-journal-reference")).toHaveLength(44)
expect(index.quests.filter((candidate) => candidate.starts.length > 0)).toHaveLength(67)
const placed = (location: QuestLocation): boolean =>
  location._tag === "Point" || location._tag === "SearchArea" || (location._tag === "MobileTarget" && location.knownPositions.length > 0)
expect(index.quests.filter((candidate) => candidate.starts.some((start) => placed(start.location)))).toHaveLength(38)

expect(quest.starts).toMatchObject([
  { marker: "quest-available", graph: { depotPath: "dlc/dlc7/data/sq107_pigs.w2phase", index: 402 }, location: { _tag: "MobileTarget", entityTag: "sq107_roaster", knownPositions: [] } },
])
const envoys = index.quests.find((candidate) => candidate.id === "629E3452-444A67F6-70C1C197-BF6E22EF")!
const board = envoys.starts.find((start) => start.marker === "notice-board" && start.location._tag === "Point" && start.location.tag === "poppystone_notice_board")
expect(board?.location._tag === "Point" && board.location.evidence).toMatchObject({
  join: "layer-entity",
  depotPath: "levels/novigrad/gameplay/villages/poppystone/noticeboard.w2l",
  index: 1,
})
near(board?.location._tag === "Point" ? board.location.position : undefined, 929.9149, 590.3373, 29.7326)
```

Run, with the game root set: `pnpm test tests/extraction/real-game.test.ts`
Expected: pass. The demonstration quest has a start but no start position: its quest giver is a spawned character with no cached position, and the action point the research found for him is not used.

- [ ] **Step 7: Run the checks and commit**

Run: `pnpm test && pnpm run typecheck && pnpm run lint && pnpm run format:check`
Expected: all pass.

```bash
git add tools/extract/quest-starts.ts tools/extract/quests.ts tools/extract/report.ts tools/fixtures/quests.ts tests/extraction
git commit -m "feat: read quest start markers from the quest graphs"
```

---

### Task 4: The quest model

Pure functions between the quest index and the screen. Nothing here touches React, OpenLayers or storage, so every spoiler rule is tested in Node.

**Files:**
- Create: `src/quests/model.ts`
- Test: `tests/quests/data.ts` (values shared with Task 5's tests), `tests/quests/model.test.ts`

**Interfaces:**
- Consumes: the schemas of Task 1; `StringsFile`, `FeatureId`, `FloorId`, `WorldPosition` from `src/data/schema.ts`; `textOf` from `src/data/names.ts`; `SearchEntry` from `src/search/index.ts`.
- Produces, from `src/quests/model.ts`:

  ```ts
  export interface Marker {
    readonly quest: QuestId
    readonly source: ObjectiveId | "start"
    readonly kind: "point" | "area" | "mobile"
    readonly position: WorldPosition
    readonly radius: number                    // metres; 0 unless kind is "area"
    readonly conditional: boolean
    readonly floorId: FloorId | undefined
    readonly featureId: FeatureId | undefined
  }
  export interface FloorOwner {
    readonly entrances: ReadonlyArray<{ readonly featureId: FeatureId; readonly floorId: FloorId; readonly position: WorldPosition }>
    readonly floors: ReadonlyArray<{ readonly id: FloorId }>
  }
  export interface Focus {
    readonly x: number
    readonly y: number
    readonly sel: FeatureId | undefined
  }
  export interface FloorMarker {
    readonly floorId: FloorId
    readonly position: WorldPosition
    readonly label: string
  }
  export function visibleObjectives(quest: Quest, revealed: boolean): ReadonlyArray<QuestObjective>
  export function hiddenCount(quest: Quest, revealed: boolean): number
  export function markersOf(quest: QuestId, source: ObjectiveId | "start", locations: ReadonlyArray<QuestLocation>): ReadonlyArray<Marker>
  export function mapMarkers(
    quests: ReadonlyArray<Quest>,
    selected: QuestId | undefined,
    revealed: ReadonlyArray<QuestId>,
    hiddenTypes: ReadonlyArray<QuestType>,
  ): ReadonlyArray<Marker>
  export function entranceFor(interiors: ReadonlyArray<FloorOwner>, floorId: FloorId): FloorOwner["entrances"][number] | undefined
  export function focusOf(objective: QuestObjective, quest: QuestId, interiors: ReadonlyArray<FloorOwner>): Focus | undefined
  export function floorMarkers(quest: Quest, revealed: boolean, strings: StringsFile | undefined): ReadonlyArray<FloorMarker>
  export function questEntries(index: QuestIndex, strings: StringsFile | undefined): ReadonlyArray<SearchEntry>
  ```

  - `visibleObjectives`: every objective when `revealed`; otherwise those of the lowest `stage`. Order is kept. `hiddenCount` is the number left out.
  - `markersOf`: one marker per stored position, in location order. `Point` gives `point`; `SearchArea` gives `area` with its radius; `MobileTarget` gives one `mobile` per known position; `Unresolved` gives none; `ConditionalTarget` gives its target's markers with `conditional` true. `FloorOwner` is the part of an interior this file needs, so an `InteriorIndex`'s `interiors` can be passed as it is.
  - `mapMarkers`: with no `selected` quest, the start markers of every quest whose type is not hidden. With one, that quest's start markers and the markers of its `visibleObjectives`, whatever its type. A `selected` ID that is not in the list gives `[]`.
  - `entranceFor`: of the first interior that has a floor with this ID, the entrance whose `floorId` is this ID, or else that interior's first entrance.
  - `focusOf`: from the objective's first marker. With a `floorId` whose interior has an entrance: the entrance's position and its feature as `sel`. Otherwise the marker's position, with `sel` its `featureId`. No marker: `undefined`.
  - `floorMarkers`: one per marker of the `visibleObjectives` that has a `floorId`, labelled with the objective's text.
  - `questEntries`: one `{ id: quest.id, text, kind: "quest" }` per quest whose title resolves through `textOf`. Objective text is never an entry.

- [ ] **Step 1: Write the shared values `tests/quests/data.ts`**

```ts
import { Schema } from "effect"
import {
  FeatureId,
  FloorId,
  QuestEvidence,
  QuestId,
  QuestIndex,
  QuestLocation,
  QuestObjective,
  QuestPoint,
  StringsFile,
  WorldPosition,
} from "../../src/data/schema.ts"
import type { FloorOwner } from "../../src/quests/model.ts"

export const Q1 = "A0000000-00000000-00000000-00000001"
export const Q2 = "A0000000-00000000-00000000-00000002"
const evidence: typeof QuestEvidence.Encoded = { join: "layer-entity", bundle: "startup.bundle", depotPath: "levels/fixture_land/quests/fixture_errand.w2l", index: 1 }
const point = (tag: string, x: number, y: number, extra: Pick<typeof QuestPoint.Encoded, "featureId" | "floorId"> = {}): typeof QuestPoint.Encoded => ({
  _tag: "Point",
  tag,
  position: { x, y, z: 5 },
  evidence,
  ...extra,
})
const objectiveOf = (quest: string, n: number, stage: number, text: string, locations: ReadonlyArray<typeof QuestLocation.Encoded>): typeof QuestObjective.Encoded => ({
  id: `${quest}/B0000000-00000000-00000000-0000000${n}`,
  order: n - 1,
  stage,
  textStringId: text,
  locations,
})
export const index = Schema.decodeSync(QuestIndex)({
  region: "fixture-land",
  quests: [
    {
      id: Q1,
      type: "secondary",
      titleStringId: "9000400",
      expansion: "base",
      journal: { bundle: "startup.bundle", depotPath: "gameplay/journal/quests/fixture_errand.journal" },
      starts: [
        { marker: "notice-board", graph: { bundle: "startup.bundle", depotPath: "gameplay/quests/fixture_errand.w2phase", index: 5 }, location: point("fq_board", 60, -60, { featureId: "fixture-land/NoticeBoard/fixture_quest_board" }) },
      ],
      objectives: [
        objectiveOf(Q1, 1, 0, "9000401", [point("fq_board", 60, -60, { featureId: "fixture-land/NoticeBoard/fixture_quest_board" })]),
        objectiveOf(Q1, 2, 0, "9000402", [{ _tag: "SearchArea", tag: "fq_orchard", centre: { x: 120, y: -80, z: 6 }, radius: 25, evidence }]),
        objectiveOf(Q1, 3, 1, "9000405", [point("fq_strongbox", 170, -170, { floorId: "vault-floor" })]),
        objectiveOf(Q1, 4, 1, "9000406", [{ _tag: "Unresolved", reason: "no-map-pin" }]),
        objectiveOf(Q1, 5, 1, "9000407", [
          { _tag: "MobileTarget", entityTag: "fq_courier", knownPositions: [{ x: 110, y: -100, z: 5 }, { x: 112, y: -102, z: 5 }], evidence: [] },
        ]),
        objectiveOf(Q1, 6, 1, "9000409", [{ _tag: "ConditionalTarget", condition: "disabled-at-start", target: point("fq_door", 180, -160, { floorId: "vault-floor" }) }]),
      ],
    },
    {
      id: Q2,
      type: "contract",
      titleStringId: "9000413",
      expansion: "hearts-of-stone",
      journal: { bundle: "ep1.bundle", depotPath: "dlc/ep1/journal/quests/fixture_contract.journal" },
      starts: [
        { marker: "quest-available", graph: { bundle: "ep1.bundle", depotPath: "dlc/ep1/quests/fixture_contract.w2phase", index: 3 }, location: point("fq_hunter", 80, -90) },
        { marker: "quest-available", graph: { bundle: "ep1.bundle", depotPath: "dlc/ep1/quests/fixture_contract.w2phase", index: 4 }, location: { _tag: "MobileTarget", entityTag: "fq_roaster", knownPositions: [], evidence: [] } },
      ],
      objectives: [objectiveOf(Q2, 1, 0, "9000414", [{ _tag: "SearchArea", tag: "fq_tracks", centre: { x: 130, y: -140, z: 3 }, radius: 12, evidence }])],
    },
    {
      id: "A0000000-00000000-00000000-00000009",
      type: "main",
      titleStringId: "9000599",
      expansion: "base",
      journal: { bundle: "startup.bundle", depotPath: "gameplay/journal/quests/untitled.journal" },
      starts: [],
      objectives: [],
    },
  ],
})
export const strings = Schema.decodeSync(StringsFile)({
  locale: "en",
  strings: {
    "9000400": "The Fixture Errand",
    "9000401": "Read the notice at the crossing.",
    "9000402": "Search the old orchard.",
    "9000405": "Find the strongbox in the vault.",
    "9000406": "Wait until dusk.",
    "9000407": "Talk to the courier.",
    "9000409": "Open the sealed door.",
    "9000413": "The Fixture Contract",
    "9000414": "Track the beast.",
  },
})
export const [errand, contract] = index.quests
export const q1 = Schema.decodeSync(QuestId)(Q1)
export const q2 = Schema.decodeSync(QuestId)(Q2)
export const entrance = Schema.decodeSync(FeatureId)("fixture-land/Entrance/fixture_quest_vault_entrance")
export const vaultFloor = Schema.decodeSync(FloorId)("vault-floor")
export const interiors: ReadonlyArray<FloorOwner> = [
  { entrances: [], floors: [{ id: Schema.decodeSync(FloorId)("other-floor") }] },
  { entrances: [{ featureId: entrance, floorId: vaultFloor, position: Schema.decodeSync(WorldPosition)({ x: 145, y: -170, z: 5 }) }], floors: [{ id: vaultFloor }] },
]
```

The third quest has a title that is in no strings file, so it must never be listed or searchable. Every value here is a typed literal and uses `decodeSync`: the helpers `point` and `objectiveOf` return the schemas' encoded types (`typeof QuestPoint.Encoded`, `typeof QuestObjective.Encoded`), so `index` is checked against `QuestIndex` when it is written.

- [ ] **Step 2: Write the failing test `tests/quests/model.test.ts`**

```ts
import { Schema } from "effect"
import { expect, test } from "vitest"
import { FloorId, QuestId } from "../../src/data/schema.ts"
import { entranceFor, floorMarkers, focusOf, hiddenCount, mapMarkers, markersOf, questEntries, visibleObjectives } from "../../src/quests/model.ts"
import { Q1, Q2, contract, entrance, errand, index, interiors, q1, q2, strings, vaultFloor } from "./data.ts"

const summary = (markers: ReturnType<typeof markersOf>) => markers.map((marker) => `${marker.source === "start" ? "start" : marker.source.slice(-1)}:${marker.kind}:${marker.position.x},${marker.position.y}`)

test("only the first stage is visible until the quest is revealed", () => {
  expect(visibleObjectives(errand!, false).map((objective) => objective.order)).toEqual([0, 1])
  expect(hiddenCount(errand!, false)).toBe(4)
  expect(visibleObjectives(errand!, true).map((objective) => objective.order)).toEqual([0, 1, 2, 3, 4, 5])
  expect(hiddenCount(errand!, true)).toBe(0)
})

test("each location variant gives the markers its stored positions allow", () => {
  const all = errand!.objectives.flatMap((objective) => markersOf(q1, objective.id, objective.locations))
  expect(all.map(({ kind, radius, conditional, floorId }) => ({ kind, radius, conditional, floorId }))).toEqual([
    { kind: "point", radius: 0, conditional: false, floorId: undefined },
    { kind: "area", radius: 25, conditional: false, floorId: undefined },
    { kind: "point", radius: 0, conditional: false, floorId: "vault-floor" },
    { kind: "mobile", radius: 0, conditional: false, floorId: undefined },
    { kind: "mobile", radius: 0, conditional: false, floorId: undefined },
    { kind: "point", radius: 0, conditional: true, floorId: "vault-floor" },
  ])
  expect(markersOf(q1, errand!.objectives[3]!.id, errand!.objectives[3]!.locations)).toEqual([])
})

test("with no quest chosen the map holds only starts, of the types that are not hidden", () => {
  expect(summary(mapMarkers(index.quests, undefined, [], []))).toEqual(["start:point:60,-60", "start:point:80,-90"])
  expect(summary(mapMarkers(index.quests, undefined, [q1], []))).toEqual(["start:point:60,-60", "start:point:80,-90"])
  expect(summary(mapMarkers(index.quests, undefined, [], ["contract"]))).toEqual(["start:point:60,-60"])
})

test("a chosen quest shows its start and its visible objectives, and later stages only once revealed", () => {
  expect(summary(mapMarkers(index.quests, q1, [], []))).toEqual(["start:point:60,-60", "1:point:60,-60", "2:area:120,-80"])
  expect(summary(mapMarkers(index.quests, q1, [q2], []))).toEqual(["start:point:60,-60", "1:point:60,-60", "2:area:120,-80"])
  expect(summary(mapMarkers(index.quests, q1, [q1], []))).toEqual([
    "start:point:60,-60",
    "1:point:60,-60",
    "2:area:120,-80",
    "3:point:170,-170",
    "5:mobile:110,-100",
    "5:mobile:112,-102",
    "6:point:180,-160",
  ])
  expect(summary(mapMarkers(index.quests, q2, [], ["contract"]))).toEqual(["start:point:80,-90", "1:area:130,-140"])
  expect(mapMarkers(index.quests, Schema.decodeSync(QuestId)("A0000000-00000000-00000000-000000FF"), [], [])).toEqual([])
})

test("an indoor objective leads to its entrance, an outdoor one to itself, and an unresolved one nowhere", () => {
  expect(entranceFor(interiors, vaultFloor)?.featureId).toBe(entrance)
  expect(entranceFor(interiors, Schema.decodeSync(FloorId)("other-floor"))).toBeUndefined()
  expect(focusOf(errand!.objectives[2]!, q1, interiors)).toEqual({ x: 145, y: -170, sel: entrance })
  expect(focusOf(errand!.objectives[2]!, q1, [])).toEqual({ x: 170, y: -170, sel: undefined })
  expect(focusOf(errand!.objectives[0]!, q1, interiors)).toEqual({ x: 60, y: -60, sel: "fixture-land/NoticeBoard/fixture_quest_board" })
  expect(focusOf(errand!.objectives[1]!, q1, interiors)).toEqual({ x: 120, y: -80, sel: undefined })
  expect(focusOf(errand!.objectives[4]!, q1, interiors)).toEqual({ x: 110, y: -100, sel: undefined })
  expect(focusOf(errand!.objectives[3]!, q1, interiors)).toBeUndefined()
})

test("floor markers exist only for visible indoor objectives and carry the objective's text", () => {
  expect(floorMarkers(errand!, false, strings)).toEqual([])
  expect(floorMarkers(errand!, true, strings)).toEqual([
    { floorId: "vault-floor", position: { x: 170, y: -170, z: 5 }, label: "Find the strongbox in the vault." },
    { floorId: "vault-floor", position: { x: 180, y: -160, z: 5 }, label: "Open the sealed door." },
  ])
  expect(floorMarkers(contract!, true, strings)).toEqual([])
})

test("the search entries are quest titles and nothing else", () => {
  expect(questEntries(index, strings)).toEqual([
    { id: Q1, text: "The Fixture Errand", kind: "quest" },
    { id: Q2, text: "The Fixture Contract", kind: "quest" },
  ])
  expect(questEntries(index, undefined)).toEqual([])
})
```

- [ ] **Step 3: Run the test to verify it fails**

Run: `pnpm test tests/quests/model.test.ts`
Expected: FAIL, cannot find `../../src/quests/model.ts`.

- [ ] **Step 4: Write `src/quests/model.ts` from the Interfaces block**

Use one exhaustive `switch` on `_tag` in `markersOf`; the `ConditionalTarget` case calls the same function on `[location.target]` and sets `conditional`. A floor marker whose objective text does not resolve uses the objective's ID as its label.

- [ ] **Step 5: Run the checks and commit**

Run: `pnpm test tests/quests/model.test.ts && pnpm run typecheck && pnpm run lint && pnpm run format:check`
Expected: 7 tests pass; the other commands exit 0.

```bash
git add src/quests/model.ts tests/quests/data.ts tests/quests/model.test.ts
git commit -m "feat: derive visible objectives, markers and search entries from the quest index"
```

---

### Task 5: The quest panel, objective markers, the quest-type filter, quests in search and the quest shortcut

**Files:**
- Create: `src/quests/objective-layer.ts`, `src/quests/ObjectiveLayer.tsx`, `src/quests/QuestPanel.tsx`, `src/quests/QuestTracker.tsx`, `src/quests/QuestTypeFilter.tsx`
- Modify: `src/state/url.ts`, `src/state/preferences.ts`, `src/data/atlas-data.ts`, `src/ui/MapFilters.tsx`, `src/ui/ui-element-names.ts`, `src/index.css` (the group header's focus frame pulses, Step 6), `tools/extract/ui-elements.ts`, `tests/extraction/ui-elements.test.ts`, `tests/extraction/run.test.ts`, `tests/extraction/real-game.test.ts`, `docs/ui.md` (section 11.6, Step 9), `src/interiors/InteriorDialog.tsx`, `src/routes/Region.tsx`, `src/shortcuts/registry.ts`, `src/shortcuts/ShortcutHelp.tsx` (its `labels` record is typed by `ShortcutId`), `src/i18n/locales/en/ui.json`, `src/routes/Design.tsx`, `tests/ui/design-page.browser.test.tsx`
- Generated, committed: `src/i18n/i18next.d.ts`, `src/i18n/resources.d.ts`
- Test: `tests/quests/quest-param.test.ts`, `tests/quests/objective-layer.test.ts`, `tests/quests/QuestPanel.browser.test.tsx`, `tests/routes/region-quests.browser.test.tsx`
- Modify, tests of earlier plans: `tests/data/atlas-data.browser.test.tsx`; `tests/routes/region.browser.test.tsx` (the `DYING` service of Plan 04, Task 1, gains `quests`); `tests/state/url.test.ts` (the key list becomes `["floor", "layer", "quest", "res", "sel", "x", "y"]` and `EMPTY` gains `quest: undefined`); `tests/ui/filters.browser.test.tsx` (the row count becomes `toHaveLength(12)`); `tests/shortcuts/shortcuts.browser.test.tsx` and `tests/routes/region-interiors.browser.test.tsx` (Plan 04, Task 15), where they list every registry entry (see Step 8)

**Interfaces:**
- Consumes: Task 4's functions and `tests/quests/data.ts`; `SEARCH_FIELDS`, `parseRegionSearch`, `useRegionSearch`, `useRegionParam` from `src/state/url.ts`; `Filters`, `filtersAtom`, `spoilersAtom` from `src/state/preferences.ts`; `AtlasData`, `dataAtom`, `useDataAtom`, `featuresAtom`, `stringsAtom`, `regionAtom`, `ManifestError` from `src/data/atlas-data.ts`; `interiorsAtom`; `PinArt` and `uiElementsAtom` (Plan 04, Tasks 8 and 9); `GameSymbol` from `src/ui/gameUi.tsx` and the frame classes of `src/index.css` that read `--w3-frame-*` (Plan 04, Tasks 1 and 8); `textOf` from `src/data/names.ts`; `SearchBox`, `SearchEntry`; `MapFilters`; `InteriorDialog`, `FloorPicture`; `useMap` from `src/map/MapContext.ts`; `i18nReady` from `src/i18n/i18n.ts`; from Plan 04's last task, `shortcuts` and `ShortcutId` from `src/shortcuts/registry.ts`, `MapShortcuts` from `src/shortcuts/MapShortcuts.tsx`, `useShortcutAria` from `src/shortcuts/useShortcutAria.ts`, the `?` help dialog `ShortcutHelp` and the catalog key `shortcuts.heading`; `App` from `src/App.tsx` and `createAppRouter` from `src/router.tsx`, and `openApp` from `tests/open-app.ts`, as in Plan 04's `tests/routes/region-pins.browser.test.tsx`.
- Produces:

  ```ts
  // src/state/url.ts: one more entry, and one more line in parseRegionSearch
  export const SEARCH_FIELDS = { /* x, y, res, layer, sel, floor */ quest: QuestId } as const
  //   in parseRegionSearch's object: quest: pick(SEARCH_FIELDS.quest, input["quest"]),

  // src/shortcuts/registry.ts: one more entry, after `help`
  { id: "quests", hotkey: "Q" }

  // src/state/preferences.ts: one more key in Filters
  hiddenQuestTypes: Schema.optionalKey(Schema.Array(QuestType))    // read as filters.hiddenQuestTypes ?? []

  // src/data/atlas-data.ts
  // AtlasData gains: quests(id: RegionId): Effect.Effect<QuestIndex, ManifestError>
  export const questsAtom: (id: RegionId) => Atom.Atom<AsyncResult.AsyncResult<QuestIndex, ManifestError>>   // Atom.family((id) => dataAtom((data) => data.quests(id)))

  // src/quests/objective-layer.ts
  export function createObjectiveLayer(markers: ReadonlyArray<Marker>): VectorLayer<VectorSource>
  export function setObjectiveMarkers(layer: VectorLayer<VectorSource>, markers: ReadonlyArray<Marker>): void

  // src/quests/ObjectiveLayer.tsx
  export function ObjectiveLayer(props: { readonly markers: ReadonlyArray<Marker> }): React.ReactNode

  // src/quests/QuestTypeFilter.tsx
  export function QuestTypeFilter(): React.ReactNode

  // src/quests/QuestPanel.tsx
  export interface QuestPanelProps {
    readonly quests: QuestIndex
    readonly strings: StringsFile | undefined
    readonly interiors: ReadonlyArray<FloorOwner>
    readonly selected: QuestId | undefined
    readonly onSelect: (quest: QuestId | undefined) => void
    readonly onFocus: (focus: Focus) => void
  }
  export function QuestPanel(props: QuestPanelProps): React.ReactNode

  // src/quests/QuestTracker.tsx
  export function QuestTracker(props: {
    readonly quest: Quest
    readonly strings: StringsFile | undefined
    readonly interiors: ReadonlyArray<FloorOwner>
    readonly revealed: boolean
    readonly onFocus: (focus: Focus) => void
  }): React.ReactNode
  ```

  - `hiddenQuestTypes` is an optional key so that filters stored before this plan still decode; a required key would reset every user's filters.
  - `AtlasData.quests(id)` loads the region, and when its manifest has `files.quests` requests that file against `baseUrl` and decodes it with `QuestIndex`. A region without the key succeeds with `{ region: id, quests: [] }` and makes no request. `questsAtom` is built exactly like `featuresAtom`, with `dataAtom` inside `Atom.family`, and every component reads it with `useDataAtom`.
  - `createObjectiveLayer`: one OpenLayers feature per marker with the properties `kind`, `source`, `quest` and `conditional`. An `area` marker is an `ol/geom/Circle` with centre `[x, y]` and the marker's radius; map units are metres, so the radius needs no conversion. Every other marker is an `ol/geom/Point`. The style function draws an area as a stroked, translucent circle, a point as a filled dot, a mobile marker as a hollow dot, and anything `conditional` with a dashed stroke (`lineDash`). Colours come from the tokens in `docs/ui.md`. The layer's `zIndex` is one above Plan 04's feature layer. `setObjectiveMarkers` clears the source and adds the new features.
  - `ObjectiveLayer` creates the layer once, adds it to `useMap()` in an effect and removes it on cleanup; a second effect calls `setObjectiveMarkers` when `markers` changes. It renders nothing.
  - `QuestTypeFilter`: the third group of the legend, after Plan 04's categories and expansions, in the same list (`docs/ui.md` sections 6.5 and 6.14). It is a `<div role="group">` whose header row `<p id>` holds `quests.typeFilter` (`aria-labelledby`), followed by one row per quest type in the order `main`, `secondary`, `contract`, `treasure-hunt`. A row is Plan 04's legend row: a `<button type="button" aria-pressed={shown} aria-label={name}>`, `name` being `quests.type.main`, `quests.type.secondary`, `quests.type.contract` or `quests.type.treasureHunt`, and `shown` true when the type is not in `hiddenQuestTypes`. Inside it, in the places of section 6.5: the icon, the decorative arrows, and the label `<span data-part="label">`; a hidden row's label is `#bf1f1f` with Plan 04 Task 8's `legendDisabled` over the icon, as in Plan 04. The counter stays empty and the name carries no number: nothing in this plan counts quests per type for the filter. A click writes `filtersAtom` as `{ ...filters, hiddenQuestTypes }`, keeping the other keys.
  - The icon of a quest-type row is the type's accent bar (`questBarMain`, `questBarSecondary`, `questBarContract`, `questBarTreasureHunt`, the journal elements below), drawn with `GameSymbol` at the uniform scale that makes it 29.75 px tall (`scale={29.75 / 77}`), centred in the 29.75 px icon box; the box stays empty while the elements file is loading or lacks the name. The bars are symbols, not bitmaps: each is the frame of the class that holds the bar, as the table below reads it.
  - `QuestPanel` is a `section` labelled `quests.heading` and reads `spoilersAtom` and `filtersAtom` itself.
    - With no `selected` quest: the journal's list. One group per quest type that has a quest to show, in the order `main`, `secondary`, `contract`, `treasure-hunt`: a group header, a `button` with `aria-expanded` named by the type's catalog key (`quests.type.main` and so on, the same keys as the filter rows), then, while the group is open, one `button` per quest of that type whose type is not hidden and whose title resolves, named by the title, sorted by title; a click calls `onSelect(id)`. Every group starts open; a header click closes or opens it (component state, not stored). With none to show: the text `quests.none`.
    - With a `selected` quest that is in `quests`: the detail header with an `h2` holding the title; a `button` `quests.back` that calls `onSelect(undefined)`; an `ol` of `visibleObjectives(quest, revealed)`. An objective for which `focusOf` gives a focus is a `button` named by exactly the objective's text; a click calls `onFocus(focus)`. An objective without one is plain text followed by `quests.noPosition`. Next to the objective, outside the button, one short label per distinct marker kind other than `point`: `quests.kind.area`, `quests.kind.mobile`, and `quests.kind.conditional` when a marker is conditional. When `hiddenCount` is above 0: the text `quests.hidden` with `count`, and a `button` `quests.reveal` that adds the quest's ID to `spoilersAtom`.
    - With a `selected` quest that is not in `quests`: the text `quests.unknown` and the `quests.back` button.
    - The objective's text, the `quests.noPosition` note, the `quests.hidden` sentence and each kind label are each the whole text of an element of their own, because a text locator matches an element's whole text.
  - Catalog keys under `quests`: `heading` "Quests", `tracker` "Tracked quest", `none` "No quests match the filters.", `back` "All quests", `unknown` "This quest is not in this region's data.", `reveal` "Reveal later stages", `hidden_one` "{{count}} later objective is hidden.", `hidden_other` "{{count}} later objectives are hidden.", `noPosition` "No stored position", `kind.area` "Search area", `kind.mobile` "Moves", `kind.conditional` "Appears later", `typeFilter` "Quest types", `type.main` "Main quests", `type.secondary` "Secondary quests", `type.contract` "Contracts", `type.treasureHunt` "Treasure hunts". This is the one place a plural is wanted, so the value is called `count`, as an exception to Plan 04's rule.
  - `QuestTracker` is a `section` labelled `quests.tracker`: the quest's title in a `p`, then an `ol` of `visibleObjectives(quest, revealed)` whose text resolves, each objective a `button` named by exactly its text when `focusOf` gives a focus (a click calls `onFocus(focus)` and makes it the highlighted row), and plain text otherwise. The highlighted row is component state, none at first. It renders nothing else: no reveal button, no hidden count (the panel has them).

  The look, from the game's journal and tracker elements (`docs/ui.md` section 6.13 as corrected on 2026-12-08; positions in the 1920 × 1080 stage pixels of section 9.2, each part a box placed by these numbers, the frames through the classes of `src/index.css`, the symbols through Plan 04's `GameSymbol`; every symbol `aria-hidden`, as `GameSymbol` makes it):
  - The panel: a `w3-frame` box (the map panel frame and fill) 593.75 px wide, its contents 10 px inside, scrolling vertically when taller than the room under it (`overflow-y: auto`, `scrollbar-width: thin`, `scrollbar-color: #4c3e35 rgb(56 75 94 / 0.12)`: the colours of the journal's scroll thumb and track, with the browser's own bar).
  - A group header: a box 564.65 × 65.45, 11.35 px right of the rows' left edge. In it, from its top left: the band 564.65 × 57 at (0, 4.65) (`#0e0d0c`; `#211f1d` on hover; `#000000` while pressed or open); the frame `w3-frame-header` 565.75 × 57.9 at (0, 4.25), `w3-frame-header-down` while pressed or open; the type's accent bar at (0, 4.3), drawn 8 × 57.67 (`GameSymbol` with `className="h-[57.67px] w-[8px]"`: the game draws it at height 0.749); the label 24 px at (26.15, 21.35), `#a08968`, `#ede0ce` while open, in the case section 3.3 rules (whether the game's code upper-cases this field is not verified); `groupArrowClosed` at (527.75, 25.2), `groupArrowOpen` at (527.75, 23.55) while open. Keyboard focus shows `w3-sel-header` (`frameHeaderFocus`, 573 × 65.5 at (−5.1, 0.5) through `--w3-sel-inset`, `--w3-sel-w` and `--w3-sel-h`).
  - A quest row: a box 573.75 × 91.2; the next row starts 88.2 px lower, the first directly under its header. In it: `questRowGradient` at (17.2, 6.3), drawn a second time over the first on hover (the game's over state); the type's accent bar at (15.85, 8), 8 × 77; the crest of the region (below) at (28.2, 17.05); the title 24 px at (124.65, 13.65), coloured by the rule of section 2.2, in a 447.55 px field, one line; the second line 22 px `#7f7f7f` at (124.65, 57.4), empty in the atlas. Keyboard focus shows `w3-sel-journal` (`frameSelectJournal`, 565.19 × 88.82 at (12.6, 1.4)), pulsing.
  - The detail header: `questDetailMain`, `questDetailSecondary`, `questDetailContract` or `questDetailTreasureHunt` by the quest's type, 563.05 × 109.96, at the panel's top. In its box: the crest at (13.2, 27.15), the `h2` 25 px `#ffffff` at (87.95, 9.7) in a 471.05 px field; the game's location and difficulty fields stay empty (no such data). The `quests.back` button follows it as the atlas's text button.
  - An objective row: a box 549.8 × 31.4; rows 38 px apart. In it: `objectiveCheck` at (7.1, 0.45); the text 24 px `#a9a598` at (52.6, 1.4) in a 470.1 px field, wrapping, the box growing with it; `objectiveOver` at (−3.8, −3.4) on hover; keyboard focus shows `w3-sel-objective` (`frameSelectObjective`, 525.57 × 42.71 at (0.95, −6.75)), pulsing, and the text turns `#ffffff`. The kind labels and `quests.noPosition` follow the text as 20 px `#a9a598` lines.
  - The crest: the page's region by this table, `crestAny` for any other: `velen-novigrad` `crestNoMansLand`, `skellige` `crestSkellige`, `kaer-morhen` `crestKaerMorhen`, `white-orchard` `crestWhiteOrchard`, `vizima` `crestVizima`, `island-of-mist` `crestIsleOfMists`, `spiral` `crestSpiral`, `toussaint` `crestToussaint`. The table is the atlas's (section 13); `crestVelen` is extracted with the others and unused until the game's rule for it is read.
  - The tracker, relative to the quest box's anchor B = (1874.1, 175.9): the title box is `w3-frame` (the map panel frame; the game's 616) 46.01 px tall with its top right corner at B + (0.2, −0.6), as wide as the text plus 75 px; the text 24 px `#ffffff` right-aligned, its right end 51.2 px left of the box's right edge, its top 10.55 px below the box's top; `trackerPinQuest` with its top left 38.2 px left of the box's right edge and 5.75 px below its top. Objective row `i` (from 0): the row band (`#000000` at 0.749) 665.85 × 34 with its top right corner at B + (0.15, 55.15 + 36 × i); its text 23 px right-aligned, its right end 50.9 px left of the band's right edge, its top 5.25 px below the band's top; `trackerPinObjective` 33.65 px left of the right edge and 1.95 px down, the whole row at alpha 0.5, text `#dfdede`. The highlighted row instead: alpha 1, text `#f0be38`, `trackerPinGeneric` 32.45 px left of the right edge and 3.15 px down, and `trackIndicator` 6.45 px right of the band's left edge and 3.8 px down. Keyboard focus on a row shows `w3-sel-tracker` (`frameSelectTracker`, the band's size), pulsing.
  - Below 64 rem the same parts keep their sizes and stack in the column of section 9.4; the panel and the tracker are full width less 10 px each side and scroll horizontally inside their own box when narrower than a row.

  The journal and tracker elements. Plan 04's Task 8 built `UI_ELEMENTS` for the map screen only; this task adds the quest panel's rows, read from the installed game (build 5.0.0.1145604) with the as-built `uiElements` on 2026-12-08: all 33 were found, each at the size given, with no missing row. `UI_MOVIES` gains `journal: "gameplay/gui_new/swf/journal/panel_journal_quests.redswf"` as its last key (the movie is SWF 15 in `r4gui.bundle`; `SWF_VERSIONS` already takes 15), so its type becomes `Record<"worldmap" | "overlay" | "common" | "journal", string>`. `named` is the helper above `UI_ELEMENTS`; `BAR` is `"panel_journal_quests_fla.mc_list_type_header_38"`, `CREST` `"panel_journal_quests_fla.mc_crests_8"`, `ARROWS` `"panel_journal_quests_fla.DropDownArrows_39"`. The rows go after `vignette`, in this order:

  | Name | Kind | Movie | Source | Keep, colour | Size | Slice |
  |---|---|---|---|---|---|---|
  | `frameHeader` | frame | journal | `{ className: "QuestDropDownListItem", label: "up" }` | `[named("#3")]` | 565.75 × 57.9 | 9 |
  | `frameHeaderDown` | frame | journal | `{ className: "QuestDropDownListItem", label: "down" }` | `[named("#3")]`, `onlyColour: "#352a23"` (the shape also holds the `#000000` band) | 565.75 × 57.9 | 9 |
  | `frameHeaderFocus` | frame | journal | `{ className: "QuestDropDownListItem", label: "down", child: /^mcSelectionHighlight$/ }` (the journal selection sprite as the header places it, unscaled) | — | 573 × 65.5 | 9 |
  | `frameSelectJournal` | frame | journal | `{ className: "QuestListItem", label: "selected_up", child: /^mcSelectionHighlight$/ }` (as the quest row places it) | — | 565.19 × 88.82 | 9 |
  | `frameSelectObjective` | frame | journal | `{ className: "SubListItem", label: "selected_up" }` | `[named("mcSelectionGlow")]` | 525.57 × 42.71 | 9 |
  | `frameSelectTracker` | frame | worldmap | `{ className: "MC_HubMapQuestTracker_ObjSelector" }` | `[named("mcSelection")]` | 665.85 × 34 | 9 |
  | `questBarMain`, `questBarSecondary`, `questBarContract`, `questBarTreasureHunt` | symbol | journal | `{ className: BAR, label: "main" }`, `"secondary"`, `"contract"`, `"treasurehunt"` | — | 8 × 77 each | — |
  | `groupArrowClosed`, `groupArrowOpen` | symbol | journal | `{ className: ARROWS, label: "closed" }`, `"opened"` | — | 18 × 14 each | — |
  | `questRowGradient` | symbol | journal | `{ className: "QuestListItem", label: "up" }` | `[named("#4")]` | 187 × 80 | — |
  | `crestAny` | symbol | journal | `{ className: CREST, label: "panel_journal_filters_area_any" }` | — | 61 × 63 | — |
  | `crestNoMansLand` | symbol | journal | label `panel_journal_filters_area_no_mans_land` | — | 59 × 62 | — |
  | `crestSkellige` | symbol | journal | label `panel_journal_filters_area_skellige` | — | 59 × 62 | — |
  | `crestKaerMorhen` | symbol | journal | label `panel_journal_filters_area_kaer_morhen` | — | 61 × 63 | — |
  | `crestWhiteOrchard` | symbol | journal | label `panel_journal_filters_area_prolgue_village` (the game's spelling) | — | 61 × 63 | — |
  | `crestVizima` | symbol | journal | label `panel_journal_filters_area_wyzima` | — | 58 × 61 | — |
  | `crestIsleOfMists` | symbol | journal | label `panel_journal_filters_area_island_of_myst` | — | 61 × 63 | — |
  | `crestSpiral` | symbol | journal | label `panel_journal_filters_area_spiral` | — | 61 × 63 | — |
  | `crestVelen` | symbol | journal | label `panel_journal_filters_area_velen` | — | 58 × 60 | — |
  | `crestToussaint` | symbol | journal | label `panel_journal_filters_area_bob` | — | 58 × 60 | — |
  | `objectiveCheck` | symbol | journal | `{ className: "SubListItem", label: "up" }` | `[named("mcCheckboxFrame")]` | 29 × 29 | — |
  | `objectiveOver` | symbol | journal | `{ className: "SubListItem", label: "over" }` | `[named("mcOverBackground")]` | 187 × 36.05 | — |
  | `questDetailMain`, `questDetailSecondary`, `questDetailContract`, `questDetailTreasureHunt` | symbol | journal | `{ className: "MC_MODULE_TextAreaLegend", child: /^headerColor$/, childLabel: "main" }`, `"secondary"`, `"contract"`, `"treasurehunt"` (as placed: alpha 0.59) | — | 563.05 × 109.96 each | — |
  | `trackIndicator` | symbol | worldmap | `{ className: "HubMapQuestTrackerRendererItemRef", child: /^mcTrackIndicator$/ }` | — | 27.41 × 27.41 | — |
  | `trackerPinQuest` | symbol | worldmap | `{ className: "HubMapQuestTrackerRef", child: /^mcHubMapQuestTrackerQuest\/mcPinIcon$/, childLabel: "Quest" }` | — | 28 × 34.6 | — |
  | `trackerPinGeneric` | symbol | worldmap | `{ className: "HubMapQuestTrackerRendererItemRef", child: /^mcPinIcon$/, childLabel: "GenericPin" }` | — | 27.4 × 27.4 | — |
  | `trackerPinObjective` | symbol | worldmap | `{ className: "HubMapQuestTrackerRendererItemRef", child: /^mcPinIcon$/, childLabel: "QuestObjective" }` | — | 30 × 30 | — |

  - 33 rows: 6 frames and 27 symbols; 28 read the journal movie and 5 the world map movie. `UI_ELEMENTS` then has 57 rows: 13 frames, 43 symbols, 1 bitmap; 18 read the world map movie.
  - `UI_SYMBOL_NAMES` gains the 27 symbol names in the table's order, after `tabIconMapSelected`; `UI_BITMAP_NAMES` is unchanged. The stylesheet already reads the six frames: `w3-frame-header`, `w3-frame-header-down`, `w3-sel-header`, `w3-sel-journal`, `w3-sel-objective` and `w3-sel-tracker` (Plan 04 Task 1). `.w3-sel-header::after` gets the journal pulse (`--_pulse: w3-pulse-journal; --_period: var(--w3-pulse-journal)`): its frame is the journal selection sprite, which pulses.
  - The tracker's title box and the panel use Task 8's `frameMap`; the group header's and the tracker row's bands are the fills of section 4.2; the scroll bar is the browser's. None of these is a row.
  - Not extracted, and why: the journal's panel edges and top line are four bitmaps of one shape of the movie's root (with the screen's background picture), which no row form can split; the quest row's status markers and tracked background, and the objective's done and failed markers, show the player's progress, which the atlas does not have.
  - The quest shortcut. The registry gains `{ id: "quests", hotkey: "Q" }`, so `ShortcutId` gains `"quests"` and the help dialog lists it. Catalog key `shortcuts.quests` "Open or close the quest panel". The region page owns whether the panel is open (Step 8); `Q` and the panel's toggle button both flip it. `Q` is a single character key, so it does not fire while focus is in the search field and it is suspended with Plan 04's other single-key shortcuts when the user turns them off.

Forms run on 2026-12-08. In Node with OpenLayers 10.11.0: `new Circle([120, -80], 25)` with `getRadius()` and `getCenter()`; `new VectorLayer({ source: new VectorSource({ features }), style, zIndex })`; `source.clear()` and `source.addFeatures(...)`; `new Stroke({ color, width, lineDash: [6, 4] })`. In Browser Mode with `@effect/atom-react` 4.2.1: `useAtomValue` and `useAtomSet` on an `Atom.kvs` atom whose schema has a `Schema.optionalKey`; `const screen = await render(...)`, `await screen.unmount()`, a second `render` under a new `AtomRegistry.make()` reading the stored value, and a second test starting from `localStorage.clear()` with nothing carried over; `expect.element(locator).not.toBeInTheDocument()`; `page.getByRole("button", { name })` with `toHaveAttribute("aria-pressed", …)`. `getFeatures()` of a vector source does not promise insertion order, so the tests sort.

- [ ] **Step 1: Write the failing tests `tests/quests/quest-param.test.ts` and `tests/quests/objective-layer.test.ts`**

```ts
// tests/quests/quest-param.test.ts
import { expect, test } from "vitest"
import { SEARCH_FIELDS, parseRegionSearch } from "../../src/state/url.ts"

test("quest is one of the search fields and keeps a GUID as it is", () => {
  expect(Object.keys(SEARCH_FIELDS)).toContain("quest")
  expect(parseRegionSearch({ quest: "5C8108FD-45D9966D-21960981-F9AFBBD2" }).quest).toBe("5C8108FD-45D9966D-21960981-F9AFBBD2")
})

test("a quest that is not a string is dropped on its own, and the key stays present", () => {
  const parsed = parseRegionSearch({ quest: 42, layer: "outdoor" })
  expect("quest" in parsed).toBe(true)
  expect(parsed.quest).toBeUndefined()
  expect(parsed.layer).toBe("outdoor")
})
```

```ts
// tests/quests/objective-layer.test.ts
import Circle from "ol/geom/Circle.js"
import Point from "ol/geom/Point.js"
import type VectorLayer from "ol/layer/Vector.js"
import type VectorSource from "ol/source/Vector.js"
import { expect, test } from "vitest"
import { mapMarkers } from "../../src/quests/model.ts"
import { createObjectiveLayer, setObjectiveMarkers } from "../../src/quests/objective-layer.ts"
import { index, q1 } from "./data.ts"

const drawn = (layer: VectorLayer<VectorSource>): ReadonlyArray<string> =>
  layer
    .getSource()!
    .getFeatures()
    .map((feature) => {
      const geometry = feature.getGeometry()
      const shape = geometry instanceof Circle ? `circle ${geometry.getCenter().join(",")} r${geometry.getRadius()}` : geometry instanceof Point ? `point ${geometry.getCoordinates().join(",")}` : "other"
      const source = String(feature.get("source"))
      return `${source === "start" ? "start" : source.slice(-1)} ${String(feature.get("kind"))}${feature.get("conditional") === true ? " conditional" : ""} ${shape}`
    })
    .sort()

test("only starts are on the map until a quest is chosen", () => {
  const layer = createObjectiveLayer(mapMarkers(index.quests, undefined, [], []))
  expect(drawn(layer)).toEqual(["start point point 60,-60", "start point point 80,-90"])
})

test("a search area is a circle of its radius in metres", () => {
  const layer = createObjectiveLayer(mapMarkers(index.quests, q1, [], []))
  expect(drawn(layer)).toEqual(["1 point point 60,-60", "2 area circle 120,-80 r25", "start point point 60,-60"])
})

test("a revealed quest adds its later stages, and unresolved objectives add nothing", () => {
  const layer = createObjectiveLayer([])
  expect(drawn(layer)).toEqual([])
  setObjectiveMarkers(layer, mapMarkers(index.quests, q1, [q1], []))
  expect(drawn(layer)).toEqual([
    "1 point point 60,-60",
    "2 area circle 120,-80 r25",
    "3 point point 170,-170",
    "5 mobile point 110,-100",
    "5 mobile point 112,-102",
    "6 point conditional point 180,-160",
    "start point point 60,-60",
  ])
  setObjectiveMarkers(layer, mapMarkers(index.quests, undefined, [], ["secondary", "contract"]))
  expect(drawn(layer)).toEqual([])
})
```

Use the import style for `ol` modules that `src/map/AtlasMap.tsx` uses.

- [ ] **Step 2: Run the tests to verify they fail**

Run: `pnpm test tests/quests/quest-param.test.ts tests/quests/objective-layer.test.ts`
Expected: FAIL: `SEARCH_FIELDS` has no `quest`, and `../../src/quests/objective-layer.ts` cannot be found.

- [ ] **Step 3: Add `quest` to `SEARCH_FIELDS` and write `src/quests/objective-layer.ts`**

`quest: QuestId` is one entry in `SEARCH_FIELDS`, and `parseRegionSearch` gains the one line `quest: pick(SEARCH_FIELDS.quest, input["quest"]),`; `RegionSearch` follows from `SEARCH_FIELDS`. The type check fails until the parser line exists.

Run: `pnpm test tests/quests/quest-param.test.ts tests/quests/objective-layer.test.ts && pnpm run typecheck`
Expected: 2 and 3 tests pass. `typecheck` shows every place that builds a full `RegionSearch` by hand; add `quest: undefined` there. One is `EMPTY` in `tests/state/url.test.ts`; in the same file, "valid fields are kept and every key is always present" expects the key list `["floor", "layer", "quest", "res", "sel", "x", "y"]`.

- [ ] **Step 4: Write the failing test `tests/quests/QuestPanel.browser.test.tsx`**

```tsx
import { RegistryContext } from "@effect/atom-react"
import { Schema } from "effect"
import { AtomRegistry } from "effect/reactivity"
import { Suspense } from "react"
import { beforeAll, beforeEach, expect, test, vi } from "vitest"
import { page } from "vitest/browser"
import { render } from "vitest-browser-react"
import { QuestId } from "../../src/data/schema.ts"
import { i18nReady } from "../../src/i18n/i18n.ts"
import en from "../../src/i18n/locales/en/ui.json" with { type: "json" }
import { QuestPanel } from "../../src/quests/QuestPanel.tsx"
import { QuestTypeFilter } from "../../src/quests/QuestTypeFilter.tsx"
import { Q1, entrance, index, interiors, q1, strings } from "./data.ts"

beforeAll(async () => {
  await i18nReady
})
beforeEach(() => {
  localStorage.clear()
})

const show = (selected: QuestId | undefined, onSelect = vi.fn(), onFocus = vi.fn()) =>
  render(
    <RegistryContext.Provider value={AtomRegistry.make()}>
      <Suspense fallback={null}>
        <QuestTypeFilter />
        <QuestPanel quests={index} strings={strings} interiors={interiors} selected={selected} onSelect={onSelect} onFocus={onFocus} />
      </Suspense>
    </RegistryContext.Provider>,
  )
const reveal = (): Promise<void> => page.getByRole("button", { name: en.quests.reveal }).click()
// A filter row and a group header carry the same type name; each is found inside its own container.
const typeRow = (name: string) => page.getByRole("group", { name: en.quests.typeFilter }).getByRole("button", { name })
const header = (name: string) => page.getByRole("region", { name: en.quests.heading }).getByRole("button", { name })

test("the list shows quest titles, and hiding a type removes its quests", async () => {
  await show(undefined)
  await expect.element(page.getByRole("button", { name: "The Fixture Errand" })).toBeVisible()
  await expect.element(page.getByRole("button", { name: "The Fixture Contract" })).toBeVisible()
  await expect.element(page.getByText("Read the notice at the crossing.")).not.toBeInTheDocument()
  await expect.element(typeRow(en.quests.type.contract)).toHaveAttribute("aria-pressed", "true")
  await typeRow(en.quests.type.contract).click()
  await expect.element(typeRow(en.quests.type.contract)).toHaveAttribute("aria-pressed", "false")
  await expect.element(page.getByRole("button", { name: "The Fixture Contract" })).not.toBeInTheDocument()
  await expect.element(header(en.quests.type.contract)).not.toBeInTheDocument()
  await expect.element(page.getByRole("button", { name: "The Fixture Errand" })).toBeVisible()
})

test("quests are grouped under a header per type, which closes and opens its group", async () => {
  await show(undefined)
  await expect.element(header(en.quests.type.contract)).toHaveAttribute("aria-expanded", "true")
  await header(en.quests.type.contract).click()
  await expect.element(header(en.quests.type.contract)).toHaveAttribute("aria-expanded", "false")
  await expect.element(page.getByRole("button", { name: "The Fixture Contract" })).not.toBeInTheDocument()
  await expect.element(page.getByRole("button", { name: "The Fixture Errand" })).toBeVisible()
  await header(en.quests.type.contract).click()
  await expect.element(page.getByRole("button", { name: "The Fixture Contract" })).toBeVisible()
})

test("choosing a quest reports its ID", async () => {
  const onSelect = vi.fn()
  await show(undefined, onSelect)
  await page.getByRole("button", { name: "The Fixture Errand" }).click()
  expect(onSelect).toHaveBeenCalledWith(Q1)
})

test("a chosen quest shows only its first stage until it is revealed", async () => {
  await show(q1)
  await expect.element(page.getByRole("heading", { level: 2, name: "The Fixture Errand" })).toBeVisible()
  await expect.element(page.getByRole("button", { name: "Read the notice at the crossing." })).toBeVisible()
  await expect.element(page.getByRole("button", { name: "Search the old orchard." })).toBeVisible()
  await expect.element(page.getByText("Find the strongbox in the vault.")).not.toBeInTheDocument()
  await expect.element(page.getByText("Open the sealed door.")).not.toBeInTheDocument()
  await expect.element(page.getByText(en.quests.hidden_other.replace("{{count}}", "4"))).toBeVisible()
  await reveal()
  await expect.element(page.getByRole("button", { name: "Find the strongbox in the vault." })).toBeVisible()
  await expect.element(page.getByRole("button", { name: "Open the sealed door." })).toBeVisible()
  await expect.element(page.getByRole("button", { name: en.quests.reveal })).not.toBeInTheDocument()
})

test("a revealed quest stays revealed after a remount", async () => {
  const screen = await show(q1)
  await reveal()
  await expect.element(page.getByRole("button", { name: "Find the strongbox in the vault." })).toBeVisible()
  await screen.unmount()
  await show(q1)
  await expect.element(page.getByRole("button", { name: "Find the strongbox in the vault." })).toBeVisible()
  await expect.element(page.getByRole("button", { name: en.quests.reveal })).not.toBeInTheDocument()
})

test("an unresolved objective is listed without a marker", async () => {
  await show(q1)
  await reveal()
  await expect.element(page.getByText("Wait until dusk.")).toBeVisible()
  await expect.element(page.getByRole("button", { name: "Wait until dusk." })).not.toBeInTheDocument()
  await expect.element(page.getByText(en.quests.noPosition)).toBeVisible()
})

test("choosing an objective reports where the map should go", async () => {
  const onFocus = vi.fn()
  await show(q1, vi.fn(), onFocus)
  await page.getByRole("button", { name: "Search the old orchard." }).click()
  expect(onFocus).toHaveBeenLastCalledWith({ x: 120, y: -80, sel: undefined })
  await reveal()
  await page.getByRole("button", { name: "Find the strongbox in the vault." }).click()
  expect(onFocus).toHaveBeenLastCalledWith({ x: 145, y: -170, sel: entrance })
})

test("the back button clears the choice", async () => {
  const onSelect = vi.fn()
  await show(q1, onSelect)
  await page.getByRole("button", { name: en.quests.back }).click()
  expect(onSelect).toHaveBeenCalledWith(undefined)
})

test("a quest that is not in the data says so", async () => {
  await show(Schema.decodeSync(QuestId)("A0000000-00000000-00000000-000000FF"))
  await expect.element(page.getByText(en.quests.unknown)).toBeVisible()
  await expect.element(page.getByRole("button", { name: en.quests.back })).toBeVisible()
})
```

The quest types of the two fixture quests are read from `tests/quests/data.ts`: "The Fixture Contract" is the contract and "The Fixture Errand" is not, as the first test already assumes. Each `show` gets a fresh atom registry, as in Plan 03's `tests/data/atlas-data.browser.test.tsx`, so one test's filters and reveals cannot reach the next, and the remount test proves the value came back from storage and not from memory.

- [ ] **Step 5: Run the test to verify it fails**

Run: `pnpm test --project browser tests/quests/QuestPanel.browser.test.tsx`
Expected: FAIL, cannot find `../../src/quests/QuestPanel.tsx`. The first Browser Mode run after a new import can fail while Vite optimises a dependency; run it a second time before reading the failure.

- [ ] **Step 6: Write the catalog keys, `QuestTypeFilter`, `QuestPanel`, and the filter key**

- Add the keys of the Interfaces block to `src/i18n/locales/en/ui.json` and run `pnpm run i18n:types`.
- Add `hiddenQuestTypes` to `Filters` in `src/state/preferences.ts`.
- Keep each catalog key a literal the i18next tooling can see. Map quest types to keys with a constant, not string concatenation:

  ```ts
  const TYPE_KEYS = {
    main: "quests.type.main",
    secondary: "quests.type.secondary",
    contract: "quests.type.contract",
    "treasure-hunt": "quests.type.treasureHunt",
  } as const satisfies Record<QuestType, string>
  ```

- Render `<QuestTypeFilter />` inside `MapFilters`, after its last group. `MapFilters` takes no new prop.
- Both `MapFilters` and `QuestTypeFilter` write `{ ...filters, <their list> }`, so each keeps the other's keys; check that `MapFilters` already does.
- In `tests/ui/filters.browser.test.tsx` (Plan 04), `expect(document.querySelectorAll("button[aria-pressed]")).toHaveLength(8)` becomes `toHaveLength(12)`: the four quest-type rows join the eight rows of `MapFilters`.
- The journal and tracker elements of the Interfaces block: add `journal` to `UI_MOVIES`, the 33 rows to `UI_ELEMENTS` and the 27 symbol names to `UI_SYMBOL_NAMES`, exactly as the table gives them, and the journal pulse to `.w3-sel-header::after` in `src/index.css`. The fixture movie stays as it is. The tests of Plan 04 that list the movies or their rows change, and only by the new movie and rows:

  | Test | Change |
  |---|---|
  | `tests/extraction/ui-elements.test.ts`, "the table names only the three movies, and its symbols and bitmaps are the browser's lists" | Renamed "the table names only the four movies, …"; the set gains `"journal"` |
  | Same file, "a game without the interface movies gets a row per movie and no file" | `report.unresolved` gains the row `{ kind: "ui-elements", reference: UI_MOVIES.journal, reason: "not in any bundle; its elements are not drawn" }` in the report's order |
  | Same file, a new test "a row of the journal movie is read from UI_MOVIES.journal" | `uiElements` with a map from `UI_MOVIES.journal` to the overlay fixture movie and one symbol row of `movie: "journal"` that keeps the fixture's `mcBorder` (size 5 × 5) finds it and reports nothing missing |
  | `tests/extraction/run.test.ts`, "a tag with a space and capitals is escaped in the ID and exact in sourceTag" | The `ui-elements` rows gain `UI_MOVIES.journal`'s "not in any bundle" row in the report's order, and the world map row's reason gains the five new world map rows' reasons in its alphabetical order (`frameSelectTracker`, `trackIndicator`, `trackerPinGeneric`, `trackerPinObjective`, `trackerPinQuest`; each "no class …" of its source) |
  | Same file, the sources test whose `ui-elements` row says "The 13 world map rows" | `found: 18`, and its comment says 18 |
  | `tests/extraction/real-game.test.ts` | `ui.sources` gains `["r4gui.bundle", UI_MOVIES.journal]` after `UI_MOVIES.common`; the other `ui-elements` assertions follow `UI_ELEMENTS` and change by themselves |

  Run the real-game test once with `ATLAS_GAME_ROOT` set: every new row must be found at its size. Without the variable the test is skipped; the rows are still written as the table gives them, and the run on the machine with the game is reported as owed.
- `src/routes/Design.tsx`: the six frames join `FRAMES` with their classes and the sizes of the table (`w3-frame-header`, `w3-frame-header-down`; `w3-sel-header`, `w3-sel-journal`, `w3-sel-objective` and `w3-sel-tracker` with `selected: true`); the 27 symbols get their `symbols/<name>/rest` boxes from `UI_SYMBOL_NAMES` already. A new group `quests` gets the boxes `quests/header/rest`, `quests/header/over` (the over band held), `quests/header/open`, `quests/header/focus`, `quests/row/rest`, `quests/row/focus`, `quests/detail/main`, `quests/objective/rest`, `quests/objective/focus`, `quests/tracker/box`, `quests/tracker/row` and `quests/tracker/highlighted`, each with fixture titles from the catalog's samples; and the `legend` group gets `legend/quest-type/<type>` for the four types. `tests/ui/design-page.browser.test.tsx`'s list of names gains them all. A `…/focus` or held state uses a descendant variant on the box, as Plan 04's boxes do, never an `!` modifier.

Run: `pnpm test --project browser tests/quests/QuestPanel.browser.test.tsx && pnpm test tests/extraction/ui-elements.test.ts tests/extraction/run.test.ts && pnpm run i18n:check`
Expected: 9 tests pass in the panel test; the extraction tests pass with the changes above; `i18n:check` exits 0.

- [ ] **Step 7: Load the quests and show a floor's objectives**

`src/data/atlas-data.ts`: add `quests(id)` and `questsAtom` as in the Interfaces block. First add two failing cases to `tests/data/atlas-data.browser.test.tsx`, with `serve` from `tests/browser.ts` and that file's own `ALL`, `MANIFEST`, `MANIFEST_URL`, `urls`, `show` and `region` helpers, and `questsAtom` and `useDataAtom` added to its import from `src/data/atlas-data.ts`:

```tsx
function Quests({ id }: { id: RegionId }) {
  const result = useDataAtom(questsAtom(id))
  const text = AsyncResult.isSuccess(result) ? `quests: ${result.value.region} ${result.value.quests.length}` : "quests: waiting"
  return <p>{text}</p>
}

test("a region with a quest file loads it from beside its manifest", async () => {
  const spy = serve({
    ...ALL,
    [MANIFEST_URL]: { ...MANIFEST, files: { ...MANIFEST.files, quests: "quests.0123456789abcdef.json" } },
    "/data/regions/fixture-land/quests.0123456789abcdef.json": { region: "fixture-land", quests: [] },
  })
  await show(<Quests id={region("fixture-land")} />)
  await expect.element(page.getByText("quests: fixture-land 0")).toBeVisible()
  expect(urls(spy)).toEqual([
    "/atlas.json",
    "/data/regions/fixture-land/manifest.aaaaaaaaaaaaaaaa.json",
    "/data/regions/fixture-land/quests.0123456789abcdef.json",
  ])
})

test("a region without a quest file has no quests and asks for nothing more", async () => {
  const spy = serve(ALL)
  await show(<Quests id={region("fixture-land")} />)
  await expect.element(page.getByText("quests: fixture-land 0")).toBeVisible()
  expect(urls(spy)).toEqual(["/atlas.json", "/data/regions/fixture-land/manifest.aaaaaaaaaaaaaaaa.json"])
})
```

Run: `pnpm test --project browser tests/data/atlas-data.browser.test.tsx`
Expected: FAIL, `questsAtom` is not exported. Then write the method and the atom. In `tests/routes/region.browser.test.tsx`, Plan 04 Task 1's `DYING` service gains `quests: () => Effect.die("boom")`, because `AtlasData.of` takes every member of the service.

`src/interiors/InteriorDialog.tsx`: add an optional `markers?: ReadonlyArray<FloorMarker>` prop (the type from `src/quests/model.ts`) to `FloorPicture` and pass it through `InteriorDialog`. Draw quest markers with the same code as entrance marks, named by `marker.label`: for each marker whose `floorId` is the floor shown and whose pixel from `worldToFloor` lies inside the picture, a `<span role="img">` positioned with `left` and `top` in percent of the picture's size. Markers of other floors are not drawn. The dialog's own tests, in Plan 04's `tests/interiors/dialog.browser.test.tsx`, keep passing with the prop absent.

Run: `pnpm test --project browser tests/data/atlas-data.browser.test.tsx tests/interiors`
Expected: all pass, with two more tests in the first file, and 3 and 9 tests in `tests/interiors/footprints.browser.test.ts` and `tests/interiors/dialog.browser.test.tsx`, as Plan 04 left them.

- [ ] **Step 8: Wire the region page and the quest shortcut**

First add the catalog key `shortcuts.quests` "Open or close the quest panel" and run `pnpm run i18n:types`. Then write the failing test `tests/routes/region-quests.browser.test.tsx`. It renders the region page the way Plan 04's `tests/routes/region-pins.browser.test.tsx` does, with the quest file of `tests/quests/data.ts` served beside the manifest:

```tsx
import { Schema } from "effect"
import { afterEach, beforeEach, expect, test, vi } from "vitest"
import { page, userEvent } from "vitest/browser"
import "../../src/index.css"
import { QuestIndex, StringsFile } from "../../src/data/schema.ts"
import en from "../../src/i18n/locales/en/ui.json" with { type: "json" }
import { layerOf, manifestOf, recordImages, serve } from "../browser.ts"
import { resetHotkeys } from "../hotkeys.tsx"
import { openApp, restoreUrl, saveUrl } from "../open-app.ts"
import { index, strings } from "../quests/data.ts"

const MANIFEST = manifestOf("fixture-land", [layerOf("regional"), layerOf("outdoor")])
const FILES: Readonly<Record<string, unknown>> = {
  "/atlas.json": {
    schemaVersion: 1,
    gameBuild: "0.0.0.1",
    regions: [{ id: "fixture-land", manifest: "data/regions/fixture-land/manifest.aaaaaaaaaaaaaaaa.json", nameStringIds: ["9000000"] }],
    locales: [{ tag: "en", table: "en", strings: "data/strings/en.cccccccccccccccc.json" }],
    coverage: "data/coverage.dddddddddddddddd.json",
    legend: "data/legend.eeeeeeeeeeeeeeee.json",
  },
  "/data/regions/fixture-land/manifest.aaaaaaaaaaaaaaaa.json": { ...MANIFEST, files: { ...MANIFEST.files, quests: "quests.0123456789abcdef.json" } },
  "/data/regions/fixture-land/features.0000000000000000.json": { region: "fixture-land", features: [] },
  "/data/regions/fixture-land/quests.0123456789abcdef.json": Schema.encodeSync(QuestIndex)(index),
  "/data/strings/en.cccccccccccccccc.json": { locale: "en", strings: { "9000000": "Fixture Land", ...Schema.encodeSync(StringsFile)(strings).strings } },
}

beforeEach(async () => {
  saveUrl()
  localStorage.clear()
  await page.viewport(1280, 800)
  serve(FILES)
  recordImages()
})
afterEach(async () => {
  await resetHotkeys()
  vi.restoreAllMocks()
  restoreUrl()
  await page.viewport(414, 896)
})
const open = async (url: string) => (await openApp(url)).screen
const panel = () => page.getByRole("region", { name: en.quests.heading })
const toggle = () => page.getByRole("button", { name: en.quests.heading })

test("Q closes and opens the quest panel, like its toggle, which names the key", async () => {
  await open("/fixture-land")
  await expect.element(panel()).toBeVisible()
  await expect.element(toggle()).toHaveAttribute("aria-expanded", "true")
  await expect.element(toggle()).toHaveAttribute("aria-keyshortcuts", "Q")
  await userEvent.keyboard("q")
  await expect.element(panel()).not.toBeInTheDocument()
  await expect.element(toggle()).toHaveAttribute("aria-expanded", "false")
  await userEvent.keyboard("q")
  await expect.element(panel()).toBeVisible()
  await toggle().click()
  await expect.element(panel()).not.toBeInTheDocument()
})

test("Q typed in the search field is text, and the panel stays open", async () => {
  await open("/fixture-land")
  await expect.element(panel()).toBeVisible()
  const field = page.getByRole("combobox", { name: en.search.label })
  await field.click()
  await userEvent.keyboard("q")
  await expect.element(field).toHaveValue("q")
  await expect.element(panel()).toBeVisible()
  await expect.element(toggle()).toHaveAttribute("aria-expanded", "true")
})

test("with the panel closed, the chosen quest is tracked over the map without its hidden stages", async () => {
  await open("/fixture-land?quest=A0000000-00000000-00000000-00000001")
  await expect.element(panel()).toBeVisible()
  await expect.element(page.getByRole("region", { name: en.quests.tracker })).not.toBeInTheDocument()
  await userEvent.keyboard("q")
  const tracker = page.getByRole("region", { name: en.quests.tracker })
  await expect.element(tracker.getByRole("button", { name: "Read the notice at the crossing." })).toBeVisible()
  await expect.element(tracker.getByText("Find the strongbox in the vault.")).not.toBeInTheDocument()
  await userEvent.keyboard("q")
  await expect.element(tracker).not.toBeInTheDocument()
})

test("the shortcut list shows the quest shortcut", async () => {
  await open("/fixture-land")
  await expect.element(panel()).toBeVisible()
  await userEvent.keyboard("?")
  const help = page.getByRole("dialog", { name: en.shortcuts.heading })
  await expect.element(help.getByText(en.shortcuts.quests)).toBeVisible()
  await expect.element(help.getByText("Q")).toBeVisible()
})
```

The harness is that of Plan 04's `region-pins.browser.test.tsx` (Task 11, Step 7), on the shared helpers of `tests/browser.ts` and `tests/open-app.ts`, cut to one feature-less region, with the first line of `afterEach` that Plan 04's Task 15 gives `region-interiors.browser.test.tsx` (Step 8), `resetHotkeys` from `tests/hotkeys.tsx`: it runs `cleanup` before the two resets, because vitest-browser-react unmounts only at the start of the next test, too late for a reset of the singletons. The letter forms are those of the prototype recorded in `docs/stack.md`, section Keyboard shortcuts: `userEvent.keyboard("l")` fires the shortcut `"L"`, `userEvent.keyboard("?")` fires `"?"`, typing `l/` in a text field fires neither, and `useFormatForAria` gave `"L"` for `"L"` on every platform; `"Q"` is the same kind of key. Vitest 5.1.2's locators match a name or text exactly by default (`browser.locators.exact`, read in `@vitest/browser`'s `context.d.ts`), so the toggle named "Quests" and the "All quests" button do not collide. Plan 04's help dialog is named by `shortcuts.heading` and shows each label in a `<dt>` and each key in a `<kbd>`, as its test "the help lists every shortcut with its key, and its checkbox stores the choice" reads them.

Run: `pnpm test --project browser tests/routes/region-quests.browser.test.tsx`
Expected: FAIL: the toggle is not found, the tracker is not found, and the help dialog has no quest row.

Then, in `src/shortcuts/registry.ts`, add `{ id: "quests", hotkey: "Q" }` after the `help` entry, and in `src/shortcuts/ShortcutHelp.tsx` add `quests: t("shortcuts.quests")` after `help` in `labels`, a literal call so that `i18n:check` finds the key used. `pnpm run typecheck` then reports every `Record<ShortcutId, …>` literal that lacks `quests`: `labels`, the region page's `handlers`, and `ALL` in `tests/shortcuts/shortcuts.browser.test.tsx`.

Plan 04's tests that name every registry entry change with it, and only by the new entry:

| Test | Change |
|---|---|
| `tests/shortcuts/shortcuts.browser.test.tsx`, `ALL` | Gains `quests: record("quests")` after `help` |
| Same file, "MapShortcuts registers each entry once, and an entry without a handler as disabled" | The expected list gains `quests:on` between `layer:on` and `search:on` |
| Same file, "the help lists every shortcut with its key, and its checkbox stores the choice" | `rows` gains `[en.shortcuts.quests, "Q"]` after the `help` row |
| `tests/routes/region-interiors.browser.test.tsx`, `registered` | Its ID list gains `"quests"` between `"layer"` and `"search"`, so it stays in the probe's sorted order |
| Same file, `UNLESS_FLOORS` | Gains `"quests"` between `"layer"` and `"search"`: that file's region has no quest file, so its quest index loads empty and `quests` is registered enabled. This changes the registrations expected by "on a phone F opens and closes the filter panel, and Escape closes the card first, then the panel", "[ and ] change the floor of the open interior and stop at the ends; Escape closes only the dialog" and "each shortcut is registered once, and the controls name their keys" |
| Same file, "? lists every shortcut, and Escape closes only the list" | The expected `<kbd>` list gains `"Q"` at the end |

The other tests of both files pass unchanged: none of them types `q`, and neither switch test lists the keys the switch suspends (the region test types `/l?` as a sample). Change nothing else in those files, and name each changed test in the commit message.

In `src/routes/Region.tsx`, with `const { search, setSearch } = useRegionSearch()` and `const region = useRegionParam()`; no component imports `regionRoute`:

- Read `questsAtom(region)` with `useDataAtom`, and `spoilersAtom` and `filtersAtom` with `useAtomValue` for the markers. While the quests are loading or have failed, the quest panel is not rendered and the rest of the page works; a failure shows the region page's existing error line with `failureOf`.
- Search: the entries are the feature entries followed by `questEntries(index, strings)`. In `onChoose`, an entry of kind `quest` is decoded with `Schema.decodeOption(QuestId)` and, when valid, `setSearch({ quest, sel: undefined, floor: undefined })` and the quest panel is opened. Feature entries behave as before.
- Open state: `const [questsOpen, setQuestsOpen] = useState(true)`. The panel starts open, so a quest chosen from search is shown at once.
- Toggle: after the search field and before the Filters button and the legend section in the reading order, always visible at every width: the Tab order of `docs/ui.md` section 6.12 (search field, quest toggle and panel, Filters button, legend rows, map, card). The toggle, the panel and the tracker are one `PART` of the first stage layer in `src/routes/Region.tsx`, before the map in the DOM (Plan 04, Task 1 as built: two stage layers share `STAGE`; parts carry `pointer-events-auto` and are placed by section 9.2's numbers as written), after the search field and before Plan 04's Filters button. From 64 rem the part is anchored to the top right, at the tracker's place of `docs/ui.md` section 9.2 (the quest box's anchor at 1874.1, 175.9), because the game shows its quest over the map there; below 64 rem it follows the search field in the column of section 9.4. The toggle is drawn as the tracker's title box of the look above, with the text `quests.heading` and `trackerPinQuest`. It is a `Button` labelled `quests.heading` with `aria-expanded={questsOpen}` and `aria-keyshortcuts={ariaKeys(["quests"])}`, where `ariaKeys` is the page's `useShortcutAria()` function that Plan 04's controls already use, so the key comes from the registry and not from a second literal. A click calls `setQuestsOpen((open) => !open)`. `ariaKeys` gives `undefined` until the shortcut is registered and enabled, and while single-key shortcuts are off, so the test above waits for the attribute.
- Panel: right after the toggle in the reading order, its top at y 231.05 (the first tracker row's place) and its right edge at x 1874.3 from 64 rem, its bottom at most 10 px above the map area's bottom; rendered only while `questsOpen`: `<QuestPanel quests={index} strings={strings} interiors={interiors} selected={search.quest} onSelect={(quest) => setSearch({ quest, sel: undefined, floor: undefined })} onFocus={(focus) => setSearch({ x: focus.x, y: focus.y, sel: focus.sel, floor: undefined })} />`, where `interiors` is the loaded `InteriorIndex`'s `interiors`, or `[]`. It is not inside the legend section, which Plan 04 hides on a phone until its button opens it.
- Tracker: in the same place, while the panel is closed and a quest that is in the index is selected: `<QuestTracker quest={quest} strings={strings} interiors={interiors} revealed={spoilers.includes(quest.id)} onFocus={…} />` with the panel's `onFocus`. Its rows start at the first tracker row's place of the look above.
- Shortcut: where the page renders `<MapShortcuts handlers={…}>`, the record gains `quests: () => setQuestsOpen((open) => !open)` while the quest index is loaded, and `quests: undefined` (registered disabled) while it is loading or has failed. Add no `keydown` listener.
- Map: inside `AtlasMap`, `<ObjectiveLayer markers={mapMarkers(index.quests, search.quest, spoilers, filters.hiddenQuestTypes ?? [])} />`.
- Dialog: pass `markers={floorMarkers(quest, revealed, strings)}` for the selected quest, or leave the prop out when none is selected.
- These calls add a history entry. This extends Plan 04's history rule: choosing a quest or an objective is a navigation step and pushes; a `sel` change made by the map, the card or a feature search result still replaces. The camera and layer writes of Plan 03 keep replacing. Opening or closing the panel is page state and does not touch the URL.

`docs/ui.md` section 6.12 already has the `Q` row ("Anywhere but a text field", open or close the quest panel); this task does not edit it. Check that the registry, the help list and the Tab order agree with that table, the toggle and the panel after the search field; a difference is a finding to report to the controller, not a change to `docs/ui.md`.

Run: `pnpm test --project browser tests/routes/region-quests.browser.test.tsx tests/routes/region-interiors.browser.test.tsx tests/shortcuts`
Expected: 4 tests pass in `region-quests.browser.test.tsx`, 16 in `region-interiors.browser.test.tsx` and 7 in `shortcuts.browser.test.tsx`, the last two with the changes above.

Run: `pnpm run dev`, open `/fixture-land` after `pnpm run data:fixtures`, and check by hand that the quest list appears, that choosing "The Fixture Errand" puts `quest=A0000000-00000000-00000000-00000001` in the address, and that a start marker is at the notice board. Task 6 automates this.

- [ ] **Step 9: Compare the new elements with the game**

This task adds frames and symbols, so it runs Plan 04 Task 16's check itself, by that task's method and with its tool, rather than waiting for a later pass: Task 16 is built before this plan, and its coverage rule fails any `frames/…` or `symbols/…` box on `/design` that has no reference entry, so the new boxes cannot merge unchecked, and Plan 04's Global Constraints already ask every commit that changes how an element is drawn to run the check and update `docs/ui.md` section 11.6.

On the machine with the game and the reference folder (`ATLAS_FIDELITY_REFERENCE`, `reference/fidelity-reference/`), add one reference entry per new box and ratio, made the way Task 16's entries were (the extraction's renderer validated against JPEXS 26.6.0, `Calibrated` with section 11's numbers for the element family), in the group `app ui parts vs JPEXS`; the `quests/…` composites go to `app composites vs model render`. Then extract, build and preview as Task 16 Step 7 does, and:

Run: `pnpm run fidelity -- --base-url http://localhost:4173`
Expected: no box listed as "not compared", every new entry within its thresholds, exit 0. An entry outside its thresholds is a fault in this task's drawing, fixed here, never by a wider threshold.

Write the run's numbers into section 11.6 of `docs/ui.md` (its tables gain the new entries; the date of the run) in this task's commit. Show the owner the contact sheets of the new groups in `reference/fidelity/sheets/`, as Task 16 Step 9 does. If `ATLAS_GAME_ROOT` or `ATLAS_FIDELITY_REFERENCE` cannot be set, the task is not done: stop and report it to the controller.

- [ ] **Step 10: Run the checks and commit**

Run: `pnpm test && pnpm run typecheck && pnpm run lint && pnpm run format:check && pnpm run i18n:check`
Expected: all pass.

```bash
git add src tools/extract/ui-elements.ts tests/extraction/ui-elements.test.ts tests/extraction/run.test.ts tests/extraction/real-game.test.ts docs/ui.md tests/quests tests/data/atlas-data.browser.test.tsx tests/state/url.test.ts tests/ui/filters.browser.test.tsx tests/ui/design-page.browser.test.tsx tests/routes/region-quests.browser.test.tsx tests/routes/region-interiors.browser.test.tsx tests/routes/region.browser.test.tsx tests/shortcuts/shortcuts.browser.test.tsx
git commit -m "feat: show quests in the game's journal and tracker elements, their objectives and markers, find quests by title, and toggle the panel with Q"
```

---

### Task 6: The first player journey

**Files:**
- Create: `e2e/quest-journey.spec.ts`, `e2e/quest-journey.real.spec.ts`, `docs/review/coverage-5.0.0.1145604.json`, `docs/review/quest-journey-notes.md`
- Written, not committed: the screenshots in `reference/review/quest-journey/` (`reference/` is git-ignored)

**Interfaces:**
- Consumes: the built fixture app served by `pnpm run preview` (Plan 01's `playwright.config.ts`); the fixture quest of Task 2; the search field, the layer switch and the interior card and dialog of Plans 03 and 04; `en` from `e2e/catalog.ts` (Plan 04). From Plan 04, Task 1: the layer switch is a group named `map.layerSwitch` with an `<output>` (role `status`) holding the current layer's label, `map.layer.regional` or `map.layer.outdoor`, and the arrow buttons `map.layerPrevious` and `map.layerNext`. From the ledger: a layer switch and a camera move replace the history entry; OpenLayers may clamp `x`, `y` and `res` and the map rewrites them.
- Consumes from Plan 04: the `/` keystroke is the `search` entry of the shortcut registry (`src/shortcuts/registry.ts`), which focuses the combobox named `search.label`; typing makes the first result active and Enter chooses it; the button that opens an interior is the feature card's, named by `feature.open`; the dialog's floor buttons are in the group named `interior.floors`, each labelled `interior.floor` with its number (Plan 04, Tasks 11, 12, 13 and 15).
- Produces: the journey as a Playwright test on the fixture app, and the same journey on real data behind `ATLAS_REAL_DATA`. Plan 03's `tools/review/layer-shots.ts` photographs single views; this journey needs the test's clicks between the pictures, so its screenshots come from the spec itself.

Playwright forms run on 2026-12-08 with 1.65.2: `page.reload()`, `page.goBack()`, `expect(page).toHaveURL(regex)`, `expect.poll`, `page.screenshot({ path, fullPage })`, `page.setViewportSize`, `test.skip(condition, reason)` inside `test.describe`.

- [ ] **Step 1: Write `e2e/quest-journey.spec.ts`**

```ts
import { type Page, expect, test } from "@playwright/test"
import { en } from "./catalog.ts"

const QUEST = "A0000000-00000000-00000000-00000001"
const ENTRANCE = "fixture-land/Entrance/fixture_quest_vault_entrance"
const INDOOR = "Find the strongbox in the vault."
const param = (page: Page, name: string): string | null => new URL(page.url()).searchParams.get(name)

test("search a quest, follow an objective indoors, reload, and go back", async ({ page }) => {
  await page.goto("/fixture-land")
  await expect(page.getByRole("combobox", { name: en.search.label })).toBeVisible()

  // Search for the quest. "/" is the `search` entry of Plan 04's shortcut registry; typing makes the first result active.
  await page.keyboard.press("/")
  await page.keyboard.type("fixture errand")
  await page.keyboard.press("Enter")
  await expect.poll(() => param(page, "quest")).toBe(QUEST)
  await expect(page.getByRole("heading", { level: 2, name: "The Fixture Errand" })).toBeVisible()
  await expect(page.getByText(INDOOR, { exact: true })).toHaveCount(0)

  // Reveal, then select the indoor objective: the map goes to its entrance.
  await page.getByRole("button", { name: en.quests.reveal }).click()
  await page.getByRole("button", { name: INDOOR, exact: true }).click()
  await expect.poll(() => param(page, "sel")).toBe(ENTRANCE)
  await expect.poll(() => Number(param(page, "x"))).toBeCloseTo(145, 0)
  await expect.poll(() => Number(param(page, "y"))).toBeCloseTo(-170, 0)
  expect(param(page, "floor")).toBeNull()

  // Switch artwork.
  const layerValue = page.getByRole("group", { name: en.map.layerSwitch }).getByRole("status")
  const target = (await layerValue.textContent()) === en.map.layer.outdoor ? "regional" : "outdoor"
  // With two layers, the next one is the other one.
  await page.getByRole("button", { name: en.map.layerNext }).click()
  await expect(layerValue).toHaveText(en.map.layer[target])
  await expect.poll(() => param(page, "layer")).toBe(target)
  expect(param(page, "sel")).toBe(ENTRANCE)

  // Open the floor and find the indoor objective on it.
  await page.getByRole("button", { name: en.feature.open }).click()
  const dialog = page.getByRole("dialog")
  await expect(dialog).toBeVisible()
  await expect.poll(() => param(page, "floor")).not.toBeNull()
  const floor = param(page, "floor")
  await expect(dialog.getByRole("img", { name: INDOOR })).toBeVisible()

  // Reload: the same quest, selection and floor.
  await page.reload()
  await expect(page.getByRole("dialog")).toBeVisible()
  await expect(page.getByRole("dialog").getByRole("img", { name: INDOOR })).toBeVisible()
  expect(param(page, "quest")).toBe(QUEST)
  expect(param(page, "sel")).toBe(ENTRANCE)
  expect(param(page, "floor")).toBe(floor)
  expect(param(page, "layer")).toBe(target)
  await expect(page.getByRole("heading", { level: 2, name: "The Fixture Errand" })).toBeVisible()

  // Back: one choice at a time. The layer switch added no entry.
  await page.goBack()
  await expect.poll(() => param(page, "floor")).toBeNull()
  await expect(page.getByRole("dialog")).toHaveCount(0)
  expect(param(page, "sel")).toBe(ENTRANCE)
  expect(param(page, "quest")).toBe(QUEST)
  expect(param(page, "layer")).toBe(target)

  await page.goBack()
  await expect.poll(() => param(page, "sel")).toBeNull()
  expect(param(page, "quest")).toBe(QUEST)

  await page.goBack()
  await expect.poll(() => param(page, "quest")).toBeNull()
  await expect(page.getByRole("button", { name: "The Fixture Errand", exact: true })).toBeVisible()
})
```

The spec waits for the search field before pressing `/`, because `goto` resolves on `load` and the shortcut is registered only once the region page has rendered. It presses no arrow key: typing already makes the first result active, and on real data a second result would take an arrow press. The spec reads `en.search.label`, `en.quests.reveal`, `en.map.layer.regional`, `en.map.layer.outdoor` and `en.feature.open` from `e2e/catalog.ts`, which exports the whole catalog, so the helper does not change.

`x` and `y` are compared only after the map has settled and only to the metre; `res` is not compared at all. The card's open button writes `floor` itself and adds a history entry (Plan 04, Task 13: the card's `onOpen` is `setSearch({ floor })`), so the spec chooses no floor from the dialog's list.

- [ ] **Step 2: Run the journey on the fixture app**

Run: `pnpm run data:fixtures && pnpm run build && pnpm run test:e2e`
Expected: 8 tests pass: the seven of Plans 01 to 04 and this one. If the search step fails, compare it with how Plan 04's `tests/ui/search.browser.test.tsx` chooses a result from the keyboard and use the same keys; do not replace the search step with a click on the quest list.

- [ ] **Step 3: Commit**

```bash
git add e2e/quest-journey.spec.ts
git commit -m "test: prove the quest journey from search to an indoor objective"
```

- [ ] **Step 4: Extract real Velen and check the demonstration quest's data**

Run: `node tools/extract/cli.ts --game-root "$ATLAS_GAME_ROOT" --detail-regions velen-novigrad` (in PowerShell, `$env:ATLAS_GAME_ROOT` holds the owner's game root)
Expected: `public/atlas.json` and `public/data/` are written; the run ends without an error, and no `warning:` line follows the success line on stderr: the counts measured for build 5.0.0.1145604 (`EXPECTED` in `tools/extract/report.ts`, with this plan's `quests`, `quest-objectives`, `quest-pins` and `quest-starts`) all agree. A `warning:` line names the family that differs; stop and compare it with data sources before going on.

Then read the written files (the manifest named in `public/atlas.json`, its `files.quests` and `files.interiors`) and check, for quest `5C8108FD-45D9966D-21960981-F9AFBBD2`:

| Objective text ID | Pin | Expected |
|---|---|---|
| 533240 "Go inside the hog hut." | `sq107_pin_vault_gate` | A `Point` with a `floorId` |
| 531257 "Look for clues in the hog hut using your Witcher Senses." | `sq107_pin_clues_area` | A `SearchArea`, radius 38, with a `floorId` |
| 531306 "Gather the cursed pigs in the circle." | `sq107_pin_uncursing_circle` | A `SearchArea`, radius 5, with a `floorId` |

All three floors belong to one interior of the interiors file, the one whose picture is `de25_treasure_vault`, and that interior has at least one entrance. If a `floorId` is missing or the interior has no entrance, stop: the journey cannot be shown on this quest as the data stands. Record what the files hold and report it to the owner; do not pick another quest or add a rule to make it pass.

Note the `floorId` of the indoor objective (533240) and that floor's number, its position in its interior's `floors` counted from 1; Step 5 writes both into the spec. The entrance a player is sent to can be linked to another floor of the same interior, so the dialog may open on a floor other than the objective's.

Copy the coverage file named in `public/atlas.json` to `docs/review/coverage-5.0.0.1145604.json`. It holds counts, depot paths and tags, and no game file content.

- [ ] **Step 5: Write `e2e/quest-journey.real.spec.ts` and run it on the real build**

The same journey as Step 1 with these values, skipped unless `ATLAS_REAL_DATA` is set, and saving a full-page screenshot after each stage at 1920 × 1080 and again at 390 × 844:

```ts
test.skip(process.env["ATLAS_REAL_DATA"] === undefined, "needs a build made from the installed game")

const REGION = "velen-novigrad"
const QUEST = "5C8108FD-45D9966D-21960981-F9AFBBD2"
const TITLE = "Fools' Gold"
const INDOOR = "Go inside the hog hut."
const INDOOR_FLOOR = "<the floorId noted in Step 4>"
const INDOOR_FLOOR_NUMBER = 0 // <the floor number noted in Step 4>
const SHOTS = "reference/review/quest-journey"
const VIEWPORTS = [
  { name: "desktop", width: 1920, height: 1080 },
  { name: "phone", width: 390, height: 844 },
] as const
const shot = (page: Page, viewport: string, stage: string): Promise<Buffer> => page.screenshot({ path: `${SHOTS}/${viewport}-${stage}.png`, fullPage: true })
```

One test per viewport, calling `page.setViewportSize` first. Stages, in order, each followed by `shot`: `1-quest` (after the quest is chosen), `2-revealed`, `3-entrance` (after the objective is selected; `sel` is not null and is a feature of this region), `4-layer`, `5-floor` (the dialog with the objective's marker), `6-reload`, `7-back`. The search text is `fools gold`. The assertions are those of Step 1 without the fixture's entrance ID and coordinates: `sel` is not null after the objective is selected, and `quest`, `sel` and `floor` are the same before and after the reload.

At stage `5-floor`, after the dialog opens: when `floor` is not `INDOOR_FLOOR`, choose the objective's floor with the dialog's floor control, `dialog.getByRole("group", { name: en.interior.floors }).getByRole("button", { name: en.interior.floor.replace("{{number}}", String(INDOOR_FLOOR_NUMBER)) })`, then expect `floor` to be `INDOOR_FLOOR` and the objective's marker to be visible. Choosing another floor replaces the history entry (Plan 04), so the Back steps stay as in Step 1. If the objective's floor is not among the dialog's floors (no such button, or the dialog has a single floor that is not `INDOOR_FLOOR`), stop and report it to the owner with what the dialog shows; do not change the data or the spec to make it pass.

Run: `pnpm run build && ATLAS_REAL_DATA=1 pnpm exec playwright test e2e/quest-journey.real.spec.ts`
Expected: 2 tests pass and 14 screenshots are in `reference/review/quest-journey/`. In PowerShell set the variable with `$env:ATLAS_REAL_DATA = "1"` first.

Look at each screenshot yourself before reporting: the entrance marker and the objective marker must be where the picture shows a door and the inside of the hut, not at a corner of the image. Write what you saw, per stage, in `docs/review/quest-journey-notes.md`, and record there which floor the dialog opened first and whether the floor control was needed.

Run: `pnpm run data:fixtures && pnpm run test:e2e`
Expected: 8 tests pass, the fixture journey among them, and the real spec's 2 are skipped. `public/` holds fixture data again.

- [ ] **Step 6: Commit the journey on real data and the coverage report**

Commit the spec, the notes and the coverage report. The screenshots stay in `reference/review/quest-journey/`, which is git-ignored, and are not committed.

```bash
git add e2e/quest-journey.real.spec.ts docs/review/coverage-5.0.0.1145604.json docs/review/quest-journey-notes.md
git commit -m "test: run the quest journey on Velen and record its coverage"
```

- [ ] **Step 7: Owner step: look at the journey on real Velen**

The owner opens the screenshots in `reference/review/quest-journey/`, or runs `pnpm run extract` and `pnpm run dev` and repeats the journey with "Fools' Gold", and says whether the entrance and the indoor objective are where the game shows them. No later task depends on this answer; Tasks 7 to 9 proceed.

---

### Task 7: Route pages

Hosting facts: [stack decisions](../../stack.md), section Hosting. Every route must be a real file, because the host answers a path that matches no file with 404.

**Files:**
- Create: `tools/route-pages.ts`
- Modify: `package.json`
- Test: `tests/tools/route-pages.test.ts`

**Interfaces:**
- Consumes: `dist/index.html` and `dist/atlas.json` as `vite build` leaves them.
- Produces, from `tools/route-pages.ts`:

  ```ts
  export const RESERVED_PAGES: ReadonlySet<string>
  export function writeRoutePages(distDir: string): ReadonlyArray<string>
  ```

  - `RESERVED_PAGES` holds `index`, `about`, `all`, `coverage`, `atlas`, `data`, `assets` and `404`: the routes of the stack decisions, the folders and files beside them, and the host's error page name.
  - `writeRoutePages` reads `<distDir>/atlas.json` and copies `<distDir>/index.html` to `about.html` and to `<region id>.html` for each region. It returns the names it wrote, sorted by code unit. Roadmap Task 5 adds `all.html` and `coverage.html` here when it adds those routes.
  - It reads `atlas.json` with `JSON.parse` and takes each `regions[].id` as a string. It does not decode the file with `AtlasEntry`: its job is to refuse a bad ID by name, and a schema error would not name it.
  - It throws a plain `Error` that contains the region ID when an ID is in `RESERVED_PAGES` or has a character outside `a–z`, `0–9` and `-`; an `Error` that contains `index.html` or `atlas.json` when that file is missing; and an `Error` that contains `atlas.json` when `regions` is not an array of objects with a string `id`. Every ID is checked before the first write, so nothing is written in any of these cases.
  - Run as a program (`import.meta.main`), it takes the directory as its first argument, default `dist`, and prints the names, one per line.
- Produces: the `build` script becomes `vite build && node tools/route-pages.ts`.

- [ ] **Step 1: Write the failing test `tests/tools/route-pages.test.ts`**

```ts
import { readFileSync, readdirSync, writeFileSync } from "node:fs"
import { join } from "node:path"
import { expect, test } from "vitest"
import { RESERVED_PAGES, writeRoutePages } from "../../tools/route-pages.ts"
import { tempDir } from "../extraction/helpers.ts"

const INDEX = "<!doctype html><title>The Witcher 3 Atlas</title><div id=root></div>"
const dist = (regions: ReadonlyArray<string>, withIndex = true): string => {
  const dir = tempDir("atlas-dist-")
  if (withIndex) writeFileSync(join(dir, "index.html"), INDEX)
  const entry = {
    schemaVersion: 1,
    gameBuild: "0.0.0.1",
    regions: regions.map((id) => ({ id, manifest: `data/regions/${id}/manifest.0000000000000000.json`, nameStringIds: [] })),
    locales: [],
    coverage: "data/coverage.0000000000000000.json",
  }
  writeFileSync(join(dir, "atlas.json"), JSON.stringify(entry))
  return dir
}

test("each route becomes a copy of index.html", () => {
  const dir = dist(["skellige", "fixture-land"])
  expect(writeRoutePages(dir)).toEqual(["about.html", "fixture-land.html", "skellige.html"])
  for (const name of ["about.html", "fixture-land.html", "skellige.html"]) expect(readFileSync(join(dir, name), "utf8")).toBe(INDEX)
})

test("a region that would shadow another route or file is refused, and nothing is written", () => {
  for (const id of ["about", "all", "coverage", "data", "assets", "atlas", "index", "404"]) {
    expect(RESERVED_PAGES.has(id)).toBe(true)
    const dir = dist(["fixture-land", id])
    expect(() => writeRoutePages(dir)).toThrow(id)
    expect(readdirSync(dir).sort()).toEqual(["atlas.json", "index.html"])
  }
})

test("a region ID that is not a slug is refused", () => {
  expect(() => writeRoutePages(dist(["Velen Novigrad"]))).toThrow("Velen Novigrad")
  expect(() => writeRoutePages(dist(["../escape"]))).toThrow("../escape")
  expect(() => writeRoutePages(dist(["fixture_land"]))).toThrow("fixture_land")
})

test("a build without index.html, without atlas.json or with a malformed one is refused", () => {
  expect(() => writeRoutePages(dist(["fixture-land"], false))).toThrow("index.html")
  expect(() => writeRoutePages(tempDir("atlas-dist-"))).toThrow("atlas.json")
  const dir = dist(["fixture-land"])
  writeFileSync(join(dir, "atlas.json"), JSON.stringify({ regions: [{ manifest: "x" }] }))
  expect(() => writeRoutePages(dir)).toThrow("atlas.json")
  expect(readdirSync(dir).sort()).toEqual(["atlas.json", "index.html"])
})
```

- [ ] **Step 2: Run the test to verify it fails**

Run: `pnpm test tests/tools/route-pages.test.ts`
Expected: FAIL, cannot find `../../tools/route-pages.ts`.

- [ ] **Step 3: Write `tools/route-pages.ts` from the Interfaces block and change the `build` script**

Check `atlas.json` before `index.html` only where the test needs it: an empty folder must name `atlas.json`, and a folder with `atlas.json` but no `index.html` must name `index.html`.

- [ ] **Step 4: Run it**

Run: `pnpm test tests/tools/route-pages.test.ts && pnpm run data:fixtures && pnpm run build`
Expected: 4 tests pass; the build's last two lines are `about.html` and `fixture-land.html`, and both files are in `dist/`.

Run: `pnpm run test:e2e`
Expected: 8 tests pass, the journey of Task 6 among them, and the real spec's 2 are skipped. The preview server already answered deep links; the pages matter on the host, which Task 9 checks.

- [ ] **Step 5: Run the checks and commit**

Run: `pnpm run typecheck && pnpm run lint && pnpm run format:check`
Expected: all exit 0.

```bash
git add tools/route-pages.ts tests/tools/route-pages.test.ts package.json
git commit -m "build: write one page per route so deep links are real files"
```

---

### Task 8: Check the build before it is published

**Files:**
- Create: `tools/validate-dist.ts`, `public/_headers`
- Modify: `vite.config.ts`, `package.json`, `pnpm-lock.yaml`, `docs/stack.md` (Step 5, the entry chunk's size)
- Test: `tests/tools/validate-dist.test.ts`

**Interfaces:**
- Consumes: `AtlasEntry`, `RegionManifest`, `InteriorIndex`, `PinSymbolsFile`, `UiElementsFile` from `src/data/schema.ts`; `tilePath` and `isListedTile` from `src/map/tile-path.ts` (Plan 03), the functions the map's `ListedTiles` source uses, so the checker and the map agree on which tiles exist; `runExtract` and `EXPORT_MARKER` from `tools/extract/run.ts`; `fixtureGame`, `emptyDir`, `tempDir`, `readJson` from `tests/extraction/helpers.ts`; `writeRoutePages` from Task 7.
- Produces, from `tools/validate-dist.ts`:

  ```ts
  export interface DistLimits {
    readonly maxFiles: number
    readonly maxFileBytes: number
  }
  export const HOSTING_LIMITS: DistLimits
  export const FORBIDDEN_NAME: RegExp
  export function validateDist(distDir: string, limits?: DistLimits): ReadonlyArray<string>
  export function checkWorkerName(name: string): string | undefined
  export function checkWorkerConfig(configFile: string): string | undefined
  ```

  - `HOSTING_LIMITS` is `{ maxFiles: 20000, maxFileBytes: 26214400 }`: 20,000 files and 25 MiB, the free-plan limits in the stack decisions.
  - `validateDist` returns one sentence per problem, sorted by code unit, and an empty list for a good build. It never throws for a bad build. A missing or undecodable `atlas.json` is one problem and ends the check.
  - `FORBIDDEN_NAME` is `/witcher|wiedzmin|cd-?projekt|cdpr|gwent|cyberpunk/i`. `checkWorkerName` returns a sentence that starts with `worker name:` when the name matches it, is empty, is not made of `a–z`, `0–9` and `-`, starts or ends with `-`, or is longer than 63 characters (the name becomes one DNS label of the address), and `undefined` otherwise. The reason is in the [distribution review](../../distribution.md): a hosted address must not contain the game's or the company's name.
  - `checkWorkerConfig` reads a Wrangler configuration written as plain JSON. It returns a sentence that starts with `worker name:` when the file is missing, is not JSON, has no string `name`, or has a name that `checkWorkerName` refuses, and `undefined` otherwise. A missing `name` is a problem because Wrangler 4.171.1 then deploys under the name of the project folder (observed on 2026-12-08: `Using the project name "<folder>" as the Worker name`), and this repository's folder has the game's name in it.
  - Run as a program, `node tools/validate-dist.ts [dir] [--deploy]`: the directory defaults to `dist`; with `--deploy` the result of `checkWorkerConfig("wrangler.json")` is added to the problems. It prints every problem, one per line, and sets `process.exitCode = 1` when there is one. Arguments are read with `parseArgs` from `node:util`: `parseArgs({ args: process.argv.slice(2), options: { deploy: { type: "boolean", default: false } }, allowPositionals: true })`.

Problems `validateDist` reports. Paths in a sentence are relative to `distDir`, with forward slashes:

| Check | Sentence |
|---|---|
| `atlas.json` is missing or does not decode with `AtlasEntry` | `atlas.json: <what>` |
| A file named in `atlas.json` has no file: a region manifest, a strings file, the coverage file, the legend file, and the pin symbols and interface elements files when the entry names them (Plan 04, Tasks 7 and 8) | `missing file: <path>` |
| The pin symbols file does not decode with `PinSymbolsFile` or the interface elements file with `UiElementsFile`, or a PNG one of them names has no file: an `Image` layer's `href` (`data/pin-bitmap.<hash>.png`, `data/ui-bitmap.<hash>.png`) or a bitmap entry's `href` | `bad manifest: <path>`, `missing file: <path>` |
| A region manifest does not decode with `RegionManifest` | `bad manifest: <path>` |
| A file named in a region manifest's `files` has no file: features, interiors, quests | `missing file: <path>` |
| The interiors file does not decode with `InteriorIndex`, or a floor picture it names has no file | `bad manifest: <path>`, `missing file: <path>` |
| A tile inside a level's range, and not listed absent, has no file | `missing tile: <path>` |
| A file under a layer's tile folder is outside every level's range, or is listed absent | `stray tile: <path>` |
| A route page is missing: `index.html`, `about.html`, `<region>.html` | `missing page: <name>` |
| `_headers` is missing | `missing file: _headers` |
| A file is larger than `maxFileBytes` | `too large: <path> (<bytes> bytes)` |
| More files than `maxFiles` | `too many files: <count>, the limit is <maxFiles>` |
| A game archive, script, executable or save: extension `.bundle`, `.cache`, `.store`, `.w3strings`, `.sav`, `.redswf`, `.journal`, `.ws`, `.exe`, `.dll`, or any extension that starts with `.w2` | `game file: <path>` |
| The extractor's marker `data/.atlas-export` (`EXPORT_MARKER` of `tools/extract/run.ts`) | None: it is accepted. `vite build` copies it from `public/data`; it holds one fixed line and no game content, and it is deployed as it is |

A layer's tile folder is the part of its `urlTemplate` before `{z}`, resolved against the manifest's folder. The tile of `z`, `x`, `y` is `tilePath(urlTemplate, z, x, y)`, resolved the same way, and it must have a file exactly when `isListedTile(layer, z, x, y)`: the layer has level `z`, the cell is inside its `minX` to `maxX` and `minY` to `maxY`, and it is not in `absent` (Plan 03). Import both from `src/map/tile-path.ts`; do not write a second copy. That module imports nothing from `ol`, and the `.oxlintrc.json` override keeps it so, which is why Node can load it from `tools/`. An `Unavailable` layer has no tiles to check.

`public/_headers`, exactly:

```
/data/*
  Cache-Control: public, max-age=31536000, immutable
/assets/*
  Cache-Control: public, max-age=31536000, immutable
```

Node forms run on 2026-12-08 with Node 26.14.0: `parseArgs` as above returns `{ values: { deploy: true }, positionals: ["dist"] }`; `cpSync(from, to, { recursive: true })` copies a folder tree; `readdirSync(dir, { recursive: true })` returns paths with the platform's separator, backslashes on Windows, so replace them before comparing.

- [ ] **Step 1: Write the failing test `tests/tools/validate-dist.test.ts`**

```ts
import { cpSync, existsSync, mkdirSync, rmSync, truncateSync, writeFileSync } from "node:fs"
import { dirname, join } from "node:path"
import { Schema } from "effect"
import { beforeAll, expect, test } from "vitest"
import { AtlasEntry, RegionManifest } from "../../src/data/schema.ts"
import { isListedTile, tilePath } from "../../src/map/tile-path.ts"
import { EXPORT_MARKER, runExtract } from "../../tools/extract/run.ts"
import { writeRoutePages } from "../../tools/route-pages.ts"
import { HOSTING_LIMITS, checkWorkerConfig, checkWorkerName, validateDist } from "../../tools/validate-dist.ts"
import { emptyDir, filesOf, fixtureGame, readJson, tempDir } from "../extraction/helpers.ts"

let built: string
beforeAll(async () => {
  built = emptyDir()
  await runExtract({ gameRoot: fixtureGame(), out: built, detailRegions: ["fixture-land"] })
  writeFileSync(join(built, "index.html"), "<!doctype html>")
  writeFileSync(join(built, "_headers"), "/data/*\n  Cache-Control: public, max-age=31536000, immutable\n")
  writeRoutePages(built)
}, 120_000)

const goodDist = (): string => {
  const copy = join(tempDir("atlas-validate-copy-"), "dist")
  cpSync(built, copy, { recursive: true })
  return copy
}
const entryOf = (dist: string): AtlasEntry => Schema.decodeUnknownSync(AtlasEntry)(readJson(join(dist, "atlas.json")))
const manifestOf = (path: string): RegionManifest => Schema.decodeUnknownSync(RegionManifest)(readJson(path))
const manifestPathOf = (dist: string): string => join(dist, entryOf(dist).regions[0]!.manifest)
const firstTile = (dist: string): string => {
  const manifestPath = manifestPathOf(dist)
  const layer = manifestOf(manifestPath).layers.flatMap((candidate) => (candidate._tag === "Available" ? [candidate] : []))[0]!
  const level = layer.levels[0]!
  for (let x = level.minX; x <= level.maxX; x++) {
    for (let y = level.minY; y <= level.maxY; y++) {
      if (!isListedTile(layer, level.z, x, y)) continue
      return join(dirname(manifestPath), tilePath(layer.urlTemplate, level.z, x, y))
    }
  }
  throw new Error("the fixture has no tile")
}

test("the fixture build is clean and within the hosting limits", () => {
  expect(HOSTING_LIMITS).toEqual({ maxFiles: 20000, maxFileBytes: 26214400 })
  const dist = goodDist()
  expect(existsSync(join(dist, "data", EXPORT_MARKER))).toBe(true)
  expect(validateDist(dist)).toEqual([])
})

test("a missing data file, tile, page and headers file are each reported", () => {
  const dist = goodDist()
  const manifestPath = manifestPathOf(dist)
  rmSync(firstTile(dist))
  rmSync(join(dist, entryOf(dist).coverage))
  rmSync(join(dirname(manifestPath), manifestOf(manifestPath).files.quests!))
  rmSync(join(dist, "about.html"))
  rmSync(join(dist, "fixture-land.html"))
  rmSync(join(dist, "_headers"))
  const problems = validateDist(dist)
  expect(problems.filter((problem) => problem.startsWith("missing tile: data/regions/fixture-land/tiles/"))).toHaveLength(1)
  expect(problems.filter((problem) => /^missing file: data\/coverage\.[0-9a-f]{16}\.json$/.test(problem))).toHaveLength(1)
  expect(problems.filter((problem) => /^missing file: data\/regions\/fixture-land\/quests\.[0-9a-f]{16}\.json$/.test(problem))).toHaveLength(1)
  expect(problems).toContain("missing page: about.html")
  expect(problems).toContain("missing page: fixture-land.html")
  expect(problems).toContain("missing file: _headers")
  expect(problems).toHaveLength(6)
  expect([...problems].sort()).toEqual(problems)
})

test("a missing pin bitmap and a missing interface elements file are each reported", () => {
  const dist = goodDist()
  const elements = entryOf(dist).uiElements!
  const bitmap = filesOf(join(dist, "data")).find((name) => name.startsWith("pin-bitmap."))!
  rmSync(join(dist, "data", bitmap))
  rmSync(join(dist, elements))
  expect(validateDist(dist)).toEqual([`missing file: data/${bitmap}`, `missing file: ${elements}`].toSorted())
})

test("a tile outside every level's range is a stray", () => {
  const dist = goodDist()
  const stray = join(dirname(dirname(dirname(firstTile(dist)))), "9", "0", "0.webp")
  mkdirSync(dirname(stray), { recursive: true })
  writeFileSync(stray, "x")
  const problems = validateDist(dist)
  expect(problems).toHaveLength(1)
  expect(problems[0]).toMatch(/^stray tile: data\/regions\/fixture-land\/tiles\/[a-z]+-[0-9a-f]{16}\/9\/0\/0\.webp$/)
})

test("game files, oversized files and too many files are reported", () => {
  const dist = goodDist()
  writeFileSync(join(dist, "data", "startup.bundle"), "x")
  writeFileSync(join(dist, "data", "pins.w2em"), "x")
  writeFileSync(join(dist, "data", "AutoSave_1.sav"), "x")
  writeFileSync(join(dist, "big.bin"), "")
  truncateSync(join(dist, "big.bin"), 30_000_000)
  const problems = validateDist(dist)
  expect(problems.filter((problem) => problem.startsWith("game file:"))).toEqual([
    "game file: data/AutoSave_1.sav",
    "game file: data/pins.w2em",
    "game file: data/startup.bundle",
  ])
  expect(problems).toContain("too large: big.bin (30000000 bytes)")
  expect(problems).toHaveLength(4)
  expect(validateDist(dist, { maxFiles: 5, maxFileBytes: 26214400 }).filter((problem) => /^too many files: \d+, the limit is 5$/.test(problem))).toHaveLength(1)
})

test("a broken atlas.json is one problem and ends the check", () => {
  const dist = goodDist()
  writeFileSync(join(dist, "atlas.json"), "{")
  const problems = validateDist(dist)
  expect(problems).toHaveLength(1)
  expect(problems[0]).toMatch(/^atlas\.json: /)
})

test("the worker name may not contain the game's or the company's name", () => {
  expect(checkWorkerName("continent-atlas")).toBeUndefined()
  for (const name of ["witcher-atlas", "TheWitcher3", "cdpr-map", "cd-projekt-atlas", "cdprojektred", "gwent-map", "wiedzmin", "Atlas Map", "atlas_map", ""]) {
    expect(checkWorkerName(name), name).toMatch(/^worker name: /)
  }
})

test("the worker name is one DNS label: no leading or trailing dash, at most 63 characters", () => {
  expect(checkWorkerName("-continent-atlas")).toMatch(/^worker name: /)
  expect(checkWorkerName("continent-atlas-")).toMatch(/^worker name: /)
  expect(checkWorkerName("a".repeat(64))).toMatch(/^worker name: /)
  expect(checkWorkerName("a".repeat(63))).toBeUndefined()
})

test("a deployment needs a configuration that states an allowed name", () => {
  const dir = tempDir("atlas-worker-")
  const config = (value: unknown): string => {
    const file = join(dir, "wrangler.json")
    writeFileSync(file, typeof value === "string" ? value : JSON.stringify(value))
    return file
  }
  expect(checkWorkerConfig(config({ name: "continent-atlas", compatibility_date: "2026-12-07", assets: { directory: "./dist" } }))).toBeUndefined()
  expect(checkWorkerConfig(config({ compatibility_date: "2026-12-07", assets: { directory: "./dist" } }))).toMatch(/^worker name: /)
  expect(checkWorkerConfig(config({ name: 7 }))).toMatch(/^worker name: /)
  expect(checkWorkerConfig(config({ name: "witcher-3-atlas" }))).toMatch(/^worker name: /)
  expect(checkWorkerConfig(config("{ // a comment\n }"))).toMatch(/^worker name: /)
  expect(checkWorkerConfig(join(dir, "absent.json"))).toMatch(/^worker name: /)
})
```

`truncateSync` grows the empty file to 30,000,000 bytes without writing them; the size is above the 26,214,400-byte limit.

- [ ] **Step 2: Run the test to verify it fails**

Run: `pnpm test tests/tools/validate-dist.test.ts`
Expected: FAIL, cannot find `../../tools/validate-dist.ts`.

- [ ] **Step 3: Write `tools/validate-dist.ts` and `public/_headers`**

Walk the directory once and keep each file's relative path, with forward slashes, and its size. Every check works on that list; no check reads a tile or a PNG. Decode the five JSON kinds with their schemas (the entry, the region manifests, the interiors, the pin symbols and the interface elements), so a field renamed in a later plan fails here and not on the host. For the floor pictures, resolve each picture path the way the app's interior dialog does (Plan 04).

- [ ] **Step 4: Run the checks**

Run: `pnpm test tests/tools/validate-dist.test.ts && pnpm run typecheck && pnpm run lint && pnpm run format:check`
Expected: 9 tests pass; the other commands exit 0.

Run: `pnpm run data:fixtures && pnpm run build && node tools/validate-dist.ts`
Expected: nothing is printed and the exit code is 0. `dist/_headers` exists, copied from `public/`.

- [ ] **Step 5: Measure the entry chunk by package and settle its size**

Plan 03's build wrote an entry chunk of 517 kB (169 kB gzip), above Vite's warning limit: `build.chunkSizeWarningLimit` defaults to 500 kB (`node_modules/vite/dist/node/index.d.ts`, line 3007, Vite 8.4.1). The chunk holds React, TanStack Router, Effect and i18next; OpenLayers is in the lazy region chunk. Plans 04 and 05 add to it. Measure before deciding; do not guess which package is large.

The tool is `rollup-plugin-visualizer` 7.3.0: MIT, published on 2026-11-24, a peer dependency on `rolldown` 1.x (Vite 8.4.1 bundles rolldown 1.3.4) and Node 22 or later. Read on 2026-12-08 in the published package's README, not run in this repository: the Vite and TypeScript form (line 124), the `list` template, "a YAML file with report data" (line 221), and the options `template` (line 236), `gzipSize` (line 237) and `filename`. The README writes `visualizer() as PluginOption`; this project allows no `as`, so if the type check refuses the plugin without it, report that to the controller instead of adding the assertion.

Run: `pnpm add -D --save-exact rollup-plugin-visualizer@7.3.0`
Expected: exits 0. The version is older than pnpm's `minimumReleaseAge` of 1,440 minutes.

In `vite.config.ts`, add the plugin only when the report is asked for, so a normal build is unchanged:

```ts
import { visualizer } from "rollup-plugin-visualizer"
// in plugins, after the others:
...(process.env["ATLAS_BUNDLE_REPORT"] === "1" ? [visualizer({ filename: "reference/bundle/stats.yml", template: "list", gzipSize: true })] : []),
```

Run: `ATLAS_BUNDLE_REPORT=1 pnpm run build` (in PowerShell, `$env:ATLAS_BUNDLE_REPORT = "1"; pnpm run build`)
Expected: exits 0 and writes `reference/bundle/stats.yml`; `reference/` is git-ignored. From it, add up the rendered and gzip sizes of the entry chunk's modules by package, the folder after the last `node_modules/` with its scope, and the app's own `src/` as one more row.

Then decide by the numbers:

- **Split**, when the size is made of packages that every page needs and each of them is below 500 kB on its own. Add `build.rolldownOptions.output.codeSplitting.groups` to `vite.config.ts`, one group per package or family, each with a `name` and a `test` that names only that package's folder, for example `{ name: "react", test: /node_modules[\\/](react|react-dom|scheduler)[\\/]/ }`. In rolldown 1.3.4, `codeSplitting` replaces the deprecated `advancedChunks`; the group type with `name` and `test` is `CodeSplittingGroup` in rolldown's `dist/shared/define-config-*.d.mts`. No group may match `ol` or a package that only a lazy page imports: a shared chunk that held `ol` would load with the entry. Splitting does not shrink the first download; it keeps each file under the limit and lets a deployment that changes only the app's code keep the vendor files cached.
- **Raise the limit**, when one package alone is above 500 kB or the size is the app's own code. Set `build.chunkSizeWarningLimit` to the measured entry size rounded up to the next 50 kB, with a comment on the line before it that gives the date, the measured size and the packages that make it up.

Run: `pnpm run build`
Expected: exits 0 with no chunk-size warning. Run the report build once more and check in `reference/bundle/stats.yml` that every module under `node_modules/ol/` is in the region chunk and none is in the entry chunk or a chunk it imports.

Run: `pnpm run data:fixtures && pnpm run build && node tools/validate-dist.ts && pnpm run test:e2e`
Expected: nothing is printed by the validator, and every end-to-end test passes.

In `docs/stack.md`, section "Vite and TanStack Router", add the per-package table, the decision and its reason, and the tool and version.

- [ ] **Step 6: Commit**

Run: `pnpm check`
Expected: exits 0.

```bash
git add tools/validate-dist.ts tests/tools/validate-dist.test.ts public/_headers vite.config.ts package.json pnpm-lock.yaml docs/stack.md
git commit -m "build: validate the build against the manifests and the hosting limits, and settle the entry chunk size"
```

---

### Task 9: Deployment configuration and the deployed-origin checks

**Files:**
- Create: `wrangler.json`, `docs/release.md`
- Modify: `package.json`, `pnpm-lock.yaml`, `e2e/smoke.spec.ts`, `.gitignore`, `docs/stack.md`; `pnpm-workspace.yaml` only if Step 1 changes it

**Interfaces:**
- Consumes: the `build` script from Task 7; `tools/validate-dist.ts` from Task 8; the `ATLAS_BASE_URL` convention of Plan 01's `playwright.config.ts`, under which Playwright starts no preview server and uses that origin.
- Produces: `wrangler.json` without a name; the `deploy` script; three tests that run only against a deployed origin; `docs/release.md`.

Wrangler forms run on 2026-12-08 with `wrangler` 4.171.1 in a scratch folder: a `wrangler.json` holding only `compatibility_date` and `assets.directory` is found and read; `wrangler deploy --dry-run --name atlas-dry-run` reads the assets directory, prints `--dry-run: exiting now.` and exits 0 without a login; the same command without `--name` prints `Using the project name "<folder>" as the Worker name`.

- [ ] **Step 1: Install Wrangler and write the configuration**

Run: `pnpm add -D wrangler@4.171.1`
Expected: exits 0, and `package.json` lists `"wrangler": "4.171.1"` under `devDependencies`.

- If pnpm refuses the version as younger than a day, add exactly `wrangler@4.171.1` to `minimumReleaseAgeExclude` in `pnpm-workspace.yaml`, stage that file with the commit, and say so in the report.
- Wrangler 4.171.1 depends on `workerd` and `esbuild`, which have install scripts (read in the published package's `package.json`). If the install stops with `ERR_PNPM_IGNORED_BUILDS`, read what the named script does, add `<name>: { build: true }` under `permissions` in `pnpm-workspace.yaml` only if the package cannot work without it (otherwise `build: false`), record the reason in `docs/stack.md` under Package manager, and stage both files.
- If pnpm reports `Packages awaiting approval: <pkg> skills`, the install has not failed; name the package in the report and leave the decision to the controller.

`wrangler.json`, exactly. It has no `name`: the owner adds it in Step 6, and until then `pnpm run deploy` stops at the validator.

```json
{
  "compatibility_date": "2026-12-07",
  "assets": { "directory": "./dist" }
}
```

Do not add `not_found_handling`, `main` or a `_redirects` file: a path that matches no file must stay a 404. Keep the file plain JSON, without comments, because `checkWorkerConfig` reads it with `JSON.parse`. Add `.wrangler/` to `.gitignore`.

Add the script to `package.json`:

```json
{
  "deploy": "pnpm run build && node tools/validate-dist.ts --deploy && wrangler deploy"
}
```

- [ ] **Step 2: Prove the three commands on the fixture build without deploying**

Run: `pnpm run data:fixtures && pnpm run build && node tools/validate-dist.ts`
Expected: nothing is printed; exit code 0.

Run: `node tools/validate-dist.ts --deploy`
Expected: one line that starts with `worker name:`; exit code 1. This is the check that keeps `pnpm run deploy` from publishing under the folder's name.

Run: `WRANGLER_SEND_METRICS=false pnpm exec wrangler deploy --dry-run --name atlas-dry-run` (in PowerShell, `$env:WRANGLER_SEND_METRICS = "false"` first)
Expected: `Read <n> files from the assets directory`, then `--dry-run: exiting now.`; exit code 0. Nothing is uploaded and no login is asked for. Do not run `wrangler deploy` without `--dry-run`, and do not run `pnpm run deploy`.

`WRANGLER_SEND_METRICS=false` turns off Wrangler's usage metrics for this run. Checked on 2026-12-08 in the published `wrangler` 4.171.1 package (`wrangler-dist/cli.js`, read from the npm registry tarball, not run): the variable is read by `getBooleanEnvironmentVariableFactory({ variableName: "WRANGLER_SEND_METRICS" })`, which accepts `true` or `false` in any letter case and throws a `UserError` for any other value; `getMetricsConfig` returns it before the `send_metrics` setting of the configuration and before the permission cached on the machine; and `DO_NOT_TRACK=1` (or `true`) takes precedence and also turns metrics off. Without either variable and without a cached answer, Wrangler treats metrics as allowed and writes that permission to its global metrics file.

- [ ] **Step 3: Add the deployed-origin tests to `e2e/smoke.spec.ts`**

```ts
const Regions = Schema.Struct({ regions: Schema.Array(Schema.Struct({ id: Schema.String })) })
const Coverage = Schema.Struct({ coverage: Schema.String })

test.describe("deployed origin", () => {
  test.skip(process.env["ATLAS_BASE_URL"] === undefined, "runs only against a deployed origin")

  test("a region deep link with search params returns the app and keeps its params", async ({ page, request }) => {
    const body: unknown = await (await request.get("/atlas.json")).json()
    const entry = Schema.decodeUnknownSync(Regions)(body)
    const region = entry.regions.find((candidate) => candidate.id === "velen-novigrad")?.id ?? entry.regions[0]!.id
    const response = await page.goto(`/${region}?layer=outdoor&quest=5C8108FD-45D9966D-21960981-F9AFBBD2`)
    expect(response?.status()).toBe(200)
    await expect(page.getByRole("application")).toBeVisible()
    const url = new URL(page.url())
    expect(url.pathname).toBe(`/${region}`)
    expect(url.searchParams.get("layer")).toBe("outdoor")
    expect(url.searchParams.get("quest")).toBe("5C8108FD-45D9966D-21960981-F9AFBBD2")
  })

  test("a missing tile is a 404, not the app", async ({ request }) => {
    const response = await request.get("/data/regions/none/tiles/outdoor-0000000000000000/0/0/0.webp")
    expect(response.status()).toBe(404)
    expect(response.headers()["content-type"] ?? "").not.toContain("text/html")
  })

  test("data files are served as immutable and the entry file is not", async ({ request }) => {
    const atlas = await request.get("/atlas.json")
    expect(atlas.status()).toBe(200)
    expect(atlas.headers()["cache-control"] ?? "").not.toContain("immutable")
    const body: unknown = await atlas.json()
    const entry = Schema.decodeUnknownSync(Coverage)(body)
    const response = await request.get(`/${entry.coverage}`)
    expect(response.status()).toBe(200)
    expect(response.headers()["cache-control"]).toBe("public, max-age=31536000, immutable")
  })
})
```

Add `import { Schema } from "effect"` to the file's imports. The two response bodies are typed `unknown` and decoded, so no `as` is needed and nothing is `any`.

The deep link carries no camera: the map rewrites `x`, `y` and `res` after it settles, so only `layer` and `quest`, which nothing rewrites, are compared. The quest ID is a valid `QuestId` whether or not the deployed region has that quest; the panel says so and the param stays.

Run: `pnpm run test:e2e`
Expected: the three new tests are reported as skipped with the real spec's 2; the other 8 pass.

- [ ] **Step 4: Write `docs/release.md`**

Sections, each a short numbered list or a table:

1. **Before the first public deployment.** The distribution question in `docs/distribution.md` is open. Until the owner has an answer, the address is not shared publicly.
2. **The Worker name.** It is the `name` in `wrangler.json` and becomes part of the address, `<name>.<account>.workers.dev`. It may hold only `a–z`, `0–9` and `-`, may not start or end with `-`, may be at most 63 characters long, and may not contain the game's or the company's name; `node tools/validate-dist.ts --deploy` checks all of these. Without a name Wrangler would use the folder's name, which is why the validator refuses a configuration that has none.
3. **Deploy.** `pnpm exec wrangler login` once; `pnpm run extract --game-root "<game root>"`; `pnpm run deploy`. Only the owner runs this. CI and agents never deploy. Option: to keep Wrangler from sending usage metrics, set `WRANGLER_SEND_METRICS=false` before `pnpm exec wrangler login` and `pnpm run deploy` (in PowerShell, `$env:WRANGLER_SEND_METRICS = "false"`); Wrangler 4.171.1 reads this variable before its configuration and its cached permission, and `DO_NOT_TRACK=1` does the same.
4. **Check.** `ATLAS_BASE_URL=https://<origin> pnpm run test:e2e` (in PowerShell, `$env:ATLAS_BASE_URL = "https://<origin>"` first), and what each of the three deployed-origin tests proves. The fixture journey of `e2e/quest-journey.spec.ts` fails against a real-data origin by design; run `pnpm exec playwright test e2e/smoke.spec.ts --grep "deployed origin"` to run only the three origin checks, and `ATLAS_REAL_DATA=1 pnpm exec playwright test e2e/quest-journey.real.spec.ts` for the journey.
5. **Deployments.** A table with date, game build, origin and the commit deployed. Empty until the first deployment. Roadmap Task 7 uses this origin for its by-hand folder check.
6. **If a check fails.** A deep link that loses its params, or a tile path that returns the app, means a hosting fact in the stack decisions was wrong for this case: stop, record what the origin returned, and correct `docs/stack.md` before changing the configuration.

- [ ] **Step 5: Record the Wrangler facts and commit**

In `docs/stack.md`, section Hosting, replace the line about `wrangler deploy --dry-run` with: `wrangler` 4.171.1 is a dev dependency; the configuration is `wrangler.json`, plain JSON, so the build validator can read it; a configuration without `name` deploys under the project folder's name, so the validator refuses it; `wrangler deploy --dry-run --name <name>` passed on the fixture build's `dist/` without a login; `WRANGLER_SEND_METRICS=false` turns off its usage metrics (read in the 4.171.1 package).

Run: `pnpm test && pnpm run typecheck && pnpm run lint && pnpm run format:check && pnpm run i18n:check && pnpm run test:e2e`
Expected: all pass.

```bash
git add wrangler.json docs/release.md docs/stack.md package.json pnpm-lock.yaml e2e/smoke.spec.ts .gitignore   # and pnpm-workspace.yaml if Step 1 changed it
git commit -m "build: add the deployment configuration and deployed-origin checks"
```

- [ ] **Step 6: Owner step: choose the Worker name**

The owner picks the name and adds `"name": "<name>"` to `wrangler.json`. `node tools/validate-dist.ts --deploy` must then print nothing. An agent does not choose the name and does not commit one on the owner's behalf. Nothing in this plan waits for this step.

- [ ] **Step 7: Owner step: deploy the Velen slice**

With the real-data build and the name set: `pnpm run deploy`, then the checks in `docs/release.md`. All three deployed-origin tests must pass. The owner fills in the Deployments table. The stack decisions list three hosting facts as not verified: `/name` served from `name.html` on a real deployment, a query string surviving that, and whether `_headers` counts toward the file limit. Record what the deployment showed for each in `docs/stack.md`. The address is not shared publicly until the distribution question is answered.

---

## Out of scope

- Regions other than Velen and Novigrad, cross-region objectives, and joins through entity templates, components and encounters: roadmap Task 5.
- Which story phase's cached position applies to a spawned character, and what enables a pin that starts disabled: not derived by the research.
- Branches read from the quest graph. Only the journal's `mutuallyExclusive` flag is used.
- Quest descriptions, rewards and journal groups.
- Translations of quest text: roadmap Task 6.
- Quest state from a save: roadmap Task 7.
- The `/all` and `/coverage` routes and their route pages: roadmap Task 5.
- Automatic deployment from CI.
