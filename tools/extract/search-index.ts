import { Order } from "effect";
import { containerId } from "../../src/data/catalog.ts";
import { contentsOf } from "../../src/data/loot-contents.ts";
import { isRandomCard } from "../../src/gwent/random.ts";
import {
  type BestiaryFile,
  type ContainersFile,
  type Feature,
  type FeatureId,
  type FloorId,
  type GwentFile,
  type HerbsFile,
  type ItemDetailsFile,
  type ItemFacts,
  type LootFile,
  type MerchantId,
  type MerchantsFile,
  type MonstersFile,
  type QuestIndex,
  type QuestLocation,
  type RegionId,
  type SearchFile,
  type SearchCard,
  type SearchItem,
  type SearchMonster,
  type SearchQuest,
  type SearchSpot,
  type StringId,
  type WorldPoint,
} from "../../src/data/schema.ts";

/** One region's shipped files, decoded. */
export interface SearchRegion {
  readonly id: RegionId;
  readonly features: ReadonlyArray<Feature>;
  readonly quests?: QuestIndex | undefined;
  readonly merchants?: MerchantsFile | undefined;
  /** The notable containers: their guaranteed items are searchable. */
  readonly featured?: ContainersFile | undefined;
  /** Every container: the ones a Gwent card's table names are where the card is found. */
  readonly containers?: ContainersFile | undefined;
  readonly herbs?: HerbsFile | undefined;
  readonly monsters?: MonstersFile | undefined;
}

export interface SearchSources {
  readonly regions: ReadonlyArray<SearchRegion>;
  readonly loot?: LootFile | undefined;
  readonly gwent?: GwentFile | undefined;
  /** The item tooltip shards: a diagram's or formula's `craft` is where its item is crafted from. */
  readonly details?: ReadonlyArray<ItemDetailsFile> | undefined;
  readonly bestiary?: BestiaryFile | undefined;
}

/**
 * How an item is had: the merchants who sell it, what always holds it, the herbs it grows on, and
 * the pinned containers whose random tables may give it.
 */
interface Places {
  readonly sold: Set<number>;
  readonly found: Set<number>;
  readonly picked: Set<number>;
  readonly mayHold: Set<number>;
}
const PLACE_KINDS = ["sold", "found", "picked", "mayHold"] as const satisfies ReadonlyArray<
  keyof Places
>;
const noPlaces = (): Places => ({
  sold: new Set(),
  found: new Set(),
  picked: new Set(),
  mayHold: new Set(),
});

/** Signposts and harbours: the game's named places, which every result is placed by. */
const PLACE_PINS = new Set(["RoadSign", "Harbor"]);
/** A harbour this close to a signpost of its name is the same destination (`docs/ui.md` section 7.6). */
const SAME_DESTINATION_METRES = 500;

const round = (metres: number): number => Math.round(metres * 10) / 10;

function startPoint(location: QuestLocation): WorldPoint | undefined {
  switch (location._tag) {
    case "Point":
      return location.position;
    case "SearchArea":
      return location.centre;
    case "MobileTarget":
      return location.knownPositions[0];
    case "ConditionalTarget":
      return startPoint(location.target);
    case "Unresolved":
      return undefined;
  }
}

interface Place {
  readonly name: StringId;
  readonly x: number;
  readonly y: number;
}

function nearest(
  places: ReadonlyArray<Place>,
  at: WorldPoint,
  own?: StringId,
): StringId | undefined {
  let best: Place | undefined;
  let bestDistance = Infinity;
  for (const place of places) {
    if (place.name === own) continue;
    const distance = Math.hypot(place.x - at.x, place.y - at.y);
    if (distance < bestDistance) {
      best = place;
      bestDistance = distance;
    }
  }
  return best?.name;
}

const sameDestination = (one: Feature, other: Feature): boolean =>
  one.nameStringId === other.nameStringId &&
  Math.hypot(one.position.x - other.position.x, one.position.y - other.position.y) <
    SAME_DESTINATION_METRES;

const byPinType = Order.mapInput(
  Order.String,
  (kind: { readonly pinType: string }) => kind.pinType,
);

/**
 * The search index of `sources` (docs/data-sources.md, Search index): per region in the given
 * order, its pins, merchants, notable containers and herb kinds as spots, then its quests; the
 * items that a merchant sells, a notable container always holds or a herb gives, one per name;
 * and the Gwent cards that someone gives. A Gwent player whose pin its merchant's stands in for
 * is the merchant, and a harbour beside a signpost of its name is the signpost. Each spot names
 * the nearest signpost or harbour other than itself.
 */
export function searchIndex(sources: SearchSources): SearchFile {
  const spots: Array<SearchSpot> = [];
  const quests: Array<SearchQuest> = [];
  const questAt = new Map<string, number>();
  const pinAt = new Map<FeatureId, number>();
  const merchantAt = new Map<MerchantId, number>();
  const itemPlaces = new Map<string, Places>();
  const cardFound = new Map<string, Set<number>>();
  const kinds = new Map<string, StringId>();
  const paired = new Map<FeatureId, ReadonlyArray<MerchantId>>();
  for (const player of sources.gwent?.players ?? []) {
    for (const { feature, merchant } of player.merchants ?? []) {
      paired.set(feature, [...(paired.get(feature) ?? []), merchant]);
    }
  }
  const cardTables = new Set(
    sources.gwent?.cards.flatMap((card) =>
      card.sources.flatMap((source) => (source._tag === "Container" ? [source.table] : [])),
    ),
  );
  const giveItem = (item: string, how: keyof Places, spot: number) => {
    const known = itemPlaces.get(item) ?? noPlaces();
    itemPlaces.set(item, known);
    known[how].add(spot);
  };
  const tables = new Map(sources.loot?.tables.map((table) => [table.id, table]));

  sources.regions.forEach((region, regionIndex) => {
    const places = region.features.flatMap((feature): ReadonlyArray<Place> =>
      feature.nameStringId !== undefined && PLACE_PINS.has(feature.pinType)
        ? [{ name: feature.nameStringId, x: feature.position.x, y: feature.position.y }]
        : [],
    );
    const placed = (
      at: WorldPoint | undefined,
      floor: FloorId | undefined,
      name: StringId | undefined,
    ) => {
      const near = at === undefined ? undefined : nearest(places, at, name);
      return {
        region: regionIndex,
        ...(at === undefined ? {} : { x: round(at.x), y: round(at.y) }),
        ...(floor === undefined ? {} : { floor }),
        ...(near === undefined ? {} : { near }),
        ...(name === undefined ? {} : { name }),
      };
    };
    const signposts = region.features.filter(
      (feature) => feature.pinType === "RoadSign" && feature.nameStringId !== undefined,
    );
    for (const feature of region.features) {
      if (paired.has(feature.id)) continue;
      if (
        feature.pinType === "Harbor" &&
        signposts.some((signpost) => sameDestination(signpost, feature))
      ) {
        continue;
      }
      pinAt.set(feature.id, spots.length);
      spots.push({
        _tag: "Pin",
        sel: feature.id,
        pinType: feature.pinType,
        ...placed(feature.position, feature.floorId, feature.nameStringId),
      });
    }

    const merchants = region.merchants;
    for (const kind of merchants?.pinTypes ?? []) {
      if (kind.nameStringId !== undefined && !kinds.has(kind.pinType)) {
        kinds.set(kind.pinType, kind.nameStringId);
      }
    }
    for (const merchant of merchants?.merchants ?? []) {
      const phases = [merchant, ...merchant.alternatives];
      const index = phases.findIndex(({ location }) => location._tag !== "Unresolved");
      const phase = phases[index] ?? merchant;
      const at =
        phase.location._tag === "EncounterArea"
          ? phase.location.centre
          : phase.location._tag === "Unresolved"
            ? undefined
            : phase.location.position;
      const spot = spots.length;
      merchantAt.set(merchant.id, spot);
      spots.push({
        _tag: "Merchant",
        sel: (index > 0 ? `${merchant.id}/phase/${index}` : merchant.id) as string as FeatureId,
        pinType: merchant.pinType,
        kinds: merchant.pinTypes,
        ...placed(at, phase.interior?.floorId, merchant.nameStringId),
      });
      for (const table of merchant.stock) {
        for (const entry of tables.get(table)?.entries ?? []) {
          if (entry.quantity.max > 0) giveItem(entry.item, "sold", spot);
        }
      }
    }

    const containerSpot = (
      file: ContainersFile,
      container: ContainersFile["containers"][number],
    ) => {
      const sel = container.pins?.[0] ?? containerId(file.region, container.id);
      const known = pinAt.get(sel);
      if (known !== undefined) return known;
      const floor = container.floor === undefined ? undefined : file.floors[container.floor]?.floor;
      pinAt.set(sel, spots.length);
      spots.push({
        _tag: "Container",
        sel,
        kind: container.kind,
        ...placed(container.position, floor, file.templates[container.template]?.nameStringId),
      });
      return spots.length - 1;
    };
    const featured = region.featured;
    for (const container of featured?.containers ?? []) {
      const items = (container.notable ?? []).flatMap((rule) =>
        rule._tag === "GuaranteedTreasure" ? rule.entries.map(({ item }) => item) : [],
      );
      if (featured === undefined || items.length === 0) continue;
      const spot = containerSpot(featured, container);
      for (const item of items) giveItem(item, "found", spot);
    }
    // A container a nest or treasure pin owns holds what its tables always give and may hold what
    // they can draw, by the item view's own rule (`contentsOf`); a hollow tree's or beehive's pin
    // links its container by another rule and is no place to look for loot.
    for (const container of featured?.containers ?? []) {
      const owned = container.notable?.some((rule) => rule._tag === "PinnedByGame") === true;
      if (featured === undefined || !owned) continue;
      const contents = contentsOf({ container, file: featured }, tables);
      const guaranteed = [
        ...contents.guaranteed,
        ...contents.placed.flatMap(({ entries }) => entries),
      ];
      const may = [...contents.possible, ...contents.pools.flatMap(({ entries }) => entries)];
      if (guaranteed.length + may.length === 0) continue;
      const spot = containerSpot(featured, container);
      for (const entry of guaranteed) giveItem(entry.item, "found", spot);
      for (const entry of may) giveItem(entry.item, "mayHold", spot);
    }
    const full = region.containers;
    for (const container of full?.containers ?? []) {
      const template = full?.templates[container.template];
      const named = template?.params.flatMap((param) =>
        param.tables.flatMap(({ table }) => (cardTables.has(table) ? [table] : [])),
      );
      if (full === undefined || named === undefined || named.length === 0) continue;
      const spot = containerSpot(full, container);
      for (const table of named) {
        const known = cardFound.get(table);
        if (known === undefined) cardFound.set(table, new Set([spot]));
        else known.add(spot);
      }
    }

    const herbs = region.herbs;
    let row = 0;
    const inside = new Map(herbs?.inside);
    for (const kind of herbs?.kinds ?? []) {
      const first = row;
      row += kind.count;
      const x = herbs?.points.x[first];
      const y = herbs?.points.y[first];
      const z = herbs?.points.z[first];
      if (herbs === undefined || x === undefined || y === undefined || z === undefined) continue;
      const floorIndex = inside.get(first);
      const floor = floorIndex === undefined ? undefined : herbs.floors[floorIndex]?.floor;
      giveItem(kind.item, "picked", spots.length);
      spots.push({
        _tag: "Herb",
        sel: `${herbs.region}/W3Herb/${kind.item}/${x}/${y}/${z}` as string as FeatureId,
        item: kind.item,
        count: kind.count,
        ...placed({ x, y }, floor, kind.nameStringId),
      });
    }

    for (const quest of region.quests?.quests ?? []) {
      if (questAt.has(quest.id)) continue;
      // A quest with no start on the map is placed by its first objective that has a point.
      const at = [
        ...quest.starts.map(({ location }) => location),
        ...quest.objectives
          .toSorted(
            Order.combine(
              Order.mapInput(Order.Number, ({ playOrder }) => playOrder ?? Infinity),
              Order.mapInput(Order.Number, ({ order }) => order),
            ),
          )
          .flatMap(({ locations }) => locations),
      ]
        .map(startPoint)
        .find(Boolean);
      const near = at === undefined ? undefined : nearest(places, at);
      questAt.set(quest.id, quests.length);
      quests.push({
        region: regionIndex,
        id: quest.id,
        titleStringId: quest.titleStringId,
        type: quest.type,
        expansion: quest.expansion,
        ...(quest.part === undefined ? {} : { part: quest.part }),
        ...(near === undefined ? {} : { near }),
      });
    }
  });

  const cardItems = new Set(sources.gwent?.cards.flatMap((card) => card.item ?? []));
  const ascending = (values: Iterable<number>) => [...new Set(values)].toSorted(Order.Number);
  const byName = new Map<StringId, { first: LootFile["items"][number]; places: Places }>();
  for (const item of sources.loot?.items ?? []) {
    const given = itemPlaces.get(item.id);
    if (item.nameStringId === undefined || given === undefined || cardItems.has(item.id)) continue;
    const known = byName.get(item.nameStringId);
    if (known === undefined) {
      byName.set(item.nameStringId, { first: item, places: given });
      continue;
    }
    for (const how of PLACE_KINDS) for (const spot of given[how]) known.places[how].add(spot);
  }
  // What a diagram or formula with a place crafts is crafted from it, so an item only crafted
  // gets a row too; the diagrams are rows of their own, named here by index.
  const lootNames = new Map(sources.loot?.items.map((item) => [item.id, item.nameStringId]));
  const rows = [...byName.keys()];
  const rowOf = new Map(rows.map((name, at) => [name, at]));
  const craftedFrom = new Map<StringId, Set<number>>();
  const craftedLook = new Map<StringId, Pick<SearchItem, "icon" | "quality">>();
  for (const file of sources.details ?? []) {
    for (const detail of file.items) {
      const crafted = detail.craft?.crafted;
      const diagramName = lootNames.get(detail.id);
      const diagram = diagramName === undefined ? undefined : rowOf.get(diagramName);
      if (crafted?.nameStringId === undefined || diagram === undefined) continue;
      if (crafted.nameStringId === diagramName || cardItems.has(crafted.item)) continue;
      const known = craftedFrom.get(crafted.nameStringId);
      if (known === undefined) craftedFrom.set(crafted.nameStringId, new Set([diagram]));
      else known.add(diagram);
      if (!byName.has(crafted.nameStringId) && !craftedLook.has(crafted.nameStringId)) {
        craftedLook.set(crafted.nameStringId, {
          ...(crafted.icon === undefined ? {} : { icon: crafted.icon }),
          ...(crafted.quality === undefined ? {} : { quality: crafted.quality }),
        });
      }
    }
  }
  const withCrafts = (nameStringId: StringId): Partial<Pick<SearchItem, "crafted">> => {
    const diagrams = craftedFrom.get(nameStringId);
    return diagrams === undefined ? {} : { crafted: ascending(diagrams) };
  };
  // What the Items tab filters by (docs/ui.md section 6.25), from the tooltips of every item of a
  // name, or of the craft that is an item's only source.
  const factsById = new Map<string, ItemDetailsFile["items"][number]>();
  const craftedFacts = new Map<StringId, ItemFacts>();
  const categoryWords = new Map<string, StringId>();
  const noteWord = (facts: ItemFacts | undefined) => {
    if (facts?.category !== undefined && facts.typeStringId !== undefined)
      if (!categoryWords.has(facts.category)) categoryWords.set(facts.category, facts.typeStringId);
  };
  for (const file of sources.details ?? []) {
    for (const detail of file.items) {
      factsById.set(detail.id, detail);
      noteWord(detail);
      const crafted = detail.craft?.crafted;
      noteWord(crafted?.facts);
      if (crafted?.nameStringId !== undefined && crafted.facts !== undefined)
        if (!craftedFacts.has(crafted.nameStringId))
          craftedFacts.set(crafted.nameStringId, crafted.facts);
    }
  }
  const namesakes = new Map<StringId, Array<LootFile["items"][number]>>();
  for (const item of sources.loot?.items ?? []) {
    if (item.nameStringId === undefined) continue;
    namesakes.set(item.nameStringId, [...(namesakes.get(item.nameStringId) ?? []), item]);
  }
  const browseOf = (nameStringId: StringId): Partial<SearchItem> => {
    const namesakesOf = namesakes.get(nameStringId) ?? [];
    const own = namesakesOf.flatMap((item) => {
      const detail = factsById.get(item.id);
      if (detail === undefined) return [];
      const levels = detail.craft?.crafted.facts ?? detail;
      return [
        {
          category: detail.category ?? item.category,
          level: levels.level,
          levelMax: levels.levelMax ?? levels.level,
          setTag: levels.setTag ?? detail.setTag,
          expansion: detail.expansion,
        },
      ];
    });
    const crafted = craftedFacts.get(nameStringId);
    const all =
      own.length > 0
        ? own
        : crafted !== undefined
          ? [{ ...crafted, levelMax: crafted.levelMax ?? crafted.level }]
          : namesakesOf.slice(0, 1).map(({ category }) => ({
              category,
              level: undefined,
              levelMax: undefined,
              setTag: undefined,
              expansion: undefined,
            }));
    const first = all[0];
    if (first === undefined) return {};
    const levels = all.flatMap(({ level }) => level ?? []);
    const highs = all.flatMap(({ levelMax }) => levelMax ?? []);
    const level = levels.length === 0 ? undefined : Math.min(...levels);
    const levelMax = highs.length === 0 ? undefined : Math.max(...highs);
    const setTag = all.find((each) => each.setTag !== undefined)?.setTag;
    return {
      ...(first.category === undefined ? {} : { category: first.category }),
      ...(level === undefined ? {} : { level }),
      ...(levelMax === undefined || levelMax === level ? {} : { levelMax }),
      ...(setTag === undefined ? {} : { setTag }),
      ...(first.expansion === undefined ? {} : { expansion: first.expansion }),
    };
  };
  // A place that always holds an item is no "may" for it.
  const mayHoldOf = (places: Places): Partial<Pick<SearchItem, "mayHold">> => {
    const may = [...places.mayHold].filter((spot) => !places.found.has(spot));
    return may.length === 0 ? {} : { mayHold: ascending(may) };
  };
  const items = [
    ...[...byName].map(([nameStringId, { first, places }]): SearchItem => ({
      nameStringId,
      ...(first.icon === undefined ? {} : { icon: first.icon }),
      ...(first.quality === undefined ? {} : { quality: first.quality }),
      ...browseOf(nameStringId),
      sold: ascending(places.sold),
      found: ascending(places.found),
      picked: ascending(places.picked),
      ...withCrafts(nameStringId),
      ...mayHoldOf(places),
    })),
    ...[...craftedLook].map(([nameStringId, look]): SearchItem => ({
      nameStringId,
      ...look,
      ...browseOf(nameStringId),
      sold: [],
      found: [],
      picked: [],
      ...withCrafts(nameStringId),
    })),
  ];
  // A New Game+ diagram is found in the containers that hold its base diagram, which the game
  // swaps it in for (docs/data-sources.md, Search index).
  const lootById = new Map(sources.loot?.items.map((item) => [item.id, item]));
  for (const { item, base } of sources.loot?.ngPlus ?? []) {
    const swapped = lootById.get(item);
    const baseName = lootById.get(base)?.nameStringId;
    const baseRow = baseName === undefined ? undefined : rowOf.get(baseName);
    const places = baseName === undefined ? undefined : byName.get(baseName)?.places;
    if (swapped?.nameStringId === undefined || baseRow === undefined || places === undefined)
      continue;
    if (byName.has(swapped.nameStringId)) continue;
    const found = ascending(places.found);
    const may = mayHoldOf(places);
    if (found.length === 0 && may.mayHold === undefined) continue;
    items.push({
      nameStringId: swapped.nameStringId,
      ...(swapped.icon === undefined ? {} : { icon: swapped.icon }),
      ...(swapped.quality === undefined ? {} : { quality: swapped.quality }),
      ...browseOf(swapped.nameStringId),
      sold: [],
      found,
      picked: [],
      ...may,
      ngPlusOf: baseRow,
    });
  }
  const usedCategories = new Set(items.flatMap(({ category }) => category ?? []));
  const rarity = sources.loot?.labels?.rarity ?? [];

  const players = new Map(sources.gwent?.players.map((player) => [player.id, player]));
  const playerSpots = (features: ReadonlyArray<FeatureId>): ReadonlyArray<number> =>
    features.flatMap((feature) => {
      const merchants = paired.get(feature) ?? [];
      const at =
        merchants.length === 0 ? [pinAt.get(feature)] : merchants.map((id) => merchantAt.get(id));
      return at.flatMap((spot) => spot ?? []);
    });
  const cards = (sources.gwent?.cards ?? []).flatMap((card): ReadonlyArray<SearchCard> => {
    if (card.nameStringId === undefined) return [];
    const won: Array<number> = [];
    const sold: Array<number> = [];
    const found: Array<number> = [];
    const given: Array<number> = [];
    for (const source of card.sources) {
      switch (source._tag) {
        case "Won":
          won.push(...playerSpots(players.get(source.player)?.features ?? []));
          break;
        case "Stock":
          sold.push(...source.merchants.flatMap((id) => merchantAt.get(id) ?? []));
          break;
        case "Container":
          found.push(...(cardFound.get(source.table) ?? []));
          break;
        case "Quest": {
          const quest = source.quest === undefined ? undefined : questAt.get(source.quest);
          if (quest !== undefined) given.push(quest);
          break;
        }
      }
    }
    const random = isRandomCard(card);
    if (won.length + sold.length + found.length + given.length === 0 && !random) return [];
    return [
      {
        nameStringId: card.nameStringId,
        ...(card.picture === undefined ? {} : { picture: card.picture.small }),
        won: ascending(won),
        sold: ascending(sold),
        found: ascending(found),
        quests: ascending(given),
        ...(random ? { random: true as const } : {}),
      },
    ];
  });

  const random = (sources.gwent?.players ?? []).flatMap((player) =>
    player.games.some((game) => game.randomReward) ? playerSpots(player.features) : [],
  );

  return {
    regions: sources.regions.map(({ id }) => id),
    ...(sources.bestiary === undefined
      ? {}
      : { monsters: monsterRows(sources.bestiary, sources.regions) }),
    kinds: [...kinds]
      .map(([pinType, nameStringId]) => ({ pinType, nameStringId }))
      .toSorted(byPinType),
    spots,
    quests,
    items,
    cards,
    random: ascending(random),
    ...(sources.details === undefined || sources.details.length === 0
      ? {}
      : {
          itemLabels: {
            categories: [...categoryWords]
              .filter(([category]) => usedCategories.has(category))
              .toSorted(([one], [other]) => Order.String(one, other))
              .map(([category, nameStringId]) => ({ category, nameStringId })),
            rarity,
          },
        }),
  };
}

// One row per named entry, in the bestiary's order: how many spawns of each region list it.
function monsterRows(
  bestiary: BestiaryFile,
  regions: ReadonlyArray<SearchRegion>,
): ReadonlyArray<SearchMonster> {
  const counts = new Map<string, Map<number, number>>();
  for (const [region, { monsters }] of regions.entries()) {
    for (const spawn of monsters?.spawns ?? []) {
      for (const entry of new Set(spawn.entries.map(({ entry }) => entry))) {
        const byRegion = counts.get(entry) ?? new Map<number, number>();
        counts.set(entry, byRegion.set(region, (byRegion.get(region) ?? 0) + 1));
      }
    }
  }
  return bestiary.entries.flatMap(({ id, nameStringId, icon }): ReadonlyArray<SearchMonster> =>
    nameStringId === undefined
      ? []
      : [
          {
            entry: id,
            nameStringId,
            ...(icon === undefined ? {} : { icon }),
            spawns: [...(counts.get(id) ?? [])]
              .toSorted(([one], [other]) => one - other)
              .map(([region, count]) => ({ region, count })),
          },
        ],
  );
}
