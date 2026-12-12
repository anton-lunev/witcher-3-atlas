import { TEXTURE_FORMAT_DXT5, TEXTURE_FORMAT_RGBA } from "../extract/textures.ts";
import { ICON_FOLDER, PICTURE_FOLDER } from "../extract/bestiary-art.ts";
import type { FixturePart } from "./build.ts";
import { drawRects } from "./draw.ts";
import { paramProperties } from "./loot.ts";
import type { TextureFixture } from "./write-texture-cache.ts";
import {
  type FixtureChunk,
  type FixtureProperty,
  type FixtureValue,
  optionalProp,
  prop,
  writeResource,
} from "./write-resource.ts";

// Invented stand-ins for the bestiary journals, their aliases, the kill rule of `npc.ws` and the
// monster templates (docs/superpowers/plans/2026-12-11-monsters.md, sections 2 and 10).
const BUNDLE = "startup.bundle";

export const WOLF_LVL1 = "characters/npc_entities/monsters/fixture_wolf_lvl1.w2ent";
export const WOLF_LVL2 = "characters/npc_entities/monsters/fixture_wolf_lvl2.w2ent";
export const HOUND_CONTRACT = "characters/npc_entities/monsters/fixture_hound_contract.w2ent";
export const BAT = "dlc/bob/data/characters/npc_entities/monsters/fixture_bat.w2ent";
export const GHOST = "characters/npc_entities/monsters/fixture_ghost.w2ent";
export const BANDIT = "characters/npc_entities/humans/fixture_bandit.w2ent";
// Wolves whose level a quest sets: upscaled to the player, and set to a number (docs/data-sources.md,
// Bestiary, Level).
export const SPIRIT_WOLF = "characters/npc_entities/monsters/fixture_wolf_spirit.w2ent";
export const ALPHA_WOLF = "characters/npc_entities/monsters/fixture_wolf_alpha.w2ent";
export const LEVEL_PHASE = "quests/fixture/fixture_wolf_levels.w2phase";
export const TAME_WOLF = "characters/npc_entities/monsters/fixture_wolf_tame.w2ent";
export const LOST_WOLF = "dlc/bob/data/characters/npc_entities/monsters/fixture_wolf_lost.w2ent";
export const DOG = "characters/npc_entities/animals/fixture_dog.w2ent";
export const GUARD_WOLF = "characters/npc_entities/monsters/fixture_wolf_guard.w2ent";
export const CONTRACT_WOLF = "characters/npc_entities/monsters/fixture_wolf_contract.w2ent";
export const ATTITUDE_PHASE = "quests/fixture/fixture_wolf_attitudes.w2phase";
// Cloaked people whose death tree spawns a monster in their place, as `bruxa_cloaked_mid.w2ent`
// (docs/data-sources.md, Bestiary, The kill rule and the templates).
export const DEATH_TREE = "dlc/bob/data/gameplay/trees/fixture_death_spawn.w2behtree";
export const CLOAKED_BAT = "dlc/bob/data/living_world/fixture_bat_cloaked.w2ent";
export const CLOAKED_HOUND = "dlc/bob/data/living_world/fixture_hound_cloaked.w2ent";
export const CLOAKED_UNGATED = "dlc/bob/data/living_world/fixture_cloaked_ungated.w2ent";
// Quest templates built on another by `includes`, as `q106_plague_maiden.w2ent` on Pesta's own.
export const QUEST_HOUND = "quests/fixture/characters/fixture_quest_hound.w2ent";
export const QUEST_WOLF = "quests/fixture/characters/fixture_quest_wolf.w2ent";
export const QUEST_HOUND_SILENT = "quests/fixture/characters/fixture_quest_hound_silent.w2ent";

const guidOf = (n: number): string =>
  `BE570000-00000000-00000000-${n.toString(16).toUpperCase().padStart(8, "0")}`;

export const FAMILY_GUID = guidOf(1);
const EMPTY_FAMILY_GUID = guidOf(2);
const VIRTUAL_FAMILY_GUID = guidOf(3);
export const WOLF_N = 0x10;
export const HOUND_N = 0x20;
export const BAT_N = 0x30;
const ORPHAN_N = 0x40;
export const CUT_N = 0x50;
export const CUT_GUID = guidOf(CUT_N);
export const WOLF_GUID = guidOf(WOLF_N);
export const HOUND_GUID = guidOf(HOUND_N);
export const BAT_GUID = guidOf(BAT_N);
const MISSING_PARENT_GUID = guidOf(0xff);

const BESTIARY = "gameplay/journal/bestiary";
const BOB_BESTIARY = "dlc/bob/journal/bestiary";
export const WOLF_JOURNAL = `${BESTIARY}/fixture_wolf.journal`;
export const HOUND_JOURNAL = `${BESTIARY}/fixture_hound.journal`;
export const BAT_JOURNAL = `${BOB_BESTIARY}/fixture_bat.journal`;
const FAMILY_JOURNAL = `${BESTIARY}/fixturebeasts.journal`;

interface JournalEntry {
  readonly className: string;
  readonly properties: ReadonlyArray<FixtureProperty>;
  readonly children?: ReadonlyArray<JournalEntry>;
}

// As `writeJournal` in quests.ts: chunk 0 the resource, then the entries in tree order.
function writeJournal(root: JournalEntry, imports: ReadonlyArray<string> = []): Uint8Array {
  const chunks: Array<FixtureChunk> = [
    {
      className: "CJournalResource",
      properties: [prop("entry", "ptr:CJournalBase", { chunk: 1 })],
    },
  ];
  const add = ({ className, properties, children = [] }: JournalEntry, parent: number): number => {
    const index = chunks.length;
    chunks.push({ className, parent, properties: [] });
    const pointers = children.map((child) => ({ chunk: add(child, index) }));
    chunks[index] = {
      className,
      parent,
      properties: [
        ...properties,
        ...(pointers.length === 0
          ? []
          : [prop("children", "array:2,0,ptr:CJournalContainerEntry", pointers)]),
      ],
    };
    return index;
  };
  add(root, 0);
  return writeResource({
    chunks,
    imports: imports.map((path) => ({ path, className: "CEntityTemplate", flags: 0 })),
  });
}

const base = (guid: string, tag: string, parent?: string): ReadonlyArray<FixtureProperty> => [
  prop("guid", "CGUID", guid),
  prop("baseName", "String", tag),
  prop("uniqueScriptIdentifier", "CName", tag),
  ...optionalProp("parentGuid", "CGUID", parent),
];

interface CreatureFixture {
  // The creature's GUID is `guidOf(n)`; its child entries take `n + 1` to `n + 15`.
  readonly n: number;
  readonly tag: string;
  readonly parent: string;
  readonly linkedParent?: string;
  readonly name: number;
  readonly image?: string;
  readonly template?: string;
  readonly weaknesses?: ReadonlyArray<string>;
  // [index, string ID]; stored in the order given, which need not be the index order.
  readonly descriptions: ReadonlyArray<readonly [number, number]>;
}

// The creature, its description group and the three groups every creature journal of the game holds.
const creature = (spec: CreatureFixture): Uint8Array => {
  const guid = guidOf(spec.n);
  const descriptionGroup = guidOf(spec.n + 1);
  const group = (className: string, index: number): JournalEntry => ({
    className,
    properties: [
      ...base(guidOf(spec.n + 1 + index), className, guid),
      prop("index", "Uint8", index),
    ],
  });
  return writeJournal(
    {
      className: "CJournalCreature",
      properties: [
        ...base(guid, spec.tag, spec.parent),
        ...optionalProp("linkedParentGuid", "CGUID", spec.linkedParent),
        prop("name", "LocalizedString", { stringId: spec.name }),
        ...optionalProp("image", "String", spec.image),
        ...optionalProp(
          "entityTemplate",
          "soft:CEntityTemplate",
          spec.template === undefined ? undefined : { import: 0 },
        ),
        ...optionalProp("itemsUsedAgainstCreature", "array:2,0,CName", spec.weaknesses),
      ],
      children: [
        {
          className: "CJournalCreatureDescriptionGroup",
          properties: base(descriptionGroup, "Descriptions", guid),
          children: spec.descriptions.map(([index, stringId], at) => ({
            className: "CJournalCreatureDescriptionEntry",
            properties: [
              ...base(paragraphGuid(spec.n, index), `${spec.tag} ${at}`, descriptionGroup),
              // 0 is the default, not stored.
              ...optionalProp("index", "Uint8", index === 0 ? undefined : index),
              prop("description", "LocalizedString", { stringId }),
            ],
          })),
        },
        group("CJournalCreatureHuntingClueGroup", 1),
        group("CJournalCreatureGameplayHintGroup", 2),
        group("CJournalCreatureVitalSpotGroup", 3),
      ],
    },
    spec.template === undefined ? [] : [spec.template],
  );
};

// The GUID of creature `n`'s paragraph at `index`.
export const paragraphGuid = (n: number, index: number): string => guidOf(n + 8 + index);

const family = (guid: string, tag: string, name: number): Uint8Array =>
  writeJournal({
    className: "CJournalCreatureGroup",
    properties: [...base(guid, tag), prop("name", "LocalizedString", { stringId: name })],
  });

// An add-on's link to a base family, as `ep2virt*.journal` stores it.
const virtualFamily = writeJournal({
  className: "CJournalCreatureVirtualGroup",
  properties: [
    ...base(VIRTUAL_FAMILY_GUID, "FixtureVirtBeasts"),
    prop("linkedObjectPath", "String", FAMILY_JOURNAL.replaceAll("/", "\\")),
  ],
});

interface MonsterTemplate {
  readonly entityClass?: string;
  readonly tags?: ReadonlyArray<string>;
  readonly level?: number;
  readonly displayName?: number;
  readonly abilities: ReadonlyArray<string>;
  // Abilities of a template it includes, compiled in and marked `wasIncluded`.
  readonly included?: ReadonlyArray<string>;
  readonly sfx?: string;
  // The loot tables of its one `CR4LootParam`.
  readonly loot?: ReadonlyArray<string>;
  // One `CAIProfile` each: its own group first, then an included template's.
  readonly attitudeGroups?: ReadonlyArray<string>;
  // `CMonsterParam.monsterCategory`: an index in `EMonsterCategory`, in the game's order.
  readonly monsterCategory?: number;
  // An AI tree's `CAINPCGroupTypeRedefinition`.
  readonly npcGroupType?: string;
  // `CBuffImmunityParam.immunityTo`: indexes in the fixture's `EEffectType`.
  readonly immunities?: ReadonlyArray<number>;
  // An AI tree with `CAIFlyingMonsterCombat`, or with only the flying spawn animation.
  readonly ai?: "flying" | "spawn-flying";
  // `CInventoryInitializerUniform.itemName` of each `CInventoryDefinitionEntry`.
  readonly inventory?: ReadonlyArray<string>;
  // The root's `includes`.
  readonly includes?: ReadonlyArray<string>;
  // A death AI tree naming `DEATH_TREE`, with the alias its parameters store, if any.
  readonly death?: { readonly spawnEntityOnDeathName?: string };
}

// A quest's script block; quests.ts has the general form but imports this file.
const questBlock = (
  fn: string,
  parameters: ReadonlyArray<readonly [string, string, FixtureValue]>,
): FixtureChunk => ({
  className: "CQuestScriptBlock",
  parent: 0,
  properties: [
    prop("functionName", "CName", fn),
    prop(
      "parameters",
      "array:2,0,QuestScriptParam",
      parameters.map(([name, type, value]) => ({
        struct: [
          prop("name", "CName", name),
          prop("value", "CVariant", { variant: { type, value } }),
        ],
      })),
    ),
  ],
});

const levelBlock = (fn: string, tag: string, name: string, level: number): FixtureChunk =>
  questBlock(fn, [
    ["npcTag", "CName", tag],
    [name, "Int32", level],
  ]);

// A template as the game cooks one: the entity object, then its parameters as children of chunk 0.
const monsterTemplate = (spec: MonsterTemplate): Uint8Array => {
  const includes = spec.includes ?? [];
  const chunks: Array<FixtureChunk> = [
    {
      className: "CEntityTemplate",
      properties: [
        ...(includes.length === 0
          ? []
          : [
              prop(
                "includes",
                "array:2,0,handle:CEntityTemplate",
                includes.map((_, at) => ({ import: at })),
              ),
            ]),
        prop("entityObject", "handle:CEntity", { chunk: 1 }),
      ],
    },
    {
      className: spec.entityClass ?? "CNewNPC",
      parent: 0,
      properties: [
        ...optionalProp("tags", "TagList", spec.tags),
        ...optionalProp(
          "displayName",
          "LocalizedString",
          spec.displayName === undefined ? undefined : { stringId: spec.displayName },
        ),
        ...optionalProp("level", "Uint32", spec.level),
      ],
    },
    {
      className: "CCharacterStatsParam",
      parent: 0,
      properties: [
        prop("name", "String", "abilities"),
        prop("abilities", "array:2,0,CName", spec.abilities),
      ],
    },
    ...(spec.included === undefined
      ? []
      : [
          {
            className: "CCharacterStatsParam",
            parent: 0,
            properties: [
              prop("wasIncluded", "Bool", true),
              prop("name", "String", "base_abilities"),
              prop("abilities", "array:2,0,CName", spec.included),
            ],
          },
        ]),
    ...(spec.loot === undefined
      ? []
      : [
          {
            className: "CR4LootParam",
            parent: 0,
            properties: paramProperties({ name: "monster", tables: spec.loot }),
          },
        ]),
    ...(spec.sfx === undefined
      ? []
      : [
          {
            className: "CAnimGlobalParam",
            parent: 0,
            properties: [prop("sfxTag", "CName", spec.sfx)],
          },
        ]),
    ...(spec.attitudeGroups ?? []).map((group, index) => ({
      className: "CAIProfile",
      parent: 0,
      properties: [
        ...(index === 0 ? [] : [prop("wasIncluded", "Bool", true)]),
        prop("attitudeGroup", "CName", group),
      ],
    })),
    ...(spec.monsterCategory === undefined
      ? []
      : [
          {
            className: "CMonsterParam",
            parent: 0,
            properties: [prop("monsterCategory", "Int32", spec.monsterCategory)],
          },
        ]),
    ...(spec.npcGroupType === undefined
      ? []
      : [
          {
            className: "CAINPCGroupTypeRedefinition",
            parent: 0,
            properties: [prop("npcGroupType", "ENPCGroupType", spec.npcGroupType)],
          },
        ]),
    ...traitChunks(spec),
  ];
  if (spec.death !== undefined) {
    const params = chunks.length + 1;
    chunks.push(
      {
        className: "CAIBruxaNpcDeath",
        parent: 0,
        properties: [
          prop("tree", "handle:CBehTree", { import: includes.length }),
          prop("params", "ptr:CAINpcBruxaDeathParams", { chunk: params }),
        ],
      },
      {
        className: "CAINpcBruxaDeathParams",
        parent: params - 1,
        properties: optionalProp(
          "spawnEntityOnDeathName",
          "CName",
          spec.death.spawnEntityOnDeathName,
        ),
      },
    );
  }
  return writeResource({
    chunks,
    imports: [
      ...includes.map((path) => ({ path, className: "CEntityTemplate", flags: 0 })),
      ...(spec.death === undefined ? [] : [{ path: DEATH_TREE, className: "CBehTree", flags: 0 }]),
    ],
  });
};

// As `death_bruxa_spawn.w2behtree`: a decorator whose task checks an ability, above one whose task
// spawns `resourceName` unless the parameter `spawnEntityOnDeathName` names something.
const deathSpawnTree = writeResource({
  chunks: [
    {
      className: "CBehTree",
      properties: [prop("rootNode", "ptr:IBehTreeNodeDefinition", { chunk: 1 })],
    },
    {
      className: "CBehTreeNodeScriptDecoratorDefinition",
      parent: 0,
      properties: [
        prop("child", "ptr:IBehTreeNodeDefinition", { chunk: 2 }),
        prop("taskOrigin", "ptr:IBehTreeTaskDefinition", { chunk: 3 }),
      ],
    },
    {
      className: "CBehTreeNodeScriptDecoratorDefinition",
      parent: 1,
      properties: [
        prop("child", "ptr:IBehTreeNodeDefinition", { chunk: 5 }),
        prop("taskOrigin", "ptr:IBehTreeTaskDefinition", { chunk: 4 }),
      ],
    },
    {
      className: "CBTTaskHasAbilityDef",
      parent: 1,
      properties: [prop("abilityName", "CName", "SpawnFixtureBat")],
    },
    {
      className: "CBTTaskBruxaSpawnDef",
      parent: 2,
      properties: [
        prop("resourceName", "CName", "fixture_bat"),
        prop("spawnEntityOnDeathName", "CBehTreeValCName", {
          struct: [
            prop("varName", "CName", "spawnEntityOnDeathName"),
            prop("value", "CName", "fixture_bat"),
          ],
        }),
      ],
    },
    { className: "CBehTreeNodeAtomicIdleDefinition", parent: 2, properties: [] },
  ],
});

// The parameters the traits read (docs/data-sources.md, Monster traits), after the ones above, so
// the chunk indexes the inventory names count from `start`.
const traitChunks = (spec: MonsterTemplate): ReadonlyArray<FixtureChunk> => {
  const start =
    3 +
    (spec.included === undefined ? 0 : 1) +
    (spec.loot === undefined ? 0 : 1) +
    (spec.sfx === undefined ? 0 : 1) +
    (spec.attitudeGroups?.length ?? 0) +
    (spec.monsterCategory === undefined ? 0 : 1) +
    (spec.npcGroupType === undefined ? 0 : 1);
  const chunks: Array<FixtureChunk> = [];
  if (spec.immunities !== undefined) {
    chunks.push({
      className: "CBuffImmunityParam",
      parent: 0,
      properties: [
        prop("name", "String", "buff_immunity"),
        prop("immunityTo", "array:2,0,Int32", spec.immunities),
      ],
    });
  }
  if (spec.ai !== undefined) {
    // The game cooks the AI tree's nodes as chunks without a parent.
    chunks.push({ className: "CAIMonsterSpawnFlying", properties: [] });
    if (spec.ai === "flying") chunks.push({ className: "CAIFlyingMonsterCombat", properties: [] });
  }
  if (spec.inventory !== undefined) {
    const definition = start + chunks.length;
    chunks.push({
      className: "CInventoryDefinition",
      parent: 0,
      properties: [
        prop(
          "entries",
          "array:2,0,ptr:CInventoryDefinitionEntry",
          spec.inventory.map((_, at) => ({ chunk: definition + 1 + at * 2 })),
        ),
      ],
    });
    spec.inventory.forEach((itemName, at) => {
      const entry = definition + 1 + at * 2;
      chunks.push(
        {
          className: "CInventoryDefinitionEntry",
          parent: definition,
          properties: [
            prop("category", "CName", "fixture"),
            prop("initializer", "ptr:CInventoryInitializerUniform", { chunk: entry + 1 }),
          ],
        },
        {
          className: "CInventoryInitializerUniform",
          parent: entry,
          properties: [prop("itemName", "CName", itemName)],
        },
      );
    });
  }
  return chunks;
};

// The attitude files: pairs either way round, and parent groups.
const attitudes = (lines: ReadonlyArray<string>): Uint8Array =>
  new TextEncoder().encode(
    [
      '\uFEFF<?xml version="1.0" encoding="UTF-8"?>',
      "<Attitudes>",
      ...lines,
      "</Attitudes>",
      "",
    ].join("\r\n"),
  );

// The resource lists' aliases, with the game's backslashes and tab padding.
const aliases = (entries: ReadonlyArray<readonly [string, string]>): Uint8Array =>
  new TextEncoder().encode(
    [
      '<?xml version="1.0" encoding="UTF-8"?>',
      "<resources>",
      '\t<res alias="gameplay\\fixture_sign" path="gameplay\\templates\\signs\\fixture_sign.w2ent"/>',
      "<!-- journal bestiary -->",
      ...entries.map(
        ([alias, path]) => `\t<res alias="${alias}" \t\t\tpath="${path.replaceAll("/", "\\")}"/>`,
      ),
      "</resources>",
      "",
    ].join("\r\n"),
  );

// The two functions of the game's `npc.ws`, in its layout: one `if … else` chain each, the add-on's
// first; an entry that only activates while another is inactive; and the tag that skips them all.
const NPC_SCRIPT = [
  "class CNewNPC extends CActor",
  "{",
  "\teditable var level : int;",
  "",
  "\tevent OnDeath( damageAction : W3DamageAction )",
  "\t{",
  "\t\tif ( !IsHuman() && !HasTag( 'NoBestiaryEntry' ) )",
  "\t\t{",
  "\t\t\tAddBestiaryKnowledge();",
  "\t\t}",
  "\t}",
  "",
  "\tfunction AddBestiaryKnowledge()",
  "\t{",
  "\t\tvar manager : CWitcherJournalManager;",
  "\t\tvar resource : CJournalResource;",
  "\t\tvar entryBase : CJournalBase;",
  "\t\t",
  "\t\tmanager = theGame.GetJournalManager();",
  "\t\t",
  "\t\tif ( AddBestiaryKnowledgeEP2() ) return;",
  "\t\t",
  "\t\tif ( HasAbility( 'NoJournalEntry' )) return; else",
  "\t\tif ( GetSfxTag() == 'sfx_fixture_wolf' && HasAbility('mon_fixture_hound') )\tactivateBaseBestiaryEntryWithAlias(\"BestiaryFixtureHound\", manager); else",
  "\t\tif ( GetSfxTag() == 'sfx_fixture_wolf' )\t\t\t\t\t\t\t\t\tactivateBaseBestiaryEntryWithAlias(\"BestiaryFixtureWolf\", manager); else",
  "\t\tif ( HasAbility('mon_fixture_wolf_old') )",
  "\t\t{",
  '\t\t\tresource = (CJournalResource)LoadResource( "BestiaryFixtureBat" );',
  "\t\t\tif ( resource )",
  "\t\t\t{",
  "\t\t\t\tentryBase = resource.GetEntry();",
  "\t\t\t\tif ( entryBase )",
  "\t\t\t\t{",
  "\t\t\t\t\tif ( manager.GetEntryStatus( entryBase ) == JS_Inactive )",
  "\t\t\t\t\t{",
  '\t\t\t\t\t\tactivateBaseBestiaryEntryWithAlias("BestiaryFixtureWolf", manager);',
  "\t\t\t\t\t}",
  "\t\t\t\t}",
  "\t\t\t}",
  "\t\t}",
  "\t}",
  "",
  "\tfunction AddBestiaryKnowledgeEP2() : bool",
  "\t{",
  "\t\tvar manager : CWitcherJournalManager;",
  "\t\tmanager = theGame.GetJournalManager();",
  "\t\t",
  "\t\tif ( HasTag('fixture_bat') || ( HasAbility('mon_fixture_bat') && !HasAbility('mon_fixture_tame') ) )\t{ activateBaseBestiaryEntryWithAlias(\"BestiaryFixtureBat\", manager); return true; }",
  "\t\t",
  "\t\treturn false;",
  "\t}",
  "}",
  "",
].join("\r\n");

// The abilities' `<level type="add">`; a sub-ability adds its own. The `abilities_plus` copy is ignored.
const abilities = (wolf: number): Uint8Array =>
  new TextEncoder().encode(
    [
      '<?xml version="1.0" encoding="UTF-8"?>',
      "<redxml>",
      "\t<definitions>",
      "\t\t<abilities>",
      `\t\t\t<ability name="mon_fixture_wolf"><level type="add" min="${wolf}" /><vitality type="base" min="900" />`,
      '\t\t\t\t<fire_resistance_perc type="add" min="-0.2" /><poison_resistance_perc type="add" min="0.15" />',
      "\t\t\t</ability>",
      // The pack's sub-ability adds poison resistance, so the two wolves differ.
      '\t\t\t<ability name="mon_fixture_wolf_big"><level type="add" min="1" /><mon_fixture_wolf_pack is_ability="true" /></ability>',
      '\t\t\t<ability name="mon_fixture_wolf_pack"><level type="add" min="1" /><poison_resistance_perc type="add" min="0.1" /></ability>',
      // The spirit wolf has essence, not vitality: the wolf entry mixes health types.
      `\t\t\t<ability name="mon_fixture_wolf_spirit"><level type="add" min="${wolf}" /><essence type="base" min="1200" /></ability>`,
      '\t\t\t<ability name="mon_fixture_bat"><level type="add" min="1" /><essence type="base" min="500" />',
      '\t\t\t\t<poison_resistance_perc type="add" min="1" /><bleeding_resistance_perc type="add" min="1.5" />',
      "\t\t\t</ability>",
      '\t\t\t<ability name="mon_fixture_regen"><vitalityRegen type="add" min="12" /></ability>',
      "\t\t</abilities>",
      "\t</definitions>",
      "</redxml>",
      "",
    ].join("\r\n"),
  );

// `AddLevelBonuses` adds one of these per level above 1 (npc.ws): a vitality NPC the first, an
// essence monster one of the others by group and armour. Invented values.
const LEVEL_BONUS_ABILITIES = new TextEncoder().encode(
  [
    '<?xml version="1.0" encoding="UTF-8"?>',
    "<redxml>",
    "\t<definitions>",
    "\t\t<abilities>",
    ...[
      ["NPCLevelBonus", "vitality", "0.01"],
      ["MonsterLevelBonus", "essence", "0.01"],
      ["MonsterLevelBonusGroup", "essence", "0.01"],
      ["MonsterLevelBonusArmored", "essence", "0.02"],
      ["MonsterLevelBonusGroupArmored", "essence", "0.02"],
    ].map(
      ([name, health, step]) =>
        `\t\t\t<ability name="${name}"><level type="add" min="1" /><${health} type="base" min="50" />` +
        ["force", "burning", "will", "shock"]
          .map((type) => `<${type}_resistance_perc type="add" min="${step}" />`)
          .join("") +
        "</ability>",
    ),
    "\t\t</abilities>",
    "\t</definitions>",
    "</redxml>",
    "",
  ].join("\r\n"),
);

// The trophies, mutagens and oils the traits name, and a claw the body never gives (`NoDrop`).
// An oil's `vs<Category>_attack_power` names the category it is for; level 1 is the base oil.
const MONSTER_ITEMS = new TextEncoder().encode(
  [
    '<?xml version="1.0" encoding="UTF-8"?>',
    "<redxml>",
    "\t<definitions>",
    "\t\t<abilities>",
    '\t\t\t<ability name="FixtureBeastOil_1"><tags>OilBonus</tags><level type="add" min="1" /><vsBeast_attack_power type="mult" min="0.1" /></ability>',
    '\t\t\t<ability name="FixtureBeastOil_2"><tags>OilBonus</tags><level type="add" min="2" /><vsBeast_attack_power type="mult" min="0.25" /></ability>',
    '\t\t\t<ability name="FixtureVampireOil_1"><tags>OilBonus</tags><level type="add" min="1" /><vsVampire_attack_power type="mult" min="0.1" /></ability>',
    "\t\t</abilities>",
    "\t\t<items>",
    // Listed out of level order.
    '\t\t<item name="Fixture Beast Oil 2" category="oil" localisation_key_name="item_name_fixture_beast_oil_2"><tags>SilverOil, SteelOil</tags><base_abilities><a>FixtureBeastOil_2</a></base_abilities></item>',
    '\t\t<item name="Fixture Beast Oil 1" category="oil" localisation_key_name="item_name_fixture_beast_oil_1"><tags>SilverOil, SteelOil</tags><base_abilities><a>FixtureBeastOil_1</a></base_abilities></item>',
    '\t\t<item name="Fixture Vampire Oil 1" category="oil" localisation_key_name="item_name_fixture_vampire_oil_1"><tags>SilverOil, SteelOil</tags><base_abilities><a>FixtureVampireOil_1</a></base_abilities></item>',
    '\t\t<item name="Fixture Wolf trophy" category="trophy" localisation_key_name="item_name_fixture_wolf_trophy"><tags>Quest,Trophy</tags></item>',
    '\t\t<item name="Fixture Bat mutagen" category="alchemy_ingredient" localisation_key_name="item_name_fixture_bat_mutagen"><tags>MutagenIngredient</tags></item>',
    '\t\t<item name="fixture_wolf_claws" category="monster_weapon"><tags>NoDrop</tags></item>',
    "\t\t</items>",
    "\t</definitions>",
    "</redxml>",
    "",
  ].join("\r\n"),
);

// The effect enum, shorter than the game's and in another order: the stored immunities are indexes
// in it. `WellFed` and `ShrineAard` are the player's own buffs, which a monster's list drops.
export const EFFECT_INDEX = {
  AutoVitalityRegen: 1,
  AutoEssenceRegen: 2,
  Knockdown: 3,
  WellFed: 4,
  Burning: 5,
  Poison: 6,
  Bleeding: 7,
  ShrineAard: 8,
  AxiiGuardMe: 9,
  Frozen: 10,
} as const;
const EFFECT_SCRIPT = [
  "enum EEffectType",
  "{",
  "\tEET_Undefined,",
  "\t",
  "\tEET_AutoVitalityRegen,",
  "\tEET_AutoEssenceRegen,",
  "\t// Critical states.",
  "\tEET_Knockdown,",
  "\tEET_WellFed,",
  "\tEET_Burning,",
  "\tEET_Poison,",
  "\tEET_Bleeding,",
  "\tEET_ShrineAard,",
  "\tEET_AxiiGuardMe,",
  "\tEET_Frozen,",
  "}",
  "",
].join("\r\n");

// `EMonsterCategory` in the game's order, which `MC_ANIMAL` in bestiary-rule.ts counts on; the
// switch names the oils' attack power of three categories only.
const CATEGORIES = [
  "NotSet",
  "Relic",
  "Necrophage",
  "Cursed",
  "Beast",
  "Insectoid",
  "Vampire",
  "Specter",
  "Draconide",
  "Hybrid",
  "Troll",
  "Human",
  "Unused",
  "Magicals",
  "Animal",
] as const;
export const CATEGORY_INDEX = {
  Beast: CATEGORIES.indexOf("Beast"),
  Vampire: CATEGORIES.indexOf("Vampire"),
  Specter: CATEGORIES.indexOf("Specter"),
  Human: CATEGORIES.indexOf("Human"),
};
const TYPES_SCRIPT = [
  "enum EMonsterCategory",
  "{",
  ...CATEGORIES.map((name, at) => `\tMC_${name}${at === CATEGORIES.length - 1 ? "" : ","}`),
  "}",
  "",
  "function MonsterCategoryToAttackPowerBonus(type : EMonsterCategory) : name",
  "{",
  "\tswitch(type)",
  "\t{",
  "\t\tcase MC_Beast :\t\t\treturn 'vsBeast_attack_power';",
  "\t\tcase MC_Vampire :\t\treturn 'vsVampire_attack_power';",
  "\t\tcase MC_Specter :\t\treturn 'vsSpecter_attack_power';",
  "\t\t",
  "\t\tdefault :\t\t\t\treturn '';",
  "\t}",
  "}",
  "",
].join("\r\n");

// The icons are DXT5 like the game's (channels 0 or 255 for the writer); the pictures raw RGBA. Each
// draws an inner square in a second colour, so it is not blank. The hound has no picture and a
// flat black icon like Pixies' (docs/data-sources.md, Bestiary, Art); the bat's icon is only in its
// add-on's folder.
const art = (
  path: string,
  size: number,
  format: number,
  colour: readonly [number, number, number, number],
  inner: readonly [number, number, number, number] | undefined,
): TextureFixture => ({
  path,
  width: size,
  height: size,
  format,
  rgba: drawRects(
    size,
    size,
    [0, 0, 0, 0],
    [
      { rect: [4, 4, size - 8, size - 8], colour },
      ...(inner === undefined
        ? []
        : [{ rect: [16, 16, size - 32, size - 32] as const, colour: inner }]),
    ],
  ),
});

const WHITE = [255, 255, 255, 255] as const;
const BLACK = [0, 0, 0, 255] as const;

export const BESTIARY_TEXTURES: ReadonlyArray<TextureFixture> = [
  art(`${ICON_FOLDER}bestiary_fixture_wolf.png`, 64, TEXTURE_FORMAT_DXT5, WHITE, BLACK),
  art(
    `${PICTURE_FOLDER}bestiary_fixture_wolf.png`,
    48,
    TEXTURE_FORMAT_RGBA,
    [96, 96, 96, 255],
    WHITE,
  ),
  art(`${ICON_FOLDER}bestiary_fixture_hound.png`, 64, TEXTURE_FORMAT_DXT5, BLACK, undefined),
  art(
    `dlc/bob/data/${ICON_FOLDER}bestiary_fixture_bat.png`,
    64,
    TEXTURE_FORMAT_DXT5,
    [255, 0, 255, 255],
    WHITE,
  ),
  art(
    `dlc/bob/data/${PICTURE_FOLDER}bestiary_fixture_bat.png`,
    48,
    TEXTURE_FORMAT_RGBA,
    [32, 0, 96, 255],
    WHITE,
  ),
];

const resource = (path: string, bytes: Uint8Array) => ({
  bundle: BUNDLE,
  path,
  compression: 1 as const,
  bytes,
});

export const bestiaryPart: FixturePart = {
  resources: [
    resource(FAMILY_JOURNAL, family(FAMILY_GUID, "FixtureBeasts", 9001100)),
    resource(
      `${BESTIARY}/fixtureempty.journal`,
      family(EMPTY_FAMILY_GUID, "FixtureEmpty", 9001105),
    ),
    resource(`${BOB_BESTIARY}/fixturevirtbeasts.journal`, virtualFamily),
    resource(
      WOLF_JOURNAL,
      creature({
        n: WOLF_N,
        tag: "FixtureWolf",
        parent: FAMILY_GUID,
        name: 9001101,
        image: "bestiary_fixture_wolf.png",
        weaknesses: ["Fixture Bolt", "Igni"],
        // Stored out of index order.
        descriptions: [
          [1, 9001111],
          [0, 9001110],
        ],
      }),
    ),
    resource(
      HOUND_JOURNAL,
      creature({
        n: HOUND_N,
        tag: "FixtureHound",
        parent: FAMILY_GUID,
        name: 9001102,
        image: "bestiary_fixture_hound.png",
        template: HOUND_CONTRACT,
        weaknesses: ["Aard"],
        descriptions: [[0, 9001112]],
      }),
    ),
    resource(
      BAT_JOURNAL,
      creature({
        n: BAT_N,
        tag: "FixtureBat",
        parent: VIRTUAL_FAMILY_GUID,
        linkedParent: FAMILY_GUID,
        name: 9001103,
        image: "bestiary_fixture_bat.png",
        descriptions: [[0, 9001113]],
      }),
    ),
    // A creature whose parent no journal holds: no family, left out.
    resource(
      `${BESTIARY}/fixture_orphan.journal`,
      creature({
        n: ORPHAN_N,
        tag: "FixtureOrphan",
        parent: MISSING_PARENT_GUID,
        name: 9001104,
        descriptions: [[0, 9001114]],
      }),
    ),
    // A cut creature: its name is a string no table holds, as `bigbadwolf.journal`'s.
    resource(
      `${BESTIARY}/fixture_cut.journal`,
      creature({
        n: CUT_N,
        tag: "FixtureCut",
        parent: FAMILY_GUID,
        name: 9001199,
        descriptions: [[0, 9001114]],
      }),
    ),
    resource(
      "gameplay/globals/resources/gameplay.xml",
      aliases([
        ["BestiaryFixtureWolf", WOLF_JOURNAL],
        ["BestiaryFixtureHound", HOUND_JOURNAL],
      ]),
    ),
    resource(
      "dlc/bob/data/gameplay/globals/resources/gameplay.xml",
      aliases([
        ["BestiaryFixtureBat", BAT_JOURNAL],
        ["fixture_bat", BAT],
        ["fixture_hound", HOUND_CONTRACT],
      ]),
    ),
    resource(DEATH_TREE, deathSpawnTree),
    // Killed, each spawns the bat, or the hound its parameters name; without the ability, nothing.
    resource(
      CLOAKED_BAT,
      monsterTemplate({
        tags: ["fixture_cloaked"],
        abilities: ["SpawnFixtureBat", "Commoner"],
        monsterCategory: CATEGORY_INDEX.Human,
        death: {},
      }),
    ),
    resource(
      CLOAKED_HOUND,
      monsterTemplate({
        abilities: ["SpawnFixtureBat", "Commoner"],
        monsterCategory: CATEGORY_INDEX.Human,
        death: { spawnEntityOnDeathName: "fixture_hound" },
      }),
    ),
    resource(
      CLOAKED_UNGATED,
      monsterTemplate({
        abilities: ["Commoner"],
        monsterCategory: CATEGORY_INDEX.Human,
        death: { spawnEntityOnDeathName: "fixture_hound" },
      }),
    ),
    // Built on the hound entry's own template, with no rule of its own.
    resource(
      QUEST_HOUND,
      monsterTemplate({
        level: 8,
        abilities: ["fixture_quest_abl"],
        includes: [HOUND_CONTRACT],
      }),
    ),
    // Built on a template the rule joins but no entry names: no link.
    resource(
      QUEST_WOLF,
      monsterTemplate({ level: 8, abilities: ["fixture_quest_abl"], includes: [WOLF_LVL1] }),
    ),
    resource(
      QUEST_HOUND_SILENT,
      monsterTemplate({
        level: 8,
        abilities: ["NoJournalEntry"],
        includes: [HOUND_CONTRACT],
      }),
    ),
    resource("gameplay/abilities/fixture_monsters.xml", abilities(1)),
    resource("gameplay/abilities_plus/fixture_monsters.xml", abilities(5)),
    resource("gameplay/abilities/fixture_level_bonus.xml", LEVEL_BONUS_ABILITIES),
    resource("gameplay/items/def_item_fixture_monsters.xml", MONSTER_ITEMS),
    resource(
      WOLF_LVL1,
      monsterTemplate({
        tags: ["monster_fixture_wolf"],
        level: 5,
        displayName: 9001120,
        abilities: ["mon_fixture_wolf"],
        sfx: "sfx_fixture_wolf",
        loot: ["_monster__Fixture_wolf"],
        immunities: [EFFECT_INDEX.Knockdown, EFFECT_INDEX.WellFed, EFFECT_INDEX.Burning],
        monsterCategory: CATEGORY_INDEX.Beast,
        inventory: ["Fixture Wolf trophy", "fixture_wolf_claws"],
      }),
    ),
    resource(
      WOLF_LVL2,
      monsterTemplate({
        tags: ["monster_fixture_wolf"],
        level: 7,
        displayName: 9001120,
        abilities: ["mon_fixture_wolf_big"],
        included: ["mon_fixture_wolf"],
        sfx: "sfx_fixture_wolf",
        immunities: [EFFECT_INDEX.Knockdown, EFFECT_INDEX.ShrineAard],
        monsterCategory: CATEGORY_INDEX.Beast,
        ai: "spawn-flying",
        inventory: ["Fixture Wolf trophy"],
      }),
    ),
    // The rule names the wolf; the hound entry names this template itself, and wins.
    resource(
      HOUND_CONTRACT,
      monsterTemplate({
        level: 12,
        abilities: ["mon_fixture_wolf", "mon_fixture_regen"],
        sfx: "sfx_fixture_wolf",
        loot: ["_monster__Fixture_wolf", "_monster_add__Fixture_trophies"],
        monsterCategory: CATEGORY_INDEX.Beast,
      }),
    ),
    resource(
      BAT,
      monsterTemplate({
        tags: ["fixture_bat"],
        level: 30,
        abilities: ["mon_fixture_bat"],
        immunities: [EFFECT_INDEX.Poison, EFFECT_INDEX.Bleeding, EFFECT_INDEX.AxiiGuardMe],
        monsterCategory: CATEGORY_INDEX.Vampire,
        ai: "flying",
        inventory: ["Fixture Bat mutagen"],
      }),
    ),
    resource(
      GHOST,
      monsterTemplate({
        abilities: ["NoJournalEntry", "mon_fixture_wolf"],
        sfx: "sfx_fixture_wolf",
      }),
    ),
    resource(
      BANDIT,
      monsterTemplate({ level: 3, displayName: 9001121, abilities: ["fixture_bandit_abl"] }),
    ),
    resource(
      SPIRIT_WOLF,
      monsterTemplate({
        tags: ["fixture_wolf_spirit"],
        level: 5,
        abilities: ["mon_fixture_wolf_spirit"],
        sfx: "sfx_fixture_wolf",
      }),
    ),
    resource(
      ALPHA_WOLF,
      monsterTemplate({
        tags: ["fixture_wolf_alpha"],
        level: 3,
        abilities: ["mon_fixture_wolf"],
        sfx: "sfx_fixture_wolf",
      }),
    ),
    // Friendly toward the player through its parent group; the included `monsters` group is not its own.
    resource(
      TAME_WOLF,
      monsterTemplate({
        level: 5,
        abilities: ["mon_fixture_wolf"],
        sfx: "sfx_fixture_wolf",
        attitudeGroups: ["fixture_tame_wolves", "monsters"],
      }),
    ),
    // The add-on's file turns its group from hostile to neutral.
    resource(
      LOST_WOLF,
      monsterTemplate({
        level: 5,
        abilities: ["mon_fixture_wolf"],
        sfx: "sfx_fixture_wolf",
        attitudeGroups: ["fixture_lost_wolves"],
      }),
    ),
    resource(
      DOG,
      monsterTemplate({
        level: 5,
        abilities: ["mon_fixture_wolf"],
        sfx: "sfx_fixture_wolf",
        attitudeGroups: ["fixture_wild_wolves"],
        monsterCategory: 14,
      }),
    ),
    // Neutral until its quest moves it into a group hostile to the player's parent group.
    resource(
      CONTRACT_WOLF,
      monsterTemplate({
        level: 6,
        abilities: ["mon_fixture_wolf"],
        sfx: "sfx_fixture_wolf",
        attitudeGroups: ["fixture_contract_wolves"],
      }),
    ),
    // Level 2 and no ability level: a guard still gets the bonus.
    resource(
      GUARD_WOLF,
      monsterTemplate({
        level: 2,
        abilities: [],
        sfx: "sfx_fixture_wolf",
        npcGroupType: "ENGT_Guard",
      }),
    ),
    resource(
      "gameplay/globals/attitudes.xml",
      attitudes([
        '    <Attitude GroupName1="player" GroupName2="fixture_pets" AttitudeValue="Friendly" />',
        '    <Attitude GroupName1="fixture_lost_wolves" GroupName2="player" AttitudeValue="Hostile" />',
        '    <Attitude GroupName1="fixture_wild_wolves" GroupName2="player" AttitudeValue="Hostile" />',
        '    <Attitude GroupName1="monsters" GroupName2="fixture_pets" AttitudeValue="Hostile" />',
        '    <Attitude GroupName1="fixture_contract_wolves" GroupName2="player" AttitudeValue="Neutral" />',
        '    <Attitude GroupName1="fixture_monsters" GroupName2="humans" AttitudeValue="Hostile" />',
        '    <ParentGroup Group="fixture_tame_wolves" Parent="fixture_pets" />',
        '    <ParentGroup Group="player" Parent="humans" />',
        '    <ParentGroup Group="fixture_den_wolves" Parent="fixture_monsters" />',
      ]),
    ),
    resource(
      "dlc/bob/data/gameplay/globals/attitudes.xml",
      attitudes([
        '    <Attitude GroupName1="fixture_lost_wolves" GroupName2="player" AttitudeValue="Neutral" />',
      ]),
    ),
    resource(
      ATTITUDE_PHASE,
      writeResource({
        chunks: [
          { className: "CQuestPhase", properties: [] },
          questBlock("AssignNPCGroupAttitudeQuest", [
            ["npcTag", "CName", "fixture_contract_wolf"],
            ["attGroup", "CName", "fixture_den_wolves"],
          ]),
          questBlock("SetGroupAttitudeQuest", [
            ["srcGroup", "CName", "player"],
            ["dstGroup", "CName", "fixture_raiders"],
            ["attitude", "EAIAttitude", "AIA_Hostile"],
          ]),
          questBlock("SetGroupAttitudeQuest", [
            ["srcGroup", "CName", "fixture_pets"],
            ["dstGroup", "CName", "fixture_raiders"],
            ["attitude", "EAIAttitude", "AIA_Hostile"],
          ]),
          // Resetting a temporary group moves the NPC nowhere.
          questBlock("AssignNPCTemporaryGroupAttitudeQuest", [
            ["npcTag", "CName", "fixture_calm_wolf"],
            ["attGroup", "CName", "fixture_monsters"],
            ["priority", "EAttitudeGroupPriority", "AGP_Default"],
            ["value", "Bool", false],
          ]),
          questBlock("SetAttitudeTowardsNPC", [
            ["npcTag", "CName", "fixture_angry_wolf"],
            ["targetTag", "CName", "PLAYER"],
            ["attitude", "EAIAttitude", "AIA_Hostile"],
          ]),
        ],
      }),
    ),
    resource(
      LEVEL_PHASE,
      writeResource({
        chunks: [
          { className: "CQuestPhase", properties: [] },
          levelBlock("UpscaleNPCLevel", "fixture_wolf_spirit", "levelFromPlayer", 2),
          levelBlock("SetNPCLevel", "fixture_wolf_alpha", "level", 20),
          // Two levels for one tag: the story picks one when it runs.
          levelBlock("SetNPCLevel", "fixture_wolf_feral", "level", 10),
          levelBlock("SetNPCLevel", "fixture_wolf_feral", "level", 15),
        ],
      }),
    ),
  ],
  textures: BESTIARY_TEXTURES,
  strings: [
    { id: 9001100, text: "Fixture Beasts" },
    { id: 9001105, text: "Fixture Empty Family" },
    { id: 9001101, text: "Fixture Wolf" },
    { id: 9001102, text: "Fixture Hound" },
    { id: 9001103, text: "Fixture Bat" },
    { id: 9001104, text: "Fixture Orphan" },
    { id: 9001110, text: "The fixture wolf hunts in packs." },
    { id: 9001111, text: "Later in the story, more about the fixture wolf." },
    { id: 9001112, text: "A hound a contract asks for." },
    { id: 9001113, text: "A bat of the add-on." },
    { id: 9001114, text: "A creature no family lists." },
    { id: 9001120, text: "Wolf" },
    { id: 9001121, text: "Bandit" },
    { id: 9001140, text: "Fixture Beast Oil", key: "item_name_fixture_beast_oil_1" },
    { id: 9001141, text: "Enhanced Fixture Beast Oil", key: "item_name_fixture_beast_oil_2" },
    { id: 9001142, text: "Fixture Vampire Oil", key: "item_name_fixture_vampire_oil_1" },
    { id: 9001143, text: "Fixture wolf trophy", key: "item_name_fixture_wolf_trophy" },
    { id: 9001144, text: "Fixture bat mutagen", key: "item_name_fixture_bat_mutagen" },
    // The menu labels a sign by the key of its name, which the table stores in lower case.
    { id: 9001130, text: "Igni", key: "igni" },
    { id: 9001131, text: "Aard", key: "aard" },
    { id: 9001132, text: "Knock-down", key: "effect_knockdown" },
    { id: 9001133, text: "Essence", key: "attribute_name_essence" },
  ],
  scripts: [
    { path: "game/npc/npc.ws", text: NPC_SCRIPT },
    { path: "game/gameplay/effects/effectTypes.ws", text: EFFECT_SCRIPT },
    { path: "game/types.ws", text: TYPES_SCRIPT },
  ],
};
