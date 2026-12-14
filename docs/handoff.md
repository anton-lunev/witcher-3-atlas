# Handoff (2026-12-14)

State of the atlas work at the end of the 2026-12-14 round, for the next session or agent. `AGENTS.md`, `docs/stack.md` and `docs/ui.md` still win over anything here.

## Where things are

| What | Where |
|---|---|
| main | `E:/Projects/witcher-3-atlas`, at the same commit as the working branch, pushed to `origin` (public GitHub repository) |
| Working branch | `anton-lunev/Witcher-Map` in `C:/Users/2hamm/orca/workspaces/witcher-3-atlas/Witcher-Map` |
| Ledger (git-ignored) | `.superpowers/sdd/2026-12-09-followups/progress.md` in the working checkout |
| Parked Minors (git-ignored) | `.superpowers/sdd/2026-12-09-followups/final-wave-minors.md` in the working checkout |
| Archived lane notes | `.superpowers/sdd/lane-archive/<lane>/` in the working checkout |

`.superpowers/` holds game art and must never be committed. It lives only in the working checkout on this machine.

## Done since the last handoff

`git log --first-parent da8b1d15..main` lists the 52 merges and fixes. The largest groups:

| Area | What it brought |
|---|---|
| Oracles | Five oracle lanes (A to E) on map camera, links, search ranking, item draws and completion counting; `@tanstack/oracles` suites stay in `tests/oracles` |
| Simplify and prune | Every `src/`, `tools/` and `tests/` folder simplified or pruned with identical output, computed styles or real-game bytes |
| Craft | Taste Skill review fixes: narrow-phone tabs, focus rings, 44 px targets, heading levels, press and hover feedback |
| Gear | Gear for my level (best Relic and Witcher gear for the level ±2 per slot), compared with the save's equipped gear; game-style item cards with the equipped piece beside them in the same stat order; swords show the game's ±10 % damage range and rounded differences; owned and learned marks wherever an item is listed; a selected row says where else the item and its diagram are, with region links |
| Gwent | The list checks the save's cards, shows strength, groups by row type and sorts by strength; the hover card is the game's deck-builder card face (34 parts from `deck_builder.redswf`) |
| Filters panel | Draft A: one header per group with fold state, view options under View, tools in a footer, Reset filters, level captions, F opens Filters |
| Map | Region maps continue past their art as heavily blurred, feathered mirrors; blank tile levels are skipped (Vizima opens on its floor plan); home intro on glass with mirrored painting edges |
| Smaller | Guarded Treasure guardians and their quests; Spiral monsters without a real limit read "Respawns"; 40 px menu rows; glass region menu; atlas tooltips on card headers; UI SDK beta.25 and dependency updates |

Last verification: `pnpm check` on `056e9bde` passed (3,663 tests). Real data in `public/` comes from the extract of `c2af3ff4` (the Gwent card face branch with main merged in).

## Left to do

### Owner decisions

Nothing below is decided. Ask the owner.

- Equipped weapon damage typed by the owner: the save keeps no rolled damage, so the owner's Torlunn stays a span (264 to 320) and its differences a range. Offered: type the game's value (309) once on the Equipped card for exact differences.
- SEO publication items.
- Should Ukrainian or Belarusian browsers start in Russian? Recommended: English for Ukrainian.
- Kaer Trolde armorer: the atlas reads it as no merchant; needs an in-game check.
- The Worker name, deploy and the first CI run. Never run `wrangler deploy` or log in to Cloudflare without the owner.

### Round-end chores

- Bundle budget overruns on six routes (known `validate-dist` failures).
- The real-game strings count test is stale (5,950 against 5,971).
- Delete the save copies in the controller's scratch `probe-saves/` when save work is done.
- A quiet-machine real-data performance before/after.

### Final-wave Minors

`final-wave-minors.md` holds what reviews parked, among them SaveStatusChip's stale comment, FilterSection's `disabled:` styling, Gwent checklist minors and a Chromium cold-start spike.

### Worktrees

Every merged lane worktree and branch is removed. Lane worktrees that use real data junction `public/data` (sometimes `.superpowers`) to the working checkout: `cmd /c rmdir` each link before `git worktree remove`, or the removal deletes the real data.

## How to run things

- **Real-data extract** (reads the game, writes outside the repo): `node tools/extract/cli.ts --game-root 'F:/SteamLibrary/steamapps/common/The Witcher 3' --out <scratch>`, about 2.5 minutes. After merging a branch that touches extraction, run it from the merged state and check that only the expected files changed before copying it into `public/`.
- **Preview**: copy the extract's `atlas.json` and `data/` into `public/` (git-ignored), `pnpm build`, `node tools/validate-dist.ts`, then `pnpm exec vite preview --port 4173 --strictPort`. Lanes use another port and stop only their own PID.
- **e2e**: `ATLAS_BASE_URL=http://localhost:4173 pnpm exec playwright test`; the 2 "deployed origin" tests fail locally by design. Real-data journey: `ATLAS_REAL_DATA=1` with `e2e/quest-journey.real.spec.ts`.
- **Merge a lane**:
  1. `git merge --no-ff <lane>`, after checking that no commit in it has a `Co-Authored-By` line
  2. `rm -rf node_modules/.vite`
  3. `pnpm check`
  4. `git -C E:/Projects/witcher-3-atlas merge --ff-only anton-lunev/Witcher-Map`
  5. Check `origin/main..main` for `Co-Authored-By` lines, then `git push origin main`
- Known load flakes, each passing alone and on a rerun: pin-art caching, validate-dist 5 s timeouts, decoder-worker "All fibers interrupted", plan-alignment fit. "Vitest failed to find the runner" across many files means the cache was rebuilt mid-run: remove `node_modules/.vite/vitest` and rerun.

## Working rules the owner set

- Finished green work merges into main locally. No pull requests. Push main after every merge, with no AI co-author lines; deploy still needs the owner.
- Light review: one review per task; another fix round only for a clear bug; Minors go to the final wave.
- Speed: the controller makes one shared real extract per merged state; short re-reviews reuse the implementer's runs; e2e once per lane.
- Subagents run on Sonnet, Opus at medium effort, Neon or Astra, by how clear the task is. Astra (`gpt-6.3-astra`, high) reviews and fixes every task, on fixture data only. Never Fable and never forks. The one exception is an owner-requested end-of-round Fable UX critique.
- No `Co-Authored-By` lines in any commit.
- UI complaints get the smallest fix; never restyle unasked. UI choices go to the owner as drafts with screenshots.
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
