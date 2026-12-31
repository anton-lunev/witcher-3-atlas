# Building the 3D atlas locally

Run from the repository root with Node 26. Set `$game` to the root of the installed PC game. The extractor reads the game and writes local data under `reference/atlas3d`. The following rebuilds all eight worlds and packs them for the app. The 2D test fixtures in `public/` stay unchanged.

```powershell
pnpm run extract --game-root $game --out reference/atlas3d/source
if ($LASTEXITCODE) { throw "Atlas extraction failed" }
node tools/atlas3d/shared.mjs $game
if ($LASTEXITCODE) { throw "Shared texture or tree extraction failed" }
node tools/atlas3d/creatures.mjs $game
if ($LASTEXITCODE) { throw "Creature extraction failed" }
$atlas = Get-Content -Raw -Encoding UTF8 reference/atlas3d/source/atlas.json | ConvertFrom-Json
foreach ($id in $atlas.regions.id) {
  node tools/atlas3d/buildings.mjs $game $id
  if ($LASTEXITCODE) { throw "Building conversion failed for $id" }
  node tools/atlas3d/terrain.mjs $game $id
  if ($LASTEXITCODE) { throw "Terrain conversion failed for $id" }
  node tools/atlas3d/underground.mjs $game $id
  if ($LASTEXITCODE) { throw "Interior conversion failed for $id" }
  node tools/atlas3d/validate.mjs $id
  if ($LASTEXITCODE) { throw "Validation failed for $id" }
  pnpm run scene:pack $id --from atlas3d
  if ($LASTEXITCODE) { throw "Packing failed for $id" }
}
pnpm run dev:local
```

For one region, set `$id` to e.g. `white-orchard` and run the loop body once. The converters also accept the source atlas directory and the output root after the region ID. Buildings come first so terrain can refine heights around structures and use the road surfaces in the same world. The local app reads the pack manifests in `.atlas-scenes`. Use its 3D toggle to enter or leave the scene. Wide views load trees, landmarks and shadow casters first. Extra detail streams in as the camera approaches.

## Creature packs

Run `node tools/atlas3d/creatures.mjs $game` once for all regions. The optional second and third arguments are the extracted atlas root and the output folder (defaults are `reference/atlas3d/source` and `.atlas-scenes/creatures`). Re-run `pnpm run dev:local --no-serve` after regenerating packs to stage the current manifests and shared assets.

The converter checks body parts against journal entity templates where available. Some expansions lack this reference and use an explicit appearance from the game depot. Meshes use a static pose and a stable heading at the spawn location. A pin represents one possible encounter, and the map shows one model for its current bestiary icon. Unsupported entries retain the original icon.

Enable Monsters and zoom in until individual pins separate. A matching pin loads the shared model for that appearance. Surface views exclude indoor spawns. A missing optional pack leaves the pin interactive.

## Review

```powershell
node tools/atlas3d/verify-containers.mjs $game reference/atlas3d/source
node tools/atlas3d/review.mjs $id
node tools/atlas3d/pack.mjs $id
node tools/atlas3d/render.mjs $id
```

The review packer uses the app decoder to read back every chunk and library. Its output under the region's `scene` directory is for inspection. The renderer accepts camera arguments in game metres and degrees. For example, `node tools/atlas3d/render.mjs white-orchard "47,9,169,25,50"` looks at the village with a distance of 169 m, a turn of 25? and a tilt of 50?.

The converter keeps the original mesh for roofs, boards and road signs. For other objects it compares each simpler game mesh against the most detailed surface on a spatial grid. It stops when the next level loses a masked material or fails the surface comparison. Each shared mesh carries placement transforms. Textures are reused across all its instances. The two texture arrays have at most 256 layers each, plus a separate roof texture. For Toussaint only, similar tints of the same texture slice share a layer when needed.

Check `audit.json` for unsupported assets, unparsed streams, transform discrepancies and budget exclusions. An unresolved shape is left out and listed with its source path and instance count. The audit covers candidates from the visible, non-quest layers after filtering. The cap on staged vertex, transform and index bytes defaults to 32 MiB before gzip. Common and large structures get priority. Keep the texture count within the GPU layer limits and check both the exported models and their placements.

`validate.mjs` reads back the packed geometry, material references, cutout flags, transformations and height grids. `review.mjs` renders each exported model twice and writes `Model-review.html` and numbered sheets to the region folder. Inspect the sheets for broken geometry, visible helper boxes and opaque surfaces where cutouts are expected. Check the map at representative landmarks from several angles as well. Isolated models do not establish that assemblies, terrain and water align.

## Regional adjustments

An optional `regions/<id>.mjs` can export the following.

- `plants` selects and groups foliage records. `readPlant` supplies an instanced mesh per group. `paint` runs on blurred ground colours before WebP encoding, so narrow rows can survive in the distance.
- `groundCover` receives terrain material words, elevations, roads, light and the painted RGB image. White Orchard stores the habitat in the upper four bits of each cover byte and light in the lower four. The habitat codes select short grass (1), meadow (2), red and white flowers (3), tilled ground (4), dry grass (5), woodland (6), clover or geraniums (7) and marsh margins (8). Zero leaves the ground clear. Rebuild `shared.mjs` before packing to include the plant cutouts in the tenth surface slice.
- `atmosphere` supplies an optional 256 × 256 RGBA byte grid starting in the northwest. Its channels store lowland fog, dust, wet ground and local mist. It travels in the overview. `canopyFilter(game, region)` returns a predicate on the species path and world coordinates to skip trees already placed as individual models.
- `prepare` initializes source lookups. `placed(item)` may accept or reject a placement before standard filters. `keep` and `include` allow additional paths, `drop` and `omit` remove hidden instances.
- `detail` adds terrain refinement around a list of centres and radii. `grows` filters tree assets, and `treeSpacing` changes their spacing.
- `priority(path, items)` adds a sort weight for a game mesh. Landmark priority starts at 10 million. Each item has `name`, `path`, `file` and a transform `m`.
- `exclude(path, items)` identifies helper meshes specific to a region. Exclusions are recorded.
- `geometryMiB` changes the regional budget. The environment variable `ATLAS3D_GEOMETRY_MIB` overrides it.
- `water` is `{ level: 0 }` for sea level or `false` for dry worlds. For variable elevations use `{ grid: true }` with a 513 × 513 grid of water elevations in metres in `water.f32`, going north from the southwest corner. Use -100000 for dry points.
- `refine({game,region,elevations,rgb,roads})` runs before compression and can write regional corrections. Heights are 2049 × 2049 float metres starting at the southwest. Ground colours are 4096 × 4096 RGB bytes starting at the northwest. Road coverage is 2048 × 2048 bytes from 0 to 5 starting at the northwest. `region` has `dir`, `folder`, `w` (clip map), `x`, `y`, `size`, `low`, `high`, `count` and `res`. The output folder ends with a separator.

The world origin and extent come from each region's clip map. Foliage records carry two signed coordinates in multiples of `world.treeUnit` metres and one byte containing the species group above the six-bit height in thirds of a metre. The shared tree meshes use nearby and distant geometry levels. Vertex material codes use the app's sheet offsets and cutout bit.
