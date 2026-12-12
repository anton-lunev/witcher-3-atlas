# The Witcher 3 Atlas

A proposed interactive atlas of The Witcher 3, built from installed game data. Players can explore the world overview, painted regional maps, outdoor minimaps and interior floors, with optional local save synchronization.

## Start here

- [Product specification](docs/product.md) records the player experience and the decisions already made.
- [Implementation plan](docs/superpowers/plans/2026-12-07-atlas.md) identifies the first playable milestone, task dependencies, proposed interfaces, verification steps and release criteria.
- [Stack decisions](docs/stack.md) records the chosen libraries and tools, the versions checked, what was measured, what was rejected and what is still open.
- [Game data and evidence](docs/data-sources.md) identifies the files, the proven extraction results, and the joins that still need investigation.

**Handoff to the implementing agent.** Read the four documents, then implement the Velen vertical slice first. Demonstrate a quest objective, its entrance, the outdoor layer switch and the correct interior floor. Report the source of each placement and any unresolved relationships before scaling extraction to every region. A machine without the game can implement and test against synthetic fixtures; calibrating actual artwork and claiming game coverage require the corresponding game files.

The repository holds the scaffold so far: a React app with routing and translated text, the data schemas, the lint, test and CI setup, and the first parts of the extractor. Install with `pnpm install`; `pnpm check` runs the types, lint, formatting, translation checks and tests, `pnpm dev` starts the development server and `pnpm test:e2e` runs the end-to-end tests. Rules for agents are in [AGENTS.md](AGENTS.md), and the plans and decisions under [docs/](docs/). Production datasets and the hosting deployment are future deliverables.

## Extracting the data

`pnpm run extract --game-root <path>` reads an installed copy of the game and writes the atlas data. It reads the game folder and never writes to it. The flags:

- `--game-root` is required: the folder the game is installed in, the one that holds `bin` and `content`.
- `--out` is the folder that receives the data. It defaults to `public`.
- `--detail-regions` is a comma-separated list of region IDs that get tiles, interiors and quests. When omitted, every region discovered in the game gets them; pass a subset for a faster local run. Each ID is checked against the regions the game has.
- `--room-fit` also runs the Toussaint room fit (`docs/data-sources.md`, Room fit). It places no picture in build `5.0.0.1145604` and adds about a minute, so it is off unless passed; with it, the coverage report counts its verdicts.

The extractor writes `atlas.json` into the output folder, and under `data/` a coverage report, a manifest and a features file for each region, and the English strings. The data file names carry a hash of their content. It also writes `data/.atlas-export`, which marks the folder as one the extractor wrote. A successful run replaces `atlas.json` and `data/` every time. It replaces them only when `data/.atlas-export` is there: if the output folder holds an `atlas.json` or a non-empty `data/` without that file, the extractor stops and deletes nothing. A run that fails before it starts writing leaves the previous output as it was. When the coverage counts differ from the counts measured for the game build, the run prints a warning; for a build without measured counts it prints a note.

`pnpm run data:fixtures` builds a small synthetic game in `.fixture-game/` and extracts it into `public/`, so the app and its tests work without the game. On a fresh clone, run it before `pnpm test:e2e`. `pnpm run data:fixtures:real-scale` grows that fixture to the size of a real extraction, for performance work without the game ([docs/performance.md](docs/performance.md)).
