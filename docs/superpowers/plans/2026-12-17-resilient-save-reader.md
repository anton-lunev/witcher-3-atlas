# Resilient Save Reader Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A format change or damage in one part of a save costs only that part. The atlas names the part, and the reader skips records it does not know.

**Architecture:** Only the essentials can fail a whole save: the container, the versions, the playthrough ID and the world. `readBody` reads every other part in isolation, and the snapshot lists the parts it could not read, with a reason. The part fields become optional, so the type checker finds every consumer. Each consumer shows an unread part as unknown, never as "not done". A generic walker reads `SXAP` record lists and CR2W property lists by their sizes and replaces the hand-written skips.

**Tech Stack:** TypeScript, Effect 4 Schema, React 19 (React Compiler), Vitest (unit and Browser Mode), i18next.

**Spec:** `docs/superpowers/specs/2026-12-17-resilient-save-reader-design.md`

## Global Constraints

- **Commands:** `pnpm dlx pnpm@12.29.0 <args>`. Never npx, npm or `@latest`.
- **Checks:** `pnpm dlx pnpm@12.29.0 run check` passes before every commit.
- **Comments:** no JSDoc; a comment is one or two lines on a quirk or trade-off.
- **React Compiler:** no `useMemo`, `useCallback` or `memo`.
- **Effect:** read `node_modules/effect/AGENTS.md` before writing Effect code.
- **Schema:** read `docs/superpowers/plans/2026-12-07-atlas.md` before changing it.
- **UI text:** goes through `t(…)` in every locale under `src/i18n/locales`; AI translations are fine.
- **Agent bridge:** a new or changed control is a UI SDK part with a unique name, covered by the agent test.
- **Data:** implementers and reviewers use fixtures only. The controller runs the real-save check (`ATLAS_SAVES_ROOT`) before each merge.
- **Strictness:** no check inside a part gets looser. Only the consequence of a failure changes.
- **Whole or nothing:** a part reads whole or not at all.
- **Truncated reads:** a read that stops early (`CorruptSave.truncated`) still fails the whole save, so the folder retries it.
- **Commits:** stage files by explicit path; no AI attribution lines.

## Review Focus

- **A file still being written:** a truncated read in any part must stay a whole-save truncated failure, never become a snapshot with unread parts. Expected: no label, and a retry on the next size.
- **Marks the user set:** an unread part must never clear, downgrade or overwrite progress already set, by the user or by an earlier save. Expected: those states are untouched.
- **Snapshots stored before this change:** they have no `unread` list. Expected: they decode and behave as fully read.
- **The newest save with an unread part:** it still becomes the sync source. Expected: the unread part shows unknown, and nothing from that part is carried over from an older save.
- **Agents:** an agent asking for progress from an unread part gets "unknown", not "not done".

---

### Task 1: Read every non-essential part in isolation

**Files:**
- Modify: `src/data/schema.ts` (`SaveSnapshot`, new `SavePart`, `UnreadPart`)
- Modify: `src/saves/formats/sav3.ts` (`readBody`, `SaveBody`)
- Modify: `src/saves/decode.ts` (`decodeSave`)
- Modify: `src/saves/rpc.ts`, if its schema needs the new shape
- Modify: `tools/fixtures/save.ts` (one fault per part)
- Modify: the real-save check added by the lane before this plan (`ATLAS_SAVES_ROOT`)
- Test: `tests/saves/decoder.test.ts`
- Docs: `docs/data-sources.md` (Save files, Checks)

**Interfaces:**
- Produces in `schema.ts`:
  - `SavePart = Schema.Literals(["player", "mapPins", "journal", "trackedQuest", "containers", "gwent", "recipes", "inventory", "facts"])`
  - `UnreadPart = Schema.Struct({ part: SavePart, reason: Schema.Literals(["newerGame", "damaged"]) })`
- Produces in `SaveSnapshot`:
  - `unread: Schema.optionalKey(Schema.Array(UnreadPart))`;
  - `player`, `known`, `discovered`, `disabled`, `journal`, `opened` and `gwent` become `Schema.optionalKey(...)`. Each is absent exactly when its part is in `unread`. `mapPins` covers `known`, `discovered` and `disabled` together.
  - `inventory`, `facts`, `knownRecipes` and `trackedQuest` stay optional. They are listed in `unread` only when reading failed, not when the save lacks them.
  - A schema check rejects a part that is both present and unread.
- Consumes: the newest-known game version constant that the earlier label lane added next to the supported versions in `decode.ts`. A part's reason is `newerGame` when the save's game version is above it, and `damaged` otherwise.

- [ ] **Step 1: Write the failing tests.**
  - In `decoder.test.ts`, `test.each` over the nine parts × save versions 64, 66 and 68, wherever the part exists in that version. A fixture with that part's fault decodes, and has `unread` equal to `[{ part, reason: "damaged" }]`, the part's fields absent and every other part equal to the clean fixture's.
  - Also:
    - the same fault in a fixture whose game version is above the newest known gives `reason: "newerGame"`;
    - a truncated fixture still returns `Corrupt` with `truncated: true`;
    - a fault in `playthroughId` or `world` still returns `Corrupt`;
    - a stored snapshot without `unread` decodes through `SaveSnapshot`.
- [ ] **Step 2: Run the tests to see them fail.**
  - Run: `pnpm dlx pnpm@12.29.0 exec vitest run --project unit tests/saves/decoder.test.ts`
  - Expected: the new cases fail.
- [ ] **Step 3: Implement.**
  - In `sav3.ts`, `readBody` wraps each part's reader in one helper that catches a non-truncated `CorruptSave` and records the part. A truncated failure is rethrown, and so are defects.
  - Parts reached through a shared root must not fail together. For example, `universe` feeds the player, the inventory and the recipes, so a missing shared root fails each part that needs it, not the save.
  - `decodeSave` maps the failed parts to `unread` with the reason.
- [ ] **Step 4: Run the tests to see them pass.** Same command; expected PASS.
- [ ] **Step 5: Real-save check.** Report the unread parts per file, and fail when a supported save has any unread part.
- [ ] **Step 6: Commit.** Run `check` first.

### Task 2: Show unread parts as unknown everywhere

**Files:**
- **Modify:** every consumer the type checker flags after Task 1. These include `src/saves/join-worker.ts`, `src/saves/progress.ts`, `src/state/progress-import.ts`, `src/saves/bestiary.ts`, `src/saves/save-view.ts`, `src/saves/PlayerMarker.tsx`, `src/saves/FollowPlayer.tsx`, `src/saves/CharacterPanel.tsx`, `src/items/equipped-gear.ts`, `src/items/ItemBrowser.tsx`, `src/quests/QuestPanel.tsx`, `src/gwent/*` and `src/map/features.ts`.
- **Modify:** `src/saves/SaveStatus.tsx`, `src/saves/SavePicker.tsx` and `src/i18n/locales/*/ui.json`.
- **Test:** the browser tests next to each consumer (`tests/saves/*`, `tests/routes/*`) and the agent test under `tests/agent/`.
- **Docs:**
  - `docs/superpowers/plans/2026-12-10-save-sync.md`, how unread parts sync;
  - `docs/ui.md`, the status line and the unknown state.

**Interfaces:**
- **Consumes:** `SaveSnapshot.unread` and the optional part fields from Task 1.
- **Produces:**
  - Save progress from a snapshot with unread parts carries no state for objects that only those parts decide. Those objects fall back to what they show with no save loaded.
  - The import into the user's own marks skips unread parts entirely.
  - The status line names the unread parts and the reason.

- [ ] **Step 1: Write the failing tests.**
  - **Journal:** with `unread: [{ part: "journal", reason: "damaged" }]`, quest rows show no save state, not "not done", and the progress counts leave the quests out instead of counting them undone.
  - **Map pins:** with `mapPins` unread, pins are not marked undiscovered by the save.
  - **Inventory:** with the inventory unread, the character panel and the owned marks say the inventory is unknown.
  - **Player:** with the player unread, there is no player marker and Follow is unavailable.
  - **Status line:** it reads like "Read from your save, except the inventory — saved by a newer game version", in English and one other locale.
  - **Picker:** the save is marked but still selectable.
  - **Marks:** a user mark on a quest survives a sync whose journal is unread.
  - **Agents:** the agent tool's view of progress says "unknown" for the unread part.
- [ ] **Step 2: Run them to see them fail.**
- [ ] **Step 3: Implement** each consumer, the status line, the picker mark and the text.
- [ ] **Step 4: Run them to see them pass.** Then run the full `check`.
- [ ] **Step 5: Commit.**

### Task 3: A generic walker for record lists and property lists

**Files:**
- Create: `src/saves/formats/records.ts`
- Modify: `src/saves/formats/sav3.ts` (`findProperty`, `findInventory`, `readLevel` and any other walk that skips entries by size)
- Modify: `tools/fixtures/save.ts` (insert unknown records and properties)
- Test: `tests/saves/records.test.ts`, `tests/saves/decoder.test.ts`
- Docs: `docs/data-sources.md` (the entity store and property list layouts)

**Interfaces:**
- **Produces, in `records.ts`:**
  - `walkRecords(tree, start, end)` returns `{ records: ReadonlyArray<SaveRecord>, end: number, state: string | undefined }`;
  - `SaveRecord` is `{ tag: "BLCK" | "AVAL" | "PORP" | "ROTS"; name: string; type?: string; at: number; value: number; size: number }`;
  - `walkProperties(tree, start, end)` returns `ReadonlyArray<{ name: string; type: string; value: number; size: number }>`.
  - Both check every size against `end` and fail with `CorruptSave` as today.
  - `state` is the name after the records, `undefined` for None.
- **Consumes:** `SaveTree.nameAt`, `SaveReader`.

- [ ] **Step 1: Write the failing tests.**
  - In `records.ts`'s tests: a list with an unknown tag-sized record and an unknown property is walked, and the unknown entries are returned, not rejected.
  - A size that runs past `end` fails.
  - The name after the records comes back as `state`.
  - In `decoder.test.ts`: fixtures with unknown records or properties inserted into Geralt's store, the level manager and the horse manager decode to the same snapshot as the clean fixture, in versions 64, 66 and 68.
  - A known name with the wrong type fails only its part (Task 1).
- [ ] **Step 2: Run them to see them fail.**
- [ ] **Step 3: Implement** `records.ts`, then switch `sav3.ts` to it. Item lists, the facts table and journal entries keep their hand-written layouts.
- [ ] **Step 4: Run them to see them pass.** Then run the full `check`.
- [ ] **Step 5: Commit.**

## Execution

Owner decision, 2026-12-17: implementation by Astra (codex `gpt-6.3-astra`, high), one task per lane, fixtures only. A fresh Astra lane reviews each task. The controller runs the real-save check and merges after each review. Task 1 waits for the lane that adds the real-save check and the newest-known game version.
