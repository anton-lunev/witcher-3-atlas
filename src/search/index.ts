import i18next from "i18next";
import MiniSearch from "minisearch";
import { containerTitle } from "../data/catalog.ts";
import { namedItemText, pinTypeLabel, plainGameText, regionName, textOf } from "../data/names.ts";
import { formatNumber } from "../i18n/numbers.ts";
import { EXPANSION_PIN } from "../quests/model.ts";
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
// Show all stops here and says so: a one-letter query matches nearly every row of the atlas.
export const EXPANDED_LIMIT = 200;

export const SEARCH_GROUPS = ["places", "quests", "people", "items", "cards"] as const;
export type SearchGroup = (typeof SEARCH_GROUPS)[number];

export type SearchTarget =
  | { readonly kind: "region"; readonly region: RegionId }
  | { readonly kind: "quest"; readonly region: RegionId; readonly quest: SearchQuest }
  | { readonly kind: "spot"; readonly region: RegionId; readonly spot: SearchSpot };

// An item or card row opens its sources on the map rather than a place (docs/ui.md section 6.22).
export interface ItemTarget {
  readonly kind: "item";
  readonly item: number;
  readonly name: StringId;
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
  readonly file: SearchFile;
  search(query: string, current?: RegionId): SearchResults;
  // A row by its key, for an agent that names one the list does not show.
  row(key: string): SearchRow | undefined;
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

export interface SearchData {
  readonly file: SearchFile;
  readonly strings: StringsFile | undefined;
  readonly legend: LegendFile | undefined;
  readonly entry: AtlasEntry | undefined;
  // The interface's language, i18next's when absent; given by a component so the compiler sees it.
  readonly language?: string | undefined;
}

const game = (strings: StringsFile | undefined, id: StringId | undefined): string | undefined => {
  const text = textOf(strings, id);
  return text === undefined ? undefined : plainGameText(text);
};

class MiniSearchIndex implements SearchIndex {
  readonly #data: SearchData;
  readonly #index: MiniSearch<SearchDocument>;
  readonly #regionIds: ReadonlyArray<RegionId>;
  // The first kind of a pin type wins, as a find would.
  readonly #kindNames = new Map<string, StringId>();

  constructor(data: SearchData) {
    this.#data = data;
    const { file, strings, entry } = data;
    this.#regionIds = file.regions;
    for (const { pinType, nameStringId } of file.kinds) {
      if (!this.#kindNames.has(pinType)) this.#kindNames.set(pinType, nameStringId);
    }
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

  get file(): SearchFile {
    return this.#data.file;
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
    return (
      game(this.#data.strings, this.#kindNames.get(pinType)) ??
      pinTypeLabel(pinType, this.#data.strings, this.#data.legend)
    );
  }

  #regionName(index: number): string {
    const id = this.#regionIds[index];
    const listed = this.#data.entry?.regions.find((region) => region.id === id);
    return listed === undefined ? (id ?? "") : regionName(listed, this.#data.strings);
  }

  #where(how: string | undefined, near: StringId | undefined, region: number): string {
    const place = game(this.#data.strings, near);
    const name = this.#regionName(region);
    return [
      how,
      place === undefined ? undefined : i18next.t("search.near", { place }),
      name === "" ? undefined : i18next.t("search.inRegion", { region: name }),
    ]
      .filter((part) => part !== undefined && part !== "")
      .join(" · ");
  }

  #spotRow(key: string, at: number): SearchRow | undefined {
    const spot = this.#data.file.spots[at];
    const region = spot === undefined ? undefined : this.#regionIds[spot.region];
    if (spot === undefined || region === undefined) return undefined;
    return {
      key,
      name: this.#spotName(spot),
      detail: this.#where(this.#spotKind(spot), spot.near, spot.region),
      icon:
        spot._tag === "Container"
          ? { kind: "pin", pinType: "Container" }
          : spot._tag === "Herb"
            ? { kind: "pin", pinType: "Herb" }
            : { kind: "pin", pinType: spot.pinType },
      target: { kind: "spot", region, spot },
    };
  }

  #questRow(key: string, at: number): SearchRow | undefined {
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
      name: title,
      detail: this.#where(kind, quest.near, quest.region),
      icon: { kind: "pin", pinType: EXPANSION_PIN[quest.expansion] },
      target: { kind: "quest", region, quest },
    };
  }

  // The count's line, or nothing for none; the key stays at the call so the key check finds it.
  #count(total: number, say: (count: number, formatted: string) => string): string | undefined {
    return total === 0 ? undefined : say(total, formatNumber(total, i18next.resolvedLanguage));
  }

  #itemIcon(at: number): SearchIcon {
    const item = this.#data.file.items[at];
    return {
      kind: "item",
      file: item?.icon,
      ...(item?.quality === undefined ? {} : { quality: item.quality }),
    };
  }

  #rows(id: string): ReadonlyArray<readonly [SearchGroup, SearchRow]> {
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
        const row = this.#spotRow(id, at);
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
          this.#count(item.sold.length, (count, formatted) =>
            i18next.t("search.soldByCount", { count, formatted }),
          ),
          this.#count(item.found.length, (count, formatted) =>
            i18next.t("search.foundInCount", { count, formatted }),
          ),
          this.#count(item.mayHold?.length ?? 0, (count, formatted) =>
            i18next.t("items.mayHoldCount", { count, formatted }),
          ),
          this.#count(item.crafted?.length ?? 0, (count, formatted) =>
            i18next.t("search.craftedCount", { count, formatted }),
          ),
        ]
          .filter((part) => part !== undefined)
          .join(" · ");
        const row: SearchRow = {
          key: id,
          name,
          detail,
          icon: this.#itemIcon(at),
          target: { kind: "item", item: at, name: item.nameStringId },
        };
        return [["items", row]];
      }
      case "card": {
        const card = file.cards[at];
        const name = game(strings, card?.nameStringId);
        if (card === undefined || name === undefined) return [];
        // A random card may come from every random-reward player (docs/data-sources.md, Search index).
        const random = card.random === true ? file.random.length : 0;
        // A card no one gives would open a view with nothing on it.
        if (
          random === 0 &&
          [card.won, card.sold, card.found, card.quests].every((list) => list.length === 0)
        )
          return [];
        const detail = [
          this.#count(card.won.length, (count, formatted) =>
            i18next.t("items.wonFromCount", { count, formatted }),
          ),
          this.#count(card.sold.length, (count, formatted) =>
            i18next.t("search.soldByCount", { count, formatted }),
          ),
          this.#count(card.found.length, (count, formatted) =>
            i18next.t("search.foundInCount", { count, formatted }),
          ),
          this.#count(card.quests.length, (count, formatted) =>
            i18next.t("search.rewardCount", { count, formatted }),
          ),
          this.#count(random, (count, formatted) =>
            i18next.t("items.randomFromCount", { count, formatted }),
          ),
        ]
          .filter((part) => part !== undefined)
          .join(" · ");
        const row: SearchRow = {
          key: id,
          name,
          detail,
          icon: { kind: "card", file: card.picture },
          target: { kind: "item", item: at, name: card.nameStringId },
        };
        return [["cards", row]];
      }
      default:
        return [];
    }
  }

  search(query: string, current?: RegionId): SearchResults {
    const here = current === undefined ? -1 : this.#regionIds.indexOf(current);
    // A numbered row's own label ends in "(2)"; no name holds that number.
    const stripped = query.replace(NUMBER_SUFFIX, "");
    const text = tokenize(stripped).length === 0 ? query : stripped;
    const options = {
      // A length bonus puts a short exact name before a long one that contains it, and the page's
      // own region comes first among equals.
      boostDocument: (_id: string, _term: string, stored?: Record<string, unknown>) => {
        const length = stored?.["length"];
        const lengthBoost = typeof length === "number" ? 1 + 4 / (4 + length) : 1;
        return stored?.["region"] === here ? lengthBoost * 1.05 : lengthBoost;
      },
    };
    // A misspelling is forgiven only when the exact and prefix search finds nothing, so "keira"
    // never reaches "Deira" while "Keira Metz" exists.
    const exact = this.#index.search(text, { ...options, fuzzy: false });
    const hits = exact.length > 0 ? exact : this.#index.search(text, options);
    const groups = new Map<SearchGroup, Array<SearchRow>>();
    for (const hit of hits) {
      for (const [group, row] of this.#rows(String(hit.id))) {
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

  row(key: string): SearchRow | undefined {
    const [document = ""] = key.split("@");
    return this.#rows(document)
      .map(([, row]) => row)
      .find((row) => row.key === key);
  }

  find(text: string, current?: RegionId): SearchRow | undefined {
    const spot = this.#data.file.spots.findIndex(({ sel }) => sel === text);
    if (spot !== -1) return this.row(`spot:${spot}`);
    const rows = [...this.search(text, current).values()].flat();
    const named = rows.filter((row) => row.name === text);
    return (
      this.row(text) ??
      rows.find((row) => labelOf(row) === text) ??
      (named.length === 1 ? named[0] : undefined)
    );
  }
}

// Two rows that would read the same, such as two innkeepers by one signpost, are numbered so every
// option keeps a name of its own. The number follows the extract's order, not the score, so it
// names the same row whatever is typed; the rows keep the places the score gave them, in number order
// (docs/ui.md section 6.4).
function numbered(rows: ReadonlyArray<SearchRow>): Array<SearchRow> {
  const places = new Map<string, Array<number>>();
  rows.forEach((row, at) => {
    const label = labelOf(row);
    places.set(label, [...(places.get(label) ?? []), at]);
  });
  const result = [...rows];
  for (const at of places.values()) {
    if (at.length < 2) continue;
    const same = at
      .map((place) => rows[place])
      .filter((row) => row !== undefined)
      .sort((a, b) => a.key.localeCompare(b.key, "en", { numeric: true }));
    same.forEach((row, number) => {
      result[at[number] ?? 0] = {
        ...row,
        name: i18next.t("search.numbered", { name: row.name, number: number + 1 }),
      };
    });
  }
  return result;
}

// The option's accessible name: what it shows, in reading order.
export const labelOf = (row: SearchRow): string =>
  i18next.t("search.rowLabel", { name: row.name, detail: row.detail });

const NUMBER_SUFFIX = /\s*\(\s*\d+\s*\)\s*$/u;

// The language too: pin words such as "beehive" are indexed in the interface's language.
const built = new WeakMap<
  SearchFile,
  { readonly key: SearchData; readonly language: string; readonly index: MiniSearchIndex }
>();

export function buildIndex(data: SearchData): SearchIndex {
  const language = data.language ?? i18next.language;
  const existing = built.get(data.file);
  if (
    existing !== undefined &&
    existing.key.strings === data.strings &&
    existing.key.legend === data.legend &&
    existing.key.entry === data.entry &&
    existing.language === language
  ) {
    return existing.index;
  }
  const index = new MiniSearchIndex(data);
  built.set(data.file, { key: data, language, index });
  return index;
}
