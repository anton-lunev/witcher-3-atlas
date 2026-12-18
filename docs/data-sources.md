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
| Locales | 18 files named `{ar,br,cn,cz,de,en,es,esmx,fr,hu,it,jp,kr,pl,ru,tr,ua,zh}.w3strings`. | Map depot codes to browser locale tags and retain untranslated IDs in a coverage report. Decoded on 2026-12-07: container version 164 with UTF-8 text, about 97,000 strings and 17,100 keyed strings per locale. `cn` is Simplified Chinese and `zh` is Traditional Chinese, checked on four place names. Arabic text is stored as presentation forms (U+FB50–FDFF, U+FE70–FEFF) in 99.5% of Arabic strings, with transliterated names in parentheses: apply compatibility normalisation for search (NFKC before tokenising, NFKD in the fold) and verify rendering. This installation has no `dlc/` folder: Hearts of Stone and Blood and Wine text is in the same `content/content0` tables. The container layout is described under Text tables below. |
| Progress | Read a user-selected PC `.sav`. A local format-68 sample used SNFHFZLC, LZ4 blocks and a SAV3 stream. Verified `worldInfo/world`, `universe/Player/position` and `rotation`, `CCommonMapManager` tag lists, quest-pin states and journal statuses. In that single sample, 271 of 276 distinct discovered tags matched extracted pin names exactly. | Validate versions independently and preserve unknown IDs and overlapping tag sets. Completion, interior visits, and cross-playthrough selection need explicit evidence. The decoder is described under Save files below; no production watcher has been built. |

## Primary references

- [CDPR minimap generation and interior masks](https://cdprojektred.atlassian.net/wiki/spaces/W3REDkit/pages/51904544/HOW-TO%2BGenerate%2Bminimaps)
- [CDPR quest nodes and journal map pins](https://cdprojektred.atlassian.net/wiki/spaces/W3REDkit/pages/6327742)
- [Community save-format notes for versions 66 and 67](https://github.com/dodojesuslol/w3-quest-tracker/blob/main/docs/save-format.md)
- [Texture-cache implementation reference](https://github.com/Systemcluster/w3edit/blob/main/src/texture_cache.rs)
- [Historical community atlas and earlier pin extraction](https://github.com/witcher3map/witcher3map/issues/103)
- [Community text-table reader, used as the layout reference](https://github.com/gitsang/the-witcher-3-dual-sub/blob/main/w3dualsub/w3strings.py)

## Game build

The build number is the `FileVersion` text in the version resource of `bin/x64_dx12/witcher3.exe`. To read it without a resource parser: find the UTF-16LE text `FileVersion` followed by a NUL, move to the next file offset that is a multiple of 4, and read UTF-16LE text up to the next NUL. On this installation the value is `5.0.0.1145604(Build Machine)`; the atlas records the part before the bracket. Checked on 2026-12-07. The numeric version in the same resource reads 5.0.17.31492, which is the same number split into 16-bit halves (17 × 65,536 + 31,492 = 1,145,604). Not verified: older builds, which keep the executable in `bin/x64`.

## Text tables

Layout of a `.w3strings` file, little-endian. A TypeScript decoder written from this description read all 18 tables on 2026-12-07 with strict UTF-8 decoding and no errors. The layout and the key-to-magic table follow the community reader listed under Primary references; the versions, keys and counts below were read from this installation.

| Part | Size | Content |
|---|---|---|
| Magic | 4 bytes | `RTSW` |
| Version | u32 | 164 on this build, with UTF-8 text. 162 and 163 are the older UTF-16LE layout and were not seen |
| Key, high half | u16 | High 16 bits of the language key |
| String count | variable | First byte holds 6 bits and a continuation flag `0x40`; each later byte holds 7 bits and a continuation flag `0x80` |
| String index | 12 bytes each | `id XOR magic`, offset, length. Offset and length are in bytes for version 164 |
| Key count | variable | Same encoding |
| Key index | 8 bytes each | Hash of the localisation key, `id XOR magic` |
| Buffer length | variable | Same encoding |
| Text buffer | | Each string, obfuscated |
| Key, low half | u16 | Low 16 bits of the language key, the last two bytes of the file |

- The language key selects a constant called magic. Text is XORed byte by byte: start with `k = (magic >> 8) & 0xFFFF`; for each byte XOR it with the low byte of `((length + 1) * k) & 0xFFFF`, then rotate `k` left by one bit within 16 bits.
- A key of zero means magic is zero and the file is not obfuscated.
- The hash in the key index is computed from the localisation key's UTF-8 bytes: start at 0, and for each byte multiply by 31, add the byte and keep the low 32 bits. It is not combined with the magic, so a key has the same hash in every table. Checked on 2026-12-08 against `en`, `pl` and `ar`: `map_location_downwarren` hashes to `0x91D5F73C` and leads to string 1079710, "Downwarren". Each key leads to its own ID: the English table has 17,191 keys and 17,191 distinct IDs.

| Table | Language key | Magic |
|---|---|---|
| `ar`, `br`, `cn`, `esmx`, `kr`, `tr`, `ua` | `0x00000000` | `0x00000000` |
| `cz` | `0x24987354` | `0x21793217` |
| `de` | `0x75886138` | `0x42791159` |
| `en` | `0x43975139` | `0x79321793` |
| `es` | `0x18796651` | `0x42387566` |
| `fr` | `0x23863176` | `0x75921975` |
| `hu` | `0x42378932` | `0x67823218` |
| `it` | `0x45931894` | `0x12375973` |
| `jp` | `0x54834893` | `0x59825646` |
| `pl` | `0x83496237` | `0x73946816` |
| `ru` | `0x63481486` | `0x42386347` |
| `zh` | `0x18632176` | `0x16875467` |

- Each table held between 96,978 and 97,899 strings and between 17,116 and 17,215 keyed strings. Keyed strings are names, titles and interface text; the rest is mostly dialogue.
- Quest titles were not among the keyed strings in a spot check (`Family Matters`), so they must be reached by ID from the journal files.
- Not verified: the UTF-16LE layout of versions 162 and 163, and other game builds.

**Shipped locales** (since 2026-12-11, `tools/extract/locale-tables.ts`). The extractor finds every `content/content0/*.w3strings` and every expansion's `dlc/<name>/content/*.w3strings`, which older builds kept apart (this installation has none); `mods` is never read. A file name maps to its locale tag by the plan's Task 6 table, in any letter case (`EN.W3STRINGS` is `en`); any other name is an unresolved `text-table` row in the coverage report and is not read. An expansion table only adds the IDs and keys the base game's table lacks; an ID the base table holds with an empty text takes the expansion's text. Every table found is decoded and its fallbacks counted under the coverage report's `locales`, but only the tables of `SHIPPED_TABLES` are written: English and Russian, by the owner's ruling of 2026-12-11. Each shipped locale's `strings/<tag>.<hash>.json` and `strings/items-<tag>.<hash>.json` hold exactly the string IDs of English's two files; an ID the table lacks, or holds empty where English has text, keeps the English text and is a fallback. `tools/validate-dist.ts` checks that every listed locale holds the English IDs in the same two files and that no tag is listed twice; `tests/extraction/locale-tables.test.ts` checks that `SHIPPED_TABLES` are the app's `locales` in `src/i18n/settings.ts`.

| Measure | Build 5.0.0.1145604 |
|---|---|
| Fallbacks, strings file / item strings file | `ru` 0 / 1 (1076984 "Key to katakan lair"); all 18: `ar` 1 / 2, `hu` 1 / 1, `pl` 1 / 3, `cz`, `de`, `fr`, `zh` 0 / 2, `esmx` and `kr` 0 / 0, every other table 0 / 1. The strings-file fallbacks are 1086308 (`ar`), 1061003 (`hu`) and 1205770 (`pl`); the item ones are mostly 1062564 "Patrol Gone Missing - Reward" and 1076984 |
| Russian text | 10,014 of the 10,025 shipped IDs (99.9%) contain Cyrillic; 7 are the same as English, all Latin names such as "Veni Vidi Vigo". Quest titles with Cyrillic: base 278 of 280, Hearts of Stone 26 of 26, Blood and Wine 83 of 83 |
| Shipped `en` + `ru` | 2,495,550 bytes, 720,960 gzip (level 9); the largest file is `ru` at 1,465,691 bytes, 372,021 gzip; `en` is 913,812, 316,527 gzip |
| All 18, if shipped | 20,138,882 bytes, 6,415,728 gzip; the largest is `ar` at 1,745,886 bytes (presentation forms take three UTF-8 bytes) |

## Bundles

Layout of a `.bundle` file in `content/content0/bundles`, little-endian. Read on 2026-12-07 from build `5.0.0.1145604` with a reader that listed and decoded every entry in all 31 bundles; each decoded entry matched its recorded length and CRC-32. The older community description of the format has 320-byte records with a timestamp; this build's records differ, as below.

A bundle is a 32-byte header, an index of 304-byte records, then the data.

| Header field | Offset | Size | Content |
|---|---|---|---|
| Magic | 0x00 | 8 | ASCII `POTATO70` |
| File size | 0x08 | u64 | Equals the real file size |
| Index size | 0x10 | u32 | Size of the index in bytes. Entry count is this divided by 304 |
| Unknown | 0x14 | u16 | `5` in every bundle |
| Data offset | 0x16 | 8 | `32 + index size`. Not where the first entry is in every bundle; use each entry's own offset |

| Index record field | Offset | Size | Content |
|---|---|---|---|
| Path | 0x000 | 256 | Depot path, UTF-8, NUL-terminated, zero-filled |
| Hash | 0x100 | 16 | One value per distinct path. Function unknown; not needed for reading |
| Offset | 0x110 | u64 | Absolute file offset of the stored bytes |
| Size | 0x118 | u32 | Uncompressed size |
| Compressed size | 0x11C | u32 | Stored size |
| CRC-32 | 0x120 | u32 | Of the uncompressed bytes |
| Compression | 0x124 | u32 | `0` stored as is, `1` one zlib stream. No other value occurs in this build |
| Unknown | 0x128 | 8 | Zero in every record |

- To read a file: find the record whose path matches, read `compressed size` bytes at `offset`, inflate if the compression is 1, then check the length and the CRC-32.
- Depot paths are lower case with backslash separators. Two entries are not ASCII.
- A path occurs at most once in a bundle, but 39,900 paths occur in more than one bundle. Every copy records the same size and CRC-32, and 404 sampled paths were byte-identical, so any copy will do.
- Entries are padded to 16 bytes in most bundles and to 32,768 in `bumpers.bundle`; a reader that uses absolute offsets does not need to know.
- Expansion content is inside the same folder of bundles under `dlc\ep1\` (Hearts of Stone) and `dlc\bob\` (Blood and Wine) depot paths, mostly in `ep1.bundle`, `bob.bundle` and `world_bob_*.bundle`.
- `content/metadata.store` is a catalogue of bundle names and depot paths. A reader does not need it.
- The game's scripts are not in a bundle: 1,524 `.ws` files are loose under `content/content0/scripts`.

| Count | Value |
|---|---|
| Bundles | 31 |
| Entries | 365,864, of which 177,093 stored and 188,771 zlib |
| Distinct depot paths | 292,506 |
| Pin resources (`.w2em`) | 9: seven under `game\hub_pins\` in `startup.bundle`, one in `ep1.bundle`, one in `bob.bundle` |
| World files (`.w2w`) | 10 |
| Placed layers (`.w2l`) | 34,627 |
| Entity templates (`.w2ent`) | 36,388 |
| Journal entries (`.journal`) | 1,442: 1,211 under `gameplay\journal`, 156 under `dlc\bob`, 55 under `dlc\ep1`, 20 in other add-ons |
| Quest graphs (`.w2quest`) and phases (`.w2phase`) | 168 and 873 |
| Area map definition (`.w2am`) | 1: `game\world.w2am` |

- Every file with one of those extensions starts with `CR2W` once decoded.
- References: [WolvenKit bundle reader](https://github.com/WolvenKit/WolvenKit-7/blob/main/WolvenKit.Bundles/Bundle.cs), used as the starting hypothesis and for the names of compression codes 2 to 5 (snappy, doboz, lz4).
- Not verified: compression codes 2 to 5, which no entry in this build uses; the hash function; the meaning of the two unknown fields; which copy the game prefers for a duplicated path; mod or `dlc/` folder bundles, which this installation does not have.

## Texture cache

Layout of `content/content0/texture.cache`, little-endian. Read on 2026-12-07 from build `5.0.0.1145604` (31,256,462,724 bytes, cache version 7). A reader walked all 25,487 entries and 100,388 chunks, reproduced the footer checksum, and decoded all 3,473 map, minimap and interior textures. Sample tiles were viewed: north is up, text reads left to right, and red and blue are not swapped.

The file has no header. Its parts are found by walking back from the end.

| Part | Position | Size |
|---|---|---|
| Data pages | Start of file | `used pages` × 4,096 |
| Chunk-offset table | After the pages | `offset count` × 4 |
| Path table | After that | `path table size` |
| Entry table | After that | `entry count` × 52 |
| Footer | Last 32 bytes | 32 |

| Footer field | Offset | Size | Content |
|---|---|---|---|
| Checksum | 0 | u64 | FNV-1a 64 over the three tables in file order |
| Used pages | 8 | u32 | Number of 4,096-byte data pages |
| Entry count | 12 | u32 | |
| Path table size | 16 | u32 | In bytes |
| Offset count | 20 | u32 | Number of u32 values in the chunk-offset table |
| Magic | 24 | 4 | ASCII `HCXT` |
| Version | 28 | u32 | 7 |

| Entry field | Offset | Size | Content |
|---|---|---|---|
| Hash | 0 | u32 | Function unknown; not needed |
| Path offset | 4 | i32 | Into the path table. Paths are ASCII, lower case, backslash-separated, NUL-terminated |
| Page | 8 | u32 | Data starts at `page × 4096` |
| Compressed size | 12 | u32 | Sum of the entry's chunks, headers included |
| Uncompressed size | 16 | u32 | All mips of all slices |
| Unknown | 20 | u32 | Always 16 |
| Width, height | 24, 26 | u16 each | Of the largest mip |
| Mip count | 28 | u16 | |
| Slice count | 30 | u16 | 1 for plain textures, 6 for cubes |
| First chunk-offset index | 32 | i32 | |
| Chunk-offset count | 36 | u16 | Number of chunks minus one |
| Unknown | 38 | u16 | Always 1 |
| Timestamp | 40 | u64 | Zero for most entries; above 2^53 in 8,138 entries, so a reader that turns u64 values into numbers skips it |
| Format | 48 | u8 | `8` BC3 (DXT5), `13` BC2 (DXT3, some item icons), `253` raw RGBA, 8 bits each in the order R, G, B, A. Others exist and are not used by the atlas |
| Unknown | 49, 51 | u8 each | |
| Cube flag | 50 | u8 | |

- A texture is one or more chunks. A chunk is a 9-byte header (u32 compressed size of the zlib stream, not counting the header; u32 uncompressed size; u8 chunks remaining) followed by one zlib stream.
- The first chunk starts with the largest mip. Every map, minimap and interior texture has one mip, one slice and one chunk, so the inflated chunk is the image.
- BC3: 16 bytes per 4 × 4 block, 8 of alpha then 8 of colour; image bytes are `ceil(width / 4) × ceil(height / 4) × 16`. BC2 has the same size: 8 bytes of explicit alpha, 4 bits per pixel in row order with the low nibble first, then the same colour block. Raw: `width × height × 4`, no row padding. Rows run top to bottom.
- The path's extension is the source asset's, not the encoding: a `.jpg` path holds BC3 blocks.
- The earlier note that raw textures are BGRA was wrong for this build: the order is R, G, B, A.

### Tile naming

| Group | Path | Count | Size and format |
|---|---|---|---|
| Painted regional map | `gameplay\gui_new\maps\<region>\level<L>\tile<X>x<Y>.jpg` | 838 | 1024 × 1024, BC3, opaque |
| Outdoor minimap | `gameplay\gui_new\minimaps\<world>\tile<X>x<Y>.jpg` | 1,610 | BC3, opaque. 512 × 512, except 1024 × 1024 in `kaer_morhen`, `island_of_mist` and `spiral` |
| Interior floor images | `gameplay\gui_new\interiors\<name>.png` | 1,025 | 16 to 3,828 px; BC3 when both sides are multiples of 4, raw otherwise; transparent background |

- Blood and Wine uses the same paths under `dlc\bob\data\` with region `bob`. Hearts of Stone has interiors only, under `dlc\ep1\data\`; its map and minimap are the `novigrad` ones.
- X is the column and grows east. Y is the row and grows north. In a mosaic, tile (X, Y) goes at pixel column `(X − Xmin) × size` and row `(Ymax − Y) × size`. Checked by comparing touching edges in four regional and four minimap sets.
- Regional level `L` is a `2^L × 2^L` grid over the square that the level-0 tile shows, with tile (0, 0) at the bottom-left. Higher levels hold only tiles with map content. Checked by scaling each level onto level 0 for `novigrad`, `skellige`, `prolog_village`, `kaer_morhen` and `island_of_mist`.
- Level-0 tiles can be padded with opaque black: in `novigrad` the picture fills columns 256 to 1023 and rows 0 to 767.
- The minimap has one scale per world and no level folder.
- An interior's file name is its only identifier in the cache. Nothing here links it to a position or a floor.
- A path is not unique in the cache: 233 paths occur more than once, 2,879 extra entries in all. They are environment probes and similar. No map, minimap or interior path is duplicated.

| Region folder | Regional tiles by level | Minimap tiles | Minimap X range, Y range |
|---|---|---|---|
| `novigrad` (Velen and Novigrad) | L0 1, L2 9, L3 36, L4 121 | 585 | 18–43, 15–41 (117 absent) |
| `skellige` | L0 1, L1 4, L2 16, L3 64, L4 256 | 598 | 4–29, 6–28 |
| `prolog_village` (White Orchard) | L0 1, L1 4, L2 16, L3 42 | 99 | 3–13, 4–12 |
| `kaer_morhen` | L0 1, L3 16, L4 36 | 24 | 6–9, 5–10 |
| `island_of_mist` | L0 1, L2 15 | 4 | 1–2, 2–3 |
| `spiral` | L2 9, with a Y index of −1 | 24 | 6–17, 0–9 (96 absent) |
| `wyzima_castle` (Vizima) | L0 1, L3 4, L4 4 | none | |
| `bob` (Toussaint) | L0 1, L2 16, L3 42, L4 121 | 276 | 7–28, 5–24 (164 absent) |

- Interiors by folder: base game 734, `dlc\bob` 249, `dlc\ep1` 40, `dlc\dlc12` 2.
- File forecast against the hosting limit of 20,000 files: 838 regional tiles, 1,610 minimap tiles plus about a third more for coarser levels, and 1,025 floor images come to roughly 4,000 files.
- Pin icons are not in the cache. It holds two signpost icons (`gameplay\gui_new\icons\hud\quest\icon_mappin.png` and `icon_mappin_hud.png`, 262 × 326) and placeholders. The map menu's pin artwork is vector shapes inside `gameplay\gui_new\swf\worldmap\panel_worldmap.redswf`; see Flash movies and map pin symbols below. The extractor reads them from that file, and `docs/ui.md` says how the atlas draws them.
- References: [w3edit texture cache](https://github.com/Systemcluster/w3edit/blob/main/src/texture_cache.rs) and the [REDengine 3 research wiki](https://wiki.redmodding.org/redengine3-research/formats/game-archives/texture-cache) for the starting layout; WolvenKit for the format codes.
- Not verified: the hash function and the unknown fields; cache version 6; the colour space; the level grid of `wyzima_castle` and `spiral`, and the framing of `bob` level 0 against its other levels; how the minimap grid and the regional grid map to world metres, which is the Map calibration section.

## Pin resources

Map pins are stored in `CR2W` resources inside the bundles. This section describes the container first, because every later reader (pins, layers, journals, quest graphs) uses it, and then the pin files themselves. Read on 2026-12-08 from build `5.0.0.1145604`. A reader written from this description parsed all 159,821 `CR2W` resources in 28 bundles (6,604,261,202 bytes, 3,476,837 chunks) with no parse error and no property value left undecoded; every header, table and chunk CRC and every name hash was reproduced. `buffers.bundle` holds only buffer payloads; `movies.bundle` and `bumpers.bundle` were not examined.

### Container layout

A resource is a 40-byte header, ten 12-byte table headers, the tables, then the data of every chunk. All integers are little-endian. The tables follow each other without gaps, in index order, starting at offset 160.

| Header field | Offset | Size | Content |
|---|---|---|---|
| Magic | 0 | 4 | ASCII `CR2W` |
| Version | 4 | u32 | 164 in every resource |
| Flags | 8 | u32 | 0 in every resource |
| Timestamp | 12 | u64 | 0 in every resource |
| Build version | 20 | u32 | 0 in every resource |
| File size | 24 | u32 | Size of this resource. More bytes can follow; see Appended layer info |
| Buffer size | 28 | u32 | Equal to the file size in every resource |
| CRC-32 | 32 | u32 | Of bytes 0 to 159 with this field replaced by `EF BE AD DE` |
| Unknown | 36 | u32 | 6 in every resource. The reference calls it a chunk count; it is not |
| Table headers | 40 | 10 × 12 | Per table: u32 offset from the start of the file, u32 count, u32 CRC-32 of the table's bytes (0 when empty) |

| Table | Record size | Record layout | Notes |
|---|---|---|---|
| 0 strings | 1, so the count is a byte length | NUL-terminated byte strings back to back | Always reach a string through the offset stored in tables 1 and 2. In 7,416 files the names and import paths are interleaved |
| 1 names | 8 | u32 string offset, u32 hash | Index 0 is the empty name with hash 0 |
| 2 imports | 8 | u32 path string offset, u16 class name index, u16 flags | Depot path and class of another resource. Flags seen: 0, 2, 4 |
| 3 properties | 16 | u16, u16, u16, u16, u64 | Exactly one all-zero record in every resource. Not needed |
| 4 exports | 24 | u16 class name index, u16 object flags, u32 parent, u32 data size, u32 data offset, u32 template, u32 CRC-32 | One per chunk. Parent is 1-based and 0 means none. The CRC-32 is of the chunk's data bytes |
| 5 buffers | 24 | u32 flags, u32 number, u32 offset, u32 disk size, u32 memory size, u32 CRC-32 | The payload is not in the resource; see below |
| 6 embedded | 24 | Reference only | No resource in this build has an embedded record |
| 7 to 9 | | | All zero in every resource |

- Name hash: FNV-1a 32 bit (offset basis `0x811C9DC5`, prime `0x01000193`) over each byte taken as a signed char, then over the NUL terminator. It matched all 10,599,989 stored hashes.
- Names and import paths are single-byte text. 20 of 10,599,989 names contain a byte of `0x80` or above (`E9`, `F3`, `D3`, `92`); the code page was not determined, so a reader maps each byte to the code point of the same number.
- A buffer's bytes are a separate bundle entry named `<depot path>.<number>.buffer` in `buffers.bundle`. In all 113,012 records the flags and offset are 0, the two sizes are equal, and the number is the record index plus one.
- Export `template` is non-zero in 93,547 chunks: as a signed value it is always `−(import index + 1)` of the import that the chunk's own `template` property points at.

**Chunk data.** For each export, `data size` bytes at `data offset`:

| Part | Size | Content |
|---|---|---|
| Lead byte | 1 | `00`. The 10 `CClipMapCookedData` chunks start with `40` and are not a property list |
| Property list | variable | Properties until a u16 of 0 |
| Tail | rest of the data size | Class-specific binary data; often empty |

One property is: u16 name index (0 ends the list), u16 type name index, u32 size that counts its own four bytes, then `size − 4` bytes of value. A property whose value is the class default is not stored at all. Because every property carries its size, a value of an unknown type can be skipped.

**Variable-length integer,** used by `String` and `TagList`: the first byte holds a sign flag `0x80`, a continuation flag `0x40` and 6 value bits; each later byte holds a continuation flag `0x80` and 7 value bits; least significant group first. The text tables use the same count encoding without the sign flag. An empty `TagList` can also be the single byte `80`, a count of 0 with the sign flag: 1,089 of the 126,874 entities placed in the layers of `novigrad` store `tags` that way, and no other signed count occurs in the 34,627 layers.

**Value encodings.** "Confirmed" means every occurrence in the build decoded to exactly its stored size.

| Type name | Encoding | Status |
|---|---|---|
| `Bool` | 1 byte, 0 or 1 | Confirmed |
| `Int8`, `Uint8` | 1 byte | Confirmed |
| `Int16`, `Uint16` | 2 bytes | Confirmed |
| `Int32`, `Uint32` | 4 bytes | Confirmed |
| `Uint64` | 8 bytes | Confirmed |
| `Float` | f32 | Confirmed |
| `Int64`, `Double`, `CDateTime`, `StringAnsi` | 8 bytes, f64, 8 bytes, u8 length plus bytes | Not confirmed: the type names never occur in this build |
| `CName` | u16 index into the names table | Confirmed |
| `String` | Variable-length integer, then characters. Sign flag set: that many single-byte characters. Sign flag clear: that many UTF-16LE code units. An empty string is the one byte `80` | Confirmed: 1,325,203 single-byte, 352 UTF-16, 4,216 empty. UTF-16 is written only when a character does not fit one byte |
| `LocalizedString` | u32 string ID in the text tables | Confirmed |
| `CGUID` | 16 bytes, printed as four little-endian u32 in upper-case hex: `XXXXXXXX-XXXXXXXX-XXXXXXXX-XXXXXXXX`, the form the game uses in generated names | Confirmed |
| `TagList` | Variable-length count, then that many u16 name indices | Confirmed for counts below 64 (all 343,711 lists) |
| `IdTag` | 1 byte, then a 16-byte GUID | Size confirmed |
| `EntityHandle` | u8 kind. Kind 0: nothing. Kind 1: 16-byte GUID and 16 more bytes. Kind 2: 1 byte and a 16-byte GUID | Sizes confirmed |
| `EngineTransform` | u8 flags. Bit 0: position, 3 × f32. Bit 1: rotation, 3 × f32. Bit 2: scale, 3 × f32 | Confirmed. Rotation order below |
| `EngineQsTransform` | u8 flags. Bit 0: 3 × f32. Bit 1: 4 × f32 | Sizes confirmed; bit 2 never occurs |
| `DeferredDataBuffer` | u16 buffer number, 1-based into table 5, 0 for none | Confirmed |
| `DataBuffer`, `SharedDataBuffer` | u32 size, then bytes. An entity's `streamingDataBuffer` holds a nested `CR2W` resource | Confirmed |
| `CVariant` | u16 type name index, u32 size that counts itself, then a value of that type | Confirmed |
| `array:A,B,T` | u32 count, then that many values of `T` with no size of their own. `A,B` seen: `2,0`, `13,0`, `33,0`, `47,0`, `71,0`, `134,0`, `138,0`, `147,0`, all read the same | Confirmed |
| `static:N,T`, `[N]T` | u32 count equal to `N`, then the values | Confirmed on `static:4,Uint32` and `[7]Float`, the only two present |
| `handle:T`, `ptr:T` | i32. 0 is null. Positive: chunk index plus one, in the same resource. Negative `v`: import index `−v − 1` | Confirmed: 3,430,253 chunk and 1,714,910 import references |
| `soft:T` | u16. 0 is null, otherwise import index plus one | Confirmed: 225,087, all to imports with flags 4 |
| `#T` | Read like a handle | One occurrence only |
| Enum (a named type such as `ELayerType`) | One u16 name index: the value's name | Confirmed, 251 types |
| Bit field (a named type such as `EDrawableFlags`) | u16 name indices ended by a u16 of 0 | Confirmed, 8 types |
| Struct or class value (any other named type: `Vector`, `EulerAngles`, `Box`, `Color`, `SEntityMapPinInfo`) | Byte `00`, then a property list exactly like a chunk's | Confirmed, 326 types |
| `SMeshTypeResourceLODLevel` | One f32 | Size confirmed |
| `CPhysicalCollision` | u32, variable-length count, that many u16 name indices, two u64 | Sizes confirmed |
| `SAppearanceAttachment` | Property list, then u32 size that counts itself, a variable-length count and per object a u16 class name index, a byte `00` and a property list | Size confirmed |

- Stored property names of the common structs: `Vector` has `X`, `Y`, `Z`, `W`; `EulerAngles` has `Pitch`, `Yaw`, `Roll`; `Box` has `Min`, `Max`; `Color` has `Red`, `Green`, `Blue`, `Alpha`. A component equal to its default is absent like any other property, except in the pin files' `EulerAngles`: all 247 stored teleport rotations store all three components, and of those 741 components 242 are 0 and 242 are −0.
- A resource does not say whether a named type is an enum, a bit field or a struct. The reader decided from the bytes: two bytes is an enum; a value that starts with `00` and parses exactly as a property list is a struct; otherwise an even number of bytes ending in a u16 of 0 is a bit field. Inside an array it uses what it learned earlier in the resource or looks ahead. This was exact for every value in this build, but it is a heuristic and not a type table.
- `EngineTransform` rotation: the three floats are stored in the order roll (about Y), pitch (about X), yaw (about Z). Two independent checks agree. For all 262 fast-travel waypoints the entity carrying the waypoint tag has a transform whose floats, read in that order, equal the pin's `EulerAngles` rotation (5 of the 262 are decisive, with a non-zero pitch or roll). A fit against the stored outlines of 1,997 interior areas gives the matrix `Rz(yaw) · Rx(pitch) · Ry(roll)` with a largest error of 0.3 mm.
- After the property list, 463 of the 2,799 classes have a tail in at least one chunk. The export's data size bounds it, so a reader can always skip it. Pin, quest-pin, area-map, journal and `.reddlc` resources have no tails. Entities and components start their tail with attachment and component references; these were decoded only as far as the interior and quest research needed.

**Appended layer info.** 2,167 files, all `.w2l`, are longer than the header's file size. After the resource comes a second complete `CR2W` resource with one `CLayerInfo` chunk, then 8 bytes: ASCII `IRYL` and a u32 holding the offset of that second resource.

**Rule in words.** Check the magic and read the ten table headers. Read the names and imports through the string table. Each export record is one chunk with a class name, a parent and a byte range. In that range expect a `00` byte, then read properties until a zero name index, decoding each value from its type name and skipping by size when the type is unknown. Whatever is left in the range is the class's own data.

### Entity pins: `.w2em`

A pin file holds one chunk of class `CEntityMapPinsResource` with no parent and no tail. Its single property is `mappinsInfo`, of type `array:2,0,SEntityMapPinInfo`. Each element is a struct. No record stores any property other than these:

| Property | Type | Records of 1,060 | Remarks |
|---|---|---|---|
| `entityName` | `CName` | 1,060 | |
| `entityPosition` | `Vector` | 1,060 | W is 1 in 1,028 records; 0, −1 or −2 in 32 records, all in `bob.w2em` |
| `entityType` | `CName` | 1,060 | |
| `entityTags` | `TagList` | 1,059 | Missing in `spiral.w2em` record 0 |
| `fastTravelTeleportWayPointTag` | `CName` | 262 | |
| `fastTravelTeleportWayPointPosition` | `Vector` | 262 | Non-zero in all 262 |
| `fastTravelTeleportWayPointRotation` | `EulerAngles` | 247 | |
| `entityRadius` | `Float` | 146 | TreasureHuntMappin 66, Contraband 62, SpoilsOfWar 10, BossAndTreasure 4, BanditCampfire 4 |
| `fastTravelGroupName` | `CName` | 41 | Such as `nml` |
| `fastTravelSpotName` | `CName` | 40 | Such as `Hunting lodge` |
| `entityCustomNameId` | `Uint32` | 3 | 2147483713, 2147484470, 2147483796. None is in the English text table |

The script declaration of `SEntityMapPinInfo` (`scripts\game\commonMapManager.ws` lines 20–32) does not list `entityRadius`, `fastTravelSpotName` or `entityCustomNameId`; they exist only on the native side.

`game\hub_pins\novigrad.w2em` record 38, the Downwarren signpost, as stored:

| Property | Value |
|---|---|
| `entityName` | `downwarren` |
| `entityTags` | `downwarren`, `Downwarren` |
| `entityPosition` | X 1446.2646484375, Y −328.7046813964844, Z 9.93035888671875, W 1 |
| `entityType` | `RoadSign` |
| `fastTravelTeleportWayPointTag` | `downwarren_tp` |
| `fastTravelTeleportWayPointPosition` | X 1446.48876953125, Y −331.20086669921875, Z 9.424331665039062, W 1 |
| `fastTravelTeleportWayPointRotation` | Pitch 0, Yaw 24.193525314331055, Roll −0 (the float negative zero; 242 of the 247 stored rotations have exactly one component of −0, and the reader returns it as stored) |

The layer entity it was exported from is a `W3FastTravelEntity` in `levels\novigrad\fast_travel_global\crookback_bog\world_points.w2l` with the same name, tags and position.

**Files, worlds and expansions.**

| Pin file | Bundle | Records | World file | Expansion |
|---|---|---|---|---|
| `game\hub_pins\novigrad.w2em` | `startup.bundle` | 366 | `levels\novigrad\novigrad.w2w` | Base |
| `game\hub_pins\skellige.w2em` | `startup.bundle` | 308 | `levels\skellige\skellige.w2w` | Base |
| `game\hub_pins\kaer_morhen.w2em` | `startup.bundle` | 58 | `levels\kaer_morhen\kaer_morhen.w2w` | Base |
| `game\hub_pins\prolog_village.w2em` | `startup.bundle` | 43 | `levels\prolog_village\prolog_village.w2w` | Base |
| `game\hub_pins\spiral.w2em` | `startup.bundle` | 2 | `levels\the_spiral\spiral.w2w` | Base |
| `game\hub_pins\wyzima_castle.w2em` | `startup.bundle` | 1 | `levels\wyzima_castle\wyzima_castle.w2w` | Base |
| `game\hub_pins\island_of_mist.w2em` | `startup.bundle` | 0 | `levels\island_of_mist\island_of_mist.w2w` | Base |
| `dlc\ep1\data\game\hub_pins\novigrad.w2em` | `ep1.bundle` | 53 | `levels\novigrad\novigrad.w2w` | Hearts of Stone |
| `dlc\bob\data\game\hub_pins\bob.w2em` | `bob.bundle` | 229 | `dlc\bob\data\levels\bob\bob.w2w` | Blood and Wine |

- The total is 1,060 records across 32 pin types, as the earlier export had. Base Velen and Novigrad has 366 and the Hearts of Stone file 53.
- A base pin file has the base name of its world file, not of the world's folder: `spiral.w2em` belongs to `levels\the_spiral\spiral.w2w`. The executable contains the 14 literal paths `game\hub_pins\<name>.w2em` and `.w2qm` and `game\world.w2am`.
- The expansions name their pin files in data. `dlc\ep1\ep1.reddlc` (`CDLCDefinition`, name key `dlc_hearts_of_stone`) chunk 27 is a `CR4MappinsDLCMounter` with `worldFilePath` `levels\novigrad\novigrad.w2w`, `mappinsFilePath` `dlc\ep1\data\game\hub_pins\novigrad.w2em` and `questMappinsFilePath` `dlc\ep1\data\game\hub_pins\novigrad.w2qm`. `dlc\bob\bob.reddlc` (name key `dlc_blood_and_wine`) chunk 14 is a `CR4MappinsDLCMounter` with `worldFilePath` `dlc\bob\data\levels\bob\bob.w2w`, `mappinsFilePath` `dlc\bob\data\game\hub_pins\bob.w2em` and no quest file.
- Cross-check with the levels: for 1,059 of the 1,060 pins a layer entity with the same `entityName` stands at the bit-identical position, in the level folder of the expected world. The exception is `bob.w2em` record 94, `cockatrice_inn_noticeboard`, which is 0.26 m from its twin, record 90. All 262 waypoints were found as entities carrying the waypoint tag at the identical position.
- A layer belongs to a world when its depot path has the segment `levels\<world folder>\`. That also covers `dlc\ep1\levels\novigrad\`, `dlc\dlc10\levels\kaer_morhen\` (6 Kaer Morhen pins) and `dlc\bob\data\levels\bob\`.

**Pin types.** Counts over all nine files, with the group each type has in the game's map menu (see Filter groups):

| Group | Pin types and record counts |
|---|---|
| General | RoadSign 229, NoticeBoard 37, Harbor 33, PlayerStash 5, PlayerStashDiscoverable 1 |
| Exploration | TreasureHuntMappin 115, Entrance 109, BossAndTreasure 80, Contraband 64, BanditCampfire 59, MonsterNest 47, RescuingTown 34, DungeonCrawl 15, BanditCamp 13, SpoilsOfWar 12, InfestedVineyard 5, Plegmund 5, WineContract 5, Hideout 3, KnightErrant 3, SignalingStake 2 |
| Buffs | Whetstone 44, ArmorRepairTable 31, PlaceOfPower 30, AlchemyTable 1, Bookshelf 1, MutagenDismantle 1 |
| No group | Rift 37, Teleport 27, MagicLamp 10, Bed 1, WitcherHouse 1 |

Teleport waypoints are stored in exactly the RoadSign and Harbor records: novigrad 109, skellige 73, bob 50, ep1 novigrad 14, prolog_village 10, kaer_morhen 5, wyzima_castle 1.

**Name uniqueness.** `entityName` is not unique within a file, and neither is the pair of name and type. Only file and record index are.

| File | Records | Distinct names | Names used more than once (records) |
|---|---|---|---|
| `novigrad` | 366 | 356 | 9 (19) |
| `skellige` | 308 | 285 | 20 (43) |
| `bob` | 229 | 223 | 6 (12) |
| The other six | 157 | 157 | 0 |

- The same place as a RoadSign and as a Harbor, with different positions and waypoints: `bald_mountain`, `novigrad_piers`, `oxenfurt_harbor` and four more in `novigrad`; `an_skellig_harbor`, `craite_harbor` and others in `skellige`; `beauclair_harbor_ft` and three more in `bob`.
- Generic names: `Whetstone` three times in `novigrad` and twice in `bob`. Base `novigrad` and the Hearts of Stone file share exactly this one name.
- Several records of one treasure hunt in `skellige`: `th1005_mp_upgrade_3a` four times, `th1005_mp_upgrade_2a` three times.
- `cockatrice_inn_noticeboard` twice in `bob`, both NoticeBoard.
- By world and name there are 35 groups holding 75 records. By world, type and name there are 7 groups holding 19 records, which is why the atlas puts the type in the feature ID.
- Six records have a name with a space: `Dungeon 5`, ` harbor_district_noticeboard` with a leading space, `Repair Table` three times, `Vyzima castle entrance`. Thirteen names contain upper-case letters. Two names in `spiral.w2em` are generated: `MISSING_NAME_` followed by the entity's GUID. No name is empty or non-ASCII.

### Quest pins: `.w2qm`

A `.w2qm` file holds one chunk `CQuestMapPinsResource` with `mappinsInfo` of type `array:2,0,SQuestMapPinInfo` and no tail. A record has `tag` (`CName`), `type` (`CName`), `positions` (`array:2,0,Vector`, always exactly one position) and, in 1,024 of the 1,777 records, `radius` (`Float`). It is a cooked list of tagged quest locations. It carries no quest names or objective text, and the Quests section shows it covers under half of the journal's pins.

| File | Records |
|---|---|
| `novigrad` | 971 |
| `skellige` | 534 |
| `kaer_morhen` | 190 |
| `prolog_village` | 67 |
| `island_of_mist` | 8 |
| `spiral` | 5 |
| `wyzima_castle` | 1 |
| `dlc\ep1` `novigrad` | 1 |

There is no `bob.w2qm`. Types: SideQuest 645, ChapterQuest 424, MonsterQuest 265, TreasureQuest 159, HorseRace 155, StoryQuest 100, BoatRace 29.

### World areas: `game\world.w2am`

`game\world.w2am` (3,187 bytes, in `startup.bundle`) holds one chunk `CAreaMapPinsResource` with `mappinsInfo` of type `array:2,0,SAreaMapPinInfo`. The position is the area's place on the continent picture; Z and W are 0.

| `areaType` | `areaName` | Position | `worldPath` | `flashAreaName` | `requiredChunk` | `localisationName` |
|---|---|---|---|---|---|---|
| 1 | `AN_NMLandNovigrad` | 185, −190 | `levels\novigrad\novigrad.w2w` | `novigrad` | `content4` | `map_location_novigrad` |
| 2 | `AN_Skellige_ArdSkellig` | −567, 665 | `levels\skellige\skellige.w2w` | `skellige` | `content5` | `map_location_skellige` |
| 3 | `AN_Kaer_Morhen` | 1720, −1098 | `levels\kaer_morhen\kaer_morhen.w2w` | `kaer_morhen` | `content6` | `map_location_kaer_morhen` |
| 4 | `AN_Prologue_Village` | 797, 250 | `levels\prolog_village\prolog_village.w2w` | `prolog_village` | `content2` | `map_location_prolog_village` |
| 5 | `AN_Wyzima` | 519, 252 | `levels\wyzima_castle\wyzima_castle.w2w` | `wyzima_castle` | `content3` | `map_location_wyzima_castle` |
| 6 | `AN_Island_of_Myst` | −9999, −9999 | `levels\island_of_mist\island_of_mist.w2w` | not stored | `content7` | `map_location_island_of_myst` |
| 7 | `AN_Spiral` | −9999, −9999 | `levels\the_spiral\spiral.w2w` | not stored | `content10` | `map_location_spiral` |
| 8 | `AN_Prologue_Village_Winter` | 797, 250 | `levels\prolog_village_winter\prolog_village.w2w` | `prolog_village` | `content12` | `map_location_prolog_village` |
| 9 | `AN_Velen` | 176, 91 | `levels\novigrad\novigrad.w2w` | `no_mans_land` | `content4` | `map_location_no_mans_land` |
| 10 | `AN_CombatTestLevel` | −9999, −9999 | `dummy.w2w` | not stored | not stored | not stored |

- `localisationDescription` is the same key with `map_description_` in place of `map_location_`.
- One world file can serve two areas: Novigrad and Velen share `novigrad.w2w`. The script splits them by position: a point in that world is in Velen when `X > 970` or `Y < 1600` (`commonMapManager.ws` lines 346–365). The same function maps the winter prologue to the prologue.
- Toussaint is not in this file. `dlc\bob\activation_bob.reddlc` (in `bob.bundle`) has a `CR4WorldDLCMounter` holding a `CR4WorldDescriptionDLC` with `worldName` `bob` and a `mapPinInfo` of the same struct: `areaName` `AN_Bob`, `worldPath` `dlc\bob\data\levels\bob\bob.w2w`, `flashAreaName` `bob`, `requiredChunk` `content4`, `localisationName` `map_location_bob`. The script gives it area number 11.
- **Region worlds.** `discoverRegions` groups world files by base name (`gameWorld`), so a region lists every world file under it: `RegionSource.worlds`, the depot paths in forward slashes, distinct and sorted, written to `atlas.json` as each region's `worlds` (absent in extracts before 2026-12-11). A save's `worldInfo/world` names a world file with `\` for `/`, so the join is a plain replace and a lookup. Each path belongs to exactly one region; a region has one or more. White Orchard has two on this build, `levels/prolog_village/prolog_village.w2w` and `levels/prolog_village_winter/prolog_village.w2w`; Toussaint has `dlc/bob/data/levels/bob/bob.w2w`. On build 5.0.0.1145604 the nine world files fall into the eight regions.
- **Herb tags flag.** A region whose herbs file carries IdTags is marked `herbTags: true` in `atlas.json` (absent before 2026-12-11 and for a region without herbs). The save join and the shown progress both read it, so a save tracks a region's herbs only where their tags exist; `tools/validate-dist.ts` checks it against the herbs file.
- **Herbs flag.** A region manifest carries `hasHerbs: true` when its herbs file holds at least one kind (absent before 2026-12-12 and without herbs), so the Herbs section shows before `herbs.json` loads; `tools/validate-dist.ts` checks it against the herbs file.
- The area numbers 0 to 11 are mapped to names in `commonMapManager.ws` lines 619–652. `GetMapName` (lines 814–831) is the base name of the world path without `.w2w`.

**Map settings.** `world.w2am` has no scale, tile or zoom settings. For the base worlds they are in `gameplay\globals\minimap_settings.csv` in `startup.bundle` (1,455 bytes, `;`-separated). Columns: map name; world size; tile number; minimap texture size; interior texture size; world map texture size; worldmap min lod; worldmap max lod; minimap texture extension; interior texture extension; world map extension, marked unused; vminx; vmaxx; vminy; vmaxy; sminx; smaxx; sminy; smaxy; minzoom; maxzoom; zoom12; zoom23; zoom34; gradient scale; preview_available; map area.

| Map name | World size | Tiles | Minimap, interior, world map texture size | Min, max lod | vminx, vmaxx, vminy, vmaxy | sminx, smaxx, sminy, smaxy | minzoom, maxzoom | zoom12, zoom23, zoom34 | Gradient scale | Map area |
|---|---|---|---|---|---|---|---|---|---|---|
| `novigrad` | 8625 | 46 | 512, 2048, 1024 | 2, 4 | −500, 910, −510, 785 | −200, 660, −330, 665 | 1.6, 8.6 | −1, 2.75, 4.7 | 0.6 | `AN_NMLandNovigrad` |
| `skellige` | 7472 | 32 | 512, 2048, 1024 | 1, 4 | −1024, 1024, −820, 970 | −730, 845, −600, 777 | 1.2, 8.6 | 1.6, 2.75, 4.7 | 1 | `AN_Skellige_ArdSkellig` |
| `kaer_morhen` | 8000 | 16 | 1024, 2048, 1024 | 3, 4 | −270, 280, −260, 370 | −120, 125, −170, 300 | 3.2, 7.5 | −1, −1, 6.1 | 0.3 | `AN_Kaer_Morhen` |
| `prolog_village` | 2000 | 16 | 512, 2048, 1024 | 1, 3 | −900, 1024, −623, 660 | −444, 565, −385, 434 | 0.9, 3.5 | 1.5, 2.6, −1 | 1 | `AN_Prologue_Village` |
| `wyzima_castle` | 3600 | 9 | 256, 2048, 1024 | 4, 4 | −128, 128, −128, 128 | −32, 32, −22, 32 | 8.4, 8.4 | −1, −1, −1 | 0.15 | `AN_Wyzima` |
| `island_of_mist` | 1868 | 4 | 1024, 2048, 1024 | 2, 2 | −700, 790, −160, 835 | −290, 370, 50, 630 | 2, 2.6 | −1, −1, −1 | 1 | `AN_Island_of_Myst` |
| `the_spiral` | 8000 | 24 | 1024, 2048, 1024 | 2, 2 | −512, 1024, −1024, 0 | −412, 924, −924, 100 | 1.5, 2 | −1, −1, −1 | 1 | `AN_Spiral` |

- The file also has a first row `none` of zeros for `AN_Undefined`. The minimap texture extension is `<jpg>` in every row except `wyzima_castle`, where it is `<png>`; the interior extension is `<png>` in every row. `preview_available` is 1 except for `wyzima_castle`.
- Toussaint's settings are properties of the `CR4WorldDescriptionDLC` named above: `worldMiniMapSize` 8000, `worldMiniMapTileCount` 32, `worldMiniMapExteriorTextureSize` 512, `worldMiniMapInteriorTextureSize` 2048, `worldMiniMapTextureSize` 1024, `worldMiniMapMinLod` 2, `worldMiniMapMaxLod` 4, exterior extension `jpg`, interior extension `png`, `VminX` −660, `VmaxX` 600, `VminY` −740, `VmaxY` 350, `SminX` −360, `SmaxX` 300, `SminY` −590, `SmaxY` 200, `MinZoom` 2.2 (stored as 2.200000047683716), `MaxZoom` 9, `Zoom12` −1, `Zoom23` 2.5, `Zoom34` 5, `worldGradientScale` 0.5.
- The script reads these values through native getters (`scripts\game\gui\menus\mapMenu.ws` lines 2028–2088). What they mean for the tile grid is the Map calibration section.

### Filter groups

The groups of the map menu are not in the scripts and not in any table in the bundles. They are in the ActionScript of the world map Flash movie, `gameplay\gui_new\swf\worldmap\panel_worldmap.redswf` in `r4gui.bundle`, class `red.game.witcher3.menus.worldmap.HubMapPinPanel`. There is no source file and so no line number: the tables are built in the class constructor and the assignment is in its method `addPinInstance`. They were recovered by disassembling the bytecode. The movie is the tail of the resource's `CSwfResource` chunk: a u32 size (403,908), then `CFX`, version byte 12, a u32 length (836,804) and a zlib stream that holds the whole movie, of which the ActionScript is one `DoABC` tag; see Flash movies and map pin symbols below.

| Category | Priority | Shows quest pins | Label key | English |
|---|---|---|---|---|
| All | 1 | Yes | `map_category_all` | All |
| Default | 2 | Yes | `map_category_default` | Default |
| General | 3 | No | `map_category_general` | General |
| Quests | 4 | Yes | `map_category_quests` | Quests |
| Exploration | 5 | No | `map_category_exploration` | Exploration |
| NPCs | 6 | No | `map_category_npcs` | Merchants and Craftsmen |
| Buffs | 7 | No | `map_category_buffs` | Buffs |

Every category shows user pins and fast-travel pins. The movie defines 118 pin types, each with a category and a sort priority:

| Category | Entries | Pin types, in priority order |
|---|---|---|
| General | 7 | RoadSign, Harbor, NoticeBoardFull, NoticeBoard, PlayerStash, PlayerStashDiscoverable, Horse |
| Quests | 18 | StoryQuest, ChapterQuest, SideQuest, MonsterQuest, TreasureQuest, QuestReturn, HorseRace, NonQuestHorseRace, BoatRace, QuestBelgard, QuestCoronata, QuestVermentino, QuestAvailable, QuestAvailableHoS, QuestAvailableBaW, QuestAvailableLy, QuestObjective, QuestObjectiveOther |
| Exploration | 67 | Entrance; NotDiscoveredPOI and MonsterNest, each with `_1`, `_2`, `_3`, and MonsterNestDisabled; then in blocks of five (plain, `_1`, `_2`, `_3`, Disabled) TreasureHuntMappin, SpoilsOfWar, BanditCamp, BanditCampfire, BossAndTreasure, Contraband, ContrabandShip, RescuingTown, DungeonCrawl; Hideout, HideoutDisabled; InfestedVineyard in a block of five; Plegmund, WineContract, KnightErrant, SignalingStake, Boat |
| NPCs | 15 | Shopkeeper, Archmaster, Blacksmith, Armorer, Hairdresser, Alchemic, Herbalist, Innkeeper, Enchanter, Prostitute, Hairdresser again, Torch, WineMerchant, DyeMerchant, Cammerlengo |
| Buffs | 11 | PlaceOfPower with `_1`, `_2`, `_3` and Disabled, Whetstone, GrindStone, ArmorRepairTable, AlchemyTable, MutagenDismantle, Bookshelf |

Assignment, from `addPinInstance`:

- The player marker and the type `Herb` are ignored. User pins go into every category.
- Every pin is listed under All. A pin whose type has a definition is also listed under that definition's category.
- It is also listed under Default when its category is General, Quests, NPCs or Buffs, or when its type is `Entrance`. Exploration types other than Entrance are therefore not in Default.
- A type with no definition appears only under All. Of the 32 types in the pin files these are Rift, Teleport, MagicLamp, Bed and WitcherHouse.

What the script sends to the movie (`mapMenu.ws`):

- `UpdateEntityPins` never sends a pin of type NPC, Enemy, EnemyDead, GenericFocus, Rift, PointOfInterestMappin, Teleport, HorseRaceTarget or HorseRaceDummy (lines 1020–1031). The 37 Rift and 27 Teleport records are therefore never on the game's map.
- RoadSign pins are hidden while sailing and Harbor pins otherwise (lines 1038–1051).
- In Toussaint it drops every pin with `X > 1200` and `Y > 800`, and seven tags (lines 1062–1089). One record of `bob.w2em` is in that corner: record 92, `q704_ft_fairy_tale_noticeboard`, a NoticeBoard at about (2610, 1500). Six of the seven tags are the `entityName` of `bob.w2em` records 219 to 224, which supports that a pin's tag is its `entityName`.
- The type sent is `visibleType` plus `_<alternateVersion>` when that is above 0 and the pin is not disabled (lines 1115 and 1176–1183); the filter looks the pin up by `visibleType` alone (line 1116).

### Display names

The label of a pin is a localisation key looked up in the text tables. The rule is the `switch` on `visibleType` in `AddPinTypeData`, `mapMenu.ws` lines 1185–1405. A key built from a variable is lower-cased first.

| Pin type | Label key | Lines |
|---|---|---|
| RoadSign, Harbor | `map_location_` + the pin's tag, which is its `entityName` | 1366–1370 |
| Horse, Rift, Teleport, QuestAvailable and its variants, MagicLamp, Whetstone, Entrance, NotDiscoveredPOI | `map_location_` + the type | 1237–1251 |
| MonsterNest, InfestedVineyard, PlaceOfPower, TreasureHuntMappin, SpoilsOfWar, BanditCamp, BanditCampfire, BossAndTreasure, Contraband, ContrabandShip, RescuingTown, DungeonCrawl, Hideout, Plegmund, KnightErrant, WineContract, SignalingStake and their Disabled forms, AlchemyTable, MutagenDismantle, Stables, Bookshelf, Bed | `map_location_` + the type | 1254–1299 |
| PlayerStash, PlayerStashDiscoverable | `map_location_playerstash` | 1303–1307 |
| ArmorRepairTable | `map_location_armor_repair_table` | 1352–1355 |
| NoticeBoard, NoticeBoardFull | `map_location_noticeboard` | 1374–1378 |
| Quest types | The quest's title from the journal; the description is the objective's text | 1207–1235 |
| Anything else, which among the 32 types is WitcherHouse | The string `customNameId` when it is not 0, otherwise `map_location_` + the type | 1389–1400 |

- The description uses the same key with `map_description_` in place of `map_location_`. The atlas ships a pin's own `map_description_` + its lower-cased `entityName` where the tables have it (283 of the 1,060 pins, mostly signposts and harbours, a paragraph about the place) as the feature's `descriptionStringId`, and each type's description in the legend: 31 of the 32 types resolve; Teleport has none. The texts hold the game's markup: `<br>` (11,050 times in the English table), `<font>`, `<i>`, `<b>` and icon tags.
- In the game only fast-travel pins have a name of their own; every other pin shows the name of its type. The three records that store `entityCustomNameId` are of types Entrance, Contraband and Bookshelf, which never reach the branch that would use it.
- A map area's title is its record's `localisationName` (`commonMapManager.ws` line 849).

**From key to text.** A text table's key index stores a hash of the key and a string ID (see Text tables). The hash is: start at 0, and for each UTF-8 byte of the key multiply by 31, add the byte and keep the low 32 bits. It is not combined with the language magic and is the same in every table. Checked on 2026-12-08 against the `en`, `pl` and `ar` tables: 21 of 22 keys tried were found, and the one that was not, `map_location_teleport`, does not exist.

| Key | Hash or note | String ID | English |
|---|---|---|---|
| `map_location_downwarren` | `0x91D5F73C` | 1079710 | Downwarren |
| `map_location_roadsign` | | 1076261 | Signpost |
| `map_location_noticeboard` | | 1053382 | Notice board |
| `map_location_whetstone` | | 1084980 | Grindstone |
| `map_location_rift` | | 1084601 | Portal |
| `map_location_novigrad` | | 1053361 | Novigrad |
| `map_location_no_mans_land` | | 1079778 | Velen - No Man's Land |
| `map_location_skellige` | | 320361 | The Skellige Isles |
| `map_location_kaer_morhen` | | 1053372 | Kaer Morhen |
| `map_location_prolog_village` | | 1053373 | White Orchard |
| `map_location_wyzima_castle` | | 1053374 | Royal Palace in Vizima |
| `map_location_island_of_myst` | | 1086365 | The Isle of Mists |
| `map_location_spiral` | | 1083700 | Other Worlds |
| `map_location_bob` | | 1208494 | The Duchy of Toussaint |

- All 262 RoadSign and Harbor records resolve through `map_location_` + the lower-cased `entityName`.
- 22 records of other types also have such a key, mostly notice boards: `market_noticeboard` is "Hierarch Square" and `inn_crossroads_notice_board` is "The Inn at the Crossroads". The game does not show these names on the pin, but they name the place, so the atlas uses a pin's own key whenever it exists.
- 31 of the 32 type keys resolve; `Teleport` has none. Examples that differ from the type name: BanditCamp is "Person(s) in Distress", BanditCampfire is "Bandit Camp", RescuingTown is "Abandoned Site", DungeonCrawl is "Monster Den", MagicLamp is "Place of Haunting", Hideout is "Hanse Base".
- A string can exist under two IDs: "Downwarren" is 1079710 under the key above and also 1053339.

### References and what was not verified

- [WolvenKit-7](https://github.com/WolvenKit/WolvenKit-7), folder `WolvenKit.CR2W`, for the header and table field names, the record sizes, the variable-length integer and the buffer types. Every item was then checked on the files unless marked otherwise above.
- Game scripts, read as the source of rules: `scripts\game\commonMapManager.ws`, `scripts\game\gui\menus\mapMenu.ws`, `scripts\game\gameplay\fast_travel_entities\fastTravelEntity.ws`, `scripts\game\dlcWorldExtender.ws`.

Not verified:

- Container versions other than 164; the embedded table; the encodings of the four type names that never occur; `TagList` counts of 64 or more; the meaning of import flags 2 and 4, of object flags `0x2008`, of the constant 6 at offset 36 and of the properties table; the fields inside `EntityHandle`, `IdTag` and `CPhysicalCollision`.
- The enum, bit field and struct classification is a heuristic that was exact for this build only.
- Tails: only the start of entity and component tails was decoded. `CClipMapCookedData` was not decoded.
- That native code loads `game\hub_pins\<world base name>.w2em` for a world. The paths are in the executable and the positions match the levels, but the lookup code was not read.
- How native code fills a runtime pin from a record. The tag being the `entityName` is supported by the Toussaint tag list; the visible type being the `entityType` is assumed, and it probably depends on game state, since the movie has `NotDiscoveredPOI` types.
- What W of 0, −1 and −2 means in 32 `bob.w2em` positions, and why `cockatrice_inn_noticeboard` is stored twice.
- Whether the engine really reads `minimap_settings.csv`: its columns match the native getters the script uses, but the reading code is native.
- The filter groups come from the disassembled bytecode of one Flash movie. The tables were evaluated mechanically; the logic of `addPinInstance` was read by hand.
- What the game uses the `.w2qm` positions for at run time, and runtime changes to pins (quests enabling or disabling them, the discovered state, `alternateVersion`).

## Flash movies and map pin symbols

The map menu draws its pins from vector shapes inside the world map movie, `gameplay\gui_new\swf\worldmap\panel_worldmap.redswf` in `r4gui.bundle`. This section describes the movie container, the tags a pin reader needs, and the pin sprite.
Read on 2026-12-08 from build `5.0.0.1145604`. Method:

- A strict reader written from the public SWF specification decoded every tag of the movie. Every decoded tag consumed exactly its stated length, and the tag list ends at the declared length.
- The container rules were checked on all 125 distinct `.redswf` paths in the bundles.
- The pin sprite was resolved frame by frame into drawing layers.
- Each layer was drawn with `Path2D` in Chromium (Playwright 1.65.2) next to an SVG of the same frame from an earlier, independent reader, and the pixels were compared. The atlas now writes each frame as SVG files (Art files, below).

No shape data from the movie is in this repository. Only names and counts are quoted here.

### Container

The resource is a `CR2W` file (version 164) with six chunks. Chunk 0 is a `CSwfResource`, and the movie is its tail. Chunks 1 to 5 are `CSwfTexture`s: bitmaps that the movie's Scaleform image tags refer to. Pins do not need them.

| Chunk | Class | Properties | Tail |
|---|---|---|---|
| 0, at offset 675, 403,988 bytes | `CSwfResource` | `linkageName` (`String`) `panel-worldmap{aba26261}.gfx`; `textures` (`array:2,0,handle:CSwfTexture`) with 5 entries | 403,916 bytes from offset 747: the movie |
| 1 to 5 | `CSwfTexture` | `width`, `height`, `compression`, `textureGroup`, `linkageName` | Texture data |

The texture chunks are `i1.dds` 1024 × 1016, `i55` 988 × 280, `id0` 40 × 48, `i2a5` 300 × 1448, all `TCM_DXTAlpha` in group `GUIWithAlpha`, and `i2fc` 2100 × 1380, `TCM_DXTNoAlpha` in group `GUIWithoutAlpha`. The resource is stored with compression 1 and is 3,607,588 bytes uncompressed.

The tail of chunk 0:

| Offset in tail | Size | Content |
|---|---|---|
| 0 | u32 | Size of what follows up to the trailing bytes: 403,908 |
| 4 | 3 | ASCII `CFX`, the Scaleform form of a zlib-compressed SWF |
| 7 | u8 | SWF version: 12 |
| 8 | u32 | Uncompressed movie length including these 8 bytes: 836,804 |
| 12 | size − 8 | One zlib stream (`78 DA`), 403,900 bytes |
| size + 4 | 4 | Trailing bytes, `00 00 00 00` in all 125 movies |

The zlib stream inflates to more than the movie: 839,680 bytes here, which is the body length (declared length − 8 = 836,796) rounded up to a multiple of 4,096. Rule: the body is the first `declared length − 8` bytes of the inflated data. The rest is padding, and the padding is not zero (2,654 of the 2,884 bytes here are non-zero). An earlier note called it zero padding; that was wrong.

Checked on all 125 movies: the signature is `CFX`; the inflated length is the body length rounded up to 4,096; the padding is not all zero; and the body ends with the End tag `00 00` exactly at its end. SWF versions: 12 in 11 movies, including the world map; 15 in 110; 17 in 3 (`panel_character_perks`, `blackscreen`, `popup_tutorial`); and 43 in 1 (`myrewardassets`).

### Movie header and tags

The body starts with the frame RECT, then the frame rate as an unsigned 8.8 number, then the frame count as a u16. The world map movie has a 14-byte header:

- frame 0 to 38,400 by 0 to 21,600 twips, so 1920 × 1080 px at 20 twips per pixel, coded with 17-bit fields
- 24 frames per second
- 1 frame

Tags follow until the End tag at body offset 836,794.

Tag header: a u16 holding `code << 6 | length`. A length of 63 means a u32 length follows. The long form is also used for short tags. In this movie, 1,270 tags use the long form with a length below 63, 85 of them shape tags. A reader must accept both forms everywhere.

Tags at the top level of the movie:

| Code | Tag | Count |
|---|---|---|
| 0 | End | 1 |
| 1 | ShowFrame | 1 |
| 2 | DefineShape | 120 |
| 9 | SetBackgroundColor | 1 |
| 22 | DefineShape2 | 90 |
| 26 | PlaceObject2 | 20 |
| 32 | DefineShape3 | 29 |
| 37 | DefineEditText | 35 |
| 39 | DefineSprite | 289 |
| 69 | FileAttributes | 1 |
| 71 | ImportAssets2 | 1. URL `gfxfontlib.swf`, two reserved bytes 1 and 0, 0 items |
| 74 | CSMTextSettings | 11 |
| 76 | SymbolClass | 1, with 257 entries. Id 0 is `red.game.witcher3.menus.worldmap.MapMenu` |
| 78 | DefineScalingGrid | 11 |
| 82 | DoABC | 1. Name empty, ABC version 46.16, 678,967 bytes, 8,203 strings in the constant pool |
| 83 | DefineShape4 | 58 |
| 86 | DefineSceneAndFrameLabelData | 1 |
| 1000 | Scaleform ExporterInfo | 1, version `0x401`, 50 bytes |
| 1008 | Scaleform DefineSubImage | 178 |
| 1009 | Scaleform DefineExternalImage2 | 5 |

Inside the 289 sprites: End 289, ShowFrame 4,805, PlaceObject2 1,090, RemoveObject2 285, FrameLabel 455 and PlaceObject3 248.

The movie has no PlaceObject or RemoveObject (codes 4 and 5), no fonts or static text, no morph shapes, no buttons and no ExportAssets. A pin reader skips every tag it does not decode by its length. That includes codes 1000, 1008 and 1009, whose bodies it never reads. A bitmap fill names its bitmap by character id. Here those ids are Scaleform DefineSubImage characters, and id 65535 means no bitmap.

### Binary layouts the pin reader decodes

All multi-byte integers are little-endian. Bit fields are read from the most significant bit of each byte. UB is unsigned, SB is signed (sign-extended from its width), and FB is a signed 16.16 fixed-point number. "Aligned" means the next field starts at a byte boundary. Coordinates are in twips.

| Structure | Layout |
|---|---|
| RECT | UB5 `nbits`, then SB[`nbits`] `xmin`, `xmax`, `ymin`, `ymax`; aligned |
| MATRIX | UB1 `hasScale`; if set, UB5 `n` and FB[`n`] `scaleX`, `scaleY`. UB1 `hasRotate`; if set, UB5 `n` and FB[`n`] `rotateSkew0`, `rotateSkew1`. Then UB5 `n` and SB[`n`] `translateX`, `translateY`; aligned. Without scale the scale is 1; without rotation the skews are 0 |
| CXFORMWITHALPHA | UB1 `hasAdd`, UB1 `hasMult`, UB4 `n`; if `hasMult`, SB[`n`] for red, green, blue and alpha multipliers (divide by 256); if `hasAdd`, SB[`n`] for the four additions; aligned |
| RGB, RGBA | 3 or 4 bytes |
| FILLSTYLEARRAY | u8 count; in DefineShape2 and later, a count of `0xFF` means a u16 count follows. Then the styles |
| FILLSTYLE | u8 type. `0x00` solid: RGB in DefineShape and DefineShape2, RGBA in 3 and 4. `0x10` linear, `0x12` radial, `0x13` focal (DefineShape4 only): MATRIX, then GRADIENT, which is UB2 spread, UB2 interpolation, UB4 count, then per stop a u8 ratio and a colour; focal adds a signed 8.8 focal point. `0x40` to `0x43` bitmap: u16 character id and MATRIX; `0x41` and `0x43` are clipped, `0x42` and `0x43` are not smoothed |
| LINESTYLEARRAY | u8 count, `0xFF` meaning a u16 count follows. Then LINESTYLE, or LINESTYLE2 in DefineShape4 |
| LINESTYLE | u16 width, then RGB (DefineShape, DefineShape2) or RGBA (DefineShape3) |
| LINESTYLE2 | u16 width; UB2 start cap, UB2 join, UB1 has fill, UB1 no horizontal scale, UB1 no vertical scale, UB1 pixel hinting, UB5 reserved, UB1 no close, UB2 end cap; a u16 miter limit as 8.8 when join is 2; then a FILLSTYLE when has fill is set, else RGBA. Caps: 0 round, 1 none, 2 square. Joins: 0 round, 1 bevel, 2 miter |
| SHAPEWITHSTYLE | FILLSTYLEARRAY, LINESTYLEARRAY, UB4 fill index bits, UB4 line index bits, then shape records up to the end record |

Shape records, read as a bit stream with no alignment between records:

| Record | Layout |
|---|---|
| Style change | UB1 0, then five flags: UB1 new styles, UB1 line style, UB1 fill style 1, UB1 fill style 0, UB1 move to. All five 0 is the end of the shape. Then, in order and only when its flag is set: UB5 `n` and SB[`n`] absolute move X and Y; UB[fill bits] fill style 0; UB[fill bits] fill style 1; UB[line bits] line style; and for new styles, a FILLSTYLEARRAY and a LINESTYLEARRAY (these two start aligned) followed by new UB4 fill bits and UB4 line bits. The selections in a record are read with the widths in force before that record's new styles. Style index 0 means none; others are 1-based into the current arrays. New styles is only valid in DefineShape2 and later |
| Straight edge | UB1 1, UB1 1, UB4 `n` (the field width is `n + 2`). UB1 general line: if set, SB dx and SB dy; otherwise UB1 vertical line, then SB dy if set, SB dx if not |
| Curved edge | UB1 1, UB1 0, UB4 `n` (width `n + 2`), then SB control dx, control dy, anchor dx, anchor dy, each relative to the point before it: a quadratic Bézier |

Each new styles record starts a new style set. Edges after it refer to the new arrays; in this movie the selections never carry over from an older set. All 839 new styles records in the movie, 638 of them in the pin shapes, select their styles in the same record. Each is followed directly by another style change with a selection, so the two possible orderings of selection and new arrays give the same result here.

Character tags:

| Tag | Layout |
|---|---|
| DefineShape (2), DefineShape2 (22), DefineShape3 (32) | u16 character id, RECT bounds, SHAPEWITHSTYLE |
| DefineShape4 (83) | u16 id, RECT bounds, RECT edge bounds, UB5 reserved, UB1 uses fill winding rule, UB1 uses non-scaling strokes, UB1 uses scaling strokes, SHAPEWITHSTYLE. In the 39 DefineShape4 the pin sprite uses, the winding flag is 0 and scaling strokes is 1 |
| DefineSprite (39) | u16 id, u16 frame count, then its own tag list up to its own End. Inside a sprite only control tags occur: PlaceObject2, PlaceObject3, RemoveObject2, ShowFrame, FrameLabel, End |
| SymbolClass (76) | u16 count, then per entry u16 character id and a NUL-terminated name |
| DefineScalingGrid (78) | u16 character id, RECT splitter: the scaling grid's centre cell, in the character's twips. The interface extractor reads it (Plan 04 Task 16) to nine-slice a sprite that has one; the cells are measured from the points of the whole sprite, strokes not widened, as Flash measures them. The pin reader skips it |

Control tags:

| Tag | Layout |
|---|---|
| PlaceObject2 (26) | u8 flags, from bit 7 down: has clip actions, has clip depth, has name, has ratio, has colour transform, has matrix, has character, move. Then u16 depth, and when flagged in this order: u16 character id, MATRIX, CXFORMWITHALPHA, u16 ratio, NUL-terminated name, u16 clip depth. Clip actions follow; none occur in this movie |
| PlaceObject3 (70) | Two flag bytes. The first is as in PlaceObject2. The second, from bit 6 down: opaque background, visible, has image, has class name, cache as bitmap, has blend mode, has filter list. Then u16 depth; a NUL-terminated class name only when has class name is set; then the PlaceObject2 fields in the same order. Filters, blend mode, cache flag, visible and background colour follow. The world map movie has PlaceObject3 tags with has image and has character set and no class name: their bytes fit only when the class name is read on its own flag. A pin reader reads up to the filter list and skips the rest by the tag length |
| RemoveObject2 (28) | u16 depth |
| ShowFrame (1) | Empty. Ends the current frame |
| FrameLabel (43) | NUL-terminated name. An optional anchor byte may follow; it occurs nowhere in this movie |
| End (0) | Empty. Ends the movie or the sprite |

Display list rules, as the reader applies them: depth orders drawing, lowest first. PlaceObject with move set changes only the given fields of the object at that depth. Without move, it places a new object. RemoveObject2 removes the object at a depth. The list carries over from frame to frame. An object with a clip depth is not drawn; it masks every object above its depth up to and including its clip depth. A nested sprite draws its frame 0 with the parent's matrix and colour transform applied after its own.

### From edges to outlines

A shape stores edges, not outlines. Each edge carries the fill style on its left (fill style 0), the fill style on its right (fill style 1) and a line style. Left and right are taken in the direction the edge was drawn, with Y pointing down. The reader builds each fill as follows:

1. Per style set and fill index: take the edges whose fill style 1 is that index as they are, and the edges whose fill style 0 is that index reversed.
2. Index them by start point. Points are exact integers in twips, so equality is exact.
3. Start at any unused edge and follow unused edges until the walk returns to its start point. Each walk is one closed contour.
4. Draw the fill's contours together with the even-odd rule. That is the SWF default; no shape here sets the winding flag.

Lines are drawn separately. Consecutive edges with the same line style, where each starts at the previous end, form one open path.

Proof on the 130 vector symbols:

- 809 fills from 19,206 directed edges assemble into 1,606 contours.
- No vertex is unbalanced. No contour stays open. No edge has the same fill on both sides.
- There are 20 branch points, where the walk can continue in two directions; either choice gives the same filled area under even-odd.
- The side convention holds on 140 of the 143 shapes that the sprite reaches. Sampling those 143 shapes on a grid, 1,157 of 326,791 points disagree with it, all in the other three: FistFight (shape 433), WitcherHouse (558) and Enchanter (370). In some of their style sets the fill sits on the opposite side. FistFight's sets 0 to 11, for example, come from mirrored drawings. The opposite convention disagrees on 18,082 of 23,040 points of the agreeing shapes.
- Even-odd removes the difference. The parity of the raw edges (how many edges a ray from the point crosses) matches the even-odd fill of the assembled contours at all 1,168,000 sample points. Nonzero gives the same result everywhere, because no point is covered twice: the highest winding number is 1.

Worked symbols, small enough to check by hand:

| Label | Shape | Tag | Edges | Result |
|---|---|---|---|---|
| Entrance | 375 | DefineShape | 17, all with only fill style 1 | One contour, clockwise on screen |
| PlayerStash | 374 | DefineShape | 36: 11 with only fill style 0, 25 with both | Fill 1 (`#1d1d1b`): 5 contours, one outer and four holes. Fill 2 (`#89d889`): 4 contours, all outer |
| NoticeBoard | 373 | DefineShape4 | 16, all with only fill style 0 | 4 contours: three holes and one outer |
| Hairdresser | 368 | DefineShape | 126, 11 curved, 64 with both fills | Fill 1: 3 contours. Fill 2: 6 |

### The pin sprite

The pin artwork is the sprite with class name `panel_worldmap_fla.PinIcon_122` in SymbolClass, character id 565. Two things support that this is the right sprite. The ABC constant pool contains `PinIcon_122` and `panel_worldmap_fla:PinIcon_122`. And the sprite is placed under the instance name `mcPinIcon`, the name the code uses. The id is an export detail. The class name is what the code refers to, so a reader finds the sprite by class name. Neither is guaranteed to survive a new export of the movie. A similar class, `MC_PinIconQuestTracker_110` (id 635), is the quest tracker's icon and not used for map pins.

| Where it is placed | Instance name | Scale | Parents |
|---|---|---|---|
| MapPinIco (566) | `mcPinIcon` | 1.322723388671875 (FB 86,686), translation 0 | MapPinIco is `mcIcon` at scale 1 in StaticMapPinBase (567). Its frame 0 also holds `mcPingAnimation`, `mcHighlightAlt`, `mcPinGlow` and `mcPinRadius` |
| Sprite 604 | `mcIcon` | 1.79998779296875 (FB 117,964) | `mcIconContainer` in HubMapPinCategoryListRendererRef (612), which is `mcHubMapPinCategoryItem1` to `18` in MC_HubMapPinPanel (623), which is `mcHubMapPinPanel` in MapMenu: the filter list |
| MC_UserPinItemRendererRef (592) | `mcIcon` | 2.6013031005859375 (FB 170,479), translation 583, 579 twips | `mcUserPin1` to `6` in UserPinPanelRef (596): the user pin panel |

The sprite has 1,379 frames and 136 frame labels. Each label is on its own frame, and no two are equal. Every unlabelled frame shows the same display list as the frame before it, so a label names one picture. Its tags: ShowFrame 1,379, PlaceObject2 146, RemoveObject2 102, FrameLabel 136, PlaceObject3 2, End 1. In the long-form tag header, 138 of its 1,766 tags use it.

The labels, in frame order: RoadSign, Quest, Boat, Horse, Shopkeeper, Blacksmith, Armorer, BoatBuilder, Hairdresser, Alchemic, Enchanter, Container, NoticeBoardFull, NoticeBoard, PlayerStash, PlayerStashDiscoverable, Entrance, MonsterNest, MonsterNest_1, MonsterNest_2, MonsterNest_3, MonsterNestDisabled, MonsterHunt, PlaceOfPower, PlaceOfPowerDisabled, Enemy, EnemyDead, Harbor, MagicLamp, Herbalist, Player, racetrack, QuestAvailable, QuestAvailableHoS, QuestAvailableBaW, StoryQuest, ChapterQuest, SideQuest, MonsterQuest, TreasureQuest, TreasureHuntMappin, TreasureHuntMappin_1, TreasureHuntMappin_2, TreasureHuntMappin_3, TreasureHuntMappinDisabled, MonsterClue, Camp, DwarvenFurnace, Whetstone, ArmorRepairTable, BoatRace, GrindStone, Teleport, PlaceOfPowerStrong, FistFight, GenericFocus, Companion, Prostitute, QuestReturn, QuestGiverStory, QuestGiverChapter, QuestGiverSide, HorseRacingNPC, HorseRace, NonQuestHorseRace, QuestBelgard, QuestCoronata, QuestVermentino, Rift, User1, User2, User3, User4, Herb, Innkeeper, Cave, NotDiscoveredPOI, NotDiscoveredPOI_1, NotDiscoveredPOI_2, NotDiscoveredPOI_3, SpoilsOfWar, SpoilsOfWarDisabled, BanditCamp, BanditCamp_1, BanditCamp_2, BanditCamp_3, BanditCampDisabled, BanditCampfire, BanditCampfireDisabled, BossAndTreasure, BossAndTreasure_1, BossAndTreasure_2, BossAndTreasure_3, BossAndTreasureDisabled, Contraband, ContrabandDisabled, ContrabandShip, ContrabandShipDisabled, RescuingTown, RescuingTown_1, RescuingTown_2, RescuingTown_3, RescuingTownDisabled, DungeonCrawl, DungeonCrawlDisabled, Hideout, HideoutDisabled, Torch, Archmaster, InfestedVineyard, InfestedVineyard_1, InfestedVineyard_2, InfestedVineyard_3, InfestedVineyardDisabled, WineMerchant, DyeMerchant, Plegmund, PlegmundDisabled, WineContract, WineContractDisabled, SignalingStake, SignalingStakeDisabled, Stables, Bed, MutagenDismantle, AlchemyTable, Bookshelf, KnightErrant, KnightErrantDisabled, Cammerlengo, WitcherHouse, QuestObjective, QuestObjectiveOther, User5, User6, User7.

What a labelled frame contains:

- Matrices: the matrices that reach a shape never rotate or skew, and none mirrors (no negative determinant).
- Nesting: at most 3 sprites below the pin sprite. The labelled frames use 80 nested sprites, 78 of them in the vector frames, and every one has a single frame.
- Colour transforms: only in Enemy and EnemyDead (multiply 0.30859375, add 176 to red) and in HorseRacingNPC (add 176 to blue). All three are bitmap frames.
- Masks: clip depths occur in 20 frames: AlchemyTable, BanditCamp_1 to 3, BossAndTreasure_1 to 3, Cammerlengo, DyeMerchant, MonsterNest_1 to 3, NotDiscoveredPOI_1 to 3, RescuingTown_2 and 3, TreasureHuntMappin_1 to 3. The mask is always shape 4: one fill and no lines, placed 43 times. Masks are nested at most two deep.
- Ignored fields: ratio is set in 39 placements and does nothing for shapes. Filters appear in 2 placements: a glow on QuestAvailableBaW (sprite 406; colour `#fe864b`, blur 7 × 7, strength 634/256, 2 passes, outer, no knockout) and a drop shadow on QuestReturn. The outline measures in this section do not use them; the extractor's model carries each as a Filter layer that holds one Fill.

130 labels are pure vector. Six are not:

| Label | Why |
|---|---|
| Enemy, HorseRacingNPC, QuestObjective, QuestObjectiveOther | Bitmap fills (DefineSubImage characters 395, 560, 562) |
| EnemyDead | Mixed: the same kind of bitmap fill plus a vector stroke 1 px wide |
| QuestReturn | A DefineEditText character: text, not a shape. The earlier reader drew it as a vector frame |

The 130 vector labels draw 138 distinct shapes: 39 DefineShape, 65 DefineShape2 and 34 DefineShape4. No DefineShape3 is used. Five groups of labels draw the same picture:

- ChapterQuest, Companion, MonsterQuest, SideQuest and StoryQuest
- HorseRace and NonQuestHorseRace
- PlayerStash and PlayerStashDiscoverable
- QuestBelgard, QuestCoronata and QuestVermentino
- QuestGiverChapter and QuestGiverStory

Units and bounds:

- The sprite's origin is the pin's anchor. It lies inside the bounds of every symbol.
- Bounds in the sprite's own units: 72 to 473 twips wide (3.6 to 23.65 px) and 111 to 459 twips high (5.55 to 22.95 px). These are outline bounds: they exclude a filter's reach. In the extractor's model the viewBox includes it, so QuestAvailableBaW is 587 twips high with its glow (the tallest outline is Player's, 459) and QuestReturn is 301 high with its drop shadow.
- On the map the game scales them by 1.3227. At 1080p a symbol is therefore about 4.8 to 31.3 px wide on screen. That is before any scaling by code at run time, which was not checked.

Paint:

- 804 fill layers, all solid colours. No gradient.
- 76 strokes, all LINESTYLE2 in DefineShape4. 57 have round caps and round joins; 19 have no caps, miter joins and a miter limit of 10. None sets no-scale, hinting or a fill.
- Stroke widths after the placement matrix: 0.1 to 0.9 px. The common ones are 0.5 px (29) and 0.4 px (26).
- Most frequent colours: `#ffffff` 394, `#343433` 135 (fills and strokes), `#373535` 112, `#333333` 32, `#999999` 28, `#1d1d1b` 27, `#ff9900` 9, `#ffcc00` 9, `#89d889` 4. The tiered and user pins use their own palettes: 115 layers in 29 other colours.

### Pin types and frame labels

Every pin type stored in the pin files has a frame label of the same name:

- 32 `entityType` values in the `.w2em` files (1,060 records)
- 7 types in the `.w2qm` files (1,777 records)

All 39 match exactly. None needs a transformation, and none lacks a symbol.

| Stored types | Labels |
|---|---|
| RoadSign, Entrance, Whetstone, NoticeBoard, Rift, Harbor, ArmorRepairTable, Teleport, MagicLamp, PlayerStash, MutagenDismantle, AlchemyTable, Bed, Bookshelf, PlayerStashDiscoverable, WitcherHouse (`.w2em`) | The same name only |
| Contraband, BanditCampfire, PlaceOfPower, DungeonCrawl, SpoilsOfWar, WineContract, Plegmund, Hideout, KnightErrant, SignalingStake (`.w2em`) | The name and `<name>Disabled` |
| TreasureHuntMappin, BossAndTreasure, MonsterNest, RescuingTown, BanditCamp, InfestedVineyard (`.w2em`) | The name, `<name>_1` to `<name>_3` and `<name>Disabled` |
| SideQuest, ChapterQuest, MonsterQuest, TreasureQuest, HorseRace, StoryQuest, BoatRace (`.w2qm`) | The same name only |

17 labels end in `Disabled`. Sixteen belong to stored types; ContrabandShipDisabled is the 17th. NotDiscoveredPOI also has `_1` to `_3`.

How the game chooses a frame (`scripts\game\gui\menus\mapMenu.ws`):

- The type sent to the movie is `NameToString(pin.visibleType) + GetPinTypePostfix(pin)` (line 1115).
- `GetPinTypePostfix` returns `"_" + alternateVersion` when `alternateVersion` is above 0 and the pin is not disabled (lines 1176–1183).
- `AddPinTypeData` has the 17 Disabled visible types as cases (lines 1255–1287).
- `GetStoryQuestVisibleType` returns QuestObjective or QuestObjectiveOther (lines 1145–1174), and both are bitmap frames.

The atlas has no `alternateVersion` and no disabled state, because both are runtime state. So a stored pin's symbol is the label equal to its type.

The ActionScript constant pool supports the mapping without proving it:

- 109 of the 136 labels are string constants.
- Present: `gotoAndStop`, `gotoAndPlay`, `currentLabels`, `pinType`, `type`, `_type`, `isPinDisabled`, `funcIsPinDisabled`, `setDisabledPins`, `_`, `mcPinIcon` and `mcIcon`. There is no separate `Disabled` constant.
- `QuestHoS`, `QuestBaW`, `QuestLy` and `QuestAvailableLy` are constants with no frame label.
- The call that passes the type to `gotoAndStop` was not located, because no decompiler was used.

### Measured output form

The atlas form, specified in the plan task "Pin symbols from the world map movie", was built in a prototype and measured.

What it stores, per label:

- The bounds as an integer viewBox in twips.
- Fill, Stroke and Clip layers with absolute SVG path data (`M`, `L`, `Q`, `Z`) in twips, with at most one decimal, and the matrices applied.
- For each paint, its literal colour and, where the colour has a theme role, that role. The extractor's model no longer stores the role, since the pins are files in the game's colours and nothing read it.

Size and accuracy:

| Measure | Value |
|---|---|
| Size of the 130 symbols | 286,135 bytes of JSON, 76,065 with gzip level 9, 61,725 with Brotli quality 11 |
| Accuracy at 8× (Chromium, even-odd, against the earlier reader's SVG) | Largest channel difference 148 of 255. 0.312 % of inked pixels differ by more than 64, 1.90 % by more than 32 |
| Accuracy at 16× | Largest difference 161. 0.108 % of inked pixels differ by more than 64, 0.80 % by more than 32 |

The differences are anti-aliasing seams one pixel wide where two fills meet. Their share falls about threefold from 8× to 16×. Rounding to whole twips was tried and rejected: 0.38 % of pixels differed by more than 64 at 16×, with a largest difference of 205. Two runs gave byte-identical files.

That form is the extractor's model. Since Plan 04 Task SVG it is not published: the extractor writes each element as art files (below), and `pin-symbols.<hash>.json` and `ui-elements.<hash>.json` only index them.

### World view

The game's world view is the universe layer of the same movie, `panel_worldmap.redswf`: the map menu shows it when the player zooms out of a hub map. `tools/extract/world-view.ts` reads it into `data/world-view.<hash>.json` (`WorldViewFile` in `src/data/schema.ts`), named by `atlas.json`'s `worldView`. The ActionScript that drives it, decompiled by JPEXS, is `red.game.witcher3.menus.worldmap` (`UniverseArea.as`, `UniverseMap.as`, `UniverseMapContainer.as`, `MapMenu.as`, `BaseMap.as`).

- The stage is the sprite of class `UniverseMapContainer` (781), at frame 0. Every box of the file is in its stage px. The game places it inside `mcUniverseMap` (782, root depth 3, at 940.55, 510.65) at scale 1.1, which `BaseMap.as` scales by `UNIVERSE_MAP_ZOOM` 0.9, and moves it at run time to centre the current hub; the atlas instead fits the hubs into the window (docs/ui.md section 6.16).
- The backdrop is the container's placement of `UniverseMapImageRef` (767, scale 0.4763 at −139.40, 82.60). Its depth 1 places the external image 764 by its ID, as a character: `DefineExternalImage2` → `panel-worldmap{aba26261}_i2fc.dds`, 2100 × 1380, `TCM_DXTNoAlpha`, at scale 2.3063. Unlike the sub-images of the pins, this ID has no `0x90000` high half. The reader draws such a placement as the whole texture, one pixel 20 twips, clipped to its rectangle and smoothed (`placedImage` in `tools/extract/pin-symbols.ts`). Its depth 9 is shape 766, the darkened edges: four bitmap fills of sub-image 765 (a 190 × 13 strip of `i1.dds`) stretched along the four sides.
- A hub is each placement of the container whose sprite's class starts with `Hub_`. Its hub name is its instance name without `mc`, in snake case (`mcNoMansLand` is `no_mans_land`), except `mcWyzima`, `wyzima_castle`, and `mcToussaint`, `bob`, as `MapMenu.as` names them. The hub opens the region of the first area record (World areas above) whose `flashAreaName` is that name and whose world is in the build. Its label is the string `map_location_<hub>`, which `UniverseArea.as` gives `tfLabel`, else the area's `localisationName`. A hub the game opens at a set place, `GetAreaDefaultPosition` in `mapMenu.ws` (Novigrad's and Velen's areas), carries that place as `camera` in metres and metres per pixel, converted with the area's row of `minimap_settings.csv` (world size, texture size, `maxzoom`; docs/ui.md section 6.16). A hub without such an area is left out with a `world-view-hubs` coverage row, as `ShowToussaint(false)` hides Toussaint when the expansion is missing.
- Each hub sprite holds `mcIcon`, whose sprite has the frames `active` (0) and `inactive` (7, colour multiplied by 0.699, Kaer Morhen 0.672), with the game's drop shadow (#161210, blur 43, distance 1, strength 1.199). The icon is written at its `inactive` frame, drawn in the container's coordinates (`world-<hub>-rest`); the page draws the `active` frame with CSS (docs/ui.md section 6.16), and extractions before 2026-12-09 also wrote `world-<hub>-hover`. `tfLabel` is a 26 px `$NormalFont` text field in `#f3e7d6` with a drop shadow (#161210, blur 8, distance 1, strength 2.5, 3 passes); its box inside Flash's 2 px gutter, its alignment and its size are written, and the page sets the text. The labels are left or right aligned (Kaer Morhen, Novigrad and Velen right); a centred or justified label, which the page does not draw, stops the world view with its reason. `mcBorder` is never visible (alpha multiplied by 0; `highlightArea` is never called), and `mcPlayerIndicator`, `mcQuestIndicator` and the crosshair are run-time state, so none of them is read.
- `view` is the union of the icons' boxes, shadows included.
- `totals` is the hub's region's counts as its page counts them, written from the region's own files in the same run: `places`, the features file's pins (Gwent players included), and `quests`, its quest index's quests, absent for a region with none. The start page's card shows them without loading the region's files (docs/ui.md section 6.16); `tools/validate-dist.ts` checks each against the files. Extractions before 2026-12-10 have none.

Read from build 5.0.0.1145604: seven hubs, all joined (Toussaint, White Orchard, Skellige, Kaer Morhen, Novigrad, Velen, Vizima; Novigrad and Velen both open `velen-novigrad`). The backdrop's box is −1138.5, −736.1, 2307 × 1517; the edges' −1147.3, −746.35, 2330 × 1547; the view −410.6, −477.35, 944.65 × 1115.25. Each icon box is 175 × 157 px (Skellige 178 × 159, Kaer Morhen 175 × 170). Island of Mist and Spiral have no `flashAreaName` and no hub.

### Art files

Each pin picture and each interface element is written at build time into the git-ignored `public/data/`, under `data/pins/` or `data/ui/`, as one file per device pixel ratio 1, 2 and 3, named `<element>.<content hash>.<extension>` (`tools/extract/art.ts`, `tools/extract/svg.ts`). The indexes name the three files and the size in whole CSS px; a pin's entry also names its anchor. A file whose content is the same at two ratios is written once.

- **SVG** for every element that is not one bitmap. Chromium ignores `@media (resolution)` inside an SVG drawn as an image (measured), so each ratio has its own document, in which a stroke is at least one device pixel wide. The miter limit is written as 10, the canvas's: SVG's default is 4. A bitmap inside an element is embedded as a data URL, lossless WebP or PNG, whichever is smaller: an SVG drawn as an image loads nothing else. Where the bitmap is drawn smaller than its pixels, it is sampled on the ratio's device pixels first (bilinear, premultiplied, without mipmaps, `deviceSampled`), because Chromium mipmaps a bitmap inside an SVG image.
- **Lossless WebP or PNG**, whichever is smaller, for an element that is one bitmap clipped to its own quad (`pureBitmap`, corners within 0.5 twips), at every ratio. Where a ratio enlarges the bitmap and its quad, unrotated, fills the element's whole-px box to within 1 CSS px (`nativeBitmap`), the file is the bitmap at its own pixels, mirrored as the element mirrors it, and the browser scales it to the box: storing an enlargement adds bytes and no information, and the file is the same at each such ratio. This covers the crests, the quest bars, the group arrows, `objectiveCheck` and `questRowGradient` at every ratio, the tab icons at ratios 2 and 3, and `objectiveOver` at ratio 3 (its quad is 36.05 px tall in a 37 px box). Everywhere else the bitmap is sampled on that ratio's device pixels, the clip and the quad's edge each anti-aliased by area and the two coverages multiplied, as the canvas that drew these elements before did (measured against that canvas: trackerPinObjective within 8 levels in every pixel; the clip alone, or the quad alone, puts a pin's edge outside its fidelity thresholds). That covers a bitmap drawn smaller than its pixels, which Chromium would mipmap; the rotated pins (QuestObjective, QuestObjectiveOther, trackerPinObjective); Enemy and HorseRacingNPC, whose quad is a part of JPEXS's pin box at a fractional offset; and three elements that the browser's scaling put outside their fidelity thresholds (`SAMPLED_ONLY` in `tools/extract/art.ts`; Plan 04 Task SVG fix round 2, against the model renders): `dialogHeader` at ratios 2 and 3 (share 27.11 % and 27.12 %, SSIM 0.9805 and 0.9851, against limits of 2.00 % and 0.9950), `legendDisabled` at ratios 2 and 3 (share 40.28 % and 37.74 %, SSIM 0.8764 and 0.8130; it is the only one-bitmap element the game draws without smoothing, which the browser's bilinear scaling cannot match, so `nativeBitmap` also leaves out any bitmap drawn without smoothing) and `changeArrow` at ratio 3 (SSIM 0.9942). A file at the bitmap's own pixels is never drawn at a fractional size: the box is the index's whole px. The map vignette (worldmap 786) is a bitmap the game enlarges to 2930.5 × 1053.5 px; it stays one lossless WebP or PNG at its own pixels, which the page enlarges, because its box stretches with the map area.
- **Lossy WebP** at quality 90 (`ART_QUALITY`; the map tiles use 80 since 2026-12-17), for the world view's backdrop alone (`ArtWriter.painting`): a 2100 × 1380 painting stored as DXT1, which lossless WebP writes in 1,840,608 bytes and quality 90 in 355,348, for the page that every visit opens first. It is the same file at every ratio, enlarged by the page. It is not a fidelity target (docs/ui.md section 6.16).
- **Text** of a pin is already glyph outlines in the model (DefineFont3), so it is written as paths.

The simplification pass runs on every document: layers that draw nothing (an invisible paint, empty path data, an image clipped to nothing, a clip or filter left without layers) are dropped; path coordinates keep the model's tenth of a twip, other numbers at most 3 decimals (4 for opacities, 5 for matrices and placements); path data takes, per command, the shorter of the absolute and the relative form, without repeated letters or needless separators; colours take the three-digit form where they can; a run of fills or strokes of one paint shares one `<g>` that carries the paint. Paths are not joined into one path of several contours: Chromium anti-aliases such a path by another method, which took MagicLamp's map picture at ratio 1 from 10.94 % of pixels differing to 13.73 %, outside its threshold. SVGO 4.1.0 was not used: it installs 17 packages, 9.8 MB (svgo alone 1,494,938 bytes unpacked), to do what the pass does on the model, where the geometry is known, in about 150 lines.

Sizes, from build 5.0.0.1145604 (gzip level 9 per file):

| Files | Count | Bytes | Gzip |
|---|---|---|---|
| Before: the two JSON files of layers and 34 PNGs | 36 | 587,425 | 335,471 |
| After: all art files and the two indexes | 412 | 1,136,620 | 726,131 |
| After, what a page at ratio 1 loads at most | 332 | 751,912 | 404,744 |
| After, at ratio 2 | 332 | 801,217 | 452,881 |
| After, at ratio 3 | 332 | 841,295 | 492,945 |

"At most" is every file of that ratio: the region page loads its region's pin types, `/design` all of them. Per ratio, without the two indexes (330 files; bytes / gzip):

| Ratio | Vector parts of the SVGs | Embedded bitmaps, as base64 | WebP and PNG files |
|---|---|---|---|
| 1 | 449,442 / 209,485 | 133,126 / 101,233 (10) | 82,414 / 83,201 |
| 2 | 449,121 / 209,422 | 139,814 / 106,488 (10) | 125,352 / 126,146 |
| 3 | 449,133 / 209,424 | 139,814 / 106,488 (10) | 165,418 / 166,208 |

Plan 04 Task SVG's fix round 1 sampled every enlarged bitmap on the device pixels, which took a page's gzip from 425,224 to 574,431 bytes at ratio 2 and from 424,231 to 719,853 at ratio 3; files at the bitmap's own pixels (fix round 3) brought it to 452,881 and 492,945. Of what remains, the dialog header is the largest raster (57,598 bytes at ratio 2, 89,520 at ratio 3). Base64 is not what makes the SVGs large: gzip takes it back to about the binary's size.

The true bitmaps still embedded, each one quad among vector layers, at every ratio:

| Element | Bitmaps | Vector shapes in the file, clip paths included |
|---|---|---|
| `EnemyDead` map and legend pictures | 1 | 2 |
| `pinGlow` (symbol) and the selection glow (`pinGlow-selected`) | 1 | 5 |
| `questDetailMain`, `questDetailSecondary`, `questDetailContract`, `questDetailTreasureHunt` | 1 each | 2 |
| `tabSelectedBand` | 2 | 2 |

Identical bitmaps embedded more than once within one ratio: none at ratio 1; two at ratios 2 and 3, each in two files. `EnemyDead`'s map and legend pictures embed the same 480-byte WebP, and `pinGlow` and the selection glow the same 1,262-byte one. A shared WebP is not possible as long as each stays one picture: an SVG drawn as an image loads no other file, and an OpenLayers `Icon` draws one image. Sharing would split each into a WebP and an SVG drawn over it, two `Icon`s on the map and two layers on the page, to save 1,742 bytes per ratio.

### References and what was not verified

- SWF File Format Specification, version 19 (Adobe), for every structure in this section except the container and the Scaleform tag numbers, which were read from the files.
- `scripts\game\gui\menus\mapMenu.ws` for the type and postfix rules.

Not verified:

- Which ActionScript code moves the pin sprite to a frame, and whether it uses the type string unchanged. Settled by decompiling the methods of the pin classes that reference `gotoAndStop`.
- What `alternateVersion` means, and whether the game ever sends a type with a postfix that has no label (for example `SpoilsOfWar_1`). Settled by the code above, together with the native code that sets `alternateVersion`.
- Other game builds, and movies of SWF version 17 and 43. Only the container was checked on those, not their tags. The pin movie is SWF 12. The English font movie, `fonts_en.redswf`, is SWF 15; its tags are read, and its three DefineFont3 fonts of 383 glyphs each end exactly at their lengths, kerning tables included.
- The internals of the Scaleform tags 1000, 1008 and 1009. They are skipped by length.
- Whether Flash would ignore a stroke inside a mask. This does not matter here, because the only mask shape has no lines.
- How thin a stroke the game really draws. Strokes of 0.1 px are kept as stored.
- Whether the origin of MapPinIco is exactly the map point of the pin, and whether code rescales pins at run time. Settled by the map menu's placement code.
- Which of the two orderings of a new styles record's selections is right in general. This build cannot tell them apart.

## Map calibration

How world metres map to pixels of the painted regional map and of the outdoor minimap. Read on 2026-12-08 from build `5.0.0.1145604`. The parameter source was found, so nothing here is a fitted transform: the formulas come from the game's own Flash code and the numbers from its data files. They were checked against the artwork in every region except where the "Not verified" list says otherwise.

### Where the parameters come from

| What | File | Property or line |
|---|---|---|
| Base-game region parameters | `gameplay\globals\minimap_settings.csv` in `startup.bundle` (1,455 bytes, `;`-separated, one header row) | Columns `world size`, `tile number`, `minimap texture size`, `world map texture size`, `worldmap min lod`, `worldmap max lod`, `vminx` to `vmaxy`, `sminx` to `smaxy`. The row is chosen by the column `map area` |
| Loading of that table | `scripts\game\r4Game.ws` | Line 712 `LoadCSV("gameplay\globals\minimap_settings.csv")`; getters at lines 2173 (size), 2192 (tile count), 2211 (exterior texture size), 2250 (map texture size), 2269 and 2288 (min and max LOD), 2346–2403 (Vmin, Vmax), 2422–2479 (Smin, Smax) |
| Toussaint parameters | `dlc\bob\activation_bob.reddlc` in `bob.bundle`, chunk `CR4WorldDescriptionDLC` | `worldMiniMapSize`, `worldMiniMapTileCount`, `worldMiniMapExteriorTextureSize`, `worldMiniMapTextureSize`, `worldMiniMapMinLod`, `worldMiniMapMaxLod`, `worldMiniMapVminX` to `VmaxY`, `worldMiniMapSminX` to `SmaxY` |
| Terrain square | `CClipMap` chunk of each `.w2w` | `terrainSize`, `numTilesPerEdge`, `terrainCorner` |
| Painted map call | `scripts\game\gui\menus\mapMenu.ws` | `UpdateMapSettings()` at line 2028; the `m_fxSetMapSettings` call at line 2087 passes map size, tile count, texture size, min LOD, max LOD and image path |
| Map folder name | `scripts\game\commonMapManager.ws` | `GetMapName`, line 814: the world file name without `.w2w`, so `spiral` and not the table's `the_spiral` |
| Minimap call | `scripts\game\gui\hud\modules\hudModuleMinimap2.ws` | `LoadMinimapSettings()` at line 784; `world.GetTerrainParameters` at line 798; `GetMiniMapExteriorTextureSize` at line 806; the Flash call at line 831 |
| Painted map formula | `gameplay\gui_new\swf\worldmap\panel_worldmap.redswf` in `r4gui.bundle` | `HubMap.WorldXToMapX` and `WorldYToMapY`, `ImageContainer.CreateLod`, `CreateBoundaries` and `CreateTiles`, `HubMapTile`, `HubMapPreview` |
| Minimap formula | `gameplay\gui_new\swf\hud\hud_minimap2.redswf` in `startup.bundle` | `HudModuleMinimap2.SetMapSettings` and `UpdatePosition`, `minimap2.HubMapContainer.GetTileFilename` and `InitializeTilePositions` |
| Tile images | `content\content0\texture.cache` | The only texture cache in the installation; it also holds the Toussaint tiles |

- The `CClipMap` values equal the table's or the `.reddlc`'s world size and tile number in all 8 regions.
- `terrainCorner` is (−W/2, −W/2) in all 8 regions, so the terrain square is centred on world (0, 0).
- The table's `minimap texture size` equals the pixel size of the minimap tile files in all 7 regions that have minimap tiles.

### Formulas

World x is east and y is north, in metres. Pixel `col` runs right and `row` runs down; (0, 0) is the top-left corner of the top-left pixel. `W` is the world size and `N` is the tile number.

Painted map, level `L`: `2^L × 2^L` tiles of 1,024 pixels span `W`. The file is `level<L>\tile<X>x<Y>.jpg`; X counts from the west and Y from the south.

```
metresPerPixel = W / (1024 * 2^L)
full grid:   col = (x / W + 0.5) * 1024 * 2^L        row = (0.5 - y / W) * 1024 * 2^L
tile:        X = floor(col / 1024)                   Y = 2^L - 1 - floor(row / 1024)
mosaic of existing tiles (X in Xmin..Xmax, Y in Ymin..Ymax; tile (X,Y) at column (X-Xmin)*1024, row (Ymax-Y)*1024):
             col_m = col - Xmin * 1024               row_m = row - (2^L - 1 - Ymax) * 1024
inverse:     x = (col / (1024 * 2^L) - 0.5) * W      y = (0.5 - row / (1024 * 2^L)) * W
top-left of the mosaic in world: ( -W/2 + Xmin * W/2^L ,  -W/2 + (Ymax + 1) * W/2^L )
```

In the Flash code, map units are `u = x·2048/W` and `v = −y·2048/W`. Tile (i, j) of level `L` is placed at `((i − T)·1024/T, (T − j − 1)·1024/T)` with `T = 2^(L−1)`, scaled by `1/T`. That is the same statement as above.

Minimap: `N × N` tiles of `S` pixels span `W`. The file is `tile<X>x<Y>.jpg`, with the same X and Y directions.

```
tileMetres = W / N          metresPerPixel = tileMetres / S
full grid:   col = (x + W/2) / tileMetres * S        row = (N - (y + W/2) / tileMetres) * S
tile:        X = floor((x + W/2) / tileMetres)       Y = floor((y + W/2) / tileMetres)
mosaic:      col_m = col - Xmin * S                  row_m = row - (N - 1 - Ymax) * S
inverse:     x = col / S * tileMetres - W/2          y = (N - row / S) * tileMetres - W/2
top-left of the mosaic in world: ( -W/2 + Xmin * tileMetres ,  -W/2 + (Ymax + 1) * tileMetres )
```

Level 0 is one 1,024-pixel image of the whole `W × W` square: `col = 512 + x·1024/W`, `row = 512 − y·1024/W`. The game uses it only as the preview image, through `HubMapPreviewZoomContainer`.

Visibility and scroll boundaries are in map units: 2,048 units span `W`, the origin is world (0, 0), and y is north-up. Metres are units × `W`/2048.

- The world map masks the artwork to the rectangle `vminX..vmaxX`, `vminY..vmaxY` (`HubMapContainer.UpdateGradient`).
- A pin counts as inside when `vminX < 2048x/W < vmaxX` and `vminY < 2048y/W < vmaxY` (`HubMap.isInsideWorldBounds`).
- `Smin` and `Smax` clamp the map centre in the same units.
- For each level the game requests tiles from the one containing `vmin + 1` to the one containing `vmax − 1`, with tile index `floor(units / (1024/T)) + T`.

### Parameters per region

| Region (`map area`) | W (m) | N | Minimap S (px) | LOD min–max | vminX, vmaxX, vminY, vmaxY | sminX, smaxX, sminY, smaxY |
|---|---|---|---|---|---|---|
| `novigrad` (`AN_NMLandNovigrad`) | 8,625 | 46 | 512 | 2–4 | −500, 910, −510, 785 | −200, 660, −330, 665 |
| `skellige` (`AN_Skellige_ArdSkellig`) | 7,472 | 32 | 512 | 1–4 | −1024, 1024, −820, 970 | −730, 845, −600, 777 |
| `kaer_morhen` (`AN_Kaer_Morhen`) | 8,000 | 16 | 1,024 | 3–4 | −270, 280, −260, 370 | −120, 125, −170, 300 |
| `prolog_village` (`AN_Prologue_Village`) | 2,000 | 16 | 512 | 1–3 | −900, 1024, −623, 660 | −444, 565, −385, 434 |
| `wyzima_castle` (`AN_Wyzima`) | 3,600 | 9 | 256 declared, no files | 4–4 | −128, 128, −128, 128 | −32, 32, −22, 32 |
| `island_of_mist` (`AN_Island_of_Myst`) | 1,868 | 4 | 1,024 | 2–2 | −700, 790, −160, 835 | −290, 370, 50, 630 |
| `spiral` (`AN_Spiral`; table name `the_spiral`) | 8,000 | 24 | 1,024 | 2–2 | −512, 1024, −1024, 0 | −412, 924, −924, 100 |
| `bob` (`AN_Bob`; from the `.reddlc`) | 8,000 | 32 | 512 | 2–4 | −660, 600, −740, 350 | −360, 300, −590, 200 |

The world map texture size is 1,024 in every region.

Visible world rectangle in metres:

| Region | x min to max | y min to max |
|---|---|---|
| `novigrad` | −2105.71 to 3832.40 | −2147.83 to 3305.97 |
| `skellige` | −3736 to 3736 | −2991.72 to 3538.98 |
| `kaer_morhen` | −1054.69 to 1093.75 | −1015.63 to 1445.31 |
| `prolog_village` | −878.91 to 1000 | −608.40 to 644.53 |
| `wyzima_castle` | −225 to 225 | −225 to 225 |
| `island_of_mist` | −638.48 to 720.57 | −145.94 to 761.61 |
| `spiral` | −2000 to 4000 | −4000 to 0 |
| `bob` | −2578.13 to 2343.75 | −2890.63 to 1367.19 |

### Finest-level mosaics

In the mosaic of the existing tiles, `col = x/mpp + colOffset` and `row = −y/mpp + rowOffset`.

| Region, layer | Tiles X, Y | Mosaic (px) | m/px | Top-left world (x, y) | colOffset, rowOffset |
|---|---|---|---|---|---|
| `novigrad` map L4 | 5–15, 4–14 | 11264 × 11264 | 0.52642822265625 | −1617.1875, 3773.4375 | 3072, 7168 |
| `novigrad` minimap | 18–43, 15–41 | 13312 × 13824 | 0.3662109375 | −937.5, 3562.5 | 2560, 9728 |
| `skellige` map L4 | 0–15, 0–15 | 16384 × 16384 | 0.4560546875 | −3736, 3736 | 8192, 8192 |
| `skellige` minimap | 4–29, 6–28 | 13312 × 11776 | 0.4560546875 | −2802, 3035.5 | 6144, 6656 |
| `kaer_morhen` map L4 | 5–10, 5–10 | 6144 × 6144 | 0.48828125 | −1500, 1500 | 3072, 3072 |
| `kaer_morhen` minimap | 6–9, 5–10 | 4096 × 6144 | 0.48828125 | −1000, 1500 | 2048, 3072 |
| `prolog_village` map L3 | 1–7, 1–6 | 7168 × 6144 | 0.244140625 | −750, 750 | 3072, 3072 |
| `prolog_village` minimap | 3–13, 4–12 | 5632 × 4608 | 0.244140625 | −625, 625 | 2560, 2560 |
| `wyzima_castle` map L4 | 7–8, 7–8 | 2048 × 2048 | 0.2197265625 | −225, 225 | 1024, 1024 |
| `wyzima_castle` minimap | none | | | | |
| `island_of_mist` map L2 | 0–3, 0–3 | 4096 × 4096 | 0.4560546875 | −934, 934 | 2048, 2048 |
| `island_of_mist` minimap | 1–2, 2–3 | 2048 × 2048 | 0.4560546875 | −467, 934 | 1024, 2048 |
| `spiral` map L2 | 1–3, 0–1 | 3072 × 2048 | 1.953125 | −2000, 0 | 1024, 0 |
| `spiral` minimap | 6–17, 0–9 | 12288 × 10240 | 0.3255208333 | −2000, −666.6667 | 6144, −2048 |
| `bob` map L4 | 2–12, 1–11 | 11264 × 11264 | 0.48828125 | −3000, 2000 | 6144, 4096 |
| `bob` minimap | 7–28, 5–24 | 11264 × 10240 | 0.48828125 | −2250, 2250 | 4608, 4608 |

Every painted tile is 1024 × 1024 and every tile name ends in `.jpg`.

### What the atlas publishes for Velen and Novigrad

Computed on 2026-12-08 from the formulas and the tile list. The game's grid has its origin at the top-left corner of the world square, (−4312.5, 4312.5), with tile x equal to the game's X and tile y counted from the top. The atlas publishes that grid moved against the artwork offset (Artwork against buildings, below): the minimap origin is (−4310.62, 4310.72) and the painted map's (−4310.59, 4311.24).

- Painted map: the game supplies levels 0, 2, 3 and 4 at 8.4228515625, 2.105712890625, 1.0528564453125 and 0.52642822265625 m/px, with 1 + 9 + 36 + 121 = 167 tiles. Level 1 does not exist. Since 2026-12-17 the atlas builds one level between z 0 and the game's level 2, at 4.21142578125 m/px, by halving level 2 into 4 tiles, so the painted map publishes z 0 to 4 and 171 tiles (`withScreenLevel`; docs/performance.md, Tiles). Toussaint, Kaer Morhen and Isle of Mist, whose first two levels are also more than twice apart, get the same level; Skellige and White Orchard have level 1, and Spiral and Vizima one level.
- Minimap: the game has one scale, 0.3662109375 m/px with 585 tiles. Coarser levels are built by halving, aligned to the grid origin, until one tile holds the region. That gives 7 levels with 1, 2, 4, 14, 44, 160 and 585 tiles, 810 in all, from 23.4375 m/px down to 0.3662109375 m/px.
- In full-grid pixels at the finest level of the game's grid, the Downwarren signpost is at (10939.316, 8816.406) on the painted map and at (15725.267, 12673.583) on the minimap. Subtracting the mosaic's first tile gives the mosaic pixels in the control-point table below. Those pixels are of the artwork as the game stores it. The published control points move against the offset: east ÷ resolution in x and −north ÷ resolution in y, which is −3.63, −2.39 px on the painted map and −5.13, −4.86 px on the minimap (`tests/tiles/real-game.test.ts`).

### Tile counts read from this build

- The texture cache lists 838 entries under `gui_new\maps` and 1,610 under `gui_new\minimaps`.
- Painted map files per level:

| Region | Files by level | Note |
|---|---|---|
| `novigrad` | L0 1, L2 9, L3 36, L4 121 | |
| `skellige` | L0 1, L1 4, L2 16, L3 64, L4 256 | |
| `kaer_morhen` | L0 1, L3 16, L4 36 | |
| `prolog_village` | L0 1, L1 4, L2 16, L3 42 | |
| `wyzima_castle` | L0 1, L3 4, L4 4 | L3 is outside its LOD range 4–4; L0 is blank (Blank levels) |
| `island_of_mist` | L0 1, L2 15 | `tile0x0` is missing |
| `spiral` | L2 9 | No level 0. Six tiles are in the grid; `tile1x-1`, `tile2x-1` and `tile3x-1` are outside it |
| `bob` | L0 1, L2 16, L3 42, L4 121 | |

- Minimap files, present out of the bounding rectangle: `novigrad` 585 of 702, `skellige` 598 of 598, `kaer_morhen` 24 of 24, `prolog_village` 99 of 99, `island_of_mist` 4 of 4, `spiral` 24 of 120, `bob` 276 of 440, `wyzima_castle` none.
- Requested tiles that have no file: `novigrad` L4 column X4 and `prolog_village` L3 column X0. The game's rule requests them because the visibility rectangle reaches into them.
- Files the game never requests: the three `spiral` files with Y of −1, which are outside the grid; and in `bob` L2 row Y3, L3 rows Y0 and Y6, and L4 rows Y1 and Y11, which are beyond the requested range.
- Other counts: the settings table has 8 rows (7 regions plus `none`); 10 `.w2w` files were parsed; the world map movie has 536 ActionScript classes and the minimap movie 233.

### Level-0 padding

Level 0 always covers the full `W × W` square, so a region painted over a smaller area has black borders.

| Region | Non-black box (columns; rows) | Black fraction | Note |
|---|---|---|---|
| `novigrad` | 256–1023; 0–767 | 0.4375 | Exactly the L2 tile coverage X1–3, Y1–3 |
| `kaer_morhen` | 319–704; 319–704 | 0.8593 | Matches the L4 tile coverage 320–703 |
| `wyzima_castle` | none | 1.0 | Entirely black |
| `skellige` | full | 0 | |
| `prolog_village` | full | 0 | |
| `island_of_mist` | full | 0.0616 | |
| `bob` | full | 0.1897 | |
| `spiral` | | | No level-0 file |

### Blank levels

Read on 2026-12-14 from build `5.0.0.1145604`, every painted and minimap tile decoded by the extractor's own BC3 reader. `wyzima_castle` level 0 is the game's own black square, not a decoding fault: the 1,048,576 bytes of its BC3 blocks compress to 2,067 bytes in the cache (a real 1,024 × 1,024 tile takes 187,590 to 381,917), every one of its pixels decodes to (0, 0, 0, 255), and the same reader decodes the other 837 painted tiles and all 1,610 minimap tiles with colour. No other level of any region is blank: every other painted level has a pixel at least 156 bright in its brightest channel (`wyzima_castle` L4 is the darkest), and no minimap tile is darker than that bound either. The level-0 squares with large black borders, such as `kaer_morhen` (0.8593 black, above), keep their art.

Rule (2026-12-14): the tile stage leaves out a level whose every tile is blank, every pixel transparent or no brighter than 8 in each of R, G and B, and the finer levels move up (`withoutBlankLevels`, `isBlank`). In a BC3 colour endpoint, the cutoff of 8 is one step above zero for five-bit red and blue and two steps for six-bit green (`tools/extract/dxt.ts`). A single visible pixel above it in any channel keeps the entire level, regardless of the border area. The coverage report counts omitted tiles as `blank-level`. Only Vizima changes: its painted layer publishes L4 alone (4 tiles, 0.2197 m per pixel), so its overview inset and zoom-out limit come from that level (`docs/ui.md`, sections 6.19 and 9.5). The 4 L4 files are byte for byte the ones published before, under `z` 0 instead of 1.

### Control points on Velen and Novigrad

- The pixels below are of the artwork as the game stores it, before the artwork offset that the atlas applies (Artwork against buildings). The residuals were judged by eye on that artwork. Several minimap bounds (1.1 to 1.5 m) are smaller than the 2.59 m the roofs measure, so those by-eye bounds were too tight.
- World coordinates are the fast-travel signpost pins of the pin resources.
- A crop of each layer was viewed for every point. The residual is an upper bound, estimated by eye on a 4× crop, of the distance from the predicted pixel to the named feature. Signposts are not drawn in either layer, so the bound includes the signpost's own offset from the feature.
- The formula has no fitted coefficient, so nothing was fitted on the other points. "Held out" (H) only means that the point was designated before its crop was viewed. No number was changed after any crop was viewed.
- Pixels are in the mosaic of existing tiles at the finest level.

| Point | World x, y | Map L4 col, row | Residual | Minimap col, row | Residual | Feature at the predicted pixel |
|---|---|---|---|---|---|---|
| `downwarren` | 1446.26, −328.70 | 5819.3, 7792.4 | ≤ 6 px, 3.2 m | 6509.3, 10625.6 | ≤ 8 px, 2.9 m | Village path T-junction |
| `crossroads_inn` | 515.10, 552.53 | 4050.5, 6118.4 | ≤ 4 px, 2.1 m | 3966.6, 8219.2 | ≤ 4 px, 1.5 m | Inn courtyard, where the yard paths meet |
| `temple_bridge_south` | 643.80, 2064.91 | 4295.0, 3245.5 | ≤ 5 px, 2.6 m | 4318.0, 4089.4 | ≤ 5 px, 1.8 m | South-east end of the covered bridge to Temple Isle |
| `oxenfurt_west` | 1706.57, 903.22 | 6313.8, 5452.3 | ≤ 4 px, 2.1 m | 7220.1, 7261.6 | ≤ 4 px, 1.5 m | Street just inside Oxenfurt's western gate |
| `mudwell` | 243.54, −1175.38 | 3534.6, 9400.8 | ≤ 3 px, 1.6 m | 3225.0, 12937.6 | ≤ 3 px, 1.1 m | Road at the hamlet's north-west entrance |
| `shipwreck_shore` | −601.15, −64.78 | 1930.0, 7291.1 | ≤ 5 px, 2.6 m | 918.5, 9904.9 | ≤ 6 px, 2.2 m | Edge of the coast road beside a rock outcrop |
| `demolished_mansion` | 2389.93, 997.58 | 7611.9, 5273.0 | ≤ 3 px, 1.6 m | 9086.1, 7003.9 | ≤ 3 px, 1.1 m | Road just before the ruined mansion wall |
| `gustfields_vinyards` | 972.12, 2525.83 | 4918.6, 2369.9 | ≤ 3 px, 1.6 m | 5214.6, 2830.8 | ≤ 3 px, 1.1 m | Y-junction at the south end of the vineyard |
| `marauders_bridge` | 1549.80, 336.87 | 6016.0, 6528.1 | ≤ 4 px, 2.1 m | 6792.0, 8808.1 | ≤ 4 px, 1.5 m | East end of the bridge deck |
| `popiels_tower` | 238.17, −774.05 | 3524.4, 8638.4 | ≤ 8 px, 4.2 m | 3210.4, 11841.7 | ≤ 8 px, 2.9 m | Fyke Isle shore, outside the south gap of the ring wall |
| `novigrad_garrison` (H) | 2414.37, −976.57 | 7658.3, 9023.1 | ≤ 6 px, 3.2 m | 9152.8, 12394.7 | ≤ 6 px, 2.2 m | Road junction beside the large red-roofed building |
| `ep1_arnskrone_castle` (H) | 2727.69, 1701.49 | 8253.5, 3935.8 | ≤ 5 px, 2.6 m | 10008.4, 5081.8 | ≤ 5 px, 1.8 m | Path bend west of the ruined round tower |
| `grassy_knoll_lighthouse` (H) | 61.24, 1628.16 | 3188.3, 4075.2 | ≤ 4 px, 2.1 m | 2727.2, 5282.0 | ≤ 4 px, 1.5 m | Path fork east of the lighthouse |
| `reef_fort` (H) | −283.57, 926.20 | 2533.3, 5408.6 | ≤ 4 px, 2.1 m | 1785.7, 7198.9 | ≤ 4 px, 1.5 m | Mainland end of the causeway to the fort islet |

- The points span x −601 to 2728 and y −1175 to 2526. `ep1_arnskrone_castle` is a Hearts of Stone pin; the others are from the base resource. `popiels_tower` is the signpost record, not the harbour of the same name.
- For all 14 points both crops show the same feature under the marker. A numerical check agrees: at each point the painted artwork sits 0.96 to 1.85 minimap pixels south of the minimap artwork and within ±0.23 pixels east-west.
- Over the whole region (308 accepted windows of 399), the painted L4 artwork is 0.52 ± 0.11 m south of the minimap artwork and 0.03 ± 0.04 m west. That is 1.0 L4 pixel, or 1.4 minimap pixels. L3, L2 and L0 show the same offset (0.55, 0.44 and 0.44 m).

### Other regions

Residuals are by-eye upper bounds, as above. All of these points were designated held out.

| Region | Point | World x, y | Map col, row | Residual | Minimap col, row | Residual |
|---|---|---|---|---|---|---|
| `skellige` | `kaer_trolde_bridge` | −98.64, 746.47 | 7975.7, 6555.2 | ≤ 5 px, 2.3 m | 5927.7, 5019.2 | ≤ 5 px, 2.3 m |
| `skellige` | `larvik` | 2752.61, 58.17 | 14227.7, 8064.4 | ≤ 5 px, 2.3 m | 12179.7, 6528.4 | ≤ 5 px, 2.3 m |
| `skellige` | `spikeroog_harbor` | −1648.52, 1415.16 | 4577.3, 5088.9 | ≤ 3 px, 1.4 m | 2529.3, 3552.9 | not viewed |
| `skellige` | `faroe_harbor` | 1751.56, −1906.31 | 12032.7, 12372.0 | not viewed | 9984.7, 10836.0 | ≤ 4 px, 1.8 m |
| `bob` | `corvo_bianco_ft` | −337.03, −785.82 | 5453.8, 5705.4 | ≤ 5 px, 2.4 m | 3917.8, 6217.4 | ≤ 5 px, 2.4 m |
| `bob` | `tesham_mutna_ft` | 3.75, −2143.67 | 6151.7, 8486.3 | ≤ 6 px, 2.9 m | 4615.7, 8998.3 | ≤ 6 px, 2.9 m |
| `bob` | `merchants_camp_ft` | 10.72, 262.78 | 6166.0, 3557.8 | ≤ 3 px, 1.5 m | 4630.0, 4069.8 | ≤ 3 px, 1.5 m |
| `bob` | `old_ruins_ft` | 1101.56, −793.95 | 8400.0, 5722.0 | ≤ 4 px, 2.0 m | 6864.0, 6234.0 | ≤ 4 px, 2.0 m |
| `kaer_morhen` | `kaer_morhen_entrance` | −82.62, −46.85 | 2902.8, 3167.9 | ≤ 4 px, 2.0 m | 1878.8, 3167.9 | ≤ 4 px, 2.0 m |
| `kaer_morhen` | `km_outpost_ruins` | −85.50, 824.57 | 2896.9, 1383.3 | ≤ 4 px, 2.0 m | 1872.9, 1383.3 | ≤ 4 px, 2.0 m |
| `kaer_morhen` | `lake_house` | 25.69, 284.25 | 3124.6, 2489.9 | ≤ 4 px, 2.0 m | 2100.6, 2489.9 | ≤ 4 px, 2.0 m |
| `prolog_village` | `woesong_bridge` | 100.99, −8.50 | 3485.7, 3106.8 | ≤ 3 px, 0.7 m | 2973.7, 2594.8 | ≤ 9 px, 2.2 m |
| `prolog_village` | `Nilfgaard_camp` | −353.84, 384.70 | 1622.7, 1496.3 | ≤ 6 px, 1.5 m | 1110.7, 984.3 | ≤ 6 px, 1.5 m |
| `prolog_village` | `ransacked_village` | 509.14, −74.77 | 5157.4, 3378.3 | ≤ 4 px, 1.0 m | 4645.4, 2866.3 | ≤ 10 px, 2.4 m |
| `wyzima_castle` | `Vyzima castle entrance` | 11.78, −23.32 | 1077.6, 1130.1 | no bound | | |
| `spiral` | pin `MISSING_NAME_DC68A555…` | −671.00, −2248.41 | 680.5, 1151.2 | no bound | 4082.7, 4859.1 | no bound |
| `spiral` | pin `MISSING_NAME_77462E26…` | −1668.95, −2567.15 | 169.5, 1314.4 | not viewed | 1017.0, 5838.3 | not viewed |

- `wyzima_castle`: the region's only pin lands inside the drawn floor plan, at the south end of the long hall. That is a plausibility check, not a measured residual.
- `spiral`: the painted map is a schematic drawing, not a terrain render. The pin lands inside a rendered minimap patch. No landmark comparison was possible.

Painted map against minimap over a whole region. The value is the painted artwork relative to the minimap artwork; zero means the two agree to the pixel.

| Region | Level | Accepted of tried windows | East (m) | North (m) |
|---|---|---|---|---|
| `skellige` | L4 | 220 of 720 | 0.0005 ± 0.003 | −0.0002 ± 0.003 |
| `bob` | L4 | 267 of 420 | 0.000 ± 0.001 | 0.000 ± 0.001 |
| `kaer_morhen` | L4 | 211 of 247 | 0.000 ± 0.001 | 0.000 ± 0.001 |
| `island_of_mist` | L2 | 213 of 289 | 0.000 ± 0.001 | 0.000 ± 0.001 |
| `prolog_village` | L3 | 348 of 456 | −0.2439 ± 0.001 | −1.9531 ± 0.001 |
| `novigrad` | L4 | 308 of 399 | −0.031 ± 0.037 | −0.524 ± 0.112 |

- The `prolog_village` offset is exactly 1 pixel west and 8 pixels south, in both layers' pixels. Its coarser levels show 0.20 to 0.24 m east and 1.71 to 1.78 m south.
- The coarser levels of `skellige`, `bob`, `kaer_morhen` and `island_of_mist` agree with their minimaps within 0.06 m. The one exception is `bob` L0 (0.56 m west, 0.39 m north), which is 0.07 of a level-0 pixel.
- `spiral` cannot be measured this way.

Artwork against terrain. The water outline in the artwork was compared with the water outline from the terrain height data in the `.w2w` (`cookedMipStackHeight`). This check uses no pins. The values describe the artwork as stored, before the artwork offset; after it, the Novigrad minimap's north-coast residual is +0.85, −1.85, still inside the 11.72 m height cell. Values are artwork relative to terrain, east then north, in metres.

| Region | Height cell (m) | Minimap | Painted map |
|---|---|---|---|
| `novigrad`, north coast | 11.72 | −1.03, −0.07 | −1.15, −0.04 |
| `novigrad`, south-west | 11.72 | −0.91, +1.12 | −1.10, +0.70 |
| `skellige` | 7.30 | +0.10, −0.51 | +0.10, −0.53 |
| `bob` | 7.81 | −0.10, +0.03 | −0.10, +0.03 |
| `kaer_morhen` (lake level 42.5 m) | 7.81 | +0.04, +0.13 | +0.04, +0.13 |
| `prolog_village` | 1.95 | −0.39, +2.06 | −0.68, +0.09 |

- Both layers agree with the terrain within about 1.2 m everywhere except the `prolog_village` minimap artwork, which sits about 2 m (8 pixels) north of both the terrain and the painted map. The game applies the same tile formula to that minimap, so the offset is in the artwork, not in the formula.
- The height cells are much larger than these differences, so differences near 1 m are not treated as significant.
- `island_of_mist` gave no usable match (correlation 0.17).

Artwork against buildings. Read on 2026-12-10 with `tools/plan-alignment/run.ts` on an extract made before the artwork offset. It is finer than the terrain test because a building's floor plan is placed from its entity's world transform, which matches the stored trigger outline to within 0.3 m (median). For each building plan, the tool fitted the plan's outline to the red roofs of the finest minimap level by shift, turn and scale, scoring the roof share inside the walls less the roof share on a ring 0.6 m outside them. A fit is confident when more than half the trigger lies on roofs, it beats the unshifted plan by 0.3 of roof share and it does not stop at a search limit (`roofConfident` in `tools/plan-alignment/summary.ts`). Values are roofs relative to plans, east then north, in metres, as quartiles.

| World | Confident fits | East | North |
|---|---|---|---|
| `novigrad` | 271 | −2.50, **−1.88**, −1.16 | 1.19, **1.78**, 2.34 |
| `prolog_village` | 34 | −0.63, **−0.38**, −0.09 | 1.75, **2.09**, 2.41 |
| `skellige` | 51 | −0.88, −0.31, 0.72 | −0.19, 0.38, 0.88 |
| `bob` | 19 | −1.13, −0.28, 1.06 | −0.94, −0.28, 0.38 |

- In `novigrad` the shift is the same at every building height (0 to 25 m) and at every floor height (−10 to 80 m). A slanted render would move tall roofs further, so this is an offset of the artwork.
- The `prolog_village` value repeats the minimap's 2 m north of the painted map and the terrain from the tables above.
- A region gets an offset when it has at least 20 confident fits and its median shift is at least 0.6 m (`artworkOffsets`). The minimap moves by the medians. The painted map stands apart from the minimap (`PAINTED_AGAINST_MINIMAP`): 0.03 m west and 0.52 m south of it in `novigrad`, 0.24 m west and 1.95 m south in `prolog_village`; its offset is the medians plus that. `skellige` (0.49 m) and `bob` (19 fits, and 0.40 m) stay as they are, as their terrain values do.
- `node tools/plan-alignment/report.ts --offsets-from <run out> --offsets tools/tiles/artwork-offsets.json` writes the offsets, and the tile stage reads that file (`artworkOffsetOf` in `tools/tiles/calibration.ts`). Pins, plans and quest markers then stand on the buildings the artwork draws.
- `node tools/plan-alignment/report.ts --before <run out> --after <run out> --table <tsv>` compares two runs. A level's roof status is within (under 1 m, 1° and 2%), near (2 m, 5°, 10%), off, or unmeasured. The roof scale is taken over the region's median, as roofs include their eaves. The status uses only the roofs and the trigger outline, never the run before.
- These roof numbers are partly circular. The tile offsets are fitted to the roofs and then graded against them, and the picture fit refuses a change the roofs score worse, so the roof grades improve partly by construction. The independent evidence is two checks the roofs do not feed. The grades against the trigger outlines improve on their own: building levels off by 2 m, 5° or 10% go from 869 to 619 of 1,191 (`novigrad` 537 to 334, `prolog_village` 38 to 17); those grades judge the picture fit, which chooses by the trigger, but never the roofs. And the White Orchard painted-map offset derived here (−0.62, +0.14) matches the earlier terrain measurement in the table above (−0.68, +0.09) without having been fitted to it. The Novigrad offset points the same way as its terrain values.
- After the offsets and the picture fit, the median roof offset of measured building levels is 1.13 m in `novigrad` (2.84 m before) and 0.40 m in `prolog_village` (2.19 m); the confident medians are within 0.16 m of zero. Levels under 1 m: `novigrad` 2% to 44%, `prolog_village` 0% to 81%. `skellige` and `bob` are unchanged (0.83 m and 1.8 m): in `bob` the dense roofs of Beauclair leave the ring roofed, so the roofs barely tell a fit apart (mean best score 0.35 against 0.68 in `prolog_village`), and the turns they find are scattered with no relation to the building's yaw.

References: none from the web. Every statement comes from files of this installation: the settings table, the `.reddlc`, the `.w2w` files, the three scripts named in the first table, and the disassembled ActionScript of `panel_worldmap.redswf` and `hud_minimap2.redswf`.

Not verified:

- `world.GetTerrainParameters` is native code. It was not confirmed in the executable that it returns `CClipMap.terrainSize` and `numTilesPerEdge`. Those values equal the table's.
- How `img://maps/bob/…` and `img://minimaps/bob/…` resolve to `dlc\bob\data\gameplay\gui_new\…`. The files exist under that path in the texture cache.
- Which Novigrad layer is truer at the 0.5 m level. The terrain test cannot decide it.
- The terrain test's sample convention (sample i at corner + i × cell, row 0 at the south) is an assumption. The half-cell alternative shifts everything by about half a cell.
- Half-pixel conventions. The pixel-exact agreement of the two layers shows they share one convention; nothing checks it against the world to better than about 1 m.
- `island_of_mist` has no pin check and no terrain check. Its only evidence is that the two layers agree with each other.
- `spiral`: the painted map formula is unchecked against any landmark, and the minimap is checked only by one pin landing inside a rendered patch. The second pin's crops were not viewed.
- `wyzima_castle`: one pin, no measured residual, no minimap files. Its level 0 is black and not published (Blank levels).
- The `skellige` `spikeroog_harbor` minimap crop and `faroe_harbor` map crop were not viewed.
- `prolog_village_winter`: its `.w2w` has the same terrain parameters and file name, so it uses the same folders. No separate winter imagery was looked for.
- Where the black pixels are in the `island_of_mist` and `bob` level-0 images.
- What the game draws where a requested tile has no file (`novigrad` L4 column X4, `prolog_village` L3 column X0).
- How `gradient scale` shapes the edge fade, and the zoom thresholds (`zoom12`, `zoom23`, `zoom34`). Both are passed to Flash but were not analysed.
- All residuals in the control-point tables are by-eye upper bounds, not measurements against a known signpost pixel.

## Interiors

How a placed interior leads to its floor picture and to where that picture lies in the world. Read on 2026-12-08 from build `5.0.0.1145604` by scanning all 34,627 layers and the 36,388 entity templates with the container reader above; 688 layers contain or import an interior, with no chunk errors.

Two things do not exist in the data, and the rest of this section works around them:

- **No explicit entrance link.** Nothing ties an entrance pin or a door to an interior. They can be attached by position only.
- **No per-picture scale.** The game draws every interior picture at one scale per world. Some pictures were drawn for another world's scale and do not fit their building there; the extractor fits them to their trigger outlines (Picture fit, below).

### What marks an interior

An interior is a trigger volume of class `CR4InteriorAreaComponent`, which extends `CTriggerAreaComponent`. It appears in two forms.

| Kind | Entity class | Where `texture` is stored | Components | Entities |
|---|---|---|---|---|
| Entity kind | `CR4InteriorAreaEntity`, a native-only class | On the entity | Exactly one, always named `InteriorTrigger`, scale (2, 2, 2), `height` 1 | 648 |
| Component kind | Plain `CEntity` | On each component, one per floor or room | One or more | 1,030 |

- An instance is one component with its entity. There are 2,003: 1,997 are stored inline in `.w2l` layers as chunks under the `CLayer`, and 6 come from 3 layer entities whose `template` property points at a `.w2ent` (`poor_woodenroof_med_interior.w2ent`, `sk65_contraband_ship.w2ent`, `sk66_contraband_ship.w2ent`).
- 53 templates contain the component; only those 3 are placed by a layer.

| Entity property | Type | Notes |
|---|---|---|
| `transform` | `EngineTransform` | Position, rotation, scale |
| `guid` | `CGUID` | |
| `tags` | `TagList` | On 453 entities |
| `texture` | `String` | Entity kind only; on 639 |
| `entranceTag` | `CName` | Set on exactly one entity in the game, with the value `Nane` |
| `template` | handle | 3 entities |

| Component property | Type | Stored on, of 2,077 | Notes |
|---|---|---|---|
| `transform` | `EngineTransform` | All | Relative to the entity |
| `name`, `guid` | | All | |
| `localPoints` | Array of `Vector` | All | Outline in component space |
| `worldPoints` | Array of `Vector` | All | Outline in world metres |
| `boundingBox` | `Box` | All | World-axis box |
| `texture` | `String` | 1,580 | Component kind |
| `height` | `Float` | 869 | 2 when not stored |
| `isDarkPlace` | `Bool` | 209 | |
| `movementLock` | Enum | 396 | |

The count of 2,077 includes components inside templates. Each component also has an undecoded tail (1,311 bytes for a four-point box). The script class in `scripts\game\components\interiorArea.ws` declares neither `texture` nor any entrance property; both are native.

### The join

**(a) Picture.** Take `texture` from the entity (entity kind) or the component (component kind). The game script builds `"interiors/" + texture + ".png"` (`hudModuleMinimap2.ws` line 329). In the texture cache, match the lower-case base name `<texture>.png` in these four folders:

- `gameplay\gui_new\interiors\`
- `dlc\bob\data\gameplay\gui_new\interiors\`
- `dlc\ep1\data\gameplay\gui_new\interiors\`
- `dlc\dlc12\data\gameplay\gui_new\interiors\`

No base name occurs twice among the 1,025 interior textures, so the match is unambiguous.

**(b) Position and yaw.** With the rotation order from Pin resources, a point of the outline is `world = Te + Re · (Se · (Tc + Rc · (Sc · local)))`, where `R = Rz(yaw) · Rx(pitch) · Ry(roll)`. This reproduces the stored `worldPoints` of 1,997 components, 223 of them tilted, to within 0.3 mm.

- Entity kind: the picture's centre is the entity's position (X, Y) and its yaw is 0. The picture is aligned to the world axes; the entity's rotation and scale shape only the trigger volume.
- Component kind: the picture's centre is the component's world position (X, Y) and its yaw is the entity's yaw plus the component's yaw.
- These two rules are fitted, not read: the native code that hands position and yaw to the script was not inspected. The evidence is the table at the end of this section. CDPR's page on generating minimaps agrees in words: building interiors rotate with the building's transform, and cave minimaps are aligned to the world axes.

**(c) Footprint.** `worldPoints` is the outline in world metres. It is the trigger's outline, not a trace of the walls: four points for a box, up to 16 for a polygon. On the polygon cases viewed it follows the drawn walls closely; on a box it is only a bounding box.

**(d) Vertical bounds.** The bottom is the outline's Z. The top is the bottom plus `height × component scale Z × entity scale Z`, with `height` 2 when not stored. Against the stored `boundingBox` of 1,732 untilted instances the largest error is 0.00004 m. For a tilted area use the `boundingBox` Z range. There is no floor number: overlapping floors are told apart by Z range alone.

**(e) Entrances.** There is no link. Entrance pins (`W3EntranceEntity`, pin type Entrance, 109 records) and doors (`W3NewDoor` 2,058 and `W3Door` 9; 2,080 placed in 315 layers) carry no reference to an interior. The research attached them by position with thresholds that are its own choice, not game data:

- A pin belongs to the area whose outline and Z range contain it; failing that, to the nearest area within 15 m.
- A door belongs to an area when it is inside the outline or within 2 m of its edge, and within 1 m of its Z range.

### From world position to picture pixel

The source is the disassembled ActionScript of `gameplay\gui_new\swf\hud\hud_minimap2.redswf`. `SetMapSettings` computes the tile size as world size divided by tile count, and the interior coefficient as that tile size divided by the interior texture size. `WorldToInteriorMapX(v)` is `v / coefficient` and `WorldToInteriorMapY(v)` is `−v / coefficient`. `NotifyPlayerEnteredInterior(posX, posY, yaw, texture)` loads the picture, sets its rotation to `−yaw` and centres it on its own middle. No scaling is applied.

With `u` to the right and `v` down in picture pixels, `w` and `h` the picture's size, and `mpp` the metres per pixel:

```
dx = wx − posX          dy = wy − posY
a  =  dx · cos(yaw) + dy · sin(yaw)
b  = −dx · sin(yaw) + dy · cos(yaw)
u  = w / 2 + a / mpp
v  = h / 2 − b / mpp

a  = (u − w / 2) · mpp   b = −(v − h / 2) · mpp
wx = posX + a · cos(yaw) − b · sin(yaw)
wy = posY + a · sin(yaw) + b · cos(yaw)
```

Metres per pixel is world size ÷ tile count ÷ interior texture size. World size and tile count are `terrainSize` and `numTilesPerEdge` of the `CClipMap` in the world's `.w2w`, and equal the first two columns of `minimap_settings.csv`. The interior texture size is 2,048 for every world.

| World | World size ÷ tiles | Metres per pixel |
|---|---|---|
| `novigrad` | 8625 ÷ 46 | 0.091552734375 |
| `skellige` | 7472 ÷ 32 | 0.114013671875 |
| `kaer_morhen` | 8000 ÷ 16 | 0.244140625 |
| `prolog_village`, `prolog_village_winter` | 2000 ÷ 16 | 0.06103515625 |
| `wyzima_castle` | 3600 ÷ 9 | 0.1953125 |
| `island_of_mist` | 1868 ÷ 4 | 0.22802734375 |
| `the_spiral` | 8000 ÷ 24 | 0.162760416… |
| `bob` | 8000 ÷ 32 | 0.1220703125 |

**Scale caveat.** Each picture was drawn at one scale, and the game applies the current world's scale to it. A component-kind picture reused in another world does not match the geometry there: `nml_thatched_house_medium_interior_empty` (228 px) fits its 14.2 × 6.2 m box at the White Orchard scale, and in Novigrad the drawn floor is 1.5 times larger than the trigger box. 389 component-kind instances, using 94 pictures, have less than 80% of the drawn floor inside the outline at their world's scale; 190 of them are Novigrad instances that fit the White Orchard scale, and 17 are Skellige instances that do. A per-picture scale that would correct this is a measurement of the research, not stored data.

### Picture fit

The extractor corrects such pictures with two facts it has: the trigger outlines and the roofs painted on the minimap. Before any region is built, `picturePass` (`tools/extract/picture-pass.ts`) gathers every mapped floor of every region, and `fitAllPictures` (`tools/extract/interiors.ts`) fits each component-kind picture once, over all its floors in all regions (`fitPicture` in `tools/extract/picture-fit.ts`):

- **Scale.** Each world's scale from the table above is a candidate, next to every region keeping its own. A picture has one true scale in every region: `nml_thatched_house_small_interior_empty` fits at 0.11401 m per pixel, the Skellige scale, in Velen (×1.245), White Orchard (×1.868) and Toussaint (×0.934).
- **Turn.** Some pictures draw their building turned inside the picture, by the same angle wherever they are used: `nml_thatched_house_small_interior_empty` by 26.7°, `merchant_ship_02` by 16.8°, `thatched_building_a_destroyed` by 43.6°. The angle is the grid on which the picture's outline edges lie (the mean of four times the Sobel angle of the alpha, weighted by magnitude); it counts when at least 0.4 of the edge weight lies on one grid and it is at least 1° off the picture's axes. Quarter turns and the half turn are candidates as well.
- **Choice.** The score is the intersection over union of the drawn area (alpha 128 and up) and the outlines, pooled over all floors. Candidates within 0.02 of the best are tied. Of two tied turns half a turn apart the smaller is kept, since an outline cannot tell them apart. If other turns stay tied, the other floors of the same building decide: the turn under which the drawn area best covers them wins, by at least 0.05. Otherwise the picture is not turned. The other floors are first taken as stored; once every picture is decided, each picture with a corrected floor beside it is fitted once more against those floors as corrected, since a turn judged against a floor that then moves may be wrong. One more pass, not a loop, so a decision cannot swing back and forth. A known limit: the second pass fits again only pictures with a floor beside them that the first pass corrected; a picture whose neighbour changes only in the second pass is not judged a third time. A correction is made when it gains at least 0.1 and reaches at least 0.6.
- **Roof check.** A trigger can be smaller than its building: the Novigrad wall towers `city_wall_tower_b_*` and Chateaudun have triggers around one room, and the outline then asks for a smaller picture. Each placement is scored against the roofs of the finest outdoor tiles (`minimapRoofs` in `tools/extract/roofs.ts`): the roof share inside the drawn walls less the roof share in a ring 0.6 m outside them. Only floors with roofs under at least half the drawn area count. A correction whose mean roof score goes down is refused (`roofs-worse`), so is one that gains less than 0.015 (`roofs-flat`, `ROOF_GAIN`), and so is one with no roofed floor anywhere (`no-roofs`).
- **One building, one decision.** When any picture of a building is refused by the roofs, no other picture of that building changes scale (`building-refused`), so the floors of a building keep one scale. A picture that so keeps its scale does so in every building that draws it, so those buildings are judged again, until nothing changes.
- **Building scale.** The reverse case: a picture whose outlines chose a scale, gaining enough overlap, which the roofs only left unconfirmed (`roofs-flat`, or `no-roofs`), takes that scale when every other drawn floor of each building that draws it was corrected to the same scale (`building-scale`). Its outlines and its building then agree, and the roofs do not object. Without it, `nov_very_rich_maison_reims_interior_sq310_1`, the ground floor of the Reims house, stayed at 1.0 under upper floors drawn at ×1.245. The turn stays: a picture whose outlines also chose a turn keeps its placement. A picture refused because the roofs agree less (`roofs-worse`) or because it gains too little (`small-gain`) keeps its placement too, as its own evidence does not agree.
- **Why a gain, not a size or a ring.** `novigrad_city_wall_tower_b_90_degrees` (3.1 m, the square root of its drawn area) sits inside the continuous roof of the wall walk. Its ring is all roof at every placement, the score is 0.000 before and after, and a correction that only had to not get worse shrank it off its tower. Measured on 2026-12-10 over the round-1 corrections, at the stored placement and at the corrected one:
  - A size limit cannot separate it: the White Orchard `thatched_pigsty` (2.7 m) is smaller and its roofs judge it, ×1.5, with a mean gain of 0.057 over all its floors.
  - Nor can the ring share: the tower's ring is 1.00, and the nine Velen and White Orchard pictures that an 8 m limit dropped have 0.80 to 1.00 at the stored placement and 0.47 to 1.00 corrected, as the plans drawn too small lie under their own eaves.
  - The gain separates them. The tower gains 0.000, `nov_very_rich_maison_reims_interior_sq310_1` 0.005, and every other correction 0.023 or more (`nov_very_rich_maison_nantua_villa_interior_separated_1` 0.023, the nine 0.037 to 0.13). The cut lies in that gap.
  - In dense Beauclair the same holds: where neighbouring roofs fill the ring, a correction gains little and is left as stored rather than chased.
- **Variant twins.** Some buildings carry two decorations, each with its own set of interior areas and pictures, named with a variant token: `bob_house_rich_05_a_corner_1v_3f` and `…_2v_3f`. Where both sets stand on one building, the room is defined twice. `variantTwins` (`tools/extract/variant-twins.ts`) finds such pairs after the picture fit, and the region stage leaves one floor out:
  - Two component-kind floors of different interiors are one room when their picture names differ only in the token `_<n>v_`, their outlines overlap by at least 0.9 (`SAME_ROOM`; the twelve pairs found overlap by 0.96 to 1.00) and they share at least half of the shorter height range.
  - The floor whose drawn area covers the outline less, by at least 0.1 (`MIN_GAIN`, as for a correction), is left out. Otherwise both stay.
  - In build `5.0.0.1145604` this happens only in Beauclair. `deco_generic_interiors/deco_rich_05_a_corner_2v/houses/house_1…4_rich_05_a_corner_2v.w2l` place the `2v` floors at the exact transforms of four of the eight building entities in `deco_generic_interiors/meshes_interior_generic/interior_west.w2l`, which carry the `1v` floors. Neither layer group is hidden at start. The `1v` pictures cover the shared outlines by 0.94, 0.69 and 0.66 (floors 1 to 3), the `2v` pictures by 0.71, 0.44 and 0.28, so the twelve `2v` floors are left out.
  - The furniture of the `2v` decoration agrees. The `CEntity` of each template `deco_int_rich_05_a_corner_2v_<n>f_static.w2ent` holds its furniture as meshes in `streamingDataBuffer`, an embedded container. Within 0.4 m of the drawn floor lie 0.90, 0.41 and 0.57 of those meshes under the `2v` pictures, and 1.00, 0.93 and 1.00 under the `1v` pictures, which are placed at the same transforms.
  - Which of two overlapping areas the game shows is native and was not determined. The coverage row `interior-variant-twins` counts the floors in pairs and those left out.
- **Rich houses with no data cause.** The other `bob_house_rich_*` pictures that sit off their outlines have no twin and nothing in the data that places them differently. Checked on 2026-12-10 for all 23 pictures (106 entities in 41 layers):
  - **Template and layer agree.** Each floor is one entity in a `deco_generic_interiors/deco_rich_<house>/houses/house_<n>_….w2l` layer, created from `rich_generic_int_set/…/deco_int_rich_<house>_<n>f_static.w2ent`. The template's area has the layer's transform, scale, outline and `texture`. All floors of a house share the entity transform, with no scale and no turn.
  - **The variants share one shell.** The `1v` and `2v` areas of one floor have identical transforms and outlines, but different pictures. Only `05_a_corner` places both on one building.
  - **No pivot or origin moves the picture.** The outlines are boxes centred on the area's position, so a picture centred on the outline's bounding box lands where it does now. Centring it on the entity instead lowers the outline overlap for 15 of the 23 pictures (`04_a_2v_1f`: 0.14 against 0.17), leaves 3 equal and raises 5 by at most 0.08.
  - **No metadata.** The picture exists only as a texture-cache entry (one mip, its pixel size); no `.xbm` or other file names it. The minimap script passes the area's position and yaw and the texture name, nothing else (`hudModuleMinimap2.ws` lines 324 to 332).
  - **No mirror, quarter turn or swap.** Flipped, turned by quarter turns or drawn at another world's scale, no picture fits clearly better against both the outline and the furniture; under a free shift, turn and scale a mirrored picture fits no better than the picture as drawn. Swapping in another floor's picture gives no consistent order: the largest picture of a house fits each of its floors best, as anything filling the box would.
  - **The furniture confirms the outlines, not the pictures.** The decoration's furniture lies along the outline's edges: the rooms fill the box. At their placement the pictures miss it. For example, under `04_a_2v_1f` only 0.46 of the furniture lies within 0.4 m of the drawn floor, and 0.18 is the picture's overlap with the outline. Fitting it needs ×1.7 and a shift of 3 to 5.5 m, depending on the reference, a scale and shift nothing in the data gives.
  - These pictures are drawn smaller, off-centre or turned against their own building, and the game shows them so. The room fit below would place them only where two independent references agree on where they belong; none qualifies.
- **Room fit.** After the variant twins, `fitRoom` (`tools/extract/room-fit.ts`) measures once more whether each Toussaint picture that the fit above left unchanged could be placed better. In build `5.0.0.1145604` it places none; it stays as a measured, gated check, run only with the extractor's `--room-fit` flag, whose verdicts the coverage row `interior-room-fits` counts.
  - **The furniture.** A layer entity built from a template keeps the GUID of the template's interior area, but its own `streamingDataBuffer` holds no furniture. `readAreaFurniture` (`tools/extract/furniture.ts`) reads every `.w2ent` that holds a `CR4InteriorAreaComponent`. A text scan comes first. For each area it keeps the template's meshes (`*MeshComponent`) whose height lies within the area's own height range, in the area's frame. A floor's furniture is then placed by its area as stored. In build `5.0.0.1145604`, 311 floors in all regions get 4 or more meshes (`MIN_FURNITURE`): 203 in Toussaint, 83 in Velen and Novigrad, 19 in White Orchard and 6 in Skellige. 4 area GUIDs appear in templates whose furniture differs; the template first by depot path is kept and the unresolved row `interior-furniture-guid` counts them.
  - **Two fits.** The drawn area is fitted twice, by intersection over union pooled over the picture's floors with furniture: once to the trigger outlines, and once to the convex hull of the furniture. Each fit searches a free scale from ×0.5 to ×2 and a shift in picture pixels (4 px, refined to 0.5 px), so one picture gets one shift wherever it is drawn. The turn stays the game's: on near-square rooms neither reference tells quarter turns apart, and with turns allowed, `bob_house_rich_03_a_2v_1f`, which is aligned, would turn by 90°. The disagreement is the mean distance between where the two fits put the drawn samples; the move is the same distance between the stored placement and the trigger fit.
  - **Rule.** In order, a picture is:
    - `fits` or `disagree` when the two fits lie farther apart than `ROOM_TOLERANCE`: `disagree` only when the stored placement is also off (its overlap with the trigger or the furniture below the minimum below), `fits` otherwise.
    - `fits` when the trigger fit moves the drawn floor by no more than `MOVE_LIMIT`.
    - `low-overlap` when either fit's overlap is below `MIN_TRIGGER_OVERLAP` or `MIN_FURNITURE_OVERLAP`.
    - `small-gain` when the trigger fit beats the stored placement by less than `TRIGGER_GAIN` against the trigger, or by less than `FURNITURE_GAIN` against the furniture.
    - Refused by the roofs, as in the roof check above: `no-roofs`, `roofs-worse`, or `roofs-flat` when the mean roof score rises by less than `ROOF_GAIN`.
    - Otherwise `fitted`, placed by its fit to the trigger: the floor's `centre` moves by the shift and its `metresPerPixel` takes the scale; the schema is unchanged. Only floors with furniture take part in the fit, so only they are moved.
  - **Buildings stay whole.** A building's floors are judged together, as in the fit above. A fit stands only when every picture on that interior's floors has a consistent scale: fitted at scales within `SCALE_TOLERANCE` of each other, with a picture left as stored counting as ×1. Otherwise all its fitted pictures are refused as `building-refused`, repeated until nothing changes. Without this, the floor switcher would jump in scale between floors of one house.
  - **Thresholds from aligned pictures.** They are measured on the Toussaint pictures with at least one floor with furniture that the plan alignment check grades not off against both the roofs and the trigger, one value per picture. Measured on 2026-12-10 with the shared extract of commit `2672289`, these are 9 pictures (24 floors; one picture has 6). Each threshold is a Tukey fence over the 9 values, with quartiles by linear interpolation:

    | Threshold | Measured on the 9 aligned pictures | Q1 | Q3 | Fence | Value |
    |---|---|---|---|---|---|
    | `ROOM_TOLERANCE` | disagreement of the two fits, 0.07 to 4.13 m | 0.23 | 0.73 | upper, 1.48 | 1.48 m |
    | `MOVE_LIMIT` | move of the trigger fit, 0.10 to 0.80 m | 0.19 | 0.39 | upper, 0.69 | 0.69 m |
    | `MIN_TRIGGER_OVERLAP` | trigger fit overlap, 0.65 to 0.97 | 0.81 | 0.95 | lower, 0.60 | 0.6 |
    | `MIN_FURNITURE_OVERLAP` | furniture fit overlap, 0.51 to 0.90 | 0.75 | 0.86 | lower, 0.58 | 0.58 |
    | `TRIGGER_GAIN` | trigger overlap gained over the stored placement, 0.01 to 0.11 | 0.016 | 0.066 | upper, 0.14 | 0.14 |
    | `FURNITURE_GAIN` | furniture overlap gained, −0.03 to 0.11 | −0.007 | 0.042 | upper, 0.12 | 0.12 |
    | `SCALE_TOLERANCE` | \|ln\| of the ratio of the two fits' scales, 0.005 to 0.28 | 0.010 | 0.103 | upper, 0.24 | 0.24 |

    On aligned pictures the fit's move and gain are search noise, so a correction must exceed their upper fence; a fit on a misplaced picture must overlap at least as well as the worst usual fit on an aligned one. The disagreement fence sets apart `bob_house_rich_05_a_corner_1v_1f` (1.93 m, 8 meshes) and `bob_house_poor_11_interior_3v_structure_02` (4.13 m), whose furniture lies largely outside the trigger.
  - **Sensitivity.** Moving each threshold by one search step (0.2 m for the distances, 0.02 for the overlaps and gains) flips 6 of the 29 pictures, all between refusals: `bob_house_poor_01_interior_1v_structure_01` (move 0.70 m), `bob_house_rich_01_c_1v_1f` and `bob_house_rich_04_b_1v_1f` between `small-gain` and `fits`; `bob_house_rich_03_a_1v_2f` (move 0.57 m) from `fits` to `small-gain`; `bob_house_rich_03_a_1v_1f` and `bob_house_rich_04_b_2v_2f` (disagreement 1.56 and 1.52 m) from `disagree` to `fits` or `small-gain`. None would be placed. The nearest to placement is `bob_house_poor_01_interior_1v_structure_01`, whose gains (0.10 and 0.11) fall 0.04 and 0.01 short.
  - **Gate.** The check runs only in `ROOM_FIT_REGIONS` (Toussaint). It skips pictures that the fit above corrected and pictures also drawn in another region. Outside Toussaint the same rule would reach other templates: thatched houses, beach houses and contraband ships. With the gate, no other region reads the furniture or changes.
  - **Cost.** Reading the furniture takes about 5 s, the fits over the 29 Toussaint pictures about 49 s; together about 54 s of a 2 min extract on the machine measured, almost all of the picture stage's 57 s. As it places nothing, a plain extract skips it and reads no furniture; `--room-fit` runs it.
  - **Result.** In build `5.0.0.1145604`, 29 pictures with furniture are judged and none is placed: 12 disagree, 9 already fit, 7 gain too little and 1 overlaps too little. `bob_house_rich_01_c_2v_2f`, placed by the first version of this rule at ×1.345, gains 0.16 against the trigger but only 0.01 against the furniture, and would also be refused with its building: its ground floor `01_c_2v_1f` stays as stored. `bob_house_rich_04_a_2v_1f` and `_2f` and `bob_house_rich_03_a_1v_3f` disagree. Under `03_a_1v_3f` the furniture stands where the picture is drawn, a top floor smaller than its building, while the trigger is the whole building and asks for ×1.49: the trigger is the wrong reference there, and the picture stays as stored.
- **Roof resolution.** The roofs tell scales apart only to about twice the ring over the building's length, about 15% on an 8 m house. They judge whether a correction is worse, not which of two near scales is right. With the ring at 1.5 m the score plateaued and told neither scale nor turn apart.
- The entity kind is left alone: its pictures are aligned to the world axes and drawn at their world's scale (Evidence, below).
- The coverage row `interior-picture-fits` counts the pictures corrected and the reason for each one left alone, and an unresolved row `interior-picture-fit` names each picture left alone for a reason other than fitting already, with that reason (`interior-room-fit` likewise for the room fit); the `interior-scale` row of a region counts the corrected pictures it uses. In build `5.0.0.1145604`, over all regions, 59 of 259 pictures are corrected (56 in scale, 6 in turn), one of them, `nov_very_rich_maison_reims_interior_sq310_1`, to its building's scale. 86 already fit, 56 gain too little, 47 are refused because the roofs agree less, 1 because they agree no more (the tower above), 6 have no roofed floor and 4 are refused with their building. Judging buildings again until nothing changes, and turns again against corrected floors, changes no picture in this build.

### Worked cases

**The Crow's Perch werewolf lair, entity kind.**

| Item | Value |
|---|---|
| Layer | `levels\novigrad\gameplay\minimap_triggers\caves_dungeons.w2l`, in `world_novigrad_startup.bundle` |
| Entity | Chunk 227, `CR4InteriorAreaEntity`, GUID `E58C00C1-4ACF4FBD-C97987B0-85FED6F7` |
| Position | (−375.8627, 542.0022, −12.6157) |
| Rotation as stored | (0, 10.2597, 327.9185) |
| Scale | (25.4926, 38.7270, 7.5274) |
| `texture` | `novigrad_cp10_werewolf_lair` |
| Component | Chunk 228, `InteriorTrigger`, scale (2, 2, 2), `height` 1, `isDarkPlace` true |
| `worldPoints` | (−417.7024, 523.2534, −19.5133), (−374.503, 496.174, −19.5133), (−334.023, 560.751, −5.718), (−377.2224, 587.8304, −5.718) |
| Z range, from `boundingBox` because the area is tilted | −19.5133 to 9.3368 |
| Picture | `gameplay\gui_new\interiors\novigrad_cp10_werewolf_lair.png`, 992 × 992, BC3 |
| Placement | Centre (−375.8627, 542.0022), yaw 0, 0.091552734375 m per pixel |

- 992 pixels are 90.8 m, against an outline box of 91.656 m.
- 24 placed entities from the nine layers under `levels\novigrad\crowperch\cp10_werewolf_lair\` fall in the Z range. Drawn on the picture, 16 land on floor, 8 next to walls and none outside. With the entity's own yaw of 327.9° only about 7 land on floor, which supports yaw 0.
- The entrance pin `cave_entrance_01` at (−384.844, 571.743, −6.913) maps to pixel (397.9, 171.2), the north-west tip of the drawn cave. It is linked by position only.
- A second area lies above the cave: a hut in `levels\novigrad\crowperch\cp10_werewolf_lair\cave.w2l` with picture `poor_woodenroof_short_thatched_interior` (65 × 65), Z 10.1329 to 13.9815. It overlaps the cave in plan and is 0.796 m above it.

**A water mill in Toussaint, component kind, two floors overlapping in plan.** Layer `dlc\bob\data\levels\bob\locations\barrens\water_mill\interior_structure.w2l`, entity chunk 1, a `CEntity` at (684.5453, −228.688, 12.8177) with rotation (0, 0, 102.7718).

| | Floor 0, chunk 4 | Floor 1, chunk 5 |
|---|---|---|
| Component position | (2.0136, −0.6323, −0.5825) | (0, 0.3422, 3.3744) |
| Component scale | (9.1100, 12.5242, 3.9481) | (11.1219, 15.5687, 3.4837) |
| `height` | 1 | 1 |
| `texture` | `bob_house_poor_01_interior_1v_structure_01` | `bob_house_poor_01_interior_1v_structure_02` |
| Picture size | 130 × 130 | 162 × 162 |
| Picture centre | (684.7168, −226.5845) | (684.2116, −228.7636) |
| Yaw and metres per pixel | 102.7718, 0.1220703125 | The same |
| Z range | 12.2352 to 16.1832 | 16.1920 to 19.6758 |
| Outline points | 10 | 9 |
| Drawn floor inside the outline | 97.8% | 99.9% |

Both pictures are in `dlc\bob\data\gameplay\gui_new\interiors\`. Both outlines follow the drawn outer walls. The floors overlap in plan and are 9 mm apart in Z, so only Z separates them. Two doors from the building's `doors.w2l` land on the floor 0 outline edge, at 0 m and 0.16 m; no property links them.

A template instance was also checked: `levels\novigrad\descent\de7b_letho_farmstead\master_house_interior.w2l` entity chunk 27, from `poor_woodenroof_med_interior.w2ent`, with pictures `poor_woodenroof_med_interior_1` (Z 37.6518 to 42.6189) and `_2` (Z 42.6152 to 46.3036) at yaw 77.7522. All 18 and all 12 reference entities land on drawn floor. The same layer also holds an entity with inline components that duplicate these two areas exactly.

### Counts

| World | Instances | Entity kind, component kind | Picture in cache | Picture missing | No picture name |
|---|---|---|---|---|---|
| `novigrad`, including 126 from Hearts of Stone | 1,036 | 272, 764 | 926 | 100 | 10 |
| `skellige`, including 2 from `dlc12` | 374 | 144, 230 | 365 | 7 | 2 |
| `bob` | 429 | 197, 232 | 426 | 1 | 2 |
| `prolog_village` | 43 | 2, 41 | 38 | 4 | 1 |
| `prolog_village_winter` | 39 | 2, 37 | 31 | 7 | 1 |
| `the_spiral` | 31 | 4, 27 | 10 | 20 | 1 |
| `kaer_morhen` | 29 | 21, 8 | 29 | 0 | 0 |
| `island_of_mist` | 7 | 3, 4 | 3 | 4 | 0 |
| `wyzima_castle` | 3 | 3, 0 | 3 | 0 | 0 |
| Game worlds | 1,991 | 648, 1,343 | 1,831 | 143 | 17 |
| `engine\reference_level`, not a game world | 12 | 0, 12 | 10 | 2 | 0 |

- The 143 instances with a missing picture use 50 names; the most frequent are `poor_woodenroof_loam_roofa_interior_1` (15), `thatched_house_small` (12) and `poor_warehouse_shipyard_closed` (9).
- Of the 1,025 pictures in the cache, 851 are referenced and 174 by no instance. 156 are used by more than one instance, at most 63 (`nml_thatched_house_small_interior_empty`).
- 208 of the 1,666 entities have more than one area (two: 116, three: 74, four: 15, and one each with five, six and eight), 533 instances in all. In all 208 the areas overlap in plan.
- Across separate entities, 1,278 instances overlap another in plan, and 591 of them also overlap in Z by more than 0.5 m. Which area the game picks there is native and was not determined.
- Entity-kind buildings with several floors are separate entities per floor or room, such as `orianas_house_01` and `_02`.
- By the position rule, 19 of the 109 entrance pins are inside an area's volume, 85 more are within 15 m of one and 5 are farther; 103 instances get at least one pin. 1,399 of the 2,080 doors attach to an area, and 979 instances have a door.

### Plans, levels and indoor pins

These are the atlas's own derivations, written by the extractor into the interior index; none is game data.

- **Plans.** Entity-kind pieces that share their layer and picture name stem and lie within 10 m of each other form one plan, as the app groups them (`src/interiors/plans.ts`, shared by both). The plan's ID is its first interior's ID.
- **Levels.** Each mapped floor of a plan gets `level`, from the decoded pictures' drawn pixels, not the trigger boxes. The rule and its thresholds are in `docs/ui.md` section 6.17. Over all regions, 44 of 279 plans of two or more pieces get a different level count than the box rule gave: 25 go from 2 levels to 1, 9 from 1 to 2, 4 from 3 to 2, 4 from 2 to 3 and 2 from 1 to 3. q111's cave becomes one level; the noonwraith tower keeps 6.
- **Joined level pictures.** `levelImages` lists, per plan and level of two or more unturned pieces of one scale, one lossless WebP in a hashed `plans-<hash>` folder, with its world centre and metres per pixel.
- **Indoor pins.** A feature gets `floorId` when it stands inside a floor's footprint and height range and, for a floor with a picture, within 1 m of a drawn pixel of it; a floor without a picture counts by its box. The height range reaches `FLOOR_TOLERANCE_METRES` (0.12 m) below the floor's bottom, for every kind of object. The floor nearest in height wins, then the narrowest height range. Quest locations take their `floorId` by the same rule (`locateOnPicture`), so a quest marker and a pin at one spot share a floor. A picture is decoded for this only when a position stands in its floor. Entrance pins of an interior and fast-travel pins (`RoadSign`, `Harbor`) get none: a signpost is outdoors by design even when a floor box holds it. Quest locations keep the box rule for a floor without a picture. The coverage rows `indoor-pins` (found: pins inside any floor's box; skipped: `off-picture`) and `plan-level-images` (skipped: `turned-pieces`) count them.
- **Height tolerance.** An object standing on a floor can sit a little below the floor's bottom. Measured on the real data (build 5.0.0.1145604) over every object in a floor's footprint but in no floor's height range: pins, quest places, herbs and containers below the nearest floor bottom are dense up to 0.12 m, about 10 containers per centimetre, and thin to 1 or 2 per centimetre past it, the scatter of objects that are simply elsewhere; quest places fall within 0.04 m and pins within 0.05 m. So 0.12 m. With it, the objects given a floor: containers 7,369 to 7,496, herbs 1,359 to 1,372, quest locations 947 to 981, pins 97 to 99 (a Skellige treasure and a Toussaint bed); no object already on a floor changed floor. The earlier loot slack of 0.5 m each way also took in objects up to 0.5 m over the ceiling or under the floor, past the dense band.

### Evidence for the placement rules

Each rule was compared with its alternative by the share of the picture's opaque pixels that fall inside the outline, over the 1,831 instances with a picture.

| Question | Instances compared | Result |
|---|---|---|
| Entity kind: yaw 0 or the entity's yaw? | 356 whose yaw is at least 15° off a multiple of 90° | Yaw 0 better in 140, entity yaw better in 13, 203 ties. Medians 0.924 against 0.783 |
| Component kind: the component's yaw or 0? | 691 | Component yaw better in 373, yaw 0 in 56, 262 ties. Medians 0.986 against 0.818 |
| Component kind: the component's or the entity's position? | 324 with an offset of at least 1.5 m | Component better in 272, entity in none, 52 ties. Medians 0.969 against 0.620 |
| Picture rows down or mirrored? | 1,831 | Down better in 354, mirrored in 19, 1,458 ties |

Under the chosen rules the median share inside the outline is 0.964 for the entity kind and 0.989 for the component kind. 174 instances have less than half the floor inside; most are the scale caveat.

### References and what was not verified

- Game scripts: `scripts\game\gui\hud\modules\hudModuleMinimap2.ws` lines 324–338 and about 785–843, `r4Game.ws` lines 712 and 2231–2247, `commonMapManager.ws` lines 385–392 and 769–793, `interiorArea.ws`, `entrance.ws`.
- The disassembly of `hud_minimap2.redswf`: `HudModuleMinimap2.SetMapSettings`, `WorldToInteriorMapX`, `WorldToInteriorMapY`, and `InteriorMapContainer.NotifyPlayerEnteredInterior` with its texture-loaded handler.
- [CDPR minimap generation and interior masks](https://cdprojektred.atlassian.net/wiki/spaces/W3REDkit/pages/51904544/HOW-TO%2BGenerate%2Bminimaps); the response was truncated, so the tool parameters and the naming rule on that page were not read.

Not verified:

- The native computation of the position and yaw passed to the script. The centre and yaw rules are fits.
- What is drawn on screen when a picture's drawing scale differs from the world's scale.
- Which area wins when two volumes overlap in plan and in Z.
- How `img://interiors/<name>.png` resolves to a depot folder, and which expansion folder wins.
- Whether a given layer is loaded in normal play: quest-hidden layers, the duplicated template and inline areas in Letho's house, the three copies of the Everec villa.
- The yaw of a tilted area, taken as the heading of its local X axis.
- The component's trailing compiled-shape block.
- Interiors spawned at run time from the 50 templates that no layer places.
- `levels\kaer_morhen\minimap_zoomscale_triggers.w2l`, which exists and was not examined.

## Collectibles

The atlas adds two kinds of placed object that the game marks on no map: hollow trees, containers of coins, and beehives, which give honeycomb. They are entities in the world's layer files, read by the same layer scan as the interiors (`tools/extract/collectibles.ts`), in the detail regions only.

### What marks one

- **Beehive.** An entity of class `CBeehiveEntity` (the hanging hive; its loot table `beehive` gives 2–4 Honeycomb) or `W3BeehiveStandingEntity` (the standing hive; `bee_hive`, 1 Honeycomb). `W3BeeSwarm` and the quest hive `mh307_bee_hive` are other classes and are left out.
- **Hollow tree.** An entity of class `W3AnimatedContainer` or `W3Container` whose template includes `gameplay/containers/_container_definitions/_mesh_entities/cont_tree_log.w2ent` or `cont_tree_stump.w2ent`, directly or through another template. A template includes another by importing it, so the rule follows the `.w2ent` imports. The templates found are `_tree_cont_with_gold_1` (Orens 1–15, and a 10 % chance of Crowns or Florens), `_tree_cont_with_gold_2` (Orens 1–10) and `_tree_cont_spiral`. Their `displayName` is "Treasure Chest", which the atlas does not use; no text names a hollow tree, so the atlas names it in its own catalogue.
- **Hidden at start.** A world's `<world>_lg.csv` (header `LayerGroupPath`) lists the layer groups that are hidden when a game starts, as `world\\<group>` under the world's folder; quest steps show them later. It equals the cooked `.w2w`'s groups with `isVisibleOnStart` false plus groups the cooked world no longer lists (novigrad: 1,713 in the `.w2w`, 2,005 in the table, none only in the `.w2w`). An add-on's table beside another world (`dlc/ep1/levels/novigrad_lg.csv`) lists `world\\dlc\\<add-on>\\<group>`, under `dlc/<add-on>/levels/<world>/`. 4,560 folders in all. An object in such a layer is skipped.
- **Repeats.** In layer path and chunk order, an object is skipped when one of the same type before it has its GUID, or when one of the same type kept before it is less than 0.2 m away (`REPEAT_DISTANCE`). White Orchard's winter world repeats 46 hives of the summer one by GUID, and 6 more with new GUIDs exactly on summer hives (`levels/prolog_village_winter/griffon_castle/gameplay.w2l` on `levels/prolog_village/griffon_castle/loot.w2l`). In Skellige two hollow trees stand 0.09 m apart in chunks 36 and 37 of `levels/skellige/gameplay/loot/gold_containers.w2l`, probably one container placed twice. 0.2 m is less than half a stump's width. The closest pairs kept are hives 0.36 m and more apart: 10 pairs in Velen (0.36–0.77 m, in adjacent chunks of `levels/novigrad/living_world/interactive_entities/beehive.w2l`) and 2 in Skellige (0.52 and 0.85 m).

### Counts

Build 5.0.0.1145604, every region a detail region (`collectibles-HollowTree` and `collectibles-Beehive` rows of the coverage report):

| Region | Hollow trees | Beehives | Skipped |
|---|---|---|---|
| Velen and Novigrad | 215 (Velen 214, Novigrad 1) | 123 (69 hanging, 54 standing; all in Velen) | 2 trees and 2 hives hidden at start |
| Skellige | 127 | 20 | 1 tree within 0.2 m of another |
| Toussaint | 0 | 42 | |
| White Orchard | 25 | 54 | 46 hives repeated by GUID, 6 by place |
| Isle of Mists | 10 | 0 | |
| The Spiral | 6 | 0 | |
| Kaer Morhen | 0 | 0 | 1 tree hidden at start (`q401`) |
| Vizima | 0 | 0 | |
| Total | 383 | 239 | |

The two types join the 32 of the pin files, and Gwent adds `GwentPlayer` (Gwent, Players on the map), so the coverage report expects 35 `pin-types` for this build.

Velen is the part of the `novigrad` world outside Novigrad, which is x ≤ 970 and y ≥ 1,600. Of its hollow trees, 185 are in `levels/novigrad/gameplay/loot/gold_containers.w2l`, a gameplay layer visible from the start. Blood and Wine places no container with the tree meshes.

Other maps, which are collected by hand: MapGenie lists 54 hollow trees and 25 beehives in Velen; root-bb about 86 hollow trees and about 54 honeycombs. The game places 214 and 123. The 54 standing hives equal root-bb's count, so its honeycombs are likely the standing hives alone, which look like hives on the ground; MapGenie's 25 are probably some of those. The hanging hives (69) hang in trees and are easy to miss. The hollow trees are small logs and stumps scattered along roads; both maps probably list only some of them. Neither map was compared pin by pin.

### References and what was not verified

- Game scripts: `scripts/game/gameplay/beehive.ws` and `containers.ws` for the classes; `gameplay/items/def_item_edibles.xml` for the Honeycomb item; the loot tables `beehive`, `bee_hive` and the `_tree_cont_*` templates' loot.
- Not verified: whether a hidden group's object ever appears in a playthrough, and whether the game respawns the loot. Whether the hive pairs 0.36–0.85 m apart are two hives in one tree or one hive placed twice; they are kept. A placed object's position is its layer transform; an object attached to another entity would sit elsewhere, and none was found.

## Loot definitions

Every loot table and item the game defines is read from XML files in the bundles (`tools/extract/xml.ts`, `tools/extract/loot.ts`) and written once for the whole atlas to `data/loot.<hash>.json` (`LootFile`). Containers, herbs and merchants name their tables there.

### The XML files

- **Which files.** `gameplay/items/*.xml` and each add-on's `dlc/<add-on>/data/gameplay/items/*.xml` (`ITEMS_FOLDER`): 163 files on build `5.0.0.1145604`. The base game's files are read first, then the add-ons', each group in path order. A table or item name defined again in a later file takes the later definition: 14 table names and 16 item names are defined twice. A file that defines neither tables nor items (only abilities) is read but not listed as a source.
- **What is read.** `<loot name quantity_min quantity_max player_level_min player_level_max chance?>` under `<loot_definitions>`, each with `<loot_entry name quantity_min quantity_max player_level_min player_level_max chance?>`; `<item name category localisation_key_name>` under `<items>`, with `<tags>` and `<base_abilities><a>…</a></base_abilities>`; `<ability name>` under `<abilities>` with its `<quality min max>`. A missing quantity is 1 and a missing level 0. A number that does not parse stops the run as corrupt input.
- **Format.** UTF-8 with a byte order mark, CRLF line ends, comments, one-element entries (`<loot_entry … />`), single or double quotes. The reader is hand-written, like the other formats (plan D10): elements, attributes, character data, CDATA, the five named entities and numeric references. A document type declaration, an unknown entity, a closing tag that does not match or anything after the root element is corrupt input.
- **C4, an attribute written twice.** `items/def_loot_quests.xml` writes `player_level_min`/`player_level_max` twice in one element (`0`/`100`, then `0`/`0`). The first value wins. Evidence: CDPR's own reformatted copy, `items_plus/def_loot_quests.xml`, keeps the first pair (for example `arnvalds_chest`). Tested in `tests/extraction/xml.test.ts`.
- **C3, `items` against `items_plus`.** `gameplay/items_plus/` is probably the New Game+ set: 192 extra items all named `NGP …`, and 261 name keys changed to `item_name_newgame_*`. The atlas reads `items/` only. Each `items_plus` file whose tables or items differ from its `items` twin, or that has no twin, is an `items-plus` row of the coverage report's unresolved list, with the counts of changed, added and removed definitions: 45 files on this build. Not verified: one item's name in a New Game+ save.

### Items

| Tooltip detail | Source |
|---|---|
| Item-name colour by quality and the common fallback | `guiTooltipComponent.ws`, `GetItemRarityDescription` lines 1604–1616 and the tooltip `ItemName` assignment at line 644. `inventoryComponent.ws` lines 5101–5103 turns quality 0 into quality 1. See [UI quality colours](ui.md#22-the-complete-list). |

- **Quality** is the highest `<quality min>` of the item's base abilities, from any of the files; only a whole number from 1 to 5 is kept. The game treats quality 4 and above as relic or better (`components/inventoryComponent.ws` lines 801–804 and 5089–5106 request an autosave when such an item or a `Quest` item is picked up).
- **Quest item:** the tag `Quest` in `<tags>`.
- **Name:** `localisation_key_name` through the text table's key hash (`useKey`). An empty key counts as none.
- The loot file holds every item a table names, defined or not. Only items of a table that a shipped container, herb or merchant (its `stock`) can draw from carry a `nameStringId`, so only their names go into the strings files. Every other item with a name is in the item catalogue (below), whose texts ship apart. An item without a key, or whose key is not in the English table or has a blank text there (`nameText`; none on this build), is an `item-name` row and gets no `nameStringId`, in the catalogue too; an item a table names that no file defines is a `loot-item` row.
- **Kind word (owner's ruling, 2026-12-10).** A shown item with no name text, and a diagram's or formula's `ItemRef` of one, carries `kindStringId`: the key `item_category_<category>` of its definition, the same word the tooltip's type line reads ("Chest Armor", "Gauntlets", "Boots", "Trousers", "Crafting Diagram"; `kindStringId` in `tools/extract/loot.ts`). The `item-name` row stays, as the name is still missing. The categories `other` and `misc` get none, as the game's words for them, "Currency" and "Other", name no kind. On the build of 2026-12-10, 39 shown items have no name: 32 `Guard Lvl1/2 A` and `Knight Geralt A` pieces (8 of the Guard ones are diagrams), a Gwent card item ("Gwent Card"), a lore book ("Book") and 5 of `other` or `misc` (`Armor maintenancet`, `Recipe for Broadhead Bolt`, `Sea shell`, `poi_gor_a_01_note`, `q205_gaelnos_root`) that read "Item". The 12 crafted results of the Guard and Knight diagrams are refs without a name too. The page shows the kind word, else "Item", and never the ID (`itemName`, `src/data/names.ts`).

### Counts

| Measure | Build 5.0.0.1145604 |
|---|---|
| Tables read; written | 1,977; 1,963 |
| Entries: `Guaranteed`, `Pool`, `Stated`, `Unstated` | 1,638; 6,780; 5,432; 588 (14,438 in all) |
| Entries with a level gate | 3,710 |
| Items read; written (named by a table) | 4,944; 2,615 (1,166 with a quality, 392 quest items), and 5 card items added by Gwent: the `items` row counts 4,949; 2,620 |
| Items with a name in the strings file (every region extracted) | 2,258 |
| Unresolved: items in no file; used items without a name | 13 (`mq7023_*`, `th700_*`, `poi_car_a_01_*`, `q702_dog_token`; the 5 card items are added by Gwent, Cards and decks); 39 (mostly `Guard Lvl1/2` and `Knight Geralt` armour whose keys the table lacks) |
| `loot.<hash>.json` | 2.20 MB, 189 KB gzip at level 9 since 2026-12-12 (1.93 MB, 157 KB before Fixed inventories) |

### Loot givers

Who gives a table's items, written as each table's `giver` in the loot file since 2026-12-12 (`LootGiver`, `tools/extract/loot-givers.ts`), so the item view can say how to get an item no fixed place gives (docs/ui.md section 6.22, Loot). The rule is by the file that defines the table and its name, first match wins:

1. A `_monster__` table of `def_loot_monsters.xml` is a creature's drop (`Creature`) even when a container template also draws from it, as a corpse holds the drop (`_monster__Werewolf`, `_monster__Giant knight`, `_monster__Ice Giant` on build 5.0.0.1145604), unless its name ends in `_Nest` (`_monster__Kikimore_Nest`), which is a nest's pool.
2. Any other table a container template draws from is a container's pool (`Container`), whatever file defines it: a nest's tables (`Nest addon ingr`, `Drowner Nest`) sit in the creatures' file.
3. A `_monster_add__` table, which every creature of a kind adds to its own drop (`_monster_add__Mutagens_lesser`), is many creatures' (`ManyCreatures`). A `_Nest` table no container draws from is still a nest's pool. Any other table of `def_loot_monsters.xml` or `def_loot_animals.xml` is a creature's drop. A creature's `name` (rules 1 and 3) is the name its templates give it, by vote since 2026-12-12: among the entity templates whose loot parameter names the table, the `displayName` string ID most of them carry, a tie going to the ID more templates under `characters/npc_entities/monsters/` carry, then to the lowest ID. Its English text is the `name` and the ID its `nameStringId`, marked for every shipped locale's strings file (`_monster__Giant` → "Ice Giant", `_monster__Czart` → "Chort", `_monster__Witch1` → "Whispess"). A table no template names keeps a readable form of its own name: without `_monster__`, underscores as spaces, camel case split and a quest or living-world code in front dropped (`q701_Bruxa` → "Bruxa", `lw_kenny` → "Kenny"). A nest's table needs no creature. Before 2026-12-12 the name was the readable form, matched against the English table's exact texts.
4. A table of `def_loot_quest.xml` or `def_loot_quests.xml` is a quest's loot (`Quest`), its `quest` the one journal whose code the table's name starts with (Quest items, `journalsByCode`), absent when no journal or several match. The loot file's `quests` titles it.
5. A table of a shop file, or one whose name holds `_store_`, is a shop's stock (`Shop`).
6. A table of the containers, living-world, treasure-hunt or unique files is a container's pool.

7. A table of `def_loot_herbs.xml` that no placed herb draws from is a herb's (`Herb`, since 2026-12-12): the item grows on plants the atlas does not place: on build 5.0.0.1145604 `_herb__Ergot seeds`, `_herb__Green mold`, `_herb__blue lotus`, `_herb__holy basil` and `_herb__winter cherry`.

Any other table has no giver: on build 5.0.0.1145604 the herb tables whose plants are placed, and `def_loot_test.xml`'s one table. The tables of Fixed inventories, below, carry their own giver. Every loot file of that build matches a rule above, the add-ons' too (`dlc/bob/.../def_loot_quest.xml`, `dlc10_def_loot_quests.xml`, `dlc5_shop.xml`).

The loot file names only the items of the tables a placed source draws from (Loot definitions, Items), so the page finds an item's tables by item ID: every definition the loot file or the item catalogue gives that name. An item only a creature drops or only a quest's loot holds is thus found through the catalogue, which the item view loads for every item without a search row. The page shows each entry's `odds` as the game writes them and the table's `rolls`, its drops per kill (docs/ui.md section 6.22, Loot); it never computes a share of the table, since the game rolls each entry against its own chance (`chance="35"` is 35 in 100, whatever the other entries hold).

### Fixed inventories

A template's own `CInventoryDefinition` (in its `templateParams`) gives items apart from any loot table, to whatever is placed or spawned from it (`tools/extract/inventories.ts`, `tools/extract/template-scan.ts`, since 2026-12-12). Each `CInventoryDefinitionEntry` names one item through a `CInventoryInitializerUniform` (`itemName`), with `quantityMin`, `quantityMax`, `probability` (a percentage; not stored means always) and `isLootable` (not stored means true). An entry with another initializer (`CInventoryInitializerRandom`) names no one item and is counted as unread. One pass reads every `.w2ent` whose names table holds `CR4LootParam`, `CInventoryDefinition` or an actor class (`NPC`, `CActor`), without parsing the others.

- **Containers.** A template whose entity is a container class (`W3AnimatedContainer`, `W3Container`, `W3ClueStash`, `W3treasureHuntContainer`, `W3ActorRemains`, `W3MonsterClue`) becomes a table whose ID is `inventory ` and the first 8 hex digits of the path's content hash (`fixedTableId`, the path itself is in the loot file's `files` once), `fixed: true`, its entries its own lootable ones, `Guaranteed` unless a `probability` under 100 is stored. The loot window lists an item only when it is tagged `Lootable`, or tagged neither `NoDrop` nor `NoShow` (`hudModuleLootPopup.ws`, `container.ws`), so other entries are left out. An item a template lists twice is one entry, with the higher `probability` (none stored: always) and the wider quantity (`mergeRepeats`, since 2026-12-12; before, the last entry won). A template that states an inventory itself, lootable or not, replaces the one of a template it includes (`includes` of the template resource), while a template it merely refers to keeps its own (`replaced` in `createTemplateLootReader`, since 2026-12-12). Evidence, build 5.0.0.1145604: of 7,127 pairs of a template with an inventory and a template it includes (any depth, all entity classes), none has an item only the include holds and 3,418 list the same entries, so a derived template restates its base's items; an engine that added them would double every crab's shell and every guard's fists. The scripts hold no merge: `CEntityTemplate` has `includes` and per-component `overrides` only (`engine/CEntityTemplate.ws`). Only 2 pairs are container classes. `imports` also lists every template an entity refers to; of those, only a loot entity the scripts spawn gives the referring template anything (Container loot, Referred templates): a `W3ClueStash` names its loot entity by `lootEntityTemplate`, and 11 such pairs (the clue stashes of `q701`, `mq7021`, `mh701` and `sq205`) hold items only the referred template has, which a replace rule would lose. A placed container of that template draws from the table as from any other (Container loot); a guaranteed entry that is not a quest item counts as treasure, so the container is notable and its items are `found` there (Search index). A container no layer places is dropped from the loot file with its file, since nothing reads it (57 on build 5.0.0.1145604).
- **People.** The lootable inventory of an actor's template (`CNewNPC`, `CActor`) goes to its remains when it dies, so it is a drop: one table per `displayName`, ID `npc <string ID>`, `fixed: true`, its entries every item some template of that name carries. An item every actor template of the name carries, each with the same `probability` and quantity, has that `probability` (`Guaranteed` when none is stored); one only some carry, or carried differently, is `Unstated`, its quantity the widest. Every actor template of the name counts, also one with no inventory of its own. A merchant's or craftsman's template (`W3MerchantComponent`, `W3CraftsmanComponent`), a horse's (`W3HorseComponent`) and the player's (`player_entities/`) are not people here: their inventories are stock, tack and the player's own. Its giver is `Creature` named by the `displayName`. The atlas has no spot kind for a person, so these tables draw no pins. Actors without a `displayName` are counted as nameless.
- **Not given.** An item some container's or person's inventory holds (the templates of the two rules above, never a merchant's, horse's, the player's or an action point's), every such holder marking it `isLootable` false, is `notGiven: "unlootable"` in the item catalogue; an item defined only in `def_item_npcweapons.xml` is `notGiven: "npc-weapon"`. Either is written only for an item with no other way the catalogue knows (`onMap`, `craftedBy`, `rewardOf`, `known`, `account`, and since 2026-12-12 a quest that gives it to Geralt, named or not: Quest givers); a drop's way the page checks itself. A quest that only places the item on someone else (`placedBy`) does not cancel it: an NPC's unlootable weapon is placed in his hands by the quest that spawns him. These are the only grounds: `temp.ws`'s lists name items quests give, and `NoDrop` marks items NPCs hand over, so neither proves an item is never given.

| Measure | Build 5.0.0.1145604, read 2026-12-11 |
|---|---|
| Templates with a loot parameter or an inventory (`templates` found) | 7,649 of 24,097 `.w2ent`; the pass takes about 4 s |
| Tables emitted | 511: 180 placed containers' (57 unplaced ones dropped), 331 people's with 265 sure entries and 500 that may drop |
| Left out | 25 actors with lootable items but no `displayName`; 36 entries that name no one item |
| Creature tables named by vote (`creature-names`) | 99 of 112; the 13 left keep the readable form (4 of them nests, which need none) |
| Catalogue | 67 `known`, 26 `account`, 28 `unlootable`, 40 `npc-weapon` (each only where no other way is known); 24 New Game+ pairs |
| Items tab rows with no place | 1,110 (1,210 before); 299 say "No known source" (582 before) and 31 "Not given in the game"; after Quest givers 145 and 31 |
| Cost, gzip at level 9 | loot +32.7 KB, search +11.8 KB, catalogue +0.6 KB, English strings +5.7 KB and Russian +6.4 KB (measured before main's interface strings were merged, which add more); item strings −2.2 KB (English) and −2.7 KB (Russian), as the shown items' names moved to the strings file |

## Item icons

Each item's `icon_path` is decoded from the texture cache into WebP by `tools/extract/item-icons.ts`, for every item of the item catalogue (from 2026-12-11; before, only the items a shipped container, herb or merchant stock table can give), and for what their diagrams and formulae craft and use. The files are `data/items/<texture name>.<hash>.webp`, and `LootItem.icon` names one. Read on 2026-12-09 from build `5.0.0.1145604`.

- **Where the texture is.** `icon_path` is relative to `gameplay/gui_new/`, written with either slash and in any case; the cache keys it in lower case. It is looked up in the base game first, then in the folder of the add-on whose file defines the item (`dlc/<add-on>/data/`), then in any add-on's folder, the first in path order.
- **Formats.** Icons are 64 × 64, swords 64 × 128. Most are BC3; 175 are BC2 (DXT3, format 13 in the cache), which keeps 4 bits of alpha per pixel, so `tools/extract/dxt.ts` decodes both.
- **Encoding.** Lossy WebP at quality 90 with lossless alpha, at the texture's own size. A texture two items name is written once, and two textures with the same pixels are one file, so an icon request is shared across items and cards.
- **Gaps.** An `icon_path` the cache lacks is an `item-icon` row of the unresolved list, and the item ships without an icon: `Weapon repair kit 2` names `whetstone_gameplay_64x64.png`, and `q205_gaelnos_root` names the placeholder `fixme`.

| Measure | Build 5.0.0.1145604, every region a detail region |
|---|---|
| Items with an `icon_path` (`item-icons` found); with a file | 4,077; 4,001 (2,725; 2,723 before the catalogue) |
| Files; bytes | 1,650; 4,712,234 (2.9 KB each on average; 1,278 and 3,670,352 before the catalogue) |
| A chest's card: requests and bytes for its icons | 6 icons, 18,796 B (the Bowdon-area camp `ep1_poi12_mp`) |
| A merchant's stock opened | 15 icons, 37,144 B |

## Item tooltip

- **Armour class** (2026-12-13). Gear for my level reads the first matching definition tag in the order `LightArmor`, `MediumArmor`, `HeavyArmor`. A piece without one has no class. The en and ru names are atlas words. The extractor and panel share the required level and generation rules in `src/data/gear.ts`.

What the game's inventory tooltip shows of an item that its definition holds (`tools/extract/item-details.ts`), for every item of the item catalogue, in 64 files, `data/items/details-<n>.<hash>.json` (`ItemDetailsFile`; 32 files of the shown items before 2026-12-11). An item's file is `details[itemShard(id, 64)]`, where `itemShard` is FNV-1a 32 of the ID modulo the count (`src/data/item-details.ts`, shared by the extractor and the page), so an opened tooltip loads one file and every later tooltip of the same file loads nothing.

- **Type.** The key `item_category_<category>`, lower case with spaces as `_`; an item tagged `SecondaryWeapon` takes `item_category_secondary`.
- **Stats.** The attributes of the item's base abilities, summed per attribute over the types `base`, `add` and none; `mult` scales another attribute and has no line. `weight`, `quality`, `level`, `item_level_min`, `item_level_max` and `durability` are not stats. A steel sword's `SilverDamage` and a silver sword's `SlashingDamage` are placeholders and are dropped (`GetItemPrimaryStat`). A stat is shipped only when the key `attribute_name_<attribute, lower case>` is in the text table, so every line has the game's own name. A stat is a percentage when its name matches `_perc$`, `chance`, `_mult$`, `bonus`, `lifesteal` or `focus_gain`, or when both values are fractions under 1 (`AddItemStats`, `guiTooltipComponent.ws`); the page shows `+15 %` for 0.15.
- **Main stat and required level** (`tools/extract/item-levels.ts`). A weapon or armour piece tagged `Autogen` gets its main stat when it spawns (`GenerateItemLevel`, `inventoryComponent.ws`): the ability `autogen_fixed_<kind>_base` once and `autogen_fixed_<kind>_dmg` (swords) or `autogen_fixed_<kind>_armor` (armour) once per level, where the kind is `steel` or `silver` by the `PlayerSteelWeapon` and `PlayerSilverWeapon` tags, else `armor`, `pants` (boots and trousers) or `gloves` by category. An item that already holds its `autogen_*_base` gets nothing. The level is:
  - with `AutogenUseLevelRange`, the player's level held within the item's `item_level_min` and `item_level_max` (a missing bound counts as 0), plus 2 for quality 5 or 1 for quality 4, plus 1 more for a quality 4 or 5 item tagged `EP1`, then at least 1 and at most 100 (`MAX_PLAYER_LEVEL`). The atlas works out both ends, so the main stat and the required level show as ranges;
  - without it, the player's level, so no number holds: the tooltip shows "Scales with level" for the main stat and the required level (`scaling.where` `everywhere`), and ships neither number;
  - bought from a merchant, the player's level plus 0 to 2, not held to the range (`W3MerchantNPC`), so in merchant stock every `Autogen` item shows "Scales with level" (`scaling.where` `merchants`).

  The required level is the game's `GetItemLevel` (`gameParams.ws`, then `inventoryComponent.ws`): the level the main stat's base value stands for, floor(1 + (a − 25) / 5) for armour, floor(1 + (a − 5) / 2) for boots and trousers, floor(1 + (a − 1) / 2) for gloves, ceil(1 + (1 + Σ(d − 1) − 25) / 8) over a steel sword's seven damage attributes and ceil(1 + (1 + Σ(d − 1) − 90) / 10) over a silver sword's six (an absent one counts as 0), a crossbow's by its `attack_power` multiplier and a bolt's by name; less 1, from 1 to 100. Then 2 less for quality 5 or 1 less for quality 4 (a bolt 4, 6, 10 or 14 less by quality 2 to 5), 3 less for `OlgierdSabre` and 1 less for a quality 4 or 5 `EP1` item. The atlas keeps the result at least 1 after all reductions. An attribute whose `min` and `max` differ is rolled between them, so its two ends give a range too. A crossbow has no main stat (`GetItemPrimaryStatImpl`). The `level` attribute is not read: the game's tooltip derives the level from the stat.
- **Weight, price.** The summed `weight` and the item's `price` attribute. The labels are the game's `panel_inventory_item_requires_level` and `attribute_name_weight`; price has the atlas's own word.
- **Description.** `localisation_key_description`, except for swords, armour, boots, gloves, trousers, crossbows and secondary weapons, whose tooltip shows none (`GetBaseItemData`).
- **Rarity.** The keys `panel_inventory_item_rarity_type_common`, `_masterwork`, `_magic`, `_relic` and `_set` by quality 1 to 5, in `LootFile.labels`. A saved copy's quality can differ from its definition's (Copy quality and level, below).
- **Diagrams and formulae.** `<schematic>` under `<custom><crafting_schematics>` and `<recipe>` under `<alchemy_recipes>` and `<cooking_recipes>`, joined to the item of the same name. The tooltip names the crafted item with its quantity, icon, quality and facts, and each ingredient with its icon and quantity, so it needs no other file.
- **Set bonuses.** As the game's tooltip (`AddSetAttributes` in `guiTooltipComponent.ws`): an item tagged `BearSet`, `GryphonSet`, `LynxSet`, `WolfSet`, `RedWolfSet`, `VampireSet` or `NetflixSet` (`CheckSetType` in `playerWitcher.ws`; the Viper set has no tooltip bonus) gets the minor bonus at 3 pieces and the major at 6. The texts are `skill_desc_<set>_set_ability1` and `_ability2` (`GetSetBonusTooltipDescription`), whose `$S$` placeholders take the values of the set's abilities in `dlc/bob/data/gameplay/abilities/*.xml` (`tools/extract/item-sets.ts`): the multiplicative part as a percentage, the additive part as a number, and 0 where the game shows the current value of the pieces worn, since a map wears none. The Wolf set's two keys are swapped in the script, and the Vampire set has only the minor bonus. An item without the `SetBonusPiece` tag shows `tooltip_set_bonus_not_avilable_yet` instead. The game has no set-name string; the rarity "Witcher gear" names the kind. 12 shown items carry a set.
- **Browse facts** (2026-12-11, for the Items tab, Search index below). `category` is the definition's category (`secondary` for an item tagged `SecondaryWeapon`, as Type), `setTag` the first of the eight set tags the definition carries (Set bonuses, plus `ViperSet`), and `expansion` the definition's folder (`dlc/ep1/` `hearts-of-stone`, `dlc/bob/` `blood-and-wine`), absent for the base game.
- **Not shown.** The item's enchantment slots.

**Equipped items (2026-12-13).** The Items tab already loads `data/loot.<hash>.json`. Its optional `abilities` table pairs each `autogen_*`, `MA_*`, `quality_magical_*` and `quality_masterwork_*` name in the item definitions with its named stat contributions. This includes `autogen_fixed_*`. A save may pair a base of one family with the other's increments (`autogen_steel_base` with `autogen_fixed_steel_dmg`, 5 of 48 equipped weapons and armour pieces in the owner's 9 checked saves on 2026-12-13); either increment counts. On those saves 44 of 48 pieces had computable stats (42 without the mixed pair and the masterwork family); the other 4 carried a quest upgrade ability (`sq304_sword_upgrade _Stats`) the table did not cover.

Since 2026-12-14 the table also holds every other ability the scripts add to one copy of an item, which a save keeps with that copy (`tools/extract/crafted-abilities.ts`). Every `AddItemCraftedAbility` call in `content/content0/scripts` that names its ability counts: as a literal (`'sq304_sword_upgrade _Stats'` and `'q402_sword_upgrade _Stats'` in `playerWitcher.ws`, the `autogen_*` names in `inventoryComponent.ws`) or as a `theGame.params` constant whose `default` in `gameParams.ws` is a literal (`REPAIR_OBJECT_BONUS_ARMOR_ABILITY` and `REPAIR_OBJECT_BONUS_WEAPON_ABILITY`, the repair kits' bonus). An oil adds to the sword its ability tagged `OIL_ABILITY_TAG` (`OilBonus`, `r4Player.ws` and `oil.ws`), so every ability with that tag counts too. The scan skips comments, quoted examples and function declarations and counts commas only at the call’s own depth. An unsupported argument expression or a referenced parameter without a single literal default stops extraction. A later XML definition replaces both attributes and tags. Calls that pass a variable, or the params' `GetRandomMasterwork…Ability()` and `GetRandomMagical…Ability()` rolls (their lists in `gameParams.ws` hold only `MA_` abilities), are covered elsewhere: the random rolls by the families above, only a debug function in `temp.ws` creates the item upgrade manager (`W3ItemUpgradeManager`), and the hand-to-hand abilities go to the fists, which are not gear. On build 5.0.0.1145604 the scan finds 24 names, all defined in the item files, and 36 oil abilities. The table grows from 72 to 112 abilities, from 6,852 to 11,202 bytes as JSON. The quest upgrades add 7 to `SlashingDamage`, the repair bonuses and the oils only a `mult` on an attribute without a stat line (`repair_object_stat_bonus`, `vsBeast_attack_power` and the like), so a repaired or oiled copy keeps its stats rather than losing them. On the owner's 2 saves checked on 2026-12-14, 12 of 12 equipped weapons and armour pieces have computable stats, against 11 of 12 before: the save's Blade from the Bits carries `sq304_sword_upgrade _Stats` once. An ability that no item file defines still makes the copy's stats unknown.

**Rolled values (2026-12-14).** An attribute whose `min` and `max` differ is rolled once per copy, natively: the script reads the result through `GetItemAttributeValue` (`GetItemPrimaryStat`, `inventoryComponent.ws` line 3271), and the only script-side roll, `GetAttributeRandomizedValue` (`types.ws` line 609), is for definitions, not copies. The save does not keep the rolled value: a saved item's attribute list (Save files, Inventory) holds only script attributes such as `ItemDurabilityModified`, `ammo_current` and `is_initialized`, and no float near the item records falls in the rolled windows. It keeps the copy's **seed**, the u16 at offset 2 of the item record (Save files, Inventory), and the roll follows from it:

- n = (seed << 13) xor seed, in 32-bit integers; t = ((n × (n² × 15731 + 789221) + 1376312589) and 0x7fffffff) / 2³¹. This is Hugo Elias's integer noise, t in [0, 1) (`rollOf`, `src/saves/equipped-stats.ts`).
- Every rolled range of the copy takes min + t × (max − min) with the same t: the definition's own attributes, the `autogen_*` abilities (each of the 23 `autogen_silver_dmg` alike) and a magical `MA_*` ability added at spawn. Then base, `mult` and `add` combine as for the equipped stats below, and the tooltip shows `RoundMath` of the value, or of the value × 100 for a percentage (`AddItemStats`, `guiTooltipComponent.ws` line 1148).
- The seed is 15-bit in practice: Geralt's 1,053 items in the owner's newest save hold 0 to 32,759, spread evenly over 0 to 32,767, the range of the C runtime's `rand()`. A copy keeps its seed from save to save: over the owner's 6 newest saves, 5,261 repeats of a copy (by name and unique ID) all kept it.

Proven on 2026-12-14 against the owner's in-game tooltips (Russian interface) of 18 copies in Geralt's inventory in one version 68 save: Torlunn, two Addan Deith, Azure Wrath, Naevde Seidhe, two Deargdeith, Maugrim, Moonblade, the nine-tailed fox steel sword (`Steel Vixen`), the Swallow armor (`Zireael armor`), two New Moon armors, the Thyssen armor, the Condottiere's boots, two Assassin's gauntlets and the New Moon gauntlets, plus the equipped Blade from the Bits, whose 218 the fox sword's −97 gives. All 66 lines on these 19 copies agree: every main stat (with the ▲/▼ difference, which is `RoundMath` of the item less that of the equipped copy) and every rolled or fixed bonus line, in double and in float32 arithmetic. 16 of the copies have a rolled range. Each copy's lines alone fix one window for t, which every line of that copy agrees with, 0.009 to 0.5 wide. A rule that guessed t at random would fit all 16 windows with a chance of about 2 × 10⁻²². Before it, 10,810 other candidates fitted at most 6 of the 16 (about 2 by chance on average): the seed over 32,767, 32,768 or 65,535; the 1st to 6th draw of the MSVC `rand()`, the ANSI C generator (high and full bits), minstd (16,807 and 48,271), xorshift32, the Mersenne Twister, SplitMix64, the PCG, Wang and Murmur3 hashes, FNV-1a and CRC-32 of the seed's bytes, Knuth's multiplicative hash, Squirrel3 and `frac(sin(x) × 43758.5453)`; each with the seed alone or mixed with the unique ID or the FNV-1a hash of the item name, and with t or 1 − t.

The owner's equipped silver sword, Torlunn (`Elven silver sword 1`), holds `autogen_silver_base` (80–90) once and `autogen_silver_dmg` (8–10) 23 times, 264 to 320; its seed gives t = 0.810 and 309, the game's “278-340”. Its steel sword, Blade from the Bits (`sq304 Novigraadan sword 4`), holds `autogen_steel_base` (20–25) with `autogen_fixed_steel_dmg` 20 times and the quest upgrade 5 times in the newest save, 215 to 220; t = 0.527 gives 218, as the game's −97 for a 121 sword says. A snapshot read before 2026-12-14 has no seed, and its rolled copies keep their span (docs/ui.md 6.25.1, Weapon damage). The rule was checked on version 68 only; the reader takes the same u16 in versions 64 and 66.

**Copy quality and level (2026-12-14).** The owner's equipped Torlunn read “Common item” and 236 in the Equipped card; the game's tooltip says “Магический предмет”, level 22 and 539. Three rules, checked against the 11 tooltip readings whose copies are still in the owner's newest save (Torlunn, two Addan Deith, Azure Wrath, Naevde Seidhe, two Deargdeith, Moonblade, the fox steel sword, the Swallow armor and the Thyssen armor; Maugrim and the two New Moon armors are in none of the 28 newest saves):

- **Quality.** `GetItemQuality` (`inventoryComponent.ws` line 5089) is `RoundMath` of the additive part of the copy's `quality` attribute, 1 when it is 0. Many definitions roll it: `Elven silver sword 1 _Stats` holds `<quality type="add" min="1" max="3">`, so the catalogue's quality (the highest `min`, Loot definitions) calls Torlunn common. A copy rolls it with the same t as its other attributes (Rolled values): Torlunn's t = 0.810 gives 1 + 0.810 × 2 = 2.62, quality 3, magic. The game then adds `quality_magical_<category>` for quality 3 or `quality_masterwork_<category>` for 2, with random `MA_` abilities, when a copy reaches Geralt or a merchant and lacks `ItemQualityModified` (`AddRandomEnhancementToItem`, line 4840); those abilities add no quality. Over the owner's 28 newest saves, all 19 distinct copies of weapons and armour that roll their quality and carry `ItemQualityModified` hold the ability their seed's roll predicts, none another; the 4 that roll quality 1 hold none. The item tooltip ships the summed range as `rolledQuality` where it is not one value: 88 shown items on build 5.0.0.1145604, from 1–2 to 2–3, all swords, secondary weapons and armour pieces. Without a seed the added ability tells 2 or 3 (`copyQuality`, `src/saves/equipped-stats.ts`). Fixed quality keeps the catalogue grade. A saved piece with no quality attribute shows the common grade.
- **Required level.** `GetItemLevel` (Item tooltip) over the copy's own base values at its roll, with the copy's quality: the saved `autogen_*` and other abilities' `base` parts plus the definition's. Torlunn's 309.38 silver damage gives ceil(1 + (1 + 309.38 − 6 − 90) / 10) − 1 = 22. It needs the definition's `EP1` and `OlgierdSabre` tags (`levelTags`, 162 shown items) and a steel sword's base `SilverDamage`, which the tooltip hides and the level counts (`otherMetal`, 261 shown items, from 1 to 350). All 11 readings agree (`copyLevel`). A copy without a seed keeps the definition's range, and a scaling one shows no level, even if its world drops all have the same level. A seeded copy replaces the world drop estimate with the saved abilities. A crossbow uses the rolled `attack_power` multiplier.
- **Price.** The tooltip's price is `GetItemPriceModified(item, true)` (`guiTooltipComponent.ws` line 622), which is native. The game ships `gameplay/globals/economy_damagecurves.csv`, a quadratic in the main stat per category, but no rule over it fits: (price − definition price) / curve(damage) is 3.27 for Azure Wrath, Naevde Seidhe and the first Deargdeith, then 3.31 to 3.47 for the others, and the two armours give 6.07 and 4.26; two swords of nearly the same damage (Addan Deith 265, Deargdeith 261) give 3.43 and 3.31. The Equipped card shows no price; the candidate card keeps the definition's.

In the initial measurement the three fields added 18,307 bytes to the 64 detail files, 3,506 gzipped (gzip −9), and 62 bytes to the largest gzipped file. The fixture blade rolls quality 1 to 3, carries `EP1` and has a base `SilverDamage` of 1. Its two +8 additions test that only the visible slashing bonus changes the tooltip and neither bonus changes the required level.

An ability with no visible stats has an empty list. A missing ability makes the copy's stats unknown. In the synthetic fixture the six entries take 620 bytes as a JSON array (213 bytes gzipped on its own).

`equippedStats` starts with the item detail's stat lines. The detail's optional `statParts` preserves the definition's contributions to the scaling attribute before the tooltip adds a generated range or hides the number. It also keeps the parts of attributes with a definition multiplier, an additive term a saved multiplier might otherwise scale, or an addition to damage or armour that the required level must exclude. An empty list on a scaling item means no such contributions. A scaling item needs this field and a saved autogen base with its matching per-level ability. Without them its stats are unknown.

Each saved contribution counts once per occurrence in the slot's copy (Save files, Inventory). At the copy's roll, or at each end of a range without a seed, the definition and saved abilities contribute their untyped and `base` values. The sum is multiplied by 1 plus the total `mult`, then `add` applies. A multiplier alone has no ordinary stat line. For comparing crossbows the page keeps the fractional `attack_power` multiplier itself, the same number as the gear row. The fixture armour with a base of 25 and fourteen increments of 5 gives 95, even though its tooltip estimates 175–195 for a world drop.

The atlas computes the roll and totals in double precision, then converts the final value (after percentage scaling) to float32 before rounding halves away from zero. The observed tooltips do not establish the precision of intermediate steps. For example, synthetic seed 46492 on a range of 264 to 320 gives 311.499984677881 and displays 311. Rounding every interpolation step to float32 gives 311.5 and displays 312.

| Measure | Build 5.0.0.1145604 |
|---|---|
| Files; bytes | 64; 1,481,117, 260,099 gzip in all; one file 5,680 B gzip at most, 4,116 B median (before the catalogue: 32; 913,975, 6,431 B gzip at most, 4,810 B median) |
| An opened armour tooltip (the Order of the Flaming Rose armor) | one file, 42,842 B, 6,572 B gzip |
| An opened diagram tooltip (its diagram) | one file, 29,197 B, 5,375 B gzip, and the icons of what it crafts and of its ingredients |
| Shown weapons and armour | 359 |
| Required level as a range | 107 (the Order of the Flaming Rose armor: armour 204–209, level 35–36; its B variant 200–205, 35–36) |
| Required level as one value | 53 (the Tesham Mutna steel sword, a relic: 356, level 39; the Viper venomous silver sword, witcher gear: 514, level 39; the Ofieri crossbow: level 21), 4 of them rusty swords whose rolled damage, 4–20, all stands for level 1 |
| "Scales with level" | 199 (the Superior Dol Blathanna sword, Arbitrator) |
| "Scales with level" in merchant stock | 301, the 199 and 102 with a level range |

The page hides the suffix " - untranslated" of the four Ofieri diagrams ("Trousers diagram", "Gauntlets diagram", "Boots diagram", "Armor diagram"; owner's ruling of 2026-12-10, `itemName` in `src/data/names.ts`); the strings files keep the game's text. The "Trousers diagram - untranslated" row of the Bowdon-area camp is the game's own text: the name key of `th1010_schematic_pants` (string 1137013) reads so in the English table. The item is a `Quest`-tagged readable of the Ofieri armour hunt and links to "From Ofier's Distant Shores". Its neighbour "Letter with orders" is `th1010_pants_note` (string 1137001), which the game tags only `ReadableItem`; it finds the same quest by its code.

## Quest items

`LootItem.questId` names the quest an item belongs to (`tools/extract/quest-items.ts`), so its line can open the quest journal. The candidates are the shown items tagged `Quest` and those whose name or a tag starts with a quest code (`mayBelongToQuest`), as the untagged Ofieri letters do.

1. **The quest graphs.** Every `.w2quest` and `.w2phase` chunk of an item condition (`CQCHasItem`, `CQCHasItemGE`, `CQCItemQuantity`, `W3QuestCond_IsItemQuantityMet`, `W3QuestCond_BookHasBeenRead`, `W3QuestCond_BookHasBeenReadExt`, `W3QuestCond_IsItemEquipped`, `W3QuestCond_ItemSelected`) or a `CQuestScriptBlock` whose `functionName` contains `item` (`AddItemQuest`, `RemoveItemQuest`, …) names items in its properties. Each chunk belongs to the quests of the innermost graph around it that names one (`ownQuestAttribution`, as for Gwent games). An item that exactly one quest checks, gives or takes is that quest's.
2. **The quest code.** Otherwise the quest code (`q104`, `sq101`, `th1009`, …) at the start of the item's name or one of its tags, matched to the journals whose base name or file name starts with it. When several graph quests were found, only those count. One match is the item's quest.
3. Not done: the quest layer of the container that holds the item.

An item with no quest keeps the plain Quest tag. `LootFile.quests` lists the journal title of every quest an item names.

| Measure | Build 5.0.0.1145604, every region a detail region |
|---|---|
| Candidates shown (`quest-items` found); with a quest | 512; 352 |
| Without one | 160, checked by several quests or by none, and coded for no single journal |

## Item catalogue

Every item the game defines with a name, in one file the Items tab and the save's character panel load on demand: `data/items/catalog.<hash>.json` (`ItemCatalogFile`, `tools/extract/item-catalog.ts`), named by `AtlasEntry.itemCatalog`. Read on 2026-12-11 from build `5.0.0.1145604`. The loot file still lists only the items a loot table names, so a region page loads nothing new.

- **Which items.** Every item of the item definitions (Loot definitions, The XML files) whose `localisation_key_name` has a non-empty text in the English table; every item a shipped container, herb or merchant stock table gives (`onMap`), whatever its name; and what a listed diagram or formula crafts, whatever its name, so every craft opens a whole item.
- **Left out.** An item with no name text (841: no key, a key the table lacks or an empty text; they are body parts, hair, scabbards, fists, heads, NPC weapons and work tools, `Body torso 01`, `Steel scabbard`, `fists_lightning`), and a test item, "test" as a word of its ID (`TEST_ITEM`): `axe_test`, `mace_test`, `guisarme_test`, `dwarven_hammer_test` and `Test Player Override Sword`, each of which borrows the name key of a real sword (`axe_test` reads "Velen longsword", `Test Player Override Sword` "Gildorf sword"), so listing them would show a second, wrong item under that name. The word must stand alone, so "Potestaquisitor" is kept.
- **A row** has the item's ID, name (or, for a nameless one, the kind word of Loot definitions, Items), category, quality, the Quest tag, icon, the tooltip's required level or range (`level`, `levelMax`), the tooltip's set tag (`setTag`, since 2026-12-12, so the Items tab's school filter reaches items with no place), whether its level follows the player's (`scales`, below), the expansion of the defining file (`expansion`, by its add-on folder, absent for the base game), `onMap`, the diagrams and formulae that craft it (`craftedBy`), the quests whose reward gives it (`rewardOf`), for an item with no place the quests that give it to Geralt (`givenBy`) or place it in the world (`placedBy`) and `unnamedQuest` (`given` or `placed`) when only a quest file the atlas cannot name gives it (all three since 2026-12-12, Quest givers), and the quest of a quest item (`questId`, Quest items, run over every catalogue item). `quests` titles every quest a row names; the schema checks that, that every `craftedBy` is a listed item and that a level range has its start.
- **Scaling** (`scales`, since 2026-12-14). The owner asked to see which items level with the player (docs/ui.md section 6.25.2). The search file's gear facts say so only for items with a place, so the catalogue's row carries it for every item: `everywhere` when the tooltip's `scaling.where` is `everywhere` (`Autogen` without `AutogenUseLevelRange`, Item tooltip, Main stat and required level), `range` when it is `merchants` (`Autogen` with `AutogenUseLevelRange`: found, the player's level held to the item's range; bought, the player's level plus 0 to 2), absent for a fixed level. Build `5.0.0.1145604`: 229 `everywhere` and 130 `range` rows, 55 of them (29 and 26) with no place, such as Ami; 335 of the 359 have a name. The file grows by 7,248 bytes, 442 gzip at level 9 (113,550 to 113,992). The loot file's shown items (those with a name or kind word) carry the same `scales`, so a place card's line needs neither the catalogue nor the search file: 304 items (200 and 104), 6,168 bytes more, 297 gzip at level 9 (198,136 to 198,433).
- **Its tooltip** is in the loot file's shards (Item tooltip), so an item opened from the catalogue loads one shard as any other.
- **Quest rewards.** `gameplay/rewards/rewards.xml` and each add-on's (`REWARDS_FOLDER`, `tools/extract/quest-rewards.ts`) define `<reward name>` with `<items><item name amount>`; a later file's definition of a name wins. A quest graph's `CQuestRewardBlock` gives one by its `rewardName`. The block counts for the quests of the innermost graph around it that names one (`ownQuestAttribution`, as for quest items), else for the one quest whose code the reward's name starts with. Since 2026-12-12 a reward a quest's dialogue scene gives by name is read too (Quest givers) and joins `rewardOf`, for any item, as a graph's reward does.
- **Static lists** (since 2026-12-12, `tools/extract/script-lists.ts`). `known`: the diagrams and formulae Geralt knows from the start, the `craftingSchematics` and `alchemyRecipes` of `characters/player_entities/geralt/geralt_player.w2ent` and the names `AddStartingSchematics` (`game/player/playerWitcher.ws`) passes to `AddCraftingSchematic` and `AddAlchemyRecipe`. `account`: the `GameItemName` column of `gameplay/rewards/rewardsmap.csv`, the account and platform rewards. `ngPlus`, in the loot file: `AddWolfNewGamePlusSchematics` (`game/gameplay/containers/container.ws`) adds a New Game+ diagram to a container that holds its base diagram, so each `if` whose condition tests `itemName == 'base'` and whose body, a block or one statement, calls `AddAnItem('item'` is a pair. A test of two names (`||`), an `if` that adds nothing, or a test outside an `if` stops the extraction with an error naming it, so a changed script is never read by half. Only static lists are read: a script that builds its list at run time is not. The scripts are the loose files under `content/content0/scripts`.
- **Texts apart.** The names, tooltip words and quest titles that only catalogue items need are marked into a second table and written to `data/strings/items-<locale>.<hash>.json` (`AtlasEntry.locales[].itemStrings`), less every text the strings file already holds. The strings file is byte for byte what it was, and the page's `catalogStringsAtom(locale)` loads both and merges them. `tools/validate-dist.ts` checks that no text is in both, that every catalogue row's name and every tooltip's type, description and stat name is in one of them, and that every icon exists.
- **Search.** A catalogue item with no map place gets no search row: the rule "a Gwent card no one gives gets no search row" (`src/search/index.ts`) stands, since choosing such a row would land on nothing. The search file's rows are the same set as before the catalogue; only the order of the crafted-only rows (which follows the shard order) and the stems of some icon file names (the first texture of equal pixels names the file) moved. The Items tab lists every named catalogue item that is not a quest's item and has no search row, marked as having no place (docs/ui.md section 6.25); one with no `craftedBy`, `rewardOf`, `givenBy`, `placedBy`, `unnamedQuest` or loot giver (Loot givers) is an item with no known source.

| Measure | Build 5.0.0.1145604, every region a detail region |
|---|---|
| Items defined (`item-catalog` found); listed | 4,933; 4,087 (2,299 `onMap`, 1,788 new) |
| Left out | 841 with no name text, 5 test items |
| Rows without a name | 51: 39 shown items (Loot definitions, Items) and 12 crafted results of the Guard and Knight diagrams; 46 of them carry a kind word |
| With an icon; with a required level | 4,001; 674 |
| Crafted by a listed diagram or formula | 604 items, 625 links; 457 new items are crafted only |
| Diagrams and formulae whose result is not a whole item | 19 of 644: 18 `NGP Netflix` pieces defined only in `items_plus` (Loot definitions, C3) and `mq7023_mutation_serum`, which no file defines |
| Rewards | 898 definitions, 120 with items (187 item names, 181 defined); 1,010 reward blocks; 110 listed items name a quest by reward, 30 of them given by nothing else |
| Quest items with a quest (`questId`) | 789 (437 new) |
| Item strings | 1,146 texts, 44,197 bytes, 14,817 gzip; 1,167 more the catalogue needs are already in the strings file |
| `catalog.<hash>.json` | 752,964 bytes, 105,454 gzip |

New items by category: misc 423, steelsword 165, crafting_schematic 136, gwint 119, book 96, armor 83, alchemy_ingredient 80, silversword 74, potion 74, boots 65, pants 65, mask 62, gloves 61, key 43, trophy 38, oil 36, petard 31, secondary 30, usable 18, crossbow 15, alchemy_recipe 15, junk 13, edibles 12, horse_saddle 7, crafting_ingredient 6, bolt 4, bow 3, horse_bag 2, horse_blinder 2, horse_reins 2, upgrade 2, cooking_recipe 2, shield 1, other 1, polearm 1, decorations 1. All 4,087 by category: misc 897, crafting_schematic 462, book 291, steelsword 263, gwint 201, alchemy_ingredient 183, alchemy_recipe 182, junk 180, armor 167, crafting_ingredient 139, silversword 117, edibles 114, boots 113, pants 103, gloves 96, key 79, potion 76, mask 74, upgrade 59, trophy 39, oil 36, petard 32, secondary 30, crossbow 28, horse_saddle 28, usable 22, bolt 16, horse_blinder 14, dye 14, horse_bag 9, other 7, tool 6, bow 3, horse_reins 2, cooking_recipe 2, shield 1, polearm 1, decorations 1.

| Quality | none | 1 | 2 | 3 | 4 | 5 |
|---|---|---|---|---|---|---|
| New | 884 | 103 | 69 | 195 | 271 | 266 |
| All | 2,144 | 206 | 215 | 602 | 525 | 395 |

| Expansion | Base game | Hearts of Stone | Blood and Wine |
|---|---|---|---|
| New | 1,286 | 111 | 391 |
| All | 2,873 | 265 | 949 |

**Cost to the page.** Measured gzip at level 9, before and after the catalogue: strings file 315,927 and 315,927 (the same file); loot file 152,431 and 152,879 (the 32 more shard paths); search file 117,887 and 117,904; one tooltip shard at most 6,431 and 5,680. The catalogue (105,454) and the item strings (14,817) load only with a view that lists items.

### Quest givers

Since 2026-12-12 the catalogue reads the quest and scene files that hand items out (`tools/extract/quest-givers.ts`), for the items with no place. Only a file whose bytes name one of the functions, classes or events below is parsed: a graph that names an add function, `AddErrandsToTheNoticeBoard` or `CQuestSceneBlock`, a scene that names `CStorySceneEventReward`, `AddItemOnNPC_S` or `GiveRewardToPlayer`. A scene whose events are laid out otherwise is skipped and listed in the coverage (`quest-giver-scenes`) instead of stopping the build.

- **Quest blocks.** A `CQuestScriptBlock` of a `.w2quest` or `.w2phase` whose `functionName` is `AddItemQuest` (`targetTag`, `itemName`, or the `items` list), `AddItemQuestExt` (`targetTag`, `items[].itemName.itemName`), `TransferItemQuest` (`targetTag`; skipped when `sourceTag` is `PLAYER`, since then Geralt gives) or `AddAndReadBook` (always Geralt). A target tag `PLAYER` gives the item to Geralt; any other tag puts it on an entity (a chest, an NPC) of the quest's world, which is *placed*. `AddErrandsToTheNoticeBoard` places each errand's `addedItemName` on the board (`AcceptNewQuest`, `board.ws`); its `errandStringKey` is a text key, not an item, so a notice linked only by that key is not read. The Gwent merchant functions that put cards in a shop's stock are not gives.
- **Scenes.** The events of a `CStorySceneSection`, `CStorySceneCutsceneSection` or `CStorySceneVideoSection` are in the chunk's undecoded tail: a u32 count, then each event as a u32 size (the size field counted), a u16 class name index and a property list that starts with a zero byte. A `CStorySceneEventReward` gives its `itemName` to Geralt and its `rewardName` as a reward. A `CStorySceneScript` keeps its parameters in its tail as a property list without the leading zero: `GiveRewardToPlayer(rewardName)` is a reward, `AddItemOnNPC_S(npc, item_name)` gives when `npc` is `PLAYER` and places otherwise.
- **The quest.** A quest block counts for the quests of the innermost graph around it that names one (`ownQuestAttribution`), else for those of the phase blocks that play its file, up to four files up (`playingQuests`, the rule of the quest start markers, `quest-starts.ts`); a scene for the quests of the `CQuestSceneBlock`s whose `scene` import plays it, each by the same rule. Failing both, a quest code on a part of the file's path that matches exactly one journal (`journalsByCode`). Otherwise the give is *unnamed*.
- **Left out.** A give in a debug, test, QA or demo file, or under `engine/` (`DEBUG_FILE`: `debug`, `test`, `tests`, `testing`, `qa`, `demo`, `review` or `reference_level` as a word of the path), counts for nothing. An unnamed give counts, as `unnamedQuest` and against "Not given", only from a quest folder at any depth (`quests/`, `dlc/bob/data/quests/`, the add-ons' `living_world/quests/`) or a quest file at an add-on's data root (`dlc/dlc3/data/mh201_cave_troll.w2phase`); the others, from community, living-world and dialogue folders, are counted by folder in the coverage only.
- **In the catalogue.** For an item with no place: a reward's items join `rewardOf`; `givenBy` is the quests that give it to Geralt, less those of `rewardOf` (written too for an item whose only places are quest-placed tables, Quest-placed items); `placedBy` the quests that place it, less both, and only when the item is not `notGiven`; `unnamedQuest` is `given` when an unnamed give hands it to Geralt, else `placed` (only when the item is not `notGiven`), and written only when no quest is named. The page lists a quest in one group only, reward before given before placed, and a quest that is already a loot giver of the item (Quest loot) stays there.

| Measure | Build 5.0.0.1145604, read 2026-12-11 |
|---|---|
| Gives read (`quest-givers` found); with a named quest | 1,076; 890 (83 %); the played-file rule names 56 of them |
| Left out | 32 in debug, test, QA and demo files |
| Unnamed, by folder | 154: `dlc/bob/data/quests/` 115, `quests/` 18 (files at its root), `dlc/ep1/data/quests/` 6, `quests/part_2/` 4, `gameplay/community/` 4, `quests/part_1/` 2, and one each in `dlc/dlc15/data/quests/`, `living_world/dialogue/`, `living_world/phases/`, `quests/prologue/` and `quests/sidequests/`; 6 of them outside the quest folders |
| Scenes parsed (`quest-giver-scenes`); skipped | 156 of 6,222; none |
| `givenBy` | 274 items, 374 links; the same since Quest-placed items, 4 of them now on the map (`Butcher of Blaviken`, `Geralt de rivia`, `Snow Ball`, `White Wolf`) |
| `placedBy` | 108 items, 183 links; 76 and 134 since Quest-placed items gave 32 of them a place |
| `unnamedQuest` | 19 items: 17 `given`, 2 `placed` (1 since Quest-placed items) |
| `rewardOf` | 155 items (110 before, the rest scene rewards) |
| `notGiven` | 66 (68 before: the Plank and the Zireael sword are given) |
| Items tab "No known source" | 145 (299 before). Those left are mostly the `NGP Netflix` diagrams, NPC weapons, debug items and 15 notices tied only by `errandStringKey` |
| Extract time, whole run | 80.2 s (83.7 s on main b56d0d6, which reads no givers) |
| Catalogue cost | 761,602 to 793,333 bytes, gzip 106,314 to 119,020 (+12.7 KB); the strings, item strings, loot and search files are byte for byte the same |

A scene played by a script rather than a quest block is unnamed unless its path carries a quest code.

### Quest-placed items

Since 2026-12-12 an item a quest block puts on a tagged entity counts as that container's content when the tag is on one positioned container (`tools/extract/quest-placed.ts`, owner's ruling of 2026-12-11). Before, such an item only got a `placedBy` line in the catalogue and no pin.

- **The gives.** `AddItemQuest`, `AddItemQuestExt` and `TransferItemQuest` blocks whose target tag is not `PLAYER` (Quest givers), from files that count there: a named quest, or an unnamed one in a quest folder. Each give keeps its tag and quantity. The quantity is `quantity` beside `itemName`, or each `items` entry's own (`SItem`, or `SItemExt` with its nested `itemName`). 0 or none stored adds one (`quest_function.ws`), and `TransferItemQuest`'s −1 ("all") is read as one. The quest files are read once, before the layers, so the layer scan knows which tags to look for. The catalogue's gives come from the same pass, narrowed to its items, so the `quest-givers` row is unchanged.
- **The join.** The layer scan lists every entity with a stored position that carries a wanted tag, in every detailed region (`LootPlacementCollector.tagged`). A tag joins when exactly one such entity carries it in the whole game and that entity is a container: its template has a loot parameter, or its class is container-like (`CONTAINER_LIKE`, Container loot) or one of the fixed container classes (Fixed inventories). A tag on several entities, on none, on a non-container, or on one that names no template or a template the game lacks stays in the catalogue only. The `quest-placed` row counts a tag as joined only when its container is written: not one left out as a repeat or standing in a region without detail. `AddItemQuest` fills every entity of its tag (`GetEntitiesByTag`), so a tag on several entities has no one place.
- **The tables.** Each joined tag gets one loot table per set of quests: `placed <tag>`, then `placed <tag>~2` and so on in quest-set order. `placed: true` marks it. Each entry is given on its own, as a fixed inventory's are, so every entry is `Guaranteed`. Its giver is `Quest` with the quest when exactly one quest plays the give, and with none when no quest or several do. The Camerlengo's reports, for example, are played by both quests the played-file rule finds for the living-world phase. An item two gives of one set put there is one entry with the larger quantity, since such gives may be branches. The table's `source` is the quest file that fills it.
- **The container.** The joined placement lists its tables in `placed` (`Container.placed`), apart from its template's parameters. A quest puts them there whatever the template's pick, so their items are always held. An entity without a loot parameter of its own becomes a container record, with its template's empty `params` list. It is no longer counted as `no-loot-param`. Two containers of one template within `REPEAT_METRES` are copies only when they hold the same placed tables: the 15 Camerlengo report entities stand on one shelf, a few centimetres apart, each with its own report. A copy with no placed tables yields to a filled one at its spot, whichever comes first (Container loot, Repeats); on build 5.0.0.1145604 no such pair stands.
- **Treasure or plain container.** The rule follows from what quests put there. A placed item that is not a quest item is a find, as a fixed item is (N1), outside a quest layer: the Camerlengo's reports, the Margrave's two lore books, the Lynx sword chest and the Wolf armour. In a quest layer it is not, since those props serve one quest phase (q110's snowballs, q403's bombs, the q401 herb crate, the wine-war bottles). There, as before, only a relic, a treasure hunt or a pin makes the container notable. A placed quest item is the journal's business: it is listed among the container's treasure entries, and it gives the `quest` badge, but on its own it makes nothing notable (the q401 bread, cheese and sausages in Kaer Morhen's kitchen, the q303 wine bottles). So a guaranteed quest item placed this way shows under All containers, unless the container is notable for another reason.
- **Search and the item view.** A notable container's treasure entries are search finds (Search index), so the reports and lore books gain "Found in" rows. A container a nest or treasure pin owns counts its placed items as found too. In the item view a placed table is no quest loot: its quest is listed under "Placed in the world during", and a table that names no quest adds "Placed in the world during a quest the atlas cannot name." (docs/ui.md section 6.22). An item that now has a place leaves the catalogue's `placedBy`, which lists only items with no place. An item whose only places are quest-placed tables keeps its `givenBy` and an unnamed `given`: the container is no way to get it without the quest, and the view still says who hands it over.

| Measure | Build 5.0.0.1145604, read 2026-12-11, on main 0328417 plus this change |
|---|---|
| Blocks and tags | 197 add blocks name a tag other than `PLAYER`, 119 tags (debug files left out). 107 tags have a give that counts (`quest-placed` found). Of the 12 left, 3 only move Geralt's own item (`q704_dropped_potion_container_01` and `_02`, `q001_herbs_storage`) and 9 name no item an item file defines (among them the `th1010_*_fix` tags, which name loot tables, and the `mq2010_chest_*` tags) |
| Joined | 53 tags, 53 containers, all written (none left out as a repeat or outside the detailed regions). Classes: `W3AnimatedContainer` 29, `W3Container` 20, `W3treasureHuntContainer` 4. By region: Toussaint 18, Kaer Morhen 24, Velen-Novigrad 9, Skellige 1, Vizima 1 |
| Left in the catalogue | 51 tags on no positioned entity, 2 on several, 1 on a non-container (`painting_slot_05`, a `W3HouseGenericDecoration` of Corvo Bianco) |
| Tables and items | 55 placed tables (2 tags have two quest sets), 81 entries, 68 items; 29 tables name their quest |
| Container records | 24 joined containers already had one; 29 are new (18,324 → 18,353 containers). No existing container or table changed, except `placed`, `notable` and `badges` on the joined ones |
| Notable | 746 → 765 (+19: 14 Camerlengo reports, the two lore bookshelves, the Kaer Morhen alchemy shelves, the Wolf armour chest and the Lynx sword chest). 27 of the 53 are notable. Outside quest layers, all 24 that hold a non-quest item; of the 9 that hold only quest items, 3 for another reason (treasure hunt or pin). None of the 20 in quest layers |
| Catalogue | `givenBy` unchanged at 274 items, 374 links; `placedBy` 108 items, 183 links → 76 items, 134 links; `unnamedQuest` `placed` 2 → 1; `onMap` 2,440 → 2,475; loot items with a name 2,401 → 2,436; search item rows 1,958 → 1,979 |
| Cost, gzip at level 9 | loot +3.2 KB, search +0.8 KB, catalogue −0.4 KB, English strings +0.5 KB, every region's full containers file together +4.0 KB, featured files +2.4 KB |

Not verified: that the quest whose block fills a container has run when the player opens it. The card says which quest puts each item there, and a container in a quest layer is flagged as before. Also not verified: that a tag the layers place nowhere names an entity spawned at run time, an NPC or a community's. A scene's `AddItemOnNPC_S` that places an item is not joined: it names a person.

## Container loot

A container is a placed entity whose template has a loot parameter (`tools/extract/loot-placements.ts`, `tools/extract/containers.ts`). Each detail region gets `containers.<hash>.json` with every container and `containers-featured.<hash>.json` with the notable ones and those a pin shows (`ContainersFile`).

### The chain

| Step | Where | What is read |
|---|---|---|
| Placed entity | The world's layers (the layer scan of Interiors) | `className`, `template`, `guid`, `transform`, and the entity's own `idTag` (its GUID is `sourceTag`, for a later save join), `minLootParamNumber`/`maxLootParamNumber`, `disableLooting`, `factOnContainerOpened`, `lockedByKey`, `keyItemName` |
| Template | The `.w2ent` | The root `CEntityTemplate`'s `entityObject` chunk (`minLootParamNumber`, `maxLootParamNumber`, `lockedByKey`, `keyItemName`) and each `CR4LootParam` chunk: `name`, `containers[]` (each `name`, optional `chance`), `usedContainersMin`/`Max`, `alwaysPresent` |
| Includes | The root's `includes`, and the entity's `lootEntityTemplate` or `lootOnNestDestroyed` | Its own parameters come first, then those of its includes and of the loot entity it spawns, recursively, that it has no parameter of the same name for (by table list when the name is empty). Most included parameters are already compiled in with `wasIncluded`; 9 names in Velen-Novigrad exist only in an include. Any other template the `.w2ent` imports gives no parameters (Referred templates, below) |
| Loot table | Loot definitions | By name; a name no file defines is reported (`container-loot-table`) and left out of the template |

#### Referred templates

A template's `imports` list every `.w2ent` it names, not only its `includes`. Since 2026-12-12 loot parameters come only from `includes` and from the two properties whose template the scripts spawn as the container: a clue stash's `lootEntityTemplate` (`monster_clues.ws`, `CreateEntity( lootEntityTemplate, … )`) and a nest's `lootOnNestDestroyed` (`monsterNestEntity.ws`). Before, every imported template's parameters were taken. Evidence, build 5.0.0.1145604, read 2026-12-11: 145 pairs of a template and a non-included template it imports gave parameters, by the property naming it:

- `W3ClueStash.lootEntityTemplate`, 109 pairs (89 templates gain parameters, as Fixed inventories found for their items): kept.
- `CMonsterNestEntity.lootOnNestDestroyed`, 14 (the nests' own pools, `Drowner Nest` and the like): kept.
- `CInventoryComponent.containerTemplate`, 10: dropped. The property names the bag an actor's inventory goes into when it dies or drops an item; of its 5,234 uses, 4,054 name `remains_human_inv.w2ent` and 1,017 `remains__monster_01.w2ent` (a crab's among them), and no script reads it. The 10 are treasure-hunt bodies whose bag is `__treasure__q2__nml.w2ent`: each states its own body-and-key parameter, and the bag added a second one of four treasure tables (`_treasure_q2` with its saddles, glyphs and swords, orens, alcohol, gwent money).
- `CEntityTemplate.appearances.includedTemplates`, 13: dropped. An appearance's template lends meshes, not parameters (`CEntityAppearance`, `engine/CEntityTemplate.ws`). In 11 the container already states a parameter of that name (the `q702` letters each name their own table where the shared appearance names `q702_victims_names`); of the other 2, `mq6005_pickaxe_container` already holds the pickaxe in its inventory, so the item counted twice, and `th701_wolf_portal_trigger`, a decoration, became a container holding the portal crystal its real container gives.

Placed effect: 9 bodies (sk31, sk103, sk38, de11, gr34, gr39, gr40, gr41, sb24) lose the treasure parameter, so 109 items no longer list those treasure-hunt pins among what may hold them; no item loses a place it is `found`. The pickaxe container keeps its one table, and the `mq6005_pickaxe` table, now drawn by no container, says a quest gives it. The portal trigger is no container any more (Toussaint 3,060 → 3,059). 12 templates change in all; the rule of includes alone would change 115 by also dropping the stashes' and nests' loot.

A template's `displayName` passes down only through `includes`, since 2026-12-12; before, it came from the first imported template with one, the remains bag and an appearance's template among them. A spawned loot entity gives no name: of the 124 pairs on build 5.0.0.1145604 (109 clue stashes' `lootEntityTemplate`, 15 nests' `lootOnNestDestroyed`), neither side's `displayName` has English text, so a clue stash's readable name does not live in its loot entity. Evidence, read 2026-12-11: the rule changes the name of 93 of the game's templates, each from an inherited dead ID (no English text: 162558 on 42, 415065 on 26, 415061 on 5, 13 others) to none. 36 took it from a spawned loot entity (keeping that source would change 57 instead). By the property naming the source, the ID came by `containerTemplate` on 36, a clue stash's `lootEntityTemplate` on 29, `appearances.includedTemplates` on 10, a nest's `lootOnNestDestroyed` on 8, a projectile's `spawnEntityTemplate` or `m_Projectile` on 6, and through an include that took one of these on 4. With all three rules the extract is byte-identical (container titles, `npc <ID>` tables and creature votes all need English text), so the rule fixes the source of the name without changing anything the page shows.

`minLootParamNumber` and `maxLootParamNumber` default to −1, every parameter (`gameplay/gameplayEntity.ws` lines 65–66). A placement's own numbers override its template's. Entities of a container-like class (`Container`, `Stash`, `Corpse` or `Beehive` in the name) without a loot parameter are counted as `no-loot-param`, such as clue stashes.

### Rules

- **Repeats (C2).** Containers visible from the start come first, then each group in layer path and chunk order, so a visible copy is kept before a hidden one. A container with the class and GUID of one before it is left out, and so is one with the template and quest-placed tables (Item catalogue, Quest-placed items) of one kept before it within 0.1 m (`REPEAT_METRES`). A container without quest-placed tables is also left out within 0.1 m of a filled one of its template, before or after it in that order. A hollow tree or beehive instead follows the Collectibles rule: less than 0.2 m from one of its kind (`REPEAT_DISTANCE`), so each such pin keeps exactly its own container. White Orchard's winter world repeats most of the summer world's containers (153 by GUID, 178 by template, 6 hives by the Collectibles rule).
- **Unknown tables.** A container all of whose tables are in no loot file is left out (`unknown-loot-name`); one with some known tables keeps those.
- **Kind.** A beehive or hollow tree by the rules of Collectibles; otherwise from the template's file name, then its folder: `corpse|remains|body|dead`, `barrel`, `chest|trunk`, `sack|bag`, `crate|box`, else `other`. `other` holds market bundles, cupboards, bookshelves, shelves and baskets.
- **Flags.** `quest-layer` for a layer under a `quest/` or `quests/` folder (C1: many are props of one quest phase; the extractor has no layer-activation model). `hidden-at-start` for a layer group hidden at start (Collectibles). `locked` from the placement's `lockedByKey`, else its template's; `key` the item that opens it. `looting-disabled` from `disableLooting`. `factOnOpen` from `factOnContainerOpened`.
- **Floor.** The floor by the indoor pins' rule (`locateOnPicture`, Indoor pins above), so a container, a herb, a pin and a quest marker at one spot share a floor.
- **Pins.** A hollow tree or beehive links the Collectibles pin of its type with its GUID as tag, so its loot attaches to that pin and no second pin is made. The extraction stops if such a pin links no container or several. A treasure pin (`BossAndTreasure`, `BanditCampfire`, `TreasureHuntMappin`, `Contraband`, `SpoilsOfWar`, `PlayerStash`, `PlayerStashDiscoverable`) owns the nearest container within 15 m in X and Y that is no hollow tree, beehive or monster nest (`PIN_OWNERSHIP_METRES`). `PlayerStashDiscoverable` is Blood and Wine's own stash pin on its one discoverable stash (`mq7024_player_stash`, a `W3Stash` of the `player_stash` template 0.00 m under its pin), a pin type apart from `PlayerStash`. A container whose layer path holds the pin tag's quest or place code (such as `gf200` in `gf200_mp_nml`) is preferred over a nearer one, where the research note used the code only to break ties: of the 241 owned pins that are not camp pins, 12 get another container than the nearest: seven times a witcher gear chest, four times the quest's own note, poster or corpse, once a treasure chest, each rather than a sack, crate, corpse or barrel beside it. A tie goes to the lower ID. The Bandit Camp pin (`BanditCampfire`, "A group of dangerous bandits has made camp here.") counts as a treasure pin because it stands on the camp's chest: on build `5.0.0.1145604`, 49 of its 53 pins have a container within 1 m, nearly all from treasure templates (`lw_campfire_chest_*`, `*__treasure__*`). Without it the map drew that chest a second time on top of the camp pin. A camp pin stands among the camp's clutter, so it ranks its candidates by treasure evidence before distance: a container holding a quest item or relic, a treasure hunt's, or one whose template is named for treasure (`__treasure__`, `lw_campfire_chest`, `militarycamp_bandits`, `*_cont`; `TREASURE_TEMPLATE`). That moves 5 of the 53 camp pins off a nearer junk container: `nml_mp_bm2` to the `militarycamp_bandits` chest instead of a sack at 0.8 m, `nml_mp_de2` to the `__treasure__` chest at 8.1 m instead of a junk sack at 2.6 m, `poi_gor_d_07_mp_b` to the note with the Knight armour schematics instead of a junk barrel 0.01 m nearer, and both `ep1_poi09` pins to the visible chest with its schematic instead of the hidden `_bugfix` copy at the same place. Other treasure pins keep the nearest: a stash pin would otherwise take a quest book beside the stash. A Monster Nest (`MonsterNest`) or Infested Vineyard (`InfestedVineyard`) pin owns the entity of class `CMonsterNestEntity` nearest to it within 1 m (`NEST_METRES`, `NEST_PIN_TYPES`) and no other container: a nest is a loot container itself (its tables are `<Name> Nest`, `Nest addon upgrade` and `Nest addon ingr`), kind `other`, and with the pin's ID in `pins` its loot attaches to the pin and no second pin is drawn. Measured on build `5.0.0.1145604`: the game has 48 nests, 43 under a `MonsterNest` pin and 5 under an `InfestedVineyard` pin, each within 0.007 m of its pin (the placement's centimetre rounding), and no other pin of any type is nearer than 5.7 m to a nest; the 4 `MonsterNest` pins with no nest (`q104_rat_nest1` and `q104_rat_nest2` in Velen, `sq703_scolopendros_nest_01` and `_02` in Toussaint, quest pins) have the nearest nest 513 to 981 m away. Any radius from 0.01 m up to 500 m picks the same 48 pairs; 1 m only leaves room for rounding. A nest pin never falls back to a neighbouring container: a sack or chest beside a nest pin is none of its business (7 ordinary containers lie within 3 m of a `MonsterNest` pin). A treasure pin never takes a nest either. A nest within 1 m of two nest pins belongs to both: each pin takes the nest nearest to it, and the nest lists both pins in `pins` and `PinnedByGame`, in order of feature ID; no nest of build `5.0.0.1145604` is shared this way. An Abandoned Site (`RescuingTown`) or Hanse Base (`Hideout`) pin marks a place rather than a chest, so it owns a container only by the camp rule's treasure evidence and never falls back to the nearest junk container (`SITE_PIN_TYPES`). On build `5.0.0.1145604`, 8 of the 37 site pins own a container, each one that had no owner before: `RescuingTown` `sk33_mp` (Skellige) and `ep1_poi07_mp` (Velen) a `__treasure__` chest, `nml_mp_de29` and `nml_mp_sb10` (Velen) a `militarycamp_bandits` bundle and crate, `poi_gor_c_03_mp` (Toussaint) a corpse with a quest item; `Hideout` `poi_bar_a_01_mp` and `poi_ved_a_01_mp` the base's note with a relic and `poi_gor_d_05_mp` its `_cont` (all Toussaint). The Person(s) in Distress pin (`BanditCamp`) is not a site pin: it marks people to rescue, not a place with loot.
- **Name.** A template's `displayName` is its entity object's, else that of the first of its `includes` that has one (Referred templates). Most are dead: string 162558 alone stands on most placements and is in no table. The atlas ships the ID as `nameStringId` only when the English table has it and its words name no other kind of container than the template's (`nameOf`): the English text, in lower case, matches the same kind words as whole words (Kind above, `kindWord`), and a name that comes out as a kind other than `other` must match the template's kind, a hollow tree's being `hollow-tree`. A template of kind `other` keeps its name whatever the words say: "Treasure Chest" on a casino casket is the game's name for it, and the kind toggles still filter by the template's kind. The game's loot window shows the name as it is (`GetDisplayName`), so this is the atlas's choice: on a pin drawn with the shared Container frame (every kind but a corpse, a hollow tree and a beehive) the title is the only cue to the kind, and the kind toggles filter by kind. On build `5.0.0.1145604` the rule leaves out "Treasure Chest" on 20 corpses, 2 sacks and every hollow tree, and names 219 containers: "Treasure Chest" on 194 chests and 7 other containers (the casino casket and six more), "Adventurer" on 9, "Stash" on 6, and one each "Jester", "Birchy the Alchemist" and "Ravens' Nest". The card's title is the name; a container without one keeps the atlas's word for its kind. A dead ID is not reported as an unresolved string, as for Gwent players.
- **Expansion.** `expansion` is that of the placement's layer (`expansionOf`, as for pins), left out for the base game. Toussaint's 2,902 containers are Blood and Wine; Velen-Novigrad has 957 Hearts of Stone and 4 Blood and Wine ones. The All containers layer hides them with the expansion rows.

### Notable

The game's own test for an important item is the tag `Quest` or quality 4 and above (Items, above). A container is notable when one of these holds, each kept with its evidence:

- **N1, `GuaranteedTreasure`:** it always holds a quest item or one of quality 4 or more (for what a quest puts in it, Item catalogue, Quest-placed items). "Always" means: the parameter is always present or the pick takes every parameter; the parameter takes every one of its tables; the table carries no chance below 100; and the entry's odds are `Guaranteed`. The entries are listed. Not for hollow trees and beehives. In a quest layer (C1), N1 holds when a guaranteed item has quality 4 or more and no `Quest` tag, or when N2 or N3 also holds: a quest prop whose only treasure is a quest item (letters, keys, `q308` sermons) is the journal's business, while Blood and Wine places its Grandmaster and Manticore schematic chests in `quests/minor_quests/th700_red_wolf/**` and `th701_archmaster_gear/**` as plain containers.
- **N2, `TreasureHunt`:** the class `W3treasureHuntContainer`, the game's class for diagram and treasure-hunt chests.
- **N3, `PinnedByGame`:** a treasure pin or a nest pin owns it; the pin's ID and distance are kept.

Badges on any container: `quest` when it always holds a quest item, `relic` when it always holds one of quality 4 or more.

The featured file holds the notable containers and those with a pin, with its own template, layer and floor lists, so the map can show them without loading the full file (C6). Its `total` is the full file's container count, so the filter panel shows the count before the full file loads. It is a file of its own rather than part of the features file because `Feature` is a pin with a symbol and a legend row; a container is not, and keeping the features file unchanged keeps the pin pipeline and its tests unchanged.

`container-floors.<hash>.json` projects indoor positions, floor IDs, container kinds and pin links. The region manifest lists its independently hashed path as `containerFloors`. The app no longer reads it: the floor dialog that listed those positions was removed on 2026-12-09, and its removal is a follow-up in the atlas plan.

### Randomness

The roll is native code (`CInventoryComponent.UpdateLoot()`, `components/inventoryComponent.ws` lines 1417 and 1420). The data supports exact statements only for a guaranteed entry and a uniform pool, so each entry's odds are a tagged union, and no percentage is computed (owner's ruling):

A table **draws every entry** when it rolls at least once per entry and carries no table chance below 100.

- **`Guaranteed`:** a chance of 100 or more in a table that draws every entry; or no chance (or −1) in a table that draws every entry and whose entries are all unstated or 100 or more. A unique weapon's table has one entry without a chance and one roll (`_unique_silversword_aerondight`, `_unique_steelsword_daystar`, `_unique_weapons_sword_harvall`), so it always gives its item.
- **`Pool`:** no chance (or −1) in a table whose every entry is unstated and that does not draw every entry, such as `_treasure gold_everywhere`, one roll over three currencies. The table's `rolls` draw from these: "N of these", which holds only because the whole table is a pool.
- **`Unstated`:** no chance (or −1) beside entries with stated chances, either in a table that does not draw every entry or in one that does but where a stated chance is below 100 (126 tables mix them; 29 of them, with 30 such entries, draw every entry). The rolls draw over all entries, so the interface shows "may contain" without a value.
- **`Stated { value }`:** any other chance, the game's number as written, never a percentage. The data contradicts the simple readings (shop tables roll 250 times over fewer than 20 entries; `poi_bar_a_11_loot` rolls 9 times over 9 entries of chance 1; only 59 of 522 tables of stated values add up to 100).

Level gates are kept per entry and table as `minLevel`/`maxLevel`. A bound of 0 or less is left out, and so is an upper bound of 100 or more: 100 is the player's highest level (`GetMaxLevel`, `gameplay/leveling/levelManager.ws` line 340, `MAX_PLAYER_LEVEL`), so neither limits. On build `5.0.0.1145604` an upper bound of 100 stands on 821 tables and 1,182 entries; without this rule each of them would show "through level 100". The gates have no New Game+ variant (owner's ruling). Item level and stats scale with the player when a container is opened (`container.ws` lines 337–355); that changes stats, not which item drops. Corpses of killed enemies (`W3ActorRemains`, `def_loot_monsters.xml`) are spawned at run time and are out of scope (C7); placed corpse props are containers.

### Counts

Build 5.0.0.1145604, every region a detail region (`containers` rows of the coverage report):

| Region | Containers | Chest, barrel, sack, crate, corpse, other | Hollow trees, beehives | Notable (N1, N2, N3) | Badges quest, relic | With a pin | Inside | Skipped |
|---|---|---|---|---|---|---|---|---|
| Velen and Novigrad | 10,104 | 1,316; 1,223; 1,821; 2,560; 598; 2,244 | 217; 125 | 208 (110, 34, 142) | 149; 73 | 480 | 4,463 | no loot 200, GUID 1, place 375, unknown 18 |
| Skellige | 3,528 | 526; 534; 551; 948; 256; 566 | 127; 20 | 178 (61, 29, 138) | 65; 41 | 285 | 1,519 | no loot 48, GUID 5, place 16 + 1 tree, unknown 14 |
| Toussaint | 2,902 | 369; 372; 281; 454; 197; 1,187 | 0; 42 | 85 (42, 0, 59) | 61; 22 | 101 | 1,532 | no loot 189, GUID 17, place 3, unknown 3 |
| White Orchard | 904 | 116; 74; 203; 145; 119; 168 | 25; 54 | 25 (9, 0, 20) | 19; 4 | 99 | 180 | no loot 10, GUID 153, place 178 + 6 hives |
| Kaer Morhen | 400 | 83; 109; 29; 88; 15; 76 | 0; 0 | 19 (12, 11, 9) | 11; 11 | 9 | 266 | no loot 24 |
| Vizima | 90 | 21; 0; 10; 11; 0; 48 | 0; 0 | 0 | 0; 0 | 0 | 90 | no loot 2 |
| Isle of Mists | 69 | 37; 0; 1; 10; 5; 6 | 10; 0 | 0 | 0; 0 | 10 | 15 | |
| The Spiral | 68 | 1; 9; 12; 10; 0; 30 | 6; 0 | 0 | 0; 0 | 6 | 35 | place 1 |
| Total | 18,065 | | 385; 241 | 515 | | 990 | | |

In Velen-Novigrad every hollow tree pin (215) and beehive pin (123) links its container; the two more of each are in layer groups hidden at start, which Collectibles skips and this file keeps with the flag. 117 treasure pins own 115 containers (39 `TreasureHuntMappin`, 33 `BossAndTreasure`, 33 `BanditCampfire`, 4 `Contraband`, 3 `SpoilsOfWar`, 3 `RescuingTown`, 2 `PlayerStash`): the camp pins `ep1_poi09_mp` and `ep1_poi09_mp_bugfix` share one chest, and so do `ep1_poi23_mp` and `ep1_poi23_mp_bugfix`. The research note's 235 notable counted every N1 in quest layers, mostly quest props whose only treasure is a quest item; the rule above keeps those out and the relics in. The 48 nests (Velen-Novigrad 27, Toussaint 13, Skellige 5, White Orchard 3) are notable by N3 alone and, with the one discoverable stash, add 49 pinned containers; before this rule the game's 48 nests were hidden `other` containers that no pin or card showed.

| File, Velen-Novigrad | Raw | Gzip |
|---|---|---|
| `containers.<hash>.json` | 3.46 MB | 773 KB |
| `containers-featured.<hash>.json` | 304 KB | 55 KB |

### Exploration pins and their containers

For each exploration pin type of build 5.0.0.1145604, every region, the nearest container in X and Y, any class. "Own loot" is a container of a dedicated class or template that stands at the pin; the rest is clutter that happens to lie near.

| Pin type | Pins | Container within 1 m; within 3 m | Own loot | Ruling |
|---|---|---|---|---|
| `MonsterNest` | 47 | 43; 43 | 43: `CMonsterNestEntity` within 0.007 m | Owns its nest (Rules, Pins) |
| `InfestedVineyard` | 5 | 5; 5 | 5: `CMonsterNestEntity` within 0.007 m (`monster_nest_kikimora` 2, `archespore`, `endriaga`, `scolopendromorph`) | Owns its nest |
| `PlayerStashDiscoverable` | 1 | 1; 1 | 1: `W3Stash`, `player_stash`, 0.00 m | Treasure pin |
| `PlaceOfPower` | 30 | 2; 4 | 0 | No loot of their own: the 2 within 1 m are a `__treasure__q1` chest 0.36 m from `nml_pop_ignii` and a hidden stash 0.31 m from `lw_aard_prologue_02` |
| `DungeonCrawl` | 15 | 0; 2 | 0 | No loot of their own (a very rare ingredient chest 2.63 m off `sk25_mp`, a lantern loot 2.38 m off `nml_mp_gr38`) |
| `BanditCamp` (Person(s) in Distress) | 13 | 0; 3 | 0 | No loot of their own: a corpse, two notes and a market bundle, 1.7 to 2.8 m off |
| `Plegmund` | 5 | 0; 0 | 0 | No loot of their own |
| `KnightErrant` | 3 | 0; 0 | 0 | No loot of their own |
| `WineContract` | 5 | 0; 0 | 0 | No loot of their own |
| `SignalingStake` | 2 | 0; 1 | 0 | No loot of their own (a roast chicken 1.66 m and a crate 2.70 m off `poi_bar_a_01_signal_stake`) |

`ContrabandShip`, `NotDiscoveredPOI` and `MonsterHunt` have no pins in any region. The treasure and site pin types are in Rules, Pins. A `PlaceOfPower` pin could take the chest 0.36 m off `nml_pop_ignii`, but 1 pin of 30 is a coincidence of two placements, not a rule, and a pin that owns a chest only where one happens to stand would show items on one power place of 30.

### Opened facts

Owner, 2026-12-14: "ive been here, why doesn't it mark as visited?", on the chest of the Lynx hideout in Velen (`mq1058_lynx_chest`, "Take What You Want"), which a quest fills with Teigr, the Letter to Gaetan and 250 crowns. The owner's save holds both items, yet the card said "Not found yet".

- **The miss.** The save's opened-container list (Save files, Blocks the atlas reads) does not hold the chest: its IdTag (`sourceTag`) occurs nowhere in the bytes of any of the owner's 14 saves of versions 66 and 68, which all postdate the opening. Why the list leaves out some opened containers was not found; the class's `isDynamic` flag is false on them, as on those it lists.
- **The fact.** `W3Container.OnInteraction` (`game/gameplay/containers/container.ws`) calls `FactsAdd( factOnContainerOpened, 1, -1 )` when the player opens or unlocks a container whose `factOnContainerOpened` is set and the fact does not exist yet. The chest's fact, `mq1058_lynx_stash_opened`, is in the newest save's facts (Save files, Facts) with one entry.
- **Rule.** A container's `openedFact` must match its nonempty `factOnOpen`. The extractor excludes the placeholder `None` and any `factID` of a `CQuestFactsDBChangingBlock` in a `.w2quest` or `.w2phase`. It also excludes names quoted in single or double quotes in `.ws` files under `content/content0/scripts`. The scanner skips comments, joins literal strings linked by `+` and checks direct `FactsAdd` calls for names built at runtime. For example, `FactsAdd("quest_" + id + "_looted", 1, -1)` rules out every name with that prefix and suffix.
- **Join.** The save counts a container found when its `openedFact` is among the save's facts, unless another container in any region carries the same `factOnOpen`. Its IdTag, pin and fact all credit the same progress key. Where the fact is the only evidence, a missing or unreadable table leaves the manual mark in effect. A readable empty table gives the save control of that mark.
- **Why a set fact counts as opened.** In the owner's newest save, of the 465 containers with a `factOnContainerOpened` (457 distinct facts), 106 are in the opened list and have their fact set, none is in the list without its fact, 354 have neither, and 5 have only their fact.
- **The other writers** (build 5.0.0.1145604). 2 of the 457 facts are set by quest blocks (`th1005_fdb_armor_set_found`, `lw_prologue_temerian_treasure_opened_mill`) and 1 is quoted in scripts: `None`, a placeholder value on a Toussaint corpse of `q704` that behaviour-tree scripts also write (`btTaskKill.ws` and others), so the owner's save holds it with no visit to Toussaint. A scan of all 7,263 quest and scene files found no other block that writes one of these facts. 4 facts stand on several containers: `sk66_cont_open_3` (4), `q602_secret_crypt_looted` (4), `poi_ved_a_08_looted` (2), `nml_mp_cp31_cont2` (2).

| Measure, build 5.0.0.1145604 and the owner's saves of 2026-12-14 | Count |
|---|---|
| Containers with `factOnOpen`; with `openedFact` | 465; 462 (the 3 left out: the 2 quest-set facts and `None`) |
| Facts the save join can use (an `openedFact` no other container shares) | 450 |
| Containers the newest save shows found that the opened list misses | 1, the Lynx chest. Of the 5 with only their fact set, 2 are found through their pins already (`nml_mp_cp14_cont`, the Hangman's Alley spoils of war, and `hidden_treasury_opened`, White Orchard's Temerian treasure), `nml_mp_cp31_cont2` is shared and `None` is a script's |
| The same over all 15 saves of versions 66 and 68 | 1, the same chest |
| Quest-placed containers (Quest-placed items) the visited regions hold; found in the newest save before; after | 10; 4 (`q303_margraves_bookshelf_02`, `th1010_container_fix`, `q302_igor_stash`, `mq1060_reward_chest`); 5. The other 5 have no IdTag in the list and no fact of their own, so the save gives no evidence for them |
| Cost, gzip at level 9 | every region's full containers file together +3.1 KB, featured files +1.3 KB |

These measurements predate the check for concatenated names, which was tested on fixtures only. The scan cannot rule out writes by scene events, native code or names computed without a literal prefix or suffix in a direct call. It does not follow variables through other functions.

### What was not verified

Whether a quest-layer or hidden container exists in a given playthrough; the meaning of a stated chance; whether a parameter marked `alwaysPresent` is exempt from the pick (assumed); the per-area caps of `def_loot_manager.xml`, which are not applied; whether the native loot-chance scale follows difficulty (no script reads `GetDifficultyMode` in the container code).

## Herbs

A herb is a placed entity of class `W3Herb` (`gameplay/containers/herb.ws`) whose template under `gameplay/containers/herbs/` has one loot parameter naming one table, `_herb__<Herb>` in `gameplay/items/def_loot_herbs.xml` (Toussaint adds `dlc/bob/data/gameplay/items/def_loot_herbs.xml`). Each table has one roll and one entry of chance 100 and quantity 1, so the herb is fully determined; only the player's `bonus_herb_chance` adds more (`refillableContainer.ws` lines 69–73). The game names a herb by its first item (`W3Herb.GetStaticMapPinTag`, `herb.ws` lines 12–37), and so does the atlas: a herb's kind is the first item of the first table its template names.

Each detail region gets `herbs.<hash>.json` (`HerbsFile`, `tools/extract/herbs.ts`):

- **Kinds:** each item with its name, its tables, its templates and its row count, sorted by item. Three `jug_large_*` templates give an existing herb and join its kind.
- **Points:** `x`, `y` and `z` columns in metres rounded to the centimetre, grouped by kind in kind order, sorted by x, y and z within a kind. A herb's ID is its place, `<region>/W3Herb/<item>/<x>/<y>/<z>` (those metres, such as `-434.36`), not its GUID: the GUID column was 631 KB of the 1.04 MB Velen file.
- **Inside:** pairs of row and floor index, by the floor rule of Container loot.
- **Left out:** a herb in a layer group hidden at start (as Collectibles does), one whose table no file defines (`herb-loot-table`) or is empty, one with the GUID of one before it, and one of the same kind within 0.1 m of one kept before it (`HERB_REPEAT_METRES`).
- **Tags:** `tags` holds the entity's `idTag` GUID of each row, in the text form of a container's `sourceTag` (`""` when the herb stores none), and `alsoTags` holds pairs of row and IdTag for each herb left out as a repeat of that row's herb (the last rule above). A herb left out for a hidden layer group, an unknown table, an empty table or a repeated GUID adds nothing. A save lists a herb it opened by this IdTag in `ContainerManagerSaveInfo` (layout in `docs/superpowers/plans/2026-12-10-save-sync.md`, section 1), so the join is `tags` and `alsoTags` against the save's opened containers. Both fields are absent in extracts before 2026-12-11.

Build 5.0.0.1145604 (`herbs` rows of the coverage report):

| Region | Herbs | Kinds | Inside | Skipped | Raw | Gzip |
|---|---|---|---|---|---|---|
| Velen and Novigrad | 16,606 | 31 | 685 | hidden 46, no position 3, repeats 109 | 367 KB | 147 KB |
| Skellige | 8,891 | 30 | 249 | hidden 4, repeats 7 | 196 KB | 79 KB |
| Toussaint | 5,971 | 31 | 462 | hidden 57, repeats 8 | 155 KB | 60 KB |
| White Orchard | 1,321 | 24 | 8 | hidden 14 | 29 KB | 12 KB |
| Kaer Morhen | 1,058 | 30 | 42 | hidden 26, repeats 13 | 29 KB | 11 KB |
| Isle of Mists | 173 | 16 | 8 | | 6 KB | 2 KB |
| Vizima | 5 | 2 | 5 | | 0.6 KB | 0.4 KB |
| The Spiral | 0 | 0 | 0 | | 0.1 KB | 0.1 KB |
| Total | 34,025 | | | | | |

**Tags measured** on build 5.0.0.1145604 (extract of 2026-12-10, newest save of one playthrough, counts only):

- The game places 34,309 `W3Herb` entities. Every one stores an `idTag`, and all 34,309 GUIDs differ. They split into 34,025 kept herbs (`tags`, one per row, no blank), 137 repeats of a kept herb's place (`alsoTags`: Velen and Novigrad 109, Kaer Morhen 13, Toussaint 8, Skellige 7) and 147 herbs in layer groups hidden at start.
- That save lists 2,204 opened containers. 1,701 match an atlas container by `sourceTag`, and 503 match none. Of those 503, 445 (88.5%) are herb tags: 444 in `tags` and 1 only in `alsoTags`. 15 are herbs of layer groups hidden at start, which the atlas leaves out, so no feature carries them. 43 are not herbs (research lane bi's split of them: 11 `W3AnimatedContainer`s the extract drops, and 32 more that include the 19 dynamic tags).
- So a herb marks its `feature:` key through `tags` and `alsoTags`, and a save's opened herb in a hidden layer group counts as unmatched.

The most common in Velen-Novigrad are White myrtle (1,527), Celandine (1,460) and Han (1,332); the rarest Mistletoe (6), Bryonia (63) and Longrube (75). Fourleaf clover grows only in Toussaint (49). Not verified: whether a cluster of foliage herbs (`CSwitchableFoliageComponent`) is one entity per plant.

### Reproduce

```sh
node tools/extract/cli.ts --game-root "<game root>" --out <folder> --detail-regions island-of-mist,kaer-morhen,skellige,spiral,toussaint,velen-novigrad,vizima,white-orchard
node tools/review/loot-counts.ts --out <folder>
```

The second command prints the loot, herb and container counts and file sizes of the tables above from the extraction in `<folder>`. The Velen-Novigrad counts are also asserted by `tests/extraction/real-game.test.ts` with `ATLAS_GAME_ROOT` set. The extraction adds about 2.5 s to a Velen-Novigrad run (22.6 s to 24.4 s, median of three).

## Bestiary

The game's bestiary, written once for the whole atlas to `data/bestiary.<hash>.json` (`BestiaryFile`) since 2026-12-11, with its pictures under `data/bestiary/` and each locale's descriptions in `data/strings/bestiary-<locale>.<hash>.json`. Read from build `5.0.0.1145604` (`tools/extract/bestiary.ts`, `bestiary-rule.ts`, `bestiary-art.ts`, `monster-templates.ts`). The measurements behind the rulings are in `docs/superpowers/plans/2026-12-11-monsters.md`, section 2.

### Journals

- **Which files.** Every `.journal` under a `journal/bestiary/` folder: the base game's, `dlc/bob/`, `dlc/ep1/` and `dlc/dlc3/`. The root entry's class says what it is: `CJournalCreature` (an entry), `CJournalCreatureGroup` (a family), `CJournalCreatureVirtualGroup` (an add-on's link to a base family; `linkedObjectPath` names the base family's journal with backslashes).
- **An entry** keeps its `guid` (the entry's `BestiaryId`, the form a save's journal stores), `uniqueScriptIdentifier` (its `tag`), `name`, `image`, `entityTemplate`, `itemsUsedAgainstCreature` (its weaknesses, trimmed, in the stored order) and its paragraphs: the `CJournalCreatureDescriptionEntry` children of its `CJournalCreatureDescriptionGroup`, sorted by `index` (not stored when 0), each with its own `guid`.
- **Family.** `linkedParentGuid`, else `parentGuid` (the menu groups by `GetLinkedParentGUID()`, `glossaryBestiaryMenu.ws`); a parent that is a virtual group resolves through its `linkedObjectPath`. An entry whose parent no journal holds has no family and is not shipped (the `bestiary-entries` row's "no family"). Nor is an entry whose stored name is a string no English table holds ("name without text", `shipsCreature`): on build `5.0.0.1145604` one, `dlc/bob/journal/bestiary/bigbadwolf.journal` ("q704: The Big Bad Wolf", string 1207038), cut content. Nothing unlocks it: the kill rule's `mon_q704_ft_wilk` branch and the debug function's `BestiaryQCBigBadWolf` both name `q704bigbadwolfasbeast.journal`, and nothing spawns its own template `bigbadwolf.w2ent`. Shipped, it was an unnamed duplicate of "The Big Bad Wolf" with the same icon and no spawns. Two journals of one family tag (the base game's and `dlc3`'s `Ogrowate`) are one family, the first in path order naming it. Only families that hold a shipped entry are written, sorted by the group journal's stored `order` (the journal editor's sibling key: `Constructs` 2147483647, `MonsterType2` 3221225470, up to `Ogrowate` 4294959102). The menu script hands the Flash movie its entries in activation order and the movie groups them (`glossaryBestiaryMenu.ws`, `PopulateData`), so the scripts state no family order of their own; whether the menu shows this order was not compared in the game.
- **Weaknesses.** A name that is a sign (`Aard`, `Axii`, `Igni`, `Quen`, `Yrden`) is a `Sign`, labelled by the localisation key of its name as the menu does (`TryGetSignData`); the table stores keys in lower case and `GetLocStringByKeyExt` ignores case. Any other name is an `Item` when the loot definitions define it, else a `bestiary-weakness` row of the unresolved list (`Chain Proto`, named by 3 entries, is in no item file).
- **Contracts.** A quest journal's `huntingQuestPath` and any objective's `monsterShortcut` are a `CJournalPath` chain (`guid`, `child`); the innermost `guid` is the entry. The quest's journal `guid` is the `QuestId`, its `title` the file's `quests` title. If the English title is missing or blank, the extractor omits the link and records one `bestiary-quest` row per affected bestiary entry. Repeated paths from the same quest to the same entry count once. On build `5.0.0.1145604` these are the two debug journals `gameplay/journal/quests/biddebugquest.journal` and `biddebugquest2.journal`. They hunt Katakans and Werewolves under title strings 362517 and 390062, which no table holds. Before 2026-12-11 they showed as unnamed quests under those entries' contracts.
- **Text.** Entry and family names and the sign labels go to the strings file; the paragraphs only to the locale's bestiary strings file, loaded when a card or view opens them. A paragraph whose string has no English text, or a blank one, is left out and is a `bestiary-paragraph` row of the unresolved list (one on this build). An entry with a stored name ID whose English text is missing or blank is excluded before joining templates or exporting art. A journal that stores no name ID keeps its script tag and gets a `bestiary-name` row.

### The kill rule and the templates

- **The rule.** `AddBestiaryKnowledgeEP2` and then `AddBestiaryKnowledge` in `content/content0/scripts/game/npc/npc.ws`, read from the installed scripts: each `if … else` branch's condition over `GetSfxTag() == / != '…'`, `HasAbility('…')` (a second argument ignored), `HasTag('…')`, `!`, `&&`, `||` and parentheses, and the alias its `activateBaseBestiaryEntryWithAlias` or `activateJournalBestiaryEntryWithAlias` call names. A branch that first loads another alias and checks `GetEntryStatus(…) == JS_Inactive` keeps that alias as `whileInactive`. `HasAbility('NoJournalEntry')` stops the chain, the tag `NoBestiaryEntry` skips it (`OnDeath`). The parse stops the extract naming the file when the branches it parsed are fewer than the activation calls the functions hold, or when an alias is in no resource list.
- **Aliases.** `<res alias path>` of every `gameplay/globals/resources/*.xml`, the add-ons' copies included; the first file in path order wins an alias two define.
- **A template's inputs.** One parse of the `.w2ent`: the entity object's class, `tags`, `level` and `levelFakeAddon`; the union of every `CCharacterStatsParam.abilities` (an included template's are compiled in, marked `wasIncluded`); the first `CAnimGlobalParam.sfxTag`. Only `CNewNPC` and the script classes that extend it (`class … extends …` over all loose scripts) run `OnDeath`, so only their templates join.
- **The join.** An entry whose own `entityTemplate` is the template wins; else the first rule whose condition holds gives the alias, the alias the journal, the journal the entry. Where both give one and they differ, the template's own entry wins and the template is a `monster-template` row of the unresolved list. Every `.w2ent` whose names hold `CCharacterStatsParam` is read; the pass takes about 6 s.
- **What a cloak turns into** (since 2026-12-12). A template with no entry of its own or by the rule, without `NoJournalEntry` or `NoBestiaryEntry`, joins the entry of the monster it spawns on death. The disguised bruxae and alps are humans (`MC_Human`), which the rule skips (`!IsHuman()` in `OnDeath`), and their AI tree `dlc/bob/data/gameplay/trees/death_bruxa_spawn.w2behtree` replaces them: a `CBTTaskBruxaSpawnDef` behind a `CBTTaskHasAbilityDef` gate (`SpawnBruxa` gives resource `bruxa`, `SpawnAlpor` gives `alp`). The template's `CAINpcBruxaDeathParams.spawnEntityOnDeathName` replaces that resource when it is not empty (`OnSpawn` in `btTaskBruxaSpawn.ws`), and the alias resolves through the resource lists, as the rule's do (`bruxa_cloaked_mid.w2ent` names `bruxa_mid`). `CreateEntity` gives the spawned monster its own level and attitude, the cloak's tags (`inheritTagsFromOwner`) and the cloak's guard area (`DeriveGuardArea`), so the join takes the spawned template's entry, level, traits and loot (`body`) and the cloak's spawn tags. A body counts once among its entry's templates; the cloak's spawns count as the body's.
- **A quest copy** (since 2026-12-12). Else a template whose root `includes`, depth first and transitively, hold an entry's own `entityTemplate` joins that entry at its own level (`mq1006_harassing_monster.w2ent` includes `nekker_lvl1.w2ent`, the Nekkers' own template; `witch_whispess.w2ent` includes `_quest__witch_1.w2ent`). An included template that only the rule joins gives no link: the rule names its exceptions by ability or tag, and the copies that include such a base are among them (`mq7017_ghost.w2ent` includes `mon_panther_ghost`'s base; `q107_monster_anna`, `mq7023_magic_panther` and `q704_ft_gold_panther` likewise).
- **What still joins no entry**, of the 1,425 animal and 13,536 human placements aside (lane M-unmatched, 2026-12-12, every region's encounter and community drafts): the Wild Hunt's warriors, Imlerith, Eredin and `canaris.w2ent` (category 13, `MC_Magicals`; the rule names only the hounds' `sfx_wildhunt_minion`); the djinn, `sq205`'s succubus, Regis as a vampire, `q604`'s ethereal and caretaker memory, the crones and the fugas, `q107`'s Anna and the panthers above (no entry's template and no rule branch reaches them); `NoJournalEntry` templates (`q604` spider, `q605` shadows, `q701` giant); horses, boss-bar dummies and Philippa's owl, which store no `CMonsterParam`. `witch_brewess` and `witch_weavess` include `_quest__witch_2` and `_3`, which no journal names and no rule activates.
- **Drops.** Each joined template's loot tables through `createTemplateLootReader` (Container loot, The chain); an entry's `drops` are the union over its templates, kept when the loot file holds the table. `uncertainDrops` are those of them that some joined template does not always drop: it names no such table, or names it only by chance (`certainTables`, the rule a container's "always" uses: a parameter always present or taken with all, every table of it taken, no chance below 100). The card shows nothing of such a table under "Always", and its rolls start at 0. Each `Creature` giver gains `bestiary`, the shipped entries whose templates name its table (Loot givers); a `ManyCreatures` table (`_monster_add__…`) stays without. A spawn's entry carries its own `drops` and `uncertainDrops`, using the same rule over the templates that spawn places. An empty `drops` list means none of those templates gives a shipped table. Only older files without `drops` fall back to the entry's tables and their uncertainty. The Wyverns entry joins `q502_forktail.w2ent` (table `_monster__Forktail`) while the Hindhold miniboss places `wyvern_lvl2a.w2ent` (table `_monster__Wyvern`) only.

### Level

The level the game shows (`GetExperienceDifferenceLevelName`: `GetLevel() + levelFakeAddon`) comes from `npc.ws`:

- `GetLevel()` is the `level` attribute: the sum of the `<level type="add" min>` of the NPC's abilities, each with the sub-abilities it lists with `is_ability="true"` (`gameplay/abilities/*.xml` and the add-ons' copies; `gameplay/abilities_plus/` is left out). Call it A. Nearly every monster has A = 1 (`monster_base_abl.xml`).
- `AddLevelBonuses` (lines 1243–1450) adds `MonsterLevelBonus` (or its armoured, group or `EnemyLevelBonus` twin), each adding level 1, `npcLevel − 1` times, where `npcLevel` starts as the template's `level` (L, default 1). It adds none when the NPC has `NPCDoNotGainBoost`, `animal_rat_base` or `mon_djinn`, or is an animal, and none when L + A ≤ 2 for an NPC that is not a guard, unless upscaling is on and it is an enemy or quest NPC.
- So the **base level** is `A + max(0, L − 1) + levelFakeAddon`, and A + 0 + `levelFakeAddon` when skipped (`baseLevel` in `tools/extract/bestiary-rule.ts`). For A = 1 it is the template's level itself, not one more. An animal is `IsAnimal()`: the template's `CMonsterParam` stores `monsterCategory` 14, `MC_Animal` in `EMonsterCategory` (`game/types.ws`); 2 joined templates on build `5.0.0.1145604`, both already skipped for L + A ≤ 2. A guard is `npcGroupType` `ENGT_Guard`, on the entity or in an AI tree's `CAINPCGroupTypeRedefinition`; no joined template is one (6 hold a redefinition: 3 store `ENGT_Commoner`, 3 store no value). The atlas models upscaling off, so the low-level skip always applies to a non-guard.
- The Bestiary browser reads the optional `BestiaryEntry.levels` range, the smallest and largest levels of the entry's encounter spawns (since 2026-12-11; before, the base levels of every joined template). Each level is the spawn's level without the shown `levelFakeAddon`, rounded and clamped at zero, so the Wraiths read 5–47 where the joined templates gave 0–150. An entry with no encounter spawn takes its community spawns' levels (the contract bosses, such as Jenny o' the Woods at 10), and an entry with neither the known base levels of its templates. The range is absent when no level is known.
- **Enemy upscaling.** When it is on, an NPC (not while playing Ciri, not in the fist-fight minigame) with `L + levelFakeAddon < P`, P the player's level, gets `npcLevel = P − A + 1 − levelFakeAddon` when A ≠ L, else `P − levelFakeAddon` (lines 1296–1308). The shown level `A + npcLevel − 1 + levelFakeAddon` is then P, or `P + A − 1` when A = L. For the common A = 1 that is **`max(base, P)`** in every case, so the page can compute the upscaled level from the base level and the save's player level alone; for the few templates with A ≠ 1 it is exact once P exceeds `L + levelFakeAddon`. A boss (an ability tagged `Boss`) also gains `BOSS_NGP_BONUS` abilities. New Game+ adds its own levels (`GetNewGamePlusLevel`), not covered here.
- **The newer balancing** (`ShouldApplyLevelBalancing`, `CalculateLevelBalancing` and `AddLevelBonusesBalancing`, lines 1452–1501 onwards) applies when the setting `LevelBalancing` is on: the same raise, but only below `P − levelDelta`, and then lowered by `levelDelta` and the setting `LevelBalancingModifier` (0 to 10). `levelDelta` is the template's `levelTrailing`, else the abilities' `levelTrailing` attribute.
- **Where the setting lives.** `EnemyUpscaling`, `LevelBalancing` and `LevelBalancingModifier` are in-game options of the `Gameplay` group (`bin/config/r4game/user_config_matrix/pc/gameplay.xml`), which `player.ws` reads at spawn (`SetEnemyUpscaling`, line 256). The game keeps changed options in the user settings files (`Documents/The Witcher 3/user.settings` and `dx12user.settings`, section `[Gameplay]`), not in the save; the save holds only the player's level. On the inspected machine neither file holds the three keys, so the game's defaults apply; the matrix file states no default. So the atlas ships the base level, and with a save the card shows both the base and the upscaled level, max(base, P) from the save's player level, since it cannot tell whether upscaling is on (docs/ui.md 6.28).
- **Levels set outside the template.** `npc.ws` `SetLevel(n)` replaces `npcLevel` before the bonuses, so the shown level is the base level with L = n. Three callers are data (lane M1, 2026-12-11, build `5.0.0.1145604`):
  - A creature entry's `ISpawnSetNPCLevelInitializer` (L = `level`) or `ISpawnAddNPCLevelInitializer` (L + `level`, `encounterInitializers.ws`), the last when an entry lists several. 2 encounter layers hold them: `mq7001_margot_destination_encounters.w2l` (ghoul and wight, 15) and `mq7004_rock_encounters.w2l` (grave hag, 2). No community holds one. A spawn's creature takes the change of its entries, none when they disagree (`levelWith` of the join).
  - A quest's `SetNPCLevel(npcTag, level)` on a template carrying the tag: that level, over an initializer, since the quest runs after the spawn. 2 calls in quest phases (`rosa` 10, `lugos` 31), neither a bestiary creature. Two different levels for one tag read as run time.
  - A quest's `UpscaleNPCLevel(npcTag, levelFromPlayer)`: the player's level plus some, unknown before it runs, so the spawn has no level. 1 phase, `mq1060_03_confrontation.w2phase`, on `mq1060_evil_spirit` (the "Red Plague" of Devil's Pit). The engine's test quest under `engine/` is left out.
  - Not data: a summon takes its summoner's level (`btTaskSummonCreaturesWithLevel.ws`), and a debug spawn (`temp.ws`).
- **Not hostile to the player** (owner's ruling, 2026-12-11). A monster that starts `Friendly` or `Neutral` toward the player and that no quest makes hostile stores no level, as the game shows none.
  - The start: the template's attitude group, the first `CAIProfile` that stores an `attitudeGroup` (its own before an included one's). `attitudes.xml` states pairs either way round; the attitude is the first pair between the group or a parent group, nearest first, and `player` or the player's parent group `humans` (`ParentGroup`; the inferred search order of the engine's lookup). So `monsters`, which has no pair with `player`, is hostile through `monsters`–`humans`, and `neutral_to_player` is friendly through its pair with `humans`. The add-ons' `attitudes.xml` (`dlc/ep1`, `dlc/bob`, `dlc/dlc3`) are read after the base game's, so their pairs win. A group with no such pair keeps its level.
  - A quest makes it hostile (`quest_attitude.ws`, script blocks of the quest phases and quests, the engine's test quests left out): `SetGroupAttitudeQuest` with `player` and `AIA_Hostile` on its group or a parent group; `AssignNPCGroupAttitudeQuest`, or `AssignNPCTemporaryGroupAttitudeQuest` unless `value` is false, moving a tag into a group that is hostile as above or made so; `SetAttitudeTowardsNPC` toward `PLAYER` with `AIA_Hostile` (all 5 calls on this build name `regis`). The tag is the template's or the spawn's: an encounter creature definition's `tags` or a community entity's `entitySpawnTags` (`mh208_forktail`), passed to the join with the spawn's level initializer. A quest's later move back is not read: once hostile, the monster keeps its level.
  - A spawn's `CSpawnTreeInitializerAttitude` replaces the template's group at spawn: on an encounter's creature entry or its party entry, on a community entity, or on a community story phase (`CSStoryPhaseEntry.initializers`; the q206 berserkers' fight phases give `q206_berserkers`, hostile, while their main-hall phase gives none). Each occurrence or phase counts: the monster has no level only when it is peaceful in all of them. When several creatures share one entry at a spawn, peaceful creatures count toward its spawn limit. Only combatants contribute to its level range. An unknown combat level leaves the range unknown. 239 files hold such initializers.
  - On build `5.0.0.1145604`, 52 spawn entries lose their level (32 community, 20 encounter): Borys, village and camp dogs (16 encounter entries), the hunters' and story dogs (`mq0001`, `mq1001`, `q308` Goibur's, `sq205`), the `mq7017` nightmare and menagerie wolf, Toussaint's palace panthers, the `q210` lab door golem, the `q503` and `q604` scene drowners, the `q604` Iris from the painting, the `q704` honey bear and the vampires taunting before the `q704` fleders-against-garkains fight, the `hr100` flyby wyvern and the `th1003` wraiths (a scripted run and death, never fought). Every contract monster and story boss keeps its level: their quests move them into a hostile group by the tag their spawn gives (`mh208_forktail` into `monsters`, `mh103_nightwraith` into `AG_nightwraith`) or set their group hostile (`q702_wight`), and the q206 berserkers' fight phases give a hostile group.
- **Low levels.** 82 of 2,098 spawn entries had a level of 2 or less before these rules (43 encounter, 39 community, on 10 entries), 83 after (44 and 39, on 11 entries): the grave hag of `mq7004` joins them at 2, the initializer's. Most are dogs (46, at 1 or 2) and White Orchard's ghouls at 2 (15). The rules change 3 spawn entries: the `mq7001` wight 28 → 15, the `mq7004` grave hag 28 → 2, and the Red Plague 10 → none. With the attitude rule, 53 spawn entries are at 2 or less (30 encounter, 23 community, on 6 entries) and 53 have no level (20 encounter, 33 community), the Red Plague's among them. The level of 1 on Borys the troll (`quests/secondary_npcs/borys_the_troll.w2ent`, community `borys_the_troll.w2comm`) is his own: the template stores no `level`, so the script's default of 1 applies, and his abilities give A = 1; no initializer, quest call or community setting changes it. The game shows no level for an NPC that is not hostile to the player (`GetExperienceDifferenceLevelName`); Borys is `Friendly` (group `borys_the_troll`), so he now has none (Not hostile to the player, above). `isInvulnerable` is not used to drop a level: it changes at run time, and 13 joined templates store it, among them the `mh101` contract's cockatrice, which is fought.

### Traits

Since 2026-12-11 each live template gives its spawns and its entry the facts the game itself uses in a fight (`tools/extract/abilities.ts`, `monster-traits.ts`; the audit behind them is lane M-traits, build `5.0.0.1145604`). Health and damage numbers, experience, armour and attitude are not shipped.

- **Abilities.** One reader of `gameplay/abilities/*.xml` and the add-ons' copies (`gameplay/abilities_plus/` left out, as for the level): an ability's attribute sums `base`, `mult` and `add` over it and the sub-abilities it lists with `is_ability="true"`, the first definition of a name winning. An attribute's value is `base · (1 + mult) + add` (`CalculateAttributeValue`), over the template's abilities and its level bonuses.
- **Level bonuses.** As `AddLevelBonuses` (`npc.ws` 1243 onwards; Level, above): none when skipped; else `NPCLevelBonus` when the template has vitality, otherwise `MonsterLevelBonus`, its `Group` twin when an ability makes it `isMonsterType_Group` and its `Armored` twin when it has armour, each `level − 1` times. A spawn's bonuses use its own level (an initializer or quest level, as for the shown level); a quest's `UpscaleNPCLevel` leaves them unknown.
- **Live.** A template is live when its health type's value with its own bonuses is above 1 and it is not a `_base.w2ent`. 117 of 129 entries have a live template.
- **Health type.** `Vitality` when the template's vitality is above 0, else `Essence`, the test `AddLevelBonuses` makes. A spawn stores it when all its live members agree; an entry stores the count of its live templates of each type: 109 essence, 5 vitality, 3 both (Bruxae 2 and 9, Bears 22 and 4, Wolves 41 and 6).
- **Resistances.** Each `<type>_resistance_perc` attribute (`physical`, `slashing`, `piercing`, `bludgeoning`, `rending`, `elemental`, `fire`, `frost`, `poison`, `bleeding`, `burning`, `force`, `shock`, `will`), capped at 1 as `MinF(1, …)` does and rounded to 0.001; it may be negative. The bonus abilities add 0.007 to burning, force, shock and will each level, so those four grow with the level: a spawn gives `value` and, when its members differ, `valueMax`; an entry gives `min` and `max` over its templates at every level they spawn at (an unspawned template at its own level), a type missing on a template counting as 0, and a type affected by the template’s own bonus skipping that template when its level is unknown. 116 entries have resistances, 16 a negative one, 56 full poison resistance and 22 full bleeding resistance.
- **Not affected by.** `CBuffImmunityParam.immunityTo` (`EEffectType` indexes, `game/gameplay/effects/effectTypes.ws`), kept only for effects Geralt can cause (`EffectKind`): the shrine buffs, food, weather and the automatic regeneration effects are dropped. A spawn and an entry store the effects every one of their live templates is immune to: 77 entries (80 have a spawn with some immunity).
- **Flies.** A template whose AI tree holds `CAIFlyingMonsterCombat`, not the `Flying` ability (golems have it) and not `CAIMonsterSpawnFlying` (a spawn animation of drowners and rotfiends). 16 entries: Slyzards, Slyzard Matriarchs, Silver Basilisk, Basilisks, Cockatrices, Forktails, Shrieker, Royal Wyvern, The Dragon of Fyresdal, Melusine, Opinicus, Wyverns, Erynias, Griffins, Harpies, Sirens. Yrden keeps a flier on the ground (`yrdenEntity.ws` lines 1111 and 1169), which the card says.
- **Regenerates.** An entry with a live template whose health type's regeneration attribute (`vitalityRegen`, `essenceRegen`) is above 0, since `FilterAutoBuff` (`effectManager.ws`) then adds the automatic regeneration effect. 11 entries: Alps, Bruxae, The Bruxa of Corvo Bianco, Big Bad Wolf, Bears, Katakans, Berserkers, Werewolves, Chorts, Fiends, Ulfhedinn.
- **Oils.** The template's `CMonsterParam.monsterCategory` names an `EMonsterCategory` (`game/types.ws`); `MonsterCategoryToAttackPowerBonus` maps it to a `vs…_attack_power` attribute; the entry's oils are the oil items (category `oil`) with that attribute at the lowest level, one per category its templates have. 117 entries, 3 with two oils.
- **Always carries.** The template's `CInventoryDefinition` entries with `isLootable` true or absent and `probability` 100 or absent, each `CInventoryInitializerUniform.itemName`, kept when the item is lootable (no `NoDrop` or `NoShow` tag, as `TakeAllItems` in `container.ws`) and is a trophy (category `trophy`) or a mutagen (tag `MutagenIngredient`). A spawn stores the items all its live members carry, an entry those any of its templates carries: 49 entries, 37 of them with an item none of their drop tables gives (41 items).

- **Names.** The file's `labels` give the string of each effect and health type name the game's table holds under its key: `effect_<name>` for knockdown, stagger, burning, poison, bleeding, confusion, hypnotized, blindness, paralyzed and immobilized, `attribute_name_heavyknockdown` for heavy knockdown; `attribute_name_vitality` and `attribute_name_essence`. No key was found for long stagger, frozen, frost slowdown, slowdown, critical poisoning or Axii's stun, so the page names those itself. The game's wording stays: confusion is "Stunned". The game also names the resistances (`attribute_name_<stem>_resistance_perc` or `_resistance`; none for will), but the page uses its own short words for them (owner's ruling, 2026-12-11), so they are not shipped.

### Saves

`CJournalManager/JActiveEntries` holds the paragraphs' GUIDs as well as the entries': on the newest local save (player level 21), 69 of the 138 entries are active, and 119 of the 279 paragraphs, 68 of them a first paragraph (index 0). No status other than active or absent appears. So the page can show only the paragraphs a save has unlocked, by each paragraph's `guid`. The page does so since 2026-12-11 (`src/saves/bestiary.ts`): a GUID in any state but inactive is unlocked, and an entry whose own `guid` is unlocked is known to the save (docs/ui.md 6.28).

### Art

The entry's `image` names both pictures: the 64 × 64 icon under `gameplay/gui_new/icons/monsters/` (`preparationMenu.ws` builds `icons/monsters/` + `GetImage()`), DXT5, and the journal picture under `gameplay/gui_new/textures/journal/bestiary/`, 654 × 727 raw RGBA (format 253). Each is looked up in the entry's own add-on's `dlc/<add-on>/data/` folder first, then the base game's, then the other add-ons'. Written as item icons are (Item icons): lossy WebP at quality 90 with lossless alpha, at full size, one file per distinct texture and per distinct pixels, named `<image>_icon` or `<image>_picture` and the content hash. A texture the cache lacks or cannot decode is a `bestiary-art` row of the unresolved list. A blank texture is not written either and is a `bestiary-art` row with its reason (`blankArt`, since 2026-12-11). Blank is measured on what the page shows, each pixel's brightness (Rec. 709 luma) times its alpha, as over black: blank when the brightest 1 % of the pixels stays under 20 of 255, or when the 1st and 99th percentiles are less than 8 apart (one flat brightness). On build 5.0.0.1145604, of the 340 textures in the two folders, 20 are blank: 19 `_locked` and `_locked_censored` icons that no shipped entry names, and Pixies' icon `dlc/bob/data/gameplay/gui_new/icons/monsters/bestiary_dark_pixie.png`. That icon is a DXT5 silhouette whose colour endpoints are all near black (RGB 565 values such as `0x0821`), so its brightest 1 % reaches 13: the extract decodes it as the game stores it, and the page drew a solid black circle. Its journal picture is fine (57). The next darkest texture an entry uses is the `bestiary_him` journal picture at 27; the `bestiary_red_miasmal_locked` icon and picture, a black figure in a faint glow, reach 27 and 30. One entry, Hearts of Stone's "The Wraith from the Painting", names no `image`, so it has neither file. The app shows the game's monster symbol where an entry has no icon (docs/ui.md section 6.29, Bestiary icons).

### Counts

| Measure | Build 5.0.0.1145604, every region a detail region, 2026-12-11, before excluding the cut entry |
|---|---|
| Entries read; shipped (`bestiary-entries`) | 138; 130 before the cut entry was excluded (8 without a family), 129 after |
| Families shipped | 11 |
| Paragraphs shipped | 278 of 279 (one names a string the English table lacks) |
| Weaknesses | 352 named: 113 signs, each labelled by its key; 236 items (23 distinct); 3 unresolved |
| Kill rules (`bestiary-rules`) | 83 branches, 82 activating, every alias found (1,901 aliases in all) |
| Templates read; joined (`monster-templates`) | 5,354; 856, joining 119 entries; 94 by the entry's own template, 28 of them where the rule gives another entry; since 2026-12-12 24 more by a death spawn or an included entry template (832 before) |
| Base levels of the joined templates | 0 to 100, median 21; 6 templates store a `levelFakeAddon` (10 to 70) |
| Entries with drops; tables | 110; 99 (90 `_monster__`) |
| Entries with `uncertainDrops`; tables | 42; 77 (3 entries' cards lose an "Always" item; no pool's rolls change) |
| Creature givers with `bestiary` | 91 of 459 |
| Entries with contracts; contracts | 30; 35 |
| Icons; pictures (`bestiary-art`) | 129; 129 (125 distinct images; 248 files after merging identical pixels). Since 2026-12-11, of the 129 shipped entries 128 name an image: 127 icons (Pixies' is blank) and 128 pictures, 247 files |
| Files | `bestiary.<hash>.json` 105 KB; icons 344 KB; pictures 10.7 MB (83 KB each); descriptions 178 KB (en), 295 KB (ru) |
| Time | the template pass about 6 s of a 121 s extract of every region |

### Reproduce

```sh
node tools/extract/cli.ts --game-root "<game root>" --out <folder>
```

The counts above are the `bestiary-entries`, `bestiary-rules`, `monster-templates` and `bestiary-art` rows of `data/coverage.<hash>.json` and the file `data/bestiary.<hash>.json` in `<folder>`; `tests/extraction/real-game.test.ts` asserts the entries, families and rules with `ATLAS_GAME_ROOT` set.

## Quests

How a quest in the journal leads to the places its objectives point at. Read on 2026-12-08 from build `5.0.0.1145604` with the container reader above: all 1,442 `.journal` files and all 1,041 quest graph files (168 `.w2quest`, 873 `.w2phase`) parse without error.

The short answer:

- The journal stores no coordinates. A map pin entry stores a tag, a radius, a type and an enabled flag.
- A position comes from joining that tag to the world. Of the 4,715 journal map pins, 3,299 (70.0%) resolve to a statically placed entity, 1,149 (24.4%) are tags of spawned characters, and 267 (5.7%) resolve to nothing.
- The cooked quest-pin files (`.w2qm`, see Pin resources) cover only 2,077 of the 4,715 pins and almost nothing from the expansions. They cannot be the only source.
- The quest graph says which objectives and pins are ever switched on. It does not give a branch structure that can be read mechanically.

### Journal layout

442 of the journal files are quest files: 416 hold a `CJournalQuest` and 26 a `CJournalQuestGroup`.

| Folder | Quests | Groups |
|---|---|---|
| `gameplay\journal\quests` | 294 | 14 |
| `dlc\bob\journal\quests` | 83 | 5 |
| `dlc\ep1\journal\quests` | 26 | 2 |
| `dlc\dlc10` | 7 | 1 |
| `dlc\dlc15` | 3 | 1 |
| `dlc\dlc12`, `dlc\dlc3`, `dlc\dlc7` | 1 each | 1 each |

Journal files of all kinds are in four bundles: `startup.bundle` 1,211, `bob.bundle` 156, `ep1.bundle` 55, `dlc0.bundle` 20.

The tree is `CJournalResource.entry` → `CJournalQuest` → `children`: one `CJournalQuestDescriptionGroup` and the `CJournalQuestPhase` entries → `CJournalQuestObjective` → `CJournalQuestMapPin`, `CJournalQuestItemTag`, `CJournalQuestEnemyTag`. A property equal to the class default is not stored, so "stored on" below is how many objects carry it.

| Every entry (`CJournalBase`) | Type | Meaning |
|---|---|---|
| `guid` | `CGUID` | Identifier. Graph blocks refer to entries by a chain of GUIDs |
| `baseName` | `String` | Editor name, not localised |
| `order` | `Uint32` | A sort key. It does not give the objective order; see below |
| `uniqueScriptIdentifier` | `CName` | Script tag: hand-written (`sq107_look_at_pigs`) or `<baseName> <guid>` |
| `parentGuid` | `CGUID` | The parent entry. For a quest, its group |
| `index` | `Uint8` | Position in the parent's `children`. 0 is not stored |

| `CJournalQuest` (416) | Type | Stored on | Values |
|---|---|---|---|
| `title` | `LocalizedString` | 413 | 408 have English text; 8 debug quests do not |
| `type` | `eQuestType` | 386 | Chapter 71, Side 189, MonsterHunt 38, TreasureHunt 88. Not stored (30) is Story |
| `contentType` | `EJournalContentType` | 110 | `EJCT_EP1` 26, `EJCT_EP2` 84. Not stored (306) is `EJCT_Vanilla` |
| `world` | `Uint32` | 390 | Area number: 1 on 101 quests, 2 on 87, 3 on 18, 4 on 13, 5 on 2, 8 on 2, 9 on 84, 11 on 83 |
| `area` | `CName` | 1 | `AN_Bob` |
| `huntingQuestPath` | handle to a `CJournalPath` | 33 | Link to a bestiary entry |
| `questPhase` | soft reference | 27 | Path of a graph file |
| `children` | Array of pointers | 416 | The description group and the phases |

- **Title.** The title's string ID is the `title` property. Quest titles are not keyed strings, so this ID is the only way to the text.
- **Category.** Story and Chapter are both main quests, Side is secondary, MonsterHunt is a contract and TreasureHunt a treasure hunt (`scripts\game\gui\menus\journalQuestMenu.ws` lines 245–262 and 628–640).
- **Expansion.** It comes from `contentType`, not from the folder: `EJCT_EP1` is Hearts of Stone and `EJCT_EP2` Blood and Wine. The quests of the free add-ons (`dlc3`, `dlc7`, `dlc10`, `dlc12`, `dlc15`) are `EJCT_Vanilla`, and one `EJCT_EP2` quest is in `gameplay\journal\quests`.
- **Area.** The area numbers are those of `commonMapManager.ws` lines 619–650: 1 `AN_NMLandNovigrad`, 2 `AN_Skellige_ArdSkellig`, 3 `AN_Kaer_Morhen`, 4 `AN_Prologue_Village`, 5 `AN_Wyzima`, 6 `AN_Island_of_Myst`, 7 `AN_Spiral`, 8 `AN_Prologue_Village_Winter`, 9 `AN_Velen`, 11 `AN_Bob`. Areas 1 and 9 are both the `novigrad` world.

| `CJournalQuestObjective` (3,380) | Type | Stored on | Meaning |
|---|---|---|---|
| `title` | `LocalizedString` | 3,374 | String ID of the objective's text |
| `index` | `Uint8` | 2,699 | Order inside the phase |
| `count` | `Uint32` | 90 | Counter target, as in "Herd size: n/9" |
| `counterType` | `eQuestObjectiveType` | 3 | `Inventory Count` |
| `mutuallyExclusive` | `Bool` | 15 | true |
| `world` | `Uint32` | 110 | Overrides the quest's world. The value is the area number plus one |
| `area` | `CName` | 11 | Area name |
| `bookShortcut`, `itemShortcut`, `recipeShortcut` | `CName` | 54, 9, 4 | Item links |
| `monsterShortcut` | handle to a `CJournalPath` | 4 | Bestiary link |
| `children` | Array | 2,968 | Map pins, item tags, enemy tags |

- **Order.** An objective's position in its phase's `children` equals its `index` for all 3,380 objectives. Use it. `order` does not follow it: 520 adjacent pairs are out of order. The quest menu sorts by the entry index (`journalQuestMenu.ws` line 845).
- **World offset.** An objective's stored `world` is the area number plus one. Measured against static positions: 2 is `novigrad` in 13 of 13 cases, 3 is `skellige` in 16 of 16, 7 is `island_of_mist` in 8 of 8, 8 is `the_spiral` in 5 of 5, 10 is `novigrad` in 5 of 5, and 5 is `prolog_village` in 6 of 7. The exception is `q401_mp_palace_exit`, which is in `wyzima_castle`.
- **Keys.** An objective's GUID is not unique across the game: 3,380 objectives have 3,374 distinct GUIDs, because `q704bfairyland` and `q704starting` share five objectives and `q310bombing` and `q310preparationsnovigrad` share one. 22 objective script tags are used by more than one objective. Key an objective by its quest and its GUID. Quest GUIDs are unique.

| `CJournalQuestMapPin` (4,715) | Type | Stored on | Meaning |
|---|---|---|---|
| `mapPinID` | `CName` | 4,710 | The tag to find in the world. 3,513 distinct values; 5 pins store none |
| `radius` | `Float` | 2,076 | Radius of a search area in metres. Not stored is 0, a point |
| `type` | `EJournalMapPinType` | 322 | `EJMPT_HorseRace` 251, `EJMPT_BoatRace` 67, `EJMPT_QuestReturn` 4. Not stored is `EJMPT_Default` |
| `enabledAtStartup` | `Bool` | 1,442 | false. Not stored is true |
| `index` | `Uint8` | 1,760 | Order inside the objective |

Other classes: `CJournalQuestPhase` (684) is a container with no text. `CJournalQuestDescriptionEntry` (1,469) has a `description` string. `CJournalQuestItemTag` (48) has `item`; `CJournalQuestEnemyTag` (6) has `tag`. Some of the 26 groups are test groups.

### The join to the world

When a cooked `.w2qm` record exists, the journal tag matches it exactly and case-sensitively: 2,077 pins match and 2,638 do not, and matching without case rescues none. The cache has 1,777 records with 1,743 distinct tags.

| Journal folder | Pins found in `.w2qm` | Not found |
|---|---|---|
| `gameplay` | 2,006 | 1,042 |
| `dlc\bob` | 4 | 1,182 |
| `dlc\ep1` | 1 | 312 |
| `dlc\dlc10` | 40 | 25 |
| `dlc\dlc12` | 26 | 6 |
| `dlc\dlc15`, `dlc\dlc3`, `dlc\dlc7` | 0 | 32, 12, 27 |

Where the 2,638 missing pins are:

| Where | Pins | Example |
|---|---|---|
| An entity placed in a `.w2l` layer carries the tag | 1,213 | `poi_bar_a_10_mp_q` in `dlc\bob\data\levels\bob\living_world\barrens\poi_bar_a_10\mappin.w2l` |
| A placed entity whose template carries the tag | 9 | `poi_gor_a_10_candle2` |
| A character spawned by a community (`.w2comm`) | 1,135 | `mh701_sharley_matriarch` |
| A creature definition of an encounter | 14 | `mq7004_noonwraith` |
| Nowhere | 267 | |

The join rules, in order:

1. **Layer entity, static.** Take every entity placed in a `.w2l` layer, that is a chunk whose parent is the root `CLayer`, whose `tags` contain the `mapPinID`. The position is the entity's `transform` position. The world is the `levels\<world>\` segment of the layer's path. Keep the entity that is in the objective's world: the objective's `world` minus one if stored, otherwise the quest's `world`. Validated against the cache: 1,730 of its 1,777 records have such an entity within 1 cm, 8 are a few metres off, and 33 cache tags have no entity at all. Entity classes that matched: `CGameplayEntity` 1,443, `CEntity` 99, `CActionPoint` 63, `W3TreasureHuntMappinEntity` 50, `W3NoticeBoard` 16, `W3MonsterClue` 13.
2. **Cooked `.w2qm` record.** Use it when no layer entity exists. It is the only source for 31 pins.
3. **Template or component tag.** A placed entity whose `.w2ent` root entity carries the tag, or one of whose components does.
4. **Community, spawned.** The tag is in `communityTable[].entities[].entitySpawnTags` of a `CCommunity`. Each of its `storyPhases` may store `cachedMapPinPosition`; 2,839 of 11,685 phases do. Failing that, the entity named by `spawnPointTags`. Failing that, the action points named by the phase's timetable; this last step is a derivation of the research and not a stored pin value. Where a phase has both a cached position and matched action points, only 19 agree and 310 are more than 50 m apart, so an action point is not a reliable position for a pin.
5. **Encounter, spawned.** The tag is on a `CEncounterCreatureDefinition`; the position is the `CEncounter` entity.

**The worlds a community names.** A `cachedMapPinPosition` stores no world. The atlas therefore takes the worlds of a community file from the layer names of its timetable actions, `storyPhaseTimetable[].actionCategies[].actions[].layerName.layerName`. A cached position is used only when every world the file names is a world of the region. This build has these forms of layer name:

| Form | Example | Worlds |
|---|---|---|
| `<layer>;levels\<folder>\<world>` | `…;levels\novigrad\novigrad` | `novigrad` |
| `<layer>;dlc\bob\data\levels\bob\bob` (Toussaint) | `…;dlc\bob\data\levels\bob\bob` | `bob` |
| `<layer>;qa\dennis\test_level\test_level` (2 actions) | | `test_level` |
| No `;` (442 actions) | | none |

The rule: a name without `;` names no world. Otherwise the world folder is the second-to-last segment of the path after the `;`. `discoverRegions` takes a region's `worldDirs` from a world file's path the same way, so Toussaint's folder is `bob` in both. A reading that only matches `;levels\<folder>\` misses the Toussaint and `qa` names. 410 community files then lose a world: 408 lose `bob` and 2 lose `test_level`. That reading would draw Toussaint positions on the Velen map. In `dlc\bob\data\quests\secondary_npcs\community_files\palmerin.w2comm`, phases 0 to 5 are cached in Velen and phases 7 to 12 at the Toussaint tournament, for example (−629.968, −1308.2108, 82.47). Under the rule, Velen and Novigrad have 126 `mobile-other-world` pins. The first research count, 121, used the narrower reading and missed Palmerin's 3 pins and Milton's 2 of `q701ahook`.

Result per pin, by the quest's expansion:

| Class | Pins | Base | Hearts of Stone | Blood and Wine |
|---|---|---|---|---|
| Area: static, radius above 0 | 2,003 | 1,222 | 168 | 613 |
| Point: static, radius 0 | 1,296 | 938 | 89 | 269 |
| Spawned | 1,149 | 833 | 52 | 264 |
| None | 267 | 223 | 4 | 40 |

- Spawned pins: 632 have a cached position, 7 a spawn point, 496 only action points and 14 only an encounter.
- By distinct tag (3,513): 2,743 static, 528 spawned, 242 none.
- Of the static pins, 3,223 have exactly one static position in the objective's world, 49 have more than one and 4 have positions in more than one world.
- The journal's radius and the cache's radius agree for 2,004 pins and differ for 112.

The 267 pins that resolve to nothing:

| Reason | Pins | Examples |
|---|---|---|
| The tag is a name in no layer, community, template, graph or scene | 159 | `poi_car_b_10_mp_q`, `q703_mp_dining_area_01` |
| The tag is only in entity templates that no layer places | 42 | `mq7002_cyclop_remains`, `playerHorse` |
| A community character with no cached position, spawn point or action point | 31 | `sq107_harassers`, `q111_old_hag` |
| The tag is only in quest graphs or scenes | 29 | `PLAYER_horse`, `q701_fishery_monster_a` |
| No `mapPinID` stored | 5 | |
| A name in a community file that is not a spawn tag | 1 | `q302_ring_bouncers` |

Objectives (3,380) by what their pins resolve to:

| Class | Objectives |
|---|---|
| Area only | 1,060 |
| Point only | 719 |
| Point and area | 95 |
| Spawned only | 923 |
| Pins, none resolved | 160 |
| No map pin | 423 |

Pins per objective: none on 423, one on 2,449, two on 242, three on 86, four on 43, five on 36, six or more on 101.

### Quest graph

A graph file has a `CQuestGraph` with `graphBlocks`. Each block has `cachedConnections`: a socket ID and a list of targets, each a pointer to the target block and the name of its input socket. The two property names in the file are literally `ock` and `putName`. The only undecoded data in the graph files is the tail of every `CQuestScriptBlock`.

| Block class | Count | Target property | Input sockets and their connections |
|---|---|---|---|
| `CJournalQuestBlock` | 10,969 | `questEntry` | Activate 6,018, Success 4,693, Failure 695, Deactivate 523 |
| `CJournalQuestMappinStateBlock` | 3,089 | `mappinEntry`, with `disableAllOtherMapPins` on 1,010 and `enableOnlyIfLatest` on 365 | Enable 1,909, Disable 1,458 |
| `CJournalQuestObjectiveCounterGraphBlock` | 509 | `manualObjective` | Increment 587, Decrement 42, Reset 16 |
| `CJournalQuestTrackBlock` | 187 | `questEntry`, `objectiveEntry` | In |
| `CJournalBlock` | 819 | `entry` | Activate |
| `CQuestJournalStatusCondition` | 1,012 | `entry`, `status`, `inverted` | A condition, not a block |

- The target property is a `CJournalPath` chain of `guid`, `resource` and `child`. The entry meant is the last GUID of the chain.
- 393 of the 416 quests are referenced by at least one block. The other 23 are debug, demo and regatta entries and four others (`mq2033deadmanschest`, `q401_ugliest_man_alive`, `q402gatheringallies`, `lwprologuedeserters`).
- 2,941 objectives have an Activate connection and 439 never do. This is the test for whether an objective is ever shown.
- 1,422 pins have an Enable connection and 1,004 a Disable. 157 pins are not enabled at startup and are never enabled.
- Script blocks whose function affects the map: `SetMapPinStatus` 774, `EnableDynamicMappin` 708, `AddErrandsToTheNoticeBoard` 154, `EnableMapPath` 88, `RemoveErrandsFromNoticeboard` 81, `EnableStaticMappin` 73, `AddQuestMappinToNoticeboard` 60.

Limits of the graph:

- A walk over the connections from the graph's entry reaches all 70 journal blocks of `sq107_pigs.w2phase`, but the order of first reach is not the journal's order. Objective play order (below) uses this walk for each quest.
- Branching happens in `CQuestSceneBlock` (one named output per scene ending), `CQuestConditionBlock`, `CQuestRandomBlock`, `CQuestXorBlock`, `CQuestAndBlock` and `CQuestPauseConditionBlock`. It can be read that two journal blocks hang off different outputs of one block. Deciding that two branches exclude each other needs the meaning of each block class, which was not derived.
- The journal's own flag `mutuallyExclusive` is on 15 objectives only.
- 198 phase files are played by more than one phase block, 1,073 callers in all; `q102_baron/phases/empty_phase.w2phase` alone has 165, and `q206_berserkers/phases/random_timer.w2phase` 54. Joined plainly, such a file's output would lead every caller on to every other caller's successors, a path the game never takes, and the loops it closes cut real connections out of a depth-first walk. So the connections into such a file name the phase block they enter by, and those out of it the phase block they return to. Every walk (`nextPlaces`, `previousPlaces`) keeps the phase blocks it has entered, innermost last, and leaves the file only to the one that entered it; a walk that starts inside the file, not knowing its caller, may leave to any. A file played twice is thus walked twice, and each play keeps its own length: a step after the second play of `empty_phase` comes after the steps between the two plays.
- Which position of a spawned character applies depends on the active community story phase, set by `CActivateStoryPhase` blocks. Those were not linked to pins.

### Where a quest starts

Two kinds of start marker can be extracted; 330 marker blocks were found, 326 outside test and review graphs (below).

- **Quest-available pin.** A script block calling `EnableDynamicMappin(tag, true, type)` with the type `EDM_QuestAvailable` or its Hearts of Stone or Blood and Wine variant (`scripts\game\quests\quest_function.ws` lines 6083–6129). The tag joins to the world by the rules above.
- **Notice board errand.** `AddErrandsToTheNoticeBoard(boardTag, errands)` where an errand has a `newQuestFact` (`quest_function.ws` line 1363, `scripts\game\gameplay\board.ws` lines 6–13). The position is the placed `W3NoticeBoard` entity carrying the board tag.

Test and review graphs are left out (`TEST_GRAPH`): a file under a `test` or `testing` folder or with `test` or `review` as a word of its name, such as `mq6002_test.w2quest`, `th700_red_wolf/test/th700_crypt.w2quest` or the hub definitions' `*_review.w2quest`, unless a graph that is kept plays it, as `q102_baron.w2phase` plays `q102_chicken_test.w2phase`. That leaves out 81 of the 1,041 graph files, with 4 markers; the game runs none of them, and before, `th700_crypt.w2quest` gave "Scavenger Hunt: Grandmaster Manticore Gear" a start at Slavko's and a review graph hid that "Scenes From a Marriage" starts after "Dead Man's Party".

A script block does not name a journal quest. The rule used: the innermost enclosing graph that refers to a journal quest must refer to exactly one. That attributes 262 markers; 20 are ambiguous and 44 are in files with no journal reference. Two further rules, both inferred, attribute 9 more (`attribution` on the start). Their candidates are only journals that store an area: a chapter's umbrella journal stores none and names every phase it plays, so `q305_midget1` went to it.

- **Playing graph** (inferred). A marker in a file that refers to no journal quest goes to the one quest that the graphs playing the file refer to: the `CQuestPhaseBlock`s that import the file as their `phase`, looking up to four phase blocks out. 4 markers: `mh105_quest_giver`, `mh202_elder` and the two boards of `mq1058_noticeboard_controls.w2phase`.
- **Quest code** (inferred). A marker still left goes to the one candidate quest whose code its tag or file name starts with. A code is the prefix `q`, `sq`, `mq`, `mh`, `cg`, `th`, `hr`, `br` or `ff` and three or four digits, read from the quest's `baseName` and its journal file name; the candidates are the quests of an ambiguous graph, else those of the playing graphs, else all quests. 5 markers: `mq1028_muggs`, the Larvik board in `sq201_curse.w2phase`, and three boards by their file `sq306_notice_boards.w2phase`.

That leaves 18 ambiguous and 37 with no journal reference. Most of the 37 belong to minor encounters, such as `mq1033` and `mq3001`, that have no journal quest at all.

**Spawned quest givers.** A quest-available tag carried by a community character is placed by the merchants resolver (section Merchants): the action point or cached position of the community phase that is active when the marker fires. Which phase is active comes from the quest graph (inferred): walking back over the connections from the marker, the nearest `CQuestStoryPhaseSetterBlock` whose `CActivateStoryPhase` names one of the character's communities gives the phase (rule `graph-setter`, the setter block is recorded). Nearest means the fewest connections back, among setters at that distance the first by file and chunk; it is not the setter that ran last on the path the player took. A name that differs only in case still matches. When no setter is found, or its phase does not place the character, the merchants resolver's own choice applies (rule `community-default`, inferred: the phase a character starts in before any quest changes it). `CDeactivateSpawnset` is ignored. The evidence join is `community-phase`, naming the `.w2comm` and its entry. All 107 spawned quest-available starts of the detail regions are placed: 93 by a setter, 14 by the default.

**Pins.** The game draws a quest-available marker with the pin its type names (`quest_function.ws` lines 6129–6189): `EDM_QuestAvailable` and `EDM_QuestAvailableFromNonActor`, or no type stored, show `QuestAvailable`; the `EP1` types `QuestAvailableHoS`; the `EP2` types `QuestAvailableBaW`. The start keeps it in `pin`. The `EP3` types name `QuestAvailableLy`, which has no symbol, so they keep none. A start without a `pin`, a notice board or a clue, is drawn with the pin of its quest's expansion (base, Hearts of Stone, Blood and Wine).

**Quests with no marker.** For a quest that is not a main quest and has no placed marker, the graph before its first entry is read (inferred). The walk starts at every `CJournalQuestBlock` that activates one of the quest's entries (incoming socket `Activate`), follows the connections backward through `CQuestPhaseBlock`s into the graphs they play and out of their input blocks, never passes a block that refers to the quest itself, and stops at the first distance where a block gives a clue. A block from which a walk back meets the quest's own blocks again is mid-quest and does not count. A clue whose tag or item starts with another quest's code, and not with one of this quest's, belongs to that quest and is dropped. The clues:

| Start kind | Block or condition | Placed at |
|---|---|---|
| `readable` | `W3QuestCond_BookHasBeenRead` (`bookName`), its `Ext` variant (`bookName.itemName`), or a `CQuestActorCondition` on `PLAYER` with a `CQCHasItem` check: a note read or picked up. A check with `compareFunc` `CF_Less` or `CF_LessEqual` holds with none of the item and is left out. Where a book read is placed, an item held at the same distance is left out (`preferBooks`): "Scavenger Hunt: Cat School Gear" and "Viper School Gear" start at their journals rather than at every diagram chest as well; where no container holds the book, as for the Wolf, Bear and Griffin maps, the diagram chests stay the start | Every container of the region whose loot always holds the item (section Containers), join `container`; the start's `tag` is the item name |
| `trigger-area` | `CQuestEnterTriggerCondition` or `CQuestInsideTriggerCondition` (`triggerTag`), for the player entering or inside the area only: a condition with `isInside` false (outside), `onAreaEntry` false (leaving) or a `tag` other than `PLAYER` (another character) is left out | A `SearchArea` round the placed entity carrying the tag, join `layer-entity`: the circle in X and Y round the stored `worldPoints` of its `CTriggerAreaComponent`, centred on their bounding box at the entity's height (`triggerAreaOf`); an entity without such an area is a point. On build `5.0.0.1145604` all 27 trigger-area starts, of 23 quests, have one, 3.7 to 192 m in radius (`q106_tr_on_shore`) |
| `conversation` | `CQuestInteractionDialogBlock` (`actorTags`) | The spawned character as above, else the placed entity carrying the tag |

**Starts after another quest** (inferred). A second walk from the same blocks, by the same rules, stops at a `CJournalQuestBlock` whose incoming socket is `Success` and whose entry is another quest's root: the quest shown in the game's journal as succeeded just before. It passes clues by, so a clue nearer than the quest before does not hide it: "The Sunstone" starts after "Final Preparations". Every predecessor found at that distance with an English title other than the quest's own is recorded in the quest's `after` (two journals are titled "Wine Wars: Belgaard", and to the reader they are one quest), which the quest card shows as "Starts after X". Main quests get no clue start, only `after`, since they start from the quest before them; other quests get both. A quest that is not a main quest leaves out a predecessor that comes before more than 3 quests (inferred): such a quest is a content gate, as "Envoys, Wineboys" is for every Blood and Wine side quest, contract and treasure hunt, not the story before this one. Main quests keep every predecessor.

**Phase blocks in the walk.** A `CQuestPhaseBlock` that plays a graph also lists its successors in its own `cachedConnections`. Followed as they stand, those links let a walk back jump over the whole played graph: "Brothers In Arms" then started after the prologue's "Kaer Morhen". So a link into a phase block leads to the played graph's input block of its socket (the block's `socketID`, by default `In`; a `Cut` link reaches none), each output block (by default `Out`) leads to what the phase block's socket of that name leads to, and the phase block's own links to its successors are dropped. "Pyres of Novigrad" then starts after "Imperial Audience" and "Brothers In Arms" after "Ugly Baby".

Over the 389 quests of the detail regions, before and after these rules:

| Result | Before | After |
|---|---|---|
| Quests with a placed start | 75 | 229 |
| Quests with no placed start that start after another quest | 0 | 86 |
| Quests with neither | 314 | 74 |
| By category, placed | | Main 4, secondary 133, treasure hunt 58, contract 34 |
| Quests starting after another quest | | Main 73 of 87, secondary 22 |
| Quests with a readable start | | 64 (131 containers) |
| Quests with a trigger-area start | | 23 |
| Quests with a placed spawned quest giver | 0 (94 had one with no position) | 98 |
| Quests with a conversation start | | 8 |
| Quests with a notice board | 54 | 57 |

By region, placed before and after: Velen and Novigrad 38 and 110, Skellige 19 and 54, Toussaint 15 and 51, Kaer Morhen 1 and 7, White Orchard 2 and 7, Vizima 0 and 0. Starting after another quest: Velen and Novigrad 41, Skellige 17, Toussaint 24, Kaer Morhen 8, White Orchard 4, Vizima 1. Before shared phase files returned only to their caller (Quest graph, above), "A Frying Pan, Spick and Span" in White Orchard started after "King's Gambit" in Skellige, and Family Matters after "The Nilfgaardian Connection"; it now starts after "Ciri's Story: The King of the Wolves". Seven starts name a tag that no entity carries, such as `q308_last_victim_tag`. Only 1 of the 37 placed notice boards stores its notes in its layer, so errands cannot be read from layers.

### Parts of one title

Two journals in a region can carry one English title: Toussaint's "There Can Be Only One" (`mq7006thepathsofdestiny.journal`, `mq7006thepathsofdestinyp2.journal`) and "Wine Wars: Belgaard" (`wwinitial.journal`, `wwbelgard.journal`). They are separate quests with their own IDs, objectives and progress, and each gets `part`, its place in story order from 1 (inferred). A journal comes before another when the second's walk for "Starts after another quest" stops at the first's success: `wwbelgard` starts after `wwinitial`. With no such success, the one the graph activates in fewer connections from a `CQuestStartBlock` comes first: in `mq7006_the_paths_of_destiny_quest.w2quest` the first journal is activated 13 connections from the start block and the `p2` journal 14. A tie falls back to the ID.

### Chain level

A quest the level tables give no level (Quest levels, above) gets `chainLevel`, the level the journal sorts it by and never shows (inferred). It is the level of its nearest predecessor, the quests its "Starts after another quest" walk names and, for part N of a title, part N − 1, taking the highest at one distance; else of its nearest successor, taking the lowest; a level found this way passes on along the chain until none changes. Unlike the journal's own pass (docs/ui.md section 6.13, Journal order), the extractor runs it over the quests of every region, so a chain that leaves the region still gives a level: "Kaer Morhen" (Kaer Morhen) gets 3 from The Beast of White Orchard, its successor in White Orchard, and Lilac and Gooseberries (White Orchard) gets 3 from "Kaer Morhen". A quest with a level never carries `chainLevel`.

### Objective play order

The journal lists a quest's objectives by phase, and its order inside a phase does not follow play: contracts list the reward first. Each objective therefore gets `playOrder`, its place in the order the quest graph activates the objectives, from 0 (inferred, `readObjectiveSteps`):

- An activation is a `CJournalQuestBlock` reached on its Activate socket whose `questEntry` chain holds the quest's GUID; the chain's last GUID is the objective.
- The quest's home graph is the file with the most such activations, ties by path. The walk starts at that file's top-level `CQuestStartBlock` and `CQuestPhaseInputBlock` blocks (those in the graph the file holds at its top, not in an embedded graph) and follows the joined connections (Quest graph, above). It stays inside the home file and the graphs it plays, so another quest's graph is never a shortcut.
- The walk is depth first; a connection to a block still on the walk closes a loop and is dropped, which leaves a graph without loops whose finish order, reversed, is a topological order. A block's depth is the longest path to it from the start blocks over what is left, and an objective's depth is that of the deepest block that activates it. Objectives sort by depth, then by journal order.
- An objective the walk never reaches comes after every reached one, in journal order: its place is a guess, and a guess placed late never pulls a late step into the three the journal shows first. It carries `orderUnknown: true`, which the journal lists apart under "Order not known" (docs/ui.md section 6.13); `validate-dist` rejects a flagged objective whose `playOrder` is not past every unflagged one, and a quest whose objectives are all flagged. When the walk reaches none of a quest's objectives, it has no `playOrder`, no flag, and the journal's order stands.
- The UI shows the objectives in play order up to the third not done until the reader reveals the rest (docs/ui.md section 6.13); the journal's phases no longer decide.

Why the longest path. The fewest connections (the first version) let a branch that runs straight to a late step win: a scene's output that skips ahead, or a branch for a player who has already done a later step. 9 of the 35 contracts then opened with a kill, trophy or reward step; the longest path puts each step after everything a path to it passes, so investigation comes before the kill on any path that holds both. Taking the deepest activation rather than the first keeps a step the graph activates again late, after the scene that leads to it: Pyres of Novigrad opens with "Visit Triss in her house." rather than "Look for thieves on the main square…". Facts were tried too, adding a connection from each block that sets a fact to each block that waits on it: the loops they close cost more than they gave (11 of 26 rewards last against 14, measured before shared phase files returned only to their caller).

The coverage report counts both: `quest-play-order` (quests whose every objective has a graph depth; skipped `partly-journal-order` and `journal-order`) and `quest-objective-play-order` (objectives; skipped `not-reached-by-graph`). On build `5.0.0.1145604`, 255 of 389 listed quests are ordered by the graph alone, 128 partly fall back and 6 keep the journal's order; 2,701 of 3,189 objectives have a graph depth. 473 objectives in those 128 quests carry `orderUnknown` (the other 15 unreached are in the 6 quests with no flag).

Contracts, on that build (checked in `tests/extraction/real-game.test.ts`): none of the 35 opens with a kill, trophy or reward step. 26 have a reward step. Among the steps the walk reaches, the reward is last in 18; in the other 8 a reached step follows it. In Devil by the Well the reward's block waits behind a pause on `mq0003_noonwraith_banished`, a fact set after the fight, and the walk does not follow facts. Missing Brother's reward is last among the reached steps, and the step shown after it is one the walk never reaches; its eggs step comes first, as that block waits behind a pause on the fact `mh102_egg_objective` on a branch that starts with the quest. In Deadly Delights the succubus hangs off a trigger the player can enter at any time, and The Creature from Oxenfurt Forest has two real branches. Bovine Blues follows with an optional step and Here Comes the Groom with one told after the reward. In Missing Miners, Muire D'yaeblen and Phantom of the Trade Route a step sits at the reward's own depth and the journal lists it after the reward. In the order the journal shows, with unreached steps last, the reward is not last in 15, and in 18 a kill, defeat or trophy step comes before a step that uses the Witcher Senses or starts with Follow, Talk, Find or Examine (13 among the reached steps). The test holds both as ceilings. "Contract: Jenny o' the Woods" reads: talk to the ealdorman, search the fields, the dragged body, the letter, check the notice board, ask about the lovers, interrogate the witnesses, the meeting spot, burn the letter, kill the monster, take a trophy, collect the reward; Devil by the Well opens with "Ask Odolan about the contract.". Family Matters starts at "Follow the baron.", then the scent and the room, where its journal starts at "Find the pellar's hut.". 3 quests with more than three lines show a step the walk never reaches among their first three.

Limits. Depth counts connections, not time. Phases that a quest plays side by side, each waiting on its own condition, all start at once, so the walk cannot tell which of them the player meets first. Which connection closes a loop depends on the order the walk visits them. Facts and items that one branch waits for are not followed. In Jenny o' the Woods (`mh103_nightwraith.w2phase`) the notice board objective is activated only on the branch where the job was not taken (block 167, `mh103_job_taken >= 1`, its False socket leads to block 173), late in the graph.

### Worked example: `sq107`, "Fools' Gold"

| Fact | Value | Source |
|---|---|---|
| Journal | `dlc\dlc7\journal\quests\sq107pigs.journal` in `dlc0.bundle` | Chunk 1, `CJournalQuest` |
| GUID | `5C8108FD-45D9966D-21960981-F9AFBBD2` | `guid` |
| Title | String 521042, "Fools' Gold" | `title` and the English table |
| Category and expansion | Side, so secondary; `contentType` not stored, so base game | `type` |
| World | 9, `AN_Velen`, the `novigrad` world | `world` |
| Graph | `dlc\dlc7\data\sq107_pigs.w2phase`, under `sq107_pigs.w2quest` | 39 `CJournalQuestBlock`, 12 map-pin state blocks |
| Start | `EnableDynamicMappin('sq107_roaster', EDM_QuestAvailable)`, graph chunk 402. The character is spawned by `sq107_marauders.w2comm` and has no cached position; no phase setter precedes the marker | The `Default` phase's action point (rule `community-default`): (1239.0701, 101.5868, 27.855) |

The phases are the quest's children 1 to 4; child 0 is the description group. "Graph" is the chunk of each Activate block in the `.w2phase`. Layer paths are under `dlc\dlc7\levels\novigrad\sq107\` and community files under `dlc\dlc7\data\spawnsets\`.

| Phase.index | String ID and English text | Graph | Pin tag (radius) | Class | Position and source |
|---|---|---|---|---|---|
| 1.0 | 521043 "Use your Witcher Senses to examine the pigs in the village of Lurtch." | 1780 | `sq107_pig` (0) | Spawned | (1221.0439, 85.5408, 30.7259), cached in `sq107_pigs_house01.w2comm`; 47 more |
| 1.1 | 521044 "Talk to Yontek." | 1791, 1543, 1467, 1368 | `sq107_fool` (0) | Spawned | (1240.8069, 96.6763, 28.8824), cached in `sq107_fool.w2comm` phase 0; phase 5 is cached at (1447.72, −96.4271, 4.9466), inside the interior |
| 1.2 | 521601 "Find the hog hut." | 430 | `sq107_pin_vault` (0) | Point | (1547.8201, −31.4197, 11.1537), `vault\mappins\sq107_vault_location.w2l` chunk 1 |
| 1.3 | 526785 "Kill the wolves attacking the pigs." | 1354 | `sq107_wolf`, `sq107_wolf2`, `sq107_alpha` (0) | Spawned | (1232.8948, 26.3181, 36.078), cached in `sq107_wolves.w2comm` |
| 1.4 | 533215 "Defeat the looters." | 1858 | `sq107_harassers` (0) | None | A community character with no cached position, spawn point or action point |
| 2.0 | 524097 "Gather all the cursed pigs under the windmill." (count 9) | 452, 623 | `sq107_pin_windmill_area` (15) | Area | (1253.4077, 84.836, 30.9993), `village\mappins\sq107_pin_windmill_area.w2l` chunk 1 |
| 2.0 | The same | | Nine pig tags such as `sq107_alphapig1` (0) | Spawned | Cached in `sq107_pigs_house01`, `02` and `03.w2comm` |
| 2.1 | 524127 "Get on a horse." | Never | None | No pin | |
| 2.2 | 524128 "Escort Yontek and the cursed pigs to the hog hut." | 307 | `sq107_fool` (0) | Spawned | As 1.1 |
| 2.3 | 524470 "Herd size:" (count 9) | 569 | None | No pin | |
| 2.4 | 533342 "Use the Axii Sign to make the cursed pigs follow you." | 618 | None | No pin | |
| 3.0 | 529315 "Return to the village for your reward." | Never | `sq107_pin_final_reward` (0) | Point | (1234.6592, 47.9304, 33.1604), `village\mappins\sq107_final_reward.w2l` chunk 1 |
| 3.1 | 531257 "Look for clues in the hog hut using your Witcher Senses." | 1460 | `sq107_pin_clues_area` (38) | Area | (1461.0352, −89.8829, 7.6641), `vault\mappins\sq107_clues_area.w2l` chunk 1, inside the interior |
| 3.2 | 531306 "Gather the cursed pigs in the circle." | Never | `sq107_pin_uncursing_circle` (5) | Area | (1443.6134, −94.6772, 4.9466), `vault\mappins\sq107_uncursing_circle.w2l` chunk 1, inside the interior |
| 3.2 | The same | | `sq107_pig` (0) | Spawned | As 1.0 |
| 3.3 | 533240 "Go inside the hog hut." | 1455 | `sq107_pin_vault_gate` (0) | Point | (1494.2748, −81.5791, 7.5671), `vault\mappins\sq107_vault_gate.w2l` chunk 1, inside the interior |
| 3.4 | 1073487 "Talk to the pig." | 526 | `sq107_vault_pig` (0) | Spawned | (1464.0315, −87.595, 7.6641), cached in `sq107_vault_pig.w2comm`, inside the interior |
| 4.0–4.2 | 531824, 531825, 531844, with no English text | Never | `sq107_fool`, `sq107_roaster`, `sq107_pin_vault_gate` | | A debug phase |

- Every static entity here is a `CGameplayEntity`. No `sq107` tag is in a `.w2qm` file, so this quest cannot be placed from the cooked cache at all.
- Three objectives outside the debug phase (2.1, 3.0, 3.2) have no Activate block in any graph.
- The quest has two ending descriptions, one with the fool alive and one with him dead, activated by different graph blocks (chunks 63 and 58).

**The demonstration quest.** `sq107` qualifies: it has objectives inside an interior. The rows marked above lie inside the interior area with picture `de25_treasure_vault`, recorded in `levels\novigrad\gameplay\minimap_triggers\caves_dungeons.w2l` chunk 231, whose bounding box runs from (1396.35, −129.01, 4.52) to (1561.36, −23.28, 13.90). The test for "inside" is: the same world, inside the bounding box including Z, and inside the `worldPoints` polygon. `sq107_pin_vault`, "Find the hog hut", falls outside the polygon and is therefore an outdoor point. This test was run against the 648 entity-kind interior areas only; over the whole game, 793 pins in 528 objectives of 151 quests have a static position inside one.

### Levels and descriptions

- **Level.** The journal shows "Suggested level N" for a quest (`journalQuestMenu.ws` lines 567–622): the label is the key `panel_item_required_level` (1086687), the level the row of `gameplay/globals/quest_levels.csv` whose first column is the quest's `baseName`. The tables are `;`-separated with a header (`Quest Name;Level`); each add-on adds its own through the `questLevelsFilePath` of its `CR4QuestDLCMounter` (`dlc/bob`, `dlc/ep1`, `dlc/dlc10`, `dlc/dlc12`, `dlc/dlc15`, `dlc/dlc3`), 355 names with a level above 1 in all. The game's loop keeps the last match; the extractor applies the add-on tables in `.reddlc` path order rather than the game's mount order, and does not report a same-name conflict (the later row wins silently). On this build no name is in more than one table and none is twice in one, so the order does not matter. A level of 1 or less shows nothing (line 617), so the atlas leaves it out. New Game+ adds its own offset, which the atlas does not. 344 of the 389 quests of the detail regions have a level; Velen and Novigrad 168 of 185.
- **Description.** The `CJournalQuestDescriptionGroup`'s `CJournalQuestDescriptionEntry` children, each a `description` string, in `order`, as the journal lists them. The first tells how the quest starts; the later ones are added as it goes, so the atlas shows them as spoilers. 1,469 entries; 409 quests have at least one; Velen and Novigrad 184 of 185. "Family Matters" has 9.
- **Places.** `CJournalPlace` holds 2 entries in the whole game; the places' own texts are the pins' `map_description_` keys (Display names).

### Counts

| Expansion | Main | Secondary | Contract | Treasure hunt | Total |
|---|---|---|---|---|---|
| Base | 77 (16 Story, 61 Chapter) | 137 | 33 | 59 | 306 |
| Hearts of Stone | 8 | 9 | 0 | 9 | 26 |
| Blood and Wine | 16 (6 Story, 10 Chapter) | 43 | 5 | 20 | 84 |

These counts include debug, demo and test quests: 8 quests have no English title and 23 are referenced by no graph.

| Expansion | Objectives with a static position | Spawned only | Pins, none resolved | No map pin | Total |
|---|---|---|---|---|---|
| Base | 1,289 | 691 | 141 | 259 | 2,380 |
| Hearts of Stone | 132 | 38 | 3 | 34 | 207 |
| Blood and Wine | 453 | 194 | 16 | 130 | 793 |

There are 684 phases.

### References and what was not verified

- Game scripts: `scripts\game\journal.ws` lines 13–14, 37–41, 51–52 and 61–65 for the native accessors; `scripts\game\gui\menus\journalQuestMenu.ws` lines 245–275, 628–646, 845 and 1157–1205; `commonMapManager.ws` lines 345–365, 608–616 and 619–650; `scripts\game\quests\quest_function.ws` lines 337, 1339, 1363, 6083–6101, 6105, 6129 and 6191; `scripts\game\gameplay\board.ws` lines 6–13, 30, 699 and 711.
- [CDPR quest nodes and journal map pins](https://cdprojektred.atlassian.net/wiki/spaces/W3REDkit/pages/6327742), listed under Primary references. No other web source was used.

Not verified:

- How the game turns a `mapPinID` into a position at run time; that is native code. The layer-entity rule is validated only against the cooked cache.
- Whether the game uses `cachedMapPinPosition` for a pin, and which story phase applies when.
- The default values (Story, `EJCT_Vanilla`, `EJMPT_Default`, enabled at startup, radius 0). They are inferred from omission and from the order of the script's `switch`, not read from a class definition.
- Why an objective's `world` is the area number plus one. It is measured, with one exception.
- Whether the game uses the journal's radius or the cache's where they differ.
- The mapping from the journal's pin type and quest type to the cache's `type`.
- Whether an objective with no Activate block can be activated from a script or a scene. Only graph journal blocks were searched.
- Whether graph branches and scene outputs exclude each other, and the graph walk beyond `sq107`.
- Starts for the 276 quests with no marker, and the 20 ambiguous and 44 unattached markers.
- Why 33 cache tags and 159 journal pins have no entity anywhere.
- Whether an interior area's polygon equals the walkable cave or building. It is the minimap's trigger region. Component-kind interiors were not part of the inside test.
- The game's mount order for add-on quest level tables: the extractor applies them in `.reddlc` path order and does not report a same-name conflict (`tools/extract/quest-levels.ts`).

## Merchants

Where each vendor and craftsman stands, what kind they are and which stock tables they sell from. Read on 2026-12-09 from build `5.0.0.1145604` by `tools/extract/merchants.ts`, in every detail region. Merchants are never placed in layers: no layer entity has a merchant template as its `template`. Each is spawned, by an encounter's spawn tree or by a community, at action points the world places.

### The templates

A merchant is a `.w2ent` with a `W3MerchantComponent` or a `W3CraftsmanComponent` (which extends it). The extractor finds them by a byte search for the two class names over every `.w2ent` (about 6 s), then parses each hit. 200 templates in this build:

| Kind | Templates |
|---|---|
| `Shopkeeper` | 73 |
| `Innkeeper` | 29 |
| `Blacksmith` | 26 |
| `Armorer` | 21 |
| `Herbalist` | 16 |
| `Alchemic` | 12 |
| `Hairdresser` | 9 |
| `WineMerchant` | 6 |
| `Enchanter` | 4 |
| `DyeMerchant` | 2 |
| `Cammerlengo` | 1 |
| `Archmaster` | 1 |

- **Pin type.** `mapPinType` (`EMerchantMapPinType`), default `EMMPT_Shopkeeper` when not stored, maps to the names of `GetMapPinType` (`scripts\game\components\merchantComponent.ws` lines 27–58): `EMMPT_Alchemist` is `Alchemic`, `EMMPT_DyeTrader` `DyeMerchant`, `EMMPT_WineTrader` `WineMerchant`, the others their own name. A craftsman with any `craftsmanData` entry at `ECL_Arch_Master` is `Archmaster` (`craftsmanComponent.ws` lines 17–29). The atlas keeps one pin type per template; `pinTypes` lists it as an array so a later reading can add more.
- **Craftsman.** `craftsmanData[] { type: ECT_*, level: ECL_* }`, as `{ type, level }` with the prefix dropped and `Arch_Master`/`Grand_Master` written `ArchMaster`/`GrandMaster`.
- **Stock.** The `containers[].name` of the template's own `CR4LootParam` chunks, distinct and sorted, empty names left out. These are loot table names (`<loot name>` in `def_loot_shops.xml` and the add-ons' shop tables), the `LootTableId` of the loot file; the extractor does not read the loot XML. Two templates (`q109_keira`, `zoltan_chivay`) name more tables in templates they include than in their own compiled parameters; the compiled ones are what the game loads, so only those are kept. 8 templates have no loot parameter.
- **Funds.** `CInventoryComponent.fundsType`, default `EInventoryFunds_Avg` (`inventoryComponent.ws` lines 102–125).
- **Name (M5).** 199 of the 200 templates store a `displayName` on their entity object (`W3MerchantNPC` 196, `CNewNPC` 4). It is worth showing: next to generic names ("Merchant", "Innkeep", "Herbalist") it holds personal ones ("Keira Metz", "Zoltan Chivay", "Hattori", "Fergus Graem", "Marquise Serenity"). The atlas ships it as the optional `nameStringId`. The game's own map pin shows only the type.

### Pin type labels

The map names a merchant pin by its type (`scripts\game\gui\menus\mapMenu.ws` lines 1308–1334), and the merchants file lists the label and description string of each type it uses (`pinTypes`):

| Type | Label | Description |
|---|---|---|
| `Shopkeeper`, `Blacksmith`, `Armorer`, `Hairdresser`, `Alchemic` | key `map_location_<type>` | key `map_description_<type>` |
| `Herbalist` | key `herbalist` | key `map_description_alchemic` |
| `Innkeeper` | string 175619 ("Innkeep") | key `map_description_shopkeeper` |
| `Enchanter` | key `panel_map_enchanter_pin_name` ("Runewright") | key `panel_map_enchanter_pin_description` |
| Any other (`Archmaster`, `WineMerchant`, `DyeMerchant`, `Cammerlengo`, `BoatBuilder`) | the `default` branch, lines 1388–1399: key `map_location_<type>` | key `map_description_<type>` |

All of them resolve in the English table; `Archmaster` is "Grandmaster Smith".

### Encounters

A layer entity `CEncounter` holds `creatureDefinition[]` (`CEncounterCreatureDefinition { definitionName, entityTemplate }`) and a `spawnTree`. The extractor walks the tree from its root by handle, since condition and AI chunks have no parent and are reached only through handles:

- `CSpawnTreeQuestNode.spawnPhases[]` are the encounter's quest phases, `CSpawnTreeQuestPhase { nodeName }`. The extractor records which comes first. Its initial activation is unverified.
- `CSpawnTreeConditionNode.conditions[]` gate their children: `W3FactCondition { fact, factValue, operator EO_* }`, `CSpawnConditionFact { fact, value, compare CF_* }` and `W3CreaturesGroupEnabledCondition { groupName }`; any other class is kept by its name.
- `CSpawnTreeTimetableEntry { begin, end }` (game seconds) gives the time slot of its entries.
- `CCreatureEntry` and `CSpawnTreeEntrySubDefinition` name a `creatureDefinition`; a `CCreaturePartyEntry`'s initializers apply to its members.
- `CSpawnTreeIncludeTreeNode.spawnTree` imports a `.spawntree`, whose `CSpawnTree` root has its own `rootNode` and `creatureDefinition[]`. 81 `.spawntree` files define a merchant creature, directly or through a tree they include.
- **Which definition an included tree uses (2026-12-14).** At each include, the atlas inherits the definitions in scope. The included tree supplies its own definition for each name it defines unless the inherited definition sets `override` (`CEncounterCreatureDefinition.override`, a `Bool`). An override travels through nested includes even if an intermediate tree omits the name. Each branch keeps its own lookup, so a node outside the include can still use the outer definition. Before 2026-12-14 the atlas always preferred the outer definition.
  - **The engine.** `witcher3.exe` (`bin/x64_dx12`) describes the property in its type data. `CEncounterCreatureDefinition` stores `m_definitionName` ("Unique creature definition name"), the entity template, `m_totalSpawnLimit`, `m_maxSpawnedAtOnce`, `m_forcedAppearance` and `m_override`, whose editor hint reads "Override creature definitions from included templates". So an encounter definition replaces an included template's only with the flag set. The scripts never read creature definitions; the lookup is native.
  - **The data.** Build 5.0.0.1145604 has 3,247 encounter definitions whose name an included tree also defines. 3,043 name the same template. Of the 204 that differ, the 4 with `override` are deliberate per-encounter variants: `drowner_lvl4__dead_level9_bosek` (`gr15b_boat`), `fogling_lvl1_level7` (`the_mire_01`), `wolf_lvl1__alpha` (`cp_poe_north`) and `hag_water_lvl2` (the winter White Orchard). The 200 without it look like copies the editor made when the tree was included and never refreshed. For example, Blood and Wine's trees moved their guards, citizens and craftsmen into `beauclair/` folders while the encounters keep the old paths.
  - **Kaer Trolde.** The castle encounter (`kaer_trolde_community/exterior.w2l`, `enc_com_kaertrolde_castle`) copies `armorer` as the crowd NPC `skellige_armorer.w2ent`, which has no merchant or craftsman component. `skellige_kaertrolde_castle.spawntree` defines it as `kaer_trolde_castle_armorer_01.w2ent`, a master armorer. Its own shop scene, `shop_kaer_trolde_castle_armorer_01.w2scene`, is played by `skellige_shops_and_craftsmen.w2phase`. The tree sends it to `kt_castle_armorer`, 3 to 5 m from the blacksmith, by day while `q206_berserkers_attack` < 1. The game names this shop: string 1114607 reads "You can get Skellige gear from the armorer at Kaer Trolde in Skellige.", and its stock is the DLC14 Skellige armour. The owner met the armorer there (2026-12-14) in a save without that fact.
  - **Novigrad main square.** The same rule turns 3 generic stalls of `novigrad_main_square.spawntree` into its fish, book and antique merchants, each with its own stock (`_store__LW_Novigrad_Merchant_Fish`, `_Book`, `_Antique`). String 1096463 names "a bookseller, has his shop in Novigrad's main square".
  - **Same rule for every creature.** The flag belongs to every creature definition, merchants and monsters alike, and no data shows an unflagged copy winning. Some unflagged copies look deliberate, such as Hindarsfjall's `wild_dog_lvl12` against the tree's `wild_dog_lvl1`; without the flag the engine uses the tree's (Monsters, Counts).
- The action point tags of an entry are those of every chunk reachable from it: `CSpawnTreeInitializerActionpointSpawner.spawner.tags` and `apTags` (`CSimpleActionPointSelector`, under `CSpawnTreeInitializerSmartWorkAI` → `CAINpcWorkIdle`).

An encounter in a layer of a group hidden at start (Collectibles, Hidden at start) adds the condition `HiddenLayer`; one stored with `enabled` false adds `DisabledEncounter`.

### Communities

A `.w2comm` (51 files, 81 merchant entries) lists `communityTable[].entities[].entityTemplate` and `storyPhases[] { storyPhaseName.tags, timetableName, cachedMapPinPosition }`. The timetable `storyPhaseTimetable[] { name, actionCategies[] { time, actions[] { layerName, actionCategories[] { apTags } } } }` names action point tags; `layerName` is `<layer>;<world folder>\<world>`. Each slot runs from its `time` to the next slot's. The merchants do not use the phases' spawn point tags or spawn quantities; the monsters do (Monsters, Communities).

A phase belongs to the worlds its own actions' `layerName`s name; a phase whose actions name no world falls back to the worlds of its whole file. One file often mixes regions: `keira_metz.w2comm` holds Velen (q104, sq101) and Kaer Morhen (q403) phases in one entry, and `zoltan_chivay.w2comm` adds the winter White Orchard of the epilogue (q504). Each region ships the phases placed in it.

### From a phase to a place

Each place where a tree or timetable puts the merchant to work is a phase, with the conditions on the way to it.

- **Day and night.** The day slot is the one that holds 12:00; an entry outside any timetable counts as day. The atlas uses the day's place, and the night's only when no day slot names a place: a community day slot with no tag and no layer places nobody, while an encounter's falls back to the encounter area.
- **Action point by tag.** The tags are looked up in the region's tag index (the one quests use). Places in the layer a community action names are preferred. When a tag is placed more than once, the position is the place with the smallest summed distance to the others (the medoid; in Velen the median spread is 0 m). The result is `ActionPoint { position, tag, layer, schedule }`, where `layer` is the depot path of the layer that places it, so the world shows (`levels/prolog_village_winter/...` is the epilogue's winter White Orchard).
- **Action point by layer.** A community action that names a layer and no tags places the merchant at the `CActionPoint` entities of that layer, the medoid when there are several: `ActionPoint { position, layer, schedule }` with no `tag`.
- **Cached.** A community phase with `cachedMapPinPosition` is `Cached { position, phase }` when its worlds (its own, or its file's) all lie in the region.
- **Encounter area.** An encounter entry with no action point tag at all is `EncounterArea { centre }`, the encounter's position.
- **Unplaced across regions.** A community source that no phase places, and that only its file's worlds tie to the region while that file also names other regions' worlds, is not shipped. It is one `merchant` row of the unresolved list for the whole atlas, referenced as `<file>#<entry>` (in this build `keira_metz.w2comm#4`, `q109_keira`, whose two phases have only a cached position and no timetable).
- **Unresolved.** Tags named but placed nowhere in the region are `Unresolved { reason: "tag-not-placed", tag }`; a phase that names layers but nothing in them places it, or names neither, is `Unresolved { reason: "no-position" }`. An unresolved phase whose worlds are all outside the region is counted as placed in another region, not shipped.
- **Same merchant (I4).** One NPC source is one merchant: an encounter's creature definition, or one template's entries in one community file together with its add-on twin. Each phase keeps its own `source`. Two rules here are the atlas's inference, not the game's:
  - **Add-on twin.** `x_ep1.w2comm` is taken as the twin of `x.w2comm` by file name alone. In this build the one pair, `whitebridge_herbalist_01`, has the same entry, template and phase name, with places about 4 m apart; it ships once.
  - **Shared action point.** Sources of one template whose default phases stand at the same action point (same layer, tag and position) are joined, on the reading that one NPC at a time works an action point; `actionPointManager.ws` shows no occupancy query, so this is native and unverified. The coverage counts them as "shares an action point with another source".

  Different encounters of one template at different action points stay separate, even a few metres apart.
- **Availability (I5).** A phase is `new-game` only when game data proves its conditions hold in a new game: every condition is a fact that holds at 0 (facts start at 0, `FactsQuerySum` in `encounterConditions.ws`). A phase with no conditions at all counts as `new-game` too. Every other phase is `story`: story phases, encounter quest phases (`EncounterPhase { phase, first }`, where `first` marks the phase listed first), hidden-at-start layers, disabled encounters, creature groups and other conditions. The conditions are always kept, so the interface can say what the merchant waits for.
- **Default phase (M2).** Phases are ranked: placed before unresolved; then `new-game` before `story`; then by name: the encounter's first quest phase, or a story phase named `default` or `<name>_default`, before other names, and names that begin with a quest code (`q`, `sq`, `mq`, `cg`, `th` or `e` and digits, such as `sq101_sex`) last; then the fewest conditions; then a base-game file before an add-on's; then source order. Only the first two steps rest on game data; the rest is the atlas's choice of which phase to show first. The first is the merchant's location, `conditions` and `availability`; the other placed phases, without repeats, are `alternatives`, each with its own. Unresolved alternatives are dropped and counted. The name order only picks which phase leads; it never makes a phase `new-game`.
- **Indoors.** An `ActionPoint` or `Cached` position inside an interior floor, by the floor rule pins, herbs and containers share (`floorAt` of `RegionInteriors`, `locateOnPicture` within 0.12 m), gets `interior { instanceId, floorId }`.
- **Quest graphs and scenes (M3).** Templates that no encounter or community in an extracted region spawns are counted, not shipped: those a `.w2quest` or `.w2phase` names, directly or through a `.w2scene` it plays, then those only a scene names (import tables, matched by a text search for `.w2ent` and `.w2scene` paths). Quest graphs name these vendors through scenes, not templates; how a quest spawns them is not read. These are quest vendors with no fixed place.

IDs are `<region>/<pinType>/<template basename>`. Merchants sharing that base get `~1`, `~2` and so on in source order. For one encounter the definition name breaks ties, then the defining tree's depot path, with the encounter's own definition first.

### Counts

Build 5.0.0.1145604, every region a detail region (the `merchants` rows of the coverage report and the merchants files):

| Region | Merchants | By kind | By location | New game | Indoors | Alternatives |
|---|---|---|---|---|---|---|
| Velen and Novigrad | 127 | Shopkeeper 73, Herbalist 12, Innkeeper 12, Blacksmith 9, Armorer 7, Alchemic 5, Hairdresser 5, Enchanter 4 | ActionPoint 115 (112 day, 3 night), EncounterArea 8, Cached 2, Unresolved 2 | 55 | 37 | 168 |
| Toussaint | 63 | Shopkeeper 17, Innkeeper 10, Armorer 9, Blacksmith 6, Herbalist 6, WineMerchant 6, Hairdresser 3, Alchemic 2, Archmaster 2, Cammerlengo 1, DyeMerchant 1 | ActionPoint 61, EncounterArea 2 | 5 | 23 | 28 |
| Skellige | 52 | Shopkeeper 20, Blacksmith 11, Herbalist 6, Innkeeper 6, Armorer 4, Alchemic 3, Hairdresser 2 | ActionPoint 48, EncounterArea 2, Unresolved 2 | 30 | 12 | 21 |
| White Orchard | 12 | Herbalist 3, Shopkeeper 3, Armorer 2, Blacksmith 2, Innkeeper 2 | ActionPoint 11, EncounterArea 1 | 1 | 4 | 4 |
| Kaer Morhen | 2 | Alchemic 1, Armorer 1 | ActionPoint 2 | 0 | 1 | 8 |
| Isle of Mists, The Spiral, Vizima | 0 | | | | | |
| Total | 256 | Shopkeeper 113, Innkeeper 30, Blacksmith 28, Herbalist 27, Armorer 23, Alchemic 11, Hairdresser 10, WineMerchant 6, Enchanter 4, Archmaster 2, Cammerlengo 1, DyeMerchant 1 | ActionPoint 237 (234 day, 3 night), EncounterArea 13, Unresolved 4, Cached 2 | 91 | 77 | 229 |

- **NPC sources** (`merchants`). 263 found, 256 emitted: 7 share an action point with another source of the same template (Velen 5, White Orchard 2), such as `crossroads_barkeep` and `prologue_smith`, each spawned both by an encounter and by a community at one point.
- **Phases** (`merchant-phases`). 690 found, 485 shipped as defaults or alternatives; 130 placed in another region (Kaer Morhen 95, White Orchard 25, Velen 8, Skellige 2), 75 alternatives without a place (Velen 38, White Orchard 21, Kaer Morhen 10, Skellige 5, Toussaint 1). 14 shipped phases are placed by layer (2 defaults, 12 alternatives).
- **Availability.** 91 defaults and 2 alternatives are `new-game`; 165 defaults and 227 alternatives depend on the story. 75 defaults carry a fact condition.
- **Unresolved defaults** (4). Tag not placed: `dimun_trader_01` (`dimun_trader_01_ap`) and `ferlund_trader_01~1` (`brokvar_innkeeper_01`) in Skellige, `toderas_village_trader_01` in Velen. No position: `q309_olivier_no_shop` in Velen, whose action names a Novigrad layer that places no action point. One more `merchant` row has no region: `keira_metz.w2comm#4` (`q109_keira`), unplaced across regions as above; its template counts as "spawned, no phase placed in an extracted region".
- **Templates** (`merchant-templates`). 191 of 200 shipped; 1 spawned with no phase placed in an extracted region (`q109_keira`), 4 named by a quest graph (through a scene the graph plays, such as `roches_camp_quartermaster_01` in `novigrad_shops_and_craftsmen.w2phase`), 1 only in scenes, 3 in no encounter, community, quest graph or scene. These reasons are written only when every region is a detail region; otherwise the row has one reason, "not shipped, and not every region was scanned".
- **Conditions** on shipped phases: 230 story phases, 166 facts, 161 hidden layers, 78 encounter phases, 25 disabled encounters, 5 creature groups. An encounter with one unnamed quest phase adds no condition.
- **Stock.** 150 distinct loot tables; 6 merchants have none. One name, `_store__LW_DLC_Enchanter`, has no `<loot>` definition in the game's loot files; `validate-dist` reports every other stock name that the loot file does not define, when the build has one (`UNDEFINED_STOCK`).

### Reproduce

Extract every region, then count from the output:

```sh
pnpm run extract --game-root "<game root>"
node --input-type=module -e '
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
const read = (file) => JSON.parse(readFileSync(file, "utf8"));
const atlas = read("public/atlas.json");
const tally = (values) => Object.fromEntries([...values.reduce((m, v) => m.set(v, (m.get(v) ?? 0) + 1), new Map())]);
for (const region of atlas.regions) {
  const manifestFile = join("public", region.manifest);
  const { files } = read(manifestFile);
  if (files.merchants === undefined) continue;
  const { merchants } = read(join(dirname(manifestFile), files.merchants));
  console.log(region.id, merchants.length, tally(merchants.map((m) => m.pinType)), tally(merchants.map((m) => m.location._tag)),
    "indoors", merchants.filter((m) => m.interior).length, "alternatives", merchants.reduce((n, m) => n + m.alternatives.length, 0));
}
const coverage = read(join("public", atlas.coverage));
console.log(coverage.sources.filter((row) => row.family.startsWith("merchant") && row.region === undefined));
console.log(coverage.unresolved.filter((row) => row.kind === "merchant"));
'
```

The template census, from the repository root:

```sh
node --input-type=module -e '
import { openGame } from "./tools/extract/game.ts";
import { readMerchantSources } from "./tools/extract/merchants.ts";
const game = openGame(process.argv[1]);
const { templates, trees, communities, inScenes, inQuestGraphs } = readMerchantSources(game);
const kinds = new Map();
for (const t of templates.values()) kinds.set(t.pinType, (kinds.get(t.pinType) ?? 0) + 1);
console.log(templates.size, kinds, [...templates.values()].filter((t) => t.displayName !== undefined).length,
  trees.size, communities.length, new Set(communities.map((c) => c.source.depotPath)).size, inScenes.size, inQuestGraphs.size);
game.close();
' "<game root>"
```

### References and what was not verified

- Game scripts: `scripts\game\components\merchantComponent.ws`, `craftsmanComponent.ws`, `inventoryComponent.ws` and `scripts\game\gui\menus\mapMenu.ws` lines 1308–1334 and 1388–1399.
- Not verified: how the game picks among action points with one tag, and the community's spawn points; which story phase is active when (story phases are never `new-game`); that the first quest phase of an encounter is active at the start, which is plausible but inferred (`first` records the order, not a claim); whether creature group conditions hold; the default-phase order after availability (names, fewest conditions, base before add-on), which is presentation, not a game rule; the add-on twin match by file name; the shared action point join (one NPC per action point); `CSpawnConditionFact` with no stored `compare` is read as equal, which is native and inferred; whether the cached position is the one the game shows. Quest bonus stock (`ActivateQuestBonus`) and restocking are not read, and the stock is the tables, not what a shop rolls.

## Monsters

Where the monsters live: one spawn per guard area of a world-layer encounter whose creatures join a bestiary entry, and one at the encounter for its other creatures (monsters plan, `docs/superpowers/plans/2026-12-11-monsters.md`, B1, B2 and section 1.2 as amended on 2026-12-12), and one per place of a community entry whose entity joins one (lane M5). Read on 2026-12-11 from build `5.0.0.1145604` by `tools/extract/monsters.ts`, in every detail region. No monster is placed in a layer as an entity: encounters, communities, nests' encounters and quest graphs spawn them all. Graphs help identify guardians’ quests but supply no spawn positions.

### Encounters

The walker is the merchants' (Merchants, Encounters), moved to `tools/extract/spawn-tree.ts` with a predicate for which definitions it collects: here, a template the bestiary's kill rule joins to an entry (Bestiary). The encounters it walks are those whose own definitions, or a `.spawntree` their layer imports, name a joined template.

- **Creatures.** The atlas resolves each node's definition by the include rule in Merchants, Encounters. Plan B1 also counts unused definitions that join a bestiary entry. Examples include an entry with no stored `creatureDefinition` (`th1009_wolf_set`) and the unused deer and wolves of `sk31_castle_village`. A replaced definition never contributes an unused spawn. If another branch actually uses that definition, its occurrences still count with their own conditions.
- **Entries.** One per joined entry, in definition name order: `level` the lowest template level the join gives, `levelMax` the highest when they differ, `limit` the summed `totalSpawnLimit` when every definition of the entry stores one, and `respawns: true` in its place when a definition stores 1,000 or more (`RESPAWNS_LIMIT`, below).
- **Spawn limit (2026-12-14).** `totalSpawnLimit` is a `Uint16`. Of the 9,513 stored values on build `5.0.0.1145604`, in every encounter layer and `.spawntree` the walker reads, 9,287 are 1 to 50; then 100 (181), 300 (5), 1,000 (25) and 34,463 (15). 34,463 is 99,999 cut to 16 bits (99,999 − 65,536): a designer's "no limit", which only the Spiral's endregas store (`q311_monster_desert_spawn.w2l`, definitions `spikey`, `tailed` and `worker`), and which summed to "Up to 103,389 in all" on their card. The 1,000s are `q305`'s replacer bandits, which join no entry. A definition at 1,000 or more makes its entry `respawns` (owner, 2026-12-14, "do all"), so the card says it respawns and no count. Of the 727 spawn entries with a limit in all regions, 1 changes: `spiral/Encounter/q311_endriagas_encounter`'s endregas; the next highest are the q704 Emperor of Toussaint's 100 and one entry at 50.
- **Conditions.** Each node path to a creature is a phase with the conditions on the way, the encounter's own first (`HiddenLayer`, `DisabledEncounter`). The spawn shows one: proven for a new game first, then the most neutral names, then the fewest conditions (the merchants' default phase, M2, without the place). Its time slot becomes `TimeSlot { begin, end }` in game seconds, unless it starts and ends at one time. A creature no node names has the encounter's conditions alone. `availability` is the merchants' rule I5 over the conditions without the time slot.
- **World.** A region's spawns come from one world: the folder of the region's first area in the area table (Regions) whose world file has the region's name. White Orchard's is `prolog_village` (`AN_Prologue_Village`, area 4), so the winter epilogue's `prolog_village_winter` (area 8) gives no spawn, as it gives no feature pin and the atlas has no winter map; its encounters are copies of the village's, most at the same position. The Spiral's folder is `the_spiral`, so the folder is read from the area, not from the region's name. The skipped encounters are a `monster-spawns` row, "in another world of the region than the map's".
- **Guard areas.** A creature entry, its party or a `CSpawnTreeDecoratorInitializersList` above it names the area its creatures guard: `CSpawnTreeInitializerGuardArea.guardAreaTag`, in `initializers` or `topInitializers`. A deeper one replaces an outer one unless the outer sets `overrideDeepInitializers`, as the living world's encounters do over the generic tag of the template they include (`gf_poe_02`'s `gf_ga_02_water_hag` over `water_hag_level_5.spawntree`'s `lw_ga_water_hag_group1`). The area is a layer entity carrying the tag with a `CAreaComponent` or `CTriggerAreaComponent`, in the map's world, whose position lies in the encounter's trigger area box (`findAreasInEncounter`); the nearest to the encounter when several do, then layer path and chunk. Generic `lw_ga_*` tags repeat across encounters, so the box decides.
- **Position and area.** A spawn per guard area stands at the area entity's position, `across` the diagonal of its area's `boundingBox`. The creatures with no guard area, or with one no area in the box carries, and every definition no node names, make one spawn at the encounter's own position, `across` the first `CTriggerAreaComponent`'s `boundingBox` diagonal. Both are world metres over X and Y, rounded to 10. Each spawn keeps the phases of its own creatures' paths, so a living-world branch shows its own `CreatureGroup`.
- **Floor.** `floorId` by the floor rule pins, herbs and containers share (`floorAt` of `RegionInteriors`).
- **Nests.** A `CMonsterNestEntity` links an encounter by `linkedEncounterHandle`, an entity handle whose GUID is the encounter's `idTag` GUID, else by `linkedEncounterTag`, one of its tags. The nest's pin is the nest pin within 1 m of it (`NEST_METRES`, as containers own theirs); the spawn's `nest` is that pin's feature ID, the lowest when several nests link one encounter.
- **Guarded Treasure.** Owner, 2026-12-13, “can we also show what monster is on guarded treasure? in this card, like image, level name etc.” For each `BossAndTreasure` pin the extractor applies the rule below to the spawns on the pin's mapped floor (none for a pin without one), and for a pin on a floor that gets no guardian that way, to the spawns with no floor; a spawn on another floor never matches. A guard area's spawn often has no floor where its chest has one: on build 5.0.0.1145604 four chests on a ruin's upper level (`ep1_poi_35_mp`, `sk27_mp`, `sk37_mp`, `poi_san_b_06_mp`) stand 6–23 m from their own guard area, whose spawn has none. Among those candidates it takes the spawns whose guard area's unrounded XY bounding box contains the pin, edges included, and links the one nearest the pin and any other within 10 m of that distance (`GUARDIAN_SPREAD_METRES`). An encounter's trigger box alone does not qualify. Linking every covering area gave 17 of 80 pins on build 5.0.0.1145604 extra groups from passing packs whose wide areas also cover the chest (`km_poi_leshy`'s wolves 46 m away beside its leshen 5 m away, four groups at `nml_mp_cp11`); the 10 m keeps two guards that both stand at the chest, as at `sk26_mp` (a cyclops 1 m and earth elementals 0 m away). If no guard area covers the pin, the nearest encounter or community spawn in the region within 50 m in XY wins, including exact ties. The region-wide 50 m check below, before filtering by floor, found a nearby spawn for 79 of 80 pins. Using the box first also accounts for the distant centre at `sk151_mp_skl`. Both rules infer guardians from position, so a broad box or a nearby unrelated spawn can give a false match. A spawn's optional `guards` lists the linked feature IDs in order, since one area can cover several pins. The `monster-guardians` coverage row counts pins found, pins linked at least once and pins with neither match. On build 5.0.0.1145604 all 80 pins link: 77 to one spawn, `sk26_mp` and `nml_mp_bm3` to two, and `nml_mp_cp11` to three (cyclopses and a griffin 14 m away, wolves 18 m).
- **A guardian's quest.** Owner, 2026-12-14, ruling “B”: a guardian whose presence hangs on a quest keeps its row, with a line naming the quest and when (docs/ui.md, section 6.28, Guarded Treasure). `guardQuestOf` in `tools/extract/monsters.ts` reads the guardian spawn's conditions (its default phase, as the card's) and `guardianQuestReader` in `tools/extract/guardian-quests.ts` names the quest. A `HiddenLayer` whose layer path has a `quests` folder with a folder or file under it that starts with a quest code (`questCode`: `levels/novigrad/quests/sq108_master_blacksmith/griffon_nest/encounter/sq108_griffon.w2l`) says “during” that code. A `Fact` whose name starts with a quest code, has `completed`, `done` or `finished` as a whole word of its `_`-separated name, and is tested as set (`>= n` or `= n` with n ≥ 1, `> n` with n ≥ 0) says “after” it (`sq108_griffin_completed >= 1`, `mq2048_finished_ursten >= 1`). Left unsaid: a fact tested as unset (`= 0`, `< 1`), a fact without a quest code (`poe_bar_a_post_active`), a fact of another word, which may mark a step rather than an end (`sq108_griffon_contract`), a layer outside a `quests` folder (living world, the Wine Wars stages), and every other condition; two different codes, even within one layer path, or both “during” and “after” leave the quest out. The code names a quest by `journalsByCode` (Quest items). Where several journals share it, only those are kept whose own graph files, the `.w2quest` and `.w2phase` files with a folder or file name of that code, hide the guardian's layer (`CQuestLayersHiderBlock.layersToHide`, a folder matched from the start of the path relative to `levels/<world>/`) or set its fact (`CQuestFactsDBChangingBlock.factID`), each block given to its quests by `ownQuestAttribution`. The hider, not the shower, because the quest whose end removes the guardian is the one it is there during: Master Armorers' graph shows the `griffon_nest` layers and the griffin contract's graph hides them once the griffon is dead. One journal with a title is the quest; none or several leave the line out. The spawn stores it as optional `guardQuest` (`quest`, `titleStringId`, `when`: `during` or `after`; since 2026-12-14), only on a spawn with `guards`.
- **Guardians' quests on build 5.0.0.1145604.** Of the 84 guardian spawns of the 80 treasures, 10 have a `Fact` or `HiddenLayer` condition; 5 guardians of 4 treasures get a line, 2 “during” and 3 “after”: `sk23_mp`'s drowners (`mh203_trigger_guard_beach`), during Contract: Muire D'yaeblen; `poi_gor_a_08_mp`'s (`poi_gor_a_08_ga`, `q704_done`), after Tesham Mutna, the one of `q704`'s six journals whose graph sets the fact; `nml_mp_cp11`'s Volcanic Griffon (`sq108_enc_griffon`), during Contract: The Griffin from the Highlands, and its Cyclops (`lw_cp11_common_ga`), after it, `sq108`'s two journals narrowed to the contract by the layer it hides and the fact it sets; `hs22_mp_nml`'s (`lw_hs22_ga`, `mq2048_finished_ursten`), after From a Land Far, Far Away. The other five name no quest code: `lw_ww6_bel_ga` (a layer of `living_world/wine_wars/stage_1`), the three `poe_bar_a_post_0*_ga` (`poe_bar_a_post_active >= 1`, and `poi_bar_a_02_switch = 1` on one) and `poi_ved_a_07_ga` (`poe_ved_a_post_active = 0`).
- **IDs.** A guard area's spawn is `<region>/Encounter/<guard area tag>`; the encounter's own is `<region>/Encounter/<first tag>`, else the entity GUID; each encoded as a feature's tag, `~n` in layer path and chunk order when several share one, reported in the coverage's `collisions` with kind `Encounter`. The guard area spawns of one encounter share its `source`; the nest link applies to each.

Rulings:

- A guard area places its creatures — the encounter's position is where the game anchors a trigger area that spans up to 1.8 km (`encounter_gf_poe_01`), while a guard area is where the branch's creatures stand and fight; one pin per encounter put `gf_poe_02`'s water hag 446 m from the Guarded Treasure `gf202_mp_nml` it guards 6 m away — cost if wrong: an encounter's creatures show at several pins where the game keeps them in one place.
- Only an area inside the encounter's trigger area box counts — `lw_ga_*` tags repeat in every living-world encounter, and the initializers set `findAreasInEncounter` — cost if wrong: 134 of 2,704 creature paths stay at the encounter (Skellige 60, Velen 37, Kaer Morhen 34, Toussaint 3).
- The guard area's tag is the spawn's ID tag — it names the place in the game's own words — cost if wrong: 61 groups of 252 spawns share a generic tag and carry `~n`, which a patch that adds an encounter would shift.

### Communities

The community reader is the merchants' (Merchants, Communities), `readCommunityMerchants` with a template test: here, a template the kill rule joins. 775 entities in 442 `.w2comm` files join, one per table entry (no joined entry holds a second entity), with 950 story phases; they reach 99 entries.

- **Phases and places.** Each phase is placed as the merchants place it (From a phase to a place): `Cached` when the phase's worlds all lie in the region, else its timetable's action points. 481 of the 876 placed phases have no timetable at all, so the merchants' rule places none of them; such a phase stands at its `spawnPointTags`, looked up in the region's tag index, at the spawn point nearest its `cachedMapPinPosition` (the medoid when it has none, 6 phases). The cached position lies on a spawn point in most cases (median 0 m); 41 placed phases stand more than 20 m from it. Placed by spawn point 481, cached 230, action point 165.
- **One spawn per entry and place.** The phases of one table entry that stand at one position are one spawn, which shows one of them by the encounters' default phase; phases at other positions are other spawns. `across` is 0 and there is no nest.
- **Conditions.** The phase's story phase names as `StoryPhase`, and `HiddenLayer` when the action point's or spawn point's layer is hidden at start. A phase with no name has no condition and counts as `new-game` by the merchants' rule I5 (31 spawns). No time slot is kept: the timetable's slot only picks the place, the day's as for merchants.
- **Quantity.** `storyPhases[].spawnTimetable[].quantity`: a phase whose slots all store 0 spawns nobody and is skipped (23, the `mq1005_monsters_wave_*` and q704 files); otherwise the largest stored quantity is the entry's `limit` when every phase at the place stores one (100 spawns).
- **World.** Only the region's map world places, as for encounters: a phase whose worlds are known and none is the map's is skipped before any lookup, even when its action point tags repeat in the map's world, and the tag index and the action points are those of the map's world. White Orchard's winter world drops 2 phases.
- **IDs.** `<region>/Community/<file name>`, `~n` in file, entry and place order when several share one (kind `Community` in `collisions`; 183 groups).
- **Coverage.** The `monster-community-phases` rows count the phases that belong to the region: placed, "nothing places it in the region" (its worlds are the region's, but no action point or spawn point is placed), "in another world of the region than the map's" and "its spawn timetable spawns nobody". 42 of the 950 phases belong to no region: they name no extracted region's world and no spawn point of theirs is placed in a map world. No entry ships in two regions.

Rulings:

- Spawn points place a phase without a timetable — 481 of the placed phases have none and the spawn point is where the community puts the creature; its cached position lies on one at a median of 0 m — cost if wrong: 41 phases stand at a spawn point more than 20 m from the game's cached map pin position (Toussaint 25, Velen 11, Skellige 4, Kaer Morhen 1).
- One spawn per table entry and place — a spawn has one position, and a monster whose story phases move it stands at each place — cost if wrong: such a monster shows several pins a few metres apart (`bart_the_troll` 5 within 20 m); 81 entries have more than one place (Velen 38, Toussaint 23, Skellige 16, Kaer Morhen 3, White Orchard 1).
- A phase of a known world other than the map's is skipped before any lookup — the winter epilogue's phases share action point tags with the village's, and the merchants' rule would put them on the village's points — cost if wrong: a phase whose actions name another region's world but which spawns here would be lost; none in this build (the counts are the same without the rule).
- Quantity 0 spawns nobody — the wave files keep slots at 0 beside their spawning ones — cost if wrong: 23 phases (21 in Velen, 2 in Toussaint) are missing pins.
- An unstored quantity gives no `limit` — the default is not in the files, as an encounter's `totalSpawnLimit` — cost if wrong: 728 community spawns show no count where the game spawns one.
- A stored limit of 1,000 or more means the encounter respawns (Encounters, Spawn limit) — the gap from 300 to 1,000 holds no value, and 99,999 is the only one above, cut to 16 bits — cost if wrong: an entry whose designer meant a real count of 1,000 or more would read as respawning; none joins an entry in this build.
- No time slot on a community spawn — the timetable's slot picks the place, not when the creature exists — cost if wrong: a creature present only at night shows no time.
- The file name is the ID's tag — the names say which quest or place (`mh102_young_arachas_lair_01`), and one file is one quest's — cost if wrong: 589 of 828 IDs carry `~n`, which a patch that adds an entry or a phase to a file would shift.

### Counts

The table records the 2026-12-12 baseline for build 5.0.0.1145604 with every region a detail region, including guard areas, cloaks and quest copies. The 2026-12-14 changes to included trees follow the table. Counts come from the `monster-spawns`, `monster-guard-areas`, `monster-community-phases` and `monster-nests` rows and the monsters files.

| Region | Encounters | Encounters with a spawn | Spawns | Paths placed at a guard area | Nests | Nests linked | Community phases placed | Community spawns |
|---|---|---|---|---|---|---|---|---|
| Velen and Novigrad | 565 | 278 | 602 | 973 of 1,010 | 29 | 16 | 401 of 427 | 395 |
| Skellige | 358 | 248 | 508 | 820 of 880 | 5 | 4 | 207 of 208 | 194 |
| Toussaint | 218 | 107 | 311 | 389 of 392 | 15 | 6 | 229 of 237 | 216 |
| White Orchard | 154 (64 in the winter world) | 46 | 50 | 77 of 77 | 3 | 3 | 21 of 23 | 14 |
| Kaer Morhen | 49 | 45 | 124 | 296 of 330 | 0 | 0 | 49 of 49 | 39 |
| Isle of Mists | 1 | 1 | 9 | 18 of 18 | 0 | 0 | 8 of 8 | 8 |
| The Spiral | 1 | 1 | 1 | 0 of 0 | 0 | 0 | 5 of 5 | 5 |
| Vizima | 1 | 0 | 0 | 0 of 0 | 0 | 0 | 0 | 0 |
| Total | 1,347 | 726 | 1,605 | 2,573 of 2,707 | 52 | 29 | 920 of 957 | 871 |

- **Cloaks and quest copies (2026-12-12).** The joins of The kill rule and the templates add 4 encounter spawns and 43 community spawns (47 placements): the cloaked bruxae and alp of Toussaint (`poi_dun_b_08_ga`, `poi_gor_b_04_ga`, `enc_com_coronata_vineyard`, the `q701` and `q704` communities), `mq1006`'s nekkers, Him (`q203`, 7), the Godling (`q301` and `godling_johnny`, 22, no level as they are friendly), Pesta (`q106`, 6), the Whispess (3) and Dettlaff's vampire form (3). 4 entries gain a region: Pesta, Godling, Him and Witches. Before: 1,601 encounter spawns from 723 encounters, 828 community spawns, 876 of 908 phases.
- **Guard areas.** 1,605 spawns from 726 encounters (1,601 from 723 before the cloaks). Guarded Treasure pins (`BossAndTreasure`) with no monster spawn within 50 m: 15 of 80 before the guard areas (Kaer Morhen 2, Skellige 4, Toussaint 4, Velen 5), 1 after. `sk151_mp_skl` lies inside its sirens' 470 m guard area, whose centre is 115 m away. `poi_dun_b_08_mp`'s guardian, `bruxa_cloaked_mid.w2ent` in guard area `poi_dun_b_08_ga` 1.7 m from the chest, joined no entry until 2026-12-12; it now joins the Bruxae as `bruxa_mid.w2ent`, level 44, limit 1. Monster nests with none within 50 m: 3 of 47 before, 0 after. Guard area spawns' `across`: p10 40 m, median 100 m, p90 280 m.
- **Included trees' own definitions (2026-12-14).** With the include rule in Merchants, Encounters, 728 encounters have a spawn instead of 726. They produce 1,608 spawns instead of 1,605. The number of creature paths placed at a guard area (`monster-guard-areas`) rises from 2,573 to 2,575. The Velen monsters file gains 3 spawns: the camp dogs of `enc_com_nml_nilfgaardian_camp`, `enc_com_nml_pontar` and `nml_pontar_dogs_area`. Their trees name `guard_dog.w2ent`, which joins the Wild Dog entry, where the encounters copy the plain `dog.w2ent`. 34 more change their creature, level or spawn limit (Velen 19, Skellige 8, Toussaint 7). Examples: the `tm5` wraiths go from level 7 to 16, `cp_poe_north`'s wild dogs from wolves to wild dogs, the `lw_shipwreck_drowners_ga` drowners to drowned dead at level 18, and Hindarsfjall's wild dogs from level 13 to 1: the encounter's unflagged copy names `wild_dog_lvl12`, its tree `wild_dog_lvl1`. With enemy upscaling on, both show max(base, P) (Bestiary, Level, Enemy upscaling), so the level a player meets differs only with upscaling off or below level 13.
- **Encounters (2026-12-11).** The original walker found 723 encounters with a spawn, or 768 of the plan's 778 including the winter world. Counting definitions alone with the same join gave 770. The original walker discarded two included monsters in favor of the encounters' own copies. The 8 less than the plan's measurement follow from the join, which reaches 70 entries where the plan's research reached 66 (Bestiary). The winter world held 45 spawns and 2 nests.
- **Per encounter, before the guard areas (2026-12-11).** The bullets from here to IDs counted one spawn per encounter.
- **Areas.** `across` p10 90 m, median 300 m, p90 920 m; every spawn has a trigger area.
- **Entries per spawn.** Median 1, p90 4, max 19; 87 spawns show a level range, 508 a spawn limit. Levels 1 to 49. The spawns reach 70 entries.
- **Conditions.** 386 spawns are `story`: 183 in a hidden-at-start layer, 132 disabled at start, 96 with an encounter phase, 57 with a fact. 62 have a time slot. 61 stand on an interior floor; 27 carry a nest pin.
- **IDs.** 570 spawns are named by a tag, 153 by their GUID. 4 groups of 8 spawns share an ID base, all by tag in Skellige; the 16 other groups were the winter world's copies of White Orchard's encounters.
- **Communities.** 828 spawns from 707 table entries; 797 are `story`, 321 stand on an interior floor, 418 in a layer hidden at start. Together with the encounters the spawns reach 110 entries, 40 of them through communities alone (plan section 1.4 counted 43 with the research join); 110 of the bestiary's 130 entries list a region. Hearts of Stone's communities give 39 Velen spawns, Blood and Wine's all 211 in Toussaint.
- **Payload.** Monsters files, raw, encounters and communities: Velen and Novigrad 380 KB, Skellige 246 KB, Toussaint 186 KB, Kaer Morhen 51 KB, White Orchard 33 KB. Encounters alone were 160, 136, 65, 28 and 25 KB. With traits, drops and the guard areas (2026-12-12): 828, 579, 494, 143 and 47 KB; with the cloaks and quest copies 852, 586, 503, 143 and 47 KB, from 631, 421, 344, 85 and 45 KB before the guard areas.

### Reproduce

Extract every region, then count from the output:

```sh
pnpm run extract --game-root "<game root>"
node --input-type=module -e '
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
const read = (file) => JSON.parse(readFileSync(file, "utf8"));
const atlas = read("public/atlas.json");
const coverage = read(join("public", atlas.coverage));
console.log(coverage.sources.filter((row) => row.family.startsWith("monster-")));
console.log(coverage.collisions.filter((row) => row.kind === "Encounter").length);
console.log(coverage.collisions.filter((row) => row.kind === "Community").length);
for (const region of atlas.regions) {
  const manifestFile = join("public", region.manifest);
  const { files } = read(manifestFile);
  if (files.monsters === undefined) continue;
  const { spawns } = read(join(dirname(manifestFile), files.monsters));
  const count = (test) => spawns.filter(test).length;
  console.log(region.id, spawns.length, "community", count((s) => s.source._tag === "Community"),
    "story", count((s) => s.availability === "story"),
    "nest", count((s) => s.nest), "floor", count((s) => s.floorId),
    "slot", count((s) => s.conditions.some((c) => c._tag === "TimeSlot")));
}
'
```

### References and what was not verified

- Game scripts: `npc.ws` for the kill rule (Bestiary); the encounter conditions as for merchants (Merchants, References).
- Not verified: how the engine finds a guard area (`findAreasInEncounter`): the atlas takes the tagged area inside the encounter's trigger area box; that a deeper guard area initializer replaces an outer one that does not set `overrideDeepInitializers`; that a creature stands in its guard area rather than at its waypoint spawner's spawn points (`CSpawnPointComponent` tags, which the atlas does not read; at `gf202` they lie 1–10 m from the area's position). That a community spawns its creature at a spawn point of the phase's tag, and which one when a tag repeats; that a `spawnTimetable` slot of quantity 0 spawns nobody and what an unstored quantity spawns; that a community phase with no name is active in a new game; that the engine spawns a definition no node names (an entry with no stored name, or a definition the entries never use), which plan B1 counts; that the bounding box of the trigger area is in world space, inferred from the encounter's position lying inside it in 761 of 778 cases (plan section 1.2); which phase of an encounter with several is active, as for merchants; whether the winter epilogue's encounters differ from the village's in more than their copies.

## Gwent

Every Gwent card, the decks the game deals, the characters who play and where each card comes from. Read on 2026-12-09 from build `5.0.0.1145604` by `tools/extract/gwent.ts` and written once for the whole atlas to `data/gwent.<hash>.json` (`GwentFile`). The players' pins are features of pin type `GwentPlayer` in each region's features file, so the filters, search and feature card treat them like any other pin.

### Cards and decks

- **Which files.** `gameplay/items/def_gwint_*.xml` and each add-on's twin (`GWENT_FILES`), the base game's first; a name defined again takes the later definition. Three files on this build hold definitions: `def_gwint_cards_final.xml`, `def_gwint_battle_king_cards.xml` (the leaders) and `def_gwint_decks.xml`.
- **A card** is a `<card>` with an `index`: `name`, `index`, `title` (the name key, through `useKey`), `faction_index` (`F_NEUTRAL`, `F_NORTHERN_KINGDOM`, `F_NILFGAARD`, `F_SCOIATAEL`, `F_NO_MANS_LAND` shipped as `Monsters`, `F_SKELLIGE`), `power` and `<type_flags>` (`TYPE_*`; `TYPE_KING` is `Leader`). A card with no name, a number that is not whole, an unknown faction or an unknown flag is a `gwent-card` row and not shipped (none on this build).
- **Card item.** The `item` attribute, or `gwint_card_<name>` when it is empty or absent, which is how `def_item_gwint.xml` names them. `card.item` is shipped when an item file defines it or a loot table names it; 200 of 228 cards have one.
- **Loot items.** A card item that a loot table names but no item file defines is added to the loot file as category `gwint`, named by the card's title. This resolves 5 `loot-item` rows (`dun_banner_medic`, `poor_infantry2`, `poor_infantry3`, `siegfried`, `stennis`).
- **A deck** is a `<deck_collection name>`: the first `leaderCard` its decks name, and the cards they list (a `gwint_card_` prefix is dropped). Its faction is the leader's, or else the faction most of its cards share. A game that deals a name no collection defines is a `gwent-deck` row: `Nml_Medium` on this build. `validate-dist` checks every game's deck against the shipped decks and allows only that one (`UNDEFINED_DECKS`).
- **Faction names** are the keys `gwint_faction_name_*` (`gwintCardDefinitions.ws`).
- **Origins.** `gameplay/globals/card_sources.csv` is the almanac's table, `CardName;OriginArea`, one row per copy (`FindCardSources` in `inventoryComponent.ws`). It names the card item and an area code. The almanac script also reads `Source` and `OriginQuest` columns, which this build's file does not have, so only `origins` (area and copies) is shipped. 169 cards have a row.

### Gwent card art

Each card's `picture` attribute names its face art, `gameplay/gui_new/icons/gwint/<picture>.png` in the texture cache (`CardTemplate.imageLoc` in `deck_builder.swf`). `tools/extract/gwent-art.ts` writes it twice under `data/gwent/`: the full picture as lossy WebP at quality 80, and a small one 72 px wide (twice the 36 px it is shown at) at quality 85, each named by its content hash; `GwentCard.picture` names both. Two cards with one picture share the files. A picture the cache lacks or cannot decode is a `gwent-art` row of the unresolved list (none on this build).

- **Card text.** The card's quote is its `description` key. Its ability is the key the deck builder's card view picks (`CardTemplate.tooltipString`): a leader's by its first effect, a unit's by its first matching effect, with the title the same key plus `_title`. The card view's words (faction, type, strength, ability, range and the type names) are the game's keys in `GwentFile.labels`. Since 2026-12-14 `agile` is `gwint_card_tooltip_agile_title` ("Agile"), the title of the agile ability, which heads the checklist's agile units (docs/ui.md section 6.23); the game names no card type or row for them.

| Measure | Build 5.0.0.1145604 |
|---|---|
| Cards with a picture (`gwent-art` found); with files | 228; 228 |
| Files | 216 large (308 × 444) and 216 small (72 × 104): the 228 cards use 216 pictures |
| Bytes | large 5,184,118 (24 KB each on average); small 577,842 (2.7 KB) |
| A Gwent player's card (Haddy, Velen) | the small art of its cards: 1 request, 2,644 B; opening a card loads its large art, 22,144 B |
| A merchant's card with Gwent cards in stock | 5 small arts, 11,708 B |

### Gwent card faces

Since 2026-12-14 each card carries `face`, the parts the game's deck builder draws on it (`CardSlot.updateCardData` in `gameplay/gui_new/swf/gwint/deck_builder.redswf`), and the parts are UI elements of that movie (`tools/extract/ui-elements.ts`, `GWENT_CARD_PARTS`; docs/ui.md section 6.23, Card face).

- **`face`.** `cardFace` in `tools/extract/gwent.ts` ports `CardTemplate.getTypeString`, `getPlacementTypeString` and `getEffectString`. `badge`: none for a leader (index 1000 or more), `Hero` for a hero, else the frame named by the card's first special effect (`horn`, `clearsky`, `frost`, `fog`, `rain`, `dummy`, `scorch`, `mushroom`, `storm`), else `Default`. `row`: `RangedMelee` for a melee and ranged creature, else `Melee`, `Ranged` or `Siege`; none for a card that is no creature. `ability`: the icon of the card's first effect in the game's order, `agile` for an agile unit without one; none otherwise.
- **Parts.** Five banners (`mcFactionBanner`; Neutral has an empty frame), eleven badges (`mcPowerIndicator`), four row icons (`mcTypeIcon`), twelve ability icons (`mcEffectIcon1`) and the two text boxes (`mcDesc`, hero and default), 34 `gwent*` symbols. Each is the child of `CardSlotRef`'s frame `normal` at the frame label the game picks, placed where the deck builder state puts it (`place`), in the card's box (`box`), written per ratio as SVG or, for a bitmap fill, WebP.

### Games

A game is a `CGwintMinigame` in a `CQuestGraphMinigameBlock` of a `.w2quest` or `.w2phase` graph: `deckName`, `difficulty` (`EGDM_*`) and `forceFaction` (`GwintFaction_*`; `Neutral` means none, as in `deckBuilderMenu.ws`). A graph is read only when its bytes contain `CGwintMinigame` or one of the reward functions.

- **Opponent (the atlas's inference).** The game block stores no opponent. The extractor walks back from the block through the graph's connections, up to 8 steps, and stops at each block that plays a scene (`scene` or `targetScene`). If none is met, it takes the scenes before the enclosing phase block, then every scene of the same graph. Each `CStorySceneActor` of those scenes names a voicetag and a template. Geralt is left out (`player.w2ent`, `geralt_player.w2ent` or the voicetag `GERALT`), and so are props, whose template is under `items/`. The opponent is the voicetag in the most scenes, then the one with the most dialogue lines in them (`CStorySceneLine`, by its `voicetag`), then the first voicetag by name. All templates with that voicetag are the opponent's. A game where several voicetags tie on scenes gets `opponentInferred: true`, and its card calls the opponent likely. 52 games are inferred, all from a single scene, 30 of them the butler's tournament games in Toussaint.
- **The inferred picks checked by hand.** q704's ScoiaTrader game goes to the match girl (17 lines; Syanna has 9). Of the cg700 tournament games, ScoiaTournament2 goes to the herald (4 lines), NilfTournament2 and NMLTournament2 to the Ofieri player (7 and 4) and SkelTournament2 to the noble (4). q602's Halflings game goes to `q602_halfling_gwent_3` (11 lines; before, Shani won on actor order). q603's Gambler game goes to `q603_gambler` (20 lines; Vimme Vivaldi has 17). sq701 goes to Le Papillon (10) and q001's academic game to the Novigrad nobleman (30). Lines show who talks, not who deals, so these remain guesses.
- **Rewards.** From each output socket whose name matches `success` or `won`, the walk goes forward, up to 8 steps. It passes a `CQuestPhaseOutputBlock` to the matching output of its phase block and stops at another game block. Each `CQuestScriptBlock` it meets that calls `AddItemQuest`, `AddItemQuestExt` or `GiveSpecificGwentCardViaMerchantQuest` gives every card whose item one of its parameters names. `GiveMerchantRandomGwintCardToPlayerQuest` sets `randomReward`: a random card from the opponent's merchant list.
- **Only cards for the player.** `AddItemQuest` and `AddItemQuestExt` give to their `targetTag`; `GiveSpecificGwentCardViaMerchantQuest` always gives to the player. A block whose `targetTag` is not `PLAYER` gives no card a source, after a win or anywhere else. Each is a `gwent-reward` row naming the cards and the target.
- **Quest.** A journal reference belongs to the innermost graph that holds it and to no graph around it (`ownQuestAttribution`). A game takes the quests of the innermost graph around its block that names a quest itself, so a quest that a sibling phase names does not reach it. It is shipped only when exactly one quest claims it. The earlier rule let a reference claim every graph around it: 17 games took a quest they do not belong to, 14 merchants of `nml_shops_and_craftsmen` with SQ108, Olgierd's and Shani's default games with mq6002, and one Q001 officer.
- **Quest names.** `quests` lists every quest a game or card source names with its journal title, as some, the card-game quests `CG: Innkeepers` ("Gwent: Playing Innkeeps") and `CG: Old Friends` ("Gwent: Old Pals"), have no region. A quest without a title would show "A quest without a journal title"; none on this build.
- **Players.** Games whose opponents share a template are one player's. The player's ID is the first template's file name (with `~n` when two players share it), and the name is the first template's `displayName` that is in the English table.
- **Loose games.** A game with no actor in any of those scenes keeps its rewards in `games`. Since nothing says who deals it, it gives no card a source. Two on this build, the `cg700_card_game` test quests.

### Where a card comes from

`sources` is a tagged union, sorted by kind and then by key:

- `Won { player, deck }`: a player's game rewards the card.
- `Stock { table, merchants }`: a stock table of a shipped merchant names the card's item, with the merchants that stock it.
- `Container { table }`: a shipped container's loot table names it.
- `Quest { quest?, graph }`: a reward block of a quest graph that no win reaches gives it to the player.

Cards no source names are the starter decks, the leaders and the cards only a random reward gives.

### Players on the map

The players' templates go through the merchants resolver (`resolveMerchants`), as `GwentPlayer` templates with the spawn trees (`spawnTreesFor`) and communities that spawn them. The rules of From a phase to a place apply unchanged. A pin stands at the default phase's `ActionPoint` or `Cached` position or `EncounterArea` centre; an `Unresolved` phase is a `gwent-player` row. A template that no region places is a `gwent-player` row for the whole atlas, written only when every region is a detail region. Feature IDs are the resolver's, `<region>/GwentPlayer/<template name>`; each `~n` is listed as a collision of kind `GwentPlayer`. The pin is the atlas's white fanned deck (`docs/ui.md` section 7.4).

- **One pin per character.** A pin and a shipped merchant of the same template whose default position is less than 1 m away horizontally are one character at one point (`pairMerchants`); the pair is in the player's `merchants`. The app hides that Gwent pin while the merchant's pin type is shown, and the merchant's card shows the Gwent games; with the merchant's layer off the Gwent pin shows, and its card adds the cards that merchant sells and the kind of trade (`src/gwent/pairing.ts`).
- **Paired merchants on the pin.** A paired Gwent pin lists its merchants as `pairedMerchants` in `features.json` (absent before 2026-12-12 and for an unpaired pin), the same merchants as the player's pairs for that pin, so the map hides the duplicate before `gwent.json` loads; `tools/validate-dist.ts` checks both against `gwent.json`.

### Counts

Build 5.0.0.1145604, every region a detail region:

| Measure | Count |
|---|---|
| Cards (`gwent-cards`) | 228 read, 228 shipped |
| Decks (`gwent-decks`) | 56 |
| Games (`gwent-games`) | 188 found, 186 shipped; 2 have no deck name (`mq1028`, `sq310`) |
| Opponents (`gwent-opponents`) | 184 of 186 games; 2 loose |
| Inferred opponents (`gwent-opponents-inferred`) | 52 of 184 |
| Players | 139, with 148 pins; 154 sources found, 4 without a position, 2 sharing an action point |
| Pins per region | Velen and Novigrad 76, Skellige 33, Toussaint 30, Kaer Morhen 5, White Orchard 3, Vizima 1, Isle of Mists 0, The Spiral 0 |
| Pins at a merchant of their template | 108 pins of 101 players; 40 pins stand alone |
| Quest reward blocks (`gwent-quest-rewards`) | 12; 7 give the card to the player |
| Quests named (`quests`) | 24, each with a title |
| Cards with a source (`gwent-card-sources`) | 124 of 228 |
| Cards by source kind | Won 42, Stock 75, Container 8, Quest 7 |
| Loot tables that name a card (`gwent-card-tables`) | 31; 28 drawn from by a shipped merchant or container |

- **Players placed in no region on 2026-12-09, before the included-tree fix:** `dimun_trader_01`, `kaer_trolde_castle_armorer_01`, `kaer_trolde_general_store_01`, `rannvaig_fish_trader_01`, `roches_camp_quartermaster_01`, `toderas_village_trader_01`.
- **Players with an unplaced default phase:** `skellige/GwentPlayer/dimun_trader_01`, `skellige/GwentPlayer/ferlund_trader_01~1`, `velen-novigrad/GwentPlayer/nml_boat_maker~2` (a night tag) and `velen-novigrad/GwentPlayer/toderas_village_trader_01`.
- **Rewards handed to someone else** (`gwent-reward`): `zoltan` to `q001_academic_book_container` (`bugfixing_phase`), `fringilla`, `natalis` and `isengrim` to `q310_wh_officer` (`q310_pregeels_new`), and `isengrim` to `sq310_zeds_mobster_1` (`sq310_dangerous_game`). `isengrim` and `zoltan` lose their only source; `fringilla` keeps a container and `natalis` another quest reward.
- **One template's `displayName`** (string 163363) is not in the English table. The player takes the name of its next template, and only names the table has are marked, so the string is not reported.

- **The Gwent cards panel** (`docs/ui.md` section 6.23) lists all 228 cards: Skellige 31, Nilfgaard 42, Monsters 46, Northern Realms 40, Scoia'tael 43, Neutral 26. 174 have a source, 124 their own and 50 only a random reward; 169 of them have a place on the map. `emhyr_silver`, `eredin_silver`, `iorveth` and `natalis` are quest rewards whose quest has no region, and `mysterious_elf` is won from a player with no pin. 54 have no source: 28 have no item (the starter Northern Realms cards, the copper leaders, the GOG cards, `cow_czart`, the transformed vildkaarls and `Crach_an_Craite`), 26 have an item nothing gives (the Skellige clan cards, the gold leaders, `olgierd`, `roach`, `toad`, `zoltan`, `isengrim`, `hjalmar`, `siegfried`, `stennis` and others).

### Reproduce

```sh
pnpm run extract --game-root "<game root>"
node --input-type=module -e '
import { readFileSync } from "node:fs";
import { join } from "node:path";
const read = (file) => JSON.parse(readFileSync(file, "utf8"));
const atlas = read("public/atlas.json");
const gwent = read(join("public", atlas.gwent));
const tally = (values) => Object.fromEntries([...values.reduce((m, v) => m.set(v, (m.get(v) ?? 0) + 1), new Map())]);
console.log(gwent.cards.length, gwent.decks.length, gwent.players.length, gwent.games.length);
console.log(tally(gwent.cards.flatMap((card) => [...new Set(card.sources.map((source) => source._tag))])));
console.log(tally(gwent.players.flatMap((player) => player.features.map((id) => id.split("/")[0]))));
const coverage = read(join("public", atlas.coverage));
console.log(coverage.sources.filter((row) => row.family.startsWith("gwent")));
console.log(coverage.unresolved.filter((row) => row.kind.startsWith("gwent")));
'
```

### References and what was not verified

- Game scripts: `scripts\game\gameplay\gwint\gwintManager.ws`, `gwintCardDefinitions.ws`, `scripts\game\gui\menus\deckBuilderMenu.ws` and `scripts\game\components\inventoryComponent.ws` (`FindCardSources`), and the quest functions `GiveMerchantRandomGwintCardToPlayerQuest` and `GiveSpecificGwentCardViaMerchantQuest`.
- Not verified: the opponent rule, which is the atlas's inference from the scenes around a game; the tie-break; whether a win socket name always means a win; that a reward block no win reaches is given by the quest; and which card a random reward gives, which depends on the merchant's list at the time.

## Search index

**Gear for my level** (2026-12-13). The search writer joins the shipped loot and crafted item IDs to the definitions already in memory. The optional `gear` on a weapon or armour row carries the main attribute, optional armour class and piece, fixed range and, for generated items, base including the item's own value, per-level range, bounds and bonus. Other sword damage, including the base and per-level damage of generated abilities, contributes to required level only. `ep1` and `sabre` keep the extra reductions. A ranged item uses its bounds and bonus when found or crafted. A merchant bypasses them, generating at the player's level through two higher, capped at 100. Outside a range, generation uses the player's level before the quality reduction. Crossbows use the `attack_power` multiplier when present and required level otherwise. The last `GetItemLevel` threshold is strictly above 1.9. Every higher multiplier gives 32 before the usual reductions, so a quality 5 crossbow without EP1 requires level 29. The generated base already includes the definition's main stat, so the page adds only the per-level contribution.

Definitions of one slot and name share the widest fixed range and only a unanimous class. Different rules or values travel as `variants` with their qualities so the page tests rarity and level separately for each definition, using the row's quality when a definition lacks one. Only qualifying definitions contribute to the displayed ranges. The best guaranteed stat determines the rank and the quality used for ties and name colour. Coverage counts search rows in `gear`, `gear-light`, `gear-medium`, `gear-heavy` and `gear-disagreements`, and armour definitions in `gear-untagged` and `gear-multiple-tags`. The fixture export has two gear rows (a sword and a crafted crossbow), zero in each other count. The uncompressed search file grows from 8,149 to 8,243 bytes (+94). These are fixture measurements only.

`tools/extract/search.ts` reads back the files the extraction has just written and writes `data/search.<hash>.json` (`SearchFile`), which the field loads on its first use from any page (`docs/ui.md` section 6.4). It reads no game file of its own and names only string IDs the other files ship, so the browser builds its MiniSearch index from the page's own string table, in any locale. The rules are in `tools/extract/search-index.ts`, which has no Node imports so the browser tests build their indexes with it.

| Part | What it holds |
|---|---|
| `regions` | The regions in the atlas's order; every `region` field is an index into it |
| `spots` | Where a result opens: per region, every pin (`Pin`), every merchant at its default phase or, when that phase has no place, its first placed alternative (`Merchant`, `sel` `<merchant id>/phase/<n>`), the notable containers that always hold an item and the containers a Gwent card's loot table names (`Container`), and one spot per herb kind at its first plant (`Herb`, with the kind's plant `count`) |
| `quests` | One row per quest ID, at its first region, placed by its first start that has a point, else by its first objective that has one, in play order (since 2026-12-12) |
| `items` | One row per item name, its places as spot indexes in three lists by how each gives it: `sold` by the merchants whose stock tables give it, `found` in the notable containers (or the pins that show them) that always hold it, and `picked` from the herbs that give it; `mayHold`, the containers a nest or treasure pin owns (or those pins) whose tables can draw it, less its `found` spots (absent when none); `crafted`, the rows of the diagrams and formulae that craft it (absent when none). An item only a diagram or formula gives is a row with three empty lists and its `crafted`, its icon and quality taken from the craft. Gwent card items are left to `cards` ; each row also carries the Items tab's facts (below) |
| `cards` | The Gwent cards someone gives: `won` from a player (the paired merchant's spot when the player's pin stands at a merchant, Gwent, Players on the map), `sold` by a merchant, `found` in a container or the pin that shows it, and `quests` that reward it, and `random: true` for a random card (below). A card nobody gives and no random reward may give is left out |
| `kinds` | The merchants' trade names, by pin type |
| `random` | The spots of the players whose game has `randomReward`, a random card's places in its item view (`docs/ui.md` sections 6.22 and 6.23); a player at a merchant is the merchant's spot |
| `itemLabels` | The words of the Items tab's filters (`docs/ui.md` section 6.25): `categories`, each used category with the type word of its first item, and `rarity`, each quality with the loot's rarity word |

- **Nearest named place.** Each spot and quest names the nearest signpost or harbour of its region by horizontal distance (`near`), other than itself. A harbour less than 500 m from a signpost of the same name is the signpost's destination (`docs/ui.md` section 7.6): it gets no spot of its own.
- **How a place gives a thing** is the list that names it, never the spot's kind: the schema checks that `sold` names only merchants, `found` and `mayHold` only containers and pins, `picked` only herbs, and `won` only players and merchants, so the page's "Sold by", "Found in", "Picked at" and "Won from" follow the data.
- **A container a pin shows** is that pin's spot: a notable container whose first pin is a map pin, such as a treasure hunt's hoard or a bandit camp's chest, gives its items `found` in the pin ("Found in Hidden Treasure").
- **A name is an item's or a card's.** The item view resolves a name to the item first, so the schema refuses a card whose name string ID an item row has (`card N shares its name with an item`); none does on build 5.0.0.1145604 (175 cards, 1,958 item rows). A card only a quest rewards (4 of them) opens in the region of its quest, the most quests first (`itemHome`).
- **One character, one spot.** A Gwent player whose pin stands at a merchant of its template is that merchant; the player's pin gets no spot.
- **A random card** is one whose `origins` name the area `Random`: `card_sources.csv` marks exactly the 52 cards of `GiveMerchantRandomGwintCardToPlayerQuest`'s list that way (51 cards; `fire_elemental` is on the list and also sold). Its row carries `random: true`, also when nothing else gives it, and the item view lists every `random` spot for it, so the random players need no copy per card.
- **Crafted from** comes from the item tooltip shards (Item tooltip, above): each diagram or formula with a row of its own adds its row to the row of the item its craft names, matched by name string ID. A craft of itself and a craft of a Gwent card are left out. The item view lists these diagrams and pins none: a diagram has its own places (`docs/ui.md` section 6.22).
- **Browse facts** (`category`, `level`, `levelMax`, `setTag`, `expansion`) come from the item tooltip facts of the row's name. A name several definitions share takes the first category and set, the lowest `level` and the highest `levelMax`; a diagram takes the level and set of the item it crafts, so a set's diagrams sort with its pieces; an item without tooltip facts takes the crafted facts of a diagram that makes it, then its loot category. `setTag` is the definition's first tag among the eight set tags (`BearSet`, `GryphonSet`, `LynxSet`, `WolfSet`, `RedWolfSet`, `ViperSet`, `VampireSet`, `NetflixSet`), and `expansion` the definition's folder (`dlc/ep1` Hearts of Stone, `dlc/bob` Blood and Wine).
- **Categories the tab folds.** The page lists 23 categories by name and folds every other category into `misc`, the game's "Other": the type words of the rest are unusable as filter labels (`horse_bag`'s is a sentence, `misc` and `usable` both read "Other", `other` reads "Currency", `horse_saddle` and `horse_blinder` have none).
- **Not rows**: quest rewards and drops from creatures are not places in this file, so an item only those give has no row; and 21 crafted names have no row because no diagram that makes them has a place. The Items tab lists those from the item catalogue (Item catalogue) and says how to get them from the loot file's tables (Loot givers).
- **Random loot is not a place**: a container's possible contents are draws from a pool, so only the items it always holds are `found` in it. The one exception is a container a pin owns (Container loot, Notable, `PinnedByGame`): a monster nest or a treasure pin is a place the player goes to, so what its template's tables can draw is `mayHold` there, and the page says "may be in", never "found in". What those tables always give, by the item view's own rule (`contentsOf` in `src/data/loot-contents.ts`: parameters taken with the others, tables without a chance below 100, entries whose odds are `Guaranteed`), is `found` there, also when it is no quest item or relic (since 2026-12-12; on build `5.0.0.1145604` that moved 108 places of 40 items from `mayHold` to `found`, 611 to 719 `found` places, 146 to 254 of them in a pin). An entry whose quantity is at most 0 gives nothing and is no place, for a merchant's stock too. A hollow tree's or beehive's container is linked to its pin by another rule and is left out. Since 2026-12-12.
- **A New Game+ diagram** (Item catalogue, Static lists) gets a row of its own that copies its base diagram's `found` and `mayHold` and names the base row in `ngPlusOf`, since the game swaps it in only in containers. A diagram whose base has no container place, or that has a row already, is left as it is. Since 2026-12-12.
- **Positions** are rounded to 0.1 m. A spot without a position (a merchant the game never places) opens its region with the selection only.
- **No coverage row.** The `search` row counted its own output as found and as emitted, so it measured nothing and was removed (2026-12-12).

### Counts

Build 5.0.0.1145604, every region a detail region:

| Measure | Count |
|---|---|
| Spots | 2,266: 1,694 pins, 254 merchants, 154 containers, 164 herb kinds |
| Spots per region | Velen and Novigrad 1,000, Skellige 563, Toussaint 396, White Orchard 164, Kaer Morhen 105, Isle of Mists 26, The Spiral 8, Vizima 4 |
| Spots with a position but no named place | 35 (regions without signposts, such as The Spiral and Vizima); 4 spots have no position |
| Quests | 389; 14 have no named place (no start or objective with a point, or no signpost in the region); 144 of the other 375 are placed by an objective, 158 had no named place before 2026-12-12 |
| Items | 1,602 names: 1,329 with a place, 273 only crafted; 429 crafted from a diagram or formula (438 links). 18,265 places that give one: 17,766 sold, 335 found (133 of them in a pin: 109 treasure hunts, 18 bandit camps, 3 hideouts, 1 each of spoils of war, a boss's treasure and a rescued town), 164 picked; 32 items are picked, 310 found |
| Gwent cards | 173: 41 won, 75 sold, 8 found, 6 quest rewards; 51 marked `random`, 50 of them given by nothing else |
| Random-card spots | 76, all merchants: Velen and Novigrad 46, Skellige 29, White Orchard 1 |
| Items tab facts (2026-12-11) | 415 rows with a level; 138 gear rows only crafted, of 317 gear rows; categories crafting_schematic 284, alchemy_recipe 154, misc 125, crafting_ingredient 107, book 106, edibles 93, alchemy_ingredient 85, steelsword 72, potion 65, junk 63, armor 60, upgrade 57, silversword 47, boots 45, pants 38, gloves 37, oil 36, petard 24, key 23, horse_saddle 14, horse_blinder 11, secondary 11, dye 10, bolt 7, crossbow 7, horse_bag 7, tool 6, mask 4, usable 2, other 1, trophy 1; sets Griffin 60 (30 of them diagrams), Bear 56, Cat 54, Wolf 54, Manticore 10, Viper 8; base 1,246, Hearts of Stone 77, Blood and Wine 279 |
| File size | 806,519 bytes, 123,454 gzipped (level 9); 129,240 at gzip's default level (before the Items tab facts, 2026-12-11: 745,428 and 117,887; before the random cards, 2026-12-10: 737,674 and 116,756; before `crafted`, 2026-12-09: 693,179 and 110,449) |

### Reproduce

```sh
pnpm run extract --game-root "<game root>"
node --input-type=module -e '
import { readFileSync } from "node:fs";
import { gzipSync } from "node:zlib";
const atlas = JSON.parse(readFileSync("public/atlas.json", "utf8"));
const raw = readFileSync("public/" + atlas.search);
const search = JSON.parse(raw);
const tally = (values) => Object.fromEntries([...values.reduce((m, v) => m.set(v, (m.get(v) ?? 0) + 1), new Map())]);
console.log(raw.length, gzipSync(raw, { level: 9 }).length);
console.log(tally(search.spots.map((spot) => spot._tag)), search.quests.length, search.items.length, search.cards.length);
console.log(search.cards.filter((card) => card.random).length);
console.log(tally(search.random.map((spot) => search.regions[search.spots[spot].region])));
console.log(search.items.filter((item) => item.crafted).length, search.items.filter((item) => item.sold.length + item.found.length + item.picked.length === 0).length);
'
```

### References and what was not verified

- The rules are the atlas's own, built on the merchants, Gwent, loot and quest sections above.
- Not verified: that the nearest signpost by straight-line distance is the place a player would name; a quest is placed by its first start only, so a quest that starts in two places names the first.

## Completion files

`tools/extract/completion.ts` reads back each region's features, notable containers, quest index and merchants, as the extraction has just written them, and writes two files that `atlas.json` lists (`completion`, `completionKeys`). The world view's figures (`docs/ui.md` section 6.21) come from them without a region file. The grouping rule is `completionKeys` in `src/data/completion.ts`, which has no Node imports: the extractor writes with it, the browser counts with it, and `tools/validate-dist.ts` recomputes both files from the region files with it and reports any difference.

| File | What it holds |
|---|---|
| `data/completion.<hash>.json` (`CompletionFile`) | Per region, per group, the total: the number of distinct progress keys |
| `data/completion-keys.<hash>.json` (`CompletionKeysFile`) | The same groups with the progress keys they count (`feature:…` for pins and merchants, `container:…`, `quest:…`), so found counts need only the player's progress |

- **Groups** count distinct keys from the rows described in `docs/ui.md` section 6.5: a pin type's features under its category (`categoryOf`), a pin standing for a notable container under the container's key, every quest of the region's index under its journal type, the notable containers no pin stands for, and the merchants with a position. Herbs and All containers have no badge and are left out.
- **Two pins, one container** count once per completion group. Legend badges count both pins (owner, 2026-12-12, D5).
- **Pin tags** (`tags`, from 2026-12-11): per region, `[progress key, sourceTag, pin type]` for every pin of a type a save gives evidence for (save-sync plan, section 4), under the key the pin's mark is stored by, so a pin that owns a nest's loot carries the nest's `container:` key. A save joins against the pins with them and loads no features file. Container tags are not written: the join needs every container, so it reads the full containers files anyway.
- **Checked at build**: `tools/validate-dist.ts` recomputes both files from the shipped region files with the same rule and reports a region whose groups or pin tags differ, a region listed twice, and one file without the other.

### Counts

Build 5.0.0.1145604, extracted on 2026-12-10:

| Region | Total | Groups |
|---|---|---|
| Velen and Novigrad | 1,209 | General 144, Exploration 199, Buffs 37, Other 424, hidden 29, Main 43, Secondary 85, Contracts 20, Treasure hunts 37, Notable 66, Merchants 125 |
| Skellige | 663 | General 82, Exploration 193, Buffs 28, Other 180, hidden 5, Main 14, Secondary 43, Contracts 9, Treasure hunts 21, Notable 40, Merchants 48 |
| Toussaint | 472 | General 60, Exploration 140, Buffs 27, Other 74, Main 15, Secondary 42, Contracts 5, Treasure hunts 20, Notable 26, Merchants 63 |
| White Orchard | 157 | General 12, Exploration 21, Buffs 10, Other 82, Main 4, Secondary 6, Contracts 1, Treasure hunts 4, Notable 5, Merchants 12 |
| Kaer Morhen | 93 | General 6, Exploration 18, Buffs 5, Other 5, hidden 29, Main 9, Secondary 5, Treasure hunts 4, Notable 10, Merchants 2 |
| Isle of Mists | 10 | Other 10 |
| The Spiral | 8 | Buffs 1, Other 6, hidden 1 |
| Vizima | 4 | General 1, Other 1, Main 2 |
| Whole game | 2,616 | |

| Measure | Value |
|---|---|
| Coverage row (`completion`) | 2,616 found and emitted |
| Totals file | 2,133 bytes, 449 gzipped, 335 brotli |
| Keys file | 168,563 bytes, 45,851 gzipped, 35,690 brotli |

One file of keys and totals together would have put the 45 KB on every first visit; split, a visitor with nothing found loads 449 bytes.

### Reproduce

```sh
pnpm run extract --game-root "<game root>"
node --input-type=module -e '
import { readFileSync } from "node:fs";
import { gzipSync } from "node:zlib";
const atlas = JSON.parse(readFileSync("public/atlas.json", "utf8"));
for (const path of [atlas.completion, atlas.completionKeys]) {
  const raw = readFileSync("public/" + path);
  console.log(path, raw.length, gzipSync(raw, { level: 9 }).length);
}
const totals = JSON.parse(readFileSync("public/" + atlas.completion, "utf8"));
for (const { region, groups } of totals.regions)
  console.log(region, groups.reduce((sum, group) => sum + group.total, 0), groups.map((group) => group.group + " " + group.total).join(", "));
'
```

## Save files

The layout of the PC `.sav` files of save versions 64, 66 and 68, as `src/saves/` reads them. Read on 2026-12-10 from the owner's 55 saves, written by builds up to `5.0.0.1145604`; checked again on the same 55 files with `decodeSave`. The saves are personal data: only counts are recorded here, and the fixtures (`tools/fixtures/save.ts`) are written from values in the tests.

### File

Every multi-byte number is little-endian.

| Offset | Size | Meaning |
|---|---|---|
| 0 | 8 | `SNFH` `FZLC` |
| 8 | u32 | chunk count, 1 to 64 |
| 12 | u32 | header size, 3,084 in every save of versions 64, 66 and 68 inspected (55 files) |
| 16 | 12 × count | per chunk: compressed size, decompressed size, the file offset where the next chunk starts (0 after the last) |
| header size | | the chunks back to back, up to the last byte of the file |

**Chunks.** Each chunk is one raw LZ4 block, with no frame and no checksum, decoded by `src/saves/formats/lz4.ts` (hand-written, D10). Every chunk but the last decompresses to exactly 1,048,576 bytes. Version 64 saves with a body under 1 MiB have one chunk. The bodies inspected run from 731,975 to 5,731,042 bytes.

### Body

| Where | Meaning |
|---|---|
| 0 | `SAV3`, then u32 save version (68), u32 game version (29), u32 resource version (164) |
| 16 | `BS`/`VL`/`OP`/`SS` records in tree order |
| end − 6 | u32: the file offset of the variable index |
| end − 2 | `SE` |

The body stores positions as **file offsets**: body offset plus header size. Just before the variable index sit four tables:

- `RB`: the root index. A u32 count, then per root a u16 name and a u32 file offset. The newest save has 34 roots.
- `NM` `MANU`: the string table. A u32 count, a u32 0, then per string a u8 length and the ASCII bytes. Name indexes are 1-based. The newest save has 8,930 names. Four zero bytes follow the last string.
- `ENOD`: a u32 file offset of `NM`, then a u32 file offset of `RB`.
- `SC`: the variable index. A u32 count, then per variable a u32 file offset and a u32 size, up to end − 6. A `BS` record's size spans its children. The newest save has 89,823 variables; the index is not in offset order, and no two variables share an offset.

A block's children follow one another with no gap, so the decoder steps from a child to the next by the child's size in the index. About 3,900 entries point inside `VL` values (the fields of a `Vector` and the like) and are never reached that way.

**Records.**

- `BS`: a u16 name.
- `VL`: a u16 name, a u16 type, then the value. Its size comes from the index.
- `SS`: a u32 size of the payload (the index counts the 6 bytes before it too), then a nested stream that the index does not enter. A nonempty stream begins with `SXAP` and the same three u32 as `SAV3`, followed by:
  - `BLCK` has a u16 name, a u32 byte count and that many bytes of children.
  - `AVAL` and `PORP` have a u16 name, a u16 type, a u32 byte count and that many bytes of value.
  - `ROTS` has no name. A u32 gives the size of the nested `SXAP` stream. The reader skips the stream and checks the four bytes `STOR` that follow it.
- A `PORP` of a `handle:` type holds 9 bytes (a u8, a u8, a u32, the u16 class name, a u8) and then a CR2W property list. Each property has a u16 name, a u16 type and a u32 size that includes the four bytes of the size itself. A size of 8 therefore leaves four bytes for the value. A u16 name of 0 ends the list. The level manager and each equipment slot use this list layout.

The reader visits indexed streams in file order inside `universe`. Each stream it visits must agree with the index about its payload size. It enters `BLCK` children at their record boundaries. Bytes spelling `PORP` inside a value or a separate `ROTS` stream cannot identify the enclosing store. Unknown names are skipped by size, and every header and value must fit its enclosing list.

The first `PORP levelManager` identifies Geralt's store by name. The player reader checks its type and reads the handle. The inventory and recipe readers look up their own properties independently, including in nested blocks. A bad type index on a property therefore costs only the part using it. A bad record size that prevents reaching another required field also makes that field unreadable. The reader never guesses where the next record starts.

**Values.**

- `Bool`, `Uint8`: 1 byte.
- `Int32`, `Uint32`, `Float`: 4 bytes. `Uint64`: 8 bytes.
- `String` (versions 66 and 68): a u8 header, then the bytes. Bit 7 set means one byte per character, and the low 7 bits are the length. No string the atlas reads lacks bit 7.
- `StringAnsi` (version 64 only, in place of `String`): a u8 length, then the bytes, which end with a NUL. The NUL is stripped; a `String`'s bytes are kept as they are.
- `CName` and enums: a u16 name index.
- `CGUID`: 16 bytes, written in the atlas as four little-endian u32 in upper-case hex joined by `-`, the extractor's `readGuid` form.
- `IdTag`: a u8 dynamic flag, then a `CGUID`.
- `Vector`, `EulerAngles`: 1 byte, then per field a u16 name, a u16 type and an f32, ending with a u16 0.

### Blocks the atlas reads

The counts are from the newest save.

| Data | Path | Layout | Newest save |
|---|---|---|---|
| Playthrough | `saveInfo/playthroughId` | `String`, 16 hex digits | present in 68, 66 and in 64 from game version 23; absent in game version 18 |
| World | `worldInfo/world` | `String`, a depot path with `\`; the snapshot writes `/` | |
| Player | `universe/Player/position`, `rotation` | `Vector` x, y, z, w in metres; `EulerAngles` pitch, yaw, roll in degrees | |
| Level | the first `PORP levelManager` inside `universe`, in a world's entity store | `handle:W3LevelManager`, class `W3LevelManager`, CR2W property `level` of type `Int32` | present |
| Journal | `CJournalManager/JActiveEntries`: `Size`, then `SJournalEntryStatus` × `Size` | each holds `path` (the chain of `guid` `CGUID`, `resource` `String`, `flags` `Uint8` from the journal group down to the entry), `status` `EJournalStatus` (`JS_Inactive`, `JS_Active`, `JS_Success`, `JS_Failed`), `JEntryUnread` `Bool` | 2,264 entries |
| Tracked quest | `CWitcherJournalManager/JTrackedQuest/guid` | `CGUID`; all zero when nothing is tracked | present |
| Map pins | `CCommonMapManager/KnownMapPinTags`, `DiscoveredMapPinTags`, `DisabledMapPinTags` | `Size`, then `MapPinTag` `CName` × `Size`, 8 bytes each | 190, 283, 107 |
| Opened containers | `ContainerManagerSaveInfo` → `SS` → `SXAP` | u32 count, then per entry a u8 dynamic flag, a 16-byte GUID and a u16 (unknown and unused; it does not track a later take, What an opened container says below) | 2,204, of which 2,185 static |
| Gwent | `CR4GwintManager/SBCollectionCardSize`, `SBLeaderCollectionCardSize` | `Size`, then `SBCollectionCard`/`SBLeaderCollectionCard` (`cardIndex` `Int32`, `numCopies` `Int32`) × `Size` | 59 distinct cards |
| Inventory | the entity store (`SS`) around the level manager's `PORP`: Geralt's | see Inventory below | 959 items, 17 of 32 slots filled |
| Learned recipes | `PORP alchemyRecipes` and `PORP craftingSchematics` in Geralt's store | `array:2,0,CName` | 145 formulas, 191 diagrams |
| Facts | `facts` → `SS` → `SXAP` | `SBDF`, u32 count, the facts, `EBDF` (Facts below); version 66 and 68 only | 12,192 facts, 4,790 with an entry, in the owner's newest save of 2026-12-14 |
| Stash | the horse manager's store around the first `PORP horseAbilities` inside `universe` | `array:2,0,CName` with a u32 count and two bytes per ability. See Inventory below. | 4 items, all of them the horse's gear, so the stash is empty |

### Gwent collection and card items

The collection is the whole truth of the cards owned. A card item that reaches Geralt (a `gwint_card_*` item from a win, a merchant, a container or a quest) goes through `W3PlayerWitcher.AddGwentCard` (`playerWitcher.ws`), which finds the card by its item name (`CR4GwintManager.GetCardNameFromItemName`, `gwintManager.ws`) and calls `AddCardToCollection` once per copy; the item also stays in the inventory. So the atlas reads owned cards from the collection lists only and never adds the inventory's card items. Checked on 2026-12-14 on the owner's newest save (`CheckPoint_…`, game version 68): the two lists hold 63 entries, each with at least one copy and each an `index` of the shipped Gwent file, by deck Northern Realms 23 of 40, Nilfgaard 16 of 42, Scoia'tael 11 of 43, Monsters 2 of 46, Skellige 0 of 31 and Neutral 11 of 26; the inventory holds 35 `gwint_card_*` items. An older manual save of the same playthrough holds 47 (22, 12, 4, 1, 0 and 8). The checklist's totals counted the collection before 2026-12-14; its rows' boxes read only the manual marks, which is the bug the owner reported (docs/ui.md section 6.23, Owned from a save).

### Inventory

Geralt's items and the shared stash are `CInventoryComponent`s, saved at the end of an entity store. Geralt is the store that holds `levelManager` (a saved property of `W3PlayerWitcher`, `playerWitcher.ws`). The stash is the horse manager's inventory: the game's stash opens the inventory menu on `GetWitcherPlayer().GetHorseManager().GetInventoryComponent()` (`inventoryMenu.ws`, `IMS_Stash`), and `W3HorseManager` is the only class with the saved property `horseAbilities` (`horseManager.ws`). That inventory also holds the gear the horse wears, so the stash is its items less those in the horse's slots.

An entity store begins with `SS` and a u32 payload size. Game version 18 saves can contain an empty store with a payload size of 0 and no `SXAP` header. The reader skips it only when the index also gives the store exactly 6 bytes.

A nonempty store continues with `SXAP` and three u32. Its record list ends with a u16 name, most likely the entity's state. The walker returns this name as `state` and the offset of the component count immediately after it. None (0) in older saves gives an undefined state. In game version 29 Geralt's store holds `breathing` (seen on 2026-12-17), while the horse manager's still holds None. Only the inventory needs the state and the component list, so damage there leaves the level and learned recipes in an earlier complete block readable.

| Size | Meaning |
|---|---|
| u8 | component count (the reader supports one component) |
| u32 | unknown; the same in every save for Geralt, another value for the horse manager |
| u16 | class name, `CInventoryComponent` |
| u16 | unknown, above every item's unique ID |
| u16 | item count |
| | the items |
| 6 | `01 00 00 00 00 00` in all 102 inventories inspected |

An item, from its start:

| Offset | Size | Meaning |
|---|---|---|
| 0 | u16 | item name, the game's item name (`ItemId`) |
| 2 | u16 | seed: picks the copy's rolled stats (Item tooltip, Rolled values) |
| 4 | u8 | flags; in version 64, bit `0x20` means the item has a tag |
| 5 | 2 | unknown |
| 7 | 6 | 0 |
| 13 | u16, u16 | dye names (`Dye Default`, `dye_default` when undyed) |
| 17 | u16 | quantity |
| 19 | f32 | durability, −1 for an item without one |
| 23 | u8 | attribute count, then per attribute a u16 name, a u32 value and a u8 type |
| | u16 | the item's unique ID within its inventory |
| | u8 | enhancement count, then per enhancement (a rune or glyph) a u16 name, a u32, a u8 count and that many u16 ability names |
| | u8 | ability count, then that many u16 names |
| | | tags: from version 66 u16 names up to a u16 0; in version 64 one u16 name when flag `0x20` is set, nothing otherwise |

**Slots.** The store's `PORP itemSlots` of type `array:2,0,SItemUniqueId` holds a u32 count, 32 in every save (one per `EEquipmentSlots` value, `itemsTypes.ws`), then per slot a byte and a CR2W property list up to a u16 0. A filled slot's list holds `value`, a `Uint32` unique ID; an empty slot's list is empty. Geralt's filled slots are among `EES_SilverSword` to `EES_SkillMutagen4` and `EES_Potion3`, `EES_Potion4`; the horse manager's among `EES_HorseBlinders` to `EES_HorseTrophy`. Every filled slot of the 102 inventories names an item of the same inventory.

The snapshot keeps each item's name and quantity, and each filled slot's name (the enum name without `EES_`, in lower camel case) with the name of its item. Since 2026-12-13, `equipped[].abilities` holds pairs of ability name and occurrence count for the copy matched by unique ID within that inventory. An empty list means the item has no added abilities. Older snapshots lack the field. Since 2026-12-14, `equipped[].seed` holds that copy's seed; older snapshots lack it. The reader skips the separate ability names inside enhancements, along with durability, tags and dyes.

**Learned recipes.** In the owner's newest version 68 save, probed on 2026-12-13, Geralt's `PORP alchemyRecipes` lists 145 formulas and `PORP craftingSchematics` lists 191 diagrams. Each `array:2,0,CName` holds a u32 count followed by that many u16 indexes into the string table. Each name is the `ItemId` of the formula or diagram itself. The reader checks the same layout in versions 64 and 66 when present. Those versions have fixture coverage only for these properties.

Each missing property contributes no IDs, and reading either list works even without an inventory component. The snapshot combines both lists in `knownRecipes`, absent on older snapshots and when both lists give no IDs. The UI can look up each ID once in `ownedItemsOf`. A learned item has `known: true` and counts as owned without adding to the carried or stashed quantities.

### Facts

The game's facts database (`FactsAdd`, `FactsDoesExist`, `game/facts.ws`) is the root `facts`, one `SS` stream: `SXAP` and its three u32, then

| Size | Meaning |
|---|---|
| 4 | `SBDF` |
| u32 | fact count |
| | the facts |
| 4 | `EBDF`, at the stream's end |

A fact is its name, a u16 (unknown: 0 in all but 0 to 13 facts per save), a u16 entry count and 10 bytes per entry: an i16 value and two f32, the game time the entry was added and its expiry (−1 for none, as `FactsAdd( name, 1, -1 )` writes; −2 also occurs). The name is a length byte and the text: bit 7 of the byte is set for one byte per character, its low 6 bits hold the length, and bit 6 set means the length goes on in the next byte, 7 bits a byte with bit 7 for one more, as in a CR2W string.

The snapshot keeps `facts` (since 2026-12-14), the names of the facts that hold at least one entry, following the existence check in `container.ws`. A name with zero entries contributes nothing. The reader neither sums the values nor estimates expiry from game time. The container writes a permanent entry with value 1, and the meaning of expiry −2 remains unknown. Read on 2026-12-14 from the 14 saves of versions 66 and 68 in the owner's folder (1 and 13): every table parses to `EBDF` exactly. The newest holds 12,192 facts, 4,790 with an entry (106,123 bytes of names); 46 names are 64 characters or longer, every name is one byte per character, values run from −1 to 400, and one fact has 277 entries. Version 64 (game versions 23 and 27) lays the table out otherwise: in a version 64 save the first 17 facts parse and the bytes after them are no fact. Its facts are not read.

**Not read.** `community`, `questSystem`, the world entity stores apart from the level scan, learned recipes and the two inventories, and the sidecar `.json` and `.png`. The `.json` exists only from version 66. It holds the build, the versions, the platform and the mod list, and no progress or time. Its repeated `mod` keys make it lossy under `JSON.parse`.

### Checks

`decodeSave` (`src/saves/decode.ts`) returns `Decoded`, `UnsupportedVersion`, `NewerGame` or `Corrupt` (`SaveDecodeResult` in `src/data/schema.ts`). Every read goes through `src/saves/formats/reader.ts`, which checks bounds and names the offset of a failure: a file offset in the header and the chunks, body offset plus 3,084 in the body.

- A file over 64 MiB (`SAVE_FILE_LIMIT`), a header size other than 3,084 (`SAVE_HEADER_SIZE`), a chunk count outside 1 to 64, a chunk over 1 MiB, a short chunk before the last, a wrong next-chunk offset, or bytes after the last chunk are corrupt.
- The container, version header, shared indexes and names, `saveInfo/playthroughId` and `worldInfo/world` must be readable for the whole save to decode. A truncated read anywhere still fails the whole save so the folder can retry it.
- The other parts read independently. A failed check drops the whole part and adds its name to `snapshot.unread` with reason `newerGame` if the game version exceeds `NEWEST_KNOWN.gameVersion`, or `damaged` otherwise. Each of `player`, `journal`, `trackedQuest`, `gwent`, `inventory` and `facts` names its snapshot field. `mapPins` covers `known`, `discovered` and `disabled` together, `containers` covers `opened`, and `recipes` covers both lists in `knownRecipes`. A missing `universe` costs the player, recipes and inventory.
- Older snapshots and clean reads omit `unread`. A save can lack a tracked quest, inventory, learned recipes or facts without a read failure. This includes version 64, whose facts the reader skips.
- The save label also carries `unread`, so a progress export keeps that information without the snapshot. A missing source of evidence leaves a manual mark visible. For a container, a readable pin, opened tag or fact can still confirm a find.
- Compressed sizes that add up to more than the bytes after the header give `truncated: true`, as does a file shorter than its header: a save still being written. Nothing else is truncated.
- LZ4 fails on output past the declared size, on a block that ends early or decodes short, and on a match offset of 0 or one that reaches before the block's start.
- Every stored file offset minus 3,084 must fall inside the body. The variable index must end exactly at end − 6, and no two variables may share an offset.
- Counts have caps, checked before the bytes because a list of repeated entries compresses into a small file: names at most 65,535 (`SAVE_NAME_LIMIT`; name indexes are u16), roots at most 1,024 (`SAVE_ROOT_LIMIT`; 34 in the newest save), variables at most 2,097,152 (`SAVE_VARIABLE_LIMIT`; the newest save's density gives about 1.05 million in a 64 MiB body), and each journal, pin tag, container, Gwent, recipe, fact, record and CR2W property list at most 131,072 (`SAVE_LIST_LIMIT`; the newest save's largest list was 2,264 until the facts were read, and the facts of the owner's newest save of 2026-12-14 number 12,192; the atlas has about 57,726 keys a save can mark).
- Every count is checked against the bytes left before the loop that reads it: names (1 byte each), roots (6), variables (8), journal entries (38), pin tags (8), containers (19), Gwent cards (24), recipes (2) and facts (5). A list must end where its block or property ends.
- Facts (version 66 and 68 only): one stream must fill the block and its size must agree with the index, `SXAP`, `SBDF` and `EBDF` must stand where the layout puts them, every name must be one byte per character with a length that ends within 3 bytes, every name and every fact's entries must fit, and the last fact must end exactly at `EBDF`. Names retained in a snapshot have a combined limit of 1 MiB, nearly ten times the measured 106,123 bytes, to bound worker copies and storage. Failing any of these checks drops only the facts.
- A playthrough ID must be 16 lower-case hex digits (all 51 decodable saves match). A required name index of 0 or past the string table, an unexpected type, `StringAnsi` outside version 64, an unknown journal status, a container flag other than 0 or 1 or a non-finite float fails the part that reads it. A failure in an essential field fails the whole save.
- The inventory lookup requires a store around `levelManager` for Geralt or `horseAbilities` for the horse manager. The size must agree with the index, the header must contain `SXAP` and every record must fit in the store. The first two bytes after the records must be None (0) or a valid name index. The reader accepts only the known layout with one component named `CInventoryComponent`.
- A missing inventory component gives no inventory for Geralt or no stash and horse gear for the horse manager. A malformed store or missing `itemSlots` on either inventory drops the whole inventory part, including the stash and all equipped gear.
- Once the reader identifies `CInventoryComponent`, a short inventory header or malformed items or slots make the entire inventory unread. The u16 item count must fit the remaining bytes (at least 28 bytes per item in version 64, 30 later). Every list inside an item must end inside the store, and exactly 6 bytes must follow the last item. When present, `itemSlots` must have 32 slots and fill its `PORP` exactly. `EES_InvalidSlot` must be empty, and each filled slot must name exactly one item by unique ID. On 2026-12-12 all 51 supported saves in the owner's folder decoded with inventory, stash and equipped gear.
- Within the known versions, save versions other than 64, 66 and 68 give `UnsupportedVersion`. So does a version 64 save without `playthroughId`, since switch detection needs the ID.
- `NEWEST_KNOWN` in `src/saves/decode.ts` holds the newest versions the decoder is known to read: game version 29, save version 68, resource version 164. A save with any of the three past it that would be `UnsupportedVersion` or `Corrupt` (not truncated) is `NewerGame` instead, with the reason and offset of the failure when the body was read, and the app says it was saved by a newer game version rather than damaged. A newer save that decodes is `Decoded`. Move `NEWEST_KNOWN` when the decoder is updated for a new game version.

### Measured

`decodeSave` in Node 26.14.0 on 2026-12-10, over the 55 saves:

| Save version / game version | Files | Result |
|---|---|---|
| 68 / 29 | 13 | Decoded |
| 66 / 29 | 1 | Decoded |
| 64 / 27 | 12 | Decoded |
| 64 / 23 | 25 | Decoded |
| 64 / 18 | 4 | `UnsupportedVersion` (no playthrough ID) |

Every one of the 51 decoded saves has an inventory and a stash; their items parse to exactly 6 bytes before the end of the store, and every filled slot resolves. In the newest save: 959 items with 911 distinct names, 17 of Geralt's 32 slots filled plus 4 of the horse's, and an empty stash.

The newest save (a 1.5 MB file, a 5.7 MB body in 6 chunks) decodes in about 22 ms median, about 7 ms of it LZ4. Over 10 runs of each of the 13 version 68 saves, the slowest run took 32.0 ms.

### Checking your saves after a game patch

A game patch can change the save format without warning, as game version 29 did with save version 68. After a patch, run `pnpm check:saves` with `ATLAS_SAVES_ROOT` set to your save folder (in PowerShell, `$env:ATLAS_SAVES_ROOT = "<folder>"` first). The test in `tests/saves/real-saves.test.ts` skips CI and skips local runs without the variable.

The check reads each regular `.sav` file in that folder with `decodeSave`. It prints the filename, save, game and resource versions when readable, and the result. Decoded saves show counts of inventory items, equipped items, stash items, facts and recipes, followed by each unread part and its reason. Failures can include a byte offset and a truncation flag. Both the report and the assertion omit decoder messages because those can quote save contents.

The check fails on an empty folder, a read or decoder error, `Corrupt`, `NewerGame`, any decoded save with an unread part, or a decoded save of version 66 or later missing inventory or facts. A newer game or resource version that still decodes passes the same checks as a known one. Unsupported saves are listed and pass. On 2026-12-17 the owner's 55 saves gave 51 decoded and 4 unsupported (version 64 without a playthrough ID).

### What an opened container says

Owner, 2026-12-14: "picked-up stay dimmed if there is no other place to find it". The page would dim a row in Gear for my level and All items when every place that always gives the item had been used, so the opened-container list and the journal were checked against what two saves of one playthrough hold (level 14 and level 25, read 2026-12-14 with `decodeSave` against the build `5.0.0.1145604` extract; quality 4 and above only, since common items are used up or sold):

- **An opened container is not a looted one.** Of the 2,826 opened containers of the level 25 save, 2,233 match an atlas container by `sourceTag`; their always-held relics are held for 52 entries and not for 8 (swords such as Harvall, Headtaker and Ultimatum, which a player may have sold). The level 14 save's 1,675 opened containers are all in the level 25 save's list. Three relic swords in containers already opened at level 14 (Moonblade in the de31 dock chest, and Aerondight in the sb13 sunken treasure and the unique iron chest) were absent from the decoded inventory at level 14 and present at level 25. The containers' u16 values stayed the same. Neither field tells us when the player took an item.
- **A successful quest does not prove its reward.** Of the catalogue's 155 items with `rewardOf`, 65 belong to quests the level 25 save has as successful; 44 of them are held or learned, 21 are not. Twelve of those are Manticore (`Netflix`) diagrams of "Scavenger Hunt: Forgotten Wolf School Gear" and "In the Eternal Fire's Shadow" that the save has not learned, and a learned diagram stays in the learned list even when sold, so those rewards were never given. The catalogue does not tell a reward the player chooses or earns on one branch from one every ending gives (Quest rewards, above).

The atlas marks only what the save holds or has learned (docs/ui.md section 6.25, Save badges). The decoder returned an empty stash in every save inspected. Whether the three swords were in the stash at level 14 remains unverified.

### Not verified

- The unknown bytes of an inventory and its items (marked above), the 6 bytes after the items, and the unit of durability. A store with more than one component, which no save inspected has.
- A stash that holds anything: in every save inspected the horse manager's items are all in the horse's slots.
- The meaning of the u16 after each opened container, the 9 handle bytes before the class name, and the 4 zero bytes after the string table.
- The u16 before each fact's entry count, the meaning of an entry's expiry of −2, and the layout of a version 64 facts table.
- Why the opened-container list leaves out some containers the player opened (Container loot, Opened facts).
- `String` values longer than 127 characters or without bit 7, which no block the atlas reads holds.
- Saves of other platforms, of New Game+, and of builds other than those listed; saves from Toussaint, whose world path did not occur.
