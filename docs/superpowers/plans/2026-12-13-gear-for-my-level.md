# Gear for my level Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A "Gear for my level" view in the Items tab listing, per slot and armour class, the best Relic and Witcher gear a player of level L can get at a fixed place on the map, for required levels L − 2 to L + 2.

**Architecture:** The extractor adds a small `gear` fact to each weapon and armour row of the search file: armour class, and the inputs that give the main stat and required level at any player level. One shared pure module (`src/data/gear.ts`) turns those inputs into "main stat and required level at level L for a source kind"; the extractor's existing level rules move into it, so the page and the extractor cannot disagree. A pure ranking module groups and ranks rows; a React view inside the Items tab renders them with the Items tab's rows, item view and set view.

**Tech Stack:** TypeScript, Effect Schema, React 19 + React Compiler, UI SDK, i18next, Vitest (unit + Browser Mode), Playwright.

**Spec:** `docs/superpowers/specs/2026-12-13-gear-for-my-level-design.md` (read it whole first; this plan argues from it).

## Global Constraints

- Read `AGENTS.md`; read `docs/superpowers/plans/2026-12-07-atlas.md` before the schema change (Task 1).
- Window: required level within L − 2 to L + 2; level 1–100 (`MAX_PLAYER_LEVEL`).
- Default rarity quality 4 and 5 ("Relic and Witcher gear"); the other choice adds quality 3 ("Magic and better").
- Slots, in order: steel sword, silver sword, crossbow, chest armour, gauntlets, trousers, boots; each armour slot split light, medium, heavy (`LightArmor`, `MediumArmor`, `HeavyArmor`; several tags: first of light, medium, heavy; none: no class line).
- Sources that count: `found`, `sold`, `crafted`. Never `picked`, `mayHold`, quest rewards, drops.
- Main stat: steel `SlashingDamage`, silver `SilverDamage`, armour pieces `armor`. Required level: the game's `GetItemLevel` as in docs/data-sources.md, Item tooltip (quality 5 − 2, quality 4 − 1, EP1 and OlgierdSabre rules).
- Ranking key: per source kind the low end of the main stat at L; the row's key is the highest of those; ties: quality desc, required level desc, name asc. Rows show the range over their sources.
- `GEAR_PER_SLOT` = 3. Group expander "Show {count} more {slot}". Map button "Show all on the map", disabled over `MAP_ITEMS_MAX` (100) with `items.browse.tooMany`.
- Text through `t(…)`, en + ru in the same commit; UI SDK parts with unique agent names; agent snapshot updated deliberately; no `useMemo`/`useCallback`/`memo`; comments per AGENTS.md.
- The search file still loads only when the Items tab is first shown (docs/ui.md §6.25, Load).
- Commands: `pnpm exec` / `pnpm dlx <pkg>@<exact>`; never npx, npm, @latest. Never `pnpm run data:fixtures` in a checkout whose `public/` holds real data. No Co-Authored-By lines; stage by explicit path.

## Review Focus

1. A name row whose definitions differ (two "Skellige breeches"): the `gear` fact must cover every definition (low of lows, high of highs, class only when they agree), never the first one silently. Test in Task 1.
2. Level at the edges: L = 1 and L = 100, and L inside vs outside an `AutogenUseLevelRange` item's bounds; the window must clamp at 1 and 100. Test in Task 2.
3. A Witcher gear (quality 5) item generated at L shows and matches as L − 2; a quality 4 EP1 item's extra − 1. Test in Task 2.
4. Changing the save, or switching to "Manual marks only", while a typed level is set: a new save refills the field; manual marks empty it only if it came from a save. Test in Task 3.
5. An equipped item with a rolled or scaling stat must dim nothing in its slot; an equipped fixed-stat item dims rows at or below it. Test in Task 3.

---

### Task 1: Gear facts in the search file

**Files:**
- Create: `src/data/gear.ts` (shared by extractor and page; pure, no Effect services)
- Modify: `src/data/schema.ts` (`SearchItem` gets `gear: Schema.optionalKey(GearFacts)`), `tools/extract/item-levels.ts` (move `GetItemLevel` and autogen arithmetic into `src/data/gear.ts` and import it back), the search index builder (find where `SearchItem` rows are made: `grep -rn "mayHold" tools/extract`), `tools/validate-dist.ts` if it checks search rows, `docs/data-sources.md` (Item tooltip: armour class; Search index: `gear`, bytes and counts)
- Test: `tests/extraction/gear-facts.test.ts`, `tests/data/gear.test.ts`

**Interfaces:**
- Produces in `src/data/gear.ts`:
  - `GearFacts` (Schema): `{ class?: "light" | "medium" | "heavy"; stat: "SlashingDamage" | "SilverDamage" | "armor" | "attack_power"; fixed?: { min: number; max: number }; autogen?: { base: { min; max }; perLevel: { min; max }; levelMin?: number; levelMax?: number; levelBonus: number; where: "range" | "everywhere" | "merchants" }; ep1?: true; levelLess?: number }` — exact field set is the implementer's, but it must be enough for the two functions below and documented in docs/data-sources.md.
  - `type SourceKind = "found" | "sold" | "crafted"`
  - `gearAt(facts: GearFacts, quality: number, level: number, source: SourceKind): { stat: { min: number; max: number }; required: { min: number; max: number } } | undefined` — main stat and the game's required level for a copy got from `source` by a player of `level`; `sold` uses levels `level` to `level + 2` for `where: "merchants" | "everywhere"`; undefined when the item has no main stat (crossbow without `attack_power`).
  - `requiredLevel(category: string, quality: number, stats: ..., flags): number` — the `GetItemLevel` port the extractor already uses.

- [ ] **Step 1: Write failing unit tests in `tests/data/gear.test.ts`** — `gearAt` on four fixture facts: fixed armour (`fixed: {min:135,max:135}` → stat 135–135 at any L, required as `GetItemLevel` gives); `range` steel sword with bounds 10–20 at L 5, 15, 30 (generated level clamps to 10, 15, 20, plus quality bonus); `everywhere` quality 5 silver sword at L 24 (required 22); `merchants` armour `sold` at L 24 gives the stat range for levels 24–26 while `found` keeps its fixed numbers. Expected numbers come from the formulas in docs/data-sources.md, Item tooltip, computed by hand in the test's comments.
- [ ] **Step 2: Run** `pnpm exec vitest run tests/data/gear.test.ts` — FAIL (module missing).
- [ ] **Step 3: Implement `src/data/gear.ts`**, moving the arithmetic out of `tools/extract/item-levels.ts` so `levelFacts` calls it; existing extraction tests must stay green unchanged.
- [ ] **Step 4: Write failing extraction test `tests/extraction/gear-facts.test.ts`** with the fixture writers (`tools/fixtures/write-resource.ts`, as other extraction tests): a chest armour tagged `MediumArmor` gets `class: "medium"`; one tagged `LightArmor` and `HeavyArmor` gets `light`; an untagged one has no class; two definitions of one name with armour 100 and 120 give `fixed` 100–120 and keep `class` only when both agree (Review Focus 1); a junk item has no `gear`.
- [ ] **Step 5: Implement** the extractor side and the schema field; add a coverage count (rows with gear, by class, rows whose definitions disagree).
- [ ] **Step 6: Run** both tests, then `pnpm check` — PASS.
- [ ] **Step 7: Commit** `git add <paths>` / `git commit -m "Ship gear facts for weapons and armour in the search file"`.

### Task 2: Ranking for a level

**Files:**
- Create: `src/items/gear-for-level.ts`
- Test: `tests/items/gear-for-level.test.ts`

**Interfaces:**
- Consumes: `GearFacts`, `gearAt`, `SourceKind` (Task 1); `SearchItem`.
- Produces:
  - `type GearSlot = "steelsword" | "silversword" | "crossbow" | "armor" | "gloves" | "pants" | "boots"`
  - `type GearRarity = "relic" | "magic"`
  - `interface GearRow { readonly index: number /* in search items */; readonly item: SearchItem; readonly stat: { min: number; max: number }; readonly required: { min: number; max: number }; readonly key: number }`
  - `interface GearGroup { readonly slot: GearSlot; readonly class: "light" | "medium" | "heavy" | undefined; readonly rows: ReadonlyArray<GearRow> /* all, ranked */ }`
  - `gearGroups(items: ReadonlyArray<SearchItem>, level: number, rarity: GearRarity): ReadonlyArray<GearGroup>` — every group in the spec's order, empty groups included (the view says "None at levels…"); armour slots yield one group per class, plus a class-less group only when it has rows.
  - `GEAR_PER_SLOT = 3`

- [ ] **Step 1: Write failing tests** on fixture `SearchItem`s with `gear`: only `found`/`sold`/`crafted` rows count (a `mayHold`-only relic is absent); quality 3 only with `"magic"`; window L 24 keeps required 22–26 and drops 21 and 27; L = 1 and L = 100 clamp (Review Focus 2); quality 5 `everywhere` item matches as L − 2 (Review Focus 3); ranking by the highest per-source low end, then quality, required level, name; a `sold` + `found` row shows the range over both; group order and class split as the Global Constraints say.
- [ ] **Step 2: Run** `pnpm exec vitest run tests/items/gear-for-level.test.ts` — FAIL.
- [ ] **Step 3: Implement `gearGroups`.**
- [ ] **Step 4: Run** — PASS; `pnpm check` — PASS.
- [ ] **Step 5: Commit** `"Rank gear for a player level"`.

### Task 3: The Gear for my level view

**Files:**
- Create: `src/items/GearForLevel.tsx` (the view), `src/items/gear-level.ts` if the level atom needs its own file
- Modify: `src/items/ItemBrowser.tsx` (the "All items" / "Gear for my level" choice at the top, session-kept beside `itemBrowseAtom`), `src/i18n/locales/en/ui.json`, `src/i18n/locales/ru/ui.json`, `src/i18n/resources.d.ts`, `tests/agent/agent.browser.test.tsx` and its snapshot, `docs/ui.md` (new section after §6.25 quoting the owner, 2026-12-13)
- Test: `tests/items/gear-for-level.browser.test.tsx`

**Interfaces:**
- Consumes: `gearGroups`, `GearGroup`, `GearRow`, `GEAR_PER_SLOT` (Task 2); the Items tab's row component (`src/items/browse-row.tsx`), item view opener (`open-item.ts`), set view (`items` URL parameter, `MAP_ITEMS_MAX`), save state (`src/saves/owned.ts` for badges; the chosen save's `player.level` as `src/saves/bestiary.ts` reads it; the progress mode for "Manual marks only").
- Produces: agent names "All items", "Gear for my level", "Your level", "Rarity", "Show all on the map", "Show {count} more {slot}", rows "Show where to get {item}".

- [ ] **Step 1: Write failing browser tests** with the fixture search file (extend the test fixture builders as other Items tab tests do): the choice switches views and keeps the Items tab's filters; with no save the panel says "Enter your level to see gear for it." and lists nothing; typing 24 shows "Items for levels 22–26", groups in order with headings, top 3 rows and "Show 2 more Steel swords" that reveals the rest; an empty group says "None at levels 22–26 on the map."; a row's second line reads level, main stat ("Damage 312–340" / "Armor 135"), and the source words; pressing a row opens the item view and Back returns with the level kept; "Show all on the map" opens the set view with the shown rows' IDs; Rarity "Magic and better" adds a quality 3 row. With a fixture save: the level fills from it; a typed level wins until another save is chosen; "Manual marks only" empties a save-filled level (Review Focus 4); badges show; an equipped fixed-stat sword dims rows at or below it with "Not better than your equipped {item}", an equipped scaling sword dims nothing (Review Focus 5).
- [ ] **Step 2: Run** `pnpm exec vitest run tests/items/gear-for-level.browser.test.tsx` — FAIL.
- [ ] **Step 3: Implement** the view with the Items tab's row look and spacing (docs/ui.md §6.25 Rows, §9.6); the level as a UI SDK number field 1–100 (`NumberField.tsx`); Rarity via `BrowseChoice`; strings en + ru.
- [ ] **Step 4: Run** the browser test, the agent test (update the snapshot deliberately), then `pnpm check` — PASS.
- [ ] **Step 5: Write the docs/ui.md section** (placement, level rules, groups, rows, save behaviour, agent names, keyboard order: choice, level, Rarity, Show all on the map, rows and expanders).
- [ ] **Step 6: E2E once**: `pnpm build`, `pnpm exec vite preview --port <port> --strictPort`, `ATLAS_BASE_URL=http://localhost:<port> pnpm exec playwright test` (two deployed-origin tests fail locally by design); stop only your own PID.
- [ ] **Step 7: Commit** `"Add the Gear for my level view to the Items tab"`.

### After the lane (controller, not the implementer)

- Astra review of the branch; then a real-data extract and check by the controller: counts per group at levels 10, 24 and 40; three items checked against the tooltip rule by hand; screenshot at the owner's save level.

## Part 2 (2026-12-13): compare with my gear

Spec: the design's "Addendum, 2026-12-13: compare with my gear". Same Global Constraints. Extra Review Focus:

6. An equipped item whose saved abilities include one the shipped table lacks: its stats are unknown, so its slot shows no differences and dims nothing (never a wrong number). Test in Task 4.
7. A save in version 64 and one in 68 (attribute and tag layouts differ): both keep the equipped items' abilities. Test in Task 4.
8. Two equipped items of one name with different saved abilities (an inventory holds both): the one in the slot (by unique ID) is compared. Test in Task 4.

### Task 4: The equipped items' stats

**Files:**
- Modify: `src/saves/formats/sav3.ts` (keep each equipped item's saved abilities: names with counts), `src/saves/decode.ts`, the save snapshot schema in `src/data/schema.ts` (`equipped[*].abilities`, optional so old snapshots decode), the extractor (a small ability table file listed in `atlas.json`, or a field of an existing file the panel already loads; the implementer picks and documents bytes), `docs/data-sources.md` (Save files, Inventory; the ability table)
- Create: `src/saves/equipped-stats.ts`
- Test: `tests/saves/equipped-stats.test.ts`, extend the save reader tests (`tests/saves/*`) with fixture saves

**Interfaces:**
- Produces: `equippedStats(definition: ItemFacts, saved: ReadonlyMap<string, number>, table: AbilityTable): ReadonlyArray<ItemStat> | undefined` — undefined when a saved ability is missing from the table (Review Focus 6); `type AbilityTable = ReadonlyMap<string, ReadonlyArray<{ attribute: string; base?: { min: number; max: number }; mult?: { min: number; max: number } }>>`.

- [ ] Step 1: failing tests: a fixture save (v64 and v68, Review Focus 7) with an equipped armour carrying `autogen_armor_base` ×1 and `autogen_armor_armor` ×14 keeps those counts; two same-name items, the slot's by unique ID wins (Review Focus 8); `equippedStats` sums definition and saved abilities as the tooltip sums them (base and none types add; mult scales) and gives the armour the game shows at that level; an unknown ability gives undefined.
- [ ] Step 2: run — FAIL. Step 3: implement. Step 4: `pnpm check` — PASS. Step 5: commit "Read equipped items' stats from the save".

### Task 5: The comparison in the panel and the tooltip

**Files:**
- Modify: `src/items/GearForLevel.tsx`, the item tooltip and item view stat lines (find with `grep -rn "stats" src/ui src/items --include=*.tsx`), en/ru strings, agent snapshot, `docs/ui.md` (the panel's section and the tooltip section)
- Test: extend `tests/items/gear-for-level.browser.test.tsx`; a tooltip comparison test beside the existing tooltip tests

**Interfaces:**
- Consumes: `equippedStats` (Task 4), `gearGroups` rows (Task 2).
- Produces: `statDifference(row: GearRow, equipped: number | undefined): { min: number; max: number } | undefined`.

- [ ] Step 1: failing tests with a fixture save: rows show "+48" in the gain colour and "−12" in the loss colour, a range "+20 to +48"; the top line lists the equipped items; the tooltip shows per-stat differences and a stat only the equipped item has as a loss; dimming for every known equipped item; no differences and no top line without a save or in "Manual marks only"; an unknown equipped item (Review Focus 6) shows no difference in its slot.
- [ ] Step 2: run — FAIL. Step 3: implement (colours from docs/ui.md tokens; the game's tooltip comparison colours if the design system has them, else the quest and warning tokens; never new hex values). Step 4: agent test and snapshot, `pnpm check`, e2e once. Step 5: commit "Compare gear with what the save has equipped".

### After part 2 (controller)

- Astra review; a Claude check of `equippedStats` on the owner's saves (counts only: equipped items whose stats compute, and three compared by hand with the game's rule); screenshot.
