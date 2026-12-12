# Performance harness

`pnpm run perf` measures a built atlas in Chromium the same way on every run, so that a change can be compared against a baseline. It needs no new dependencies: it drives Playwright's Chromium through the Chrome DevTools Protocol and reads the browser's Performance API.

## Running it

On the fixture:

```sh
pnpm run data:fixtures
ATLAS_SOURCEMAP=1 pnpm run build
pnpm run perf -- --out .superpowers/perf/fixture
```

On the scaled fixture, which has the size of a real extraction (see below):

```sh
pnpm run data:fixtures:real-scale
ATLAS_SOURCEMAP=1 pnpm run build
pnpm run perf -- --out .superpowers/perf/scaled --profile start-region-1440-cold,map-pan-mid-all
```

On real data, extract the game into `public/` (`pnpm run extract -- --game-root <folder>`), build, and run the same command with an owner's save: `--save <file.sav>`. Reports of real data stay out of the repository and are never sent to an outside service; `.superpowers/` is not committed.

The run writes `report.json` and `report.md` into `--out`, and with `--profile` a `profiles/<scenario>.cpuprofile` for each profiled scenario, which Chrome DevTools opens.

| Option | Default | Meaning |
| --- | --- | --- |
| `--out <folder>` | required | Where the reports go. |
| `--dist <folder>` | `dist` | The build to serve. |
| `--runs <n>` | `3` | Start, map and list scenarios report the median of `n` runs. |
| `--only <regexp>` | all | Runs only the scenarios whose name matches. |
| `--profile <a,b>` | none | Records a CPU profile and a trace of these scenarios: hotspots by self time, mapped to `src/` files and functions; main-thread time by category; the cold-start network critical path. |
| `--save <file>` | `.fixture-game/saves/fixture-68.sav` | A save to import; repeat for several. |
| `--query <text>` | `silver` | The search query typed one key at a time. |
| `--use-seconds <n>` | `120` | How long the memory scenario uses the atlas. |
| `--server static\|preview` | `static` | See below. |
| `--gpu on\|off` | `on` | See below. |
| `--port <n>` | `4391` | The local server's port. |

## What it measures

Every scenario runs with the CPU slowed 4× and the network shaped to "Fast 4G" (165 ms latency, 9 Mbit/s down, 1.5 Mbit/s up, each at 90 %), except the memory scenario, which runs unthrottled. Each scenario has a stable name, so reports can be compared line by line.

- **Start** (`start-{home,region,bestiary,item}-{1440,390}-{cold,warm}`): the home page, the largest region, a bestiary entry and an item page, at 1440×900 and at 390×844 as a phone; cold in a new browser context, warm reloaded in the same one. TTFB, FCP, LCP, CLS, total blocking time, long tasks, JavaScript bytes and execution time, bytes and requests by type, heap and DOM size, and the atlas's own milestones.
- **Map** (`map-{pan,pinch,wheel,flyto}-{low,mid,high}-{default,all}`): pan, pinch, wheel bursts and a fly-to from search, at a low, a middle and a high zoom, with the default filters and with every filter on. Frame times (p50, p95, p99, longest, dropped frames), long tasks and long-animation-frame blocking time.
- **Interactions**: each left-panel tab, a pin card, the search typed one key at a time, a quest, a bestiary entry and its full entry, an item's places, each floor of the interior with the most levels, switching region and switching language. INP and the time until the page shows the change.
- **Lists** (`scroll-{items,bestiary,quests,gwent}`): scrolling each list to its end; frame times.
- **Saves** (`save-load-N`): importing each save; decode, join index and join times, and the time until the atlas shows it synced.
- **Memory**: the heap after loading and after `--use-seconds` of scripted use, DOM nodes, listeners and detached nodes.

The atlas marks its milestones with `performance.mark` (`src/lib/milestones.ts`, `src/map/milestones.ts`): `atlas:first-tile` when the first map tile is drawn, `atlas:map-complete` when the map has drawn every tile in view, `atlas:pins-drawn` when the first pins are drawn, and `atlas:panel-interactive` when the left panel's filters are mounted. A save import measures `atlas:save-decode`, `atlas:save-join-index`, `atlas:save-join-wait` and `atlas:save-join`.

## Choices

- **Server.** `vite preview` sends `Cache-Control: no-cache` and compresses nothing, so its warm starts and transfer sizes are not production's. The default `static` server serves `dist` as Cloudflare does: it applies `_headers` (immutable `/data/*` and `/assets/*`), sends Brotli (quality 5) where the browser accepts it, resolves `.html` paths, answers 404 with `404.html`, and serves the app's `index.html` for `/items/*`, which the Worker does in production. `--server preview` uses `vite preview` instead.
- **GPU.** Headless Chromium draws the map's canvas in software (SwiftShader), which makes map frames several times slower than in a browser with a GPU. The harness turns the GPU on (`--enable-gpu --ignore-gpu-blocklist`, ANGLE on D3D11 on Windows and Metal on macOS) and writes the renderer into the report; `--gpu off` measures the software path.
- **Source maps.** Hotspots name `src/` files and functions only when the build has source maps; `ATLAS_SOURCEMAP=1` turns them on for the client build. Without it hotspots name bundle chunks.

## Contention

Wall-clock times mean little when other work runs on the same machine. Every scenario also records work counts from the page's own counters (`Performance.getMetrics`): `workTaskMs`, `workScriptMs`, `workLayoutMs` and `workStyleMs`, the main thread's task, script, layout and style time, and `layouts` and `styleRecalcs`, how many layouts and style recalculations ran. Counts, bytes and requests do not change with load; the times change less than frame and paint times. Each scenario also records `machineCpuPct`, how busy the whole machine was meanwhile, the measured browser included, and the report marks a scenario run above 40 % as contended. Compare times only between runs on a quiet machine; compare work counts, bytes and requests always.

## The scaled fixture

`pnpm run data:fixtures:real-scale` builds and extracts the fixture, then runs `node tools/fixtures/scale.ts --scale real --data public`. The scaler grows the extracted fixture to the size of a real extraction: the target counts and byte sizes in `tools/fixtures/scale-profile.ts` are the two largest real regions' and the global files'. It makes a second region from the first, clones the fixture's own entries with new IDs and positions spread over regions of the real size, gives them generated names and texts in both languages, and generates tile pyramids, floor pictures, item icons, bestiary and Gwent pictures as noise of the real sizes. Nothing in it comes from the game. Every file it writes is decoded with the app's schemas before it is kept, and the same seed gives the same files.

`pnpm run perf:shape -- --data public --out <file>` writes the shape of an extraction: each JSON file's bytes, array lengths and map sizes by path, media counts and bytes by folder, and tiles per zoom level, with regions named R1, R2… by size and with no names or text. Comparing the shape of a real extraction with the scaled fixture's shows where they differ.

Against a real extraction of game build 5.0.0.1145604, the scaled fixture's files are within a factor of two of the real ones' sizes, most within 0.5× to 1.3×: the regions' container floors, herbs, containers, monsters, features and tiles, the loot, search, item catalogue and string files. It has fewer pin symbols and interface pictures, fewer interior plan pictures and shorter item tooltips than a real extraction, and only two regions of the real eight.
