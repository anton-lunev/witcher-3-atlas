# Atlas product specification

## Player experience

Build a static, browser-based atlas for the PC game and installed expansions. A player can search a location by its localized name, filter to relevant pins, change map artwork at the same doorway, and inspect the cave or building behind that doorway. The public atlas works without a game installation. Connecting a save folder adds personal progress and the last saved player position.

### Maps and places

- The start page is the game's world view: each hub opens its region, and the atlas remembers the last view there. Each region has its own coordinate system in game metres.
- The location map uses the game's painted regional artwork. The outdoor minimap is a continuous, zoomable mosaic covering the full available region. An all-regions minimap view arranges these mosaics in a navigable atlas. Make the layout explicit in its legend. Separate game-world origins do not establish physical distances between regions.
- Preserve center, world scale, selected location, filters and tracked objective when changing artwork within a region. Support deep links to region, camera, layers, selection and floor, including refresh and browser Back.
- Overlay all resolved game pins and player-relevant locations, including unmarked caves and buildings, services, loot and encounters where supported by the world data. Distinguish game pin types, placed entities, conditional or moving targets, expansion content and duplicate instances. Track coverage by region, category and source.
- Hovering a building footprint or entrance previews its floor plan after a brief hover delay. Click, tap or keyboard activation opens a persistent modal with the whole plan (a cave's pieces joined), level selection, entrances, the places inside by level and indoor objectives. Keep the map stationary during inspection. A building model can have many placed instances, and a cave can have many entrances. Show an honest missing-floor state for unmapped instances.
- Indoor maps, off by default (Go inside and a shared floor draw a plan either way), when turned on draw the plans in place on the map once zoomed in, one level at a time, with a level picker for the plan in view; the URL keeps the level shown, and the modal stays one action away.
- Apply category, region/expansion, quest and progress filters before clustering. Same-category clusters retain the category icon, mixed clusters use a neutral symbol, and counts represent visible members. Expand on click or zoom. Keep the tracked objective and player marker individually visible. Search and keyboard navigation offer equivalent ways to select a map feature.

### Missions and saves

Show quest starts by default. Selecting a main quest, secondary quest, contract or treasure hunt reveals its objectives, search areas, interior floors and conditional branches. Preserve spoiler-sensitive stages until explicitly revealed or supported by the player's save. List journal entries whose locations remain unresolved. Separate point targets, areas and mobile targets.

Offer a read-only **Connect save folder** action. Initially read the latest valid save, then watch for autosaves, new slots and replacements in desktop browsers that support directory observation. Decode locally in a Web Worker. Fall back to polling a permitted directory or importing a single file. Show the last sync time, allow disconnect and support optional **Follow player**. Never upload save contents. Keep known, discovered, disabled, active and completed states distinct; individual activities may need different evidence of completion. The marker updates when the game writes a save.

### Design and localization

Match the game's map menu and quest journal as closely as possible: panel geometry, icon silhouettes, type hierarchy, highlights, focus states and restrained transitions. Compare against in-game reference captures. Use the specified shadcn **UI SDK** base with pointer cursors, React, TypeScript and Vite. Use OpenLayers for map rendering, TanStack Router for routing and URL state, and Effect for schemas, typed errors and save synchronization. The full list with versions and rationale is in [stack decisions](stack.md). Modern conveniences include clustering, search, accessible focus handling and touch interactions. On mobile, preserve map visibility and provide a tap alternative to hovering. Honor reduced motion.

Target the 18 installed text locales: Arabic, Brazilian Portuguese, Czech, English, French, German, Hungarian, Italian, Japanese, Korean, Polish, Russian, Simplified Chinese, Traditional Chinese, Spanish (Spain), Spanish (Latin America), Turkish and Ukrainian. Resolve game text from string IDs. Translate atlas-specific controls separately with i18next in its native JSON format. Load the selected locale on demand, preserve selection and camera when switching, support localized name search, explicit fallbacks and correct plurals. Mirror the Arabic control layout while preserving map orientation, coordinates and floor plans.

### Delivery and decision criteria

Keep source on GitHub under `anton-lunev`. Recommended hosting is Cloudflare Workers Static Assets with a static Vite build; GitHub Pages is a viable alternate. Publish individually addressable image tiles and small JSON manifests. Prepare the heavy assets locally ahead of deployment. The browser handles filtering, search and save parsing. No application server is required.

Proposed performance targets from the architecture discussion: p95 frame time below 20 ms during a dense-city pan on a representative midrange phone, filter input to visible result below 100 ms, and no visible jump at calibrated landmarks where the minimap art takes over from the regional art. Record device, browser, viewport, data size and cold/warm cache conditions. These are targets awaiting measurement.

References: [selected shadcn preset](https://ui.shadcn.com/create?base=ui-sdk&pointer=true), [OpenLayers tile grids](https://openlayers.org/en/latest/apidoc/module-ol_tilegrid_TileGrid-TileGrid.html), [Cloudflare static assets](https://developers.cloudflare.com/workers/static-assets/), [CDPR fan-content guidance](https://www.cdprojektred.com/en/fan-content).
