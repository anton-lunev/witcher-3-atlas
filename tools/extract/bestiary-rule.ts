// The game's kill rule: which bestiary entry a dead monster unlocks (`AddBestiaryKnowledge` and
// `AddBestiaryKnowledgeEP2` in `npc.ws`), parsed from the installed scripts, with the aliases of the
// resource lists (docs/data-sources.md, Bestiary).
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { Order } from "effect";
import { type Resource, parseResource } from "./cr2w.ts";
import { CorruptInput } from "./errors.ts";
import type { Game } from "./game.ts";
import { functionBody, readScript } from "./script-lists.ts";
import { type LevelChange, handlesIn } from "./spawn-tree.ts";
import { chunkFields, isRecord } from "./stored-fields.ts";
import { namesText } from "./template-scan.ts";
import { type Abilities, readAbilities } from "./abilities.ts";
import { inventoryEntries } from "./inventories.ts";
import {
  FLYING_COMBAT,
  type MonsterTraits,
  createTraits,
  readTraitRules,
} from "./monster-traits.ts";
import { elementsUnder, parseXml } from "./xml.ts";

export const NPC_SCRIPT = "game/npc/npc.ws";
export const BASE_FUNCTION = "AddBestiaryKnowledge";
export const ADDON_FUNCTION = "AddBestiaryKnowledgeEP2";
// The last base branch calls the journal variant of the same function.
const ACTIVATE = "activate(?:Base|Journal)BestiaryEntryWithAlias";
// The tag `CNewNPC.OnDeath` checks before it calls the rule, and the ability that stops it.
export const NO_ENTRY_TAG = "NoBestiaryEntry";
export const NO_ENTRY_ABILITY = "NoJournalEntry";
// The resource lists: the base game's and each add-on's `gameplay.xml`.
export const RESOURCE_LIST = /(?:^|\/)gameplay\/globals\/resources\/[^/]+\.xml$/;
// Build 5.0.0.1145604 has 83 (82 activating); `parseKillRule` also checks every activation is parsed.
export const MIN_RULES = 1;

export type RuleCondition =
  | { readonly _tag: "Sfx"; readonly sfx: string; readonly equal: boolean }
  | { readonly _tag: "Ability"; readonly ability: string }
  | { readonly _tag: "Tag"; readonly tag: string }
  | { readonly _tag: "Not"; readonly condition: RuleCondition }
  | {
      readonly _tag: "And" | "Or";
      readonly left: RuleCondition;
      readonly right: RuleCondition;
    };

export interface KillRule {
  readonly condition: RuleCondition;
  // The alias the branch activates; absent for a branch that only returns (`NoJournalEntry`).
  readonly alias?: string;
  // The branch activates its alias only while this alias's entry is inactive in the journal.
  readonly whileInactive?: string;
}

export interface TemplateInputs {
  readonly sfx: string | undefined;
  readonly abilities: ReadonlySet<string>;
  readonly tags: ReadonlySet<string>;
}

const fail = (file: string, reason: string): never => {
  throw new CorruptInput({ file, offset: 0, reason });
};

// Each `<res alias path>` of every resource list, the path in forward slashes and lower case as
// the bundles key it. A base alias an add-on list repeats keeps the first path, by list path.
export function readAliases(game: Game): ReadonlyMap<string, string> {
  const aliases = new Map<string, string>();
  for (const { entry } of game.list(".xml").filter(({ entry }) => RESOURCE_LIST.test(entry.path))) {
    const root = parseXml(game.read(entry.path), entry.path);
    for (const res of elementsUnder(root, "resources", "res")) {
      const alias = res.attributes.get("alias");
      const path = res.attributes.get("path");
      if (alias === undefined || path === undefined || aliases.has(alias)) continue;
      aliases.set(alias, path.replaceAll("\\", "/").toLowerCase());
    }
  }
  return aliases;
}

// A tiny tokenizer and recursive-descent parser for the conditions the two functions use.
function parseCondition(text: string, file: string): RuleCondition {
  const tokens = [
    ...text.matchAll(/\s*(&&|\|\||==|!=|!|\(|\)|,|'[^']*'|"[^"]*"|[A-Za-z_][A-Za-z0-9_]*)/gy),
  ].map((match) => match[1]!);
  if (tokens.join("").length !== text.replace(/\s+/g, "").length) {
    fail(file, `a kill rule condition the parser does not read: ${text.trim()}`);
  }
  let at = 0;
  const peek = (): string | undefined => tokens[at];
  const take = (expected?: string): string => {
    const token = tokens[at++];
    if (token === undefined || (expected !== undefined && token !== expected)) {
      fail(file, `expected ${expected ?? "a term"} in the kill rule condition: ${text.trim()}`);
    }
    return token!;
  };
  const literal = (): string => {
    const token = take();
    if (!/^['"]/.test(token)) fail(file, `expected a name in: ${text.trim()}`);
    return token.slice(1, -1);
  };
  const call = (): ReadonlyArray<string> => {
    take("(");
    const args: Array<string> = [];
    while (peek() !== ")") {
      args.push(literal());
      if (peek() === ",") take(",");
      // `HasAbility('x', true)`: the second argument only widens the check to inherited abilities.
      if (peek() === "true" || peek() === "false") take();
    }
    take(")");
    return args;
  };
  const term = (): RuleCondition => {
    const token = take();
    if (token === "!") return { _tag: "Not", condition: term() };
    if (token === "(") {
      const inner = or();
      take(")");
      return inner;
    }
    if (token === "HasAbility" || token === "HasTag") {
      const [name] = call();
      if (name === undefined) return fail(file, `${token} without a name in: ${text.trim()}`);
      return token === "HasAbility"
        ? { _tag: "Ability", ability: name }
        : { _tag: "Tag", tag: name };
    }
    if (token === "GetSfxTag") {
      call();
      const operator = take();
      if (operator !== "==" && operator !== "!=")
        fail(file, `expected == or != in: ${text.trim()}`);
      return { _tag: "Sfx", sfx: literal(), equal: operator === "==" };
    }
    return fail(file, `a kill rule term the parser does not read: ${token}`);
  };
  const and = (): RuleCondition => {
    let left = term();
    while (peek() === "&&") {
      take();
      left = { _tag: "And", left, right: term() };
    }
    return left;
  };
  const or = (): RuleCondition => {
    let left = and();
    while (peek() === "||") {
      take();
      left = { _tag: "Or", left, right: and() };
    }
    return left;
  };
  const condition = or();
  if (at !== tokens.length) fail(file, `text after the kill rule condition: ${text.trim()}`);
  return condition;
}

// The end of the balanced group that opens at `open` (a `(` or `{`), just past its closing mark.
function closing(source: string, open: number, file: string): number {
  const [opener, closer] = source[open] === "(" ? ["(", ")"] : ["{", "}"];
  let depth = 0;
  for (let at = open; at < source.length; at++) {
    if (source[at] === opener) depth++;
    else if (source[at] === closer && --depth === 0) return at + 1;
  }
  return fail(file, `an unclosed ${opener} in the kill rule`);
}

const quoted = (text: string, callee: string): ReadonlyArray<string> =>
  [...text.matchAll(new RegExp(String.raw`\b${callee}\s*\(\s*"([^"]+)"`, "g"))].map(
    (match) => match[1]!,
  );

// The `if … else if …` statements of one function body, in order: each condition and its branch.
function statementsOf(body: string, file: string): ReadonlyArray<KillRule | "call"> {
  const rules: Array<KillRule | "call"> = [];
  const pattern = /\bif\s*\(/g;
  let at = 0;
  for (;;) {
    pattern.lastIndex = at;
    const head = pattern.exec(body);
    if (head === null) break;
    const open = head.index + head[0].length - 1;
    const close = closing(body, open, file);
    const conditionText = body.slice(open + 1, close - 1);
    let rest = close;
    while (/\s/.test(body[rest] ?? "")) rest++;
    const end = body[rest] === "{" ? closing(body, rest, file) : body.indexOf(";", rest) + 1;
    if (end <= rest) fail(file, `a kill rule branch without an end: ${conditionText.trim()}`);
    const branch = body.slice(rest, end);
    at = end;
    if (/^\s*AddBestiaryKnowledgeEP2\s*\(\s*\)\s*$/.test(conditionText)) {
      rules.push("call");
      continue;
    }
    const activated = quoted(branch, ACTIVATE);
    const loaded = quoted(branch, "LoadResource");
    if (activated.length > 1)
      fail(file, `a kill rule branch that activates ${activated.join(", ")}`);
    const whileInactive = /JS_Inactive/.test(branch) ? loaded[0] : undefined;
    rules.push({
      condition: parseCondition(conditionText, file),
      ...(activated[0] === undefined ? {} : { alias: activated[0] }),
      ...(whileInactive === undefined ? {} : { whileInactive }),
    });
  }
  return rules;
}

// The rules in the order a death runs them: the add-on's function first, then the base chain.
export function parseKillRule(source: string, file: string): ReadonlyArray<KillRule> {
  const bodies = [ADDON_FUNCTION, BASE_FUNCTION].map(
    (name) => functionBody(source, name) ?? fail(file, `no function ${name}`),
  );
  const [addon, base] = bodies.map((body) => statementsOf(body!, file));
  const rules = [...addon!, ...base!].filter((rule): rule is KillRule => rule !== "call");
  const calls = bodies.reduce(
    (sum, body) =>
      sum + (body!.match(new RegExp(String.raw`\b${ACTIVATE}\s*\(`, "g"))?.length ?? 0),
    0,
  );
  const parsed = rules.filter((rule) => rule.alias !== undefined).length;
  if (parsed !== calls) fail(file, `${parsed} kill rules for ${calls} activating calls`);
  return rules;
}

export function holds(condition: RuleCondition, inputs: TemplateInputs): boolean {
  switch (condition._tag) {
    case "Sfx":
      return (inputs.sfx === condition.sfx) === condition.equal;
    case "Ability":
      return inputs.abilities.has(condition.ability);
    case "Tag":
      return inputs.tags.has(condition.tag);
    case "Not":
      return !holds(condition.condition, inputs);
    case "And":
      return holds(condition.left, inputs) && holds(condition.right, inputs);
    case "Or":
      return holds(condition.left, inputs) || holds(condition.right, inputs);
  }
}

// The alias a death of a monster with `inputs` activates, by the first branch whose condition
// holds; an inactive-entry branch counts as activating its alias. `undefined` for none.
export function aliasOf(
  rules: ReadonlyArray<KillRule>,
  inputs: TemplateInputs,
): string | undefined {
  if (inputs.tags.has(NO_ENTRY_TAG)) return undefined;
  return rules.find((rule) => holds(rule.condition, inputs))?.alias;
}

export interface KillRules {
  readonly rules: ReadonlyArray<KillRule>;
  readonly aliases: ReadonlyMap<string, string>;
}

// The installed game's rules and aliases. Stops naming the script when it has fewer than
// `minRules` rules, and naming the alias when one the rules use is in no resource list.
export function readKillRules(game: Game, minRules = MIN_RULES): KillRules {
  const file = `content/content0/scripts/${NPC_SCRIPT}`;
  const source = readScript(game, NPC_SCRIPT) ?? fail(file, "the script is missing");
  const rules = parseKillRule(source, file);
  const activating = rules.filter((rule) => rule.alias !== undefined).length;
  if (activating < minRules) fail(file, `${activating} kill rules, fewer than ${minRules}`);
  const aliases = readAliases(game);
  for (const rule of rules) {
    for (const alias of [rule.alias, rule.whileInactive]) {
      if (alias !== undefined && !aliases.has(alias)) {
        fail(file, `the kill rule's alias ${alias} is in no resource list`);
      }
    }
  }
  return { rules, aliases };
}

// What a template gives the rule and the level, read without spawning (monsters plan, section 2.2).
export interface TemplateFacts extends TemplateInputs {
  // The entity object's `level`, absent when not stored (the script's default is 1).
  readonly level: number | undefined;
  // `levelFakeAddon`, which the shown level adds (`GetExperienceDifferenceLevelName`); 0 when not stored.
  readonly levelFakeAddon: number;
  readonly entityClass: string | undefined;
  // The first `CAIProfile` that stores one: the template's own comes before the included ones.
  readonly attitudeGroup: string | undefined;
  // `CMonsterParam.monsterCategory` is `MC_Animal`, which `IsAnimal` checks.
  readonly animal: boolean;
  // `npcGroupType` is `ENGT_Guard`, on the entity or in an AI tree's redefinition.
  readonly guard: boolean;
  readonly immunities: ReadonlyArray<number>;
  readonly flies: boolean;
  readonly group: boolean;
  readonly category: number | undefined;
  readonly carried: ReadonlyArray<string>;
  // The root's `includes`, in stored order: the templates this one is built on.
  readonly includes: ReadonlyArray<string>;
  // Each AI tree the template names, with a lookup of the stored fields of its `params`.
  readonly aiTrees: ReadonlyArray<AiTree>;
}

export interface AiTree {
  readonly tree: string;
  readonly param: (field: string) => string | undefined;
}

const ROOT_CLASS = "CEntityTemplate";
// `MC_Animal`'s index in `EMonsterCategory` (game/types.ws).
export const MC_ANIMAL = 14;
const GROUP_REDEFINITION = "CAINPCGroupTypeRedefinition";
const GUARD = "ENGT_Guard";

export function readTemplateFacts(game: Game, path: string): TemplateFacts | undefined {
  if (game.find(path) === undefined) return undefined;
  const resource = parseResource(game.read(path), path);
  const root = resource.chunks[0];
  if (root?.className !== ROOT_CLASS) return undefined;
  const objectAt = chunkFields(resource, root).chunk("entityObject");
  const object = objectAt === undefined ? undefined : resource.chunks[objectAt];
  const objectFields = object === undefined ? undefined : chunkFields(resource, object);
  const abilities = new Set<string>();
  let sfx: string | undefined;
  let attitudeGroup: string | undefined;
  let category: number | undefined;
  let guard = objectFields?.string("npcGroupType") === GUARD;
  const immunities: Array<number> = [];
  let flies = false;
  const aiTrees: Array<AiTree> = [];
  for (const chunk of resource.chunks) {
    const fields = chunkFields(resource, chunk);
    const tree = fields.importPath("tree");
    if (tree?.endsWith(BEHAVIOUR_TREE) === true) {
      const at = fields.chunk("params");
      const params = at === undefined ? undefined : resource.chunks[at];
      const stored = params === undefined ? undefined : chunkFields(resource, params);
      aiTrees.push({ tree, param: (field) => stored?.string(field) });
    }
    // Included templates' parameters are compiled in, marked `wasIncluded`.
    if (chunk.className === "CCharacterStatsParam") {
      for (const ability of fields.strings("abilities") ?? []) abilities.add(ability);
    } else if (chunk.className === "CAnimGlobalParam") {
      sfx ??= fields.string("sfxTag");
    } else if (chunk.className === "CAIProfile") {
      attitudeGroup ??= fields.string("attitudeGroup");
    } else if (chunk.className === "CMonsterParam") {
      category ??= fields.finite("monsterCategory");
    } else if (chunk.className === GROUP_REDEFINITION) {
      guard ||= fields.string("npcGroupType") === GUARD;
    } else if (chunk.className === "CBuffImmunityParam") {
      const stored = chunk.properties["immunityTo"];
      if (Array.isArray(stored)) {
        for (const each of stored) if (typeof each === "number") immunities.push(each);
      }
    } else if (chunk.className === FLYING_COMBAT) {
      flies = true;
    }
  }
  const carried = inventoryEntries(resource)
    .entries.filter(
      ({ lootable, probability }) => lootable && (probability === undefined || probability >= 100),
    )
    .map(({ item }) => item);
  return {
    sfx,
    abilities,
    tags: new Set(objectFields?.strings("tags") ?? []),
    level: objectFields?.finite("level"),
    levelFakeAddon: objectFields?.finite("levelFakeAddon") ?? 0,
    entityClass: object?.className,
    attitudeGroup,
    animal: category === MC_ANIMAL,
    guard,
    immunities,
    flies,
    group: objectFields?.boolean("isMonsterType_Group") ?? false,
    category,
    carried: [...new Set(carried)],
    includes: includesOf(root.properties["includes"]),
    aiTrees,
  };
}

const BEHAVIOUR_TREE = ".w2behtree";

// The import paths of an `includes` array; a null entry is skipped.
function includesOf(stored: unknown): ReadonlyArray<string> {
  if (!Array.isArray(stored)) return [];
  return stored.flatMap((each: unknown) =>
    isRecord(each) && typeof each["import"] === "string" ? [each["import"]] : [],
  );
}

const SPAWN_TASK = "CBTTaskBruxaSpawnDef";
const ABILITY_GATE = "CBTTaskHasAbilityDef";
const DECORATOR = "CBehTreeNodeScriptDecoratorDefinition";

// A `CBTTaskBruxaSpawnDef` of a behaviour tree: the abilities its decorators above it require, the
// AI parameter that may name what it spawns and its own `resourceName`.
export interface TreeSpawn {
  readonly abilities: ReadonlyArray<string>;
  readonly parameter: string | undefined;
  readonly resourceName: string | undefined;
}

// The spawn tasks of a tree, walked from its root through every child handle; a script decorator
// whose `taskOrigin` is `CBTTaskHasAbilityDef` gates everything under it.
export function treeSpawns(resource: Resource): ReadonlyArray<TreeSpawn> {
  const spawns: Array<TreeSpawn> = [];
  const seen = new Set<number>();
  const visit = (index: number, abilities: ReadonlyArray<string>): void => {
    const chunk = resource.chunks[index];
    if (chunk === undefined || seen.has(index)) return;
    seen.add(index);
    const fields = chunkFields(resource, chunk);
    let gates = abilities;
    if (chunk.className === DECORATOR) {
      const at = fields.chunk("taskOrigin");
      const origin = at === undefined ? undefined : resource.chunks[at];
      const originFields = origin === undefined ? undefined : chunkFields(resource, origin);
      if (origin?.className === ABILITY_GATE) {
        const ability = originFields?.string("abilityName");
        if (ability !== undefined) gates = [...gates, ability];
      } else if (origin?.className === SPAWN_TASK) {
        spawns.push({
          abilities: gates,
          parameter: originFields?.struct("spawnEntityOnDeathName")?.string("varName"),
          resourceName: originFields?.string("resourceName"),
        });
      }
    }
    for (const [field, value] of Object.entries(chunk.properties)) {
      if (field === "taskOrigin") continue;
      for (const child of handlesIn(value, [])) visit(child, gates);
    }
  };
  visit(0, []);
  return spawns;
}

// What a cloaked bruxa's death tree spawns: the first task whose ability gates pass; its AI parameter
// wins only when it names something (`OnSpawn`, btTaskBruxaSpawn.ws).
export function spawnedAlias(
  facts: Pick<TemplateFacts, "abilities" | "aiTrees">,
  spawnsOf: (tree: string) => ReadonlyArray<TreeSpawn>,
): string | undefined {
  for (const { tree, param } of facts.aiTrees) {
    for (const spawn of spawnsOf(tree)) {
      if (!spawn.abilities.every((ability) => facts.abilities.has(ability))) continue;
      const named = spawn.parameter === undefined ? undefined : param(spawn.parameter);
      const alias = named === undefined || named === "" ? spawn.resourceName : named;
      if (alias !== undefined && alias !== "") return alias;
    }
  }
  return undefined;
}

// The abilities' `<level type="add">` (gameplay/abilities/*.xml), each with those its
// `is_ability` children add.
export { ABILITY_FILE } from "./abilities.ts";

export function readAbilityLevels(
  game: Game,
  abilities: Abilities = readAbilities(game),
): (ability: string) => number {
  return (ability) => abilities.sums(ability).get("level")?.add ?? 0;
}

// `AddLevelBonuses` gives none to these, or to an animal, so the level is the abilities' sum alone.
export const NO_LEVEL_BONUS = ["NPCDoNotGainBoost", "animal_rat_base", "mon_djinn"];

// The level the game shows for a monster of `facts` without enemy upscaling: the abilities'
// `level` sum, one `MonsterLevelBonus` per template level above 1, and `levelFakeAddon`
// (docs/data-sources.md, Bestiary, Level).
export function baseLevel(facts: TemplateFacts, abilityLevel: (ability: string) => number): number {
  const added = [...facts.abilities].reduce((sum, ability) => sum + abilityLevel(ability), 0);
  return added + levelBonuses(facts, abilityLevel) + facts.levelFakeAddon;
}

// How many level bonus abilities `AddLevelBonuses` gives: one per template level above 1.
export function levelBonuses(
  facts: TemplateFacts,
  abilityLevel: (ability: string) => number,
): number {
  const added = [...facts.abilities].reduce((sum, ability) => sum + abilityLevel(ability), 0);
  const level = facts.level ?? 1;
  const skipped =
    facts.animal ||
    NO_LEVEL_BONUS.some((ability) => facts.abilities.has(ability)) ||
    (!facts.guard && level + added <= 2);
  return skipped ? 0 : Math.max(0, level - 1);
}

export interface SpawnFacts {
  readonly tags: ReadonlyArray<string>;
  // Per occurrence or story phase; undefined, or none at all, is the template's own group.
  readonly attitudeGroups?: ReadonlyArray<string | undefined> | undefined;
}

const NO_SPAWN: SpawnFacts = { tags: [] };

export interface MonsterJoin {
  // The entry's GUID; by the entry's own `entityTemplate` first, then by the kill rule, then by
  // what its AI spawns in its place, then by an included template that is an entry's own.
  readonly entry: string;
  readonly by: "template" | "rule" | "spawned" | "included";
  // The template that fights and drops loot: the spawned one when `by` is "spawned".
  readonly body: string;
  // The entry the rule alone gives, when the entry's own template overrides another.
  readonly ruleEntry: string | undefined;
  // Absent when a quest sets it at run time or the monster is not hostile to the player
  // (docs/data-sources.md, Bestiary, Level).
  readonly level: number | undefined;
  readonly peaceful: (spawn: SpawnFacts) => boolean;
  // After a spawn's level initializer, with the tags and attitude group the spawn gives.
  readonly levelWith: (change: LevelChange | undefined, spawn?: SpawnFacts) => number | undefined;
  // The shown level's `levelFakeAddon`, which the level ranges leave out.
  readonly levelFakeAddon: number;
  readonly traits: MonsterTraits;
  // The level bonuses after a spawn's level initializer, whatever the attitude; absent when a
  // quest sets the level at run time.
  readonly bonusesWith: (change: LevelChange | undefined) => number | undefined;
}

// A quest's `SetNPCLevel(npcTag, level)`, or a level the quest computes when it runs
// (`UpscaleNPCLevel`: the player's level plus some), by NPC tag (quest_function.ws).
export type QuestLevel =
  | { readonly _tag: "Set"; readonly level: number }
  | { readonly _tag: "Runtime" };

const QUEST_SUFFIXES = [".w2phase", ".w2quest"];
const QUEST_LEVEL_FUNCTIONS = ["SetNPCLevel", "UpscaleNPCLevel"];

const variantValue = (parameters: unknown, name: string): unknown => {
  if (!Array.isArray(parameters)) return undefined;
  const found: unknown = parameters.find((each) => isRecord(each) && each["name"] === name);
  const value = isRecord(found) ? found["value"] : undefined;
  return isRecord(value) ? value["value"] : undefined;
};

interface QuestCall {
  readonly fn: string;
  readonly parameter: (name: string) => unknown;
}

// Every quest script block that calls one of `functions`. The engine's test quests are left out.
function questCalls(game: Game, functions: ReadonlyArray<string>): ReadonlyArray<QuestCall> {
  const calls: Array<QuestCall> = [];
  for (const { entry } of QUEST_SUFFIXES.flatMap((suffix) => game.list(suffix))) {
    if (entry.path.startsWith("engine/")) continue;
    const bytes = game.read(entry.path);
    const names = namesText(bytes);
    if (!functions.some((name) => names.includes(name))) continue;
    for (const chunk of parseResource(bytes, entry.path).chunks) {
      if (chunk.className !== "CQuestScriptBlock") continue;
      const fn = chunk.properties["functionName"];
      if (typeof fn !== "string" || !functions.includes(fn)) continue;
      const parameters = chunk.properties["parameters"];
      calls.push({ fn, parameter: (name) => variantValue(parameters, name) });
    }
  }
  return calls;
}

// Every quest script block that sets an NPC's level, by tag; two different levels for one tag
// read as run time, since the story picks between them.
export function readQuestLevels(game: Game): ReadonlyMap<string, QuestLevel> {
  const levels = new Map<string, QuestLevel>();
  for (const { fn, parameter } of questCalls(game, QUEST_LEVEL_FUNCTIONS)) {
    const tag = parameter("npcTag");
    const level = parameter("level");
    if (typeof tag !== "string") continue;
    const next: QuestLevel =
      fn === "SetNPCLevel" && typeof level === "number"
        ? { _tag: "Set", level }
        : { _tag: "Runtime" };
    const known = levels.get(tag);
    const same = known?._tag === "Set" && next._tag === "Set" && known.level === next.level;
    levels.set(tag, known === undefined || same ? next : { _tag: "Runtime" });
  }
  return levels;
}

export const ATTITUDE_FILE = /(?:^|\/)gameplay\/globals\/attitudes\.xml$/;
const ATTITUDES = ["Friendly", "Neutral", "Hostile"] as const;
export type Attitude = (typeof ATTITUDES)[number];
const PLAYER_GROUP = "player";
const isAttitude = (value: string | undefined): value is Attitude =>
  ATTITUDES.some((attitude) => attitude === value);

export interface PlayerAttitudes {
  // The first pair the attitude files state between the group or a parent group, nearest first,
  // and `player` or a parent group of the player's (`humans`).
  readonly toPlayer: (group: string) => Attitude | undefined;
  // The group, then its parent groups.
  readonly lineage: (group: string) => ReadonlyArray<string>;
}

// The add-ons' attitude files are read after the base game's, so their pairs win.
export function readPlayerAttitudes(game: Game): PlayerAttitudes {
  const pairs = new Map<string, Attitude>();
  const pairKey = (one: string, two: string) => `${one}\u0000${two}`;
  const parents = new Map<string, string>();
  const files = game
    .list(".xml")
    .map(({ entry }) => entry.path)
    .filter((path) => ATTITUDE_FILE.test(path))
    .toSorted(
      (a, b) => Number(a.startsWith("dlc/")) - Number(b.startsWith("dlc/")) || Order.String(a, b),
    );
  for (const path of files) {
    for (const element of parseXml(game.read(path), path).children) {
      const at = (name: string) => element.attributes.get(name);
      if (element.name === "Attitude") {
        const [one, two, value] = [at("GroupName1"), at("GroupName2"), at("AttitudeValue")];
        if (one === undefined || two === undefined || !isAttitude(value)) continue;
        pairs.set(pairKey(one, two), value);
        pairs.set(pairKey(two, one), value);
      } else if (element.name === "ParentGroup") {
        const [group, parent] = [at("Group"), at("Parent")];
        if (group !== undefined && parent !== undefined) parents.set(group, parent);
      }
    }
  }
  const lineage = (group: string): ReadonlyArray<string> => {
    const chain: Array<string> = [];
    for (
      let at: string | undefined = group;
      at !== undefined && !chain.includes(at);
      at = parents.get(at)
    ) {
      chain.push(at);
    }
    return chain;
  };
  const player = lineage(PLAYER_GROUP);
  return {
    lineage,
    toPlayer: (group) =>
      lineage(group).flatMap((at) =>
        player.flatMap((other) => pairs.get(pairKey(at, other)) ?? []),
      )[0],
  };
}

export interface QuestHostility {
  readonly group: (group: string) => boolean;
  readonly tag: (tag: string) => boolean;
}

const PLAYER_TAG = "PLAYER";
const HOSTILE = "AIA_Hostile";

// What is hostile to the player or a quest makes so (quest_attitude.ws): a group, stated or by
// `SetGroupAttitudeQuest`; a tag a quest moves into such a group or sets hostile to the player.
export function readQuestHostility(game: Game, attitudes: PlayerAttitudes): QuestHostility {
  const calls = questCalls(game, [
    "SetGroupAttitudeQuest",
    "AssignNPCGroupAttitudeQuest",
    "AssignNPCTemporaryGroupAttitudeQuest",
    "SetAttitudeTowardsNPC",
  ]);
  const groups = new Set<string>();
  for (const { fn, parameter } of calls) {
    if (fn !== "SetGroupAttitudeQuest" || parameter("attitude") !== HOSTILE) continue;
    const [one, two] = [parameter("srcGroup"), parameter("dstGroup")];
    const other = one === PLAYER_GROUP ? two : two === PLAYER_GROUP ? one : undefined;
    if (typeof other === "string") groups.add(other);
  }
  const group = (name: string) =>
    attitudes.toPlayer(name) === "Hostile" || attitudes.lineage(name).some((at) => groups.has(at));
  const tags = new Set<string>();
  for (const { fn, parameter } of calls) {
    const tag = parameter("npcTag");
    const target = parameter("attGroup");
    if (typeof tag !== "string") continue;
    const assigns =
      fn === "AssignNPCGroupAttitudeQuest" ||
      (fn === "AssignNPCTemporaryGroupAttitudeQuest" && parameter("value") !== false);
    const moved = assigns && typeof target === "string" && group(target);
    const toward =
      fn === "SetAttitudeTowardsNPC" &&
      parameter("targetTag") === PLAYER_TAG &&
      parameter("attitude") === HOSTILE;
    if (moved || toward) tags.add(tag);
  }
  return { group, tag: (tag) => tags.has(tag) };
}

export const NPC_CLASS = "CNewNPC";

// `CNewNPC` and every script class that extends it: only they run `OnDeath`'s kill rule.
// Scripts are read in path order, so two files that declare one class keep the later path.
export function readNpcClasses(game: Pick<Game, "root">): ReadonlySet<string> {
  const root = join(game.root, "content", "content0", "scripts");
  const parents = new Map<string, string>();
  const files = readdirSync(root, { recursive: true, encoding: "utf8" })
    .filter((name) => name.endsWith(".ws"))
    .toSorted(Order.String);
  for (const file of files) {
    const source = readFileSync(join(root, file), "latin1");
    for (const [, child, parent] of source.matchAll(/\bclass\s+(\w+)\s+extends\s+(\w+)/g)) {
      if (child !== undefined && parent !== undefined) parents.set(child, parent);
    }
  }
  const isNpc = (name: string, depth = 0): boolean =>
    name === NPC_CLASS ||
    (depth < 32 && parents.has(name) && isNpc(parents.get(name) ?? "", depth + 1));
  return new Set([NPC_CLASS, ...[...parents.keys()].filter((name) => isNpc(name))]);
}

// The join of a template to its bestiary entry and base level, read once per template. Only
// `shipped` entries join: an orphan's own template falls back to the rule, as a kill does.
export function createMonsterJoin(
  game: Game,
  rules: KillRules,
  byJournal: ReadonlyMap<string, string>,
  byTemplate: ReadonlyMap<string, string>,
  shipped: (entry: string) => boolean = () => true,
): (template: string) => MonsterJoin | undefined {
  const kept = (entry: string | undefined) =>
    entry !== undefined && shipped(entry) ? entry : undefined;
  const abilities = readAbilities(game);
  const abilityLevel = readAbilityLevels(game, abilities);
  const traitsOf = createTraits(abilities, readTraitRules(game));
  const npcClasses = readNpcClasses(game);
  const questLevels = readQuestLevels(game);
  const attitudes = readPlayerAttitudes(game);
  const hostility = readQuestHostility(game, attitudes);
  const known = new Map<string, MonsterJoin | undefined>();
  const trees = new Map<string, ReadonlyArray<TreeSpawn>>();
  const spawnsOf = (tree: string): ReadonlyArray<TreeSpawn> => {
    const cached = trees.get(tree);
    if (cached !== undefined) return cached;
    const read =
      game.find(tree) === undefined ? [] : treeSpawns(parseResource(game.read(tree), tree));
    trees.set(tree, read);
    return read;
  };
  const includes = new Map<string, ReadonlyArray<string>>();
  const includesAt = (path: string): ReadonlyArray<string> => {
    const cached = includes.get(path);
    if (cached !== undefined) return cached;
    const resource =
      game.find(path) === undefined ? undefined : parseResource(game.read(path), path);
    const read = includesOf(resource?.chunks[0]?.properties["includes"]);
    includes.set(path, read);
    return read;
  };
  // Depth first in stored order, as the includes are built in.
  const includedEntry = (path: string, seen: Set<string>): string | undefined => {
    for (const included of includesAt(path)) {
      if (seen.has(included)) continue;
      seen.add(included);
      const entry = kept(byTemplate.get(included)) ?? includedEntry(included, seen);
      if (entry !== undefined) return entry;
    }
    return undefined;
  };
  const joinOf = (template: string): MonsterJoin | undefined => {
    if (known.has(template)) return known.get(template);
    known.set(template, undefined);
    const facts = readTemplateFacts(game, template);
    let join: MonsterJoin | undefined;
    if (facts?.entityClass !== undefined && npcClasses.has(facts.entityClass)) {
      const alias = aliasOf(rules.rules, facts);
      const path = alias === undefined ? undefined : rules.aliases.get(alias);
      const ruleEntry = kept(path === undefined ? undefined : byJournal.get(path));
      const own = kept(byTemplate.get(template));
      let entry = own ?? ruleEntry;
      let by: MonsterJoin["by"] = own === undefined ? "rule" : "template";
      const gives = !facts.abilities.has(NO_ENTRY_ABILITY) && !facts.tags.has(NO_ENTRY_TAG);
      if (entry === undefined && gives) {
        const spawned = spawnedAlias(facts, spawnsOf);
        const body = spawned === undefined ? undefined : rules.aliases.get(spawned);
        const inner = body === undefined ? undefined : joinOf(body);
        if (body !== undefined && inner !== undefined) {
          // The spawned monster keeps its own level and attitude and takes the owner's tags.
          const tagged = (spawn: SpawnFacts): SpawnFacts => ({
            tags: [...facts.tags, ...spawn.tags],
          });
          join = {
            ...inner,
            by: "spawned",
            body,
            ruleEntry: undefined,
            peaceful: (spawn) => inner.peaceful(tagged(spawn)),
            levelWith: (_change, spawn = NO_SPAWN) => inner.levelWith(undefined, tagged(spawn)),
            bonusesWith: () => inner.bonusesWith(undefined),
          };
        } else {
          entry = includedEntry(template, new Set([template]));
          by = "included";
        }
      }
      if (join === undefined && entry !== undefined) {
        const quests = [...facts.tags].flatMap((tag) => questLevels.get(tag) ?? []);
        const quest = quests.some(({ _tag }) => _tag === "Runtime")
          ? "Runtime"
          : new Set(quests.map((each) => (each._tag === "Set" ? each.level : 0))).size > 1
            ? "Runtime"
            : quests[0];
        // The game shows no level for an NPC that is not hostile (`GetExperienceDifferenceLevelName`),
        // unless a quest turns it hostile, as before a fight. A spawn's attitude groups replace the template's;
        // one that is not peaceful in any of them keeps its level.
        const peaceful = (spawn: SpawnFacts): boolean => {
          const given = spawn.attitudeGroups ?? [];
          const groups = given.length === 0 ? [facts.attitudeGroup] : given;
          const calm = (each: string | undefined): boolean => {
            const group = each ?? facts.attitudeGroup;
            const attitude = group === undefined ? undefined : attitudes.toPlayer(group);
            return (
              (attitude === "Friendly" || attitude === "Neutral") &&
              !(group !== undefined && hostility.group(group))
            );
          };
          return (
            groups.every(calm) && ![...facts.tags, ...spawn.tags].some((tag) => hostility.tag(tag))
          );
        };
        const levelOf = (change: LevelChange | undefined): number | undefined =>
          quest !== undefined && quest !== "Runtime" && quest._tag === "Set"
            ? quest.level
            : change === undefined
              ? facts.level
              : change._tag === "Set"
                ? change.level
                : (facts.level ?? 1) + change.level;
        // The quest's `SetNPCLevel` runs after the spawn, so it wins over an initializer.
        const levelAt = (change: LevelChange | undefined, spawn = NO_SPAWN): number | undefined =>
          quest === "Runtime" || peaceful(spawn)
            ? undefined
            : baseLevel({ ...facts, level: levelOf(change) }, abilityLevel);
        join = {
          entry,
          by,
          body: template,
          ruleEntry: own !== undefined && ruleEntry !== own ? ruleEntry : undefined,
          level: levelAt(undefined),
          peaceful,
          levelWith: levelAt,
          levelFakeAddon: facts.levelFakeAddon,
          traits: traitsOf(facts, levelBonuses(facts, abilityLevel)),
          bonusesWith: (change) =>
            quest === "Runtime"
              ? undefined
              : levelBonuses({ ...facts, level: levelOf(change) }, abilityLevel),
        };
      }
    }
    known.set(template, join);
    return join;
  };
  return joinOf;
}
