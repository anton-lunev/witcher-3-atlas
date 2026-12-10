import i18next from "i18next";
import MiniSearch from "minisearch";
import { containerTitle } from "../data/catalog.ts";
import { pinTypeLabel, plainGameText, regionName, textOf } from "../data/names.ts";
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
  readonly target: SearchTarget;
}

export type SearchResults = ReadonlyMap<SearchGroup, ReadonlyArray<SearchRow>>;

export interface SearchIndex {
  readonly size: number;
  search(query: string, current?: RegionId): SearchResults;
  // A row by its key, for an agent that names one the list does not show.
  row(key: string, current?: RegionId): SearchRow | undefined;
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
        add(`spot:${at}`, this.#spotName(spot), this.#spotKind(spot), spot.region);
      }
    });
    file.quests.forEach((quest, at) =>
      add(`quest:${at}`, game(strings, quest.titleStringId), undefined, quest.region),
    );
    file.items.forEach((item, at) => add(`item:${at}`, game(strings, item.nameStringId)));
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

  // Where a giver is: the merchant's or player's name, a container's kind, a herb's spread.
  #source(at: number, verb: "soldBy" | "wonFrom" | "foundIn"): string {
    const spot = this.#data.file.spots[at];
    if (spot === undefined) return "";
    if (spot._tag === "Herb") return i18next.t("search.picked", { count: spot.count });
    if (spot._tag === "Container") {
      return i18next.t("search.foundIn", { container: this.#spotName(spot) });
    }
    return i18next.t(verb === "wonFrom" ? "search.wonFrom" : "search.soldBy", {
      name: this.#spotName(spot),
    });
  }

  // A row's region first when it is the current one, then the file's order.
  #byRegion(spots: ReadonlyArray<number>, current: number): ReadonlyArray<number> {
    const region = (at: number) => this.#data.file.spots[at]?.region ?? 0;
    return spots.toSorted(
      (a, b) =>
        Number(region(b) === current) - Number(region(a) === current) ||
        region(a) - region(b) ||
        a - b,
    );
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
        if (item === undefined) return [];
        const name = game(strings, item.nameStringId);
        const icon: SearchIcon = {
          kind: "item",
          file: item.icon,
          ...(item.quality === undefined ? {} : { quality: item.quality }),
        };
        return this.#byRegion(item.spots, current).flatMap((spot) => {
          const row = this.#spotRow(
            `${id}@${spot}`,
            spot,
            name,
            this.#source(spot, "soldBy"),
            icon,
          );
          return row === undefined ? [] : [["items", row] as const];
        });
      }
      case "card": {
        const card = file.cards[at];
        if (card === undefined) return [];
        const name = game(strings, card.nameStringId);
        const icon: SearchIcon = { kind: "card", file: card.picture };
        const given = (spots: ReadonlyArray<number>, verb: "soldBy" | "wonFrom" | "foundIn") =>
          this.#byRegion(spots, current).flatMap((spot) => {
            const row = this.#spotRow(`${id}@${spot}`, spot, name, this.#source(spot, verb), icon);
            return row === undefined ? [] : [["cards", row] as const];
          });
        const quests = card.quests.flatMap((quest) => {
          const title = game(strings, file.quests[quest]?.titleStringId);
          const how =
            title === undefined ? undefined : i18next.t("search.reward", { quest: title });
          const row = this.#questRow(`${id}@quest:${quest}`, quest, name, how, icon);
          return row === undefined ? [] : [["cards", row] as const];
        });
        return [
          ...given(card.won, "wonFrom"),
          ...given(card.sold, "soldBy"),
          ...given(card.found, "foundIn"),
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
    return this.#rows(document, here).find(([, row]) => row.key === key)?.[1];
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
