# Performance harness

Build once per revision, then measure the build in Playwright Chromium. The standard fixture is enough for a smoke test.

```sh
pnpm run data:fixtures
pnpm run build
pnpm run perf -- --out .superpowers/perf/fixture --runs 1 --only '^(start-region-1440-.*|map-pan-mid-all|monster-dialog|item-view|search-typing|scroll-items|save-load-1)$'
```

For larger lists and two regions, use `pnpm run data:fixtures:real-scale` before building. The scaler grows the extracted fixture in place using seeded text, positions and generated art. It checks generated JSON against the app schemas. The targets in `tools/fixtures/scale-profile.ts` approximate two large regions and global files. Generated data does not reproduce every relationship, distribution or asset.

`pnpm run perf:shape -- --data public --out .superpowers/perf/shape.json` records file sizes, array and map counts, media and tiles for comparison across extractions. It abbreviates regions as R1, R2 and so on by feature file size. Create the output directory first.

## Running a comparison

Use the same machine, build settings, dataset and flags. Set `ATLAS_SOURCEMAP=1` when building to map profile hotspots to source files. Reports are local. Keep them and any owner-provided data out of version control.

| Option | Default | Purpose |
| --- | --- | --- |
| `--out <folder>` | required | Write `report.json`, `report.md` and optional `profiles/*.cpuprofile`. |
| `--dist <folder>`, `--label <text>` | `dist`, build path | Select and label the build. |
| `--only <regexp>` | all | Select scenario names. Anchor both ends for an exact match. |
| `--runs <n>` | 3 | Repeat starts, map actions and lists. Other scenarios run once. |
| `--profile <a,b>` | none | Collect CPU hotspots and a main-thread breakdown for named scenarios. |
| `--query <text>` | `silver` | Type one character at a time. Try `crossing` for fixture matches. |
| `--save <path>` | fixture-68.sav in the fixture saves folder | Import one file per flag. |
| `--use-seconds <n>` | 120 | Minimum duration of scripted memory use, in whole rounds. |
| `--server static\|preview`, `--port <n>` | static, 4391 | Serve on loopback. Static uses Brotli, `_headers`, extensionless HTML and the Worker’s HTML renderer for selected entry URLs. Vite preview revalidates assets and skips entries without HTML files. |
| `--gpu on\|off` | on | Request hardware acceleration or use Chromium defaults. Check the reported renderer. |

Two optional measurements add overhead. Leave them off for timing runs.

- `PERF_POPIN=1` hooks `drawImage` on the main map's canvases (`tools/perf/popin.ts`) and adds `popIns` and `popInFrames` to each map scenario. The counter estimates motion from tiles shared by consecutive frames. It counts a sprite when both its current centre and its projected previous centre are more than 48 canvas pixels inside the map and no sprite was within 16 pixels of the previous centre. A frame with tiles but no sprites counts as a possible gap. Frames without a shared tile cannot be compared. `popInFrames` counts compared frame pairs. The log groups hits by sprite size, so overlapping pins or badges can mask a missing pin. Pans and throws should count 0. A zoom also counts the clusters that split or join at a step and glide apart, which a rigid fit cannot follow, so compare a zoom's count with the base build's rather than with 0.
- `PERF_KEEP_TRACE=1` keeps the trace of each profiled scenario next to its CPU profile. `node tools/perf/categorize.ts <profile> <dist>` sorts the profile's time into the map's buckets (canvas draw, quest objectives, labels, glides, recluster, tiles, …) and the trace's main-thread time by event, which shows image decoding (`Decode Image`, `Decode LazyPixelRef`) the profile cannot attribute. Build with `ATLAS_SOURCEMAP=1` first.

## Reading the report

Except for memory, Chromium uses 4× CPU slowdown and Fast 4G (165 ms latency, 90% of 9 Mbit/s down and 1.5 Mbit/s up). Times are milliseconds. The report gives per-metric medians across successful attempts, with successful, failed and contended counts. Failed scenarios and empty selections exit nonzero. A scenario is **contended** if any measured run exceeded 40% whole-machine CPU, including the browser. Rerun on a quiet machine before comparing timings. Use bytes, request counts, layouts and style recalculations to help explain changes.

- **Start** measures home, region, bestiary and item at desktop and phone sizes. Cold uses a fresh context. Warm revisits the same URL after a settled load in that context, even when selected alone. Check cached requests and transferred bytes. Region starts wait for pins and map completion. The report includes paint, layout shift, blocking after FCP, heap, DOM and app marks. The cold request chain follows initiators from the last tracked request before the target mark or LCP.
- **Map and lists** record animation frame gaps, estimated missed frames at 60 Hz, long tasks and long animation frames. Map actions start at low, middle or high zoom with default filters or after the Show all menu action. Pinch sends trackpad Ctrl+wheel events. Each zoom direction starts over a point where the map itself is under the pointer, and the next waits until the URL has stopped changing. Fly-to selects a named signpost after search results load. Lists scroll to the end or skip if they fit.
- **Interactions** measure tabs, a pin, typing, quests, bestiary, items, floors, region and language. Each has a fresh context. `inp` is the longest observed Event Timing duration for that action, a proxy for responsiveness. Zero means no qualifying entry. Readiness includes waiting for the target UI and a paint. Search waits for suggestions or an empty result.
- **Save** measures file selection through visible sync, decode, index construction, index wait and join. Index construction can overlap the wait.
- **Memory** compares heap, nodes and listeners after garbage collection before and after scripted use. Growth includes caches and lazily mounted panels. Investigate retained objects before attributing growth to a leak.

## Tiles

A base tile is fetched and decoded into an `ImageBitmap` from its bytes (`src/map/layers.ts`), which Chromium does off the main thread, before OpenLayers shows the tile. An `<img>` decoded with `decode()` was decoded once more on the main thread the first time a GPU-backed canvas drew it (`Decode LazyPixelRef` in the trace), and a bitmap made from the `<img>` decodes on the main thread as well. On Velen·Novigrad with dense filters, 4× CPU, the zoom-button scenario's main-thread decode fell from 935 ms to none; the decoding moved to a worker thread (2026-12-14). Each tile owns its bitmap. OpenLayers aborts its loader signal on eviction, and the atlas clears the tile caches when closing either map. An abort closes the bitmap, even if decoding finishes after eviction. Its pixels differ from the `<img>` path's by at most 2 per channel at 1:1 and by up to 12 where the tile is drawn scaled. Browsers without `createImageBitmap` or `ImageBitmap.close` use an `<img>` directly. A failed fetch or decode falls back to the same image path unless the tile has been discarded. The browser decides which thread runs the decode.
