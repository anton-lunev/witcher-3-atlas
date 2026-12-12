import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { Schema } from "effect";
import { expect, test } from "vitest";
import { RegionId, WorldPosition } from "../../src/data/schema.ts";
import {
  aliasOf,
  baseLevel,
  createMonsterJoin,
  parseKillRule,
  readAbilityLevels,
  readKillRules,
  readNpcClasses,
  readPlayerAttitudes,
  readQuestHostility,
  readQuestLevels,
  readTemplateFacts,
  spawnedAlias,
  type TemplateInputs,
  treeSpawns,
} from "../../tools/extract/bestiary-rule.ts";
import { entriesByTemplate, readBestiary } from "../../tools/extract/bestiary.ts";
import { parseResource } from "../../tools/extract/cr2w.ts";
import { openGame } from "../../tools/extract/game.ts";
import { readLootIndex } from "../../tools/extract/loot.ts";
import { scanMonsterTemplates } from "../../tools/extract/monster-templates.ts";
import { carriedItems } from "../../tools/extract/monster-traits.ts";
import {
  resolveSpawns,
  type SpawnCreature,
  type SpawnDraft,
} from "../../tools/extract/monsters.ts";
import {
  ALPHA_WOLF,
  BANDIT,
  BAT,
  CATEGORY_INDEX,
  EFFECT_INDEX,
  BAT_GUID,
  BAT_JOURNAL,
  CLOAKED_BAT,
  CLOAKED_HOUND,
  CLOAKED_UNGATED,
  CONTRACT_WOLF,
  DEATH_TREE,
  DOG,
  GHOST,
  GUARD_WOLF,
  HOUND_CONTRACT,
  HOUND_GUID,
  LOST_WOLF,
  QUEST_HOUND,
  QUEST_HOUND_SILENT,
  QUEST_WOLF,
  SPIRIT_WOLF,
  TAME_WOLF,
  WOLF_GUID,
  WOLF_JOURNAL,
  WOLF_LVL1,
  WOLF_LVL2,
} from "../../tools/fixtures/bestiary.ts";
import { caught, fixtureGame, tempDir } from "./helpers.ts";

const game = openGame(fixtureGame());

const EXCERPT = [
  "function AddBestiaryKnowledge()",
  "{",
  "\tif ( AddBestiaryKnowledgeEP2() ) return;",
  "\tif ( HasAbility( 'NoJournalEntry' )) return; else",
  "\tif ( GetSfxTag() == 'sfx_a' && ( HasTag('a_tag') || HasAbility('a_big', true) ) ) activateBaseBestiaryEntryWithAlias(\"BestiaryA\", manager); else",
  "\tif ( GetSfxTag() != 'sfx_a' && !HasAbility('b_tame') ) activateBaseBestiaryEntryWithAlias(\"BestiaryB\", manager); else",
  "\tif ( HasAbility('c_old') )",
  "\t{",
  '\t\tresource = (CJournalResource)LoadResource( "BestiaryB" );',
  '\t\tif ( manager.GetEntryStatus( entryBase ) == JS_Inactive ) { activateJournalBestiaryEntryWithAlias("BestiaryC", manager); }',
  "\t}",
  "}",
  "function AddBestiaryKnowledgeEP2() : bool",
  "{",
  "\tif ( HasTag('ep2_tag') ) { activateBaseBestiaryEntryWithAlias(\"BestiaryEP2\", manager); return true; }",
  "\treturn false;",
  "}",
].join("\n");

const rules = parseKillRule(EXCERPT, "excerpt.ws");
const inputs = (spec: Partial<TemplateInputs>): TemplateInputs => ({
  sfx: spec.sfx,
  abilities: spec.abilities ?? new Set(),
  tags: spec.tags ?? new Set(),
});

test("the add-on's rules come first, then the base chain in order", () => {
  expect(rules.map(({ alias }) => alias)).toEqual([
    "BestiaryEP2",
    undefined,
    "BestiaryA",
    "BestiaryB",
    "BestiaryC",
  ]);
  expect(rules.at(-1)?.whileInactive).toBe("BestiaryB");
});

test("&&, ||, ! and the sfx comparisons pick the first branch that holds", () => {
  expect(aliasOf(rules, inputs({ sfx: "sfx_a", tags: new Set(["a_tag"]) }))).toBe("BestiaryA");
  expect(aliasOf(rules, inputs({ sfx: "sfx_a", abilities: new Set(["a_big"]) }))).toBe("BestiaryA");
  expect(aliasOf(rules, inputs({ sfx: "sfx_a" }))).toBeUndefined();
  expect(aliasOf(rules, inputs({ sfx: "sfx_x" }))).toBe("BestiaryB");
  expect(aliasOf(rules, inputs({ sfx: "sfx_x", abilities: new Set(["b_tame", "c_old"]) }))).toBe(
    "BestiaryC",
  );
  expect(aliasOf(rules, inputs({ tags: new Set(["ep2_tag"]), sfx: "sfx_a" }))).toBe("BestiaryEP2");
});

test("NoJournalEntry stops the chain, the NoBestiaryEntry tag skips it", () => {
  expect(aliasOf(rules, inputs({ sfx: "sfx_x", abilities: new Set(["NoJournalEntry"]) }))).toBe(
    undefined,
  );
  expect(aliasOf(rules, inputs({ tags: new Set(["ep2_tag", "NoBestiaryEntry"]) }))).toBe(undefined);
});

test("a chain the parser loses a branch of fails, naming the file", () => {
  const broken = EXCERPT.replace("\tif ( HasAbility('c_old') )", "\twhile ( HasAbility('c_old') )");
  expect(caught(() => parseKillRule(broken, "broken.ws"))).toMatchObject({
    _tag: "CorruptInput",
    file: "broken.ws",
  });
});

test("the installed rule resolves its aliases, and too few rules fail naming the file", () => {
  const read = readKillRules(game);
  expect(read.aliases.get("BestiaryFixtureWolf")).toBe(WOLF_JOURNAL);
  expect(read.aliases.get("BestiaryFixtureBat")).toBe(BAT_JOURNAL);
  expect(caught(() => readKillRules(game, 60))).toMatchObject({
    _tag: "CorruptInput",
    file: expect.stringMatching(/npc\.ws$/),
  });
});

test("a template gives its sfx, abilities with the included ones, tags and level", () => {
  expect(readTemplateFacts(game, WOLF_LVL2)).toEqual({
    sfx: "sfx_fixture_wolf",
    abilities: new Set(["mon_fixture_wolf_big", "mon_fixture_wolf"]),
    tags: new Set(["monster_fixture_wolf"]),
    level: 7,
    levelFakeAddon: 0,
    entityClass: "CNewNPC",
    attitudeGroup: undefined,
    animal: false,
    guard: false,
    // Stored as the fixture enum's indexes; the flying spawn animation is not flight.
    immunities: [EFFECT_INDEX.Knockdown, EFFECT_INDEX.ShrineAard],
    flies: false,
    group: false,
    category: CATEGORY_INDEX.Beast,
    carried: ["Fixture Wolf trophy"],
    includes: [],
    aiTrees: [],
  });
  expect(readTemplateFacts(game, BAT)).toMatchObject({
    flies: true,
    carried: ["Fixture Bat mutagen"],
  });
  expect(readTemplateFacts(game, "characters/none.w2ent")).toBeUndefined();
});

test("a template gives its own attitude group, whether it is an animal and whether a guard", () => {
  expect(readTemplateFacts(game, TAME_WOLF)).toMatchObject({
    attitudeGroup: "fixture_tame_wolves",
    animal: false,
    guard: false,
  });
  expect(readTemplateFacts(game, DOG)).toMatchObject({ animal: true, guard: false });
  expect(readTemplateFacts(game, GUARD_WOLF)).toMatchObject({
    attitudeGroup: undefined,
    animal: false,
    guard: true,
  });
});

test("a group's attitude toward the player: either way round, through parents, the add-on's file last", () => {
  const { toPlayer, lineage } = readPlayerAttitudes(game);
  expect(toPlayer("fixture_tame_wolves")).toBe("Friendly");
  expect(toPlayer("fixture_contract_wolves")).toBe("Neutral");
  // Through the player's parent group, and through the group's own parent.
  expect(toPlayer("fixture_monsters")).toBe("Hostile");
  expect(toPlayer("fixture_den_wolves")).toBe("Hostile");
  expect(lineage("fixture_den_wolves")).toEqual(["fixture_den_wolves", "fixture_monsters"]);
  expect(toPlayer("fixture_lost_wolves")).toBe("Neutral");
  expect(toPlayer("fixture_wild_wolves")).toBe("Hostile");
  // A pair with another group says nothing about the player.
  expect(toPlayer("monsters")).toBeUndefined();
  expect(toPlayer("unknown")).toBeUndefined();
});

test("ability levels add their sub-abilities and skip the abilities_plus copy", () => {
  const level = readAbilityLevels(game);
  expect(level("mon_fixture_wolf")).toBe(1);
  expect(level("mon_fixture_wolf_big")).toBe(2);
  expect(level("unknown")).toBe(0);
});

test("the base level is the abilities' sum plus the template level above 1", () => {
  const level = (name: string) => (name === "big" ? 3 : name === "a" ? 1 : 0);
  const facts = (abilities: ReadonlyArray<string>, value?: number) => ({
    sfx: undefined,
    tags: new Set<string>(),
    abilities: new Set(abilities),
    level: value,
    levelFakeAddon: 0,
    entityClass: "CNewNPC",
    attitudeGroup: undefined,
    animal: false,
    guard: false,
    immunities: [],
    flies: false,
    group: false,
    category: undefined,
    carried: [],
    includes: [],
    aiTrees: [],
  });
  expect(baseLevel(facts(["a"], 5), level)).toBe(5);
  expect(baseLevel(facts(["a", "big"], 7), level)).toBe(10);
  expect(baseLevel(facts(["a"]), level)).toBe(1);
  expect(baseLevel(facts([], 2), level)).toBe(0);
  expect(baseLevel(facts(["a"], 2), level)).toBe(2);
  expect(baseLevel(facts(["a", "NPCDoNotGainBoost"], 20), level)).toBe(1);
  expect(baseLevel({ ...facts(["a"], 5), levelFakeAddon: 10 }, level)).toBe(15);
  // `AddLevelBonuses` skips an animal, and never skips a guard for a low level.
  expect(baseLevel({ ...facts(["a"], 5), animal: true }, level)).toBe(1);
  expect(baseLevel({ ...facts([], 2), guard: true }, level)).toBe(1);
  expect(baseLevel({ ...facts(["a", "NPCDoNotGainBoost"], 20), guard: true }, level)).toBe(1);
});

test("a template joins its entry: the entry's own template first, then the rule", () => {
  const sources = readBestiary(game);
  const byTemplate = new Map(
    sources.creatures.flatMap(({ template, guid }) =>
      template === undefined ? [] : [[template, guid] as const],
    ),
  );
  const join = createMonsterJoin(game, readKillRules(game), sources.byJournal, byTemplate);
  expect(join(WOLF_LVL1)).toMatchObject({
    entry: WOLF_GUID,
    by: "rule",
    ruleEntry: undefined,
    level: 5,
  });
  expect(join(WOLF_LVL2)).toMatchObject({
    entry: WOLF_GUID,
    by: "rule",
    ruleEntry: undefined,
    level: 9,
  });
  expect(join(HOUND_CONTRACT)).toMatchObject({
    entry: HOUND_GUID,
    by: "template",
    ruleEntry: WOLF_GUID,
    level: 12,
  });
  expect(join(BAT)).toMatchObject({ entry: BAT_GUID, level: 30 });
  expect(join(GHOST)).toBeUndefined();
  expect(join(BANDIT)).toBeUndefined();
});

test("an entry that is not shipped joins nothing; its own template falls back to the rule", () => {
  const sources = readBestiary(game);
  const join = createMonsterJoin(
    game,
    readKillRules(game),
    sources.byJournal,
    entriesByTemplate(sources),
    (entry) => entry !== HOUND_GUID && entry !== BAT_GUID,
  );
  expect(join(HOUND_CONTRACT)).toMatchObject({
    entry: WOLF_GUID,
    by: "rule",
    ruleEntry: undefined,
    level: 12,
  });
  expect(join(BAT)).toBeUndefined();
});

test("a death tree spawns the alias its parameter names, else its own resource, behind its ability gate", () => {
  const spawns = treeSpawns(parseResource(game.read(DEATH_TREE), DEATH_TREE));
  expect(spawns).toEqual([
    {
      abilities: ["SpawnFixtureBat"],
      parameter: "spawnEntityOnDeathName",
      resourceName: "fixture_bat",
    },
  ]);
  const aliasFor = (template: string) =>
    spawnedAlias(readTemplateFacts(game, template)!, () => spawns);
  expect(aliasFor(CLOAKED_BAT)).toBe("fixture_bat");
  expect(aliasFor(CLOAKED_HOUND)).toBe("fixture_hound");
  expect(aliasFor(CLOAKED_UNGATED)).toBeUndefined();
});

test("a cloaked creature joins what its death spawns; a quest template joins the entry whose own template it includes", () => {
  const sources = readBestiary(game);
  const join = createMonsterJoin(
    game,
    readKillRules(game),
    sources.byJournal,
    entriesByTemplate(sources),
  );
  // The spawned monster's own level and body, whatever the cloak stores.
  expect(join(CLOAKED_BAT)).toMatchObject({
    entry: BAT_GUID,
    by: "spawned",
    body: BAT,
    level: 30,
  });
  expect(join(CLOAKED_HOUND)).toMatchObject({
    entry: HOUND_GUID,
    by: "spawned",
    body: HOUND_CONTRACT,
    level: 12,
  });
  expect(join(CLOAKED_HOUND)?.levelWith({ _tag: "Set", level: 2 })).toBe(12);
  expect(join(CLOAKED_UNGATED)).toBeUndefined();
  // The quest template keeps its own level; a rule-joined base or NoJournalEntry gives no link.
  expect(join(QUEST_HOUND)).toMatchObject({
    entry: HOUND_GUID,
    by: "included",
    body: QUEST_HOUND,
    level: 7,
  });
  expect(join(QUEST_WOLF)).toBeUndefined();
  expect(join(QUEST_HOUND_SILENT)).toBeUndefined();
  // The cloak carries no loot; the hound it turns into drops the contract hound's tables.
  expect(scanMonsterTemplates(game, join).loot.get(CLOAKED_HOUND)?.tables).toEqual(
    new Set(["_monster__Fixture_wolf", "_monster_add__Fixture_trophies"]),
  );
});

test("two scripts that declare one class keep the later path", () => {
  const root = tempDir();
  const scripts = join(root, "content", "content0", "scripts");
  mkdirSync(join(scripts, "a"), { recursive: true });
  mkdirSync(join(scripts, "z"), { recursive: true });
  writeFileSync(join(scripts, "a", "early.ws"), "class FixtureBeast extends CNewNPC {}\n");
  writeFileSync(join(scripts, "z", "late.ws"), "class FixtureBeast extends CActor {}\n");
  const classes = readNpcClasses({ root });
  expect(classes.has("CNewNPC")).toBe(true);
  expect(classes.has("FixtureBeast")).toBe(false);
});

test("a level set outside the template: by an initializer, by a quest, or by a quest at run time", () => {
  const sources = readBestiary(game);
  const join = createMonsterJoin(
    game,
    readKillRules(game),
    sources.byJournal,
    entriesByTemplate(sources),
  );
  // An initializer replaces the template level, or adds to it, before the bonuses.
  expect(join(WOLF_LVL2)?.levelWith({ _tag: "Set", level: 12 })).toBe(14);
  expect(join(WOLF_LVL2)?.bonusesWith({ _tag: "Set", level: 12 })).toBe(11);
  expect(join(WOLF_LVL2)?.levelWith({ _tag: "Add", level: 2 })).toBe(11);
  // Upscaled to the player by a quest: unknown until it runs, whatever an initializer says.
  expect(join(SPIRIT_WOLF)).toMatchObject({ entry: WOLF_GUID, level: undefined });
  expect(join(SPIRIT_WOLF)?.levelWith({ _tag: "Set", level: 12 })).toBeUndefined();
  expect(join(SPIRIT_WOLF)?.bonusesWith({ _tag: "Set", level: 12 })).toBeUndefined();
  // Set by a quest, which runs after the spawn, so an initializer gives way.
  expect(join(ALPHA_WOLF)).toMatchObject({ entry: WOLF_GUID, level: 20 });
  expect(join(ALPHA_WOLF)?.levelWith({ _tag: "Set", level: 4 })).toBe(20);
  expect(join(ALPHA_WOLF)?.bonusesWith({ _tag: "Set", level: 4 })).toBe(19);
});

test("what a quest turns hostile to the player: groups by SetGroupAttitudeQuest, tags by the others", () => {
  const hostile = readQuestHostility(game, readPlayerAttitudes(game));
  expect(hostile.group("fixture_raiders")).toBe(true);
  expect(hostile.group("fixture_wild_wolves")).toBe(true);
  expect(hostile.group("fixture_pets")).toBe(false);
  expect(hostile.tag("fixture_contract_wolf")).toBe(true);
  expect(hostile.tag("fixture_angry_wolf")).toBe(true);
  expect(hostile.tag("fixture_calm_wolf")).toBe(false);
  expect(hostile.tag("unknown")).toBe(false);
});

test("a monster friendly or neutral toward the player has no level; a hostile one keeps it", () => {
  const sources = readBestiary(game);
  const join = createMonsterJoin(
    game,
    readKillRules(game),
    sources.byJournal,
    entriesByTemplate(sources),
  );
  expect(join(TAME_WOLF)).toMatchObject({ entry: WOLF_GUID, level: undefined });
  expect(join(TAME_WOLF)?.levelWith({ _tag: "Set", level: 12 })).toBeUndefined();
  // A contract monster, neutral until its quest moves the tag its spawn gives into a hostile group.
  expect(join(CONTRACT_WOLF)).toMatchObject({ entry: WOLF_GUID, level: undefined });
  expect(join(CONTRACT_WOLF)?.levelWith(undefined, { tags: ["fixture_contract_wolf"] })).toBe(6);
  expect(join(TAME_WOLF)?.levelWith(undefined, { tags: ["fixture_calm_wolf"] })).toBeUndefined();
  // A spawn's attitude group replaces the template's, either way.
  expect(
    join(TAME_WOLF)?.levelWith(undefined, { tags: [], attitudeGroups: ["fixture_wild_wolves"] }),
  ).toBe(5);
  expect(
    join(DOG)?.levelWith(undefined, { tags: [], attitudeGroups: ["fixture_pets"] }),
  ).toBeUndefined();
  expect(join(LOST_WOLF)).toMatchObject({ entry: WOLF_GUID, level: undefined });
  expect(join(DOG)).toMatchObject({ entry: WOLF_GUID, level: 1 });
  expect(join(GUARD_WOLF)).toMatchObject({ entry: WOLF_GUID, level: 1 });
});

function wolfPack() {
  const sources = readBestiary(game);
  const join = createMonsterJoin(
    game,
    readKillRules(game),
    sources.byJournal,
    entriesByTemplate(sources),
  );
  const carried = carriedItems(readLootIndex(game));
  return (...creatures: Array<SpawnCreature>) => {
    const draft: SpawnDraft = {
      kind: "Encounter",
      tag: "pack",
      position: Schema.decodeSync(WorldPosition)({ x: 0, y: 0, z: 0 }),
      across: 0,
      creatures,
      phases: [],
      nest: undefined,
      source: { _tag: "Encounter", bundle: "fixture", depotPath: "pack.w2l", chunk: 1 },
    };
    const region = Schema.decodeSync(RegionId)("fixture-land");
    return resolveSpawns(region, [draft], join, undefined, carried).spawns[0]!.entries;
  };
}

test("a peaceful member does not hide the level of its hostile pack mates", () => {
  const resolve = wolfPack();
  const pack = (...creatures: Array<SpawnCreature>) =>
    resolve(...creatures).map(({ entry, level, levelMax, limit }) => ({
      entry,
      level,
      levelMax,
      limit,
    }));
  const tame = { template: TAME_WOLF, limit: 1 };
  const hostile = { ...tame, attitudeGroups: ["fixture_wild_wolves"] };
  expect(pack(tame)).toEqual([{ entry: WOLF_GUID, limit: 1 }]);
  expect(pack(tame, hostile)).toEqual([{ entry: WOLF_GUID, level: 5, limit: 2 }]);
  expect(
    pack(tame, { template: CONTRACT_WOLF, tags: ["fixture_contract_wolf"], limit: 2 }),
  ).toEqual([{ entry: WOLF_GUID, level: 6, limit: 3 }]);
  expect(pack(hostile, { template: SPIRIT_WOLF, limit: 1 })).toEqual([
    { entry: WOLF_GUID, limit: 2 },
  ]);
});

test("a mixed pack shares only common immunities and items, and skips unknown levels only for scaling", () => {
  const pack = wolfPack();
  const first = { template: WOLF_LVL1, limit: 1 };
  const spirit = { template: SPIRIT_WOLF, limit: 1 };
  const [member] = pack(first);
  expect(member.immunities).toEqual(["Knockdown", "Burning"]);
  expect(member.carries).toEqual(["Fixture Wolf trophy"]);
  const [mixed] = pack(first, spirit);
  expect(mixed.immunities).toBeUndefined();
  expect(mixed.carries).toBeUndefined();
  expect(mixed.healthType).toBeUndefined();
  expect(mixed.resistances).toEqual([
    { type: "Fire", value: -0.2, valueMax: 0 },
    { type: "Poison", value: 0, valueMax: 0.15 },
    { type: "Burning", value: 0.04 },
    { type: "Force", value: 0.04 },
    { type: "Shock", value: 0.04 },
    { type: "Will", value: 0.04 },
  ]);
});

test("the quests' level calls by NPC tag; two levels for one tag read as run time", () => {
  expect(readQuestLevels(game)).toEqual(
    new Map([
      ["fixture_wolf_spirit", { _tag: "Runtime" }],
      ["fixture_wolf_alpha", { _tag: "Set", level: 20 }],
      ["fixture_wolf_feral", { _tag: "Runtime" }],
    ]),
  );
});
