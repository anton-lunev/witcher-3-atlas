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

- `PERF_POPIN=1` hooks `drawImage` on the main map's canvases (`tools/perf/popin.ts`) and adds `popIns` and `popInFrames` to each map scenario. The counter estimates motion from tiles shared by consecutive frames. It counts a sprite when both its current centre and its projected previous centre are more than 48 canvas pixels inside the map and no sprite was within 16 pixels of the previous centre. A frame with tiles but no sprites counts as a possible gap. Frames without a shared tile cannot be compared. `popInFrames` counts compared frame pairs. The log groups hits by sprite size, so overlapping pins or badges can mask a missing pin. Pans and throws should count 0. A zoom also counts the clusters that split or join at a step and glide apart, which a rigid fit cannot follow, so compare a zoom's count with the base build's rather than with 0. Each hit is also sorted by what lay before it, first match wins (`popInCovered`, `popInGlide`, `popInBlink`, `popInEdge`, `popInUntracked`, `popInBare`): a panel or control over the spot; a sprite that moved against the map within 96 pixels in the last four frames, which is a glide landing or a group's badge where its members arrived; the same-sized sprite at the spot up to 12 frames earlier; a spot within 96 pixels of the view's edge; a frame before that shares no tile with its own predecessor, so its glides cannot be seen; and none of those. Only `popInBare` can be a pin that appears with nothing moving near it, and the log prints every hit but the glides. `PERF_POPIN_DUMP=<folder>` writes each gesture's frames and the covered spots there, and with `PERF_POPIN_SHOTS=1` also every frame the compositor shows, as a JPEG named by its page time, to look at the hits.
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

## GL renderer

Every pin layer of the map is drawn by one WebGL2 layer, `GlPinsLayer` (`src/map/gl/scene.ts`), in a canvas of its own inside OpenLayers. The pin layers keep their sources, styles, clustering, selection, hover, spread and hit testing; `ZoomFrozenLayer` hands its drawing to the GL layer (`GL_DRAWS_PINS`) and still builds the clusters each frame asks for. Two ideas come from deck.gl's clustering, without the library: every zoom step is grouped ahead of time, and the glides between steps are planned ahead.

- **Sprites.** Each style image a pin, badge, glow, tick, count box or label draws is rasterised once at its drawn device size through Canvas2D, so its pixels are the ones OpenLayers' `drawImage` gives, and packed into atlas pages of 2048 × 2048 texels with a one-texel gutter (`src/map/gl/atlas.ts`). A full page opens the next, up to four. If a speculative step cannot fit, preparation stops. If the frame being drawn cannot fit, it repacks the atlas once in that frame. If that also fails, OpenLayers draws the pins for the rest of this map's lifetime. A pin is an instanced quad: 32 bytes at rest (position, offset and size in device px, page and texel rectangle, opacity, owner), 40 bytes in a glide (its start too). A layer's list is drawn in OpenLayers' order: by style z-index, then in draw order, then each cluster's styles in turn.
- **Steps grouped ahead.** Once the map rests after its first frame, idle callbacks (`requestIdleCallback`, `setTimeout` where Safari lacks it) group every zoom step of each pin layer, from the current step outward, the neighbours within an octave first, with a target of 8 ms per slice (`SLICE_MS`) checked between batches of 128 pins or clusters (`SLICE_ITEMS`; at 512 one step of the dense middle zoom took 16 ms and overran the slice). A step's list and its selection split are kept by the cluster source (`PinCluster`); its instance buffer is kept on the graphics card. A filter, a layer toggle, a floor, the save's progress, the language's names, the selection or new pins start the work over (the group key or the layer's look version changes). The steps are kept per pin set: the indoor plans show and hide their pins by zoom, and a set of visible pins seen again (the same pins, mode and source) finds its steps, lists and glides kept; the last three sets are kept (`KEPT_PIN_SETS`), and the buffers of the sets not drawn are freed first under the budget; a step not yet ready is grouped and uploaded in the frame that needs it, as before, so nothing is ever blank.
- **Glides planned ahead.** The glides from the current step to every step within an octave (two notches), and from the two neighbouring steps to theirs, are planned in the same idle slices and uploaded once. During the zoom the frame only sets uniforms: the view, the eased progress and the opacity. A pin hidden while a glide runs is masked through an 8-bit texture indexed by its list position. A jump farther than two notches, or a step not yet planned, plans its glide when it lands, as before.
- **Memory budget.** The scene retains at most 48 MiB of instance buffers (`BUDGET_BYTES`). After a live upload it evicts the farthest steps first, keeping the current frame. If that frame alone exceeds the budget it hands drawing to OpenLayers. Velen·Novigrad with All containers on keeps all 23 steps of each of its three pin layers and 60 glides in 4.0 MB at ratio 1 (3.1 MB at ratio 2 from the farthest zoom) and one atlas page; a page is 16 MiB of texture (2048² × 4 bytes), outside the budget, which counts instance buffers.
- **Item view.** Each dimmed layer draws into a shared temporary RGBA8 texture at the canvas size. Its combined image draws at 0.3 opacity, so overlapping pins dim together. Glides draw separately at the layer opacity, matching OpenLayers with decluttered names. The texture is freed when dimming ends and is outside the instance budget.
- **High DPI.** The canvas is the map's size times the map's pixel ratio; sprites are rasterised at that ratio, and positions snap to whole device px at rest as OpenLayers snaps them.
- **Context loss.** On `webglcontextlost` the GL layer drops its buffers, and the pins go back to OpenLayers' canvas for as long as the context is gone; on `webglcontextrestored` it rebuilds its programs, pages and buffers and takes the pins back.
- **Fallback.** Without WebGL2, or when the context fails to start, the pins stay on OpenLayers' Canvas2D path (`src/map/fast-pin-renderer.ts`). `?pins=canvas` forces that path, to compare the two. The GL layer is added only once a map gets its first pin layer, so routes without the map load no GL code at run time.
- **Stacking.** The GL canvas sits at z 18.5 (`GL_PIN_LAYER_Z`), between the indoor plans and the place names. OpenLayers draws the decluttered names (ordinary place names, the player marker, fast-travel and lit names) after the pins into the canvas they share, so they stay over the pins, as on the canvas path. The GL canvas draws highlighted pins (z 20.5) last among the pin layers. Fast-travel names (z 21) and the quest objective layer (z 22) draw above that canvas. Before the fast-travel order changed, measurements against main at rest (1440 × 900, ratios 1 and 2, `tools/perf/gl-shots.ts`) showed that at the middle and farthest zooms with default filters and with All containers on, at most 0.014% of the map's pixels differ by more than 24 of 255 in a channel, along sprite edges; the pin, badge, hovered group, hover spread and selection glow crops are alike. Within a layer the fast-travel pins (signposts and harbours) are made last in each step, so they draw and answer over the groups, as section 7.2 of `docs/ui.md` rules, on the GL layer and the canvas path alike; main makes them first and draws them under the groups. That is the one intended difference from main at rest: at the farthest zoom 0.52% of the map's pixels (All containers on) and 1.49% (default filters) differ, where a signpost or harbour now covers a group's badge; the middle zooms and the crops stay at 0.006% or less (`tools/perf/gl-shots.ts`, 2026-12-15).

`node tools/perf/gl-shots.ts --base <main dist> --gl <dist> --out <folder> [--port 4398] [--only <regexp>]` screenshots both builds at rest at the same views and writes the pixel diff of the map (`shots.json`) and 4× crops of a pin, a group badge, a hovered group, a hover spread and the selection glow. With `PERF_POPIN=1`, the GL layer reports the sprites it draws to the pop-in counter, as the canvas path's `drawImage` calls are.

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
- **Placement at rest only.** At a resting view, once the pins' glide has ended, idle slices (`whenIdle`, 8 ms) build the plan for the zoom step (the travel names' sides, tiers and hubs, yielding every 24 names and every 512 groups), ask the name layers' style functions for each name, then run OpenLayers' declutter rule over the boxes with the player marker's and the hovered name's boxes as obstacles, read from OpenLayers' declutter tree at rest. A gesture or animation cancels pending work. A resting frame publishes a result only if its view and revisions still match. When the plan is already available, for example on hover, that frame can reuse it directly. Moving frames reuse the last GL placement and the selected name's canvas style.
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

- **Parts.** `markParts` (`src/quests/objective-layer.ts`) returns the styles the objective layer's style function draws, each with its role (shape, glow, pin, mark, badge). Images are rasterised through Canvas2D at their device size, as the pins' are (`src/map/gl/templates.ts`, shared with the pin layer), into the layer's own atlas page of 1024 × 1024 texels (4 MiB). The circles are drawn by a distance-field shader, a fill and a line, dashed from angle 0 anticlockwise with round caps, their centre and rim snapped to OpenLayers' half-pixel grid (`SIMPLIFY_TOLERANCE`), so a conditional search area's dashes fall where OpenLayers draws them. A mark's parts are drawn in OpenLayers' order: circles, then images by style z-index, marks by feature uid.
- **Built per nudge step, ahead.** A build made in idle time holds the marks within 1.5 views of the view's centre either way at one resolution. A build made in a frame of a zoom or a landing holds only the view, its 100 px buffer and a quarter view more (`FRAME_MARGIN`); the next idle slices make the resting view's build again at 1.5 views, so a pan rarely needs another. A pan that leaves its build makes the next at 1.5 views. Nudging a start is the costly part: in the first measurement, frame builds at 1.5 views (about nine times the visible area) spent about 1 s of buttons-low-dense in `nudgedPoint` and cost up to 39% more script than main. The steps the nudge rule uses in a zoom (a quarter octave each, an octave either way) are built in idle slices (`whenIdle`, 32 marks between checks) and uploaded, ten kept. A wheel or button zoom lands on a step's own resolution and draws the step's build; the nudge cache keeps twelve spots per start, so the steps built ahead do not push out the resting spots the hit test reads. While the map moves, a build made before the pins regrouped stays valid, as OpenLayers keeps the objective layer's replay through a nudge step (`ZoomFrozenLayer` with the nudge step as its regroup key): the pins change groups on the same quarter-octave grid, and a key with their group revision made the first measurement rebuild the marks in nearly every frame of a zoom (pinch-mid-dense 28% and buttons-low-dense 42% more script than main). At rest a build for other groups is made again, since the nudges follow the groups.
- **Fades.** A part that a new build adds fades in from its first frame over 150 ms (`QUEST_FADE_MS`); a part it drops fades out at rest and holds while the map moves. Parts are matched by the marker (quest, source, kind, floor, spot) and their role, so a new save or a new tracked quest that changes a mark's look swaps it at once. The main build's buffer draws with a mask (`MASK_HIDDEN`) over the sprites fading in; the fading parts draw from their own small buffers at their opacity. The first build of a map, and reduced motion, show at once.
- **Glides.** A part that the new build draws at another spot than the drawn one, a start moved aside or back as the zoom crosses a nudge step, glides from where it is drawn to its new spot over 120 ms (`GLIDE_MS`), with OpenLayers' `easeOut`, from its own buffer of glide records (40 bytes, the start too); the main buffer masks it meanwhile. Before, the start jumped up to about 90 px in one frame of a zoom, which the pop-in counter and lane 3's captures took for a start that appears or goes (Mulbrydale, wheel-high-dense). The canvas path, the fallback, still jumps.
- **Invalidation.** The objective layer's mark revision (markers, art, tokens), its focus revision (chosen quest, hovered start, journal objectives), the pins' group revision, the language, the rasteriser's key (atlas and context generation, pin art epoch, ratio, loaded images), the rotation and the view's limits key every build. The layer's opacity (the item view's 0.3) composes through the same temporary texture as the pins, so overlapping marks dim together.
- **Context loss and fallback.** A lost context unsets `GL_DRAWS_QUESTS`, and OpenLayers draws the marks until the context comes back. A page that fills twice hands the marks to OpenLayers for the map's lifetime. Without WebGL2 or with `?pins=canvas`, no quest layer is made.
- **Pop-in counter.** With `PERF_POPIN=1` the layer reports its sprites as the pins' layer does, those fading in marked `fading`, which the counter files under `fade`.

**What is left on OpenLayers' canvas.** By layer (`src/map/layer-order.ts`): the base tiles and the mirror layer under them (z −1), the indoor plans and their entrance markers and level badges (z 10, lane 3, in review), the player marker and its label (z 20.75) and the hovered or selected name (z 23, `HIGHLIGHT_LABEL_LAYER_Z`). Lane 5 takes the player marker and label, the hovered or selected name, and routing; the tiles stay with OpenLayers.

## GL renderer, lanes 1–5

The map's canvas drawing moves to WebGL2 in five lanes:

1. Pins, groups and glides: this section's renderer.
2. Place names on GL, fading in over about 150 ms after a zoom lands: the section above.
3. Indoor plans and level badges on GL.
4. Quest markers on GL.
5. Routing, the agent bridge, and a pixel-diff screenshot test in CI.
