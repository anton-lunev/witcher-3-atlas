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

Use the same machine, build settings, dataset and flags. Build with `VITE_ATLAS_PERF=1` for GL counters, pop-in measurements and screenshot probes. Normal production builds omit them. Set `ATLAS_SOURCEMAP=1` when building to map profile hotspots to source files. Reports are local. Keep them and any owner-provided data out of version control.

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

- `PERF_POPIN=1` hooks `drawImage` on the main map's canvases (`tools/perf/popin.ts`) and adds `popIns` and `popInFrames` to each map scenario. The counter estimates motion from tiles shared by consecutive frames. It counts a sprite when both its current centre and its projected previous centre are more than 48 canvas pixels inside the map and no sprite was within 16 pixels of the previous centre. A frame with tiles but no sprites counts as a possible gap. Frames without a shared tile cannot be compared. `popInFrames` counts compared frame pairs. The log groups hits by sprite size, so overlapping pins or badges can mask a missing pin. Pans and throws should count 0. A zoom also counts the clusters that split or join at a step and glide apart, which a rigid fit cannot follow, so compare a zoom's count with the base build's rather than with 0. Each hit is also sorted by what lay before it, first match wins (`popInCovered`, `popInFade`, `popInGlide`, `popInBlink`, `popInEdge`, `popInUntracked`, `popInBare`): a panel or control over the spot; a partly transparent sprite on either path; a sprite that moved against the map within 96 pixels in the last four frames, which is a glide landing or a group's badge where its members arrived; the same-sized sprite at the spot within the previous 250 ms; a spot within 96 pixels of the view's edge; a frame before that shares no tile with its own predecessor, so its glides cannot be seen; and none of those. Only `popInBare` can be a pin that appears with nothing moving near it, and the log prints every hit but the glides. `PERF_POPIN_DUMP=<folder>` writes each gesture's frames and the covered spots there, and with `PERF_POPIN_SHOTS=1` also every frame the compositor shows, as a JPEG named by its page time, to look at the hits.
- `PERF_KEEP_TRACE=1` keeps the trace of each profiled scenario next to its CPU profile. `node tools/perf/categorize.ts <profile> <dist>` sorts the profile's time into the map's buckets (canvas draw, quest objectives, labels, glides, recluster, tiles, …) and the trace's main-thread time by event, which shows image decoding (`Decode Image`, `Decode LazyPixelRef`) the profile cannot attribute. Build with `ATLAS_SOURCEMAP=1` first.

## Reading the report

Except for memory, Chromium uses 4× CPU slowdown and Fast 4G (165 ms latency, 90% of 9 Mbit/s down and 1.5 Mbit/s up). Times are milliseconds. The report gives per-metric medians across successful attempts, with successful, failed and contended counts. Failed scenarios and empty selections exit nonzero. A scenario is **contended** if any measured run exceeded 40% whole-machine CPU, including the browser. Rerun on a quiet machine before comparing timings. Use bytes, request counts, layouts and style recalculations to help explain changes.

- **Start** measures home, region, bestiary and item at desktop and phone sizes. Cold uses a fresh context. Warm revisits the same URL after a settled load in that context, even when selected alone. Check cached requests and transferred bytes. Region starts wait for pins and map completion. The report includes paint, layout shift, blocking after FCP, heap, DOM and app marks. The cold request chain follows initiators from the last tracked request before the target mark or LCP.
- **Map and lists** record animation frame gaps, estimated missed frames at 60 Hz, long tasks and long animation frames. Map actions start at low, middle or high zoom with default filters or after the Show all menu action. Pinch sends trackpad Ctrl+wheel events. Each zoom direction starts over a point where the map itself is under the pointer, and the next waits until the URL has stopped changing. Fly-to selects a named signpost after search results load. Lists scroll to the end or skip if they fit. Builds with the GL layer add `glListsMade`, `glListMs`, `glBadgesMade` and `glAheadMs` to each map action: the pin lists made during it and the milliseconds that took, the level badge buffers made, and the milliseconds of idle slices spent grouping and listing ahead (`GlStats`).
- **Interactions** measure tabs, a pin, typing, quests, bestiary, items, floors, region and language. Each has a fresh context. `inp` is the longest observed Event Timing duration for that action, a proxy for responsiveness. Zero means no qualifying entry. Readiness includes waiting for the target UI and a paint. Search waits for suggestions or an empty result.
- **Save** measures file selection through visible sync, decode, index construction, index wait and join. Index construction can overlap the wait.
- **Memory** compares heap, nodes and listeners after garbage collection before and after scripted use. Growth includes caches and lazily mounted panels. Investigate retained objects before attributing growth to a leak.

## Tiles

A base tile is fetched and decoded into an `ImageBitmap` from its bytes (`src/map/layers.ts`), which Chromium does off the main thread, before OpenLayers shows the tile. An `<img>` decoded with `decode()` was decoded once more on the main thread the first time a GPU-backed canvas drew it (`Decode LazyPixelRef` in the trace), and a bitmap made from the `<img>` decodes on the main thread as well. On Velen·Novigrad with dense filters, 4× CPU, the zoom-button scenario's main-thread decode fell from 935 ms to none; the decoding moved to a worker thread (2026-12-14). Each tile owns its bitmap. OpenLayers aborts its loader signal on eviction, and the atlas clears the tile caches when closing either map. An abort closes the bitmap, even if decoding finishes after eviction. Its pixels differ from the `<img>` path's by at most 2 per channel at 1:1 and by up to 12 where the tile is drawn scaled. Browsers without `createImageBitmap` or `ImageBitmap.close` use an `<img>` directly. A failed fetch or decode falls back to the same image path unless the tile has been discarded. The browser decides which thread runs the decode.

The base layers, the overview inset and the mirrors share one in-flight fetch per tile URL (`src/map/tile-bytes.ts`). Idle prefetch skips tiles already requested or held for the mirrors. From map creation until drawing finishes or the map closes, the mirrors keep the bytes of their tiles as they arrive. Later reads rely on the browser cache. Each reader decodes its own bitmap, so the mirrors never draw a bitmap the tile layer may close. A shared request is aborted only when every reader has aborted. Before, the inset fetched the regional level 0 tile while the mirrors loaded it again through an `<img>`, and both downloaded it. On Velen·Novigrad (Fast 4G, HTTP cache cold, the production cache headers) that was 187 KB a second time on every region load.

### Tile levels and encoding, 2026-12-17

OpenLayers picks a tile level by the view's resolution in CSS pixels and ignores the screen's pixel ratio, and the painted map jumps 4× between its first two levels (Velen-Novigrad 8.42 to 2.11 m/px). So a 1× desktop at Velen-Novigrad's default 4.12 m/px loaded nine 1,024 px tiles drawn at half size, and a 3× phone drew level 0 stretched 4×. Three changes (owner's option B):

- **Encoding.** Map tiles are WebP at quality 80 and Sharp's effort 6 (`TILE_QUALITY`, `TILE_EFFORT` in `tools/tiles/build.ts`), not quality 90 at effort 4. `smartSubsample` gave no gain and is not used. Item icons, bestiary art and the world backdrop stay at 90 (`ART_QUALITY`).
- **A level between the painted map's first two.** Where those are more than twice apart, the plan gets a level at twice the second's metres per pixel with no tiles of its own, which the builder makes by halving the level below (`withScreenLevel`): 4 tiles in Velen-Novigrad (4.21 m/px), Toussaint (3.91), Kaer Morhen (1.95) and Isle of Mist (0.91). Kaer Morhen still steps 4× from level 0 to the new level, as its game levels are 0, 3 and 4.
- **Levels by device pixels.** The tile grid takes the level nearest `resolution / min(pixelRatio, 2)` (`tileGridFor` in `src/map/region.ts`), using the main map's current OpenLayers pixel ratio. The canvas, tile grid and idle warm-up follow browser zoom and display changes. At the Velen-Novigrad desktop default a 1× screen gets the new level and a 2× or 3× screen gets the original 2.11 m/px artwork. The view and saved cameras still use metres per CSS pixel. The overview uses level 0. Mirrors use the coarsest level with at least 256 pixels across the longer side of the visible region, or the finest available.

All tiles of the eight regions: 3,118 files and 273.9 MB before, 3,134 files and 128.4 MB after. SSIM at 1:1, mean over each layer's tiles (the minimap every eighth tile): against the quality 90 tiles 0.993 on every painted layer (lowest tile 0.986) and 0.977 on the minimap (Velen-Novigrad 0.977, lowest tile 0.954; Toussaint, Skellige and White Orchard 0.977 to 0.979). Against the game's own textures at the finest level, painted 0.994 (quality 90: 0.998) and minimap 0.980 (quality 90: 0.993), 35.6 dB. On the same minimap sample quality 85 gives 0.988 at 47 kB a tile, against 35 kB at 80 and 66 kB at 90. On the six 256 px crops of `tests/tiles/real-game.test.ts` quality 80 scores 32.8 to 35.2 dB against the game's textures (quality 90: 35.6 to 38.6), and the same crops moved by one pixel 22.4 to 27.3 dB, so the test's floor is 31 dB.

Cold load over Fast 4G (165 ms, about 8 Mbit/s), HTTP/2 with Brotli, real data: the tiles' bytes and the time to `atlas:map-complete`. Desktop is 1440 × 900, the phone 393 × 852 at ratio 3.

| View | Ratio | Before | After |
|---|---|---|---|
| Velen-Novigrad default | 1 | 12 tiles, 3.67 MB, 6.1 s | 7 tiles, 0.84 MB, 3.2 s |
| Toussaint default | 1 | 15 tiles, 3.59 MB, 5.5 s | 7 tiles, 0.90 MB, 2.9 s |
| Novigrad at 0.5 m/px | 1 | 25 tiles, 2.74 MB, 9.4 s | 25 tiles, 1.53 MB, 4.3 s |
| Velen-Novigrad default | 2 | 12 tiles, 3.67 MB, 6.2 s | 13 tiles, 2.22 MB, 4.6 s |
| Toussaint default | 2 | 15 tiles, 3.59 MB, 5.7 s | 16 tiles, 2.01 MB, 4.4 s |
| Novigrad at 0.5 m/px | 2 | 25 tiles, 2.74 MB, 11.6 s | 25 tiles, 1.53 MB, 4.4 s |
| Velen-Novigrad default | 3, phone | 3 tiles, 0.79 MB, 3.2 s, level 0 stretched | 6 tiles, 0.75 MB, 3.7 s |
| Toussaint default | 3, phone | 3 tiles, 0.86 MB, 3.6 s, level 0 stretched | 9 tiles, 1.56 MB, 3.7 s |
| Novigrad at 0.5 m/px | 3, phone | 9 tiles, 1.16 MB, 4.2 s | 9 tiles, 0.69 MB, 3.8 s |

The counts include the idle warm-up of the neighbouring levels and level 0 for the overview. One run each. Some 3× phone runs stalled after the HTML in both builds, every request at 0 bytes, and were run again.

## GL renderer

Every pin layer of the map is drawn by one WebGL2 layer, `GlPinsLayer` (`src/map/gl/scene.ts`), in a canvas of its own inside OpenLayers. The pin layers keep their sources, styles, clustering, selection, hover, spread and hit testing; `ZoomFrozenLayer` hands its drawing to the GL layer (`GL_DRAWS_PINS`) and still builds the clusters each frame asks for. Two ideas come from deck.gl's clustering, without the library: every zoom step is grouped ahead of time, and the glides between steps are planned ahead.

- **Sprites.** Each style image a pin, badge, glow, tick, count box or label draws is rasterised once at its drawn device size through Canvas2D, so its pixels are the ones OpenLayers' `drawImage` gives, and packed into atlas pages of 2048 × 2048 texels with a one-texel gutter (`src/map/gl/atlas.ts`). A full page opens the next, up to four. If a speculative step cannot fit, preparation stops. If the frame being drawn cannot fit, it repacks the atlas once in that frame. If that also fails, OpenLayers draws the pins for the rest of this map's lifetime. A monster portrait that loads after its plate was drawn copies that plate again into its own slot (`Atlas.redraw`); the lists that draw it stay as they are. A pin is an instanced quad: 32 bytes at rest (position, offset and size in device px, page and texel rectangle, opacity, owner), 40 bytes in a glide (its start too). A layer's list is drawn in OpenLayers' order: by style z-index, then in draw order, then each cluster's styles in turn.
- **Steps grouped ahead.** Once the map rests after its first frame, idle callbacks (`requestIdleCallback`, `setTimeout` where Safari lacks it) group every zoom step of each pin layer, from the current step outward, the neighbours within an octave first, with a target of 8 ms per slice (`SLICE_MS`) checked between batches of 128 pins or clusters (`SLICE_ITEMS`; at 512 one step of the dense middle zoom took 16 ms and overran the slice). A step's list and its selection split are kept by the cluster source (`PinCluster`); its instance buffer is kept on the graphics card. A filter, a layer toggle, a floor, the save's progress, the language's names, the selection or new pins start the work over (the group key or the layer's look version changes). The steps are kept per pin set: the indoor plans show and hide their pins by zoom, and a set of visible pins seen again (the same pins, mode and source) finds its steps, lists and glides kept; the last three sets are kept (`KEPT_PIN_SETS`), and the buffers of the sets not drawn are freed first under the budget; a step not yet ready is grouped and uploaded in the frame that needs it, as before, so nothing is ever blank.
- **Glides planned ahead.** The glides from the current step to every step within an octave (two notches), and from the two neighbouring steps to theirs, are planned in the same idle slices and uploaded once. During the zoom the frame only sets uniforms: the view, the eased progress and the opacity. A pin hidden while a glide runs is masked through an 8-bit texture indexed by its list position. A jump farther than two notches, or a step not yet planned, plans its glide when it lands, as before.
- **Memory budget.** The scene retains at most 48 MiB of instance buffers (`BUDGET_BYTES`). After a live upload it evicts the farthest steps first, keeping the current frame. If that frame alone exceeds the budget it hands drawing to OpenLayers. Velen·Novigrad with All containers on keeps all 23 steps of each of its three pin layers and 60 glides in 4.0 MB at ratio 1 (3.1 MB at ratio 2 from the farthest zoom) and one atlas page; a page is 16 MiB of texture (2048² × 4 bytes), outside the budget, which counts instance buffers.
- **Item view.** Each dimmed layer draws into a shared temporary RGBA8 texture at the canvas size. Its combined image draws at 0.3 opacity, so overlapping pins dim together. Glides draw separately at the layer opacity, matching OpenLayers with decluttered names. The texture is freed when dimming ends and is outside the instance budget.
- **High DPI.** The canvas is the map's size times the map's pixel ratio; sprites are rasterised at that ratio, and positions snap to whole device px at rest as OpenLayers snaps them.
- **Indoor plans.** The GL layer draws the indoor overlay's pictures and the focused cave's shade before the pins, in the overlay's order (`src/map/gl/plans.ts`); the overlay hands over what it would draw (`planScene`) and draws nothing itself while the GL layer runs. Uploading every picture is out of reach: Velen alone has 926 floor pictures of about 200 megapixels and 37 joined level pictures of 94 megapixels more, the largest 4689 px on a side. So each picture gets a texture at the size its zoom needs, halved from the picture's own until no smaller than drawn and at most 4096 px on a side, with a full mip chain, decoded and scaled off the main thread (`fetch`, then `createImageBitmap` with `resizeQuality: "high"`, premultiplied). Houses drawn from one file share its textures. Textures load from an octave above a plan's zoom limit and half a view round the view, nearest first, four at a time; a gesture keeps an available texture until rest. Each frame uploads at most 1,048,576 texels across pictures and shades. Larger pictures upload in rows and become drawable once the final rows and mip levels are ready. Leaving the request area aborts the fetch and discards any late bitmap. A failed picture yields its slot and can retry on re-entry. The texture cache (`src/map/gl/plan-textures.ts`) counts each mip level and partial upload against 192 MiB (`PLAN_BUDGET_BYTES`). It frees unused textures in order of last use before allocation. If the requested set alone exceeds the budget, the largest pictures step down in detail until it fits. The cache keeps up to 48 MiB of fetched files for zoom changes. The sampler is trilinear with a bias of half a level toward the finer one, which matches Chromium's canvas downscaling more closely than plain trilinear (0.6% of the map's pixels differed in Novigrad at 0.35 m per px without it, 0.19% with it). The level badges are drawn from buffers of their own beside each kept list (`#listBadges`), so a change of the levels drawn remakes only those, not the pin lists; the pins a level change shows fade in through the mask (`MASK_FADE`) and a uniform.
- **Context loss.** On `webglcontextlost` the GL layer drops its buffers, and the pins go back to OpenLayers' canvas for as long as the context is gone, the indoor plans with them; on `webglcontextrestored` it rebuilds its programs, pages and buffers and takes the pins and plans back, loading the plan textures again.
- **Fallback.** Without WebGL2, or when the context fails to start, the pins stay on OpenLayers' Canvas2D path (`src/map/fast-pin-renderer.ts`). `?pins=canvas` forces that path, to compare the two. The GL layer is added only once a map gets its first pin layer, so routes without the map load no GL code at run time.
- **Stacking.** The GL canvas sits at z 18.5 (`GL_PIN_LAYER_Z`), above the tiles and the indoor overlay's z 10 with no layer between. Within it the indoor plans draw first (below), then the base pins, then the ordinary and fast-travel names (lane 2, below), then the highlighted pins (z 20.5). Above it, OpenLayers draws the player (z 20.75), the second GL canvas draws quest marks (z 22) and OpenLayers draws the lit names (z 23). Before the fast-travel order changed, measurements against main at rest (1440 × 900, ratios 1 and 2, `tools/perf/gl-shots.ts`) showed that at the middle and farthest zooms with default filters and with All containers on, at most 0.014% of the map's pixels differ by more than 24 of 255 in a channel, along sprite edges; the pin, badge, hovered group, hover spread and selection glow crops are alike. Within a layer the fast-travel pins (signposts and harbours) are made last in each step, so they draw and answer over the groups, as section 7.2 of `docs/ui.md` rules, on the GL layer and the canvas path alike; main makes them first and draws them under the groups. That is the one intended difference from main at rest: at the farthest zoom 0.52% of the map's pixels (All containers on) and 1.49% (default filters) differ, where a signpost or harbour now covers a group's badge; the middle zooms and the crops stay at 0.006% or less (`tools/perf/gl-shots.ts`, 2026-12-15).

`node tools/perf/gl-shots.ts --base <main dist> --gl <dist> --out <folder> [--port 4398] [--only <regexp>] [--plans]` screenshots both builds at rest at the same views and writes the pixel diff of the map (`shots.json`) and 4× crops of a pin, a group badge, a hovered group, a hover spread and the selection glow. `--plans` takes the indoor plan views instead: Novigrad's houses and their level badges, the sewer under it chosen and not, and Kaer Trolde outside and inside, with crops of a house's and a cave's edge, a level badge and an entrance pin. With `PERF_POPIN=1`, the harness reads the GL sprite buffers, masks and draw ranges to count arrivals alongside the canvas path's `drawImage` calls. A build with `VITE_ATLAS_PERF=1` exposes aggregate memory and list counters to the harness. Per-layer step lists and synchronous test helpers are available only in development.

`node tools/perf/gl-quest-shots.ts --base <main dist> --gl <dist> --out <folder> [--port 4993] [--only <regexp>]` does the same for the quest marks: the starts over the whole region and at the middle zoom, a tracked quest's objectives (`?quest=`) and a selected start (`?start=`), at ratios 1 and 2, with 4× crops of a start, the selected start and a tracked objective. The map scenarios' `tracked` mode runs the gestures over the objectives of the quest with the most placed objectives, tracked, with default filters.

Measured on 2026-12-14 on the real extract (Velen·Novigrad, game build 5.0.0.1145604) with the harness's defaults (4× CPU, Fast 4G, ANGLE D3D11 on an RTX 3080), one run per scenario, main (`0d0834a9`) and the GL build alternating: four rounds of main and three of the GL build, medians below. The machine was 43–69% busy in every run, so every run counts as contended; read the numbers as a comparison, not as absolutes. Pop-ins come from one extra pass of each build with `PERF_POPIN=1`.

| Scenario | Script ms, main | Script ms, GL | Dropped, main | Dropped, GL | Pop-ins, main | Pop-ins, GL |
|---|---:|---:|---:|---:|---:|---:|
| pan-low-default | 2056.8 | 1373 | 25 | 23 | 1 | 1 |
| fling-low-default | 1700.3 | 1077.6 | 18 | 11 | 2 | 2 |
| pinch-low-default | 2427.8 | 1667 | 79 | 32 | 672 | 452 |
| wheel-low-default | 3145.2 | 3069 | 124 | 91 | 712 | 831 |
| buttons-low-default | 3126.9 | 2894.4 | 157 | 118 | 706 | 777 |
| pan-mid-default | 1079.9 | 811.5 | 8 | 6 | 0 | 0 |
| fling-mid-default | 1027.2 | 846.6 | 17 | 18 | 0 | 0 |
| pinch-mid-default | 2152.7 | 2651.8 | 62 | 58 | 15 | 15 |
| wheel-mid-default | 2340.9 | 2729.4 | 72 | 67 | 23 | 23 |
| buttons-mid-default | 3277.7 | 2888.7 | 151 | 118 | 523 | 640 |
| pan-low-dense | 3261.5 | 1609.7 | 113 | 19 | 0 | 0 |
| fling-low-dense | 2098.4 | 1377.4 | 99 | 16 | 0 | 0 |
| pinch-low-dense | 5025.7 | 3868 | 292 | 104 | 1610 | 1407 |
| wheel-low-dense | 6688.6 | 5248.5 | 410 | 239 | 1015 | 1159 |
| buttons-low-dense | 6001.5 | 4754.4 | 376 | 244 | 2206 | 2017 |
| pan-mid-dense | 1765 | 1180.9 | 14 | 14 | 0 | 0 |
| fling-mid-dense | 1581.8 | 1120.3 | 26 | 20 | 0 | 0 |
| pinch-mid-dense | 3727.4 | 4438.9 | 179 | 162 | 59 | 45 |
| wheel-mid-dense | 3888.6 | 4651.4 | 179 | 165 | 144 | 139 |
| buttons-mid-dense | 5617.6 | 4641.4 | 338 | 229 | 1347 | 1580 |

**What the zoom pop-ins are, 2026-12-15.** The higher GL counts at zoom are glide landings, pins under the filter panel, and more drawn frames, not pins that appear. Two interleaved rounds per build on the real extract, hits per compared frame pair, `PERF_POPIN=1` with its kinds:

| Scenario | Build | Frames | All | Glide | Covered | Edge | Blink | Untracked | Bare |
|---|---|---:|---:|---:|---:|---:|---:|---:|---:|
| wheel-low-dense | main | 263 | 8.16 | 4.62 | 2.88 | 0.05 | 0.01 | 0 | 0.59 |
| wheel-low-dense | GL | 293 | 10.78 | 6.14 | 3.65 | 0.08 | 0.03 | 0.04 | 0.83 |
| buttons-mid-dense | main | 209 | 12.63 | 7.95 | 3.38 | 0.21 | 0.09 | 0.27 | 0.73 |
| buttons-mid-dense | GL | 243 | 12.89 | 7.95 | 4.04 | 0.09 | 0.01 | 0.69 | 0.11 |

Frame by frame captures (`PERF_POPIN_SHOTS=1`) of every bare and untracked group, at 4× and at 1× CPU, show the same three things in both builds: the indoor plans' entrance markers (the framed S, T, C and M squares with their level badges) appear without a glide when a zoom crosses their zoom limit, which lane 3 takes over; pins that stand still while the counter's tile fit drifts at the closest zoom; and, at 4× CPU only, a three-notch zoom out whose first frame changes every tile, so the glides in it cannot be followed. Glide hits are groups splitting or joining over about 100 ms. No pin of the GL layer appears without a glide in these captures.

Pans and throws drop far fewer frames where the pins are many (low zoom, All containers on: 113 to 19 and 99 to 16) and pop in no more pins than main: none, but for one name-sized sprite in both builds at the farthest zoom with default filters. Zooms drop fewer frames in every scenario, but pinch and wheel at the middle zoom cost about 20% more script than main in this first measurement (cause and fix below). Zoom pop-in counts stay in main's range: the counter counts the groups that split or join at a step. The dropped frames that remain at zoom come mostly from the layers still drawn by the canvas: the prototype measured 47–105 dropped only with the indoor plans, quest marks and names left out, and lanes 2 to 4 move them.

**Middle zoom script, 2026-12-15.** CPU profiles of wheel-mid-dense (`--profile`, `PERF_KEEP_TRACE=1`, `tools/perf/categorize.ts`) showed the extra script on the frame path: of the GL layer's 2.4 s, 1.0 s ran inside frames, grouping, listing and planning glides live, because the steps kept ahead were gone. The indoor plans show and hide their pins by zoom; a landing that changed a plan's level regrouped the layer (`setLayerIndoor`, `recluster`), and that bumped the group and data versions, which dropped every kept step, list and buffer: after six notches the dense layers kept 9 of 23 steps and 1.4 of 4.0 MB. Steps are now kept per pin set, and the GL lists follow a look version that a regroup alone does not bump; after the same six notches all 23 steps stay kept. Idle slices also yield every 128 pins: at 512 one slice of the dense middle zoom took 16 ms and made 21–24 ms tasks just before a pan. Main and this build alternating, three rounds each, medians (machine 31–36% busy):

| Scenario | Script ms, main | Script ms, GL | Dropped, main | Dropped, GL |
|---|---:|---:|---:|---:|
| pan-low-default | 1905.6 | 1195.2 | 18 | 15 |
| fling-low-default | 1425 | 954.1 | 9 | 6 |
| pan-mid-dense | 1516.4 | 794.3 | 8 | 5 |
| pinch-mid-default | 1830 | 1853.8 | 45 | 39 |
| wheel-mid-default | 2004.4 | 2075.2 | 54 | 49 |
| pinch-mid-dense | 3171.8 | 3469.4 | 135 | 84 |
| wheel-mid-dense | 3384.6 | 3984.9 | 143 | 125 |

Pinch and wheel with default filters now cost 1% and 4% more script than main (23% and 17% before). With All containers on, 9% and 18% more remain, off the frames: the GL layer's work inside frames fell to 0.84 s against main's 2.7 s of pin glides, regrouping, replay building and canvas drawing, and those runs drop fewer frames than main. The rest is idle work between notches, 0.97 s in the profiled run. A landing that changes a plan's level changes the level badges of the pins inside it, a real change of look, so every kept list of that layer is built again in idle time. Lane 3 draws the level badges itself; then a level change no longer touches the pin lists.

**What the pans still drop, 2026-12-15.** Main-thread tasks over 16 ms during the gesture (trace and CPU profile of one run each, the samples inside those tasks by bucket). In pan-low-default the GL build has 34 such tasks (870 ms) against main's 152 (4.4 s). Most frames that still drop are the decluttered names (place, fast-travel and lit names) drawn by the canvas: OpenLayers' deferred `drawImage` of the name images, 6–8 ms in every frame, 236 ms in all, and the names restyled every second or so (`place-labels.ts` `style`, 20–25 ms a time, 80 ms); both are lane 2. At the gesture's start, main and this build alike, there are React's update for the moving map (50–80 ms), the hover hit test (`updateHover`, 13–16 ms) and the harness's own page query. The GL layer's share inside long tasks is 14 ms. pan-mid-dense has 15 long tasks (473 ms) against main's 167 (3.8 s): name styling 74 ms (lane 2), the gesture's start as above, and 48 ms of idle slices that overran just before the pan, which the 128-pin slices fix (one 16 ms task left). Tiles take 1–2%, and the quest and indoor layers take no measurable share at these two views.

## GL place names (lane 2)

The GL layer (`src/map/gl/names.ts`) draws ordinary and fast-travel names between the base pins and the highlight pins. The name layers supply the sources, plan and styles. `ZoomFrozenLayer` hands drawing to GL while `GL_DRAWS_NAMES` is set. OpenLayers draws the hovered or selected name above the quest marks and keeps the player marker and label on canvas. Section 7.6 of `docs/ui.md` describes stacking and motion.

- **Sprites.** Each name's label image, the canvas `place-labels.ts` already draws with its font, outline and colours, is packed into the pins' atlas pages through the same rasteriser, so a name's pixels are OpenLayers' own. A name's sprite is made again only when its image changes: the language, the label tokens (`--w3-map-label-scale`), a font that loads or the ratio.
- **Placement at rest only.** Once the pins stop gliding, the first resting frame starts placing names. This includes showing names again, rebuilding GL and receiving labels after an empty frame while fonts loaded. A busy page can give no idle time for seconds, leaving just the pins (Linux CI, 2026-12-16). When no names remain to draw or the plan is already available, for example on hover, each resting frame spends up to one cooperative slice on placement and publishes the result as soon as it finishes. Otherwise the previous placement stays drawn while idle callbacks prepare its replacement. Only name placement requests a 50 ms timeout per callback, about three frames at 60 Hz. A timeout gives the work a normal slice even though the browser reports zero idle time.
- **Slice size.** The 8 ms target (`SLICE_MS`) is checked between batches of 512 groups, 24 fast-travel names or 32 style and declutter operations. A batch can overrun it. The plan sets sides, tiers and hubs. The name layers supply styles, then OpenLayers' declutter rule checks the boxes against the player marker and hovered name from the resting declutter tree. A gesture or animation cancels pending work. A resting frame publishes a result only if its view and revisions still match. Moving frames reuse the last GL placement and the selected name's canvas style.
- **Fades.** Each group gains or loses opacity linearly over 150 ms of resting frames. Another move freezes the last drawn opacity, and a reversal starts there. Reduced motion finishes pending fades at rest. The first placement shows immediately.
- **Invalidation.** A resting view, the pin layer's opacity, the label layers and their sources determine placement. Language, late fonts, loading or clearing a save, filters, progress, floor, selection, hover and highlight dimming can trigger another pass. Hidden pins lose their names before the idle pass finishes.
- **Hit testing.** Clicks test pins, quest marks and canvas names before GL names. A CSS-sized alpha mask reproduces OpenLayers' snapped 1 px hit canvas (`ceil(x − 1)`), including downsampling on high-density screens. Fully transparent names take no clicks.
- **Fallback.** Without the GL layer, after a context loss, or with `?pins=canvas`, the names stay on OpenLayers' canvas with the half-octave placement of section 7.6. If the shared atlas fills while placing names, the renderer clears the pages and retries once without speculative zoom steps. A second overflow switches to canvas.

Measured on 2026-12-15 on the real extract (Velen·Novigrad, game build 5.0.0.1145604) with the harness's defaults (4× CPU, Fast 4G, ANGLE D3D11 on an RTX 3080): main with lane 1 (`80ac575c`) and the pre-review lane 2 build (`968fc352`) alternating, one run per scenario, three rounds each, medians below. The machine was 31–77% busy (median of runs 34–44%); read the numbers as a comparison. Pop-ins (`popInBare` + `popInUntracked`) come from one extra pass of each build with `PERF_POPIN=1`.

| Scenario | Script ms, main | Script ms, lane 2 | Dropped, main | Dropped, lane 2 | Pop-ins bare+untracked, main | Pop-ins bare+untracked, lane 2 |
|---|---:|---:|---:|---:|---:|---:|
| pan-low-default | 1270.3 | 1191.6 | 15 | 14 | 1+0 | 0+0 |
| fling-low-default | 984.4 | 1093.9 | 5 | 4 | 1+0 | 2+0 |
| pinch-low-default | 1480.9 | 1751.1 | 18 | 19 | 22+31 | 45+31 |
| wheel-low-default | 2437.4 | 2298.1 | 66 | 44 | 75+0 | 95+0 |
| buttons-low-default | 2380.2 | 2134.8 | 87 | 62 | 30+67 | 52+15 |
| pan-mid-default | 685.1 | 659.3 | 5 | 3 | 0+0 | 0+0 |
| fling-mid-default | 692.3 | 766.3 | 12 | 11 | 0+0 | 0+0 |
| pinch-mid-default | 2010.1 | 2037 | 44 | 37 | 8+0 | 7+0 |
| wheel-mid-default | 2306.8 | 2002.9 | 59 | 43 | 4+0 | 9+0 |
| buttons-mid-default | 2623.1 | 1972.5 | 96 | 47 | 3+13 | 18+16 |
| pan-low-dense | 1277.7 | 1196 | 11 | 6 | 0+0 | 0+0 |
| fling-low-dense | 1161.5 | 1242.1 | 9 | 7 | 0+0 | 0+0 |
| pinch-low-dense | 3602.1 | 3638.9 | 69 | 72 | 24+25 | 66+25 |
| wheel-low-dense | 4227.5 | 3734 | 151 | 114 | 84+6 | 117+6 |
| buttons-low-dense | 3907.5 | 3333 | 190 | 143 | 55+126 | 340+129 |
| pan-mid-dense | 765.4 | 725.5 | 6 | 5 | 0+0 | 0+0 |
| fling-mid-dense | 943.6 | 962.8 | 16 | 12 | 0+0 | 0+0 |
| pinch-mid-dense | 3525.2 | 3461.4 | 93 | 94 | 2+0 | 12+0 |
| wheel-mid-dense | 3987.4 | 3688 | 127 | 110 | 17+0 | 27+0 |
| buttons-mid-dense | 3806.3 | 3369.5 | 178 | 132 | 22+94 | 11+97 |

Zooms with the wheel and the buttons cost 6–25% less script and drop 13–51% fewer frames, as the names are no longer placed every half octave during the zoom. Pans cost 3–6% less script. Throws cost 2–11% more and pinch-low-default 18% more, in every round, with as many dropped frames or fewer: a throw's profile (fling-low-default, one run each) has 197 frames against main's 187, the fade's frames after the landing, and each of them draws again the layers still on OpenLayers' canvas (its deferred draw 784 ms against 678 ms), while name placement (81 ms in main) is gone. OpenLayers renders every layer in a frame, so a fade costs about nine whole frames at rest; it shrinks as lanes 3 and 4 move those layers. Pans and throws pop in nothing in either build. The zoom pop-in counts vary by several times between passes of one build (buttons-low-dense on main: 55, 58, 64 and 304 bare in four passes; this build 340, 98, 215 and 333), and every bare sample of both builds is a pin or a pin glow (18 × 18 and 83 × 92 px), none a name's 37 px high sprite: the counter's pin noise, not the names. At rest the pixel diff against main is 0 at every view of `tools/perf/gl-shots.ts` (dense, default, low, close and a view of names; ratios 1 and 2; English and Russian), crops of a place name, a fast-travel name and the hovered name included.

**What the pans still drop.** pan-low-default, trace and CPU profile of one run each: during the gesture main has 23 main-thread tasks over 16 ms (about 600 ms), this build 12 (about 360 ms); the frame tasks over 16 ms fall from 19 to 8. Name placement (`place-labels.ts`, 83 ms in main's profile) and OpenLayers' declutter (9 ms) are gone from the gesture; the GL layer's share is 104 ms in all (71 ms with pins only). What remains: the gesture's start (React's update and the focus handling of the pointer-down, 50–56 ms; the hover hit test), and OpenLayers' deferred `drawImage` of the layers still on its canvas, about 170 sprites of 83 × 92 px a frame (the same count in both builds; the name sprites are gone from the canvas), which lanes 3 and 4 move.

## GL quest marks (lane 4)

A second WebGL2 layer, `GlQuestLayer` (`src/map/gl/quests.ts`), draws the quest marks in a canvas of its own at the objective layer's z-index (22), so they stay above the player marker, which OpenLayers still draws at 20.75, and under the hovered or selected name (23). One canvas could not hold both: the pins' canvas sits under the player marker. The objective layer keeps its source, styles, nudges and hit tests; `ZoomFrozenLayer` hands its drawing to this layer while `GL_DRAWS_QUESTS` is set. Section 7.2 of `docs/ui.md` (Quest marks on the GL layer) has the look and motion.

- **Parts.** `markParts` (`src/quests/objective-layer.ts`) returns the styles the objective layer's style function draws, each with its role (shape, glow, pin, mark, badge). Images are rasterised through Canvas2D at their device size, as the pins' are (`src/map/gl/templates.ts`, shared with the pin layer), into the layer's own atlas of up to four pages of 1024 × 1024 texels (4 MiB each). The circles are drawn by a distance-field shader, a fill and a line, dashed from angle 0 anticlockwise with round caps, their centre and rim snapped to OpenLayers' half-pixel grid (`SIMPLIFY_TOLERANCE`), so a conditional search area's dashes fall where OpenLayers draws them. A mark's parts are drawn in OpenLayers' order: circles, then images by style z-index, marks by feature uid.
- **Built per nudge step, ahead.** A build made in idle time holds the marks within 1.5 views of the view's centre either way at one resolution. A build made in a frame of a zoom or a landing holds only the view, its 100 px buffer and a quarter view more (`FRAME_MARGIN`); the next idle slices make the resting view's build again at 1.5 views, so a pan rarely needs another. A pan that leaves its build makes the next at 1.5 views. Nudging a start is the costly part: in the first measurement, frame builds at 1.5 views (about nine times the visible area) spent about 1 s of buttons-low-dense in `nudgedPoint` and cost up to 39% more script than main. The steps the nudge rule uses in a zoom (a quarter octave each, an octave either way) are built in idle slices (`whenIdle`, 32 marks between checks) and uploaded, ten kept. A wheel or button zoom lands on a step's own resolution and draws the step's build; the nudge cache keeps twelve spots per start, so idle work can reuse spots across builds. Pointer and keyboard queries use the last drawn frame, including a glide's interpolated position and departing pins until their opacity reaches zero. While the map moves, a build made before the pins regrouped stays valid, as OpenLayers keeps the objective layer's replay through a nudge step (`ZoomFrozenLayer` with the nudge step as its regroup key): the pins change groups on the same quarter-octave grid, and a key with their group revision made the first measurement rebuild the marks in nearly every frame of a zoom (pinch-mid-dense 28% and buttons-low-dense 42% more script than main). At rest a build for other groups is made again, since the nudges follow the groups.
- **Fades.** A part that a new build adds fades in from its first frame over 150 ms (`QUEST_FADE_MS`); a part it drops fades out at rest and holds while the map moves. Parts are matched by the marker (quest, source, kind, floor, spot) and their role, so a new save or a new tracked quest that changes a mark's look swaps it at once. The main build's buffer draws with a mask (`MASK_HIDDEN`) over the sprites fading in; the fading parts draw from their own small buffers at their opacity. The first build of a map, and reduced motion, show at once.
- **Glides.** A part that the new build draws at another spot than the drawn one, a start moved aside or back as the zoom crosses a nudge step, glides from where it is drawn to its new spot over 120 ms (`GLIDE_MS`), with OpenLayers' `easeOut`, from its own buffer of glide records (40 bytes, the start too); the main buffer masks it meanwhile. Before, the start jumped up to about 90 px in one frame of a zoom, which the pop-in counter and lane 3's captures took for a start that appears or goes (Mulbrydale, wheel-high-dense). The canvas path, the fallback, glides too since lane 5: the objective layer's style eases a start's geometry over the same 120 ms from where the build before drew it, and builds its replay again in every frame of the glide (`src/quests/objective-layer.ts`, `glideStart`).
- **Invalidation.** The objective layer's mark revision (markers, art, tokens), its focus revision (chosen quest, hovered start, journal objectives), the pins' group revision, the language, the rasteriser's key (atlas and context generation, ratio, loaded images), the rotation and the view's limits key every build. The layer's opacity (the item view's 0.3) composes through the same temporary texture as the pins, so overlapping marks dim together.
- **Context loss and fallback.** A lost context unsets `GL_DRAWS_QUESTS`, and OpenLayers draws the marks until the context comes back. An atlas that fills twice hands the marks to OpenLayers for the map's lifetime. Without WebGL2 or with `?pins=canvas`, no quest layer is made.
- **Pop-in counter.** The layer hands its draws to the harness's `GlProbe` as the pins' layer does; its fading groups draw with `fade` below 1 and its main buffer masks what fades in or glides, so the counter files a fading mark under `fade`.

**Measured on 2026-12-15** on the real extract (Velen·Novigrad, game build 5.0.0.1145604) with the harness's defaults (4× CPU, Fast 4G, ANGLE D3D11 on an RTX 3080): main (`c8a81eb4`, lane 3 merged) and lane 4 (`330d0f12`) alternating, one run per scenario, three rounds each, medians below. The machine was 31–43% busy (median of runs 33.2–33.6% for both builds). Pop-ins (`popInBare` + `popInUntracked`, with `popInFade` in brackets) come from one extra pass of each build with `PERF_POPIN=1`. `tracked` runs over the objectives of the quest with the most (DB024D36-4E9AE35E-FB098D89-C8E7AB0F), tracked.

| Scenario | Script ms, main | Script ms, GL | Dropped, main | Dropped, GL | Pop-ins, main | Pop-ins, GL |
|---|---:|---:|---:|---:|---:|---:|
| pan-low-default | 1231.3 | 630.3 | 13 | 12 | 0+0 (fade 0) | 0+0 (fade 0) |
| fling-low-default | 1079.4 | 626.4 | 4 | 3 | 0+0 (fade 0) | 0+0 (fade 0) |
| pinch-low-default | 1880.2 | 1328.6 | 16 | 6 | 57+31 (fade 0) | 20+8 (fade 29) |
| wheel-low-default | 2224 | 2004.9 | 37 | 31 | 119+0 (fade 0) | 47+1 (fade 103) |
| buttons-low-default | 1898.6 | 1806.3 | 46 | 39 | 63+15 (fade 0) | 21+0 (fade 84) |
| pinch-mid-default | 1511 | 1606.6 | 26 | 26 | 6+0 (fade 0) | 4+0 (fade 0) |
| wheel-mid-default | 1347.9 | 1446.8 | 20 | 21 | 4+0 (fade 0) | 5+0 (fade 0) |
| buttons-mid-default | 1934.7 | 1599.2 | 39 | 32 | 17+6 (fade 0) | 5+4 (fade 44) |
| pan-low-dense | 1285.2 | 722.5 | 11 | 4 | 0+0 (fade 0) | 0+0 (fade 0) |
| fling-low-dense | 1272.9 | 850.8 | 6 | 4 | 0+0 (fade 0) | 0+0 (fade 0) |
| pinch-low-dense | 3647.3 | 2857.6 | 75 | 29 | 66+25 (fade 0) | 11+7 (fade 20) |
| wheel-low-dense | 4024.6 | 3678.4 | 120 | 102 | 151+7 (fade 0) | 115+0 (fade 144) |
| buttons-low-dense | 3376.9 | 3239 | 141 | 131 | 62+124 (fade 0) | 35+81 (fade 129) |
| pinch-mid-dense | 3153.4 | 3162 | 68 | 61 | 10+0 (fade 0) | 8+0 (fade 0) |
| wheel-mid-dense | 3191.5 | 3247.1 | 92 | 89 | 32+0 (fade 0) | 18+0 (fade 0) |
| buttons-mid-dense | 3092.7 | 2760.2 | 124 | 102 | 45+10 (fade 0) | 5+3 (fade 77) |
| pan-mid-tracked | 595.7 | 578.8 | 1 | 2 | 0+0 (fade 0) | 0+0 (fade 0) |
| fling-mid-tracked | 561.8 | 534.6 | 2 | 2 | 0+0 (fade 0) | 0+0 (fade 0) |
| pinch-mid-tracked | 1327.3 | 1277.7 | 12 | 12 | 0+1 (fade 2) | 0+1 (fade 2) |
| wheel-mid-tracked | 1189.8 | 1176.5 | 16 | 16 | 0+0 (fade 2) | 0+0 (fade 2) |
| buttons-mid-tracked | 1137 | 1107.8 | 13 | 14 | 12+1 (fade 0) | 12+0 (fade 0) |

Pans and throws at the farthest zoom take about half of main's script: the quest marks no longer redraw on OpenLayers' canvas in every frame. Zooms at the farthest zoom cost the same or less; pinch and wheel at the middle zoom with default filters cost 6–7% more script, and the dense ones 0–2%; the builds made in the frames of a zoom are the likely cause. A first measurement made those builds 1.5 views wide either way, about nine times the visible area, and spent about 1 s of buttons-low-dense nudging starts (39% more script than main); a frame build now holds the view and a quarter view more.

Bare pop-ins at zoom, sorted frame by frame (the dumps of `PERF_POPIN_DUMP` and lane 3's sorting by what lay before each hit, one pass of each build over the zooms at the farthest zoom and the dense middle zoom): main has 51, of which 17 are quest starts that appear whole as a zoom crosses a nudge step (lane 3's open bug), 20 tile-fit drift, 13 level badges redrawn in place and one split that ended in one long frame; lane 4 has 13, none a quest mark: 7 pin groups gliding together (83 × 92 sprites converging on one spot), 5 badges redrawn in place with no visible change and one long frame. Frame captures (`PERF_POPIN_SHOTS=1`) of pinch-low-default and wheel-mid-dense on lane 4 show no quest mark appearing: the type marks and indoor quest marks fade (`popInFade`), and the starts glide.

At rest the GL marks match main's within edge pixels, 1440 × 900, `node tools/perf/gl-quest-shots.ts`:

| View | Pixels differing, ratio 1 | Ratio 2 |
|---|---:|---:|
| Quest starts, farthest zoom | 415 (0.052%) | 617 (0.019%) |
| Quest starts, middle zoom | 47 (0.006%) | 95 (0.003%) |
| Tracked quest's objectives | 53 (0.007%) | 144 (0.005%) |
| Selected start | 47 (0.006%) | 111 (0.004%) |

The 4× crops of a start, the selected start's glow and a tracked quest's objectives with their level badges show no difference by eye.

**What is left on OpenLayers' canvas.** By layer (`src/map/layer-order.ts`): the base tiles and the mirror layer under them (z −1), the player marker and its label (z 20.75) and the hovered or selected name (z 23, `HIGHLIGHT_LABEL_LAYER_Z`). Lane 5 measured the player marker and the lit name and kept them on the canvas (below, Lane 5); the map has no routes. The tiles stay with OpenLayers.

## GL renderer, lanes 1–5

The map's canvas drawing moves to WebGL2 in five lanes:

1. Pins, groups and glides: this section's renderer.
2. Place names on GL, fading in over about 150 ms after a zoom lands: the section above.
3. Indoor plans and level badges on GL.
4. Quest markers on GL.
5. The layers left on the canvas measured, the canvas fallback's start glide, the agent bridge checked, a pixel-diff screenshot test in CI, the pop-in counter, and the final comparison: the Lane 5 section below. The map draws no routes, so there was nothing to move for them.

### Lane 3: indoor plans and level badges, 2026-12-15

Measured on the real extract (Velen·Novigrad), harness defaults (4× CPU, Fast 4G, ANGLE D3D11 on an RTX 3080), one run per scenario, main (`80ac575c` with the `glListsMade` and `glAheadMs` counters added, nothing else changed) and lane 3 alternating, three rounds each, medians. Every run was 33–70% machine CPU, mostly 40–46%, so all count as contended; read them as a comparison. The lane 3 build measured predates the per-frame upload limit at rest and the off-screen fade fix (below). The pop-in pass included both. These measurements predate the review changes to row uploads, cache eviction and fades. Lists are pin lists made during the gesture; idle ms is the idle slices' time grouping and listing ahead, which is where main rebuilt every kept list when a level badge changed.

| Scenario | Script ms, main | Script ms, lane 3 | Dropped, main | Dropped, lane 3 | Lists, main | Lists, lane 3 | Idle ms, main | Idle ms, lane 3 |
|---|---:|---:|---:|---:|---:|---:|---:|---:|
| pan-low-default | 1292.1 | 1401.8 | 18 | 17 | 2 | 1 | 41.2 | 35 |
| fling-low-default | 984.9 | 1115.6 | 7 | 7 | 0 | 4 | 2.2 | 60.3 |
| pinch-low-default | 1626.8 | 1903.2 | 23 | 26 | 0 | 3 | 99.7 | 119.1 |
| wheel-low-default | 2668 | 2596.9 | 76 | 72 | 92 | 23 | 334.1 | 199.6 |
| buttons-low-default | 2611.8 | 2418.2 | 99 | 84 | 50 | 2 | 243.3 | 134.5 |
| pinch-mid-default | 2015.1 | 1577.3 | 44 | 36 | 92 | 23 | 280.7 | 140.5 |
| wheel-mid-default | 2265.4 | 1671.5 | 56 | 32 | 92 | 23 | 241 | 156.2 |
| buttons-mid-default | 2453.5 | 2364.9 | 95 | 78 | 41 | 1 | 164.8 | 107.2 |
| pinch-high-default | 1076.3 | 1230.8 | 18 | 19 | 0 | 15 | 45.4 | 170.9 |
| wheel-high-default | 1785.8 | 1718.2 | 43 | 35 | 69 | 39 | 228.5 | 349.5 |
| pinch-low-dense | 3611.1 | 3870.1 | 81 | 94 | 213 | 192 | 1111.7 | 1140.2 |
| wheel-low-dense | 4517.1 | 4553.8 | 187 | 178 | 106 | 130 | 844.6 | 759 |
| buttons-low-dense | 4185.1 | 4213.9 | 213 | 206 | 87 | 51 | 426 | 302.1 |
| pinch-mid-dense | 3575.1 | 3439.9 | 98 | 96 | 99 | 66 | 958.2 | 1009.3 |
| wheel-mid-dense | 4204.8 | 3889 | 143 | 119 | 99 | 75 | 944.6 | 945.6 |
| buttons-mid-dense | 3762.5 | 3851.9 | 172 | 175 | 78 | 35 | 329.9 | 266.5 |
| floor-1 | 221.1 | 245.8 | 10 | 10 | | | | |
| floor-2 | 207.4 | 247.8 | 12 | 13 | | | | |
| floor-3 | 194 | 249.6 | 11 | 13 | | | | |

The middle zoom, where lane 1 left pinch and wheel with default filters 1–4% over main, now costs 22–26% less script than main and drops fewer frames; with default filters every zoom through the plans' limits makes a quarter of main's lists. With All containers on the idle work stays near main's: there a landing across a plan's limit hides or shows the pins on the plans' other levels, which changes the groups, so the layer's new pin set is grouped and listed ahead once (pin sets are kept by content, so zooming back reuses it). The badge changes that made main rebuild every kept list cost nothing in lists now. A floor click costs 25–55 ms more script: the new level's pictures are uploaded and mipmapped in that frame, where the canvas decoded them lazily; the drop counts are the same. At the closest zoom lane 3 spends more idle time (pinch 171 ms against 45, wheel 350 against 229) and pinch 14% more script, dropping as many frames; lane 5 explains it (below, Lane 5, Closest-zoom idle work).

Level picker clicks on the largest multi-level plan, default filters, 4× CPU (scratch probe, counters read 3 s after each click): a click that only changes level badges makes no list (main: 23, every step again), and its badge buffers take under 1 ms; a click that hides or shows pins makes 23 lists in both builds (23–51 ms of listing, 100–170 ms of idle slices), as the groups change.

Pop-ins through the plans' zoom limits, one pass of each build with `PERF_POPIN=1` (main as above), the middle and closest zooms:

| Scenario | Build | Frames | All | Fade | Glide | Covered | Edge | Blink | Untracked | Bare |
|---|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| pinch-mid-default | main | 192 | 15 | 0 | 9 | 0 | 0 | 0 | 0 | 6 |
| pinch-mid-default | lane 3 | 186 | 8 | 0 | 1 | 0 | 0 | 0 | 0 | 7 |
| wheel-mid-default | main | 185 | 21 | 0 | 10 | 4 | 0 | 0 | 0 | 7 |
| wheel-mid-default | lane 3 | 178 | 14 | 0 | 11 | 0 | 0 | 0 | 0 | 3 |
| buttons-mid-default | main | 132 | 649 | 0 | 417 | 191 | 8 | 3 | 16 | 14 |
| buttons-mid-default | lane 3 | 135 | 626 | 0 | 373 | 180 | 5 | 21 | 30 | 17 |
| pinch-high-default | main | 155 | 4 | 0 | 0 | 0 | 0 | 0 | 0 | 4 |
| pinch-high-default | lane 3 | 154 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 |
| wheel-high-default | main | 142 | 19 | 0 | 8 | 1 | 0 | 0 | 0 | 10 |
| wheel-high-default | lane 3 | 171 | 11 | 0 | 9 | 0 | 0 | 0 | 0 | 2 |
| buttons-high-default | main | 146 | 22 | 0 | 8 | 7 | 0 | 2 | 1 | 4 |
| buttons-high-default | lane 3 | 158 | 13 | 0 | 8 | 5 | 0 | 0 | 0 | 0 |
| pinch-mid-dense | main | 165 | 37 | 0 | 27 | 4 | 0 | 0 | 0 | 6 |
| pinch-mid-dense | lane 3 | 148 | 43 | 0 | 25 | 5 | 1 | 0 | 0 | 12 |
| wheel-mid-dense | main | 168 | 145 | 0 | 55 | 72 | 0 | 4 | 0 | 14 |
| wheel-mid-dense | lane 3 | 150 | 140 | 0 | 61 | 68 | 0 | 2 | 0 | 9 |
| buttons-mid-dense | main | 122 | 1636 | 0 | 1005 | 492 | 14 | 3 | 101 | 21 |
| buttons-mid-dense | lane 3 | 147 | 1593 | 0 | 927 | 496 | 19 | 10 | 93 | 48 |
| pinch-high-dense | main | 142 | 2 | 0 | 0 | 0 | 0 | 0 | 0 | 2 |
| pinch-high-dense | lane 3 | 140 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 |
| wheel-high-dense | main | 104 | 85 | 0 | 63 | 14 | 3 | 0 | 0 | 5 |
| wheel-high-dense | lane 3 | 153 | 90 | 0 | 52 | 24 | 1 | 0 | 0 | 13 |
| buttons-high-dense | main | 122 | 89 | 0 | 62 | 7 | 0 | 1 | 2 | 17 |
| buttons-high-dense | lane 3 | 150 | 85 | 0 | 43 | 9 | 0 | 12 | 0 | 21 |

No hit is a fade: in these gestures no landing showed a pin a level had hidden. With default filters lane 3 has as many bare hits as main or fewer. With All containers on the bare hits are container pins (83 × 92 with their glow) and 18 × 18 badges in pairs, as on main, at frames where a split's glide ends within one long frame; their count moves by a factor of two between single runs of the same build, so a difference there needs more rounds than this pass. A first pass uploaded all arrived plan textures in one frame at rest and had 31 bare hits in wheel-high-dense against main's 5, the landing frames running long while the pins glide; uploads are now held to a megatexel a frame at rest too, which brought it to 13.

The dense difference checked over three interleaved rounds after the merge with lane 2 (main `916e84f2` against this branch, `PERF_POPIN_SHOTS=1`, pinch-mid, buttons-mid and wheel-high with All containers): 113 bare hits in 1553 frames against main's 115 in 1498, so the single-pass doubling did not repeat. Per 100 frames, main then lane 3: splits that end within one long frame 3.60 and 3.54; tile-fit drift 2.07 and 2.32; level badges drawn again in place with no visible change in the shots 1.27 and 1.16; quest starts 0.53 and 0.26; other 0.20 and 0. The quest starts are the framed C, M, S and T letters by a start's "!", on the OpenLayers quest layer above the GL canvas, not plan entrances: in both builds a start appears whole at a frame where no marker changes, and its cause is still open. Indoor markers that a level change shows now fade in (docs/ui.md section 6.17).

Plan textures on the card, 1440 × 900 at ratio 1, after 6 s at the view: Novigrad's houses at 0.35 m per px 9.7 MB (69 textures), at the closest zoom 9.5 MB (19), the sewer under it chosen 16.8 MB (70), Kaer Trolde's keep chosen at 0.7 m per px 7.9 MB (41), and Kaer Trolde at 0.2 m per px, its cave pictures at full size, 59.3 MB (23). The 192 MiB budget bounds a long session.

At rest against main (`tools/perf/gl-shots.ts --plans`, 1440 × 900): at ratio 1, 0.19% of the map's pixels differ in Novigrad's houses, 0.036% where their level badges are, 0.195% and 0.053% over the sewer chosen and not, 0.009% at Kaer Trolde and 0.32% inside its keep; at ratio 2, 0.005% to 0.15%. The differences lie along plan outlines and thin drawn lines, where the card's filtering and the canvas's resampling differ; the crops of a house's and a cave's edge, a level badge and an entrance pin look alike. One view moved by 1.3% once, from monster pins that loaded later in one build, and repeated at 0.036%.

### Zoom against the prototype, 2026-12-15

The finished renderer (lanes 1–4) dropped more frames at zoom than the research prototype (`9d93613a`, `dist-gl`): wheel-low-dense 107 against 49, buttons-low-dense 131 against 105, pinch-low-dense 60 against 47. CPU profiles and traces of one run of each build (wheel-low-dense and buttons-low-dense, `--profile`, `PERF_KEEP_TRACE=1`), with switches that left out one feature at a time in a scratch build:

| Build, wheel-low-dense | Dropped | Frame tasks ms | Over 16.7 ms | Idle ms |
|---|---:|---:|---:|---:|
| Prototype | 34 | 2022 | 561 | 173 |
| Main | 132 | 4083 | 2042 | 881 |
| Main without quest marks | 79 | | | |
| Main without indoor plans | 91 | | | |
| Main without quest marks, indoor plans and mirrors | 25 | 2026 | 416 | |

The prototype left out the quest marks, the indoor plans and the mirror layers (`glLeavesOut`). Without them the finished renderer drops fewer frames than the prototype (25 against 34, buttons 41 against 57), and its extra 0.9 s of script is idle work grouping and listing ahead, which drops no frame. The whole gap is the two features the prototype did not draw; the mirrors cost nothing measurable. In main's frames: quest mark builds (`nudgedPoint` and the pin queries under it, 0.77 s with their idle share), pin lists made again (`#makeList`, 0.49 s), and the landings, where the indoor levels change.

What changed:

- **A late portrait no longer voids every build.** Each monster portrait that loads after its plate is drawn bumped one art epoch, and both GL layers keyed their builds on it: a zoom that brings monsters into view loaded about 20 portraits, and each threw away every quest build (made again live, up to 8 times in one landing) and every pin list. The quest marks hold no portrait. The atlas now copies a changed canvas again into its own slot (`Atlas.redraw`, the canvas named by `pinArtLoaded`), and neither layer's key holds the epoch. Per wheel-low-dense run: pin lists 485 → 258 ms, the copies 6 ms.
- **Starts search only the groups that can move them.** A start moves aside of a group of two or more pins. The nudge searched the pin layer's whole index, most of it single pins in a dense layer, once per start and try. It now builds, once per regrouping and quarter-octave step, a grid of the groups of two or more pins (128 px cells, twelve steps kept per layer), and every start's tries read the cells their box touches; each group's ink box is measured the first time a start reaches it. The rule of docs/ui.md 7.2 is unchanged: once per quarter octave, the same spots. A scratch build ran the old `nudgedPoint` over the whole index beside the new one on the real extract, live in wheel-low, wheel-high, pinch-mid and buttons-mid (all) and wheel-low (default), and in a sweep over all 22 steps of every start in view: 0 spots differed, compared exactly, in about 24,000 live and 17,000 swept nudges. `tests/map/features.browser.test.ts` holds the grid to the pin index's own answer on seeded pins, at two rotations, three resolutions and reaches, with groups on the box's edges. Quest builds per wheel-low-dense run 1154 → 887 ms (the tree) → 784 ms (the grid).
- **A landing that changes indoor levels groups the pins once.** The levels the indoor plans draw are worked out as a frame at rest starts, before its layers draw (`src/map/shown-levels.ts`, a `precompose` listener that runs when the view has changed), and handed to the pin layers and the quest marks there. The zoom step's grouping takes the new levels in the same pass (`PinCluster.regroupNextFrame`), so the landing frame draws the new levels at the new zoom, grouped once; before, the frame landed with the old levels and `moveend` grouped the pins again a frame later. `Region` no longer reads the levels: the quest marks are filtered by level in the objective layer (`setObjectiveMarkers` with `MarkerLevels`), and only Go inside on the card and the legend's count read the atom, through `WithShownLevels`, so a landing renders those two instead of the region page. `tests/map/features.browser.test.ts` fails if a landing, set at once or animated, groups the pins twice, or if a frame at the new zoom draws the old levels or the quest mark on the hidden level.

- **Pin layers stack in a fixed order.** The monster layer and the All containers layer shared the pins' z-index, so OpenLayers and the GL layer stacked them in the order their data arrived, and a dense view drew the containers over the portraits on one load and under them on the next (0 to 183,345 px between passes of the same pair). Each pin layer now takes its place in the filter panel's order (`pinStackZ`, `docs/ui.md` 7.2): monsters above containers, as main usually drew them. Five runs of `tools/perf/gl-shots.ts` with this build on both sides, ten loads of the four dense views, differ by 0 px inside the map; only the filter panel's scroll position differs between runs.
- **Counts cross-fade.** A group's count that a glide changes no longer swaps in one frame (`docs/ui.md` 7.2): a part that splits off fades from its old group's count to its own over the glide, and a group that pins join fades its count in over 150 ms after the landing. The captured passes put most bare hits there: buttons-low-dense dropped from about 5 count labels a pass to 1, wheel-low-dense from 43 to 4.
- **A quest start no longer skips its glide.** A landing frame regroups the pins before the quest marks draw, and the one in the round-2 shots took 100–150 ms: the glide's clock, started at the frame's time, had run out by the next frame, so the start stood at its new spot one frame after being drawn at its old one. A glide or fade that a frame more than 17 ms old starts now holds its start state until the next frame (`LATE_MS` in `GlQuestLayer`), as the pins' glides start on the frame after the one that plans them. Debug builds logged every quest frame through 10 captured buttons-low-dense and 5 wheel-low-dense passes: no start was drawn at its new spot before its glide, and none jumped at rest. One pass had a second slow frame (about 100 ms) during a glide, which moved the starts from 55% of their way to the end in one frame; the pins' glides skip the same way there.

Main (`7ab4dc7a`, with lane 5), this build and the prototype (`dist-gl`) alternating, one run per scenario, three rounds, medians; the machine was 15–21% busy (one main pan-mid run 46%).

| Scenario | Script ms, main | Script ms, branch | Script ms, prototype | Dropped, main | Dropped, branch | Dropped, prototype |
|---|---:|---:|---:|---:|---:|---:|
| pan-low-dense | 485.0 | 471.9 | 338.7 | 6 | 7 | 1 |
| pan-mid-dense | 482.1 | 476.9 | 325.8 | 1 | 1 | 0 |
| fling-low-dense | 633.0 | 443.1 | 292.9 | 1 | 5 | 1 |
| fling-mid-dense | 668.4 | 604.3 | 291.3 | 7 | 7 | 0 |
| pinch-low-dense | 2263.9 | 1229.9 | 794.0 | 12 | 5 | 8 |
| pinch-mid-dense | 2484.2 | 2219.1 | 871.6 | 33 | 33 | 12 |
| wheel-low-dense | 2922.3 | 2071.3 | 729.7 | 56 | 27 | 18 |
| wheel-mid-dense | 2519.8 | 1897.8 | 773.5 | 56 | 31 | 26 |
| buttons-low-dense | 2179.6 | 1576.2 | 758.1 | 64 | 39 | 23 |
| buttons-mid-dense | 1858.8 | 1476.3 | 672.5 | 53 | 31 | 20 |

Pop-ins (`popInBare` + `popInUntracked`), three passes of each build with `PERF_POPIN=1`: pans and throws 0 in both; pinch-low 2, 2, 2 on main against 0, 0, 0; pinch-mid 8, 8, 8 against 1, 1, 1; wheel-low 66, 66, 65 against 23, 23, 20; wheel-mid 24, 26, 30 against 0, 1, 1; buttons-low 10, 11, 10 against 3, 7, 3; buttons-mid 11, 10, 9 against 8, 12, 9. In the 15 captured passes the bare hits left are 1 count label and 2–4 pin-sized sprites a buttons-low pass, and 4 count labels, 5–9 badge discs and 8–14 pin-sized sprites a wheel-low pass; the quest log shows none of them is a quest start drawn before its glide, and they are not classified further here.

At rest against main the quest views differ by 0; the pin views by 0 but the dense ones, where main still stacks by load order.

**Pinch-mid.** One profiled run of each build (`--profile`, `PERF_KEEP_TRACE=1`): 3.7 s busy on this build, 3.6 s on main, 56% and 55% of it in the GL pin layer. A pinch crosses a quarter-octave step in most frames, so every crossing groups the step live (`makeCluster`, `clusterGrid`, `visiblePins`, 0.25 s), plans its glide from where the pins are drawn at that moment, often mid-glide (`planGlidesGradually` and `drawnPinsGradually`, 0.2 s), and builds the step's list and glide (`#makeList`, `#makeGlide`, `styleOf`, 0.23 s). Wheel and buttons land on steps grouped and planned ahead at rest; the plans of a pinch start from positions that only exist once the gesture is under way, so making them ahead would change where the glides start. The landing's count fade costs 35 ms of the run. The prototype draws no quest marks, indoor plans or mirrors and keeps no glides of quest starts, which the first profiles in this section put at the rest of the gap.

**What is left against the prototype.** The prototype still drops fewer frames in every zoom but pinch-low (wheel-low 18 against 27, buttons-low 23 against 39, pinch-mid 12 against 33) and runs a third to a half of the script, for the features it leaves out (above).

### Lane 5: what stays on the canvas, the look test and the final comparison, 2026-12-15

**The player marker and the lit name stay on OpenLayers' canvas.** Their cost was measured on the real extract in the GL build (scratch probe that times the two layers' renderers, `prepareFrame`, `renderFrame` and `renderDeferred`, and the map's whole `renderFrame_`; Velen·Novigrad at the middle zoom, 4× CPU, three pans of 30 moves and four wheel bursts of 8 ticks; three runs, which agreed within 10%):

| Case | Gesture | Player marker, ms per frame | Lit name, ms per frame | Whole map frame, ms |
|---|---|---:|---:|---:|
| A save's marker shown and a name lit | pan | 0.36–0.39 | 0.33–0.34 | 3.3 |
| A save's marker shown and a name lit | wheel | 0.27–0.29 | 0.60–0.65 | 4.8 |
| Both layers empty, before lane 5 | pan | 0.12–0.14 | 0.09–0.10 | 2.7 |
| Both layers empty, before lane 5 | wheel | 0.09–0.11 | 0.07 | 3.5 |
| Both layers empty, hidden (lane 5) | pan | 0 (not called) | 0 (not called) | 2.5–2.9 |
| Both layers empty, hidden (lane 5) | wheel | 0 (not called) | 0 (not called) | 3.7 |

At 4× CPU a shown marker and a lit name together take 0.7–0.9 ms of a frame, about a fifth of what the map spends in it, or about 0.2 ms unthrottled; each is one feature. Drawing them on GL would add a third GL path for two one-feature layers with their own rules: the player's arrow turns with the save's yaw and shares one declutter obstacle with its label, the place names keep off both, and the lit name tries four sides until it clears the panels and the player, and must stay above the quest marks' canvas (z 22) while the player stays under it. That is the risk of a look regression for at most 0.2 ms a frame, so both stay. Most of the time neither shows anything: an empty OpenLayers vector layer still clears and composes its canvas in every frame, so lane 5 hides each layer while its source is empty (`src/saves/player-layer.ts`, `src/map/place-labels.ts`), and OpenLayers then skips it.

**The canvas fallback glides quest starts too.** See GL quest marks, Glides, above; `docs/ui.md` section 7.2. Hover, clicks and the N walk read the last painted positions from `glidingStarts` in `src/quests/objective-layer.ts`. A new zoom starts from those positions. The browser test compares hits and the first N stop with the OpenLayers replay between frames, after a reversal and with reduced motion. A separate test brings a start back into view after a frame with no starts.

**The agent bridge with GL drawing.** The bridge's tools (`src/agent.ts`) act through UI SDK parts, search, cards, the journal and the URL, never the map canvas, so where the marks are drawn does not change them, and no map control is drawn on GL. A browser test opens the fixture with WebGL2 drawing the pins and the quest marks (two GL canvases, bytes on the card), then, as an agent, chooses a pin and its name through search and reads the card and the URL back, and opens a quest and reads its journal entry (`tests/agent/agent.browser.test.tsx`).

**GL look test.** `e2e/gl-look.spec.ts` runs in CI with the other end-to-end tests, on the fixture build: for each view it opens the map with the GL layers (and checks that two WebGL2 canvases draw), then with `?pins=canvas` (and checks that none do), waits until two screenshots in a row are alike, and counts the device pixels where a channel differs by more than 24 of 255, inside the map between the side panel and the overview (540 × 800 CSS px), with every element but the map's canvases hidden. Views: pins, plans, names and quest marks at 0.5 m per px; a chosen cave's plan under its pins; groups with counts and level badges at 2 m per px; the save's player marker and label, close and farther out among quest starts; a selected pin's glow and lit name; a hovered group; and a hover spread with its leader lines, each at device pixel ratios 1 and 2. The test checks the device pixel ratio and loads the atlas font before comparing screenshots. Both hover views wait for a hit and a change in a settled 80 × 80 CSS px crop around the pointer. The group must open a card with three rows. The spread must move the pins away from the stationary pointer.

Clean runs differ by 5–12 px at ratio 1 and 8–19 px at ratio 2 (edge pixels where Canvas2D's and the shader's smoothing round apart). The limits of 40 and 80 px leave about three to four times the measured noise. The spread allows 260 and 96 px because the GL line shader and Canvas2D smooth diagonal leader lines differently. Clean runs measured 221 and 56 px, leaving about 40 px for other differences at either ratio. Each kind of regression was built on purpose into a fixture build and run (device px at ratios 1 and 2):

| Break | Views over the tolerance |
|---|---|
| Plans drawn over the pins (`scene.ts` draw order) | pins, plans, names and quest marks 60 / 190; chosen cave 145 / 540; selection glow 60 / 190 |
| Quest marks' canvas under the player marker (z-index) | player marker among marks 167 / 619 |
| Names not drawn | 14 of the 16 runs, 1,213–4,086 px |

The selection glow's view stayed at 12 / 8 without the GL names: its lit name is on the canvas, and no other name is in that view. The production build carries no pin probe since lane 4's review, so the hover views use the fixture's pin spots in CSS px; the 16 runs pass in about 70 s.

**Pop-in counter** (`tools/perf/popin.ts`):

- A blink, a sprite missing for some frames and back at the same spot, is looked for within 250 ms (`BLINK_MS`) instead of 12 frames, so a slow run and a fast one judge the same gap alike: at 60 Hz a 12-frame look-back was 200 ms, and in a run of 40 ms frames it was half a second.
- A sprite drawn fully transparent is left out, on both paths: the canvas hook reads `globalAlpha`, the GL probe reads the sprite’s own opacity, the draw’s fade and alpha, the mask’s fade level and the final layer opacity, including composited layers. A partly transparent sprite counts as a fade (`popInFade`), including a permanently dimmed sprite. This classification alone cannot establish whether it was animating. Before, a name fading in on the canvas was a bare hit.
- The tile fit, which follows the view from frame to frame, now places a tile by its whole image when OpenLayers draws it in a clip rect where two zoom levels overlap, and fits the scale over all shared tiles (least squares), with the offsets as medians. The clip rects had made the fit drift by a few pixels, and every pin at rest then counted as moved. A slow zoom of 30 frames with every tile in alternating clip rects gave 24 false hits before and none now.
- OpenLayers also draws a tile into empty clip rects (zero wide or high); those draw nothing and are skipped. The first pop-in pass of the final comparison placed them as whole tiles, which put a second, wrong copy of the tile in the frame and broke the fit: buttons-mid-default then counted 103–165 bare hits in three passes of the GL build, against 3–4 with the old counter on the same build and 4 with the fix.
- Three tests cover these (`tests/tools/perf.test.ts`); each fails on the counter before the change, and the clip-rect test fails without the empty-rect fix (16 false hits).

**Closest-zoom idle work.** Lane 3's table had pinch-high-default at 171 ms of idle work against main's 45 and wheel-high-default at 350 against 229. Traced on the real extract, at 4× CPU:

- The pinch's extra is not the pinch's. At the closest zoom the first grouping and listing ahead after the page loads runs for about 7 s (24 lists, 225 ms of idle slices). The harness starts the gesture 1.5 s after the network is quiet, so most of that work lands inside the gesture's window. Started after it ends, the same pinch makes no list and spends 41 ms planning glides.
- The wheel's extra is a pin set. The wheel's zoom out crosses the indoor plans' zoom limit, where the plans' pins on other levels show or hide, so the visible pins change (1003 to 1025 at Novigrad) and the layer's new pin set is grouped, listed and planned once: 23 steps, 1.5–5 ms each to group, 23 lists and 156 ms of idle slices in all. The later crossings find the set kept and group nothing. Main did not change the pin set there, as it did not hide those pins by zoom.

Both run in idle slices of 8 ms, between notches and off the frames, so they are left as they are.

**Final comparison, 2026-12-15.** Measured on the real extract (Velen·Novigrad, game build 5.0.0.1145604) with the harness's defaults (4× CPU, Fast 4G, ANGLE D3D11 on an RTX 3080, port 5091, one browser at a time). Before is `0d0834a9`, stage 1 only, with no GL drawing; after is this branch at `1e407be9`, built with `VITE_ATLAS_PERF=1`. Every map scenario, one run each, three interleaved rounds, medians; the machine was 28–64% busy, median 33%. Pop-ins are `popInBare` + `popInUntracked`, with `popInFade` in brackets, from one extra pass of each build with `PERF_POPIN=1` and the fixed counter. `fling-high-default` and `fling-high-all` time out in the harness at the closest zoom (`page.waitForFunction`, 60 s) in most runs of both builds, so their rows lack a before median and the totals leave them out.

| Scenario | Script ms, before | Script ms, after | Dropped, before | Dropped, after | Pop-ins, before | Pop-ins, after |
|---|---:|---:|---:|---:|---:|---:|
| pan-low-default | 1826.2 | 625.9 | 18 | 12 | 1+0 (fade 0) | 0+0 (fade 0) |
| fling-low-default | 1348.9 | 576.3 | 8 | 4 | 2+0 (fade 0) | 0+0 (fade 0) |
| pinch-low-default | 2115.8 | 1314.1 | 50 | 5 | 8+31 (fade 0) | 14+8 (fade 41) |
| wheel-low-default | 2628 | 2011.2 | 92 | 32 | 42+0 (fade 0) | 15+0 (fade 53) |
| buttons-low-default | 2665 | 1807.1 | 113 | 40 | 29+22 (fade 0) | 11+0 (fade 33) |
| flyto-low-default | 486.5 | 409.8 | 22 | 20 | 1+0 (fade 0) | 0+0 (fade 0) |
| pan-mid-default | 853.7 | 576.9 | 3 | 2 | 0+0 (fade 0) | 0+0 (fade 0) |
| fling-mid-default | 810.3 | 708.2 | 11 | 12 | 0+0 (fade 0) | 0+0 (fade 0) |
| pinch-mid-default | 1777.3 | 1548.3 | 39 | 25 | 6+0 (fade 7) | 3+0 (fade 0) |
| wheel-mid-default | 1911.8 | 1402.4 | 50 | 21 | 8+0 (fade 3) | 7+0 (fade 0) |
| buttons-mid-default | 2531.6 | 1633.1 | 102 | 29 | 24+0 (fade 0) | 3+0 (fade 28) |
| flyto-mid-default | 509.6 | 403.5 | 25 | 19 | 0+0 (fade 0) | 1+0 (fade 0) |
| pan-high-default | 786.8 | 757.4 | 13 | 10 | 0+0 (fade 0) | 0+0 (fade 0) |
| fling-high-default | – | 806.8 | – | 13 | 0+0 (fade 0) | – |
| pinch-high-default | 1029 | 1099.4 | 15 | 13 | 0+0 (fade 4) | 0+0 (fade 0) |
| wheel-high-default | 1671.5 | 1428.7 | 47 | 24 | 11+0 (fade 14) | 8+0 (fade 0) |
| buttons-high-default | 1701.5 | 1255.9 | 54 | 27 | 10+0 (fade 7) | 3+0 (fade 0) |
| flyto-high-default | 450.1 | 482.1 | 21 | 23 | 1+0 (fade 0) | 0+0 (fade 0) |
| pan-low-all | 1887.7 | 605.9 | 9 | 2 | 1+0 (fade 0) | 0+0 (fade 0) |
| fling-low-all | 1356.3 | 601.6 | 6 | 3 | 2+0 (fade 0) | 0+0 (fade 0) |
| pinch-low-all | 2046.1 | 1358.5 | 50 | 4 | 2+33 (fade 0) | 14+9 (fade 41) |
| wheel-low-all | 2708.3 | 2019.9 | 99 | 31 | 43+0 (fade 0) | 14+0 (fade 55) |
| buttons-low-all | 2682.2 | 1915.6 | 114 | 46 | 35+22 (fade 0) | 9+0 (fade 38) |
| flyto-low-all | 473.2 | 386.2 | 21 | 19 | 1+0 (fade 0) | 0+0 (fade 0) |
| pan-mid-all | 844.4 | 562.8 | 2 | 1 | 0+0 (fade 0) | 0+0 (fade 0) |
| fling-mid-all | 816 | 661.5 | 10 | 11 | 0+0 (fade 0) | 0+0 (fade 0) |
| pinch-mid-all | 1753 | 1551.9 | 41 | 25 | 4+0 (fade 7) | 3+0 (fade 0) |
| wheel-mid-all | 1894 | 1365.3 | 53 | 19 | 8+0 (fade 4) | 6+0 (fade 0) |
| buttons-mid-all | 2572.1 | 1693.5 | 110 | 36 | 47+3 (fade 0) | 6+0 (fade 20) |
| flyto-mid-all | 499.1 | 399.7 | 23 | 18 | 1+0 (fade 0) | 1+0 (fade 0) |
| pan-high-all | 768.4 | 775.9 | 10 | 10 | 0+0 (fade 0) | 0+0 (fade 0) |
| fling-high-all | – | 743.2 | – | 11 | – | – |
| pinch-high-all | 994.8 | 1054.6 | 15 | 10 | 0+0 (fade 4) | 0+0 (fade 0) |
| wheel-high-all | 1553.8 | 1442 | 43 | 21 | 13+0 (fade 15) | 8+0 (fade 0) |
| buttons-high-all | 1833 | 1250.2 | 59 | 29 | 0+0 (fade 7) | 8+0 (fade 0) |
| flyto-high-all | 446.1 | 468.6 | 21 | 22 | 1+0 (fade 0) | 0+0 (fade 0) |
| pan-low-dense | 2697.4 | 675.8 | 47 | 6 | 0+0 (fade 0) | 0+0 (fade 0) |
| fling-low-dense | 1787.1 | 826 | 48 | 4 | 0+0 (fade 0) | 0+0 (fade 0) |
| pinch-low-dense | 4111.6 | 3310.2 | 221 | 50 | 1+24 (fade 0) | 7+7 (fade 27) |
| wheel-low-dense | 5246.1 | 3816.3 | 295 | 101 | 83+0 (fade 1) | 70+0 (fade 51) |
| buttons-low-dense | 4818.2 | 3316.5 | 278 | 131 | 37+23 (fade 0) | 7+0 (fade 24) |
| flyto-low-dense | 529.1 | 487.6 | 31 | 24 | 0+0 (fade 0) | 0+0 (fade 0) |
| pan-mid-dense | 1486.2 | 597.5 | 8 | 3 | 0+0 (fade 0) | 0+0 (fade 0) |
| fling-mid-dense | 1276 | 790.1 | 17 | 12 | 0+0 (fade 0) | 0+0 (fade 0) |
| pinch-mid-dense | 3151.8 | 3184.8 | 129 | 65 | 14+0 (fade 1) | 8+0 (fade 0) |
| wheel-mid-dense | 3292 | 3241.2 | 136 | 90 | 10+0 (fade 1) | 14+0 (fade 0) |
| buttons-mid-dense | 4790.5 | 2798.3 | 262 | 104 | 86+1 (fade 0) | 15+2 (fade 3) |
| flyto-mid-dense | 549.9 | 475.4 | 33 | 21 | 1+0 (fade 0) | 1+0 (fade 0) |
| pan-high-dense | 970.6 | 801.1 | 14 | 13 | 0+0 (fade 0) | 0+0 (fade 0) |
| fling-high-dense | 813.9 | 787.1 | 16 | 12 | 0+0 (fade 0) | 0+0 (fade 0) |
| pinch-high-dense | 1275.3 | 1881.4 | 26 | 12 | 0+0 (fade 2) | 0+0 (fade 0) |
| wheel-high-dense | 2685.1 | 2922.3 | 114 | 68 | 32+0 (fade 5) | 28+0 (fade 0) |
| buttons-high-dense | 3076.4 | 1975.2 | 135 | 75 | 10+0 (fade 2) | 13+0 (fade 0) |
| flyto-high-dense | 489.3 | 513.9 | 23 | 25 | 1+0 (fade 0) | 0+0 (fade 0) |
| pan-low-tracked | 1244.6 | 553.9 | 4 | 3 | 2+0 (fade 0) | 0+0 (fade 0) |
| fling-low-tracked | 947.8 | 519.1 | 3 | 3 | 4+0 (fade 0) | 0+0 (fade 0) |
| pinch-low-tracked | 1537.6 | 883 | 8 | 3 | 7+7 (fade 0) | 10+7 (fade 10) |
| wheel-low-tracked | 2066.9 | 1363.4 | 53 | 17 | 6+0 (fade 0) | 3+0 (fade 4) |
| buttons-low-tracked | 2022.2 | 1103.8 | 62 | 15 | 11+3 (fade 0) | 8+0 (fade 8) |
| flyto-low-tracked | 386.5 | 310.9 | 17 | 13 | 0+0 (fade 0) | 0+0 (fade 0) |
| pan-mid-tracked | 681.9 | 554.6 | 1 | 2 | 0+0 (fade 0) | 0+0 (fade 0) |
| fling-mid-tracked | 530.3 | 513.8 | 2 | 2 | 0+0 (fade 0) | 0+0 (fade 0) |
| pinch-mid-tracked | 1443.5 | 1260.7 | 18 | 13 | 2+1 (fade 3) | 0+1 (fade 2) |
| wheel-mid-tracked | 1442.2 | 1161.6 | 24 | 17 | 4+0 (fade 2) | 0+0 (fade 2) |
| buttons-mid-tracked | 2126.2 | 1081.1 | 62 | 15 | 7+0 (fade 0) | 7+0 (fade 5) |
| flyto-mid-tracked | 363.4 | 323.3 | 17 | 14 | 1+0 (fade 0) | 0+0 (fade 0) |
| pan-high-tracked | 617.7 | 559.3 | 8 | 1 | 0+0 (fade 0) | 0+0 (fade 0) |
| fling-high-tracked | 479.2 | 452.4 | 8 | 1 | 0+0 (fade 0) | 0+0 (fade 0) |
| pinch-high-tracked | 772 | 672 | 10 | 1 | 0+0 (fade 0) | 0+0 (fade 0) |
| wheel-high-tracked | 1292.8 | 1071.4 | 31 | 13 | 12+0 (fade 53) | 0+0 (fade 2) |
| buttons-high-tracked | 1236.5 | 1009.1 | 33 | 10 | 1+0 (fade 2) | 3+0 (fade 1) |
| flyto-high-tracked | 411.9 | 352.3 | 20 | 16 | 1+0 (fade 0) | 0+0 (fade 0) |

Over every scenario with both medians, script falls from 112.9 s to 82.3 s (−27%) and dropped frames from 3,583 to 1,600 (−55%). Pans and throws at the farthest zoom take a quarter to a half of the script, and no pan or throw pops anything in. Every pinch, wheel and button zoom drops fewer frames, 8–87% as many as before. Bare and untracked pop-ins fall from 634 + 170 to 328 + 34. What the counter files as fades (448 against 144) are the names, type marks and indoor markers that now fade in instead of appearing whole. Script went up at the closest zoom: pinch-high-dense from 1,275 to 1,881 ms and wheel-high-dense from 2,685 to 2,922 ms, each dropping fewer frames (26 to 12, 114 to 68), and pinch-high-default, pinch-high-all and the fly-tos that end at the closest zoom by 5–7%. That is the grouping and listing ahead at the closest zoom (Closest-zoom idle work, above), run in idle slices off the frames.

At rest (`tools/perf/gl-shots.ts`, 1440 × 900, before against after): at ratio 1 the closest zoom differs in 0.005% of its pixels, the middle zoom 0.13% (0.088% with All containers), a selected pin 0.088%, a hovered group 0.087%, a spread 0.069% and the names 0.015%. The farthest zoom differs in 1.5% (0.56% with All containers): since lane 1 (`a826394d`, `docs/ui.md` 7.2) signposts and harbours are drawn above the groups, where stage 1 drew some groups over them.

### The GL renderer, closing summary

The map draws its pins, groups and glides (lane 1), place names (lane 2), indoor plans and level badges (lane 3) and quest marks (lane 4) with WebGL2, in two canvases inside OpenLayers: `GlPinsLayer` at the pins' z-index (18.5), with the plans, pins and names, and `GlQuestLayer` at the quest marks' (22), so the player marker (20.75) stays between them. OpenLayers keeps the view, the interactions, the tiles, the sources and the styles: each GL layer reads the styles OpenLayers would draw and draws them at the same pixels, and hit tests, hover, the N walk and the agent tools read the sources and the last drawn frame, never a canvas. The work moved off the frames: every zoom step's groups, lists and glides are made ahead in idle slices of 8 ms and kept per pin set, names are placed at rest, quest marks are built per nudge step ahead, and a frame of a gesture sets uniforms or draws lists made before. What a zoom changes no longer pops: pins glide, names, type marks and indoor markers fade in over 150 ms, and quest starts glide when a nudge step moves them, on GL and on the canvas fallback alike.

Without WebGL2, after a lost context, after an atlas that fills twice, or with `?pins=canvas`, OpenLayers draws everything as before, and `e2e/gl-look.spec.ts` holds the two paths to the same look in CI. Two one-feature layers stay on the canvas, the player marker and the hovered or selected name, at about 0.2 ms a frame when shown and nothing when empty; the tiles stay with OpenLayers. The diagnostics (`GlStats`, the pin, name and pop-in probes) are only in development builds and builds with `VITE_ATLAS_PERF=1`.

## Test speed

Measured 2026-12-15 on the 8-core, 16-thread development machine (Ryzen 7 9800X3D, Windows 11), one run at a time, with no other Vitest, Playwright or perf process running; a game used about 2.5 cores during many of the runs. `pnpm check` stays one command; CI splits only its test step (below).

### Where the time went

A cold full run on `main` (`3335bc57`) took 374–382 s. The node `unit` project and the parallel browser files were done by about 104 s; the rest was one file at a time: `region-pins` for 16 s, then the 14 `saves` files for 250 s, `tests/agent/agent.browser.test.tsx` alone 77 s. Wall time was two-thirds serial tail. Cold imports in `unit` cost about 200–250 s of CPU in its first 45 s, beside 8 Chromium pages. The slowest browser tests were whole-app journeys of 3–8 s; their fixed waits are short, mostly the 300 ms `quiet()` (155 calls, about 6 s of wall time at 8 workers), which is left as it is.

### What changed, and why it is safe

- **The `saves` files run in parallel.** The comment said test files share one origin, so a save one file stores shows in another. In Vitest 5.1.2 every page of a browser instance gets its own Playwright context (`@vitest/browser-playwright` `dist/index.js` 1386–1407, `browser.newContext` per session), and four probe files run at once each saw only their own `localStorage`, IndexedDB and OPFS entries. Files that run one after another on one page do share its storage; the `saves` files clear it in `beforeEach`, most other files do not. `tests/setup/fresh-storage.ts` now empties `localStorage`, `sessionStorage`, every IndexedDB database and the OPFS root before each browser file. Vitest's own runtime keeps nothing in the page's storage.
- **`region-pins` is queued first instead of in a project of its own.** It needs a fresh tab. A one-file project halved the main project's pages while it ran, because Vitest splits `maxWorkers` pages evenly between active instances (`vitest` `dist/chunks/index.6pLw0FLK.js` 4372–4377). A sequencer extending `BaseSequencer` keeps Vitest's order (failed first, then longest first from the results cache, else largest file first, 7894–7940) and moves that one file to the front, so it gets a newly opened page.
- **A `timing` project for budgets, not storage.** `full-size-manifests` (its main-thread budget), the GL files with frame and build-time budgets (`gl-names`, `gl-pins`, `gl-quests`, `glide-draw`, `pin-motion`) and `objective-layer` (frames counted over a real-time fade) missed on a loaded machine, on `main` too. They run one at a time after the rest, about 23 s. `sequence.groupOrder` is a barrier: the next group starts when every file of the earlier one has finished (6276–6293).
- **`unit` runs with `isolate: false`.** Imports were 59% of the project's cold time. No unit file uses `vi.mock`, and every global stub or fake timer is undone in the file that sets it. The project passed with shuffled files on one worker with three seeds, and with shuffled files and tests on the default workers with two more. Alone and cold it fell from 23.7 to 16.3 s; in a full run it is done by about 29 s instead of 41–52 s. Browser files keep isolation: the agent bridge, i18n and the atoms are module singletons.
- **The agent test is three files.** `agent.browser.test.tsx` (map, filters, search), `agent-panels` (merchants, Gwent, catalogue, journal, saves, language) and `agent-entries` (links, monsters, items, the bridge's names), split by measured time, with shared helpers in `tests/agent/bridge.ts` and the 13 snapshots moved unchanged. Each file has a bridge of its own; the tests already ignored what earlier tests had removed (`offPage`).
- **Tests that read a moving state now wait for it.** Each read a value before the app had settled, which only a loaded run exposed; no assertion, tolerance or timeout changed. `atRest` reads once per drawn frame, since a starved renderer can draw nothing in 50 ms and a sheet it has not moved reads still. The navigation oracle and a `region-pins` test wait until the URL takes the camera after Go inside or a keyboard pan; `save-status` waits until focus is on the list before pressing End; `region-item-browser` centres and hovers again until the list holds still; `spacing-scale` measures the sheet at rest; `region-corner` polls the eased colour; `auto-level` waits for the filter to drop an item; `region-deferred-data` runs idle work that registered after the first flush. One agent test toggled all twelve Filters groups in a row and outran the 15 s test time when loaded; it is now one test for the order and View plus one test per group, the same presses and assertions.
- **`maxWorkers` stayed at 8** (10 since 2026-12-16, see Worker count). Six pages had fewer flaky tests before the fixes above but cost 15–20 s; with them, 8 passed six full runs in a row.
- **CI shards the tests over runners.** Each shard's job fails on its own, so no merged report is needed. On `main` the test step took 643 s of a 4-core runner. How the files are split, and over how many runners, is in [CI shards](#ci-shards).

Checked and left alone: `optimizeDeps.include` already lists the late dependencies, and no run logged "optimized dependencies changed"; Vitest adds every test file to `optimizeDeps.entries` itself. `vitest doctor`'s isolation advice skips browser projects. `fsModuleCache` (on by default, `node_modules/.vitest-cache`) is what makes a warm run 15–25 s faster; agents who clear only `node_modules/.vite/vitest` keep it.

### Before and after

Wall time and the sum of test time (seconds) of the full suite, three runs each. Cold runs start with `node_modules/.vite` and `node_modules/.vitest-cache` deleted. Before is `main` at `3335bc57` (3,913 tests); after has 3,925, the 12 more from the split agent test.

| Workers | Cache | Before wall | After wall | Before test time | After test time |
| --- | --- | --- | --- | --- | --- |
| 8 (default) | cold | 379, 374, 375 | 170, 171, 171 | 1099, 1033, 1046 | 1116, 1112, 1108 |
| 8 (default) | warm | 354, 349, 357 | 157, 158, 157 | 1026, 974, 1031 | 1112, 1120, 1110 |
| 2 | cold | 500, 496, 498 | 362, 365, 364 | 744, 738, 745 | 712, 717, 716 |
| 2 | warm | 498, 497, 465 | 376, 364, 359 | 753, 750, 706 | 747, 726, 713 |

At 8 workers the summed test time rises a little, since the files that ran alone now share the CPU and the twelve per-group tests open the region each; at 2 it falls. Before, five of the six default runs had two to four failed tests, all of them timing (GL budgets, sheets measured while moving, a scrolled list); the six at 2 workers passed. After, all twelve runs above passed, six of them in a row at the default.

The files that left the serial projects, and the tests changed above, ran five times together with six extra busy threads started for it and stopped by their process id. Four runs passed. In one, the keyboard search in `region-pins` flew to the result but the URL did not catch up within the default one-second poll. The test now listens before Enter for the map's `moveend` at a changed centre, then checks that the URL matches the landed camera. The original visibility, history and Back checks still run.

### Browser tests that need no browser

The 2026-12-16 review of `27214346` moved 19 tests to `unit` with their assertions unchanged. Eleven read `AtlasData` through a stubbed `fetch`. Their small responses decode inline in both Node and Chromium. The two projects share `tests/data/atlas-data-fixture.ts` and the fetch helpers in `tests/serve.ts`. Eight more came from files that also render in the browser. They check the cluster split resolution, wheel easing, card position, tile URLs, idle timer fallback, artwork scale, Gwent banners and paired player pins. The timer test explicitly disables `requestIdleCallback` in either environment.

The quest marker badge stays in Chromium because its style reads the page's colours and draws a canvas icon. Large manifest tests also stay there. When `Worker` is unavailable, `decodeManifest` falls back to inline decoding, so matching values alone would miss the worker path.

For the initial move of 11 service tests, three cold runs of the same 3,925 tests took 181–183 s before and 171–173 s after at 8 workers, and 375–379 s before and 358–361 s after at 2 workers. CPU load at the start of the runs fell from about 20% to 8%. That likely accounts for most of the difference, since the 11 tests took only about 0.6 s in Chromium.

### CI shards

Since 2026-12-16 the test jobs run on pull requests and on runs started by hand (`gh workflow run CI --ref <branch>`), not on a push to `main`: work reaches `main` through a local merge after the full check, so on `main` the browser suite only repeated it. A push to `main` runs the `check` job, with the node `unit` project added after `i18n:check`, the build and the end-to-end tests. To get fresh measurements for the list below, start a run by hand.

Measured 2026-12-16 on GitHub's `ubuntu-latest` runners (4 vCPU, so Vitest runs 3 workers).

Vitest's own `--shard` sorts files by a hash of their path and gives each shard the same number of files (`BaseSequencer.shard`, `vitest` `dist/chunks/index.6pLw0FLK.js` 7900–7912). It ignores how long a file takes, so on `main` shard 1 drew `gear-for-level` (about 120 s), `agent-entries` and `spacing-scale` together and ran 4.6 min while shard 3 ran 2.4.

`AtlasSequencer.shard` in `vitest.config.ts` takes the longest file first and puts each file on the shard with the least work so far. It breaks ties by project and root-relative path, then by shard index. The four CI shards ran 259 files, each once.

`tests/shard-durations.json` records seconds to the nearest tenth. A file that rounds to zero counts as 0.05 s so those files spread across shards. A new or renamed file counts as its project's median, or the overall median for a new project. A `timing` file counts three times its duration because the other pages wait while it runs alone. Every process uses the same three-worker estimate from Linux CI, even when Vitest detects a different CPU count. Otherwise runners could disagree about which shard owns a file.

The matrix has four shards. Three balanced shards ran 3.1–4.1 min of Vitest in the run measured, so the slowest test job still ended a minute after the 3–3.5 min `check` job. Four bring the slowest to 3.0–3.2 min, about when `check` ends; a fifth would wait for `check` anyway. Each job also spends about 0.6 min on setup, so the fourth runner costs about one more minute of runner time: 12.2–14.2 job minutes against 12.0–13.3 for three.

Job and Vitest step minutes per shard. "Count" is Vitest's split. The balanced 3-shard run and the first two 4-shard runs used one probe run's durations; the last three use the committed list, the mean of six runs.

| Run | Split | Shard 1 | Shard 2 | Shard 3 | Shard 4 | Jobs, first start to last end |
| --- | --- | --- | --- | --- | --- | --- |
| 49781927482 (`main`) | count, 3 | 5.3 / 4.6 | 3.6 / 3.1 | 3.1 / 2.4 | | 5.3 |
| 49858717372 | count, 3 | 5.2 / 4.6 | 4.7 / 4.0 | 3.1 / 2.4 | | 5.2 |
| 49860844776 | balanced, 3 | 8.7 / 3.8 | 3.8 / 3.1 | 5.1 / 4.1 | | 8.7 (apt stalled in setup) |
| 49860833191 | balanced, 4 | 3.5 / 2.8 | 4.0 / 3.5 | 3.0 / 2.4 | 3.2 / 2.5 | 4.1 |
| 49860838082 | balanced, 4 | 3.9 / 3.2 | 3.0 / 2.5 | 2.9 / 2.1 | 3.3 / 2.7 | 3.9 |
| 49867057555 | balanced, 4 | 3.1 / 2.5 | 3.6 / 3.0 | 3.3 / 2.7 | 3.6 / 3.0 | 3.6 |
| 49868181706 | balanced, 4 | 3.9 / 3.2 | 3.4 / 2.3 | 3.3 / 2.1 | 3.6 / 3.0 | 3.9 |
| 49868765622 | balanced, 4 | 3.3 / 2.2 | 3.6 / 3.0 | 2.5 / 1.9 | 2.8 / 2.2 | 3.7 |

A runner's speed varies by a quarter from run to run, more than the gap between shards, so the list holds the mean of several runs.

To refresh `tests/shard-durations.json` after files have moved or grown, start with an empty `.shard-durations/` and download two or more green Linux CI runs. Use one complete attempt per run so a rerun gets the same weight as the others.

```sh
gh run download <run-id> -p 'shard-durations-*-attempt-<attempt>' -D .shard-durations/<run-id>
node tools/test-shards.ts
```

The tool averages the JSON files under `.shard-durations/*/*/` or the files passed as arguments. It refuses to replace the table with an empty result. The reporter writes only when `SHARD_DURATIONS_OUT` is set. After a successful test step, each job uploads its measurements (environment setup, import and tests, per file) as `shard-durations-<shard>-attempt-<attempt>`. A failed write or upload leaves the test result intact. A missing measurement affects only the balance.

### CI browsers

Measured 2026-12-16 on `ubuntu-latest` (Ubuntu 26.04) with Playwright 1.66.0.

Every job ran `playwright install --with-deps --only-shell chromium`. On image 20261129.15.1, apt added 10 packages (fonts and `dbus-broker`) and upgraded 20 already on the image (D-Bus, Mesa, Pango, ALSA, CUPS). The Azure mirror served them at 0.04 to 15 MB/s: in run 49900352351 one 7.9 MB font package took 88 s. The step took 13 s to 7.0 min per job, and one earlier run stalled on a 403 from `packages.microsoft.com`.

The shared action `.github/actions/setup` caches the `.deb` files from `playwright install-deps chromium`. The key includes image OS and version, runner architecture and locked Playwright version. Run 49921631749 cached 34.5 MiB on 20261129.15.1 and 21.1 MiB on 20261214.36.1. On a hit, the action verifies the file list and hashes. Apt uses an empty index to install that snapshot offline. Both paths check package configuration and dependencies. The headless shell still downloads. All branches can read `main` caches. Pull requests write only to their own merge ref.

| Setup | Runs | Browser setup per job | Jobs (min) | Green runs |
| --- | --- | --- | --- | --- |
| `--with-deps`, as before | 49906339483, 49906386074, 49906433794 | 13–39 s | 2.8–3.8 | 3 of 3 |
| `--with-deps` in the shared action | 49909337366, 49909372835, 49909402964 | 27–49 s, whole action | 3.0–3.8 | 2 of 3 |
| Cached `.deb` files, miss | 49912976003 | 11–19 s apt + 3–4 s shell | 2.7–3.4 | 1 of 1 |
| Cached `.deb` files, initial `dpkg` trial | 49915319805 to 49919734553, 11 runs | 2.2–19.7 s `dpkg` + 2.9–7.0 s shell | 2.4–3.9 | 7 of 11 |
| Shell only, no system packages | 49902707540, 49909323861, 49909360830, 49909392580, and 8 with the shared action | 3–5 s | 2.2–3.6 | 4 of 12 |
| `mcr.microsoft.com/playwright:v1.66.0-resolute` container | 49902702732, 49909350400, 49909382709, 49909413977 | 21–32 s pull, once 452 s | 2.8–11 | 0 of 4 |

Rejected:

- **Shell only.** The image already holds every library the shell links. Without the extra fonts, though, fallback glyphs change and a mixed test string measures 267.31 px instead of 275.31 px. The older D-Bus also stays in place. With that setup, 8 of 12 full runs failed a timing-sensitive browser test, such as the world-view hub card or the agent's item entry. Runs with the packages failed one less often, 5 of 18, so those tests race either way. Each of those files passed alone with and without the packages, so only a full shard shows the difference.
- **Playwright's container.** The image is 1.07 GB compressed, and its pull was no steadier than apt. All four runs failed a browser test.
- **Caching `~/.cache/ms-playwright`.** The shell downloads in a few seconds, and that cache leaves apt in place. Playwright's CI page advises against it for the same reasons: a restore takes about as long as the download, and the system packages cannot be cached that way.

### Worker count

Measured 2026-12-16 on the development machine above, one run at a time, at least two cold and two warm runs per setting. Seconds of wall time; a failed run lists its failed tests.

| Workers | `region-share` fix | Cold | Warm |
| --- | --- | --- | --- |
| 8 | before | 185, 179 (`region-share` view link) | 166, 166 |
| 8 | after | 178, 176 | 169, 165 |
| 10 (default) | before | 168 (`region-share`), 167 (`region-share`) | 155, 156 |
| 10 (default) | after | 168, 169, 166, 168 | 154, 155, 154, 150 |
| 12 | after | 159 (wheel zoom, navigation oracle), 159 | 148 (wheel zoom, `region-shortcuts` Space scroll), 149 |

The `region-share` view link test clicked Copy while the opened quest was still being fitted into view, so the link held the new camera and the URL the old one. It now waits for the camera to move, the animation to finish and the URL to match the camera before clicking Copy. At 12 workers three other timing tests failed in two of four runs, so 12 and above were not tried further.

`maxWorkers` is 10 since 2026-12-16, by the owner's choice. Ten passed eight runs in a row once `region-share` waited, and saved 9–12 s (6%) of a full run. These runs were not measured with a game using cores beside them. A test outside the `timing` project that fails only on a busier machine is treated as a test bug to fix, not a reason to lower the cap; the failures at 12 are being fixed that way.

Local runs do not shard: two shard processes on one machine open Chromium pages side by side, the same as more workers, so the worker count is the one lever.

### Changed tests

Use `pnpm test:changed` for local iteration. It runs `vitest run --changed main` on tests affected by commits since the merge base with `main` plus staged, unstaged and untracked files. Pass filters directly, e.g. `pnpm test:changed --project unit`. For another base use `pnpm exec vitest run --changed <ref>`. Both `pnpm check` and CI still run the full suite.

Vitest follows imports. Three cases need extra rules in `vitest.config.ts` and `tools/changed-graph.ts`.

- Vitest 5.1.2 walks browser tests in SSR. The browser projects add an uncalled dynamic import there for each literal `new Worker(new URL(..., import.meta.url))` so changes inside workers reach their callers. Chromium runs the unchanged client modules.
- Two tests read files directly. Vitest's `experimental.vcsProvider` wraps its Git provider to include `simple-values` for `src/**/*.{css,ts,tsx}` and `test-shards` for `tests/shard-durations.json`, even on deletion.
- Changes to `tsconfig.json`, `pnpm-lock.yaml` or `pnpm-workspace.yaml` trigger the full suite alongside Vitest's defaults and imports of the Vitest config.

When upgrading Vitest, check `pnpm exec vitest list --changed HEAD --filesOnly` with one change at a time. Editing `src/saves/decode.ts` should include `saves/folder` and `agent-panels`. A new TypeScript file under `src/` should include `simple-values` even with a warm cache.

### Tests under load

Found 2026-12-16 by full runs at 12 and 14 workers, some with extra busy threads and other worktrees' suites beside them. Each failure was read before any change.

- **`expect.poll` gave up after 1 s.** Most failures were polls whose state came late: a URL parameter after N or a click, a `moveend` count, a view that stopped interacting. A probe in the N handler showed the key handled and the URL written each time, within 130 ms under load. `expect.element` already waits until the test's own timeout (Vitest 5.1.2 derives it from the test deadline), so the second, tighter bound was a speed check outside the `timing` project. `tests/setup/poll-deadline.ts` sets the default for global `expect.poll` in the `browser` and `scrollbars` test bodies to the remaining time less 250 ms, with a 1 ms minimum. A poll that never succeeds can still report its own failure. For example, with N's URL write removed, the region-quests N test fails at 14.8 s on `expected null to be 'A000…0001'`. The 2–10 s overrides for those waits are gone. The longer save import keeps its 30 s warm-up poll. The `timing` project keeps its own bounds, including the eight glide durations in `pin-motion`. The card test's 150 and 300 ms windows check that a hover card has no delay, so that test moved to the `timing` project as `card-hover-speed`.
- **Hooks and test bodies have separate clocks.** Vitest 5.1.2 starts the test timer after `beforeEach`. The setup uses the public `TestRunner.getSuiteHooks` with Vitest's default stack order to start the clock after setup and clear it before teardown. Each attempt gets the resolved `task.timeout`, including table cases and retries. Shorter explicit bounds still apply. A longer one is capped at the remaining budget. Hooks, concurrent tests and tests with disabled timeouts keep Vitest's defaults. The suite runs tests sequentially within each browser file.
- **An item card pressed after its hover preview gave focus back to the wrong control.** The preview opens the card without its trigger, so UI SDK kept the element focused then (on CI, the Gear for my level toggle) as the return target, and the press did not change it. CI saw it when the hover rendered before Playwright's click. A pressed card now returns to its trigger; a new `gear-for-level` test hovers first and failed five of five times before the fix.
- **Fixed sleeps that guessed at a frame.** OpenLayers sends a map's first `movestart` with its second frame, whenever that comes; `selection` waited 300 ms for it before pinning a card, and a late frame closed the card. It now waits for that first `moveend`. `region-indoor` moved the camera twice with 300 ms between, but a plan's hidden choice is dropped on the `moveend` that leaves it; each move now waits for its `moveend`.
- **An Enter typed before the search results caught up was dropped.** The field filters through `useDeferredValue`, and an Enter while the deferred text still trailed the typed text did nothing, so a fast typist's Enter (and Playwright's, in `quest-journey`) picked no quest. The Enter now waits for the results of the typed text and chooses their first row; a new `search` test presses Enter in the same task as the typing and failed three of three times before the fix. An Enter confirming IME composition leaves the results open. A new query from the keyboard or agent, blur or Escape cancels a pending choice. An empty result consumes it without choosing anything.
- **Keys pressed before the map could answer them.** N steps through the quest starts and pins drawn in view, and the region-quests and navigation-oracle tests pressed it once the page looked quiet, sometimes before the cluster sources had drawn anything. They now wait until the stops they step through are drawn. `region-phone` measured the controls while the sheet was still settling (43.99998 px); it measures once the sheet is at rest.
- **A closed tab's lock request outlived `close()`.** `progress.spec` releases its held progress lock once the other tab is closed. Under load Chromium dropped the closed tab's queued request seconds later (6–31 ms idle, 4–25 s with eight workers and sixteen busy threads), so the lock went to the closed tab and the open tab's write waited past the 5 s expectation. The mark was never lost. The test now waits for the queue to hold no other tab's request before it releases.
- **The unit project's timeout is a hang guard.** The extractor tests only compute; beside Chromium projects on a busy machine one took 43 s that takes 4 s alone. The unit `testTimeout` is 120 s, and the 30 and 60 s overrides are gone.

Full runs after the fixes, each with four extra busy threads on the 16-thread machine and no other worktree's suite running:

| Workers | Runs in a row | Failures | Wall time |
| ------: | ------------: | -------: | --------- |
| 12 | 4 | 0 | 151–158 s |
| 10 | 3 | 0 | 156–158 s |

Two cold runs at 2 workers, with `node_modules/.vite/vitest` removed first, passed too. Vite's dependency log reported that its first scan found every dependency in all three browser projects, so a "Frame was detached" seen once on a cold cache did not come back. The bestiary "northwest fit" failure reported from a run beside other suites did not come back in 20 repeats with sixteen busy threads.
`full-size-manifests`, in the `timing` project, missed its main-thread budgets in one early run at 12 workers with busy threads beside it, and in another lane while other suites ran; it passed in all seven runs above, so its budgets stay.

### Fixed sleeps

Done 2026-12-16 outside the `timing` project. Each fixed wait in a test now waits for the state it stood for:

- **`quiet()`'s 300 ms** became `settled()` in `tests/browser.ts`. It waits for two frames and a task with no DOM, URL or map-frame change, each visible map at rest with a complete frame, and finite animations finished. The test first waits for its own signal, such as a lazy panel's controls or a released file reaching its data atom. A quiet page alone cannot show that a worker, fetch or idle callback has finished. Chromium held an idle callback back for 14 s under load even with the page visible and focused.
- **Clicks on the map** wait for OpenLayers to send `singleclick` or `dblclick` (`clickTold`, `afterClicks`), instead of sleeping past its 250 ms double-click window.
- **Hover, grace and trackpad delays** are held timers (`holdTimers`) that the test runs once the app has started them. **GL fades and the zoom clock** are a held `Date.now` (`holdClock`) that the test moves forward.
- **The save folder:**
  - Each write waits for the clock to pass the file's `lastModified`.
  - The rename replaces one held debounce timer with another. The test runs the survivor.
  - The label pass reads newest first. A label on an older save shows that the reader has passed a truncated or unsupported save.
  - A refresh that waits for the page to show again is detected by the new `visibilitychange` listener it adds.
- **The decoder** waits for the last Worker to be terminated at the spawn limit. The gated tests flush the caller's dispatcher so the queued request starts before they check for a transfer or interrupt the caller.
- **End-to-end:**
  - The GL look check compares screenshots across two frames and checks that no request was in flight or started during the sample.
  - The real journey waits for an optional picture request rather than polling every 50 ms.

Four waits remain in `saves/folder`. Each checks for an absence after a trigger with no completion signal. The unlinked and forgotten folders no longer listen, the hidden observer drops the change, and the second link can publish stored labels before its scan finishes without any reads.

Proof before review, with four extra busy threads:

- Every changed file passed `--repeats 10`. The only exceptions were tests that cannot repeat in one page:
  - Chromium keeps at most 50 history entries, which breaks the history-index tests after about 50 navigations.
  - A cached load skips its loading text.
  - A GL portrait is already decoded on the second pass.
  - The pin-image warning is given once per page.
- The seven files holding those tests passed ten separate runs (194 tests each).
- The decoder test's queued-call case now waits for its last `end` event, which had leaked into the next repeat.

Full runs without busy threads, 10 workers (the default), warm, one at a time:

| Commit | Runs | Failures | Vitest duration |
| ------ | ---: | -------: | --------------- |
| `6b83341e` (before) | 4 | 0 | 154–176 s |
| this change | 3 | 0 | 163–182 s |

The sleeps were short, and most fell on the serial tail, so the run-to-run spread is wider than any saving.
