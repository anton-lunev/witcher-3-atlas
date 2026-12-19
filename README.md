# The Witcher 3 Atlas

An interactive map of The Witcher 3: Wild Hunt and both expansions, read from the game's own files. Every pin, quest, merchant, item, monster, Gwent card and indoor floor plan comes from an installed copy of the game, not from other maps or guides. Open your own save in the browser and the atlas fills in what you have found, done and own, without uploading anything.

**Open the atlas: <https://witcher3-map.antonylunev.workers.dev>**

[![The world view: the game's map of the Continent, with a summary card for Velen](https://witcher3-map.antonylunev.workers.dev/readme/world-view.webp)](https://witcher3-map.antonylunev.workers.dev)

## Demo

[![A 30-second walk through the atlas: from the world view to Velen, a quest found by search, its objective inside a hut, and gear for level 24](https://witcher3-map.antonylunev.workers.dev/readme/demo.webp)](https://witcher3-map.antonylunev.workers.dev/readme/demo.webm)

From the world view to Velen, the quest Fools' Gold found by search, its objective inside the hog hut, then the best gear for level 24. Click the animation for the full recording (WebM).

## Features

### Maps and regions

- Starts on the game's world view. Each hub opens its region; pausing on one shows its places, quests and your completion.
- Eight regions: White Orchard, Velen and Novigrad, the Skellige Isles, Kaer Morhen, Toussaint, the Royal Palace in Vizima, the Isle of Mists and Other Worlds.
- The game's painted region maps, zoomable down to the minimap's detail. Past the painting's edges the map continues as a blurred reflection of itself.
- An overview inset and region switcher; the atlas remembers the last view of each region.

### Pins and filters

- Every map pin the game places, grouped as in the game's map legend: travel and landmarks, exploration, quest types, wild loot, containers, herbs, merchants and Gwent players, buffs, monsters, and places the game never draws on its own map, such as portals.
- Each row shows found / total and turns its pins on or off. Expansions filter separately.
- "Notable containers" marks chests worth a detour: those that always hold a quest item or relic-quality gear, and the game's treasure-hunt chests. All containers shows every chest, barrel, sack and corpse.
- Nearby pins group into clusters that keep their category's icon; hover a cluster to list it, or zoom in.
- Place names from the game, and a selected place's card with its description, the quests that start there and what it leads into.

### Indoor maps

- Caves and buildings have their floor plans, drawn in place on the map and lined up with the building. Go inside from a place's card, or turn on Indoor maps to see the plans as you zoom in.
- A level picker for buildings with several floors; the address keeps the floor.

### Quests and the quest journal

- Quest starts on the map, with the type marked as in the game (main, secondary, contract, treasure hunt) and the expansion it belongs to.
- The quest journal: description, suggested level, and the objectives in order, each pointing to its spot, search area, moving character or indoor floor.
- Later stages stay hidden until you reveal them, so the journal does not spoil the story.

### Search

- One field for every region's places, quests, merchants and Gwent players, items, Gwent cards and monsters, in the atlas's language. `/` or Ctrl+K jumps to it from anywhere.
- Choosing a result opens it on the map: a place selects its pin, a quest opens the journal, an indoor place goes inside, and a result in another region opens that region.

### Items and gear for my level

- Every item in the game, filterable by source, category, quality, expansion and level, with where each one comes from: merchants, places, containers, creatures, quest rewards and crafting diagrams.
- Selecting an item shows all its places as pins on the map.
- Item cards like the game's: stats, set bonuses, required level and price. Swords show the game's damage range.
- Gear for my level lists the best Relic and Witcher gear at your level ±2 for each slot, compared with what you have equipped when a save is linked.
- Auto-levelling items are marked, with the level range they can roll.

### Bestiary and monsters

- The game's bestiary: family, level, weaknesses, resistances, drops and its own text.
- Each monster's spawn sites are pins on the map, with when they are out, how strong they are and which contracts send you there.

### Gwent cards

- All 228 cards, grouped by faction and row, with strength and where each is won, bought or rewarded.
- The hover card is the game's own deck-builder card face.
- Tick the cards you own, or let your save tick them.

### Your save, read in the browser

- Link your save folder or import a single save file. The atlas reads it in the browser, in a background worker. Nothing is uploaded.
- Found places, opened containers, finished quests and objectives, owned Gwent cards, learned recipes and your inventory fill in from the save.
- Your level drives Gear for my level, and your equipped gear is compared on every item card.
- A player marker shows where Geralt last saved, with Follow player.
- In Chrome and Edge, a linked folder is watched: the atlas reads each new save as the game writes it. Other browsers import a save file.
- When part of a save cannot be read, the atlas says which part and why, and keeps your own marks.

### Progress marks and backup

- Mark places as found and quests or objectives as done by hand, with the checkbox or `M`. Hide found pins with one switch.
- Completion per region and for the whole game, by category.
- Progress stays in this browser only. Export it to a file, and read it back in another browser; merging an old backup never lowers progress.

### Sharing links

- The address holds the region, camera, selection, quest and floor, so reload and Back work, and every view is a link.
- Copy-link buttons on places, quests, items and the current view.

### Keyboard

- `/` or Ctrl+K search, `Esc` close, `F` filters, `Q` quest journal, `+` and `-` zoom, `N` and `Shift+N` step through the pins in view, `[` and `]` change floor, `M` mark found, `?` lists every shortcut.
- Single-key shortcuts can be turned off in the shortcut list.

### Languages

- English and Russian, for both the atlas's own text and the game's text. Switching keeps your place on the map.

### Phones

- On a phone the panels become a bottom sheet over the map, with a tap for everything a pointer can hover.

### AI agents

- The atlas exposes its controls to AI agents through UI SDK's agent bridge over WebMCP: in a browser that supports it, an agent can read the page and use every named control, the same ones a keyboard or screen-reader user has.

### Pages for search engines

- Each region, the bestiary entries and the items have their own address with a prerendered page, a canonical link and a sitemap, in each language. The address opens the map with that entry.

### Guide links

- Optional links from places and quests to the Witcher Wiki or Fextralife.

## Screenshots

| | |
|---|---|
| [![Velen with the notice board at the Inn at the Crossroads selected](https://witcher3-map.antonylunev.workers.dev/readme/region-map.webp)](https://witcher3-map.antonylunev.workers.dev/velen-novigrad) | [![Search results for "griffin"](https://witcher3-map.antonylunev.workers.dev/readme/search.webp)](https://witcher3-map.antonylunev.workers.dev/velen-novigrad) |
| A selected place: the notice board at the Inn at the Crossroads and the quests it starts. | Search: quests, places and items from one field. |
| [![The quest journal for Fools' Gold, with its objectives and their places on the map](https://witcher3-map.antonylunev.workers.dev/readme/quest-journal.webp)](https://witcher3-map.antonylunev.workers.dev/velen-novigrad) | [![Crow's Perch, second floor, with the level picker](https://witcher3-map.antonylunev.workers.dev/readme/indoor-floor.webp)](https://witcher3-map.antonylunev.workers.dev/velen-novigrad) |
| The quest journal: Fools' Gold's objectives, revealed, and their places on the map. | Indoor maps: Crow's Perch, floor 2 of 3, with the level picker. |
| [![Gear for level 24, with the item card for the sword Teigr](https://witcher3-map.antonylunev.workers.dev/readme/gear-for-my-level.webp)](https://witcher3-map.antonylunev.workers.dev/velen-novigrad) | [![The bestiary entry for griffins and their spawn sites in Velen](https://witcher3-map.antonylunev.workers.dev/readme/bestiary.webp)](https://witcher3-map.antonylunev.workers.dev/velen-novigrad) |
| Gear for my level: the best gear for level 24, and the game-style card of Teigr with its place on the map. | Bestiary: where to find griffins, their weaknesses and drops. |
| [![Gwent cards with four marked as owned and Vernon Roche's card face](https://witcher3-map.antonylunev.workers.dev/readme/gwent-cards.webp)](https://witcher3-map.antonylunev.workers.dev/velen-novigrad) | [![Novigrad on a phone](https://witcher3-map.antonylunev.workers.dev/readme/phone.webp)](https://witcher3-map.antonylunev.workers.dev/velen-novigrad) |
| Gwent cards: owned cards ticked by hand, and Vernon Roche's card face. | On a phone: Novigrad with the panels lowered. |

The screenshots and the demo show the game's artwork, so they are not in this repository. `tools/readme-media.ts` takes them from the live site with a fresh browser profile, no save, and progress marked by hand; the site serves them from `/readme/`.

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

To refresh the README's media, run `node tools/readme-media.ts --base https://witcher3-map.antonylunev.workers.dev` before a deployment. It writes the screenshots, `demo.webm` and the animated `demo.webp` into `public/readme/`, which git ignores and the build copies into the site.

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
