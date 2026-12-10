# Handoff (2026-12-10)

State of the atlas work at the end of the 2026-12-09 follow-up rounds, for the next session or agent. `AGENTS.md`, `docs/stack.md` and `docs/ui.md` still win over anything here.

## Where things are

| What | Where |
|---|---|
| main | `E:/Projects/witcher-3-atlas`, at the same commit as the working branch. Not pushed. |
| Working branch | `anton-lunev/Witcher-Map` in `C:/Users/2hamm/orca/workspaces/witcher-3-atlas/Witcher-Map`, same commit as main |
| Ledger (git-ignored) | `.superpowers/sdd/2026-12-09-followups/progress.md`: every merge, ruling and dispatch in order |
| Parked Minors (git-ignored) | `.superpowers/sdd/2026-12-09-followups/final-wave-minors.md` |
| Rulings on owner design questions | `.superpowers/sdd/2026-12-09-followups/final-wave-rulings.md` |
| Archived lane notes | `.superpowers/sdd/lane-archive/<lane>/` (lanes aa to ai, b, c) |

`.superpowers/` holds game art and must never be committed. The files above live only in the main worktree on this machine.

## Done

Every lane below is merged into the branch and into main. Commits are the merge commits on the first-parent line.

| Merge | What it brought |
|---|---|
| `d802c63` lane ad | Card titles from notice boards and signposts (a board wins only for pins inside its town, 1/8 of the spacing rule), stock inside the card's scroll, legend and wording fixes |
| `a420029` lane af | Phone bottom sheet, sideways side panel, laptop layout, selected pin kept in the open map |
| `f56d055` | Browser tests pre-bundle UI SDK's drawer and tabs (a cold Vite cache loaded React twice) |
| `7a1d990` lane ag | Global search across every region and the world view: one row per item, places nearest first, verbs from the data ("Sold by", "Found in", "Picked at") |
| `8e8bbaf` lane ac | Quests end to end: play order from the quest graph (a phase file returns only to the block that entered it), spoiler-safe objectives, story-order journal, chain levels. Ratchets: rewards not last ≤ 15, kill before investigation ≤ 18, unreached in the first three ≤ 3 |
| `93742da` lane ah | Indoor plans fitted to their buildings: one pooled fit per picture, roof veto (`ROOF_GAIN` 0.015), Novigrad and White Orchard artwork offsets in `tools/tiles/artwork-offsets.json`, plan alignment report in `tools/plan-alignment/` |
| `c118804` | Phone sheet lists scroll to their end at every height |
| `ee3164e` lane ae | Map interaction: place names keep clear of pins, panels, quest marks and screen edges; hubs ranked by pins from the region file (filter-independent); hub names may sit under quest marks as a last tier, drawn below them; one Tab stop per group; Back steps through selections |
| `575b7ff` | Real-data quest journey follows one-level plans and waits for the phone panels after a reload |
| `4a7e06b` lane ai | Variant twins: of two decorations defining one room, the floor whose picture draws it less is dropped (12 duplicate floors on the Toussaint corner houses) |
| `2672289` lane aj | White vector pins for the honeycomb, hollow tree and Gwent player; the game's dead-enemy cross for corpses (see below) |

Earlier rounds (world view, legend, caves, loot, merchants, Gwent, found marks, quest starts, item icons, overview minimap) are on the same line; `git log --first-parent` lists them.

Last verification: cold-cache `pnpm check` passed on `2672289` (1438 tests); real-data quest journey 3 of 3 on desktop and phone; fixture e2e 13 passed (the 2 "deployed origin" smoke tests fail under a local preview by design).

## Lane aj (icons), merged as `2672289`

- Ask: "fix icons, additionally honeycomb icons should be vector white in the same style as others".
- Honeycomb, hollow tree and Gwent player are now white vector pins drawn at extract time, in the Container pin's outline style. Their exemptions are recorded in `docs/ui.md` 7.4 and 11.6.
- Corpse containers get a new `Corpse` symbol: the game's world-map `EnemyDead` cross, rebuilt at extract time as a white line over a dark line. The legend's "Container kinds" rows show each kind's icon.
- Left open:
  - the Gwent fan is drawn by eye, not traced from `cg700_base_deck`;
  - the corpse's selected state is exempted from the fidelity diff, not compared;
  - no fixture region has a corpse container, so no browser test draws a corpse pin;
  - a missing `EnemyDead` frame raises an unresolved row even when a region has no corpses;
  - the fidelity run exits 1 on unrelated `frames/frameHeader*` and `frames/frameSelect*` boxes that have no manifest entry.

## Left to do

### Owner decisions

Nothing below is decided. Ask the owner.

- Next features (from the Fable UX critique list): completion totals, item to sources, Gwent checklist, language switch, copy link, custom markers, monsters.
- Gwent card labels are the game strings "Unit Card Combat Row/Strength/Special Ability". Shorten (English only) or keep?
- Item names ending in "- untranslated" (4 Ofieri diagrams). Hide the suffix?
- 35 items without a name string show their ID ("Guard Lvl1 A Armor 1"). Hide the name, or use a kind word?
- 7 "other" containers once titled "Treasure Chest" (one a casino casket) now show the kind word. Keep or restore?
- Kaer Trolde armorer: the atlas reads it as no merchant; needs an in-game check.
- Unreached quest steps listed apart under "Order not known" (needs a schema flag).
- "hive" as a search word.
- Push, the Worker name, deploy and the first CI run. Never run `wrangler deploy` or log in to Cloudflare without the owner.

### Unmerged branches

- Lane h (`anton-lunev/atlas-lane-h`): 3 Grok perf commits that fit the class merge tables. Merge or delete: the owner's call.
- Lane j: its changes are already in main (patch-equivalent). The branch can go.

### Follow-ups

- **Toussaint rich houses** (lane ai round 2): fit scale, turn and shift through the interior area GUID link to its template's furniture (311 floors covered), only where furniture meshes and the trigger outline agree within a tolerance derived from aligned floors, with ah's roof veto, and gated so other regions don't change. Two unit tests; sheets for `04_a_2v`, `01_c_2v`, `03_a_1v_3f`.
- **Reims sq310 house**: the refused ground floor draws at stored scale while the upper floors use ×1.245. Give a refused picture its building's scale when its own trigger fit agrees.
- **Indoor plan leftovers**: lighthouses and ships, mesh bounds.
- **Phone**: with the sheet at half, under 96 px of map remains; Go inside places the plan partly under the tracker and sheet.
- **Toussaint card titles** still name "Metinna Gate" and "Dun Tynne Crossroads"; settlement names from game data need a schema change.
- **Name rank** computed in the extractor (counting merchants without a Gwent pin) needs a schema change.

### Final-wave Minors

`final-wave-minors.md` holds 60 numbered open items plus per-lane lists. The numbered items break down as ui-text 6, ui-layout 16, data-extract 6, docs 12, tests 8, perf 2, other 10. Each has a file and line, and effort S, M or L. Most are S. Clear them in one or two batched lanes. The larger ones:

- E3: trigger-area quest clues become search areas (L).
- E4: Gwent quests table.
- E5: container `displayName`.
- O7: the expansion filter does nothing correct for containers.
- P1: per-kind totals instead of loading the full containers file.
- P2: decoded floor memory in the interiors extractor.
- L10 and L11: cave picker and footprints using the plan outline.
- Search (lane ag): "Show all" for a one-letter query renders 5,255 options; fuzzy noise.
- Legend (lane y): the open legend covers a third of the map at 1920×1080.

All 14 owner design questions in that file are settled: 13 by the controller's rulings in `final-wave-rulings.md`, and the honeycomb one by lane aj.

### Worktrees to clean

`atlas-lane-d` to `atlas-lane-z`, `atlas-lane-h`, `atlas-lane-aj` and `scratch-check` remain; every branch except h is in main. Archive a lane's `.superpowers/` into `.superpowers/sdd/lane-archive/<lane>/` before removing its worktree. The empty `atlas-lane-b` and `atlas-lane-c` folders are locked by another process and can be deleted once it lets go.

## How to run things

- **Real-data extract** (reads the game, writes outside the repo): one per merged state, shared by all reviewers. The latest is `C:/Users/2hamm/AppData/Local/Temp/claude/e9281a9f0858dd97/55adae91-fb9a-4631-b948-2583d273c30e/scratchpad/extract-93742da`; its log ends with "atlas.json written". The scratchpad can be cleared, so expect to make a new one.
- **Preview**: build, copy the extract into `public/`, then `pnpm exec vite preview --port 4173 --strictPort`.
- **Real-data e2e**: `ATLAS_REAL_DATA=1 ATLAS_BASE_URL=http://localhost:4173 pnpm exec playwright test e2e/quest-journey.real.spec.ts`. The fixture specs open `/fixture-land` and fail against real data by design.
- **Demo screenshots**: `node <scratchpad>/demo/shots.mjs <repo> <baseUrl> <outDir>` takes 12 shots (world view, region zooms, laptop, phone, sideways, search, quest, merchant card, cross-region); `ONLY=<regex>` runs a subset. The last demo page is `round6-demo-5b8.html` in the Orca chat scratch folder. Both live outside the repo and may be gone.
- Last real-data run: extract `extract-2672289` (scratchpad), real quest journey 2 of 2 on desktop and phone, 12 demo shots in `final-2672289`.
- **Merge a lane**:
  1. `git merge-tree --write-tree --name-only HEAD <lane>`
  2. `git merge --no-ff`
  3. `rm -rf node_modules/.vite`
  4. `pnpm check`
  5. `git -C E:/Projects/witcher-3-atlas merge --ff-only anton-lunev/Witcher-Map`

## Working rules the owner set

- Finished green work merges into main locally. No pull requests. Push only when asked.
- Light review: one review per task; another fix round only for a clear bug; Minors go to the final wave.
- Speed: the controller makes one shared real extract per merged state; short re-reviews reuse the implementer's runs; e2e once per lane.
- Subagents run on Sonnet, Opus at medium effort, Neon or Sol, by how clear the task is. Never Fable and never forks. The one exception is an owner-requested end-of-round Fable UX critique.
- Work in parallel lanes, and keep dispatching open work while an owner question waits.
- End each round with screenshots for the owner. Test locally before any deploy.
- Goal: the most comprehensive Witcher 3 map, built from game files. Never copy others' curated content or screenshots.
- Usability beats copying the game's layout; keep the Witcher look. Pins go on maps, not in lists. Indoor plans line up with their buildings on the world map.

## Safety constraints

- The game folder `F:\SteamLibrary\steamapps\common\The Witcher 3` is read-only and never an output folder. No game file contents in the repository.
- Never send game artwork to external services. Workers from other providers (Sol, Neon, Grok) get fixture data only: never real data, never the game folder.
- Stage files by explicit path; never commit `goldfish_review_report.md`. Never use a bare `git stash`.
- Never bypass pnpm's `minimumReleaseAge`. Commands are `pnpm exec` or `pnpm dlx <package>@<exact version>`.
- Never file or comment on upstream UI SDK issues.
