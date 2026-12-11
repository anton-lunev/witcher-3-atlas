# Handoff (2026-12-11)

State of the atlas work at the end of the 2026-12-11 round, for the next session or agent. `AGENTS.md`, `docs/stack.md` and `docs/ui.md` still win over anything here.

## Where things are

| What | Where |
|---|---|
| main | `E:/Projects/witcher-3-atlas`, at the same commit as the working branch. Not pushed. |
| Working branch | `anton-lunev/Witcher-Map` in `C:/Users/2hamm/orca/workspaces/witcher-3-atlas/Witcher-Map` |
| Ledger (git-ignored) | `.superpowers/sdd/2026-12-09-followups/progress.md`: every merge, ruling and dispatch in order |
| Parked Minors (git-ignored) | `.superpowers/sdd/2026-12-09-followups/final-wave-minors.md` |
| Archived lane notes | `.superpowers/sdd/lane-archive/<lane>/` |

`.superpowers/` holds game art and must never be committed. The files above live only in the main worktree on this machine.

## Done since the last handoff

Every lane below is merged into the branch and into main; `git log --first-parent 2672289..main` lists all 59 merges. The largest:

| Merge | What it brought |
|---|---|
| `51f94e8`, `eaecd9a` | Completion totals per region and for the game; item to sources (a search, popover or Gwent card opens the item's places on the map) |
| `f1917a7` | Gwent cards checklist and the left-panel tabs (Filters, Quest journal, Gwent cards, Items) |
| `2de3271` to `26ea228` | Save files (Task 7): decoder in a worker over Effect RPC, inventory and stash, IndexedDB store, save folder service |
| `2fec8b1`, `e2fc7c4` | Player marker with Follow, Character panel with inventory and gear; save controls, "From your save", journal by save state |
| `8f79c80`, `d8d3fa1`, `e2ebeb8` | Items tab: every named game item, with how to get it (drops, containers, quest loot, crafts, rewards) |
| `b56d0d6`, `33b2530` | More item sources: fixed containers, people's drops, starting diagrams, account rewards, game drop chances, quest-given items. Items with no known source: 582 to 145 |
| `063ac08` to `964814a` | English and Russian: the extractor ships both text tables, Russian interface catalogue, language switch (end of the attribution; a globe in the Filters row below 64 rem) |
| `4cd2297` | Legend on one measured grid; translucent glass panels with blur |
| `40d2ef6` | Items a quest places in a positioned container are its contents: 53 tags joined, 68 items, 29 new container records, cards read "Put here by a quest" |
| `2307e69` | A link's pin drops only on a real move; the quest-start nudge re-checks its spot, built once per frame |
| `b9af5be` to `0328417` | Final wave: extractor and docs cleanup, search, cards and accessibility, saves hardening, inventories (a stated inventory replaces only a real include's), map races and the quest-start nudge, loot parameters passed only through includes and spawned loot entities |

Last verification: cold-cache `pnpm check` on `b328bf2` passed (1989 tests). A fresh real extract of `2307e69` serves the preview.

## Left to do

### Owner decisions

Nothing below is decided. Ask the owner.

- Ship the AI-drafted Russian strings (605 of 766) marked unreviewed?
- Should Ukrainian or Belarusian browsers start in Russian? Recommended: English for Ukrainian.
- Six UI proposals: unmount hidden tabs; 44 px Gwent Owned; Guide links on one line; key hints in the right column; one close control; one dialog footer. Recommended: 2, 3 and 5.
- Kaer Trolde armorer: the atlas reads it as no merchant; needs an in-game check.
- Lane h (`anton-lunev/atlas-lane-h`): 3 Grok perf commits. Merge or delete.
- Push, the Worker name, deploy and the first CI run. Never run `wrangler deploy` or log in to Cloudflare without the owner.

### Final-wave Minors

`final-wave-minors.md` holds what reviews parked; the 2026-12-11 triage marked 85 still valid and 8 for the owner. cf-M2 to M6 are fixed by `2307e69`, the load flakes by `6df22f0` (sheet rest waits, longer polls, a 30 s unit-test timeout) and ci-O1 by `b328bf2` (a name passes only through real includes; the page output is byte-identical).

### Worktrees

Every merged `t3/*` lane worktree is archived and removed. The old `anton-lunev/atlas-lane-*` branches are all in main except h.

## How to run things

- **Real-data extract** (reads the game, writes outside the repo): `node tools/extract/cli.ts --game-root 'F:/SteamLibrary/steamapps/common/The Witcher 3' --out <scratch>`, about 90 s. The latest is `C:/Users/2hamm/AppData/Local/Temp/claude/3443dc1a7ae13939/f51fb8bb-7659-4924-93fc-fec6d5c56a34/scratchpad/extract-main2` (main `2307e69`); the scratchpad can be cleared.
- **Preview**: copy the extract's `atlas.json` and `data/` into `public/` (git-ignored), `pnpm build`, `node tools/validate-dist.ts`, then `pnpm exec vite preview --port 4173 --strictPort`. Lanes use another port and stop only their own PID.
- **e2e**: `ATLAS_BASE_URL=http://localhost:4173 pnpm exec playwright test`; the 2 "deployed origin" tests fail locally by design. Real-data journey: `ATLAS_REAL_DATA=1` with `e2e/quest-journey.real.spec.ts`.
- **Merge a lane**:
  1. `git merge --no-ff <lane>`
  2. `rm -rf node_modules/.vite`
  3. `pnpm check`
  4. `git -C E:/Projects/witcher-3-atlas merge --ff-only anton-lunev/Witcher-Map`
- Known load flakes, each passing alone and on a rerun: pin-art caching, validate-dist 5 s timeouts, decoder-worker "All fibers interrupted", plan-alignment fit.

## Working rules the owner set

- Finished green work merges into main locally. No pull requests. Push only when asked.
- Light review: one review per task; another fix round only for a clear bug; Minors go to the final wave.
- Speed: the controller makes one shared real extract per merged state; short re-reviews reuse the implementer's runs; e2e once per lane.
- Subagents run on Sonnet, Opus at medium effort, Neon or Sol, by how clear the task is. Never Fable and never forks. The one exception is an owner-requested end-of-round Fable UX critique.
- Work in parallel lanes, and keep dispatching open work while an owner question waits.
- End each round with screenshots for the owner. Test locally before any deploy.
- Goal: the most comprehensive Witcher 3 map, built from game files. Never copy others' curated content or screenshots.
- Usability beats copying the game's layout; keep the Witcher look. Pins go on maps, not in lists. Indoor plans line up with their buildings on the world map.
- Languages: English and Russian for now. Every new `en/ui.json` key gets its Russian line in `ru/ui.json` in the same commit.
- The owner's save files are read-only personal data: copy them only to scratch, report counts only, never commit or send them.

## Safety constraints

- The game folder `F:\SteamLibrary\steamapps\common\The Witcher 3` is read-only and never an output folder. No game file contents in the repository.
- Never send game artwork to external services. Workers from other providers (Sol, Neon, Grok) get fixture data only: never real data, never the game folder.
- Stage files by explicit path; never commit `goldfish_review_report.md`. Never use a bare `git stash`.
- Never bypass pnpm's `minimumReleaseAge`. Commands are `pnpm exec` or `pnpm dlx <package>@<exact version>`.
- Never file or comment on upstream UI SDK issues.
