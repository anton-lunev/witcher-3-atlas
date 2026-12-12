# Handoff (2026-12-12)

State of the atlas work at the end of the 2026-12-12 round, for the next session or agent. `AGENTS.md`, `docs/stack.md` and `docs/ui.md` still win over anything here.

## Where things are

| What | Where |
|---|---|
| main | `E:/Projects/witcher-3-atlas`, at the same commit as the working branch. Not pushed. |
| Working branch | `anton-lunev/Witcher-Map` in `C:/Users/2hamm/orca/workspaces/witcher-3-atlas/Witcher-Map` |
| Ledger (git-ignored) | `.superpowers/sdd/2026-12-09-followups/progress.md` in the working checkout: every merge, ruling and dispatch in order |
| Parked Minors (git-ignored) | `.superpowers/sdd/2026-12-09-followups/final-wave-minors.md` in the working checkout |
| Archived lane notes | `.superpowers/sdd/lane-archive/<lane>/` in the working checkout |

`.superpowers/` holds game art and must never be committed. It lives only in the working checkout on this machine.

## Done since the last handoff

`git log --first-parent f88ee545..main` lists all 83 merges and fixes. The largest groups:

| Area | What it brought |
|---|---|
| Monsters | Spawn extractor, bestiary entries with kill rule, art, drops and levels, monster pins and cards, traits (resistances, oils, regeneration). Guardians stand at their guard areas (spawns 723 to 1,601); disguised and quest monsters join their bestiary entries |
| Performance | Harness with repeatable scenarios; cold start (3 font files instead of 516, map resolved with its route, staged mount, bundle budgets); memory, React runtime, data, map and perceived-performance passes |
| SEO | Entity deep links, prerendered hubs, Guide tab, Worker item pages, `validate-dist` |
| Map | Overlapping pins spread on hover when grouping is off (`src/map/spread.ts`); every ungrouped pin keeps its spot at every zoom; a mouse press keeps the hover glow; world-view hubs only lighten on hover |
| Saves | Latest save names the save it follows, re-checks on window focus and is the default for a new folder; unreadable progress is backed up once |
| Component reuse | `docs/superpowers/plans/2026-12-12-component-reuse.md`, S0 to S9: one button base with variants, shared dialog shells, `Disclosure`, `CheckControl`, fields and menus (`menu-classes.ts`), `ActionRow` and `ViewHeader`, `ListRow`, text roles and `TypeMark`. Each slice was proven with 0-pixel screenshot diffs |

Last verification: `pnpm check` on `c2ac5539` passed (2512 tests). Real data in `public/` comes from the extract of `cc479ecb`.

## Left to do

### Owner decisions

Nothing below is decided. Ask the owner.

- Menu row height: A, every menu row 40 px (only the desktop language menu changes, 32 to 40); B, all 44; C, keep. Recommended A. One `size` in `LanguageSwitch.tsx` (B also `MapFilters.tsx`, `SelectField.tsx`).
- Region dropdown fill: glass suggested (`popupSurface` fill of the region select).
- The Spiral endrega pin shows "×103,389": read it as respawns?
- Filters panel draft G1 (recommended B). The drafts are uncommitted in the `t3/filters-panel-drafts` worktree.
- Oracle questions. The exploration is uncommitted in the `t3/oracles-explore` worktree.
- F1: the F key opens Filters.
- The 1280×600 home letterbox.
- SEO publication items.
- Should Ukrainian or Belarusian browsers start in Russian? Recommended: English for Ukrainian.
- Kaer Trolde armorer: the atlas reads it as no merchant; needs an in-game check.
- Push, the Worker name, deploy and the first CI run. Never run `wrangler deploy` or log in to Cloudflare without the owner.

### Round-end chores

- Delete the o3 save copies in `oracle-kit/probes/o3-save-reader/saves/`.
- A quiet-machine real-data performance before/after.

### Final-wave Minors

`final-wave-minors.md` holds what reviews parked.

### Worktrees

Every merged lane worktree and branch is removed; only the two draft worktrees above remain. Lane worktrees that use real data junction `public/data` (sometimes `.superpowers`) to the working checkout: `cmd /c rmdir` each link before `git worktree remove`, or the removal deletes the real data.

## How to run things

- **Real-data extract** (reads the game, writes outside the repo): `node tools/extract/cli.ts --game-root 'F:/SteamLibrary/steamapps/common/The Witcher 3' --out <scratch>`, about 90 s. The latest is `C:/Users/2hamm/AppData/Local/Temp/claude/3443dc1a7ae13939/f51fb8bb-7659-4924-93fc-fec6d5c56a34/scratchpad/extract-mu` (main `cc479ecb`); the scratchpad can be cleared.
- **Preview**: copy the extract's `atlas.json` and `data/` into `public/` (git-ignored), `pnpm build`, `node tools/validate-dist.ts`, then `pnpm exec vite preview --port 4173 --strictPort`. Lanes use another port and stop only their own PID.
- **e2e**: `ATLAS_BASE_URL=http://localhost:4173 pnpm exec playwright test`; the 2 "deployed origin" tests fail locally by design. Real-data journey: `ATLAS_REAL_DATA=1` with `e2e/quest-journey.real.spec.ts`.
- **Merge a lane**:
  1. `git merge --no-ff <lane>`, after checking that no commit in it has a `Co-Authored-By` line
  2. `rm -rf node_modules/.vite`
  3. `pnpm check`
  4. `git -C E:/Projects/witcher-3-atlas merge --ff-only anton-lunev/Witcher-Map`
- Known load flakes, each passing alone and on a rerun: pin-art caching, validate-dist 5 s timeouts, decoder-worker "All fibers interrupted", plan-alignment fit. "Vitest failed to find the runner" across many files means the cache was rebuilt mid-run: remove `node_modules/.vite/vitest` and rerun.

## Working rules the owner set

- Finished green work merges into main locally. No pull requests. Push only when asked.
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
