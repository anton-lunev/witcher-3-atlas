import { posix } from "node:path";
import { Order, Schema } from "effect";
import {
  type Feature,
  FeatureId,
  type GraphBlockRef,
  type GwentCard,
  GwentCardId,
  type GwentCardSource,
  type GwentCardType,
  type GwentDeck,
  GwentDeckId,
  type GwentDifficulty,
  type GwentFaction,
  GwentFile,
  type GwentGame,
  type GwentPlayer,
  GwentPlayerId,
  ItemId,
  LootTableId,
  type MerchantId,
  QuestId,
  type SourceFile,
  type StringId,
} from "../../src/data/schema.ts";
import { contentHash, writeHashed } from "../hash.ts";
import { utf8Text } from "./bytes.ts";
import { type Cr2wChunk, type Resource, parseResource } from "./cr2w.ts";
import type { Game } from "./game.ts";
import { encodeTag } from "./ids.ts";
import { stableJson } from "./json.ts";
import type { ItemDraft, LootIndex } from "./loot.ts";
import {
  type MerchantSources,
  type MerchantStageInput,
  type MerchantTemplate,
  readCommunityMerchants,
  resolveMerchants,
  spawnTreesFor,
} from "./merchants.ts";
import { questAttribution } from "./quest-starts.ts";
import type { RegionSource } from "./regions.ts";
import type { ExtractContext } from "./run.ts";
import { type StoredFields, chunkFields, isRecord } from "./stored-fields.ts";
import { type XmlElement, parseXml } from "./xml.ts";

/** The pin type of a Gwent player's feature; the pin sprite has no Gwent frame (docs/data-sources.md, Gwent). */
export const GWENT_PLAYER = "GwentPlayer";
export const GWENT_PLAYER_KIND = "gwent-player";
/** The definition files: cards, leader cards and decks (`gwintManager.ws` loads them by name). */
export const GWENT_FILES = /^(?:dlc\/[^/]+\/data\/)?gameplay\/items\/def_gwint_[^/]+\.xml$/;
/** The almanac's table of where each copy of a card comes from (`inventoryComponent.ws`, `FindCardSources`). */
export const CARD_SOURCES_FILE = "gameplay/globals/card_sources.csv";
/** The item a card without an `item` attribute is given as (`def_item_gwint.xml` names them so). */
export const CARD_ITEM_PREFIX = "gwint_card_";

const FACTIONS: ReadonlyMap<string, GwentFaction> = new Map([
  ["F_NEUTRAL", "Neutral"],
  ["F_NORTHERN_KINGDOM", "NorthernRealms"],
  ["F_NILFGAARD", "Nilfgaard"],
  ["F_SCOIATAEL", "Scoiatael"],
  ["F_NO_MANS_LAND", "Monsters"],
  ["F_SKELLIGE", "Skellige"],
]);

/** The string keys of the factions' names (`gwintCardDefinitions.ws`). */
export const FACTION_KEYS: ReadonlyMap<GwentFaction, string> = new Map([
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
const PHASE_BLOCK = "CQuestPhaseBlock";
const PHASE_OUTPUT = "CQuestPhaseOutputBlock";
const SCRIPT_BLOCK = "CQuestScriptBlock";
const ACTOR_CLASS = "CStorySceneActor";
const PLAYER_TEMPLATE = "player.w2ent";
// The quest blocks that play a scene, and their scene fields.
const SCENE_FIELDS: ReadonlyArray<string> = ["scene", "targetScene"];
const WIN_SOCKET = /success|won/i;
// How far a search walks the graph from a game: past this the blocks belong to other moments.
const MAX_STEPS = 8;

const decodeCardId = Schema.decodeSync(GwentCardId);
const decodeDeckId = Schema.decodeSync(GwentDeckId);
const decodePlayerId = Schema.decodeSync(GwentPlayerId);
const decodeFeatureId = Schema.decodeSync(FeatureId);
const decodeItemId = Schema.decodeSync(ItemId);
const decodeTable = Schema.decodeSync(LootTableId);
const decodeQuestId = Schema.decodeSync(QuestId);
const encodeGwent = Schema.encodeSync(GwentFile);
const decodeGwent = Schema.decodeSync(GwentFile);

/** One `<card>` definition. */
export interface CardDraft {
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
}

/** One `<deck_collection>`: the first deck's leader and every card its decks name. */
export interface DeckDraft {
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
      cards.set(name, {
        name,
        index,
        title: card.attributes.get("title") || undefined,
        item: item === "" ? `${CARD_ITEM_PREFIX}${name}` : item,
        faction,
        power,
        types: [...new Set(flags.flatMap((flag) => TYPES.get(flag) ?? []))],
        file,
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
      : parseCardSources(utf8Text(game.read(CARD_SOURCES_FILE), CARD_SOURCES_FILE));
  return { files, cards, decks, origins, cardsRead, decksRead, skipped };
}

/** A deck or reward card name without the `gwint_card_` prefix some entries carry. */
const cardName = (name: string): string =>
  name.startsWith(CARD_ITEM_PREFIX) ? name.slice(CARD_ITEM_PREFIX.length) : name;

/** Card names by item name. */
export function cardsByItem(catalogue: GwentCatalogue): ReadonlyMap<string, ReadonlyArray<string>> {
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

/** One game before its opponent is grouped into a player. */
export interface GameDraft {
  readonly deck: string;
  readonly difficulty: GwentDifficulty | undefined;
  readonly playerFaction: GwentFaction | undefined;
  /** The opponent's templates; empty when no scene before the game names a character. */
  readonly opponent: ReadonlyArray<string>;
  /** True when several voicetags tie and the first in scene order is taken. */
  readonly tied: boolean;
  readonly rewards: ReadonlyArray<string>;
  readonly randomReward: boolean;
  readonly quest: string | undefined;
  readonly source: GraphBlockRef;
}

/** Cards a quest graph gives outside any game's win. */
export interface QuestRewardDraft {
  readonly cards: ReadonlyArray<string>;
  readonly quest: string | undefined;
  readonly source: GraphBlockRef;
}

export interface GwentGames {
  readonly games: ReadonlyArray<GameDraft>;
  readonly rewards: ReadonlyArray<QuestRewardDraft>;
  /** `CGwintMinigame` chunks found, and those passed over with why. */
  readonly found: number;
  readonly skipped: ReadonlyArray<GraphBlockRef & { readonly reason: string }>;
}

/** Every string in a decoded value, in order. */
function stringsIn(value: unknown, out: Array<string>): Array<string> {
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
  const scenes = new Map<string, ReadonlyArray<Actor>>();
  const actorsOf = (path: string): ReadonlyArray<Actor> => {
    let actors = scenes.get(path);
    if (actors === undefined) {
      const resource =
        game.find(path) === undefined ? undefined : parseResource(game.read(path), path);
      actors = (resource?.chunks ?? [])
        .filter((chunk) => chunk.className === ACTOR_CLASS)
        .flatMap((chunk) => {
          const fields = chunkFields(resource!, chunk);
          const template = fields.importPath("entityTemplate");
          if (template === undefined || posix.basename(template) === PLAYER_TEMPLATE) return [];
          return [{ voicetag: fields.string("id") ?? template, template }];
        });
      scenes.set(path, actors);
    }
    return actors;
  };
  const needles = [GAME_CLASS, ...ITEM_FUNCTIONS].map((name) => Buffer.from(name));
  const games: Array<GameDraft> = [];
  const rewards: Array<QuestRewardDraft> = [];
  const skipped: Array<GraphBlockRef & { readonly reason: string }> = [];
  let found = 0;
  for (const { bundle, entry } of [...game.list(".w2quest"), ...game.list(".w2phase")]) {
    const bytes = game.read(entry.path);
    const buffer = Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    if (!needles.some((needle) => buffer.includes(needle))) continue;
    const resource = parseResource(bytes, entry.path);
    const outs = connectionsOf(resource);
    const incoming = new Map<number, Array<number>>();
    for (const [from, list] of outs) {
      for (const { to } of list) incoming.set(to, [...(incoming.get(to) ?? []), from]);
    }
    const questOf = questAttribution(resource, questGuids);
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
      for (const path of distinct) {
        for (const voicetag of new Set(actorsOf(path).map((actor) => actor.voicetag))) {
          seenIn.set(voicetag, (seenIn.get(voicetag) ?? 0) + 1);
        }
      }
      const most = Math.max(0, ...seenIn.values());
      const ordered = [
        ...new Set(distinct.flatMap((path) => actorsOf(path).map((a) => a.voicetag))),
      ];
      const leaders = ordered.filter((voicetag) => seenIn.get(voicetag) === most);
      const voicetag = leaders[0];
      const opponent =
        voicetag === undefined
          ? []
          : [
              ...new Set(
                distinct.flatMap((path) =>
                  actorsOf(path)
                    .filter((actor) => actor.voicetag === voicetag)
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
          for (const card of cards) won.add(card);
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
        tied: leaders.length > 1,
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
      rewards.push({
        cards: cards.toSorted(Order.String),
        quest: quest(chunk),
        source: { bundle, depotPath: entry.path, chunk: chunk.index },
      });
    }
  }
  return { games, rewards, found, skipped };
}

/** The games of one opponent: the union of the templates that games share. */
export interface PlayerDraft {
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
    const resource =
      game.find(path) === undefined ? undefined : parseResource(game.read(path), path);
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
    trees: spawnTreesFor(game, new Set(templates.keys())),
    communities: readCommunityMerchants(game, templates),
    inScenes: new Set(),
    inQuestGraphs: new Set(),
  };
}

/** The players' pins of one region, as features, and the template each stands for. */
export interface RegionGwentPlayers {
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
  const hashes = new Map<string, string>();
  const hashOf = (path: string): string => {
    let hash = hashes.get(path);
    if (hash === undefined) {
      hash = contentHash(context.game.read(path));
      hashes.set(path, hash);
    }
    return hash;
  };
  const features: Array<Feature> = [];
  const templates = new Map<FeatureId, string>();
  for (const player of resolved.file.merchants) {
    const { location, source } = player;
    const position =
      location._tag === "ActionPoint" || location._tag === "Cached"
        ? location.position
        : location._tag === "EncounterArea"
          ? location.centre
          : undefined;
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

/** What the regions add to the Gwent file: the pins, and the merchants and containers per table. */
export interface GwentRegionsInput {
  /** Every region's player pins, by feature, to the template each stands for. */
  readonly pins: ReadonlyMap<FeatureId, string>;
  /** Stock tables of shipped merchants, to the merchants that stock them. */
  readonly stock: ReadonlyMap<string, ReadonlySet<MerchantId>>;
  /** Tables of shipped containers. */
  readonly containers: ReadonlySet<string>;
  /** Every region was scanned. */
  readonly complete: boolean;
}

const sourceKey = (source: GwentCardSource): string => JSON.stringify(source);
const byBlock = Order.Struct({ depotPath: Order.String, chunk: Order.Number });

/**
 * Writes `gwent.<hash>.json` into the data folder: every card with its sources, every deck, the
 * players and the games without an opponent. Adds the Gwent coverage rows; returns the file name.
 */
export function buildGwent(
  context: Pick<ExtractContext, "game" | "dataDir" | "coverage" | "useString" | "useKey">,
  catalogue: GwentCatalogue,
  scan: GwentGames,
  players: ReadonlyArray<PlayerDraft>,
  loot: LootIndex,
  regions: GwentRegionsInput,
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
    let nameStringId: StringId | undefined;
    for (const template of draft.templates) {
      const resource =
        context.game.find(template) === undefined
          ? undefined
          : parseResource(context.game.read(template), template);
      const name = resource === undefined ? undefined : displayNameOf(resource);
      nameStringId = name === undefined ? undefined : context.useString(name);
      if (nameStringId !== undefined) break;
    }
    const [first, ...rest] = draft.games.map(gameJson);
    const features = draft.templates
      .flatMap((template) => featuresOf.get(template) ?? [])
      .toSorted(Order.String);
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
          table: decodeTable(table.name),
          merchants: [...merchants].toSorted(Order.String),
        });
      }
      if (contained) add(card, { _tag: "Container", table: decodeTable(table.name) });
    }
  }

  const sourceOrder = (source: GwentCardSource): string =>
    `${source._tag}\u0000${source._tag === "Won" ? `${source.player}\u0000${source.deck}` : source._tag === "Quest" ? `${source.graph.depotPath}\u0000${String(source.graph.chunk).padStart(8, "0")}` : source.table}`;
  const cards = [...catalogue.cards.values()]
    .toSorted(Order.mapInput(Order.String, (card: CardDraft) => card.name))
    .map((card): GwentCard => {
      const nameStringId = card.title === undefined ? undefined : context.useKey(card.title);
      const defined = loot.items.has(card.item);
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
