# The Witcher 3 Atlas

An interactive map of The Witcher 3: Wild Hunt, Hearts of Stone and Blood and Wine. The atlas reads its maps, pins, quests and catalogs from an installed copy of the game. You can explore the site without installing the game or open a save in your browser to see what you've found, completed and collected. Your save stays on your device.

**Open the atlas: <https://witcher3-map.antonylunev.workers.dev>**

[![The world view: the game's map of the Continent, with a summary card for Velen](https://witcher3-map.antonylunev.workers.dev/readme/world-view.webp?v=3d2)](https://witcher3-map.antonylunev.workers.dev)

## Demo

[![A 30-second walk through the atlas: from the world view to Velen, a quest found by search, its objective inside a hut, and gear for level 24](https://witcher3-map.antonylunev.workers.dev/readme/demo.webp)](https://witcher3-map.antonylunev.workers.dev/readme/demo.webm)

From the world view to Velen, the quest Fools' Gold found by search, its objective inside the hog hut, then the best gear for level 24. Click the animation for the full recording (WebM).

## Features

### Maps and regions

- Install the atlas in English or Russian. Reopen recent regions and viewed tiles offline while they remain cached.
- Choose a hub on the world map to open its region. Hover or focus it to see place and quest counts and your completion.
- Explore eight regions including White Orchard, Velen and Novigrad (one map), the Skellige Isles, Kaer Morhen, Toussaint, the Royal Palace in Vizima, the Isle of Mists and Other Worlds.
- Switch to [3D](docs/3d-integration.md) in all eight regions. Tilt and rotate the map to follow a road through the mountains or look beneath the surface at a dungeon floor.
- Zoom from painted region maps to detailed outdoor minimaps where available. The artwork continues past its edges as a blurred reflection.
- Use the overview inset to find your bearings and the region switcher to change maps. The atlas remembers your last view of each region.

### Pins and filters

- Show or hide groups of pins or individual types, from signposts and quest starts to herbs, merchants, Gwent players and monsters. You can also show places the game leaves off its map, such as portals.
- Filter the base game and each expansion separately. Check the counts beside the filters or reset them all from the **View** dropdown.
- **Notable containers** highlights treasure-hunt chests, containers marked by treasure pins and those guaranteed to hold a quest item or an item of Relic quality or better. **All containers** adds the other chests, barrels, sacks and corpses.
- **Group nearby pins** is off by default. Turn it on in the **View** dropdown, then hover over or tap a group to choose a pin. Herbs and the **All containers** layer group nearby pins either way.
- Select a place to read its description and see which quests start there. Check a merchant's stock by name or category, or see what a container might hold.

### Indoor maps

- Choose **Go inside** on a place's card to see its cave or building plan on the map. To show plans automatically as you zoom in, turn on **Indoor maps** in **Settings**, at the map's bottom right. This option is off by default.
- Switch floors with the level picker. The map link keeps the selected floor.

### Quests and the quest journal

- Find quest starts on the map and filter the journal by main quests, secondary quests, contracts or treasure hunts.
- Read the quest description, suggested level and objectives in the journal. Choose a mapped objective to see its location, search area, moving character or indoor floor. Objectives without a known location still appear in the list.
- The journal shows the next few objectives as you progress. **Reveal later stages** shows the rest of the objectives and journal entries.

### Search

- Search across regions for places, quests, merchants, Gwent players, items, cards and monsters in the selected language.
- Choose a place to select its pin or a quest to open its journal entry. The map switches regions and opens indoor plans as needed.

### Items and gear for my level

- Filter items by source, category, quality, Witcher school set, expansion, level or whether they scale with your level.
- See known sources, including merchants, containers, creatures, quest rewards and crafting diagrams. Select an item to map its locations or follow a link to another region. The catalog also lists items without a known location.
- Check stats, set bonuses, required level and base price on item cards. Swords show the game's damage range.
- **Gear for my level** ranks gear with mapped sources by slot within two levels of yours. It starts with Relic and Witcher gear. Choose **Magic and better** to widen the search.
- Auto-levelling item cards explain how the level changes when you find or buy the item.

### Bestiary and monsters

- Read the game's bestiary entries and check each monster's family, level, weaknesses, resistances and possible drops.
- Filter by family, level, region or weakness. Check known spawn sites for levels and times of day, or follow links to related contracts.

### Gwent cards

- Browse 228 cards by faction and row. Check their strength and known sources, including purchases, quest rewards and random wins.
- The hover card is the game's own deck-builder card face.
- Tick the cards you own, or let your save tick them. **Hide owned** leaves just the cards you still need.

### Your save, read in the browser

- Link your save folder or import a single save file. The atlas reads it in the browser, in a background worker. Nothing is uploaded.
- When enabled, Cloudflare Web Analytics counts visits without using cookies or your browser's local storage.
  Если сбор статистики включён, Cloudflare Web Analytics подсчитывает посещения, не используя файлы cookie и локальное хранилище браузера.
- The atlas reads found places, opened containers, quest and objective progress, Gwent cards and learned recipes from the save. The journal flags your tracked quest and lists active quests first within each group.
- Review your inventory, stash and equipped gear under **Character**. **Gear for my level** uses your saved level, and gear cards compare pieces with what you have equipped in the same slot.
- **Follow player** centers the map on Geralt's saved position and updates it when a new save loads.
- In desktop browsers with folder access, including Chrome and Edge, follow the latest save or pick a specific one. Switch to **Manual marks only** to see your own marks without the save.
- When part of a save cannot be read, the atlas says which part and why, and keeps your own marks.

### Progress marks and backup

- Mark places as found and quests or objectives as done with the checkbox or `M`. In **View**, hide found pins or, with a save, hide activities and quest starts missing from it.
- Check overall completion on the world map. In a region, hover over or tap the **Completion** bar in **Filters** to see your progress by category.
- Progress stays in this browser. Export it to a file to move it to another browser. When you merge a backup, the atlas keeps the higher save progress for each entry.

### Sharing links

- Share a map link with the region, camera position, selected pin, quest or floor. Use Back to return to the previous selection.
- Copy links to places, quests, items, monsters and the current map view.

### Keyboard

- Press `/` or `Ctrl+K` (`⌘K` on macOS) to search, `F` for filters, `Q` for the journal and `Esc` to close a view. Use `+` and `-` to zoom and `[` and `]` to change floors.
- With the map focused, `N` and `Shift+N` step through visible pins and quest starts. Press `?` for the shortcut list.
- Single-key shortcuts can be turned off in the shortcut list.

### Languages

- English and Russian, for both the atlas's own text and the game's text. Switching keeps your place on the map.

### Phones

- In portrait, the panels slide up from the bottom. In landscape, they sit beside the map. Tap to open details such as item and Gwent cards.

### AI agents

- In browsers with WebMCP, UI SDK's agent bridge lets agents read the page and operate named controls. Actions such as clearing progress still require your confirmation.

### Pages for search engines

- Regions, bestiary entries and items in the search index have their own pages in English and Russian, with canonical links and sitemaps. Item and monster links open the entry over the map.

### Guide links

- Open the **Guide** tab for regional information and links to items and monsters. In **Settings** you can also enable links from places and quests to the Witcher Wiki or Fextralife.

## Screenshots

[Look across the water toward Kaer Trolde in Skellige](https://witcher3-map.antonylunev.workers.dev/skellige?x=-235&y=555&res=0.57&tilt=82&turn=77)

| Novigrad in 3D | Kaer Morhen in 3D |
|---|---|
| [![Novigrad rooftops and harbour in 3D](https://witcher3-map.antonylunev.workers.dev/readme/novigrad-3d.webp?v=3d2)](https://witcher3-map.antonylunev.workers.dev/velen-novigrad?x=520&y=1815&res=0.4&tilt=60&turn=18) | [![Kaer Morhen and its valley in 3D](https://witcher3-map.antonylunev.workers.dev/readme/kaer-morhen-3d.webp?v=3d2)](https://witcher3-map.antonylunev.workers.dev/kaer-morhen?x=-57&y=32&res=0.31&tilt=60&turn=12) |
| **2D region map** | **Search** |
| [![Velen with the notice board at the Inn at the Crossroads selected](https://witcher3-map.antonylunev.workers.dev/readme/region-map.webp?v=3d2)](https://witcher3-map.antonylunev.workers.dev/velen-novigrad) | [![Search results for "griffin"](https://witcher3-map.antonylunev.workers.dev/readme/search.webp?v=3d2)](https://witcher3-map.antonylunev.workers.dev/velen-novigrad) |
| A selected place: the notice board at the Inn at the Crossroads and the quests it starts. | Search: quests, places and items from one field. |
| [![The quest journal for Fools' Gold, with its objectives and their places on the map](https://witcher3-map.antonylunev.workers.dev/readme/quest-journal.webp?v=3d2)](https://witcher3-map.antonylunev.workers.dev/velen-novigrad) | [![Crow's Perch, second floor, with the level picker](https://witcher3-map.antonylunev.workers.dev/readme/indoor-floor.webp?v=3d2)](https://witcher3-map.antonylunev.workers.dev/velen-novigrad) |
| The quest journal: Fools' Gold's objectives, revealed, and their places on the map. | Indoor maps: Crow's Perch, floor 2 of 3, with the level picker. |
| [![Gear for level 24, with the item card for the sword Teigr](https://witcher3-map.antonylunev.workers.dev/readme/gear-for-my-level.webp?v=3d2)](https://witcher3-map.antonylunev.workers.dev/velen-novigrad) | [![The bestiary entry for griffins and their spawn sites in Velen](https://witcher3-map.antonylunev.workers.dev/readme/bestiary.webp?v=3d2)](https://witcher3-map.antonylunev.workers.dev/velen-novigrad) |
| Gear for my level: the best gear for level 24, and the game-style card of Teigr with its place on the map. | Bestiary: where to find griffins, their weaknesses and drops. |
| [![Gwent cards with four marked as owned and Vernon Roche's card face](https://witcher3-map.antonylunev.workers.dev/readme/gwent-cards.webp?v=3d2)](https://witcher3-map.antonylunev.workers.dev/velen-novigrad) | [![Novigrad on a phone](https://witcher3-map.antonylunev.workers.dev/readme/phone.webp?v=3d2)](https://witcher3-map.antonylunev.workers.dev/velen-novigrad) |
| Gwent cards: owned cards ticked by hand, and Vernon Roche's card face. | On a phone: Novigrad with the panels lowered. |

The screenshots and the demo show the game's artwork, so they are not in this repository. `tools/readme-media.ts` captures them from a staged build or the live site with a fresh browser profile, no save, and progress marked by hand. The site serves them from `/readme/`.

## How it works

- **Data from the game.** The extractor in `tools/extract` reads an installed copy of the game: the world and quest files, the map pins, the string tables, the painted maps, minimaps and floor plans, the item, loot and merchant definitions, the bestiary and the Gwent cards. It writes small JSON files and image tiles. Nothing is copied from other maps, guides or wikis. Where each fact comes from is recorded in [docs/data-sources.md](docs/data-sources.md).
- **A static site.** The browser does the filtering, search and save reading. There is no application server and no account. The site is served by Cloudflare Workers Static Assets; a small Worker writes the item pages.
- **Saves stay with you.** A save is read in a Web Worker in your browser. The atlas never uploads it, and progress is kept in the browser's own storage.
- **Built with** React, TypeScript, Vite, OpenLayers, TanStack Router, Effect, UI SDK and Tailwind CSS. The choices and the versions checked are in [docs/stack.md](docs/stack.md).

## Development

Node 26 and pnpm 12.29.0 (`devEngines` in `package.json`). The game is not needed: the tests and the development server run on a small synthetic game.

```sh
pnpm install
pnpm run data:fixtures   # build a synthetic game in .fixture-game/ and extract it into public/
pnpm dev                 # development server
pnpm check               # types, lint, formatting, translation checks and tests
```

- `pnpm check` must pass before a commit; CI runs the same checks, then the build and the end-to-end tests.
- `pnpm test:changed` runs the tests affected by changes since `main`.
- `pnpm test:e2e` runs the Playwright end-to-end tests against a build; run `pnpm run data:fixtures` first on a fresh clone.
- `pnpm run data:fixtures:real-scale` grows the fixture to the size of a real extraction, for performance work without the game ([docs/performance.md](docs/performance.md)).
- Rules for contributors and coding agents are in [AGENTS.md](AGENTS.md).

### Extracting the data

`pnpm run extract --game-root <path>` reads an installed copy of the game and writes the atlas data. It reads the game folder and never writes to it.

- `--game-root` (required): the folder that holds the game's `bin` and `content`.
- `--out`: the folder that receives the data. Defaults to `public`.
- `--detail-regions`: a comma-separated list of region IDs that get tiles, interiors and quests. By default every region the game has gets them; a subset makes a faster local run. Each ID is checked against the game's regions.
- `--room-fit`: also runs the Toussaint room fit ([docs/data-sources.md](docs/data-sources.md), Room fit). It places no picture in build 5.0.0.1145604 and adds about a minute, so it is off by default.

The extractor writes `atlas.json` and, under `data/`, a coverage report, a manifest and features file for each region, and the strings. Data file names carry a hash of their content. It also writes `data/.atlas-export`, which marks the folder as one the extractor wrote. A successful run replaces `atlas.json` and `data/`, but only when that marker is there: if the output folder holds an `atlas.json` or a non-empty `data/` without it, the extractor stops and deletes nothing. A run that fails before it starts writing leaves the previous output as it was. When the coverage counts differ from those measured for the game build, the run prints a warning; for a build without measured counts it prints a note.

### Deploying

`pnpm run deploy` builds, validates and publishes the site. The steps, the checks after a deployment and the deployment log are in [docs/release.md](docs/release.md).

To refresh the README media, install Chromium with `pnpm exec playwright install chromium`, then run `node tools/readme-media.ts --base https://witcher3-map.antonylunev.workers.dev` before deploying. To capture a staged production build, pass its origin as `--base`. The 3D views require the Novigrad and Kaer Morhen scene packs. It writes the screenshots, `demo.webm` and the animated `demo.webp` into `public/readme/`, which git ignores and the build copies into the site. On a fresh checkout, generate these files before deploying so the README links keep working.

### Documentation

| Document | What it holds |
|---|---|
| [docs/product.md](docs/product.md) | The player experience and the product decisions |
| [docs/stack.md](docs/stack.md) | Libraries and tools, the versions checked, what was measured and rejected |
| [docs/data-sources.md](docs/data-sources.md) | The game files read, the extraction results and how the data joins |
| [docs/ui.md](docs/ui.md) | The interface specification: tokens, components, layout, motion and fidelity to the game |
| [docs/performance.md](docs/performance.md) | Performance budgets, measurements and how to run them |
| [docs/release.md](docs/release.md) | Deploying and checking a deployment |
| [docs/distribution.md](docs/distribution.md) | What CD PROJEKT RED's fan content rules say about publishing the atlas |

## Legal

This is an unofficial fan work and is not approved/endorsed by CD PROJEKT RED.

The Witcher 3: Wild Hunt and its content belong to CD PROJEKT S.A. The game is set in the universe created by Andrzej Sapkowski.

The atlas is free, has no ads, payments or accounts, and does not include game music. This repository holds no game files and no game artwork; the data and images are extracted from the player's own copy of the game.
