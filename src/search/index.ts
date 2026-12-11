import i18next from "i18next";
import MiniSearch from "minisearch";
import { containerTitle } from "../data/catalog.ts";
import { namedItemText, pinTypeLabel, plainGameText, regionName, textOf } from "../data/names.ts";
import { formatNumber } from "../i18n/numbers.ts";
import type {
  AtlasEntry,
  ItemIconFile,
  GwentArtFile,
  LegendFile,
  QuestType,
  RegionId,
  SearchFile,
  SearchQuest,
  SearchSpot,
  StringId,
  StringsFile,
} from "../data/schema.ts";
import { fold, tokenize } from "./normalize.ts";

// docs/ui.md section 6.4: each group shows this many results until its Show all is chosen.
export const GROUP_PREVIEW = 5;

export const SEARCH_GROUPS = ["places", "quests", "people", "items", "cards"] as const;
export type SearchGroup = (typeof SEARCH_GROUPS)[number];

export type SearchTarget =
  | { readonly kind: "region"; readonly region: RegionId }
  | { readonly kind: "quest"; readonly region: RegionId; readonly quest: SearchQuest }
  | { readonly kind: "spot"; readonly region: RegionId; readonly spot: SearchSpot };

// An item row opens a list of the item's places rather than a place.
export interface ItemTarget {
  readonly kind: "item";
  readonly item: number;
}

// The map's centre, in metres.
export interface ViewCentre {
  readonly x: number;
  readonly y: number;
}

export type SearchIcon =
  | { readonly kind: "pin"; readonly pinType: string }
  | { readonly kind: "item"; readonly file: ItemIconFile | undefined; readonly quality?: number }
  | { readonly kind: "card"; readonly file: GwentArtFile | undefined }
  | { readonly kind: "region" };

export interface SearchRow {
  // Unique among all rows: the option's value.
  readonly key: string;
  readonly name: string;
  // What the row is, where it is: "Sold by Hattori · near Hierarch Square · Novigrad".
  readonly detail: string;
  readonly icon: SearchIcon;
  readonly target: SearchTarget | ItemTarget;
}

export type SearchResults = ReadonlyMap<SearchGroup, ReadonlyArray<SearchRow>>;

export interface SearchIndex {
  readonly size: number;
  search(query: string, current?: RegionId): SearchResults;
  // A row by its key, for an agent that names one the list does not show.
  row(key: string, current?: RegionId): SearchRow | undefined;
  // An item row's places: the current region's first, nearest `centre` first; undefined for any
  // other row.
  places(
    key: string,
    current?: RegionId,
    centre?: ViewCentre,
  ): ReadonlyArray<SearchRow> | undefined;
  // A row an agent names by its pin id, its key, its option's name, or a name no other row has.
  find(text: string, current?: RegionId): SearchRow | undefined;
}

interface SearchDocument {
  readonly id: string;
  readonly text: string;
  readonly aliases?: string;
  readonly length: number;
  readonly region?: number;
}

type Giving = "sold" | "won" | "found" | "picked";

// Extra search words per pin type, English only; other locales fall back to it.
const PIN_SEARCH_WORDS = new Map<string, () => string>([
  ["Beehive", () => i18next.t("search.words.beehive")],
]);

const QUEST_TYPES = {
  main: "quests.type.main",
  secondary: "quests.type.secondary",
  contract: "quests.type.contract",
  "treasure-hunt": "quests.type.treasureHunt",
} as const satisfies Record<QuestType, string>;

// Quest-available pins: the quest's start, by expansion (src/quests/model.ts).
const QUEST_PINS = {
  base: "QuestAvailable",
  "hearts-of-stone": "QuestAvailableHoS",
  "blood-and-wine": "QuestAvailableBaW",
} as const;

export interface SearchData {
  readonly file: SearchFile;
  readonly strings: StringsFile | undefined;
  readonly legend: LegendFile | undefined;
  readonly entry: AtlasEntry | undefined;
}

const game = (strings: StringsFile | undefined, id: StringId | undefined): string | undefined => {
  const text = textOf(strings, id);
  return text === undefined ? undefined : plainGameText(text);
};

class MiniSearchIndex implements SearchIndex {
  readonly #data: SearchData;
  readonly #index: MiniSearch<SearchDocument>;
  readonly #regionIds: ReadonlyArray<RegionId>;

  constructor(data: SearchData) {
    this.#data = data;
    const { file, strings, entry } = data;
    this.#regionIds = file.regions;
    this.#index = new MiniSearch<SearchDocument>({
      fields: ["text", "aliases"],
      storeFields: ["length", "region"],
      tokenize: (text) => [...tokenize(text)],
      processTerm: (term) => fold(term) || null,
      searchOptions: {
        prefix: true,
        combineWith: "AND",
        fuzzy: (term) => (term.length < 4 ? false : term.length < 6 ? 1 : 2),
        weights: { fuzzy: 0.2, prefix: 0.6 },
        boost: { aliases: 0.65 },
      },
    });
    const documents: Array<SearchDocument> = [];
    const add = (id: string, text: string | undefined, aliases?: string, region?: number) => {
      if (text === undefined || text === "") return;
      documents.push({
        id,
        text,
        length: text.length,
        ...(aliases === undefined || aliases === "" ? {} : { aliases }),
        ...(region === undefined ? {} : { region }),
      });
    };
    for (const region of entry?.regions ?? []) {
      const at = file.regions.indexOf(region.id);
      add(
        `region:${region.id}`,
        regionName(region, strings),
        undefined,
        at === -1 ? undefined : at,
      );
    }
    file.spots.forEach((spot, at) => {
      if (spot._tag === "Pin" || spot._tag === "Merchant") {
        add(`spot:${at}`, this.#spotName(spot), this.#spotAliases(spot), spot.region);
      }
    });
    file.quests.forEach((quest, at) =>
      add(`quest:${at}`, game(strings, quest.titleStringId), undefined, quest.region),
    );
    file.items.forEach((item, at) => add(`item:${at}`, namedItemText(strings, item.nameStringId)));
    file.cards.forEach((card, at) => add(`card:${at}`, game(strings, card.nameStringId)));
    this.#index.addAll(documents);
  }

  get size(): number {
    return this.#index.documentCount;
  }

  #spotName(spot: SearchSpot): string {
    const { strings, legend } = this.#data;
    const own = game(strings, spot.name);
    switch (spot._tag) {
      case "Pin":
        return own ?? pinTypeLabel(spot.pinType, strings, legend);
      case "Merchant":
        return own ?? this.#kindName(spot.pinType);
      case "Container":
        return containerTitle(spot.kind, spot.name, strings);
      case "Herb":
        return own ?? spot.item;
    }
  }

  // A named pin's type and a merchant's trades, when they say more than its name.
  #spotKind(spot: SearchSpot): string | undefined {
    const { strings, legend } = this.#data;
    const name = this.#spotName(spot);
    const kinds =
      spot._tag === "Merchant"
        ? [...new Set(spot.kinds.map((kind) => this.#kindName(kind)))]
        : spot._tag === "Pin" && spot.name !== undefined
          ? [pinTypeLabel(spot.pinType, strings, legend)]
          : [];
    const told = kinds.filter((kind) => kind !== name);
    return told.length === 0 ? undefined : told.join(", ");
  }

  // Words that find a pin without showing on its row, such as "hive" for a pin the game names by its honeycomb.
  #spotAliases(spot: SearchSpot): string | undefined {
    const kind = this.#spotKind(spot);
    const words = spot._tag === "Pin" ? PIN_SEARCH_WORDS.get(spot.pinType)?.() : undefined;
    return [kind, words].filter((part) => part !== undefined).join(", ") || undefined;
  }

  #kindName(pinType: string): string {
    const id = this.#data.file.kinds.find((kind) => kind.pinType === pinType)?.nameStringId;
    return (
      game(this.#data.strings, id) ?? pinTypeLabel(pinType, this.#data.strings, this.#data.legend)
    );
  }

  #regionName(index: number): string {
    const id = this.#regionIds[index];
    const listed = this.#data.entry?.regions.find((region) => region.id === id);
    return listed === undefined ? (id ?? "") : regionName(listed, this.#data.strings);
  }

  #where(how: string | undefined, near: StringId | undefined, region: number): string {
    const place = game(this.#data.strings, near);
    return [
      how,
      place === undefined ? undefined : i18next.t("search.near", { place }),
      this.#regionName(region),
    ]
      .filter((part) => part !== undefined && part !== "")
      .join(" · ");
  }

  #spotRow(
    key: string,
    at: number,
    name: string | undefined,
    how: string | undefined,
    icon?: SearchIcon,
  ): SearchRow | undefined {
    const spot = this.#data.file.spots[at];
    const region = spot === undefined ? undefined : this.#regionIds[spot.region];
    if (spot === undefined || region === undefined) return undefined;
    return {
      key,
      name: name ?? this.#spotName(spot),
      detail: this.#where(how ?? this.#spotKind(spot), spot.near, spot.region),
      icon:
        icon ??
        (spot._tag === "Container"
          ? { kind: "pin", pinType: "Container" }
          : spot._tag === "Herb"
            ? { kind: "pin", pinType: "Herb" }
            : { kind: "pin", pinType: spot.pinType }),
      target: { kind: "spot", region, spot },
    };
  }

  #questRow(
    key: string,
    at: number,
    name?: string,
    how?: string,
    icon?: SearchIcon,
  ): SearchRow | undefined {
    const quest = this.#data.file.quests[at];
    const region = quest === undefined ? undefined : this.#regionIds[quest.region];
    if (quest === undefined || region === undefined) return undefined;
    const title = game(this.#data.strings, quest.titleStringId) ?? quest.id;
    const kind = [
      i18next.t(QUEST_TYPES[quest.type]),
      quest.part === undefined ? undefined : i18next.t("quests.part", { number: quest.part }),
    ]
      .filter((part) => part !== undefined)
      .join(", ");
    return {
      key,
      name: name ?? title,
      detail: this.#where(how ?? kind, quest.near, quest.region),
      icon: icon ?? { kind: "pin", pinType: QUEST_PINS[quest.expansion] },
      target: { kind: "quest", region, quest },
    };
  }

  // How a place gives a thing, by the list that names it: the file holds only merchants in
  // `sold`, containers and pins in `found`, herbs in `picked`.
  #source(at: number, how: Giving): string {
    const spot = this.#data.file.spots[at];
    if (spot === undefined) return "";
    const name = this.#spotName(spot);
    switch (how) {
      case "picked":
        return i18next.t("search.picked", {
          count: spot._tag === "Herb" ? spot.count : 1,
          formatted: formatNumber(spot._tag === "Herb" ? spot.count : 1, i18next.resolvedLanguage),
        });
      case "found":
        return i18next.t("search.foundIn", { container: name });
      case "won":
        return i18next.t("search.wonFrom", { name });
      case "sold":
        return i18next.t("search.soldBy", { name });
    }
  }

  // The current region's places first, nearest `centre` first, then the other regions in the
  // file's order. A herb's spots spread over its region, so they count as near as anything in it;
  // the rest go by their nearest named place, never by their kind.
  #nearest(
    spots: ReadonlyArray<number>,
    current: number,
    centre: ViewCentre | undefined,
  ): ReadonlyArray<number> {
    const { spots: all } = this.#data.file;
    const distance = (at: number) => {
      const spot = all[at];
      if (spot === undefined || spot._tag === "Herb") return 0;
      if (spot.region !== current || centre === undefined) return 1;
      return spot.x === undefined || spot.y === undefined
        ? Infinity
        : Math.hypot(spot.x - centre.x, spot.y - centre.y);
    };
    const near = (at: number) => game(this.#data.strings, all[at]?.near) ?? "";
    const region = (at: number) => all[at]?.region ?? 0;
    return spots.toSorted(
      (a, b) =>
        Number(region(b) === current) - Number(region(a) === current) ||
        region(a) - region(b) ||
        distance(a) - distance(b) ||
        near(a).localeCompare(near(b), i18next.resolvedLanguage) ||
        a - b,
    );
  }

  // One row per place, the thing's own name before how and where the place gives it.
  #givers(
    id: string,
    name: string | undefined,
    icon: SearchIcon,
    lists: ReadonlyArray<readonly [Giving, ReadonlyArray<number>]>,
    current: number,
    centre?: ViewCentre,
  ): Array<SearchRow> {
    const how = new Map(lists.flatMap(([giving, spots]) => spots.map((at) => [at, giving])));
    return this.#nearest([...how.keys()], current, centre).flatMap((at) => {
      const row = this.#spotRow(
        `${id}@${at}`,
        at,
        name,
        this.#source(at, how.get(at) ?? "found"),
        icon,
      );
      return row === undefined ? [] : [row];
    });
  }

  #itemIcon(at: number): SearchIcon {
    const item = this.#data.file.items[at];
    return {
      kind: "item",
      file: item?.icon,
      ...(item?.quality === undefined ? {} : { quality: item.quality }),
    };
  }

  #rows(id: string, current: number): ReadonlyArray<readonly [SearchGroup, SearchRow]> {
    const [kind = "", rest = ""] = id.split(/:(.*)/su);
    const at = Number(rest);
    const { file, strings } = this.#data;
    switch (kind) {
      case "region": {
        const listed = this.#data.entry?.regions.find((region) => region.id === rest);
        if (listed === undefined) return [];
        return [
          [
            "places",
            {
              key: id,
              name: regionName(listed, strings),
              detail: i18next.t("search.map"),
              icon: { kind: "region" },
              target: { kind: "region", region: listed.id },
            },
          ],
        ];
      }
      case "spot": {
        const spot = file.spots[at];
        const row = this.#spotRow(id, at, undefined, undefined);
        if (row === undefined || spot === undefined) return [];
        const person =
          spot._tag === "Merchant" || (spot._tag === "Pin" && spot.pinType === "GwentPlayer");
        return [[person ? "people" : "places", row]];
      }
      case "quest": {
        const row = this.#questRow(id, at);
        return row === undefined ? [] : [["quests", row]];
      }
      case "item": {
        const item = file.items[at];
        const name = namedItemText(strings, item?.nameStringId);
        if (item === undefined || name === undefined) return [];
        const language = i18next.resolvedLanguage;
        const count = (key: "search.soldByCount" | "search.foundInCount", total: number) =>
          total === 0
            ? undefined
            : i18next.t(key, { count: total, formatted: formatNumber(total, language) });
        const picked = item.picked.reduce(
          (sum, spot) =>
            sum + (file.spots[spot]?._tag === "Herb" ? (file.spots[spot]?.count ?? 0) : 0),
          0,
        );
        const detail = [
          picked === 0
            ? undefined
            : i18next.t("search.picked", {
                count: picked,
                formatted: formatNumber(picked, language),
              }),
          count("search.soldByCount", item.sold.length),
          count("search.foundInCount", item.found.length),
        ]
          .filter((part) => part !== undefined)
          .join(" · ");
        const row: SearchRow = {
          key: id,
          name,
          detail,
          icon: this.#itemIcon(at),
          target: { kind: "item", item: at },
        };
        return [["items", row]];
      }
      case "card": {
        const card = file.cards[at];
        if (card === undefined) return [];
        const name = game(strings, card.nameStringId);
        const icon: SearchIcon = { kind: "card", file: card.picture };
        const given = (spots: ReadonlyArray<number>, how: Giving) =>
          this.#givers(id, name, icon, [[how, spots]], current).map(
            (row) => ["cards", row] as const,
          );
        const quests = card.quests.flatMap((quest) => {
          const title = game(strings, file.quests[quest]?.titleStringId);
          const how =
            title === undefined ? undefined : i18next.t("search.reward", { quest: title });
          const row = this.#questRow(`${id}@quest:${quest}`, quest, name, how, icon);
          return row === undefined ? [] : [["cards", row] as const];
        });
        return [
          ...given(card.won, "won"),
          ...given(card.sold, "sold"),
          ...given(card.found, "found"),
          ...quests,
        ];
      }
      default:
        return [];
    }
  }

  search(query: string, current?: RegionId): SearchResults {
    const here = current === undefined ? -1 : this.#regionIds.indexOf(current);
    const hits = this.#index.search(query, {
      // A length bonus puts a short exact name before a long one that contains it, and the page's
      // own region comes first among equals.
      boostDocument: (_id, _term, stored) => {
        const length = stored?.["length"];
        const lengthBoost = typeof length === "number" ? 1 + 4 / (4 + length) : 1;
        return stored?.["region"] === here ? lengthBoost * 1.05 : lengthBoost;
      },
    });
    const groups = new Map<SearchGroup, Array<SearchRow>>();
    for (const hit of hits) {
      for (const [group, row] of this.#rows(String(hit.id), here)) {
        const rows = groups.get(group);
        if (rows === undefined) groups.set(group, [row]);
        else rows.push(row);
      }
    }
    return new Map(
      SEARCH_GROUPS.flatMap((group) => {
        const rows = groups.get(group);
        return rows === undefined ? [] : [[group, numbered(rows)] as const];
      }),
    );
  }

  row(key: string, current?: RegionId): SearchRow | undefined {
    const here = current === undefined ? -1 : this.#regionIds.indexOf(current);
    const [document = ""] = key.split("@");
    const rows = document.startsWith("item:")
      ? [
          ...this.#rows(document, here).map(([, row]) => row),
          ...(this.places(document, current) ?? []),
        ]
      : this.#rows(document, here).map(([, row]) => row);
    return rows.find((row) => row.key === key);
  }

  places(
    key: string,
    current?: RegionId,
    centre?: ViewCentre,
  ): ReadonlyArray<SearchRow> | undefined {
    const [kind, rest = ""] = key.split(/:(.*)/su);
    const at = Number(rest);
    const item = kind === "item" ? this.#data.file.items[at] : undefined;
    if (item === undefined) return undefined;
    const here = current === undefined ? -1 : this.#regionIds.indexOf(current);
    const lists = [
      ["picked", item.picked],
      ["found", item.found],
      ["sold", item.sold],
    ] as const;
    const name = namedItemText(this.#data.strings, item.nameStringId);
    return numbered(this.#givers(key, name, this.#itemIcon(at), lists, here, centre));
  }

  find(text: string, current?: RegionId): SearchRow | undefined {
    const spot = this.#data.file.spots.findIndex(({ sel }) => sel === text);
    if (spot !== -1) return this.row(`spot:${spot}`, current);
    const rows = [...this.search(text, current).values()].flat();
    const named = rows.filter((row) => row.name === text);
    return (
      this.row(text, current) ??
      rows.find((row) => labelOf(row) === text) ??
      (named.length === 1 ? named[0] : undefined)
    );
  }
}

// Two rows that would read the same, such as two innkeepers by one signpost, are numbered in the
// list's order, so every option keeps a name of its own.
function numbered(rows: ReadonlyArray<SearchRow>): Array<SearchRow> {
  const totals = new Map<string, number>();
  for (const row of rows) totals.set(labelOf(row), (totals.get(labelOf(row)) ?? 0) + 1);
  const seen = new Map<string, number>();
  return rows.map((row) => {
    const label = labelOf(row);
    if ((totals.get(label) ?? 0) < 2) return row;
    const number = (seen.get(label) ?? 0) + 1;
    seen.set(label, number);
    return { ...row, name: i18next.t("search.numbered", { name: row.name, number }) };
  });
}

// The option's accessible name: what it shows, in reading order.
export const labelOf = (row: SearchRow): string =>
  i18next.t("search.rowLabel", { name: row.name, detail: row.detail });

const built = new WeakMap<
  SearchFile,
  { readonly key: SearchData; readonly index: MiniSearchIndex }
>();

export function buildIndex(data: SearchData): SearchIndex {
  const existing = built.get(data.file);
  if (
    existing !== undefined &&
    existing.key.strings === data.strings &&
    existing.key.legend === data.legend &&
    existing.key.entry === data.entry
  ) {
    return existing.index;
  }
  const index = new MiniSearchIndex(data);
  built.set(data.file, { key: data, index });
  return index;
}
