# The 3D view: packs, app and local data

The 3D view is a mode of the region map, not a page of its own. The app draws a region in 3D when its entry in `atlas.json` has a `scene` path. Every other region keeps the 2D map and no 3D control.

Game geometry and textures are never committed. `reference/`, `.atlas-scenes/` and `.local-atlas/` are ignored by Git.

## Run it locally

```powershell
pnpm run scene:pack white-orchard   # reference/ -> .atlas-scenes/white-orchard/
pnpm run dev:local                  # real atlas and packs on http://localhost:5199
pnpm dev                            # back to the fixtures in public/
```

`dev:local` never writes to `public/` or to the source data. It builds `.local-atlas/` and serves that folder as the public directory:

| Path | What it is |
|---|---|
| `.local-atlas/atlas.json` | The source's entry with `scene` added for each region that has a pack |
| `.local-atlas/data` | Junction to the source's `data` |
| `.local-atlas/scenes` | Staged copy of `.atlas-scenes` with shared textures and trees |

Both `dev:local` and prerendering share texture sheets and trees by content hash in `scenes/shared/`. They update the scene manifest names and the references in `atlas.json` together. Copy a matching atlas and scene folder when assembling a build. Per-region source packs stay self-contained. Restart `dev:local` after rebuilding packs to refresh the staged copy.

Scene manifests, binary packs and WebP textures have content hashes and can be cached for a year. The atlas and creature indexes revalidate on each visit.

| Option | Default |
|---|---|
| `--atlas <folder>` | `reference/atlas3d/source` when it has an `atlas.json`, else `reference/white-orchard/source` (2D tiles and quests for White Orchard only) |
| `--scenes <folder>` | `.atlas-scenes` |
| `--out <folder>` | `.local-atlas` |
| `--port <number>` | `5199` |
| `--no-serve` | Writes the folder and stops |

A junction that points elsewhere is replaced. A real directory in its place stops the command and is left as it is. Run `dev:local` again after packing, because a new pack has a new manifest name.

## Add a region

1. Convert it into `reference/atlas3d/<region>/` (`tools/atlas3d/README.md`), with the shared trees and surfaces in `reference/atlas3d/shared/`.
2. Run `pnpm run scene:pack <region>`.
3. Run `pnpm run dev:local` and open `/<region>?tilt=50`.

The region ID, extent, heights, water and counts come from the pack. The additional verified entrance and floor links live in `src/interiors`.

`scene:pack` takes these options:

| Option | Meaning |
|---|---|
| `--from atlas3d` | `reference/atlas3d/<region>`. The default |
| `--from prototype` | `reference/white-orchard`, White Orchard only. Also the default for White Orchard while `reference/atlas3d/white-orchard/world.json` is missing |
| `--source <folder>` | Another input root |
| `--out <folder>` | Another output root instead of `.atlas-scenes` |
| `--chunk-cells <n>` | Chunk edge in height-grid cells. 64 for regions wider than 2,200 m, else one chunk |
| `--range <metres>` | Unload chunks beyond this distance. Off by default, see Chunks |

The output folder is written beside the old one and then replaces it, so a failed run keeps the last good pack.

### From another tool

A converter with its own files calls the packer directly:

```ts
import { readAtlas3d } from "../scene/intermediate.ts"; // or build a SceneSource yourself
import { packScene } from "../scene/pack.ts";

const { manifest, files } = packScene(readAtlas3d("reference/atlas3d", region), {
  gzip: (bytes) => gzipSync(bytes, { level: 9 }),
});
```

`SceneSource` in `tools/scene/source.ts` documents every input. `files` maps file names to bytes, and `manifest` is the name of the manifest among them. `packScene` checks the manifest against the app's schema before it returns.

`readAtlas3d` reads `world.json` (`id`, `x`, `y`, `size`, `treeUnit`, `water`), `map.json`, `buildings.json`, `ground.webp`, `roof.webp`, and `water.f32` when `water` is `{ "grid": true }`, plus `shared/trees.json` and `shared/surfaces.webp`.

## Pack format, version 1

One folder per region. The manifest is `scene.<hash>.json`, and all its paths are relative to it. Every file name carries a content hash, so files can be cached for good. The schema is `SceneManifest` in `src/data/scene-schema.ts`.

| Field | Meaning |
|---|---|
| `version` | `1`. A change that old readers cannot read needs a new number |
| `region` | The atlas region ID |
| `world` | `minX`, `minY` and `size` in metres: the square's southwest corner and edge, in the atlas's world coordinates |
| `relief` | Lowest and highest ground, water or placement origin in metres |
| `overview` | The height grid's `file`, `cells` per side, `heightMin`, `heightStep`, and the sides of the `roads` and `cover` images |
| `patches` | `split`, the parts each refined cell is cut into per side, and `step`, the metres of one unit |
| `water` | `{ "level": metres }`, `{ "grid": true }` for a level per grid point, or absent for a dry region |
| `ground`, `surfaces` | WebP images: the region's ground colour, and the strip of surface materials |
| `materials` | The `roof`, `facade` and `prop` sheets (`size`, `count`, `files`), `roofTint` and optional `roofUnderlay` |
| `libraries` | Model files, each with the number of its `first` model and its `count` |
| `trees` | Optional: the shape `file` and the `species` (`name`, `height`, `span`, `step`) |
| `chunks` | Each `id`, `cells` (west, south, east, north; east and north exclusive), `file`, `libraries` it uses, optional `range` |
| `details` | Optional placement-only chunks with a `tier` of 1 or 2. Their cells coincide with their base chunk. |

### Container

Every `.bin` file is one little-endian container, written by `tools/scene/container.ts` and read by `src/scene/pack.ts`:

| Bytes | Content |
|---|---|
| 0 to 3 | `0x50443341`, the characters `A3DP` |
| 4 to 7 | Header length, `u32` |
| 8 on | Header JSON: `{ "sections": { "<name>": { "type", "offset", "length", "gzip" } } }` |
| after the header | Section bytes. `offset` counts from here in steps of 8, `length` is the stored length |

`type` is `u8`, `i8`, `u16`, `i16`, `u32`, `i32` or `f32`. A section is gzipped only when that makes it smaller.

### Sections

| File | Section | Type | Content |
|---|---|---|---|
| overview | `heights` | `u16` | (cells + 1)² steps over `heightMin`, rows going north from the southwest corner, each row a running difference |
| | `roads`, `cover` | `u8` | Square images, rows going south from the northwest corner |
| | `water` | `u16` | With `grid` water: 0 for dry, else 1 + steps over `heightMin` |
| | `waterSlot` | `u16` | Optional material number for water built into models, from `@water` in `texture-index.json` |
| | `atmosphere` | `u8` | Optional 256 × 256 RGBA grid of independent low fog, dust, damp ground and mist strengths |
| sheet | `<layer>` | `u8` | One WebP image per texture layer |
| models | `models` | `u32` | Three per model: tier, vertex count, index count. Tier 0 draws at every distance, 1 and 2 only closer in |
| | `vertices` | `i16` | Per model six planes: x, y, z in cm, u and v in 1/1024 (running differences), then the material |
| | `indices` | `u16` | Per model a running difference |
| trees | `<n>.near.vertices`, `<n>.mid.vertices` | `u16` | Half floats, nine per vertex |
| | `<n>.near.indices`, `<n>.mid.indices` | `u16` | |
| | `<n>.leaf` | `u8` | WebP |
| chunk | `groups` | `u32` | Two per model used: model number, placement count |
| | `placements` | `i32` | Twelve per placement: three basis vectors × 10,000, then the position in cm |
| | `patchCells` | `u32` | Refined cells as column + row × `cells` |
| | `patchHeights` | `i16` | (split + 1)² offsets per cell from its southwest corner, in `patches.step` |
| | `treeKind`, `treeHeight` | `u8` | Species, and height in the species' `step` |
| | `treeX`, `treeY` | `u16` | 0.1 m steps from the chunk's southwest corner |
| | `treeZ` | `u16` | Optional: 0.1 m steps over `relief.min`. Without it trees stand on the ground |

A chunk leaves out the sections it has nothing for.

A material is a layer number plus 0 for roof, 4,096 for facade or 8,192 for prop, plus 16,384 when the texture cuts holes.

### Sun shadows

The renderer projects both the camera target and potential casters along the sun onto the same plane. The midpoint of the regional height range is only used to encode depth. In high-relief worlds such as Toussaint, centring the shadow map at that midpoint could move the whole valley outside its bounds.

The shadow window follows the camera in 36 metre steps up close and quarter-window steps further out. At close range it spans 192 metres, about 4.7 cm per texel at 4096 or 9.4 cm at 2048. The depth bias scales with that footprint. Ground tiles, models and trees outside the projected window skip the pass. The two closest window sizes also cast shadows from dense grass clumps in all viewing directions. The finer grass receives shade and uses the clumps for its cast shadow.

The depth map survives camera rotation and idle water updates. Loading geometry, moving the window, changing its resolution in world space or entering a new nearby grass area invalidates it.

Camera and shadow passes keep separate placement buffers so rebuilding a shadow map can leave the camera's visible batches intact. Both passes use bounding spheres transformed with each placement, including shear and nonuniform scale. When a distant mesh collapses several faces onto the same three vertex indices, the two-sided renderer keeps the first copy. Distinct texture seams retain their own indices. The original close mesh and the distances where detail changes stay the same.

### HDR output

The first 3D frame uses standard range. On a display reporting `(dynamic-range: high)`, the scene requests a WebGPU device asynchronously. It enables HDR only when the WebGL drawing buffer supports RGBA16F and the WebGPU canvas confirms extended tone mapping. The [WebGPU presentation mode](https://developer.chrome.com/blog/new-in-webgpu-129#hdr_support_with_canvas_tone_mapping_mode) lets highlights exceed SDR white. Browser support, system HDR settings and the display determine the brightness you see.

The shaders retain extended sRGB values through water reflections, sunlit snow, cloud edges and interior lighting. The brightest channel sets the roll-off for all three channels to preserve hue. Idle water keeps a floating-point backdrop and coverage mask. One GPU copy presents the completed frame, including any open floor. The pin canvas and interface keep their normal range.

Changing displays or losing the presentation device returns control to the same WebGL scene. For manual checks, pan across water, let it settle, open a floor and switch HDR off and on. The original map and pins should stay aligned. A standard screenshot cannot establish the peak brightness of the physical display.

### Clouds and atmosphere

Each region has a cloud base, an overcast setting and a limit on how much of the landscape the clouds can obscure. Skellige and the Isle of Mists get lower, heavier cloud than Toussaint. These are artistic settings. The region's packed atmosphere grid still controls the local mist, marsh tint and warm areas.

At low angles the sky and the terrain fading into it sample the same sky colour along the viewing ray. A high veil and a lower bank of cumulus share the existing noise texture. Above the cloud base, the viewing ray intersects a layer fixed in world space. The surface samples its shadow along the sunlight direction. High ridges emerge through the layer and pins render above it. The clouds shift with the camera and stay still at rest, so they require no idle frames or extra texture downloads.

### Fog and firelight

The atmosphere grid includes the game's environment volumes at Fyke Isle and Crookback Bog and waterfall emitters in White Orchard. A sample along the line of sight uses the sun's depth map to shade the mist. Fog strength, scattering and spray radius approximate the authored effects.

After extracting the regional inventories and buildings, run `node tools/atlas3d/fire-lights.mjs GAME_DIRECTORY` to refresh the light coordinates. Each record holds three centimetre coordinates, a fixture kind and the distance in metres where the light disappears. The export includes only verified lit templates matched to placed meshes. Visible lights share one depth-tested draw. The glow is static and does not illuminate neighbouring surfaces.

### Ground detail across zoom levels

The renderer expands the packed cover byte into four filterable channels for light, green cover, dry cover and woodland. Each blends independently as the camera pulls back. The dry tint fades into mud at water level. At 1,024 × 1,024 this costs an extra 4 MiB of GPU memory including mipmaps. The pack stays the same size.

The ground and water share a 256 × 256 RGBA noise texture generated on the device (about 341 KiB including mipmaps). The painted terrain gets a small, bounded contrast adjustment against a coarser level of the same image. The road mask gets less distortion than the surrounding ground to preserve narrow tracks.

Grass, soil, tracks and shorelines share a triangular grid in world space. Each corner picks an offset and flips from the noise texture. The three samples blend with squared barycentric weights, so both sides of an edge agree. Continuous texture gradients keep the mip level stable across patch boundaries. The same sampler breaks up stone, dirt and timber underground.

Cliffs blend three projections according to the surface normal. Two slices of the noise texture interpolate with elevation to vary the rock strata and snow edge on vertical faces. Flat ground skips the cliff samples, and dry ground well above the water skips the shoreline samples.

Grass clumps use two scales of interpolated noise shared at tile boundaries. Tree width, rotation and tint use different parts of the same placement seed across the mesh and distant image. A weathering layer varies the brightness of roofs and masonry in world space without moving their texture coordinates.

### Water motion

Wind and current bend the swell, chop and fine ripples in world coordinates. The shader filters each scale by the area a pixel covers. Deep water obscures the bed so the ground texture does not show through offshore. Terrain depths, shorelines and pin heights stay fixed. Fountains and modelled rivers reuse the visible instances and the water triangles of each mesh. Those triangles skip the opaque pass so you can see the bed below.

While moving, the normal scene draw advances the waves. After 180 ms at rest the renderer checks a WebGL visibility query. When water is visible, it saves the opaque scene and a depth-tested coverage mask on the GPU. Idle updates draw the saved background, the water grid and any visible water meshes. The scene and pin layer keep their normal update schedule.

The update ceiling is 24 Hz, or 15 Hz on small screens. Reduced motion, hidden maps, inactive tabs and views at or beyond 620 metres stop the idle loop. No extra texture files are downloaded.

The water shader samples depths on the refined terrain grid. Chunk loads and evictions update only their portion of that texture. The grid falls back to the overview if the refined side exceeds 4,096 samples. The Velen grid uses about 4 MiB of GPU memory and adds no files to the pack. Wave directions vary in world space, and fine crests fade when they become smaller than a pixel.

### Mountain relief and horizon

The exporter compares game elevations against the two triangles of each overview cell. Deviations of at least 75 cm above sea level qualify for refinement. It gives priority to large errors near mapped objects and keeps up to 14,000 extra cells per region. These use the existing chunk format and add at most 756,000 bytes of uncompressed cell and height data. On Skellige the sample spacing drops from 14.59 m to 3.65 m on these slopes.

At low viewing angles the renderer fills uncovered pixels with sky using the same camera rays as the map. The silhouettes of distant mountains and open water fade toward the sky colour along each ray. Local weather stays separate from this distance fade.

### Model streaming

Large regions can provide an optional `preview` file for each base model library. The scene builder uses the existing simplification levels up to 115 cm at the largest placement scale, keeping water meshes intact. It only publishes previews for libraries of at least 8 KiB when they save over 30% compressed. Smaller regions and older manifests use the original libraries.

The loader chooses one version per shared library across the visible chunks. When any visible chunk comes within two focal lengths of the camera, it requests the original. The preview stays visible until the replacement is ready. This reuses the terrain and placement transforms, and zooming out again keeps the loaded originals. A failed preview request falls back to the full library.

### City detail

Velen and Novigrad use additional index ranges for dense static geometry, including medium-distance props. At load time, up to three workers group vertices by material in 12, 20, 28, 36, 46, 60, 80, 115 and 170 cm cells. Each level reuses the original vertex buffer and must save more than 15% of the previous index count. Each placement's distance and scale limit the cell width to 0.75 physical pixels, or 0.45 for medium-distance props with cutout textures to preserve fine silhouettes. Close views and mixed water meshes keep the original triangles. If workers are unavailable, the upload path computes the same ranges locally.

During a pan or zoom with fixed view axes, a margin around the camera lets nearby frames reuse instance buffers and vertex array bindings. The margin expands visibility and keeps the detail needed at the nearest possible camera position. Distance-dependent thinning still updates on zoom. The renderer checks the oldest of two outstanding GPU fences without waiting. If it is still busy, the next frame uses the latest camera for both geometry and pins. The final view is always submitted. Refined ground is culled in groups of 16 × 16 cells, with 64 × 64 cells for coarse ground.

During a pan, the renderer keeps the current shadow map visible while it draws the next one in batches. It switches when the new map is complete. A newly loaded chunk invalidates the shadow map even when the camera stays inside the same window. Distant casters use the same detail limits measured in shadow texels. Dense structures compute shadow coordinates from the fragment's world position, saving three interpolated values per vertex. The second depth texture uses up to about 64 MiB on desktop or 16 MiB on small screens. These optimisations add no downloadable assets.

### Dungeons

Go inside keeps the camera orientation for caves and buildings. The floor picker, shortcuts and shared links use the same floor IDs as the flat map. Return to surface clears the floor and selection.

The overview can point to a separate regional interior library. Opening the first room requests that file. It stores each model once with centimetre vertex deltas and triangle index deltas. Each plan references its range in a single compressed stream of model numbers and placement transforms. Older libraries with a separate stream per plan still load. Only the selected level is transformed and uploaded. Leaving or changing level releases its GPU buffers.

The renderer uses the same camera for the surface and the cutaway. It clears surface depth before drawing the selected rooms at their game coordinates. The game floor pictures and trigger heights limit the cut. A verified storey without artwork uses its stored footprint for clipping. For mapped floors without matching geometry the original floor image is shown flat. Zooming out or panning away restores the landscape and surface markers.

When opening a floor, the camera checks the chosen entrance against the terrain and visible map area. It can move and turn to clear an obstruction. The camera height and cutaway fade together, with an immediate switch for reduced motion. A resolved copy of the ground lets foreground buildings and trees fade along the sightline without dimming the rest of the map. In the cutaway, walkable faces and low props take depth priority over steep walls where they overlap on screen. The slope and object height tests are approximations.

The exposed rock between a cave and the terrain is an illustration. It follows a smoothed contour of the clipped mesh and fades out within eight metres to keep neighbouring rooms visible under mountains. Cutaway materials reuse the regional textures. Light, occlusion and any floor backing inside a house are approximations. Individual placements can belong to a particular quest phase.

### Chunks

On a direct 3D visit the hidden 2D layers defer their WebGL contexts until first use. The 3D shaders compile while the overview, textures and tree shapes download. Browsers with parallel shader compilation can process input while linking finishes.

The chunk under the camera target and its libraries start alongside the artwork when they have no range limit. After the first draw, up to six chunks load concurrently in order of distance from the eye. The loader tests the camera frustum against each chunk's horizontal extent and the region's elevation range. It leaves room for overhanging structures and panning, drops queued requests outside the new view and keeps distant chunks in sight even at low angles. Closing a region cancels pending downloads and worker jobs and releases decoded bitmaps, including those that arrive late.

The packer groups models used by the same set of chunks. To limit the number of requests, it merges small groups with the library that would add the fewest uncompressed bytes across the affected chunks. Each model is stored once. Base libraries allow one file per populated chunk or two per 4 MB of mesh data, whichever is greater. Each detail tier budgets one file per MB of mesh data.

`scene:pack` sets `splitDetails` to separate tiers 1 and 2 into their own placement files and libraries. The renderer shows tier 1 at camera distances up to 550 m and tier 2 up to 235 m. The loader also requests a tier if a shadow window could include it at the nearest distance that shares the bake. All terrain refinements, tree batches and tiers 0 and 3 stay in the base chunks. Older packs without `details` load as before.

Without `range` every chunk stays loaded, so distant forests and landmarks never disappear. With it, a chunk loads within that distance of the eye and unloads at 1.4 times it, and everything in it disappears, trees and landmarks included. Until there is separate overview geometry, use `range` only where memory requires it.

## In the app

| Part | Role |
|---|---|
| `src/state/url.ts` | `tilt` turns 3D on, `turn` is the heading |
| `src/scene/SceneControls.tsx`, `SceneMode.tsx` | The controls and notices (`docs/ui.md` section 6.31) |
| `src/scene/controller.ts` | Loaded on first use. Takes over the map's drawing and gestures, and gives them back |
| `src/scene/load.ts`, `pack.ts`, `library.ts`, `terrain.ts` | Reads packs, chunks and heights |
| `src/scene/renderer.ts`, `shaders.ts` | WebGL 2 |
| `src/scene/pins.ts` | Draws the atlas's own pin layers over the scene |
| `src/scene/dungeon.ts` | Builds a cutaway from the chosen floor and frames it on a level change |
| `src/scene/detail.ts` | Derives distant geometry from the loaded index and vertex data |
| `src/map/atlas-ol-map.ts` | Lets the rest of the app ask the map for pixels and places in either mode |

The OpenLayers map stays mounted and keeps the centre and resolution, so filters, selection, search and links need no 3D version. No pack file and no renderer code is requested until 3D is on.

### Camera

The camera looks at the ground under the 2D map's centre, from the distance at which one CSS pixel there covers `res` metres. Switching modes therefore keeps the place and scale. The lens is `LENS` in `src/scene/camera.ts`, and the angles are limited in `src/scene/view.ts`; tilt goes from 0 to 71 degrees. Close to the ground the eye rises over a slope behind it.

## Limits

- WebGL 2 is required. Without it the 2D map stays.
- A sheet has at most as many layers as the GPU allows per texture array. WebGL 2 guarantees 256, and the sheet offsets allow 4,096.
- A chunk is at most 6,553 m wide, because tree positions are 16-bit.
- Heights, water included, span at most 6,500 m in steps of 0.1 m.
- Without a mapped floor there is no cutaway. The 3D interior view shows one level at a time.
- Without `range` a large region is wholly in memory.
- The extractor produces a 2D atlas. Stage the packs with `node tools/scene/local.ts --no-serve` and include the staged atlas, data and scenes in the build before prerendering. `tools/validate-dist.ts` checks the scene files referenced by the atlas before deployment.
