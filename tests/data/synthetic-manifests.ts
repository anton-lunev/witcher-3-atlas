import type {
  ContainersFile,
  HerbsFile,
  ItemCatalogFile,
  LootFile,
  SearchFile,
  StringsFile,
} from "../../src/data/schema.ts";

// Synthetic manifests matching full-game scale and schema shapes documented in docs/data-sources.md
// and tests/extraction/real-game.test.ts (never derived from game files).
const REGIONS = [
  "white-orchard",
  "vizima",
  "velen-novigrad",
  "skellige",
  "kaer-morhen",
  "toussaint",
] as const;

const CATEGORIES = [
  "steelsword",
  "silversword",
  "armor",
  "boots",
  "gloves",
  "pants",
  "alchemy_ingredient",
  "crafting_ingredient",
  "potion",
  "oil",
  "bomb",
  "junk",
  "quest",
] as const;

const CONTAINER_KINDS = [
  "chest",
  "barrel",
  "sack",
  "crate",
  "corpse",
  "hollow-tree",
  "beehive",
  "other",
] as const;

const PIN_TYPES = [
  "RoadSign",
  "Harbor",
  "BanditCamp",
  "MonsterNest",
  "SpoilsOfWar",
  "PlaceOfPower",
  "Entrance",
  "NoticeBoard",
  "GwentPlayer",
] as const;

const MERCHANT_TYPES = ["Shopkeeper", "Blacksmith", "Armorer", "Herbalist", "Innkeeper"] as const;
const EXPANSIONS = ["base", "hearts-of-stone", "blood-and-wine"] as const;
const QUEST_TYPES = ["main", "secondary", "contract", "treasure-hunt"] as const;
const ICON = "data/items/synthetic_icon.0123456789abcdef.webp";
const GWENT_ART = "data/gwent/synthetic_card-small.0123456789abcdef.webp";
const HASH = "0123456789abcdef";

const strId = (n: number): string => String(1000000 + n);

export interface SyntheticDataset {
  readonly stringsJson: string;
  readonly itemStringsJson: string;
  readonly searchJson: string;
  readonly lootJson: string;
  readonly containersJson: string;
  readonly itemCatalogJson: string;
  readonly herbsJson: string;
}

export function buildSyntheticStringsJson(count = 10000, offset = 0): string {
  const strings: Record<string, string> = {};
  for (let i = 0; i < count; i++) {
    const id = strId(offset + i);
    const word = CATEGORIES[i % CATEGORIES.length];
    strings[id] = `Synthetic ${word} entry ${offset + i} of the Northern Realms`;
  }
  const file: typeof StringsFile.Encoded = {
    locale: "en",
    strings,
  };
  return JSON.stringify(file);
}

export function buildSyntheticSearchJson(counts?: {
  readonly pins?: number;
  readonly merchants?: number;
  readonly containers?: number;
  readonly herbs?: number;
  readonly quests?: number;
  readonly items?: number;
  readonly cards?: number;
}): string {
  const pinCount = counts?.pins ?? 1400;
  const merchantCount = counts?.merchants ?? 250;
  const containerCount = counts?.containers ?? 1400;
  const herbCount = counts?.herbs ?? 150;
  const questCount = counts?.quests ?? 400;
  const itemCount = counts?.items ?? 2000;
  const cardCount = counts?.cards ?? 175;

  const spots: Array<(typeof SearchFile.Encoded.spots)[number]> = [];
  for (let i = 0; i < pinCount; i++) {
    const region = i % REGIONS.length;
    const pinType = PIN_TYPES[i % PIN_TYPES.length]!;
    spots.push({
      _tag: "Pin",
      region,
      sel: `${REGIONS[region]}/${pinType}/pin_${i}`,
      x: (i % 200) * 12.5 - 1000,
      y: Math.floor(i / 200) * 15 - 800,
      near: strId(i % 100),
      name: strId(100 + (i % 2000)),
      pinType,
    });
  }
  const merchantStart = spots.length;
  for (let i = 0; i < merchantCount; i++) {
    const region = i % REGIONS.length;
    const pinType = MERCHANT_TYPES[i % MERCHANT_TYPES.length]!;
    spots.push({
      _tag: "Merchant",
      region,
      sel: `${REGIONS[region]}/${pinType}/merchant_${i}`,
      x: (i % 50) * 20 - 500,
      y: Math.floor(i / 50) * 20 - 500,
      near: strId(i % 100),
      name: strId(2200 + i),
      pinType,
      kinds: [pinType],
    });
  }
  const containerStart = spots.length;
  for (let i = 0; i < containerCount; i++) {
    const region = i % REGIONS.length;
    spots.push({
      _tag: "Container",
      region,
      sel: `${REGIONS[region]}/Container/cont_${i}`,
      x: (i % 100) * 11 - 500,
      y: Math.floor(i / 100) * 11 - 500,
      near: strId(i % 100),
      kind: CONTAINER_KINDS[i % CONTAINER_KINDS.length]!,
    });
  }
  const herbStart = spots.length;
  for (let i = 0; i < herbCount; i++) {
    const region = i % REGIONS.length;
    spots.push({
      _tag: "Herb",
      region,
      sel: `${REGIONS[region]}/W3Herb/herb_${i}/10/20/1`,
      x: 10 + i,
      y: 20 + i,
      near: strId(i % 100),
      name: strId(2600 + i),
      item: `herb_${i}`,
      count: 100 + (i % 500),
    });
  }

  const quests: Array<(typeof SearchFile.Encoded.quests)[number]> = [];
  for (let i = 0; i < questCount; i++) {
    quests.push({
      region: i % REGIONS.length,
      id: `q_${i}`,
      titleStringId: strId(3000 + i),
      type: QUEST_TYPES[i % QUEST_TYPES.length]!,
      expansion: EXPANSIONS[i % EXPANSIONS.length]!,
      near: strId(i % 100),
    });
  }

  const items: Array<(typeof SearchFile.Encoded.items)[number]> = [];
  for (let i = 0; i < itemCount; i++) {
    const sold =
      i % 2 === 0
        ? [merchantStart + (i % merchantCount), merchantStart + ((i + 7) % merchantCount)]
        : [];
    const found =
      i % 3 !== 0
        ? [containerStart + (i % containerCount), containerStart + ((i + 13) % containerCount)]
        : [];
    const picked = sold.length === 0 && found.length === 0 ? [herbStart + (i % herbCount)] : [];
    const mayHold = i % 5 === 0 ? [containerStart + ((i + 31) % containerCount)] : undefined;
    items.push({
      nameStringId: strId(4000 + i),
      icon: ICON,
      quality: ((i % 5) + 1) as 1 | 2 | 3 | 4 | 5,
      category: CATEGORIES[i % CATEGORIES.length]!,
      level: (i % 40) + 1,
      expansion: EXPANSIONS[i % EXPANSIONS.length]!,
      sold,
      found,
      picked,
      ...(mayHold === undefined ? {} : { mayHold }),
    });
  }

  const cardOffset = 4000 + itemCount + 500;
  const cards: Array<(typeof SearchFile.Encoded.cards)[number]> = [];
  for (let i = 0; i < cardCount; i++) {
    cards.push({
      nameStringId: strId(cardOffset + i),
      picture: GWENT_ART,
      won: [merchantStart + (i % merchantCount)],
      sold: i % 3 === 0 ? [merchantStart + ((i + 5) % merchantCount)] : [],
      found: [],
      quests: i % 10 === 0 ? [i % questCount] : [],
    });
  }

  const file: typeof SearchFile.Encoded = {
    regions: [...REGIONS],
    kinds: MERCHANT_TYPES.map((pinType, i) => ({ pinType, nameStringId: strId(2500 + i) })),
    spots,
    quests,
    items,
    cards,
    random: [merchantStart, merchantStart + 1, merchantStart + 2],
    itemLabels: {
      categories: CATEGORIES.map((category, i) => ({ category, nameStringId: strId(2550 + i) })),
      rarity: [1, 2, 3, 4, 5].map((quality) => ({
        quality: quality as 1 | 2 | 3 | 4 | 5,
        nameStringId: strId(2580 + quality),
      })),
    },
  };
  return JSON.stringify(file);
}

export function buildSyntheticLootJson(counts?: {
  readonly files?: number;
  readonly items?: number;
  readonly tables?: number;
  readonly entriesPerTable?: number;
}): string {
  const fileCount = counts?.files ?? 163;
  const itemCount = counts?.items ?? 2620;
  const tableCount = counts?.tables ?? 1963;
  const entriesPerTable = counts?.entriesPerTable ?? 7;

  const files = Array.from({ length: fileCount }, (_, i) => ({
    bundle: "content0.bundle",
    depotPath: `gameplay/items/def_loot_${i}.xml`,
    contentHash: HASH,
  }));

  const items: Array<(typeof LootFile.Encoded.items)[number]> = [];
  for (let i = 0; i < itemCount; i++) {
    items.push({
      id: `item_${i}`,
      nameStringId: strId(4000 + (i % 2000)),
      category: CATEGORIES[i % CATEGORIES.length]!,
      quality: ((i % 5) + 1) as 1 | 2 | 3 | 4 | 5,
      quest: i % 20 === 0,
      icon: ICON,
    });
  }

  const tables: Array<(typeof LootFile.Encoded.tables)[number]> = [];
  for (let i = 0; i < tableCount; i++) {
    const entries: Array<(typeof LootFile.Encoded.tables)[number]["entries"][number]> = [];
    for (let j = 0; j < entriesPerTable; j++) {
      const odds =
        j === 0
          ? ({ _tag: "Guaranteed" } as const)
          : j % 3 === 0
            ? ({ _tag: "Stated", value: 25 } as const)
            : ({ _tag: "Pool" } as const);
      entries.push({
        item: `item_${(i * 3 + j) % itemCount}`,
        quantity: { min: 1, max: (j % 3) + 1 },
        odds,
      });
    }
    tables.push({
      id: `table_${i}`,
      rolls: { min: 1, max: 3 },
      entries,
      source: i % fileCount,
      giver: i % 3 === 0 ? { _tag: "Shop" } : { _tag: "Container" },
    });
  }

  const file: typeof LootFile.Encoded = {
    files,
    items,
    tables,
    labels: {
      requiredLevel: strId(2590),
      weight: strId(2591),
      rarity: [1, 2, 3, 4, 5].map((quality) => ({
        quality: quality as 1 | 2 | 3 | 4 | 5,
        nameStringId: strId(2580 + quality),
      })),
    },
    quests: Array.from({ length: 300 }, (_, i) => ({
      id: `q_${i}`,
      titleStringId: strId(3000 + i),
    })),
  };
  return JSON.stringify(file);
}

export function buildSyntheticContainersJson(counts?: {
  readonly layers?: number;
  readonly templates?: number;
  readonly floors?: number;
  readonly containers?: number;
}): string {
  const layerCount = counts?.layers ?? 300;
  const templateCount = counts?.templates ?? 500;
  const floorCount = counts?.floors ?? 150;
  const containerCount = counts?.containers ?? 10104;

  const layers = Array.from({ length: layerCount }, (_, i) => ({
    bundle: "content0.bundle",
    depotPath: `levels/novigrad/layer_${i}.w2l`,
    contentHash: HASH,
  }));

  const templates = Array.from({ length: templateCount }, (_, i) => ({
    path: `gameplay/containers/chest_${i}.w2ent`,
    params: [
      {
        tables: [{ table: `table_${i % 1963}`, chance: 50 }],
        alwaysPresent: i % 4 === 0,
      },
    ],
    nameStringId: strId(8000 + i),
  }));

  const floors = Array.from({ length: floorCount }, (_, i) => ({
    interior: `int_${i}`,
    floor: `int_${i}.0`,
  }));

  const containers: Array<(typeof ContainersFile.Encoded.containers)[number]> = [];
  for (let i = 0; i < containerCount; i++) {
    containers.push({
      id: `velen-novigrad/cont_${i}`,
      sourceTag: `C0000000-00000000-00000000-${String(i).padStart(8, "0")}`,
      className: "W3Container",
      kind: CONTAINER_KINDS[i % CONTAINER_KINDS.length]!,
      position: {
        x: (i % 500) * 4 - 1000,
        y: Math.floor(i / 500) * 4 - 1000,
        z: 1.5,
      },
      template: i % templateCount,
      ...(i % 10 === 0 ? { floor: i % floorCount } : {}),
      source: { layer: i % layerCount, chunk: i % 64 },
    });
  }

  const file: typeof ContainersFile.Encoded = {
    region: "velen-novigrad",
    layers,
    templates,
    floors,
    containers,
  };
  return JSON.stringify(file);
}

export function buildSyntheticItemCatalogJson(itemCount = 4900, questCount = 300): string {
  const items: Array<(typeof ItemCatalogFile.Encoded.items)[number]> = [];
  for (let i = 0; i < itemCount; i++) {
    items.push({
      id: `cat_item_${i}`,
      nameStringId: strId(i < 2000 ? 4000 + i : 10000 + (i - 2000)),
      category: CATEGORIES[i % CATEGORIES.length]!,
      quality: ((i % 5) + 1) as 1 | 2 | 3 | 4 | 5,
      icon: ICON,
      level: (i % 40) + 1,
      ...(i < 2000 ? { onMap: true as const } : { rewardOf: [`q_${i % questCount}`] }),
    });
  }
  const quests = Array.from({ length: questCount }, (_, i) => ({
    id: `q_${i}`,
    titleStringId: strId(3000 + i),
  }));
  const file: typeof ItemCatalogFile.Encoded = { items, quests };
  return JSON.stringify(file);
}

export function buildSyntheticHerbsJson(kindCount = 31, totalPoints = 16606): string {
  const perKind = Math.floor(totalPoints / kindCount);
  const remainder = totalPoints - perKind * kindCount;
  const kinds = Array.from({ length: kindCount }, (_, i) => ({
    item: `herb_${i}`,
    nameStringId: strId(2600 + i),
    tables: [`table_${i}`],
    templates: [`gameplay/containers/herbs/herb_${i}.w2ent`],
    count: perKind + (i === 0 ? remainder : 0),
  }));
  const x: Array<number> = [];
  const y: Array<number> = [];
  const z: Array<number> = [];
  const tags: Array<string> = [];
  for (let i = 0; i < totalPoints; i++) {
    x.push((i % 400) * 5 - 1000);
    y.push(Math.floor(i / 400) * 5 - 1000);
    z.push(1.25);
    tags.push(`H0000000-00000000-00000000-${String(i).padStart(8, "0")}`);
  }
  const file: typeof HerbsFile.Encoded = {
    region: "velen-novigrad",
    kinds,
    floors: [],
    points: { x, y, z },
    inside: [],
    tags,
  };
  return JSON.stringify(file);
}

export function buildSyntheticDataset(): SyntheticDataset {
  return {
    stringsJson: buildSyntheticStringsJson(10000, 0),
    itemStringsJson: buildSyntheticStringsJson(3500, 10000),
    searchJson: buildSyntheticSearchJson(),
    lootJson: buildSyntheticLootJson(),
    containersJson: buildSyntheticContainersJson(),
    itemCatalogJson: buildSyntheticItemCatalogJson(),
    herbsJson: buildSyntheticHerbsJson(),
  };
}
