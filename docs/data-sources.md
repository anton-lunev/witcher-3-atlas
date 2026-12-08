# Game data and evidence

## Reproduce the research

Point the extractor at a user-specified PC game root. The inspected Steam installation has executable file version `5.0.0.1145604` and stores the observed resources under `content/content0`. Record build, bundle and internal depot path on every export. Other builds and DLC layouts need discovery. On the original workstation the previously generated handoff files are in the directory containing this repository, if it is still in its original location:

| Local artifact | Verified contents |
|---|---|
| `witcher-3-map-pins.json` | 1,060 XYZ records across 32 types, including 366 base Velen/Novigrad records and 53 additional records from the Hearts of Stone resource. About 50 KB gzip. |
| `witcher-3-regional-map-tiles.zip` | 838 painted tiles, all 1024 × 1024 pixels. Velen contains levels 0, 2, 3 and 4. |
| `witcher-3-outdoor-minimap-tiles.zip` | 1,610 outdoor tiles across seven world folders. Velen has 585. The inspected outdoor set lacks a Vizima folder. |
| `witcher-3-interior-minimaps.zip` | 1,025 textures, with a median longest edge of 270 px and maximum of 3,828 px. Texture count is not a count of unique places. |

Local examples include `velen-novigrad-overview.jpg`, `werewolf-lair.png` and `clever-clogs-tavern.png`. The original workspace's `work/` has exploratory scripts including `extract_pins.py`, `game_textures.py`, `export_maps.py`, and `inspect_save.py`. They contain machine-specific paths. A fresh checkout can reproduce inputs using the sources below. Keep game archives and player saves outside version control.

| Use | Source and extraction detail | Outstanding work |
|---|---|---|
| Static pins | `game/hub_pins/*.w2em` in startup and expansion bundles. On this build, POTATO70 bundles had 304-byte index records; the CR2W resource contains `mappinsInfo`, `entityName`, `entityType` and `entityPosition`. The teleport destination has a separate position. Downwarren's signpost is approximately (1446.26, −328.70, 9.93). | Keep exact IDs, including whitespace and case, for joins. Resolve public labels and handle source overrides. |
| Raster layers | Read the HCXT footer and texture index from `texture.cache`, seek to selected pages, and decode matching entries under `gui_new/maps`, `gui_new/minimaps` and `gui_new/interiors`, including expansion prefixes. Observed textures used DXT5 or 32-bit raw BGRA. | Calibrate origin, scale, row direction, sparse bounds and padding per layer. Derive missing overview zooms. Generate web images from the original textures for production. |
| Overview and placements | Inspect `game/world.w2am`, `panel_worldmap.redswf`, `hud_minimap2.redswf`, `commonMapManager.ws`, world `.w2w` files, placed `.w2l` layers, `.w2ent` templates and their dependencies. The installed script passes interior position, yaw and texture to the minimap. | Verify continent artwork and hotspots. Resolve placed instance, floor, texture, rotation, footprint, vertical bounds and entrances. Prove the transform with landmarks and overlapping floors. |
| Additional locations | World layers include cave, herb, loot and encounter resources. A Crow's Perch werewolf-lair world layer and a matching named floor texture were observed. | Link by instance references and transforms. A matching filename alone cannot verify the floor or the entrance. |
| Quests | Join `.journal`, `.w2quest`, `.w2phase` and world layers. Verified resource family `sq107` includes the journal, graph, phase and map layers for the vault gate, clue-search area and uncursing circle. | Extract objective IDs, links, radii, branches, conditions and localized strings. These source files were identified; objective placements have not been validated end to end. |
| Locales | 18 files named `{ar,br,cn,cz,de,en,es,esmx,fr,hu,it,jp,kr,pl,ru,tr,ua,zh}.w3strings`. | Map depot codes to browser locale tags, verify the Chinese variants against sample text, and retain untranslated IDs in a coverage report. |
| Progress | Read a user-selected PC `.sav`. A local format-68 sample used SNFHFZLC, LZ4 blocks and a SAV3 stream. Verified `worldInfo/world`, `universe/Player/position` and `rotation`, `CCommonMapManager` tag lists, quest-pin states and journal statuses. In that single sample, 271 of 276 distinct discovered tags matched extracted pin names exactly. | Validate versions independently and preserve unknown IDs and overlapping tag sets. Completion, interior visits, and cross-playthrough selection need explicit evidence. No production watcher or browser decoder has been built. |

## Primary references

- [CDPR minimap generation and interior masks](https://cdprojektred.atlassian.net/wiki/spaces/W3REDkit/pages/51904544/HOW-TO%2BGenerate%2Bminimaps)
- [CDPR quest nodes and journal map pins](https://cdprojektred.atlassian.net/wiki/spaces/W3REDkit/pages/6327742)
- [Community save-format notes for versions 66 and 67](https://github.com/dodojesuslol/w3-quest-tracker/blob/main/docs/save-format.md)
- [Texture-cache implementation reference](https://github.com/Systemcluster/w3edit/blob/main/src/texture_cache.rs)
- [Historical community atlas and earlier pin extraction](https://github.com/witcher3map/witcher3map/issues/103)
