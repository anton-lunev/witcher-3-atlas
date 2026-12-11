# Performance Survey (2026-12-11)

Performance audit and safe optimizations for **The Witcher 3 Atlas**, starting from `main` (`27b1c0b`) on the fixture dataset (`/fixture-land`).

## Methodology

- **Build & server**: `pnpm run data:fixtures`, `pnpm build` (Vite 8.4.1 / Rolldown production build), served locally via `vite preview --port 4390 --strictPort`.
- **Harness**: Playwright Chromium (1280×800 desktop viewport, fresh browser context per run, 3-run medians) combining:
  - **Chrome CDP Tracing** (`devtools.timeline`, `v8.execute`, `blink.user_timing`, `loading`) for `EvaluateScript`, `v8.compile`, `FunctionCall`, `Layout`, `Paint`, and trace-level long tasks (`> 50 ms`).
  - **Performance API** (`paint`, `navigation`, `resource`, `longtask`) for FCP, first map tile transfer end, and transfer sizes by asset category.
  - **React DevTools fiber hook** (`__REACT_DEVTOOLS_GLOBAL_HOOK__.onCommitFiberRoot`) tracking exact React commit counts, newly rendered component instances per commit (filtering double-buffered fibers by `!prevFibers.has(node) && (node.flags & 1) !== 0`), and total mounted components.
- **Scale note**: `/fixture-land` is a compact synthetic region (8 items, 2 quests, 12–13 small JSON manifests). Wall-clock times on fixture data are small and have zero `> 50 ms` long tasks, so structural counts (transferred bytes, parsed JS chunks, JSON fetches, React commits, rendered components, DOM nodes, JS heap) and a synthetic 500-item / 1,500-table microbenchmark for `lootWays` provide the strongest signal for full-game scale.

---

## Baseline (`27b1c0b`)

### Bundle Sizes

At baseline, `dist/assets/` emitted **19 JS chunks** (`2,233.10 kB` raw / `742.70 kB` gzip) and **9 CSS files** (`494.32 kB` raw / `170.61 kB` gzip). Two chunks exceeded Vite's 500 kB chunk warning (`Region` and `SearchBox`).

| Chunk | Raw | Gzip | Notes |
| --- | ---: | ---: | --- |
| `Region-CvipV1Gq.js` | 709.03 kB | 228.50 kB | OpenLayers + Region route + save UI + item panels + mobile drawer |
| `SearchBox-FTxfCEKv.js` | 608.07 kB | 209.35 kB | Pulled into entry via `SearchBox` + `QUALITY` (`ItemList`) + MiniSearch |
| `index-BWeDUqyT.js` | 219.27 kB | 69.13 kB | React, TanStack Router, i18next, Effect runtime |
| `WorldViewLink-DOkRwLpn.js` | 188.30 kB | 62.91 kB | Shared UI / Effect Schema / RegionSwitcher helpers |
| `decoder.worker-N7TaZJ1e.js` | 187.25 kB | 61.22 kB | Save decoder Web Worker (only loaded on save import) |
| `WorldView-CFFBtDSt.js` | 65.79 kB | 23.34 kB | Pulled into entry via `Home` route + `RegionSwitcher` (`worldPlaces`) |
| `accessible-name-CqhFq7Ch.js` | 62.21 kB | 22.67 kB | UI SDK accessibility helpers (entry asset) |
| `agent-2Mu_GCfq.js` | 56.54 kB | 19.81 kB | UI SDK agent bridge |
| `ui-BGv7rDAA.js` | 45.67 kB | 12.74 kB | UI SDK primitives |
| `sheet-DtNauR5w.js` | 38.34 kB | 13.65 kB | `@ui-sdk/react/drawer` (loaded on desktop Region too) |
| `ui-DM3ajqPR.js` | 25.94 kB | 9.02 kB | UI SDK primitives |
| `Design-D-8i-6h2.js` | 19.30 kB | 6.46 kB | `/design` route (lazy) |
| `index-NIDwghDO.css` | 108.77 kB | 24.12 kB | Main stylesheet (entry) |
| CJK/Arabic font CSS (5 files) | 383.93 kB | 145.78 kB | Loaded only for non-Latin locales |

### First Load

| Route | Wall | FCP | First Tile | EvalScript | FunctionCall | Total Transfer | JS Transfer | JSON Files | DOM Nodes | Commits | JS Heap | Long Tasks (>50 ms) |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| `/` (Home) | 642.1 ms | 108 ms | — | 34.88 ms | 32.48 ms | 432.4 kB | 360.2 kB | 4 | 62 | 12 | 6.25 MB | 0 |
| `/fixture-land` (Region) | 875.4 ms | 188 ms | 221.4 ms | 48.85 ms | 164.31 ms | 769.9 kB | 668.1 kB | 13 | 520 | 26 | 19.86 MB | 0 |

Region eagerly fetched 13 JSON manifests on initial load, including `/data/world-view.json` (used only when opening `RegionSwitcher`), `/data/gwent.json`, and `/data/regions/fixture-land/herbs.json`.

### Interactive Actions (`/fixture-land`)

| Action | Commits | Rendered Components | Mounted Components | DOM Nodes | Script | Layout | Paint | Wall | Long Tasks |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| Toggle filter row | 3 | 388 | 445 | 520 | 18.86 ms | 5.32 ms | 0.70 ms | 99.16 ms | 0 |
| Hide / show all filters | 2 | 413 | 445 | 520 | 16.38 ms | 8.58 ms | 1.37 ms | 103.96 ms | 0 |
| Switch tab: Quest journal | 2 | 193 | 445 | 520 | 9.28 ms | 4.14 ms | 0.83 ms | 59.38 ms | 0 |
| Switch tab: Gwent cards | 2 | 193 | 445 | 520 | 7.55 ms | 4.34 ms | 0.69 ms | 66.63 ms | 0 |
| Switch tab: Items | 6 | 588 | 655 | 835 | 22.35 ms | 2.01 ms | 0.37 ms | 61.75 ms | 0 |
| Switch tab: Filters | 2 | 315 | 655 | 835 | 14.44 ms | 6.09 ms | 1.37 ms | 77.44 ms | 0 |
| Open Items and scroll | 2 | 315 | 655 | 835 | 9.80 ms | 20.13 ms | 1.86 ms | 232.51 ms | 0 |
| Type in search | 9 | 535 | 720 | 950 | 43.14 ms | 15.51 ms | 2.54 ms | 213.57 ms | 0 |
| Open card from search | 4 | 711 | 682 | 872 | 26.69 ms | 7.86 ms | 0.50 ms | 79.71 ms | 0 |
| Close card | 6 | 1,329 | 682 | 845 | 24.55 ms | 3.72 ms | 0.39 ms | 79.16 ms | 0 |

---

## Implemented Changes

Changes were implemented and verified one concern per commit, ranked by measured gain versus risk.

### 1. Split search index, routes, and shared entry helpers (`beb6f0b`)

**Problem**: `SearchBox` imported `QUALITY` from `ItemList.tsx` (pulling `GwentCardView`, `Popover`, and item helpers into the entry chunk) and eagerly imported `src/search/index.ts` (MiniSearch) before the user ever searched. `RegionSwitcher` imported `worldPlaces` from `WorldView.tsx`, pulling the world map component into the shared chunk. `Home` and `About` were statically imported in `router.tsx`. Inside `SearchBox`, every `ResultRow` / `ResultIcon` subscribed individually to `pinSymbolsAtom`, `usePixelRatio()`, and rebuilt symbol maps per row.

**Change**:
- Extracted `QUALITY` into `src/ui/item-quality.ts` and `worldPlaces` into `src/data/world-places.ts` (re-exported for backwards compatibility).
- Split pure types/constants/`labelOf` into `src/search/types.ts` and dynamically imported `../search/index.ts` on first search use in `src/ui/SearchBox.tsx`.
- Lifted `pinSymbolsAtom`, `usePixelRatio()`, and `symbolFilesById` out of per-row search result components.
- Lazy-loaded `Home` and `About` in `src/router.tsx`.

**Before → After (`baseline` → `step1`)**:
- `SearchBox` chunk: **608.07 kB → 78.69 kB** raw (**209.35 kB → 28.73 kB** gzip; eliminated the >500 kB warning on `SearchBox`).
- Home `/` `EvaluateScript`: **34.88 ms → 24.93 ms** (-29%), FCP **108 ms → 96 ms**, JS transfer **360.2 kB → 351.7 kB**.
- Region `/fixture-land` `EvaluateScript`: **48.85 ms → 42.17 ms** (-14%), FCP **188 ms → 152 ms**.
- `type-in-search`: rendered components **535 → 407** (-24%), script **43.14 ms → 32.45 ms** (-25%), wall **213.57 ms → 180.60 ms**.

### 2. Unmount inactive desktop left-panel tabs (`106050f`)

> Superseded the same day: hidden tabs now sit under a hidden React `<Activity>` with their scroll kept, and the region-scoped atoms are gone (`docs/ui.md` 9.2, Hidden tabs). The numbers below are the ones measured for this step.

**Problem**: Desktop `LeftPanel` passed `keepMounted` to every tab panel (`Filters`, `Quest journal`, `Gwent cards`, `Items`), keeping all four panels mounted in React and the DOM simultaneously. Once Items was opened, every card open/close, filter toggle, and search keystroke paid to reconcile hundreds of hidden fibers and DOM nodes.

**Change**:
- Removed `keepMounted` from desktop `LeftPanel` in `src/ui/MapPanels.tsx` and gated tab panel construction (`drawn`/`filterPanel`, `journal`, `checklist`, `browser`) in `src/routes/Region.tsx` on active tab visibility.
- Added region-scoped atoms (`questGroupsAtom`, `gwentClosedAtom`, mounted via `useAtomMount` in `RegionPage`) passed to `QuestPanel` and `GwentChecklist` so collapsed group state survives tab switches and panel close without keeping hidden tabs mounted or re-rendering `RegionPage`.

**Before → After (`step1` → `step2`)**:
- Initial Region DOM: **528 → 374** (-29%); post-Items DOM (on Filters tab): **843 → 374** (-56%).
- Mounted components: **445 → 301** (initial), **655 → 302** (post-Items, -54%).
- Rendered components: `toggle-filter-row` **388 → 274** (-29%), `switch-tab-quests` **193 → 88** (-54%), `switch-tab-gwent` **193 → 112** (-42%), `open-card-from-search` **708 → 350** (-51%), `close-card` **1,325 → 609** (-54%).
- Region load: FCP **152 ms → 136 ms**, `FunctionCall` **163.81 ms → 130.78 ms**, JS heap **15.91 MB → 14.74 MB**.
- Note: switching to an unmounted tab now pays a small one-time mount cost on switch (e.g., `switch-tab-quests` script 8.67 ms → 18.66 ms) in exchange for permanently smaller DOM/fiber trees on every subsequent map/card/filter interaction.

### 3. Lazy-load save UI, item panels, and mobile drawer on Region (`648dc0b`, `60511eb`, `0516791`, `4f883a9`)

**Problem**: `Region` eagerly bundled the save-management UI (`SaveSection`, `CharacterPanel`, `ForgetSaveProgress`, `folder.ts`, `decoder-client.ts`), item panels (`ItemBrowser`, `ItemSourcesPanel`, `ItemSetPanel`, `SetItemsNote`, `MerchantDetails`, `ContainerContents`), and the mobile drawer (`@ui-sdk/react/drawer`, `38.34 kB`) even on desktop sessions with no save loaded and no item panel open.

**Change**:
- Consolidated item panels behind a single lazy barrel `src/items/lazy-panels.ts` (`63.06 kB` raw / `21.10 kB` gzip).
- Split lightweight `SaveStatusChip` into `src/saves/SaveStatusChip.tsx` (loads `SaveChip` only when a save source exists), kept lightweight manual progress controls + `.sav` dropzone synchronous in `src/ui/ProgressSettings.tsx` (preserving synchronous agent controls in `0516791`), and moved heavy save UI + `SaveImportWorker` behind `src/saves/lazy-save-ui.ts` (`68.20 kB` raw / `23.76 kB` gzip).
- Extracted the mobile drawer into `src/ui/PanelSheet.tsx` (`11.62 kB` + `sheet` `35.00 kB`), preloaded in parallel with `Region.tsx` in `src/router.tsx` only when `matchMedia("(width < 64rem)").matches` (`60511eb`) so phones mount synchronously while desktop never downloads the drawer chunk.

**Before → After (`step2` → `step3`, and `step6` steady state with `0516791`)**:
- `Region` chunk: **709.13 kB → 506.38 kB** raw (**228.38 kB → 160.42 kB** gzip; **515.60 kB / 163.49 kB** gzip after keeping manual `ProgressSettings` synchronous).
- Region initial JS transfer: **660.1 kB → 604.1 kB** (-56.0 kB gzip; **612.4 kB** steady state, **-55.7 kB** vs baseline).
- Region `EvaluateScript`: **36.96 ms → 32.88 ms** (**33.58 ms** steady state, **-31%** vs baseline).
- `switch-tab-items`: initial switch commits **6 → 2**, rendered components **370 → 31** (item browser chunk loads asynchronously on first open).

### 4. Defer `world-view.json` in `RegionSwitcher` and share pixel-ratio listener (`bba6aed`)

**Problem**: `RegionSwitcher` unconditionally read `worldViewAtom`, forcing every Region load to fetch and schema-decode `/data/world-view.json` even though the region menu is closed. In `src/ui/gameUi.tsx`, `usePixelRatio()` attached a separate `window.matchMedia` listener per mounted game-UI art component, and `symbolsByFile` rebuilt its lookup map on every render.

**Change**:
- Gated `worldViewAtom` in `src/ui/RegionSwitcher.tsx` behind `useOptionalDataAtom(opened, worldViewAtom)` so `world-view.json` loads only when the switcher menu opens.
- Replaced per-component `matchMedia` listeners in `src/ui/gameUi.tsx` with one shared module-level listener set and memoized `symbolsByFile` per `UiElementsFile`.

**Before → After (`step3` → `step4`)**:
- Region initial JSON fetches: **13 → 12** (`/data/world-view.*.json` removed from initial Region load).
- `matchMedia` listeners on Region mount: **O(N components) → 1** shared listener.

### 5. Narrow `RegionPage`, `FeatureLayer`, and `CatalogFilters` re-renders (`3837c24`)

**Problem**: Opening or closing a card triggered `RegionPage` to re-render the entire map subtree multiple times because `cardBox` and `trackerBox` ResizeObserver measurements, `mapFocused`, and mobile-only `shownCard` state lived on `RegionPage`. `CatalogFilters` subscribed to full `catalog` state (which changes on selection) instead of filter-only state. `FeatureLayer` subscribed to all `filtersAtom` changes instead of `hideFound === true`. `regionFeatureCounts` recomputed on every `RegionPage` render, and `openView`'s `useEffect` ran without a dependency array.

**Change**:
- Moved `mapFocused` out of `RegionPage` into `RegionMapShortcuts`.
- Moved `cardBox` and `trackerBox` into region-scoped atoms (`cardBoxAtom`, `trackerBoxAtom`), consumed only by dedicated `TrackerClearance` and `OverviewWithCard` child components.
- Exposed a selection-independent `filterState` slice from `src/data/useCatalog.ts` for `src/ui/CatalogFilters.tsx`.
- Memoized `regionFeatureCounts` per `features` array in `src/routes/Region.tsx`, narrowed `FeatureLayer` `filtersAtom` subscription to `(f) => f.hideFound === true`, guarded `shownCard` updates with `!desktop`, and added an explicit dependency array to `openView`.

**Before → After (`step4` → `step5`/`step6`)**:
- `open-card-from-search`: rendered components **350 → 282** (-19% incremental, **-60%** vs baseline 711).
- `close-card`: rendered components **609 → 357** (-41% incremental, **-73%** vs baseline 1,329).

### 6. Memoize item loot lookups, remove quadratic list copies, and skip map-mode catalog scan (`6c1b3c1`)

**Problem**:
- `lootWays()` in `src/items/loot-ways.ts` scanned all `loot.tables` (`loot.tables.filter(t => drawn.has(t))`) and rebuilt `new Map(loot.quests.map(...))` for every uncached item lookup — `O(|items| × (|tables| + |quests|))` when rendering an item list or character inventory.
- `regionTotals()` in `src/items/sources.ts` and `addedCategories` / `addedSets` in `src/items/catalog-browse.ts` recomputed on every call.
- `entriesOf` (`src/items/catalog-browse.ts`), `titles` (`src/quests/QuestPanel.tsx`), and `cardLabels` (`src/gwent/checklist.ts`) used `[...(map.get(k) ?? []), v]` inside loops (`O(k²)` copies per bucket).
- `ItemBrowser` computed `catalogRows(...)` even while in `"map"` mode, and its item `<ul>` rendered layout/paint eagerly for all rows.

**Change**:
- Memoized `tableOrder(loot)` and `questTitles(loot)` per `LootFile` in `src/items/loot-ways.ts`, sorting only each item's matched tables (`O(k log k)`).
- Memoized `regionTotals` (`src/items/sources.ts`) and `addedCategories`/`addedSets` (`src/items/catalog-browse.ts`).
- Replaced spread-copy bucket accumulation with `.push()` in `catalog-browse.ts`, `QuestPanel.tsx`, and `gwent/checklist.ts`.
- Skipped `catalogRows(...)` when `source === "map"` in `src/items/ItemBrowser.tsx`, hoisted empty array constants, and applied `[content-visibility:auto]` to the item `<ul>`.

**Before → After**:
- Synthetic microbenchmark (`lootWays` across 500 items, 1,500 loot tables, 300 quests): **13.77 ms → 2.30 ms** (**6.0× faster**, identical 1,125 quest results).
- `open-items-and-scroll` layout time (fixture): **20.13 ms (baseline) → 14.47 ms** (-28%).

### 7. Defer `herbs.json` on Region load (`useDeferredDataAtom` + `RegionManifest.hasHerbs`)

**Problem**: `useCatalog` fetched and Effect-Schema-decoded `herbs.json` on every region mount even though the Herbs section starts collapsed and no herbs are picked by default. At full-game Velen and Novigrad scale (31 kinds, 16,606 points) the file is 854 KB.

**Change**:
- Added optional `hasHerbs: true` to `RegionManifest` (`src/data/schema.ts`, `tools/extract/herbs.ts`, `tools/extract/run.ts`, checked by `tools/validate-dist.ts`), so `CatalogFilters` renders the Herbs section from the manifest with no layout jump.
- `useDeferredDataAtom` (`src/data/atlas-data.ts`) loads an atom at once when its `immediate` flag is true, and otherwise at the browser's next idle time once the map exists (`requestIdleCallback` with a 2 s timeout, a 200 ms timer where it is missing).
- Herbs load at once when the Herbs section is opened, `pickedHerbs` is not empty (restored from storage or the URL), a herb pin is selected (`isHerbId`), or an herb item source is shown (`herbsWanted`).

**Before → After** (`tests/routes/region-deferred-data.browser.test.tsx`, fixture app):
- JSON files requested before idle: **13 → 11** together with `gwent.json` (step 9); `herbs.json` is requested only on one of the triggers above or at idle.
- Taken off the first paint at full scale: one 854 KB request and **about 6 ms** of cold `JSON.parse` plus Schema decode (synthetic file, 5.4 to 6.8 ms in three cold runs).
- The Herbs section is in the first render. The test asserts it before `herbs.json` is requested, and that no request happens until the first idle callback is flushed.

### 8. Decode stays plain on the main thread (measured: no yielding, no worker)

**Question**: do the large manifests (`search.json`, `loot.json`, `containers.json`, `strings/<locale>.json`) cause long main-thread tasks when Search or Items opens, and would yielding between decode steps or a Web Worker help?

**Measured** (headless Chromium, synthetic full-game scale from `tests/data/synthetic-manifests.ts`):

| Manifest | Size | `JSON.parse` + Schema decode on the main thread |
| --- | ---: | ---: |
| `search.json` | 883 KB | 9.8 to 15.2 ms |
| `loot.json` | 1,629 KB | 14.1 to 19.4 ms |
| `herbs.json` | 854 KB | 5.4 to 6.8 ms |

Each manifest decodes in well under 50 ms, so no single decode is a long task.

**Yielding**: a first version yielded to the main thread (`scheduler.yield`, `scheduler.postTask`, `setTimeout`) before `JSON.parse`, before the Schema decode and after it, through a one-permit gate. It was measured against the plain decode in the real app on the synthetic dataset, one cold page per run, six runs per cell. The longest block is the longest gap between two turns of a message loop.

| Action | Decode | Time to usable data, median (range) | Longest block, median (range) | Runs with a task over 50 ms |
| --- | --- | ---: | ---: | ---: |
| Open Search (click, type, first result) | plain | 174 ms (134 to 241) | 38 ms (28 to 44) | 0 of 6 |
| | yielding | 149 ms (136 to 164) | 32 ms (29 to 36) | 0 of 6 |
| Open Items (tab until "4,900 items") | plain | 407 ms (394 to 430) | 90 ms (79 to 116) | 4 of 6 |
| | yielding | 411 ms (398 to 986) | 90 ms (80 to 164) | 3 of 6 |

Yielding did not shorten the longest block of Items (90 ms either way), and its few milliseconds on Search lie inside the spread of the plain runs. The longest block is the render and index work after the data arrives, not one decode, so a yield between decode steps does not break it. **The yielding code was removed and the decode is plain.** `tests/data/full-size-manifests.browser.test.ts` keeps both actions on the full-size dataset and, outside CI, asserts that the longest block stays under 300 ms.

A first, in-page run that measured the plain decode and then the yielding decode showed Items at 255 ms against 69 ms. That was the second page of a pair reusing what the data layer keeps from the first (the strings `Cache` in `AtlasData.layer`), not the yielding; runs in one page are not comparable, so each cell above is its own cold page.

**Web Worker**: not worth it, as the owner decided, and one measurement of its transfer cost shows why. A worker that only parses `loot.json` (1,629 KB) and posts the object back, with no Schema and no brands, took 10.3 to 10.7 ms cold and 7.0 to 12.4 ms warm per round trip. `structuredClone` of the parsed object, the send and receive halves together, took 10 to 19 ms, and the receive half runs on the main thread; on the main thread the whole parse and decode costs 14 to 19 ms. For `search.json` (883 KB) the worker took 2.7 to 4.3 ms warm, and parse plus clone on the main thread 5.5 to 7.6 ms, against 9.8 to 15.2 ms for parse plus decode. A worker would save a few milliseconds of parse, add the clone, the Schema decode that still has to run somewhere, a worker bundle and a lifecycle, and not touch the render work that makes up the longest block.

### 9. Defer `gwent.json` on Region load (`Feature.pairedMerchants` + `useDeferredDataAtom`)

**Problem**: `Region.tsx` read `gwentAtom` on every region load solely so `withoutPairedPlayers` could hide `GwentPlayer` pins paired with a merchant, even with the Gwent tab hidden.

**Change**:
- Added optional `pairedMerchants` (a `MerchantId` list) to `Feature` (`src/data/schema.ts`, `tools/extract/run.ts`, checked against `gwent.json` by `tools/validate-dist.ts`). `withoutPairedPlayers` and `mapSelection` (`src/gwent/pairing.ts`) read it, and fall back to `gwent.json` for a pin without it.
- `Region.tsx` loads `gwent.json` with `useDeferredDataAtom`: at once when the Gwent tab is visible (the tabs live in `<Activity>`, so the trigger is visibility and not mount), when a Gwent card source is shown, or when a Gwent player pin or a merchant is selected, which is when pairing needs the file. Otherwise at idle once the map exists. A card's tooltip (`CardTip`) keeps its own read.

**Before → After** (`tests/routes/region-deferred-data.browser.test.tsx`):
- JSON files requested before idle in the fixture app: **13 → 11** together with `herbs.json`. The survey's full-game count goes from 13 on load (baseline) to 10.
- The paired Gwent player pin is hidden in the first render from `features.json` and `merchants.json`; the test counts 10 pins before `gwent.json` is requested, not 11. The size of `gwent.json` on the real game is not measured here: this checkout holds fixture data only.

---

## Overall Summary (`27b1c0b` → `6c1b3c1`)

| Metric | Baseline (`27b1c0b`) | Final (`6c1b3c1`) | Change |
| --- | ---: | ---: | ---: |
| `Region` chunk (raw / gzip) | 709.03 kB / 228.50 kB | 515.60 kB / 163.49 kB | **-27.3% / -28.5%** |
| `SearchBox` chunk (raw / gzip) | 608.07 kB / 209.35 kB | 29.76 kB / 11.67 kB | **-95.1% / -94.4%** |
| Region total transfer | 769.9 kB | 712.4 kB | **-57.5 kB (-7.5%)** |
| Region JS transfer | 668.1 kB | 612.4 kB | **-55.7 kB (-8.3%)** |
| Region JSON files on load | 13 | 10 (before idle) | **-3 (`world-view`, `herbs`, `gwent`)** |
| Region FCP | 188 ms | 148 ms | **-40 ms (-21%)** |
| Region first map tile | 221.4 ms | 205.4 ms | **-16.0 ms (-7%)** |
| Region `EvaluateScript` | 48.85 ms | 33.58 ms | **-15.27 ms (-31%)** |
| Region `FunctionCall` | 164.31 ms | 143.66 ms | **-20.65 ms (-13%)** |
| Region initial DOM nodes | 520 | 394 | **-126 (-24%)** |
| Region post-Items DOM nodes | 835 | 397 | **-438 (-52%)** |
| Region JS heap | 19.86 MB | 15.89 MB | **-3.97 MB (-20%)** |
| Home `/` `EvaluateScript` | 34.88 ms | 23.91 ms | **-10.97 ms (-31%)** |
| `toggle-filter-row` rendered | 388 | 276 | **-29%** |
| `toggle-hide-show-all-filters` rendered | 413 | 296 | **-28%** |
| `switch-tab-quests` rendered | 193 | 89 | **-54%** |
| `switch-tab-gwent` rendered | 193 | 113 | **-41%** |
| `switch-tab-items` rendered (first open) | 588 (6 commits) | 32 (2 commits) | **-95%** |
| `type-in-search` rendered / script | 535 / 43.14 ms | 407 / 35.17 ms | **-24% / -18%** |
| `open-card-from-search` rendered | 711 | 282 | **-60%** |
| `close-card` rendered | 1,329 | 357 | **-73%** |
| `lootWays` (500 items / 1,500 tables) | 13.77 ms | 2.30 ms | **-83% (6.0×)** |
| Long tasks (`> 50 ms`) | 0 | 0 | unchanged |

---

## Findings Not Implemented

Ranked by estimated real-world gain (especially on full game extracts) against implementation risk.

### 1. Remaining `Region` chunk size (`515.60 kB` raw / `163.49 kB` gzip)
- **Where**: `src/routes/Region.tsx` and OpenLayers (`ol/*`, ~638 kB pre-minify rendered inside `Region`).
- **Why**: OpenLayers dominates the `Region` chunk; `QuestPanel` and `GwentChecklist` are relatively small (`~15 kB` combined). Splitting `QuestPanel` lazily risks timing races in `selectStart`'s `rAF → rAF` focus flow; splitting `ol` into a vendor chunk requires manual Rolldown `codeSplitting` configuration (which `docs/stack.md` deliberately avoids in favor of automatic splitting) and only improves cross-deploy cache hit rates rather than cold-load bytes.
- **Estimated gain**: Low on cold load (0 bytes saved on first Region load); medium for repeat deploys if `ol` is cached separately.
- **Risk**: Low-to-medium (manual chunking maintenance and cache-graph coupling).

### 2. JS list virtualization (`@tanstack/react-virtual`) for Items / Quests / Gwent
- **Where**: `src/items/ItemBrowser.tsx`, `src/quests/QuestPanel.tsx`, `src/gwent/GwentChecklist.tsx`.
- **Why**: `ItemBrowser` already caps rendered DOM via pagination (`ROWS_PER_PAGE = 100`) and now uses CSS `[content-visibility:auto]`. `docs/stack.md` explicitly notes that `@tanstack/react-virtual`'s `useVirtualizer` is incompatible with the React Compiler; virtualization also breaks browser Ctrl+F and UI SDK agent bridge row discovery.
- **Estimated gain**: Low for `ItemBrowser` (already paginated to 100 rows); medium for very large flat quest/Gwent lists if ungrouped.
- **Risk**: High (React Compiler incompatibility, agent test and Ctrl+F regressions).

### 3. Startup `i18nReady` → `applyLocale` waterfall in `src/main.tsx`
- **Where**: `src/main.tsx` awaits `i18nReady` and then `applyLocale(...)` before `createRoot`.
- **Why**: For non-English locales, `applyLocale` fetches `atlas.json` and then `strings/<locale>.json` + locale font CSS before mounting React.
- **Estimated gain**: Low-to-medium (~1 round-trip on non-English cold loads if `atlas.json` starts in parallel with `i18nReady`).
- **Risk**: Medium. Intentional gating prevents mixed-language FOUC (`docs/ui.md`) and changes boot sequencing across tests.

### 4. `placesOf` O(N²) nearest-signpost spacing in `src/data/card-title.ts`
- **Where**: `src/data/card-title.ts` computes median nearest-neighbor distance across all signposts via an `O(N²)` nested loop.
- **Why**: Cached in a `WeakMap` per `(features, strings, legend)`, so it runs at most once per region on first card open (~1–2 ms for ~150 signposts).
- **Estimated gain**: Negligible (< 2 ms once per region).
- **Risk**: Low.

### 5. Read-only observations in stay-out files (not edited)
Per lane boundaries, none of `src/map/wheel-zoom.ts`, `src/map/motion.ts`, `src/map/place-labels.ts`, `src/map/zoom-frozen-layer.ts`, `src/map/features.ts`, `src/map/symbols.ts`, or `src/quests/objective-layer.ts` were modified. One minor memory observation noted during read-only inspection:
- `src/map/place-labels.ts:95`: module-level `nameKeyCache = new Map<string, string>()` grows without eviction across region visits and locale switches. Estimated gain from bounding or scoping it per region/locale is very small (a few hundred kB over long multi-locale sessions); risk is low.
