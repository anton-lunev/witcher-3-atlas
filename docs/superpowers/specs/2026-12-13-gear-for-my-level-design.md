# Gear for my level — design (2026-12-13)

## Intent

Owner, 2026-12-13: "most useful thing would be to have a panel where I would be able to see the best items I can find on the map for my level +- 2". Asked what "best" means: "highest damage, best rareness, best light/and other armors. I'd say I want to see at least Relic and green items for armor and weapons". Chose the approach "Gear for my level panel" over a preset in the Items tab and over a map-only view.

The question the panel answers while playing: at my level, which weapon and armour upgrades are worth a detour, and where do I get them? Success is reading the answer at a glance, per slot, and one press away from the pins.

## Goals

- Per slot, the best weapons and armour a player of level L can get at a fixed place on the map, for items whose required level is within L − 2 to L + 2.
- "Best" is the main stat: damage for swords, armour for armour pieces, worked out at the player's level for items that scale with it.
- Rarity: Relic (quality 4) and Witcher gear (quality 5) by default.
- Armour split by class: light, medium, heavy.
- The level comes from the chosen save; it can be typed when there is no save, or changed.

## Non-goals

- Random loot (creature drops, random container tables, nests' "may hold") and quest rewards: they have no fixed place (docs/ui.md §6.22, §6.25 already say so). The panel never claims them.
- Build advice: no skill, set-bonus or enchantment scoring. A set piece ranks by its own main stat; its set shows as its rarity (green) and the item view shows the bonus.
- Secondary weapons, bolts, horse gear, upgrades (runes, glyphs).

## Anti-goals (a failure even if it works)

- A row whose number the game would not show at that level, or a ranking built on a number the atlas made up.
- An item listed as "on the map" that only drops at random.
- A second item browser: rows, item view, pins and "Show on map" are the Items tab's (docs/ui.md §6.22, §6.25), reused, not rebuilt.

## Constraints

- Data comes from the game files only (docs/data-sources.md). Item stats and the level rules are in docs/data-sources.md, Item tooltip ("Main stat and required level").
- AGENTS.md: UI SDK parts with unique agent names, agent test and snapshot; en + ru for every text; React Compiler (no useMemo/useCallback/memo); comments rule; read `docs/superpowers/plans/2026-12-07-atlas.md` before a schema change.
- docs/ui.md wins on look; the Items tab's row look and spacing grid are the model.
- The search file is loaded when the Items tab is first shown, never at page load (§6.25, Load); the panel keeps that rule.

## Approaches

1. **A "Gear for my level" panel (picked).** Per-slot groups, top items by main stat at the player's level, Relic and Witcher gear by default, armour split by class. Reuses the Items tab's rows and item view; needs the main stat, its per-level rule and the armour class per weapon and armour piece in the data. Most work; answers the question at a glance.
2. A "for my level" preset of the Items tab (level ±2, quality Relic+, a sort by main stat, an armour class filter). About half the work; one long list, so comparing slots means switching Category.
3. A map-only view pinning the best gear, no list. Fast to scan by place, but no stats to compare; dropped.

The owner picked 1.

## The design

### Where it sits

My call: inside the Items tab, as its first control, a two-way choice "All items" / "Gear for my level" (a UI SDK part, session-kept like the tab's filters). The left panel already has six tabs (Filters, Quests, Gwent, Items, Bestiary, Guide); a seventh crowds the 28 rem desktop row, and both views read the same search file, so the panel opens without a new download once the Items tab has loaded. Phone: the same inside the Items tab of the sheet. If the owner wants its own tab instead, only the placement changes.

### Level

- A number field "Your level" (1–100), filled from the chosen save's player level when a save is chosen and progress is not "Manual marks only" (docs/ui.md §6.24, §6.26); otherwise empty with a placeholder, and the panel says "Enter your level to see gear for it." until a number is typed.
- A typed level overrides the save's for the session (not stored); a newly chosen save fills it again.
- The window is L − 2 to L + 2, said under the field: "Items for levels 22–26".

### Which items

A weapon or armour piece of categories steel sword, silver sword, crossbow, chest armour, gauntlets, trousers, boots, of quality 4 or 5 by default ("Rarity" choice: "Relic and Witcher gear" default, "Magic and better" adds quality 3), that has a fixed place in any region:

- a notable container that always holds it (`found`),
- a merchant that sells it (`sold`),
- a placed diagram that crafts it (`crafted`; the crafted item's facts, as the Items tab uses).

Herbs and nests (`picked`, `mayHold`) do not count.

Level match: the item's required level, as the game's tooltip derives it (`GetItemLevel`, docs/data-sources.md, Item tooltip: from the main stat, 2 less for quality 5, 1 less for quality 4), falls within L − 2 to L + 2. The row prints that same level, so the window and the row never disagree with the game (anti-goals). So a quality 5 piece generated at L shows and matches as L − 2.

- Fixed level (no scaling): its level or level range (`level`–`levelMax`) overlaps the window.
- `AutogenUseLevelRange` items: the level they generate at for a player of level L is clamp(L, item_level_min, item_level_max) plus the quality bonus (docs/data-sources.md, Item tooltip); that level, and the main stat it gives, is what counts.
- Scales "everywhere": generated at the player's level plus its quality bonus; its main stat is the autogen value at that level and its required level is derived from that stat, as above.
- Scales at "merchants" only: bought at L to L + 2 (`W3MerchantNPC`); from a merchant its main stat is the range at those levels. Found elsewhere it keeps its fixed numbers.
- Crafted from a diagram: the crafted item spawns at crafting time, so the same rules apply at L as for a found item.
- One item with several kinds of source can have a different stat per kind. The row shows the range over its sources; it ranks by the best value a player of level L is sure to get from at least one source (the highest of each source's low end). Builder check, my call: ranking by a midpoint would rank on a number nobody is guaranteed.

The extractor already knows each rule's inputs (`tools/extract/item-levels.ts`); it must ship enough per item for the page to compute the main stat at any level: the base and per-level parts of the autogen abilities, the level bounds and bonuses. Shipping a precomputed table per level is the builder's alternative if it is smaller; the doc only fixes that the page can answer "main stat at level L".

### Ranking

- Main stat: steel sword `SlashingDamage`, silver sword `SilverDamage`, armour pieces `armor` (as the tooltip's main stat). A rolled stat (min ≠ max) shows its range and ranks by its low end, as above.
- Crossbows have no main stat in the game (`GetItemPrimaryStatImpl`); they rank by their `attack_power` multiplier if the data holds it, else by required level then quality. The builder checks which the files support and documents it.
- Ties: higher quality, then higher required level, then name.

### Groups

In this order, each a heading with its top 3 rows (`GEAR_PER_SLOT`), and a "Show all {count}" text button when it has more, which lists the rest of that group in place:

Steel swords · Silver swords · Crossbows · Chest armour — light, medium, heavy · Gauntlets — light, medium, heavy · Trousers — light, medium, heavy · Boots — light, medium, heavy.

The group's expander is named "Show {count} more {slot}" (not "Show all…", which the map button's name is close to).

A group with no item in the window says "None at levels 22–26 on the map." in one line, so the player sees the slot was checked. Armour class comes from the item definition's `LightArmor`, `MediumArmor`, `HeavyArmor` tags, named by the game's own words if the files have them (the builder finds the keys; atlas words in en + ru otherwise). A piece with none of the tags goes under its slot without a class line; a piece with more than one takes the first in the order light, medium, heavy. Both are counted on the real build in docs/data-sources.md.

### Rows

The Items tab's row (§6.25, Rows), plus the main stat: icon, name in its quality colour, then on the second line "Level 24 · Damage 312–340 · Sold by 2 merchants · Diagram in 1 place" (the Items tab's source words). Pressing a row opens the item view, as the Items tab does; Back returns to the panel as it was.

"Show all on the map" under the level line draws every listed item's places at once, through the Items tab's set view (§6.25, Show on map): the rows the panel shows at that moment, expanded groups included. Over `MAP_ITEMS_MAX` (100) it is disabled with the Items tab's reason (`items.browse.tooMany`), as in §6.25. 19 groups of 3 rows, 57, stay under it.

### With a save

- A row the save holds reads the Items tab's badges ("Equipped", "In inventory", "In stash").
- My call, from the design the owner said yes to: a row whose main stat at this level is at or below the equipped item's in that slot is dimmed and says "Not better than your equipped {item}". The save holds only the equipped item's ID and slot (`src/saves/decode.ts`), not the stats it generated with, so this works only for an equipped item with a fixed main stat (no `Autogen` roll, min = max). For any other equipped item nothing in that slot is dimmed; the "Equipped" badge still shows. Reading generated stats from the save is out of scope.

### Text, agents, keyboard

All text through `t(…)`, en + ru. Agent names: "All items", "Gear for my level", "Your level", "Rarity", "Show all on the map", "Show all {count} {slot}", each row "Show where to get {item}" as in the Items tab. Tab order: the choice, the level field, Rarity, Show all on the map, then the groups' rows and buttons.

### Docs

docs/ui.md gets a section for the panel (next to §6.25) quoting the owner on 2026-12-13; docs/data-sources.md, Item tooltip, gets the armour class and the shipped scaling inputs with real-build counts.

## Left to the builder

- Where the per-item main stat, scaling inputs and armour class travel (the search file's item facts, or a small gear file loaded with the panel), within §6.25's load rule; measured bytes in the docs.
- The crossbow rule (above).
- The armour class strings.
- Tests: an extraction fixture for armour class and the scaling inputs; a unit test that the main stat at level L matches the game's rule on fixture items (fixed, ranged autogen, everywhere, merchants); a browser test that the panel groups, ranks, filters by the window and rarity, opens an item, and dims with a fixture save. Real-build verification by a Claude lane: counts per group at a few levels, and a check of three items against the game's own tooltip rule.

## Addendum, 2026-12-13: compare with my gear

Owner, 2026-12-13: "I want to be able to compare it with my current gear, so it would show the difference, like in game". Approved design:

- **Rows.** Beside the main stat, the difference from the item equipped in that slot, gains green and losses red as the game's tooltip colours them: "Damage 312–340 +48", "Armor 135 −12"; a range gives a range of differences ("+20 to +48"). Swords compare with the equipped sword of their kind; armour with the piece in its slot; crossbows with the crossbow.
- **Tooltip and item view.** Each stat line of the item compared with the equipped item's, as the game's tooltip does; a stat the equipped item has and this one lacks is listed as a loss.
- **Top of the panel.** "Compared with your equipped gear", and the equipped items per slot (icon, name, main stat). Without a save, or in "Manual marks only", no differences and no such line.
- **Dimming** (replaces the partial rule above): a row whose best guaranteed main stat is at or below the equipped item's is dimmed, for every equipped item whose stats are known.

**Where the equipped item's numbers come from.** The save keeps, per item, the abilities the game added to that copy (docs/data-sources.md, Save files, Inventory: "ability count, then that many u16 names", read past until now). Probed on 2026-12-13 on the owner's three newest saves (counts only): 17 of 1,026 items carry such abilities, all of them `autogen_<kind>_base` once and `autogen_<kind>_armor` or `_dmg` N times (the level the copy spawned at; also `autogen_fixed_*`), and for a magic item a random `MA_*` ability and `quality_magical_armor`. Witcher gear carries none (its stats are its definition's). So an equipped item's stats are its definition's base abilities plus its saved abilities, summed as the tooltip sums them (docs/data-sources.md, Item tooltip, Stats). The extractor ships the attributes of the abilities a saved item can carry (the `autogen_*` families and the random magical pools the definitions name), and the save reader keeps the equipped items' saved abilities.

**Checks.** The owner's saves stay on this machine (read-only, copied to scratch only, counts only in docs, never committed or sent). A Claude lane checks equipped items' computed stats on them; Astra builds on fixture saves.
