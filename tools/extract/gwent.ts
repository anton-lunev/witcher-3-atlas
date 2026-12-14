import { posix } from "node:path";
import { Order, Schema } from "effect";
import {
  type Feature,
  FeatureId,
  type GraphBlockRef,
  type GwentArtFile,
  type GwentCard,
  type GwentAbilityIcon,
  type GwentBadge,
  GwentCardId,
  type GwentCardFace,
  type GwentCardSource,
  type GwentCardType,
  type GwentDeck,
  GwentDeckId,
  type GwentDifficulty,
  type GwentFaction,
  GwentFile,
  type GwentGame,
  type GwentLabels,
  type GwentPlayer,
  GwentPlayerId,
  type GwentRowIcon,
  type Merchant,
  type MerchantId,
  type SourceFile,
  type WorldPosition,
} from "../../src/data/schema.ts";
import { contentHash, writeHashed } from "../hash.ts";
import { mentions } from "./bytes.ts";
import { type Cr2wChunk, type Resource, findResource, parseResource } from "./cr2w.ts";
import { type Game, cachedByPath, readGameText } from "./game.ts";
import { decodeItemId, decodeLootTable, decodeQuestId, encodeTag, questReferences } from "./ids.ts";
import { stableJson } from "./json.ts";
import type { ItemDraft, LootIndex } from "./loot.ts";
import {
  type MerchantSources,
  type MerchantStageInput,
  type MerchantTemplate,
  readCommunityMerchants,
  resolveMerchants,
} from "./merchants.ts";
import { PHASE_BLOCK, SCRIPT_BLOCK, questFiles } from "./quest-graph.ts";
import { ownQuestAttribution } from "./quest-starts.ts";
import type { RegionSource } from "./regions.ts";
import type { ExtractContext } from "./run.ts";
import { spawnTreesFor } from "./spawn-tree.ts";
import { type StoredFields, chunkFields, isRecord } from "./stored-fields.ts";
import { type XmlElement, parseXml } from "./xml.ts";

/** The pin type of a Gwent player's feature, drawn with the dialogue's Gwent icon (docs/ui.md, 7.4). */
export const GWENT_PLAYER = "GwentPlayer";
const GWENT_PLAYER_KIND = "gwent-player";
/** The definition files: cards, leader cards and decks (`gwintManager.ws` loads them by name). */
const GWENT_FILES = /^(?:dlc\/[^/]+\/data\/)?gameplay\/items\/def_gwint_[^/]+\.xml$/;
/** The almanac's table of where each copy of a card comes from (`inventoryComponent.ws`, `FindCardSources`). */
const CARD_SOURCES_FILE = "gameplay/globals/card_sources.csv";
/** The item a card without an `item` attribute is given as (`def_item_gwint.xml` names them so). */
const CARD_ITEM_PREFIX = "gwint_card_";

const FACTIONS: ReadonlyMap<string, GwentFaction> = new Map([
  ["F_NEUTRAL", "Neutral"],
  ["F_NORTHERN_KINGDOM", "NorthernRealms"],
  ["F_NILFGAARD", "Nilfgaard"],
  ["F_SCOIATAEL", "Scoiatael"],
  ["F_NO_MANS_LAND", "Monsters"],
  ["F_SKELLIGE", "Skellige"],
]);

/** The string keys of the factions' names (`gwintCardDefinitions.ws`). */
const FACTION_KEYS: ReadonlyMap<GwentFaction, string> = new Map([
  ["Neutral", "gwint_faction_name_neutral"],
  ["NorthernRealms", "gwint_faction_name_northern_kingdom"],
  ["Nilfgaard", "gwint_faction_name_nilfgaard"],
  ["Scoiatael", "gwint_faction_name_scoiatael"],
  ["Monsters", "gwint_faction_name_no_mans_land"],
  ["Skellige", "gwint_faction_name_skellige"],
]);

// `eGwintFaction`; Neutral is the menu's "no forced faction" (`deckBuilderMenu.ws`).
const FORCED_FACTIONS: ReadonlyMap<string, GwentFaction> = new Map([
  ["GwintFaction_NothernKingdom", "NorthernRealms"],
  ["GwintFaction_Nilfgaard", "Nilfgaard"],
  ["GwintFaction_Scoiatael", "Scoiatael"],
  ["GwintFaction_NoMansLand", "Monsters"],
  ["GwintFaction_Skellige", "Skellige"],
]);

const TYPES: ReadonlyMap<string, GwentCardType> = new Map([
  ["TYPE_CREATURE", "Creature"],
  ["TYPE_HERO", "Hero"],
  ["TYPE_MELEE", "Melee"],
  ["TYPE_RANGED", "Ranged"],
  ["TYPE_SIEGE", "Siege"],
  ["TYPE_SPY", "Spy"],
  ["TYPE_WEATHER", "Weather"],
  ["TYPE_ROW_MODIFIER", "RowModifier"],
  ["TYPE_GLOBAL_EFFECT", "GlobalEffect"],
  ["TYPE_SPELL", "Spell"],
  ["TYPE_FRIENDLY_EFFECT", "FriendlyEffect"],
  ["TYPE_KING", "Leader"],
]);

const DIFFICULTIES: ReadonlyMap<string, GwentDifficulty> = new Map([
  ["EGDM_Easy", "Easy"],
  ["EGDM_Medium", "Medium"],
  ["EGDM_Hard", "Hard"],
]);

/** Script blocks that give the player items, and the one that gives a card from a merchant's list. */
const ITEM_FUNCTIONS: ReadonlySet<string> = new Set([
  "AddItemQuest",
  "AddItemQuestExt",
  "GiveSpecificGwentCardViaMerchantQuest",
]);
const RANDOM_CARD_FUNCTION = "GiveMerchantRandomGwintCardToPlayerQuest";

const GAME_CLASS = "CGwintMinigame";
const GAME_BLOCK = "CQuestGraphMinigameBlock";
const PHASE_OUTPUT = "CQuestPhaseOutputBlock";
const ACTOR_CLASS = "CStorySceneActor";
const LINE_CLASS = "CStorySceneLine";
// Geralt, under either template, and props: the scene's actors who never deal a game.
const GERALT_TEMPLATES: ReadonlySet<string> = new Set(["player.w2ent", "geralt_player.w2ent"]);
const GERALT_VOICETAG = "GERALT";
const ITEM_TEMPLATE = /^(?:dlc\/[^/]+\/data\/)?items\//;
const PLAYER_TAG = "PLAYER";
// The quest blocks that play a scene, and their scene fields.
const SCENE_FIELDS: ReadonlyArray<string> = ["scene", "targetScene"];
const WIN_SOCKET = /success|won/i;
// How far a search walks the graph from a game: past this the blocks belong to other moments.
const MAX_STEPS = 8;

const decodeCardId = Schema.decodeSync(GwentCardId);
const decodeDeckId = Schema.decodeSync(GwentDeckId);
const decodePlayerId = Schema.decodeSync(GwentPlayerId);
const decodeFeatureId = Schema.decodeSync(FeatureId);
const encodeGwent = Schema.encodeSync(GwentFile);
const decodeGwent = Schema.decodeSync(GwentFile);

/** One `<card>` definition. */
interface CardDraft {
  readonly name: string;
  readonly index: number;
  readonly title: string | undefined;
  /** The `item` attribute, or `gwint_card_<name>` when it is empty or absent. */
  readonly item: string;
  readonly faction: GwentFaction;
  readonly power: number;
  readonly types: ReadonlyArray<GwentCardType>;
  /** An index in `GwentCatalogue.files`. */
  readonly file: number;
  /** `picture`, the face art under `CARD_PICTURE_FOLDER` without the extension. */
  readonly picture?: string;
  /** `description`, the key of the card's quote. */
  readonly description?: string;
  /** The `effect_flags`, in file order, without `EFFECT_NONE`. */
  readonly effects?: ReadonlyArray<string>;
}

/** The folder of the cards' face art (`CardTemplate.imageLoc`, deck_builder.swf). */
export const CARD_PICTURE_FOLDER = "gameplay/gui_new/icons/gwint/";

// A leader's ability by its first effect (`CardTemplate.tooltipString`, deck_builder.swf).
const LEADER_ABILITIES: ReadonlyMap<string, string> = new Map([
  ["CP_CLEAR_WEATHER", "ldr_clear_weather"],
  ["CP_PICK_FOG_CARD", "ldr_pick_fog"],
  ["CP_SIEGE_HORN", "ldr_siege_horn"],
  ["CP_SIEGE_SCORCH", "ldr_siege_scorch"],
  ["CP_PICK_FROST_CARD", "ldr_pick_frost"],
  ["CP_RANGE_HORN", "ldr_range_horn"],
  ["CP_11TH_CARD", "ldr_eleventh_card"],
  ["CP_MELEE_SCORCH", "ldr_melee_scorch"],
  ["CP_PICK_RAIN_CARD", "ldr_pick_rain"],
  ["CP_VIEW_3_ENEMY_CARDS", "ldr_view_enemy"],
  ["CP_RESURECT_FROM_ENEMY", "ldr_resurect_enemy"],
  ["CP_COUNTER_KING_ABLILITY", "ldr_counter_king"],
  ["CP_BIN2_PICK1", "ldr_bin_pick"],
  ["CP_PICK_WEATHER_CARD", "ldr_pick_weather"],
  ["CP_RESURECT_CARD", "ldr_resurect"],
  ["CP_MELEE_HORN", "ldr_melee_horn"],
  ["EFFECT_AGILE_REPOSITION", "ldr_agile_reposition"],
  ["EFFECT_RANDOM_RESSURECT", "ldr_random_ressurect"],
  ["EFFECT_DOUBLE_SPY", "ldr_double_spy"],
  ["EFFECT_RANGED_SCORCH", "ldr_ranged_scorch"],
  ["EFFECT_WEATHER_RESISTANT", "ldr_weather_resistant"],
  ["EFFECT_GRAVEYARD_SHUFFLE", "ldr_graveyard_shuffle"],
]);
// A unit's ability by its first matching effect, in the order `tooltipString` tests them.
const UNIT_ABILITIES: ReadonlyArray<readonly [string, string]> = [
  ["EFFECT_SUICIDE_SUMMON", "gwint_card_tooltip_suicide_summon"],
  ["EFFECT_NURSE", "gwint_card_tooltip_nurse"],
  ["EFFECT_DRAW_X2", "gwint_card_tooltip_spy"],
  ["EFFECT_SAME_TYPE_MORALE", "gwint_card_tooltip_same_type_morale"],
  ["EFFECT_IMPROVE_NEIGHBOURS", "gwint_card_tooltip_improve_neightbours"],
  ["EFFECT_HORN", "gwint_card_tooltip_horn"],
  ["CP_MELEE_SCORCH", "gwint_card_villen_melee_scorch"],
  ["EFFECT_RANGED_SCORCH", "gwint_card_ranged_scorch"],
  ["CP_SIEGE_SCORCH", "gwint_card_siege_scorch"],
  ["EFFECT_SCORCH", "gwint_card_tooltip_scorch"],
  ["EFFECT_MUSHROOM", "gwint_card_tooltip_mushroom"],
  ["EFFECT_MORPH", "gwint_card_tooltip_morph"],
];
const SUMMON_ABILITIES: ReadonlyMap<number, string> = new Map([
  [502, "gwint_card_tooltip_summon_sm"],
  [26, "gwint_card_tooltip_summon_roach"],
  [27, "gwint_card_tooltip_summon_roach"],
]);

/**
 * The string key of the ability the game's card view names for `card`, by `CardTemplate.tooltipString`
 * of deck_builder.swf; a leader by its first effect. Its title is the key with `_title`.
 */
export function abilityKey(
  card: Pick<CardDraft, "index" | "types" | "effects">,
): string | undefined {
  const effects = card.effects ?? [];
  const has = (effect: string): boolean => effects.includes(effect);
  const is = (type: GwentCardType): boolean => card.types.includes(type);
  const tooltip = (name: string): string => `gwint_card_tooltip_${name}`;
  if (is("RowModifier")) return tooltip(has("EFFECT_MUSHROOM") ? "mushroom" : "horn");
  if (is("Weather")) {
    if (has("EFFECT_CLEAR_SKY") || has("CP_CLEAR_WEATHER")) return tooltip("clearsky");
    if (has("EFFECT_MELEE")) return tooltip("frost");
    if (has("EFFECT_RANGED")) return tooltip(has("EFFECT_SIEGE") ? "skel_rain" : "fog");
    return has("EFFECT_SIEGE") ? tooltip("rain") : undefined;
  }
  if (is("Spell")) return has("EFFECT_UNSUMMON_DUMMY") ? tooltip("dummy") : undefined;
  if (is("GlobalEffect")) return has("EFFECT_SCORCH") ? tooltip("scorch") : undefined;
  if (is("Creature")) {
    if (has("EFFECT_SUMMON_CLONES")) {
      return SUMMON_ABILITIES.get(card.index) ?? tooltip("summon_clones");
    }
    const unit = UNIT_ABILITIES.find(([effect]) => has(effect));
    if (unit !== undefined) return unit[1];
    if (is("Melee") && is("Ranged")) return tooltip("agile");
    return is("Hero") ? tooltip("hero") : undefined;
  }
  const leader = effects[0] === undefined ? undefined : LEADER_ABILITIES.get(effects[0]);
  return is("Leader") && leader !== undefined ? tooltip(leader) : undefined;
}

// The power indicator's frames besides `Default` (mc_CardSlot_PowerIndicator, deck_builder.swf).
const BADGES: ReadonlyArray<GwentBadge> = [
  "Hero",
  "horn",
  "clearsky",
  "frost",
  "fog",
  "rain",
  "dummy",
  "scorch",
  "mushroom",
  "storm",
];
// A unit's ability icon by its first matching effect, in the order `CardTemplate.getEffectString` tests them.
const ABILITY_ICONS: ReadonlyArray<readonly [ReadonlyArray<string>, GwentAbilityIcon]> = [
  [["EFFECT_SUMMON_CLONES"], "summonClones"],
  [["EFFECT_NURSE"], "nurse"],
  [["EFFECT_DRAW_X2"], "spy"],
  [["EFFECT_SAME_TYPE_MORALE"], "stMorale"],
  [["EFFECT_IMPROVE_NEIGHBOURS"], "impNeighbours"],
  [["EFFECT_HORN"], "horn"],
  [["EFFECT_SCORCH"], "scorch"],
  [["EFFECT_MUSHROOM"], "mushroom"],
  [["CP_MELEE_SCORCH", "EFFECT_RANGED_SCORCH", "CP_SIEGE_SCORCH"], "spe_scorch"],
  [["EFFECT_MORPH"], "morph"],
  [["EFFECT_SUICIDE_SUMMON"], "suicide_summon"],
];

/**
 * What the deck builder draws on `card` (`CardSlot.setupCardWithTemplate` of deck_builder.swf): the
 * power indicator's frame by `CardTemplate.getTypeString`, `Default` when the indicator has no frame
 * of that name and none for a leader (an index of 1000 or more); the type icon's frame by
 * `getPlacementTypeString` and the effect icon's by `getEffectString`, none for `None`.
 */
export function cardFace(card: Pick<CardDraft, "index" | "types" | "effects">): GwentCardFace {
  const effects = card.effects ?? [];
  const has = (effect: string): boolean => effects.includes(effect);
  const is = (type: GwentCardType): boolean => card.types.includes(type);
  const row: GwentRowIcon | undefined = !is("Creature")
    ? undefined
    : is("Melee") && is("Ranged")
      ? "RangedMelee"
      : is("Melee")
        ? "Melee"
        : is("Ranged")
          ? "Ranged"
          : is("Siege")
            ? "Siege"
            : undefined;
  const weather = (): string | undefined => {
    if (has("EFFECT_CLEAR_SKY") || has("CP_CLEAR_WEATHER")) return "clearsky";
    if (has("EFFECT_MELEE")) return "frost";
    if (has("EFFECT_RANGED")) return has("EFFECT_SIEGE") ? "storm" : "fog";
    return has("EFFECT_SIEGE") ? "rain" : undefined;
  };
  const type = is("RowModifier")
    ? has("EFFECT_MUSHROOM")
      ? "mushroom"
      : "horn"
    : is("Weather")
      ? weather()
      : is("Spell")
        ? has("EFFECT_UNSUMMON_DUMMY")
          ? "dummy"
          : undefined
        : is("GlobalEffect")
          ? has("EFFECT_SCORCH")
            ? "scorch"
            : undefined
          : is("Hero")
            ? "Hero"
            : undefined;
  const badge =
    card.index >= 1000 ? undefined : (BADGES.find((frame) => frame === type) ?? "Default");
  const ability: GwentAbilityIcon | undefined = !is("Creature")
    ? undefined
    : (ABILITY_ICONS.find(([names]) => names.some(has))?.[1] ??
      (row === "RangedMelee" ? "agile" : undefined));
  return {
    ...(badge === undefined ? {} : { badge }),
    ...(row === undefined ? {} : { row }),
    ...(ability === undefined ? {} : { ability }),
  };
}

/** One `<deck_collection>`: the first deck's leader and every card its decks name. */
interface DeckDraft {
  readonly name: string;
  readonly leader: string | undefined;
  readonly cards: ReadonlyArray<string>;
  readonly file: number;
}

export interface GwentCatalogue {
  readonly files: ReadonlyArray<SourceFile>;
  /** By name; a name defined again in a later file takes the later definition. */
  readonly cards: ReadonlyMap<string, CardDraft>;
  readonly decks: ReadonlyMap<string, DeckDraft>;
  /** Item name to area code to copies, from `card_sources.csv`. */
  readonly origins: ReadonlyMap<string, ReadonlyMap<string, number>>;
  readonly cardsRead: number;
  readonly decksRead: number;
  /** Definitions passed over, with why. */
  readonly skipped: ReadonlyArray<Skipped>;
}

interface Skipped {
  readonly kind: "gwent-card" | "gwent-deck";
  readonly reference: string;
  readonly reason: string;
}

/** Each element named `name` under `root`, at any depth, in document order. */
function elementsNamed(root: XmlElement, name: string): ReadonlyArray<XmlElement> {
  const found: Array<XmlElement> = [];
  const visit = (element: XmlElement): void => {
    for (const child of element.children) {
      if (child.name === name) found.push(child);
      visit(child);
    }
  };
  visit(root);
  return found;
}

/** The rows of `card_sources.csv`: `CardName;OriginArea`, a header first; empty trailing columns are ignored. */
export function parseCardSources(text: string): ReadonlyMap<string, ReadonlyMap<string, number>> {
  const origins = new Map<string, Map<string, number>>();
  for (const [index, line] of text.split("\n").entries()) {
    const [item = "", area = ""] = line.replace(/\r$/, "").split(";");
    if (index === 0 || item.trim() === "" || area.trim() === "") continue;
    const areas = origins.get(item.trim()) ?? new Map<string, number>();
    origins.set(item.trim(), areas);
    areas.set(area.trim(), (areas.get(area.trim()) ?? 0) + 1);
  }
  return origins;
}

/** The cards and decks of the files of `GWENT_FILES`, the base game's first, and the almanac's table. */
export function readGwentCatalogue(game: Game): GwentCatalogue {
  const resources = game.list(".xml").filter((resource) => GWENT_FILES.test(resource.entry.path));
  const ordered = [
    ...resources.filter((resource) => !resource.entry.path.startsWith("dlc/")),
    ...resources.filter((resource) => resource.entry.path.startsWith("dlc/")),
  ];
  const files: Array<SourceFile> = [];
  const cards = new Map<string, CardDraft>();
  const decks = new Map<string, DeckDraft>();
  const skipped: Array<Skipped> = [];
  let cardsRead = 0;
  let decksRead = 0;
  for (const resource of ordered) {
    const path = resource.entry.path;
    const bytes = game.read(path);
    const root = parseXml(bytes, path);
    // A deck's `<card name>` has no index; a definition always has one.
    const definitions = elementsNamed(root, "card").filter((card) => card.attributes.has("index"));
    const collections = elementsNamed(root, "deck_collection");
    if (definitions.length === 0 && collections.length === 0) continue;
    const file = files.length;
    files.push({ bundle: resource.bundle, depotPath: path, contentHash: contentHash(bytes) });
    for (const card of definitions) {
      cardsRead++;
      const name = card.attributes.get("name") ?? "";
      const index = Number(card.attributes.get("index"));
      const power = Number(card.attributes.get("power") ?? "0");
      const faction = FACTIONS.get(card.attributes.get("faction_index") ?? "");
      const flags = card.children
        .filter((child) => child.name === "type_flags")
        .flatMap((list) => list.children.map((flag) => flag.attributes.get("name") ?? ""));
      const unknown = flags.filter((flag) => !TYPES.has(flag));
      const reason =
        name === ""
          ? "no name"
          : !Number.isInteger(index) || !Number.isInteger(power)
            ? "index or power is not a whole number"
            : faction === undefined
              ? `unknown faction_index ${card.attributes.get("faction_index") ?? "(none)"}`
              : unknown.length > 0
                ? `unknown type flags ${unknown.join(", ")}`
                : undefined;
      if (reason !== undefined || faction === undefined) {
        skipped.push({
          kind: "gwent-card",
          reference: `${path}#${name || index}`,
          reason: reason ?? "",
        });
        continue;
      }
      const item = card.attributes.get("item") ?? "";
      const effects = card.children
        .filter((child) => child.name === "effect_flags")
        .flatMap((list) => list.children.map((flag) => flag.attributes.get("name") ?? ""))
        .filter((flag) => flag !== "" && flag !== "EFFECT_NONE");
      const picture = card.attributes.get("picture") || undefined;
      const description = card.attributes.get("description") || undefined;
      cards.set(name, {
        name,
        index,
        title: card.attributes.get("title") || undefined,
        item: item === "" ? `${CARD_ITEM_PREFIX}${name}` : item,
        faction,
        power,
        types: [...new Set(flags.flatMap((flag) => TYPES.get(flag) ?? []))],
        file,
        ...(picture === undefined ? {} : { picture }),
        ...(description === undefined ? {} : { description }),
        ...(effects.length === 0 ? {} : { effects }),
      });
    }
    for (const collection of collections) {
      decksRead++;
      const name = collection.attributes.get("name") ?? "";
      if (name === "") {
        skipped.push({
          kind: "gwent-deck",
          reference: path,
          reason: "a deck_collection has no name",
        });
        continue;
      }
      const dealt = collection.children.filter((child) => child.name === "deck");
      decks.set(name, {
        name,
        leader: dealt.map((deck) => deck.attributes.get("leaderCard") ?? "").find(Boolean),
        cards: dealt.flatMap((deck) =>
          elementsNamed(deck, "card").map((card) => cardName(card.attributes.get("name") ?? "")),
        ),
        file,
      });
    }
  }
  const origins =
    game.find(CARD_SOURCES_FILE) === undefined
      ? new Map<string, ReadonlyMap<string, number>>()
      : parseCardSources(readGameText(game, CARD_SOURCES_FILE));
  return { files, cards, decks, origins, cardsRead, decksRead, skipped };
}

/** A deck or reward card name without the `gwint_card_` prefix some entries carry. */
const cardName = (name: string): string =>
  name.startsWith(CARD_ITEM_PREFIX) ? name.slice(CARD_ITEM_PREFIX.length) : name;

/** Card names by item name. */
function cardsByItem(catalogue: GwentCatalogue): ReadonlyMap<string, ReadonlyArray<string>> {
  const byItem = new Map<string, Array<string>>();
  for (const card of catalogue.cards.values()) {
    byItem.set(card.item, [...(byItem.get(card.item) ?? []), card.name]);
  }
  return byItem;
}

/**
 * `index` with an item for each card item a loot table names that no item file defines:
 * category `gwint`, named by the card's title. Returns the index and the names it adds.
 */
export function withCardItems(
  index: LootIndex,
  catalogue: GwentCatalogue,
): { readonly index: LootIndex; readonly added: ReadonlyArray<string> } {
  const byItem = cardsByItem(catalogue);
  const items = new Map<string, ItemDraft>(index.items);
  const added: Array<string> = [];
  for (const table of index.tables.values()) {
    for (const { item } of table.entries) {
      const card = catalogue.cards.get(byItem.get(item)?.[0] ?? "");
      if (items.has(item) || card === undefined) continue;
      items.set(item, {
        name: item,
        category: "gwint",
        nameKey: card.title,
        quality: undefined,
        quest: false,
      });
      added.push(item);
    }
  }
  // Counted as read, so the loot file's "defined again" figure stays the item files' own.
  return {
    index: { ...index, items, itemsRead: index.itemsRead + added.length },
    added: added.toSorted(Order.String),
  };
}

/** One actor of a scene: its voicetag and template. */
interface Actor {
  readonly voicetag: string;
  readonly template: string;
}

/** A scene's possible opponents and how many lines each voicetag speaks in it. */
interface Cast {
  readonly actors: ReadonlyArray<Actor>;
  readonly lines: ReadonlyMap<string, number>;
}

function sceneCast(resource: Resource | undefined): Cast {
  const actors: Array<Actor> = [];
  const lines = new Map<string, number>();
  if (resource === undefined) return { actors, lines };
  for (const chunk of resource.chunks) {
    if (chunk.className !== ACTOR_CLASS) continue;
    const fields = chunkFields(resource, chunk);
    const template = fields.importPath("entityTemplate");
    const voicetag = fields.string("id") ?? template;
    if (
      template === undefined ||
      voicetag === undefined ||
      voicetag === GERALT_VOICETAG ||
      GERALT_TEMPLATES.has(posix.basename(template)) ||
      ITEM_TEMPLATE.test(template)
    ) {
      continue;
    }
    actors.push({ voicetag, template });
  }
  for (const chunk of resource.chunks) {
    if (chunk.className !== LINE_CLASS) continue;
    const voicetag = chunkFields(resource, chunk).string("voicetag");
    if (voicetag !== undefined) lines.set(voicetag, (lines.get(voicetag) ?? 0) + 1);
  }
  return { actors, lines };
}

/** One game before its opponent is grouped into a player. */
interface GameDraft {
  readonly deck: string;
  readonly difficulty: GwentDifficulty | undefined;
  readonly playerFaction: GwentFaction | undefined;
  /** The opponent's templates; empty when no scene before the game names a character. */
  readonly opponent: ReadonlyArray<string>;
  /** True when several voicetags tie on scenes and their lines or names decide. */
  readonly inferred: boolean;
  readonly rewards: ReadonlyArray<string>;
  readonly randomReward: boolean;
  readonly quest: string | undefined;
  readonly source: GraphBlockRef;
}

/** Cards a quest block gives to someone other than the player: an NPC or a container. */
interface CarriedDraft {
  readonly cards: ReadonlyArray<string>;
  readonly target: string;
  readonly source: GraphBlockRef;
}

/** Cards a quest graph gives outside any game's win. */
interface QuestRewardDraft {
  readonly cards: ReadonlyArray<string>;
  readonly quest: string | undefined;
  readonly source: GraphBlockRef;
}

interface GwentGames {
  readonly games: ReadonlyArray<GameDraft>;
  readonly rewards: ReadonlyArray<QuestRewardDraft>;
  readonly carried: ReadonlyArray<CarriedDraft>;
  /** `CGwintMinigame` chunks found, and those passed over with why. */
  readonly found: number;
  readonly skipped: ReadonlyArray<GraphBlockRef & { readonly reason: string }>;
}

/** Every string in a decoded value, in order. */
export function stringsIn(value: unknown, out: Array<string>): Array<string> {
  if (typeof value === "string") {
    out.push(value);
  } else if (Array.isArray(value)) {
    for (const item of value) stringsIn(item, out);
  } else if (isRecord(value)) {
    for (const member of Object.values(value)) stringsIn(member, out);
  }
  return out;
}

/** The blocks each block's output sockets lead to, by socket name. */
function connectionsOf(
  resource: Resource,
): ReadonlyMap<number, ReadonlyArray<{ readonly socket: string; readonly to: number }>> {
  const outs = new Map<number, Array<{ readonly socket: string; readonly to: number }>>();
  for (const chunk of resource.chunks) {
    if (chunk.properties["cachedConnections"] === undefined) continue;
    const fields = chunkFields(resource, chunk);
    for (const connection of fields.records("cachedConnections")) {
      const socket = connection.string("socketId") ?? "";
      for (const block of connection.records("blocks")) {
        const to = block.chunk("ock");
        if (to !== undefined)
          outs.set(chunk.index, [...(outs.get(chunk.index) ?? []), { socket, to }]);
      }
    }
  }
  return outs;
}

/** The innermost `CQuestPhaseBlock` that holds `chunk`'s graph. */
function enclosingPhase(resource: Resource, chunk: Cr2wChunk): Cr2wChunk | undefined {
  const seen = new Set<number>([chunk.index]);
  for (let parent = resource.chunks[chunk.parent]; parent !== undefined;) {
    if (seen.has(parent.index)) return undefined;
    seen.add(parent.index);
    if (parent.className === PHASE_BLOCK) return parent;
    parent = resource.chunks[parent.parent];
  }
  return undefined;
}

/**
 * The games and the quest card rewards of every `.w2quest` and `.w2phase` of `game`, by the rules
 * of docs/data-sources.md, Gwent: the opponent from the scenes before a game, the cards from the
 * blocks after its win, the quest by the start markers' attribution rule.
 */
export function readGwentGames(
  game: Game,
  catalogue: GwentCatalogue,
  questGuids: ReadonlySet<string>,
): GwentGames {
  const byItem = cardsByItem(catalogue);
  const castOf = cachedByPath((path) => sceneCast(findResource(game, path)));
  const needles = [GAME_CLASS, ...ITEM_FUNCTIONS].map((name) => Buffer.from(name));
  const games: Array<GameDraft> = [];
  const rewards: Array<QuestRewardDraft> = [];
  const carried: Array<CarriedDraft> = [];
  const skipped: Array<GraphBlockRef & { readonly reason: string }> = [];
  let found = 0;
  for (const { bundle, entry } of questFiles(game)) {
    const bytes = game.read(entry.path);
    if (!mentions(bytes, needles)) continue;
    const resource = parseResource(bytes, entry.path);
    const outs = connectionsOf(resource);
    const incoming = new Map<number, Array<number>>();
    for (const [from, list] of outs) {
      for (const { to } of list) incoming.set(to, [...(incoming.get(to) ?? []), from]);
    }
    const questOf = ownQuestAttribution(resource, questGuids);
    const quest = (chunk: Cr2wChunk): string | undefined => {
      const quests = [...(questOf(chunk) ?? [])];
      return quests.length === 1 ? quests[0] : undefined;
    };
    const fieldsOf = (chunk: Cr2wChunk): StoredFields => chunkFields(resource, chunk);
    const scenesOf = (chunk: Cr2wChunk): ReadonlyArray<string> =>
      SCENE_FIELDS.flatMap((field) =>
        chunk.properties[field] === undefined ? [] : (fieldsOf(chunk).importPath(field) ?? []),
      );
    const cardsOf = (block: Cr2wChunk): ReadonlyArray<string> =>
      ITEM_FUNCTIONS.has(fieldsOf(block).string("functionName") ?? "")
        ? [
            ...new Set(
              stringsIn(block.properties["parameters"], []).flatMap(
                (value) => byItem.get(value) ?? [],
              ),
            ),
          ]
        : [];
    // `AddItemQuest` and `AddItemQuestExt` give to `targetTag`; the merchant card goes to the player.
    const targetOf = (block: Cr2wChunk): string => {
      if (fieldsOf(block).string("functionName") === "GiveSpecificGwentCardViaMerchantQuest") {
        return PLAYER_TAG;
      }
      const parameters = block.properties["parameters"];
      const target = Array.isArray(parameters)
        ? parameters.find((each) => isRecord(each) && each["name"] === "targetTag")
        : undefined;
      const value = isRecord(target) ? target["value"] : undefined;
      return isRecord(value) && typeof value["value"] === "string" ? value["value"] : "";
    };
    const carry = (block: Cr2wChunk, cards: ReadonlyArray<string>): void => {
      carried.push({
        cards: [...cards].toSorted(Order.String),
        target: targetOf(block),
        source: { bundle, depotPath: entry.path, chunk: block.index },
      });
    };

    // Scenes in the order a walk back from `start` meets them; it stops at each scene block.
    const scenesBefore = (start: number): Array<string> => {
      const found: Array<string> = [];
      const seen = new Set<number>();
      const queue: Array<readonly [number, number]> = [[start, 0]];
      for (let next = queue.shift(); next !== undefined; next = queue.shift()) {
        const [index, steps] = next;
        const chunk = resource.chunks[index];
        if (chunk === undefined || seen.has(index) || steps > MAX_STEPS) continue;
        seen.add(index);
        const own = index === start ? [] : scenesOf(chunk);
        found.push(...own);
        if (own.length > 0) continue;
        for (const from of incoming.get(index) ?? []) queue.push([from, steps + 1]);
      }
      return found;
    };

    const claimed = new Set<number>();
    for (const chunk of resource.chunks) {
      if (chunk.className !== GAME_CLASS) continue;
      found++;
      const block = resource.chunks[chunk.parent];
      const ref = { bundle, depotPath: entry.path, chunk: chunk.index };
      if (block?.className !== GAME_BLOCK) {
        skipped.push({
          ...ref,
          reason: `stored in a ${block?.className ?? "file"}, not a game block`,
        });
        continue;
      }
      const fields = fieldsOf(chunk);
      const deck = fields.string("deckName") ?? "";
      if (deck === "") {
        skipped.push({ ...ref, reason: "no deck name" });
        continue;
      }

      let before = scenesBefore(block.index);
      if (before.length === 0) {
        // The phase may start at the game: the scenes before the phase block, then those of its graph.
        const phase = enclosingPhase(resource, block);
        const graph = resource.chunks[block.parent];
        before = [
          ...(phase === undefined ? [] : scenesBefore(phase.index)),
          ...resource.chunks
            .filter((each) => each.parent === graph?.index)
            .flatMap((each) => scenesOf(each)),
        ];
      }
      const distinct = [...new Set(before)];
      const seenIn = new Map<string, number>();
      const spoken = new Map<string, number>();
      for (const path of distinct) {
        const cast = castOf(path);
        for (const voicetag of new Set(cast.actors.map((actor) => actor.voicetag))) {
          seenIn.set(voicetag, (seenIn.get(voicetag) ?? 0) + 1);
          spoken.set(voicetag, (spoken.get(voicetag) ?? 0) + (cast.lines.get(voicetag) ?? 0));
        }
      }
      // Most scenes, then most lines, then the voicetag's name: the order never depends on files.
      const ranked = [...seenIn.keys()].toSorted(
        Order.combineAll([
          Order.mapInput(Order.flip(Order.Number), (tag: string) => seenIn.get(tag) ?? 0),
          Order.mapInput(Order.flip(Order.Number), (tag: string) => spoken.get(tag) ?? 0),
          Order.String,
        ]),
      );
      const voicetag = ranked[0];
      const most = voicetag === undefined ? 0 : (seenIn.get(voicetag) ?? 0);
      const inferred = ranked.filter((tag) => seenIn.get(tag) === most).length > 1;
      const opponent =
        voicetag === undefined
          ? []
          : [
              ...new Set(
                distinct.flatMap((path) =>
                  castOf(path)
                    .actors.filter((actor) => actor.voicetag === voicetag)
                    .map((actor) => actor.template),
                ),
              ),
            ].toSorted(Order.String);

      const won = new Set<string>();
      let randomReward = false;
      const seen = new Set<number>();
      const queue: Array<readonly [number, number]> = (outs.get(block.index) ?? [])
        .filter((out) => WIN_SOCKET.test(out.socket))
        .map((out) => [out.to, 0] as const);
      for (let next = queue.shift(); next !== undefined; next = queue.shift()) {
        const [index, steps] = next;
        const at = resource.chunks[index];
        if (at === undefined || seen.has(index) || steps > MAX_STEPS) continue;
        seen.add(index);
        if (at.className === GAME_BLOCK) continue;
        if (at.className === SCRIPT_BLOCK) {
          const cards = cardsOf(at);
          if (cards.length > 0) claimed.add(index);
          if (cards.length > 0 && targetOf(at) !== PLAYER_TAG) carry(at, cards);
          else for (const card of cards) won.add(card);
          if (fieldsOf(at).string("functionName") === RANDOM_CARD_FUNCTION) randomReward = true;
        }
        if (at.className === PHASE_OUTPUT) {
          const name = fieldsOf(at).string("socketID") ?? fieldsOf(at).string("name");
          const phase = enclosingPhase(resource, at);
          for (const out of phase === undefined ? [] : (outs.get(phase.index) ?? [])) {
            if (out.socket === name) queue.push([out.to, steps + 1]);
          }
          continue;
        }
        for (const out of outs.get(index) ?? []) queue.push([out.to, steps + 1]);
      }

      games.push({
        deck,
        difficulty: DIFFICULTIES.get(fields.string("difficulty") ?? ""),
        playerFaction: FORCED_FACTIONS.get(fields.string("forceFaction") ?? ""),
        opponent,
        inferred,
        rewards: [...won].toSorted(Order.String),
        randomReward,
        quest: quest(block),
        source: ref,
      });
    }
    for (const chunk of resource.chunks) {
      if (chunk.className !== SCRIPT_BLOCK || claimed.has(chunk.index)) continue;
      const cards = cardsOf(chunk);
      if (cards.length === 0) continue;
      if (targetOf(chunk) !== PLAYER_TAG) {
        carry(chunk, cards);
        continue;
      }
      rewards.push({
        cards: cards.toSorted(Order.String),
        quest: quest(chunk),
        source: { bundle, depotPath: entry.path, chunk: chunk.index },
      });
    }
  }
  return { games, rewards, carried, found, skipped };
}

/** The games of one opponent: the union of the templates that games share. */
interface PlayerDraft {
  readonly id: string;
  readonly templates: ReadonlyArray<string>;
  readonly games: ReadonlyArray<GameDraft>;
}

/** Games grouped into players: two games whose opponents share a template are one player's. */
export function groupPlayers(games: ReadonlyArray<GameDraft>): ReadonlyArray<PlayerDraft> {
  const groups: Array<{ templates: Set<string>; games: Array<GameDraft> }> = [];
  for (const game of games) {
    if (game.opponent.length === 0) continue;
    const touching = groups.filter((group) =>
      game.opponent.some((template) => group.templates.has(template)),
    );
    const merged = {
      templates: new Set([...touching.flatMap((group) => [...group.templates]), ...game.opponent]),
      games: [...touching.flatMap((group) => group.games), game],
    };
    for (const group of touching) groups.splice(groups.indexOf(group), 1);
    groups.push(merged);
  }
  const players = groups.map((group) => {
    const templates = [...group.templates].toSorted(Order.String);
    return {
      id: encodeTag(posix.basename(templates[0] ?? "", ".w2ent")),
      templates,
      games: group.games.toSorted(
        Order.mapInput(
          Order.Struct({ depotPath: Order.String, chunk: Order.Number }),
          (each: GameDraft) => each.source,
        ),
      ),
    };
  });
  // Two players whose first templates share a name keep it apart with `~n`.
  const counts = new Map<string, number>();
  return players
    .toSorted(Order.mapInput(Order.String, (player: PlayerDraft) => player.templates.join("\n")))
    .map((player) => {
      const count = (counts.get(player.id) ?? 0) + 1;
      counts.set(player.id, count);
      return count === 1 ? player : { ...player, id: `${player.id}~${count}` };
    });
}

/** The `displayName` string of a template's entity object (as `readMerchantTemplate` reads it). */
function displayNameOf(resource: Resource): number | undefined {
  const root = resource.chunks[0];
  const objectIndex =
    root === undefined ? undefined : chunkFields(resource, root).chunk("entityObject");
  const object = objectIndex === undefined ? undefined : resource.chunks[objectIndex];
  const id =
    object === undefined
      ? undefined
      : chunkFields(resource, object).struct("displayName")?.number("stringId");
  return id === undefined || id === 0 ? undefined : id;
}

/**
 * The players' templates as merchant sources, so the merchants resolver places them: each a
 * `GwentPlayer` template named by its `displayName`, with the communities and spawn trees that
 * spawn it.
 */
export function readPlayerSources(
  game: Game,
  players: ReadonlyArray<PlayerDraft>,
): MerchantSources {
  const templates = new Map<string, MerchantTemplate>();
  for (const path of players.flatMap((player) => player.templates)) {
    if (templates.has(path)) continue;
    const resource = findResource(game, path);
    templates.set(path, {
      path,
      pinType: GWENT_PLAYER,
      pinTypes: [GWENT_PLAYER],
      craftsman: [],
      stock: [],
      funds: "Avg",
      displayName: resource === undefined ? undefined : displayNameOf(resource),
    });
  }
  return {
    templates,
    trees: spawnTreesFor(game, (template) => templates.has(template)),
    communities: readCommunityMerchants(game, (template) => templates.has(template)),
    inScenes: new Set(),
    inQuestGraphs: new Set(),
  };
}

/** The players' pins of one region, as features, and the template each stands for. */
interface RegionGwentPlayers {
  readonly features: ReadonlyArray<Feature>;
  readonly templates: ReadonlyMap<FeatureId, string>;
}

/**
 * The region's Gwent player pins: the default phase the merchants resolver gives each player
 * template, when it has a position. Adds the region's `gwent-players` row and an unresolved row
 * per template the resolver finds but cannot place.
 */
export function buildGwentPlayers(
  context: Pick<ExtractContext, "game" | "coverage" | "useString" | "useKey">,
  region: Pick<RegionSource, "id" | "worldDirs">,
  input: MerchantStageInput,
): RegionGwentPlayers {
  const resolved = resolveMerchants(region, input, context);
  const hashOf = cachedByPath((path) => contentHash(context.game.read(path)));
  const features: Array<Feature> = [];
  const templates = new Map<FeatureId, string>();
  for (const player of resolved.file.merchants) {
    const { location, source } = player;
    const position = defaultPosition(player);
    if (position === undefined) {
      context.coverage.unresolved({
        kind: "gwent-player",
        reference: player.id,
        reason:
          location._tag === "Unresolved" && location.tag !== undefined
            ? `${location.reason}: ${location.tag}`
            : "no-position",
      });
      continue;
    }
    const id = decodeFeatureId(player.id);
    templates.set(id, player.template);
    features.push({
      id,
      sourceTag: posix.basename(player.template, ".w2ent"),
      kind: GWENT_PLAYER_KIND,
      pinType: GWENT_PLAYER,
      position,
      ...(player.nameStringId === undefined ? {} : { nameStringId: player.nameStringId }),
      expansion: player.expansion,
      source: {
        bundle: source.bundle,
        depotPath: source.depotPath,
        recordIndex: source._tag === "Encounter" ? source.chunk : source.entry,
        contentHash: hashOf(source.depotPath),
      },
      ...(player.interior === undefined ? {} : { floorId: player.interior.floorId }),
    });
  }
  // The resolver numbers a template's sources `~n`, as for merchants; the plan lists each `~n` feature.
  const numbered = new Map<string, Array<Feature>>();
  for (const feature of features) {
    const tilde = feature.id.lastIndexOf("~");
    if (tilde === -1) continue;
    const base = feature.id.slice(0, tilde);
    numbered.set(base, [...(numbered.get(base) ?? []), feature]);
  }
  for (const group of numbered.values()) {
    context.coverage.collision({
      region: region.id,
      kind: GWENT_PLAYER,
      sourceTag: group[0]!.sourceTag,
      ids: group.map((feature) => feature.id).toSorted(Order.String),
    });
  }
  context.coverage.source({
    family: "gwent-players",
    region: region.id,
    found: resolved.found,
    emitted: features.length,
    skipped: [
      { reason: "shares an action point with another source", count: resolved.joined },
      { reason: "no position", count: resolved.file.merchants.length - features.length },
    ],
  });
  return { features, templates };
}

// A player pin and a merchant of its template closer than this, horizontally, are one character
// at one point; the two resolvers place both from the same action point or area.
const SAME_POINT_METRES = 1;

const horizontalDistance = (a: WorldPosition, b: WorldPosition): number =>
  Math.hypot(a.x - b.x, a.y - b.y);

/** The merchants of each pin's template that stand at the pin's point, by pin. */
export function pairMerchants(
  players: ReadonlyArray<Feature>,
  templates: ReadonlyMap<FeatureId, string>,
  merchants: ReadonlyArray<Merchant>,
): ReadonlyMap<FeatureId, ReadonlyArray<MerchantId>> {
  const pairs = new Map<FeatureId, ReadonlyArray<MerchantId>>();
  for (const player of players) {
    const template = templates.get(player.id);
    const at = merchants
      .filter((merchant) => {
        const position = defaultPosition(merchant);
        return (
          merchant.template === template &&
          position !== undefined &&
          horizontalDistance(position, player.position) < SAME_POINT_METRES
        );
      })
      .map((merchant) => merchant.id)
      .toSorted(Order.String);
    if (at.length > 0) pairs.set(player.id, at);
  }
  return pairs;
}

function defaultPosition({ location }: Pick<Merchant, "location">): WorldPosition | undefined {
  return location._tag === "ActionPoint" || location._tag === "Cached"
    ? location.position
    : location._tag === "EncounterArea"
      ? location.centre
      : undefined;
}

/** What the regions add to the Gwent file: the pins, and the merchants and containers per table. */
interface GwentRegionsInput {
  /** Every region's player pins, by feature, to the template each stands for. */
  readonly pins: ReadonlyMap<FeatureId, string>;
  /** The merchants standing at a player pin's point, by pin. */
  readonly merchants: ReadonlyMap<FeatureId, ReadonlyArray<MerchantId>>;
  /** Stock tables of shipped merchants, to the merchants that stock them. */
  readonly stock: ReadonlyMap<string, ReadonlySet<MerchantId>>;
  /** Tables of shipped containers. */
  readonly containers: ReadonlySet<string>;
  /** Every region was scanned. */
  readonly complete: boolean;
}

/** The game's names the Gwent file looks up: each template's `displayName` and each journal quest's title. */
interface GwentNames {
  readonly templates: ReadonlyMap<string, Pick<MerchantTemplate, "displayName">>;
  readonly quests: ReadonlyMap<string, number | undefined>;
}

// The words of the game's card item tooltip (`GetGwintCardDescription`, guiTooltipComponent.ws).
const LABEL_KEYS: ReadonlyMap<keyof GwentLabels, string> = new Map([
  ["faction", "gwint_tooltip_faction_header"],
  ["type", "gwint_tooltip_card_type"],
  ["strength", "gwint_tut_unitcardstrength_title"],
  ["ability", "gwint_tut_unitcardspecialability_title"],
  ["leader", "gwint_tooltip_card_type_leader"],
  ["special", "gwint_tooltip_card_type_special"],
  ["weather", "gwint_tooltip_card_type_weather"],
  ["hero", "gwint_card_tooltip_hero_title"],
  ["creature", "gwint_tooltip_card_type_creature"],
  ["range", "gwint_tut_unitcardrange_title"],
  ["close", "gwint_tutorial_unit_range_close"],
  ["ranged", "gwint_tutorial_unit_range_long"],
  ["siege", "gwint_tutorial_unit_range_siege"],
  // The agile ability's title, which the checklist heads its agile units with.
  ["agile", "gwint_card_tooltip_agile_title"],
]);

const sourceKey = (source: GwentCardSource): string => JSON.stringify(source);
const byBlock = Order.Struct({ depotPath: Order.String, chunk: Order.Number });

/**
 * Writes `gwent.<hash>.json` into the data folder: every card with its sources, every deck, the
 * players and the games without an opponent. Adds the Gwent coverage rows; returns the file name.
 */
export function buildGwent(
  context: Pick<ExtractContext, "english" | "dataDir" | "coverage" | "useString" | "useKey">,
  catalogue: GwentCatalogue,
  scan: GwentGames,
  players: ReadonlyArray<PlayerDraft>,
  loot: LootIndex,
  regions: GwentRegionsInput,
  names: GwentNames,
  pictures: ReadonlyMap<
    string,
    { readonly small: GwentArtFile; readonly large: GwentArtFile }
  > = new Map(),
): string {
  const { coverage } = context;
  const byItem = cardsByItem(catalogue);
  const sources = new Map<string, Map<string, GwentCardSource>>();
  const add = (card: string, source: GwentCardSource): void => {
    if (!catalogue.cards.has(card)) return;
    const list = sources.get(card) ?? new Map<string, GwentCardSource>();
    sources.set(card, list);
    list.set(sourceKey(source), source);
  };

  const gameJson = (game: GameDraft): GwentGame => ({
    deck: decodeDeckId(game.deck),
    ...(game.difficulty === undefined ? {} : { difficulty: game.difficulty }),
    ...(game.playerFaction === undefined ? {} : { playerFaction: game.playerFaction }),
    rewards: game.rewards
      .filter((card) => catalogue.cards.has(card))
      .map((card) => decodeCardId(card)),
    randomReward: game.randomReward,
    ...(game.quest === undefined ? {} : { quest: decodeQuestId(game.quest) }),
    ...(game.inferred && game.opponent.length > 0 ? { opponentInferred: true as const } : {}),
    source: game.source,
  });

  const featuresOf = new Map<string, Array<FeatureId>>();
  for (const [feature, template] of regions.pins) {
    featuresOf.set(template, [...(featuresOf.get(template) ?? []), feature]);
  }
  const playerJson = players.map((draft): GwentPlayer => {
    const id = decodePlayerId(draft.id);
    for (const game of draft.games) {
      for (const card of game.rewards)
        add(card, { _tag: "Won", player: id, deck: decodeDeckId(game.deck) });
    }
    // The first name the English table has; probing the others would report them as missing.
    const name = draft.templates
      .map((template) => names.templates.get(template)?.displayName)
      .find((id) => id !== undefined && context.english.strings.has(id));
    const nameStringId = name === undefined ? undefined : context.useString(name);
    const [first, ...rest] = draft.games.map(gameJson);
    const features = draft.templates
      .flatMap((template) => featuresOf.get(template) ?? [])
      .toSorted(Order.String);
    const merchants = features.flatMap((feature) =>
      (regions.merchants.get(feature) ?? []).map((merchant) => ({ feature, merchant })),
    );
    if (features.length === 0 && regions.complete) {
      coverage.unresolved({
        kind: "gwent-player",
        reference: draft.id,
        reason: "no template is placed in any region",
      });
    }
    return {
      id,
      ...(nameStringId === undefined ? {} : { nameStringId }),
      templates: [draft.templates[0]!, ...draft.templates.slice(1)],
      games: [first!, ...rest],
      features,
      ...(merchants.length === 0 ? {} : { merchants }),
    };
  });

  // Nothing says who deals these games, so their rewards stay with the game and give no source.
  const loose = scan.games.filter((game) => game.opponent.length === 0);
  for (const game of loose) {
    coverage.unresolved({
      kind: "gwent-game",
      reference: `${game.source.depotPath}#${game.source.chunk}`,
      reason: "no scene before the game names a character",
    });
  }
  for (const reward of scan.rewards) {
    for (const card of reward.cards) {
      add(card, {
        _tag: "Quest",
        ...(reward.quest === undefined ? {} : { quest: decodeQuestId(reward.quest) }),
        graph: reward.source,
      });
    }
  }
  for (const carried of scan.carried) {
    coverage.unresolved({
      kind: "gwent-reward",
      reference: `${carried.source.depotPath}#${carried.source.chunk}`,
      reason: `the quest gives ${carried.cards.join(", ")} to ${carried.target}, not the player`,
    });
  }
  for (const skip of scan.skipped) {
    coverage.unresolved({
      kind: "gwent-game",
      reference: `${skip.depotPath}#${skip.chunk}`,
      reason: skip.reason,
    });
  }

  let unusedTables = 0;
  for (const table of [...loot.tables.values()].toSorted(
    Order.mapInput(Order.String, (t: { readonly name: string }) => t.name),
  )) {
    const cards = [...new Set(table.entries.flatMap((entry) => byItem.get(entry.item) ?? []))];
    if (cards.length === 0) continue;
    const merchants = regions.stock.get(table.name);
    const contained = regions.containers.has(table.name);
    if (merchants === undefined && !contained) unusedTables++;
    for (const card of cards) {
      if (merchants !== undefined) {
        add(card, {
          _tag: "Stock",
          table: decodeLootTable(table.name),
          merchants: [...merchants].toSorted(Order.String),
        });
      }
      if (contained) add(card, { _tag: "Container", table: decodeLootTable(table.name) });
    }
  }

  const sourceOrder = (source: GwentCardSource): string =>
    `${source._tag}\u0000${source._tag === "Won" ? `${source.player}\u0000${source.deck}` : source._tag === "Quest" ? `${source.graph.depotPath}\u0000${String(source.graph.chunk).padStart(8, "0")}` : source.table}`;
  const cards = [...catalogue.cards.values()]
    .toSorted(Order.mapInput(Order.String, (card: CardDraft) => card.name))
    .map((card): GwentCard => {
      const nameStringId = card.title === undefined ? undefined : context.useKey(card.title);
      const defined = loot.items.has(card.item);
      const picture = pictures.get(card.name);
      const descriptionStringId =
        card.description === undefined ? undefined : context.useKey(card.description);
      const ability = abilityKey(card);
      const abilityStringId = ability === undefined ? undefined : context.useKey(ability);
      const abilityTitleStringId =
        abilityStringId === undefined ? undefined : context.useKey(`${ability}_title`);
      return {
        id: decodeCardId(card.name),
        index: card.index,
        ...(nameStringId === undefined ? {} : { nameStringId }),
        ...(defined ? { item: decodeItemId(card.item) } : {}),
        faction: card.faction,
        power: card.power,
        types: card.types,
        origins: [...(catalogue.origins.get(card.item) ?? new Map<string, number>())]
          .toSorted(Order.mapInput(Order.String, ([area]: readonly [string, number]) => area))
          .map(([area, copies]) => ({ area, copies })),
        sources: [...(sources.get(card.name)?.values() ?? [])].toSorted(
          Order.mapInput(Order.String, sourceOrder),
        ),
        source: card.file,
        ...(picture === undefined ? {} : { picture }),
        ...(descriptionStringId === undefined ? {} : { descriptionStringId }),
        ...(abilityStringId === undefined ? {} : { abilityStringId }),
        ...(abilityTitleStringId === undefined ? {} : { abilityTitleStringId }),
        face: cardFace(card),
      };
    });

  const decks = [...catalogue.decks.values()]
    .toSorted(Order.mapInput(Order.String, (deck: DeckDraft) => deck.name))
    .flatMap((deck): ReadonlyArray<GwentDeck> => {
      const leader = deck.leader === undefined ? undefined : catalogue.cards.get(deck.leader);
      const faction = leader?.faction ?? majorityFaction(deck, catalogue);
      if (faction === undefined) {
        coverage.unresolved({
          kind: "gwent-deck",
          reference: deck.name,
          reason: "no card of the deck is defined",
        });
        return [];
      }
      return [
        {
          id: decodeDeckId(deck.name),
          faction,
          ...(leader === undefined ? {} : { leader: decodeCardId(leader.name) }),
          source: deck.file,
        },
      ];
    });
  for (const deck of new Set(scan.games.map((game) => game.deck))) {
    if (!catalogue.decks.has(deck)) {
      coverage.unresolved({
        kind: "gwent-deck",
        reference: deck,
        reason: "a game deals it; no deck_collection has the name",
      });
    }
  }
  for (const { kind, reference, reason } of catalogue.skipped) {
    coverage.unresolved({ kind, reference, reason });
  }
  const cardsSkipped = catalogue.skipped.filter((skip) => skip.kind === "gwent-card").length;

  const withSource = (tag: GwentCardSource["_tag"]): number =>
    cards.filter((card) => card.sources.some((source) => source._tag === tag)).length;
  coverage.source({
    family: "gwent-cards",
    found: catalogue.cardsRead,
    emitted: cards.length,
    skipped: [
      { reason: "not a usable definition", count: cardsSkipped },
      {
        reason: "defined again in a later file",
        count: catalogue.cardsRead - cards.length - cardsSkipped,
      },
    ],
  });
  coverage.source({
    family: "gwent-card-sources",
    found: cards.length,
    emitted: cards.filter((card) => card.sources.length > 0).length,
    skipped: [
      {
        reason: "no game, merchant, container or quest gives it",
        count: cards.filter((card) => card.sources.length === 0).length,
      },
    ],
  });
  for (const tag of ["Won", "Stock", "Container", "Quest"] as const) {
    coverage.source({
      family: `gwent-cards-${tag.toLowerCase()}`,
      found: cards.length,
      emitted: withSource(tag),
    });
  }
  coverage.source({
    family: "gwent-card-tables",
    found: [...loot.tables.values()].filter((table) =>
      table.entries.some((entry) => byItem.has(entry.item)),
    ).length,
    emitted:
      [...loot.tables.values()].filter((table) =>
        table.entries.some((entry) => byItem.has(entry.item)),
      ).length - unusedTables,
    skipped: [{ reason: "no shipped merchant or container draws from it", count: unusedTables }],
  });
  coverage.source({
    family: "gwent-decks",
    found: catalogue.decksRead,
    emitted: decks.length,
    skipped: [
      {
        reason: "defined again in a later file, or no card defined",
        count: catalogue.decksRead - decks.length,
      },
    ],
  });
  coverage.source({
    family: "gwent-games",
    found: scan.found,
    emitted: scan.games.length,
    skipped: scan.skipped.map(({ reason }) => ({ reason, count: 1 })),
  });
  coverage.source({
    family: "gwent-opponents",
    found: scan.games.length,
    emitted: scan.games.length - loose.length,
    skipped: [{ reason: "no scene before the game names a character", count: loose.length }],
  });
  coverage.source({
    family: "gwent-opponents-inferred",
    found: scan.games.length - loose.length,
    emitted: scan.games.filter((game) => game.inferred && game.opponent.length > 0).length,
  });
  coverage.source({
    family: "gwent-quest-rewards",
    found: scan.rewards.length + scan.carried.length,
    emitted: scan.rewards.length,
    skipped: [{ reason: "given to a character or container", count: scan.carried.length }],
  });

  const questIds = new Set([
    ...scan.games.flatMap((game) => game.quest ?? []),
    ...scan.rewards.flatMap((reward) => reward.quest ?? []),
  ]);
  const quests = questReferences(context, questIds, names.quests);

  const file = decodeGwent({
    files: catalogue.files,
    factions: [...FACTION_KEYS].map(([faction, key]) => {
      const nameStringId = context.useKey(key);
      return { faction, ...(nameStringId === undefined ? {} : { nameStringId }) };
    }),
    cards,
    decks,
    players: playerJson.toSorted(Order.mapInput(Order.String, (player: GwentPlayer) => player.id)),
    games: loose.toSorted(Order.mapInput(byBlock, (game: GameDraft) => game.source)).map(gameJson),
    ...(quests.length === 0 ? {} : { quests }),
    labels: Object.fromEntries(
      [...LABEL_KEYS].flatMap(([label, key]) => {
        const id = context.useKey(key);
        return id === undefined ? [] : [[label, id] as const];
      }),
    ),
  });
  return writeHashed(context.dataDir, "gwent", "json", stableJson(encodeGwent(file)));
}

/** The faction most of a deck's defined, non-neutral cards belong to; the first on a tie. */
function majorityFaction(deck: DeckDraft, catalogue: GwentCatalogue): GwentFaction | undefined {
  const counts = new Map<GwentFaction, number>();
  for (const name of deck.cards) {
    const faction = catalogue.cards.get(name)?.faction;
    if (faction !== undefined && faction !== "Neutral")
      counts.set(faction, (counts.get(faction) ?? 0) + 1);
  }
  let best: GwentFaction | undefined;
  for (const [faction, count] of counts)
    if (best === undefined || count > (counts.get(best) ?? 0)) best = faction;
  return best ?? (deck.cards.some((name) => catalogue.cards.has(name)) ? "Neutral" : undefined);
}
