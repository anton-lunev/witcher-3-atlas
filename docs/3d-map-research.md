# A 3D view of the game world

Feasibility study, 2026-12-29. Read-only probes of installed PC build `5.0.0.1145604` used the atlas's bundle and CR2W readers. Extracted game assets remain local in an ignored reference folder. The packing experiments and synthetic GPU benchmark below measure parts of a proposed renderer. Full atlas performance and visual fidelity remain unmeasured.

## Recommendation

Build an optional 3D view with distance-based detail with a small, lazy-loaded WebGL2 renderer. Use no Three.js, model loader or runtime mesh simplifier. Generate a compact 3D map offline. Keep the existing 2D view and its startup cost unchanged.

Start above the current selection. Let the player tilt toward the horizon, circle a landmark and pull back until the entire region fits. Preserve roof shapes, gaps under bridges, cliffs, forest edges and the skyline. Stop at an aerial view where those shapes still read well. Leave room interiors to the existing floor plans.

Velen and Novigrad share a world. Skellige, Toussaint and the other regions have their own origins and terrain. Keep the Continent as the region selector. Joining the regions into a single continuous landscape would require inventing the intervening terrain and choosing distances. [CDPR's description of worlds](https://cdprojektred.atlassian.net/wiki/spaces/W3REDkit/pages/6325171/HOW-TO%3A%2BCreate%2Ba%2Bnew%2Bworld) agrees with the installed world files.

## What the game contains

The table covers one world directory per atlas region. It excludes winter White Orchard, the engine reference level and supplemental layers outside those directories. Counts include alternative quest states. A mesh placement can be one plank, wall or rock. Tree records refer to assets filed under `/trees/`, including small plants and parts. These counts do not describe distinct buildings or simultaneously visible trees.

| Region             | Terrain width in metres | Full height samples per side | Static sector mesh placements | Tree records |
| ------------------ | ----------------------: | ---------------------------: | ----------------------------: | -----------: |
| White Orchard      |                   2,000 |                        4,096 |                        14,960 |      118,060 |
| Velen and Novigrad |                   8,625 |                       23,552 |                       246,033 |      690,750 |
| Skellige           |                   7,472 |                       16,384 |                       139,567 |      404,293 |
| Kaer Morhen        |                   8,000 |                       16,384 |                        13,685 |      147,368 |
| Toussaint          |                   8,000 |                       16,384 |                       322,404 |      293,336 |
| Isle of Mists      |                   1,868 |                        4,096 |                         2,244 |        8,717 |
| Other Worlds       |                   8,000 |                       24,576 |                         6,414 |       30,381 |
| Vizima             |                   3,600 |                        4,608 |                         2,360 |          920 |

### Terrain and water

Read the `CClipMap` in each `.w2w` with [the CR2W reader](../tools/extract/cr2w.ts). It gives the southwest corner, width, vertical range, tile count and resolution. Its `cookedMipStackHeight` is a ready-made overview. White Orchard has a 1,024 × 1,024 overview and Velen has 736 × 736. Derive the side from the byte length and verify it against the world metadata.

For fine detail, use the first buffer of each `.w2ter`. In the sampled worlds the filename orders the northing tile before the easting tile. Within a tile, the east coordinate varies fastest. Elevation in metres is `lowestElevation + uint16LE / 65535 × (highestElevation − lowestElevation)`. Use the terrain corner and size for indexing, independent of the painted map crop. Keep shared edge samples between adjacent output tiles.

To check alignment, take stored positions of `W3Herb` entities in layers whose paths include `herb`, exclude the outer 1% on each side, and compare their Z with the height at the floored sample coordinates. These are raw placements, including repeats. Median absolute differences were 3.2 cm for White Orchard (1,335 points), 7.1 cm for Velen (14,231), 4.9 cm for Skellige (8,898) and 5.7 cm for Toussaint (5,723). Swapping the filename axes in White Orchard raised the median to 3.87 m. Herbs are a cross-check, not a surveyed reference. Other Worlds had no matching points.

Use the terrain colour and material data for the ground. [REDkit can export heightmaps and colour maps](https://cdprojektred.atlassian.net/wiki/spaces/W3REDkit/pages/6325911/HOW-TO%2BImport%2Band%2Bexport%2Bterrain%2Btiles) for comparison. The outdoor minimap already paints roofs onto the ground and would duplicate buildings. Include separate cliff and rock meshes for overhangs. White Orchard's `locar_water_shape.w2l` contains `CWaterComponent` with world points. Check local water elevations, coastlines, river surfaces and terrain holes against the game before generalising.

### Buildings, bridges and rock formations

Two paths are needed to find the geometry.

1. **Static sectors.** Read `CSectorData` in `.w2l` layers. In the version 8 data sampled, type 1 objects contain a transform and a reference into the sector resource table. Match its resource ID using [the existing FNV-1a helper](../tools/extract/textures.ts) over the depot path with backslashes and no trailing NUL. Every such reference in the table above resolved to a `.w2mesh`. The White Orchard `griffon_castle/bridge.w2l` layer yielded 64 placements of 10 meshes, including arches, decks and masonry. The sampled highest-detail geometry totals 114,082 triangles with repetition.
2. **Entities and their children.** Follow regular mesh components, templates and embedded `streamingDataBuffer` resources. Compose each local transform with its parent. White Orchard's `windmill_village/buildings.w2l` includes a distant windmill mesh with 286 triangles and a detailed assembly of 53 static mesh components with 9,163 triangles. Use one representation at a time. Only three components in this world's layers were explicitly named `CMeshComponent_DistantProxy`. Plan to generate additional distant versions. The sampled `merged_geometry.w2l` entry referred to a shadow mesh.

The geometry probe read quantized positions and triangle indices from `.w2mesh.1.buffer` using each mesh's render chunks, quantization offset and scale. Of 1,221 distinct White Orchard sector meshes, 1,182 passed a first check for nonempty first-level geometry, in-range indices and bounds within 10 cm of the stored box. Those alone would total about 20.9 million triangles if drawn at full detail across all placements. Investigate the remaining 39, including meshes that start on another detail level. Bounds checks do not verify the rendered result.

The current reader accepts CR2W 164. The 2,039 nonempty embedded buffers longer than eight bytes inspected in White Orchard also included versions 156, 159, 161 and 163. Handle older layouts explicitly and report missing objects. Apply the initial layer visibility rules before counting a scene as complete. In particular, avoid showing intact and destroyed versions of the same building together.

### Trees and materials

All 836 White Orchard `.flyr` files could be read as two groups of foliage lists. Each list names a tree or plant resource and contains 24-byte instance records. The first three floats give world XYZ. All 118,060 tree records fell within their declared XY cells. For the 118,008 within the terrain extent, the median absolute difference from the full terrain height was 3.2 cm. Preserve authored Z, especially for vegetation on rocks.

White Orchard's tree records reference 103 distinct assets. Across the installation, 276 of 277 `.srt` files under `/trees/` contained SpeedTree 7 headers. One orange fruit resource used version 6. [Witcher 3 Blender Tools](https://github.com/dingdio/Witcher3-Blender-Tools) supports layers, terrain, foliage and meshes. [Blender SRT Addon](https://github.com/ArdCarraigh/Blender_SRT_Addon) targets SpeedTree 7. Both could serve as visual references. Neither was run in this study. The local prototype reads four models directly, including their leaf cards and textures.

The windmill's distant colour texture was stored inside a 256 × 256 `.xbm` with `TCM_DXTNoAlpha`. Looking it up only in the atlas's existing texture cache missed it. For this aerial view, use a palette of wall, roof, rock and vegetation colours. Bake ambient shading into vertex colours and use a single directional light. Share material textures across meshes, cache shadows and use an alpha cutoff for leaves.

## Lessons from Google Maps and Apple Maps

| Publicly documented behaviour                                                                                                                                                                                                                                                                                                          | What to use here                                                                                                                                                          |
| -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| [Google's vector map](https://developers.google.com/maps/documentation/javascript/vector-map) draws vector tiles on the client with WebGL and adds 3D buildings at closer zooms.                                                                                                                                                       | Send compact coordinates and attributes. Generate simple geometry from them. Keep prominent towers visible from farther out.                                              |
| [Google Photorealistic 3D Tiles](https://developers.google.com/maps/documentation/tile/3d-tiles) stream textured meshes from a root tileset. The [OGC 3D Tiles specification](https://docs.ogc.org/cs/22-025r4/22-025r4.html) describes refinement according to projected geometric error.                                             | Borrow the selection rule. Refine a nearby hillside before a distant one, even at the same camera zoom. Skip the photographic imagery and general-purpose tileset engine. |
| [Apple's detailed city map](https://www.apple.com/newsroom/2021/09/apple-maps-introduces-new-ways-to-explore-major-cities-in-3d/) combines elevation with selected custom landmarks. [MapKit](https://developer.apple.com/videos/play/wwdc2022/10035/) describes elevated roads and managing overlays obscured by buildings and trees. | Spend geometry on recognisable landmarks, bridges and rooflines. Keep a selected pin or quest legible when a building covers it.                                          |
| [Apple's satellite 3D view](https://support.apple.com/guide/maps/explore-immersive-views-mps9a83e0730/mac) uses aerial imagery.                                                                                                                                                                                                        | The game already gives us terrain and placements, so reconstructing surfaces from imagery adds little here.                                                               |

These sources describe product behaviour and public APIs. They do not establish the internal batching, tree representations or GPU backends of the native apps.

## Packing experiments on the installed game

All sizes below are from in-memory gzip level 9 trials. Each region needs only its own overview. The experiments omit buildings, water, ground colours, roads, headers, indices and renderer code. They are partial sizes, not a prediction of the finished download.

| Region             | 129 × 129 terrain and distant canopy, bytes | Occupied canopy cells | Closer vegetation instances | All closer vegetation packs, bytes |
| ------------------ | ------------------------------------------: | --------------------: | --------------------------: | ---------------------------------: |
| White Orchard      |                                      47,929 |                 5,054 |                      25,337 |                            190,925 |
| Velen and Novigrad |                                      37,845 |                 2,383 |                     144,773 |                          1,066,012 |
| Skellige           |                                      30,479 |                 1,093 |                      46,319 |                            346,206 |
| Kaer Morhen        |                                      26,803 |                   532 |                      25,923 |                            183,909 |
| Toussaint          |                                      37,517 |                 2,673 |                      94,432 |                            671,555 |
| Isle of Mists      |                                      27,652 |                   332 |                       1,215 |                              9,019 |
| Other Worlds       |                                      29,477 |                   257 |                       6,067 |                             42,628 |
| Vizima             |                                       1,269 |                    48 |                         273 |                              2,019 |
| **All eight**      |                                 **238,971** |            **12,372** |                 **344,339** |                      **2,512,273** |

**Terrain.** Sample the nearest points of the cooked overview across its first to last sample, then store unsigned 16-bit differences along each row. A shared 129 × 129 grid needs 32,768 triangles. For Velen, doubling to 257 × 257 raised the combined compressed size from 37,845 to 118,815 bytes. The 95th percentile absolute vertical difference from the cooked grid fell from 6.73 to 3.74 m using triangular interpolation. Even the finer grid missed a point by 41.77 m. In Skellige the coarse grid missed a point by 136.76 m. Inspect abrupt steps and boundaries, preserve important ridges and shorelines and add local detail. A uniform grid alone is unreliable for a tilted skyline. The reference here is itself a reduced terrain grid.

**Distant forests.** Bin in-bounds tree records into a 96 × 96 grid, with four bytes per occupied cell for the cell number, centroid within the cell and count capped at 255. Draw each group as a low, opaque 3D crown with an irregular outline. The measurement covers density and position only. Split groups around roads, water and clearings before use. A cell in Velen spans almost 90 m and a single unbroken crown could cover a village.

**Closer vegetation.** Within each detail pack, divide each side into `ceil(width / 8 m)` bins. Keep one source position per occupied bin. The trial ranked broadleaf, conifer, bare wood and brush in that order, then preferred the position closest to the bin centre. Store local XY and regional Z as three 16-bit values, plus a family byte and a scale byte. Sort by cell and compress each pack separately. The largest vegetation section was 100,122 bytes with 13,670 instances in Velen. Shape classification used filename hints and the fourth float as a tentative scale. Verify both before shipping. The source includes low shrubs and vines. Choose representative heights by species and preserve forest edges when tuning the thinning rule.

## Renderer and asset budget

1. **Merge by place.** First simplify buildings into walls and pitched roofs and strip hidden faces and tiny parts. Join nearby static geometry sharing an opaque palette into indexed buffers per spatial block. Keep landmarks, bridge arches and walls recognisable. Merge a castle's individual pieces into one exterior where possible. A whole region in one mesh would force off-camera districts through the GPU. Packing several blocks into one file still allows independent culling.
2. **Reuse by shape.** Generate the four vegetation meshes once in code. Use instanced draws with deterministic variation in height, heading and tint. Keep vegetation buffers on the GPU. Cap active detail by projected size and a triangle budget. Even 13,670 trees at 20 triangles each cost 273,400 triangles in one dense pack. Draw smaller cells as canopies until they occupy enough pixels.
3. **Stream by area.** Start with one overview file per region containing its pack index. Allow up to 4 × 4 detail files each for White Orchard, Vizima and Isle of Mists, and 8 × 8 each for the five larger worlds. This gives **8 + 48 + 320 = 376 data files** before omitting empty cells. The ceiling is a design target. Code chunks are extra. Include terrain, water, structures and vegetation together in each independent binary file. Do not publish a file per model. Use a shared boundary grid, keep coarse geometry until its replacement is uploaded and avoid drawing both surfaces. Cancel stale requests and evict distant buffers.
4. **Stay within hosting limits.** [The validator](../tools/validate-dist.ts) enforces 20,000 files total and 25 MiB per file, matching [Cloudflare's free plan](https://developers.cloudflare.com/workers/platform/limits/). [Static assets return the full file for a range request](https://developers.cloudflare.com/workers/static-assets/billing-and-limitations/). Keep files small even if a larger one fits. The current local build uses fixtures. Verify the total against a real production build. With 376 data files, at most 19,624 other files including code could ship.
5. **Draw on demand.** Reuse the [WebGL2 instancing approach](../src/map/gl/webgl2.ts) and context-loss handling. The current pin renderer assumes a flat view, so add a perspective pass and project visible pins through the same camera. Keep the [camera](../src/map/camera.ts) target and local scale when switching views. Draw on camera changes, tile arrival or UI changes. Stop when idle. Keep the standard atlas available if 3D fails.

### WebGL2 and WebGPU measurement

Synthetic throughput test on this machine, headless Chromium 160.0.8195.19, NVIDIA RTX 3080 via ANGLE D3D11 for WebGL2 and a non-fallback NVIDIA Ampere adapter for WebGPU. Both drew the same static buffer of 4,096 small shapes, 98,304 triangles in total, at 1280 × 720 with depth testing, simple colour shading and no multisampling. Only the number of draw calls changed within each path.

| Median milliseconds per offscreen render | 4,096 draws | 16 draws |
| ---------------------------------------- | ----------: | -------: |
| WebGL2                                   |       0.456 |    0.054 |
| WebGPU                                   |       0.479 |    0.115 |
| WebGPU with a prerecorded render bundle  |       0.271 |    0.104 |

Four warmup batches, then thirteen measured batches of 48 renders per case with rotating run order. Each batch ended with one WebGL pixel read or WebGPU queue completion. The synchronization methods differ. These are throughput measurements with amortised synchronization, excluding presentation, data loading, traversal and labels. They cannot establish interactive frame rate, mobile speed or a universal API ranking.

**Decision.** Batch first. WebGL2 with 16 draws took about one eighth of the time of the 4,096-draw case here. [WebGPU bundles and compute culling](https://developer.chrome.com/docs/modern-web-guidance/guides/performance/large-scene-rendering) are worth revisiting if draw submission or per-object visibility still dominates a real trace after batching. Avoid maintaining two renderers until then.

## White Orchard prototype results

The standalone local experiment lives in `reference/white-orchard/`, a git-ignored folder. Open `White-Orchard.html` directly in a WebGL2 browser. It needs no server and makes no network requests. The source, generated scene and viewer stay on the development machine. Nothing was added to the production build.

The latest conversion reads static sectors, embedded components and included entity templates from White Orchard’s non-quest layers, omitting groups marked hidden at game start. It uses the authored roofs, openings, doors and supports in place of the earlier generated geometry. It decodes position and texture coordinate streams, including the longer vertex records for skinned assets such as the windmill sails. The viewer draws 10,357 placements from 834 shared meshes and 32 cloth shapes. Flags, laundry, tents and market awnings use the resting geometry from the installed collision cache. The converter extracts 307 diffuse textures, including a 1,024-pixel thatch texture. Water in buckets and troughs uses a shared colour. The importer skips helper volumes and blockout geometry, resolves inherited material masks and preserves their cutouts when choosing a level of detail. It stops on missing textures. Straw and certain fabric colours use approximate tints. Decals, moving parts, interior detail, dynamic quest changes, small props and original lighting are incompletely represented.

The converter starts with the most detailed render level available per mesh. It samples the triangle surfaces on a spatial grid and compares each successive game level to the first in both directions. It stops at a failed comparison. The conservative settings protect structural parts and keep roofs, signs and windmill components at full detail. The result uses lower levels on 508 meshes and keeps 100 above the coarsest level available. The runtime culls placements by view, drops small props at distance and draws repeated shapes with instancing. The converter stores the whole region in one local viewer.

The terrain uses the 4,096 × 4,096 derived ground colour map and local height samples spaced about 98 cm apart in 20,717 terrain cells near objects. The forest uses four instanced SpeedTree 7 models. The local converter reads the SRT 07 layouts for dwarf birch, alder and two pine variants, with approximate scale, rotation and tint. It packs 35,269 vegetation records. The nearest and intermediate meshes use the first and last game mesh levels. Each tree blends between levels according to its projected height. Adjacent levels draw complementary pixels to keep the depth buffer working through the transition. For the smallest trees, WebGL renders eight rotations of each intermediate mesh into a small texture when the camera turns or tilts. Panning and zooming reuse these images. This keeps the foliage, tint and lighting consistent across the forest without shipping a separate set of distant textures. Very close trees that obstruct the camera target can be hidden. A single cached shadow map includes alpha-tested foliage. A stationary water plane blends over the gravel bed using depth, viewing angle and surface ripples. It approximates water levels and reflections.

The Pins panel searches and filters 2,537 records. They include 125 map features, 14 trader locations, 107 quest starts and objectives with known coordinates, 64 monster spawns, 906 loot containers and 1,321 herbs. The count includes alternate positions and linked records, such as a landmark and a chest on that site. There is no save-state filtering. Indoor and submerged pins project to the surface. Selecting a group opens its members, and selecting a member centres the camera. Hide all clears the view.

The standalone HTML is 13,670,364 bytes, or 10,042,515 bytes gzipped. This includes the entire region, inline textures, fonts, React, UI SDK and the agent bridge. The one-file experiment exceeds the proposed initial transfer target. A production version should separate overview and close detail and reuse the app's existing dependencies.

Headless Chromium 160 on the development desktop, RTX 3080, 1440 × 900, local file. With all pins enabled, the first frame was submitted 686 ms after navigation began. Six-second orbits over the village, windmill, garrison and full region averaged about 75 FPS with 13.4 ms between animation frame callbacks at the 95th percentile. These are individual desktop runs, subject to display pacing. They measure neither GPU completion nor network loading. The phone layout was inspected in a desktop viewport. Mobile performance is unmeasured.

To rebuild on the development machine from the repository root, use the following PowerShell commands. The extractors read the installed game and write their output under `reference/white-orchard/`.

```powershell
$game = 'F:\SteamLibrary\steamapps\common\The Witcher 3'
node reference/white-orchard/buildings.mjs $game
node reference/white-orchard/extract.mjs $game
node reference/white-orchard/surfaces.mjs $game
node reference/white-orchard/trees.mjs $game
node tools/extract/cli.ts --game-root $game --out reference/white-orchard/source --detail-regions white-orchard
node reference/white-orchard/pins.mjs
node reference/white-orchard/build.mjs
node reference/white-orchard/inspect-models.mjs
node reference/white-orchard/verify.mjs
node reference/white-orchard/review.mjs
```

Open `Site-review.html` from the same folder to inspect 240 sites from two angles, including all 37 haystack locations, buildings, bridges, ruins, tents and signposts. Some objects are hidden by roofs. The model inspection script renders all 866 individual models from two angles in isolation for a separate check. Each image opens the matching map camera with pins hidden. The sites are grouped by proximity and selected by asset family. This visual review cannot establish an exact match with the running game. The verification script checks packed indices, material references and placement data and cross-checks signposts, the notice board, Places of Power and beehives against map features. It exercises the UI SDK bridge, keyboard, pointer panning, pin filters, search, selection and WebGL error state. It checks that the region clusters contain every record exactly once. It records timings for inspection and writes local views without asserting screenshots or timing.

## Follow-up trials

Use White Orchard as a complete region with two detailed test sites. Orbit the windmill to check the distant and close models, trees and shading. Move to the garrison bridge to check the arches, cliffs and water at a shallow camera angle. Pull back to the entire region and return to a selected pin. Check the result against the same locations in the game. Then try central Novigrad for building density and Skellige for long sightlines.

Use these provisional targets for the first trial on a phone, an integrated GPU and the desktop.

- No 3D downloads until the user enters the mode. Aim for 30 KiB gzipped of extra renderer code and 256 KiB of compressed data for a complete first view of one region.
- Aim for 256 KiB per requested detail pack. Simplify dense districts further if they exceed the budget. Record cold transfer size and time until the whole region is visible.
- Aim for a 95th percentile frame time under 16.7 ms on desktop and 33.3 ms on mobile while orbiting, with no continuous rendering at rest. Measure the actual atlas with markers and tile uploads. Reduce the visible detail level first if a device misses its budget.

Keep the experiment local. [CDPR's Fan Content Guidelines](https://www.cdprojektred.com/en/fan-content) welcome community sites, but I found no explicit permission to distribute a downloadable world of meshes and textures in those guidelines or the [User Agreement](https://regulations.cdprojektred.com/en/user_agreement). Follow up on the [distribution review](distribution.md) with CDPR before hosting converted assets. A local build from each player's installation is another delivery option to evaluate.

## In-app baseline before the regional detail pass, 29 December 2026

The [local build](../tools/atlas3d/README.md) uses WebGL 2 and the existing atlas maps, filters, links and pins. See [3D integration](3d-integration.md) for controls, data format and the 2D fallback. Each world loads on entering 3D. The default keeps distant chunks loaded.

| Region | Shared meshes | Placements | Pack MB | Orbit fps |
| --- | ---: | ---: | ---: | ---: |
| White Orchard before field detail | 866 | 10,357 | 9.4 | 60 |
| Velen and Novigrad | 2,503 | 141,567 | 26.9 | 49 |
| Skellige | 1,736 | 72,063 | 20.1 | 60 |
| Toussaint | 2,206 | 185,402 | 24.1 | 43 |
| Kaer Morhen | 591 | 6,997 | 6.9 | 56 |
| Isle of Mists | 242 | 2,266 | 4.0 | 60 |
| Vizima | 209 | 1,720 | 3.2 | 60 |
| Other Worlds | 349 | 5,263 | 5.6 | 60 |

Measurements use game build 5.0.0.1145604. Placements exclude trees. The local scene directories total about 100 MB across eight regions. The largest individual file is 2.56 MB. Per-region totals count repeated shared resources. Both material arrays fit within 256 layers. The largest regions reached their geometry budgets, leaving out 22,959 candidate placements in Velen and Novigrad and 52,488 in Toussaint in addition to ordinary visibility filtering. The validator checks that the budget preserves bridge, signboard, road sign, windmill and roof meshes.

Orbit rates are short samples of animation frame callbacks during nine successive turns in Chromium, 1300 ? 830, with pins on and an RTX 3080 using D3D11. The samples include Novigrad city centre and Beauclair Palace. The test suite ran concurrently. These measurements describe a desktop with data already loaded. Mobile hardware, cold network load and sustained frame times still need separate measurements. The city results miss the initial 60 fps target.

The source converter reads ground colour at each world's starting mip. It draws authored road strips, coalesces level sea cells while preserving sloping rivers, and omits the boundary volume over the Beauclair tournament grounds. Four shared plant families use game meshes, with a tall dead pine in place of the undersized dead shrub. The shader blends near and distant tree representations across a range of apparent heights. Transparent haystack branches and tarp material masks are checked directly in decoded textures. All meshes have two inspection renders. In-world checks sample assemblies and cannot establish visual fidelity at every placement. Cave cuts, quest-only sets, water effects and exact layered material blending remain incomplete.

### Regional ground and air

All eight regions use the same grass sheet and the same distance limits. The high four bits of each cover sample identify a habitat. A 256 × 256 grid in the overview describes local effects. A channel can be empty, for example when an island has mist but no dust. The converter reads the available area triggers, effect placements, ground materials and vegetation records separately for each world.

| Region | How to inspect it | What to look for |
| --- | --- | --- |
| Velen and Novigrad | `1499,-555,215,25,54` and `570,1810,681,323,52` | Deadwood and reeds in Crookback Bog, roof shadows and chimney haze across the city |
| Skellige | `-1620,1400,181,280,55` | Coastal turf below the snowy slopes of Spikeroog, heath, and clear lanes between houses |
| Toussaint | `-300,20,60,20,55` and `-1150,-186,65,225,46` | Vineyard rows, short grass, river bends and translucent falls |
| Kaer Morhen | `-62,-410,78,20,55` | The two pools meet separate banks at the dam. Lake fog follows the valley above sea level. |
| Isle of Mists | `-40,418,113,45,51` | Low mist around the lighthouse and offshore rocks, reeds near the marsh |
| Vizima | `-17,-7,20,225,23` | Formal flower beds, clear paving, ivy, and water in both tiers of the fountain |
| Other Worlds | `-720,-2210,260,60,60` and `1118,-3210,140,60,60` | Red reeds in the dark valley, desert dust, snow around the lighthouse and grass only near the villa |

The cameras use `x,y,distance,turn,tilt` in `tools/atlas3d/render.mjs`. Close plants are thinned or grouped for the atlas. Colour, mist strength and reach approximate the game at map scale. The atlas does not simulate the weather cycle. See [Water motion](3d-integration.md#water-motion) for the idle rendering path.

The eight updated local packs total 109,148,485 bytes. Velen and Novigrad share 2,632 meshes across 245,402 placements plus 104,369 trees in a 31.0 MB pack. Its 508 materials leave little room in the texture arrays. Crookback Bog keeps the individual deadwood models. Elsewhere the converter reuses a slim dead tree scaled to the recorded height.

At Kaer Morhen several wall sections share the high courtyard's pivot. Testing burial there removed 58 placements including the downhill wall and the tower body. The converter now checks the ground beneath each footprint. Inspect the southern wall at `-63,-43,30,0,45` and the tower and drawbridge at `-72,-48,45,320,60`. The resulting pack has 648 meshes and 16,782 placements.

### White Orchard marsh

The White Orchard layer `global_ambient_fx/area_fx.w2l` contains a `fog_lowlands` polygon, three `fog_dust_outdoor` polygons and nine placements of the large rolling fog effect. The atlas uses them to blend static haze across the landscape. The game applies effects around the player. The atlas samples them per visible surface so a single view can span multiple areas. Hue, strength, height falloff and emitter reach are approximations.

In the lowlands, the converter replaces the shared dead pine with the dry forest models and preserves the recorded positions of fallen branches, reeds, cattails and small stones. Marsh plants can root below the waterline. Wetland shading follows low-lying reeds and deadwood. The three collapsed roofs are the game's `thatched_building_destroyed_a` placements in `swamps/swamp_decorations.w2l`. Inspect the causeway at `-317,266,92,0,48` and the drowned house at `-337,284,37,0,52`.

The pack now holds 905 shared meshes and 47,862 placements in 10,490,092 bytes across 13 files. Tall dead trees use tier 3 so the camera can clear obstructions at close range and thin distant stands in a stable order.

### White Orchard fields

White Orchard also has an automatic grass layer. The converter combines the world's species occurrence grids, grass exclusion mask, ground material and slope. The renderer excludes roads and water, then scatters small groups deterministically within each habitat. Individual blades, density and hue are approximate. Only the painted ground remains at long range. Inspect the meadow with `-126,-107,27,10,55` and the lane with `5,6,23,0,54`.

Sixteen plant cutouts share one extra slice of the existing surface texture. Two densities of 12 m tiles fade with distance and draw together in one instanced call. The renderer caches the tiles and submits only those intersecting the view. This pass adds 276,510 bytes to the local pack, bringing it to 10,070,477 bytes across the same 13 files.

The field pass adds 21,487 placements with 16 shared meshes, bringing the region to 882 meshes and 31,844 placements. The pack grew from 9,351,302 to 9,793,967 bytes and still contains 13 files. In the [inspection renderer](../tools/atlas3d/README.md), use `-201,-63,80,0,39` for the ploughed plots, `-97,-79,25,0,43` for the tall grass, and `-111,-58,131,0,48` for the village approach.

In White Orchard the terrain control words `0x222c` and `0x258b` trace plots and strips of lighter soil. The converter uses the dominant direction of adjacent strips in each plot to shade shallow furrows in the ground texture. Their spacing and shading are approximate. An earlier pass planted grass at individual material samples and left broken rows of bright dots.

Plants and stones use recorded foliage locations. Tall grass has its own sampling grid so a plot boundary cannot cut a stand short. A shared 28-triangle mesh uses a cutout made from the game's dry seed heads. Seven oat placements also use this mesh because the original UVs sampled an empty part of the texture. Similar grasses and nettles along the margins share models. The converter quantizes the scale and heading of small clumps and sets their roots just below the refined ground. Multisampled canvases use alpha-to-coverage for cutout edges.

The renderer thins small props gradually over the last 95 m of their 235 m range. Ground squares share an index buffer grouped by 64-cell tiles. The main view skips tiles outside the frustum. The [shadow pass](3d-integration.md#sun-shadows) skips tiles outside the light's projected window. The original tile optimisation reduced average submitted triangles from 2.90 million to 2.79 million per frame during a 300-frame turn above the fields at 1080 × 720 without pins. Frame rates on this machine varied substantially under concurrent GPU load.
