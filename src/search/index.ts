import i18next from "i18next";
import MiniSearch from "minisearch";
import { containerTitle } from "../data/catalog.ts";
import { namedItemText, pinTypeLabel, plainGameText, regionName, textOf } from "../data/names.ts";
import { formatNumber } from "../i18n/numbers.ts";
import { EXPANSION_PIN } from "../quests/model.ts";
import type {
  QuestType,
  RegionId,
  SearchFile,
  SearchSpot,
  StringId,
  StringsFile,
} from "../data/schema.ts";
import { CJK, fold, tokenize } from "./normalize.ts";
import {
  EXPANDED_LIMIT,
  GROUP_PREVIEW,
  labelOf,
  SEARCH_GROUPS,
  type ItemTarget,
  type SearchData,
  type SearchGroup,
  type SearchIcon,
  type SearchIndex,
  type SearchResults,
  type SearchRow,
  type SearchTarget,
} from "./types.ts";

export {
  EXPANDED_LIMIT,
  GROUP_PREVIEW,
  labelOf,
  SEARCH_GROUPS,
  type ItemTarget,
  type SearchData,
  type SearchGroup,
  type SearchIcon,
  type SearchIndex,
  type SearchResults,
  type SearchRow,
  type SearchTarget,
};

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

const game = (strings: StringsFile | undefined, id: StringId | undefined): string | undefined => {
  const text = textOf(strings, id);
  return text === undefined ? undefined : plainGameText(text);
};

class MiniSearchIndex implements SearchIndex {
  readonly #data: SearchData;
  readonly #index: MiniSearch<SearchDocument>;
  readonly #regionIds: ReadonlyArray<RegionId>;
  readonly #byName = new Map<string, Array<string>>();
  readonly #numbered: ReadonlyMap<string, string>;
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
        // Folding decomposes kana and Hangul, so a prefix can be only part of one character.
        prefix: (term) => !CJK.test(term),
        combineWith: "AND",
        fuzzy: (term) => (term.length < 4 || CJK.test(term) ? false : term.length < 6 ? 1 : 2),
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
    file.monsters?.forEach((monster, at) =>
      add(
        `monster:${at}`,
        game(strings, monster.nameStringId) ?? i18next.t("monster.browse.unnamed"),
      ),
    );
    this.#index.addAll(documents);
    // Equal labels can span groups or match different aliases. Number them once in extract order.
    const seen = new Set<string>();
    const repeated = new Set<string>();
    for (const { text } of documents) {
      if (seen.has(text)) repeated.add(text);
      seen.add(text);
    }
    this.#numbered = numbered(
      documents.flatMap(({ id, text }) =>
        repeated.has(text) ? this.#rows(id).map(([, row]) => row) : [],
      ),
    );
    for (const { id, text } of documents) {
      const name = this.#numbered.get(id) ?? text;
      const ids = this.#byName.get(name);
      if (ids === undefined) this.#byName.set(name, [id]);
      else ids.push(id);
    }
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
      case "monster": {
        const monster = file.monsters?.[at];
        if (monster === undefined) return [];
        const name = game(strings, monster.nameStringId) ?? i18next.t("monster.browse.unnamed");
        const count = monster.spawns.reduce((total, here) => total + here.count, 0);
        return [
          [
            "monsters",
            {
              key: id,
              name,
              detail:
                count === 0
                  ? i18next.t("monster.view.unplaced")
                  : i18next.t("monster.view.spawns", {
                      count,
                      formatted: formatNumber(count, i18next.resolvedLanguage),
                    }),
              icon: { kind: "monster", file: monster.icon },
              target: { kind: "monster", monster },
            },
          ],
        ];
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
    const spelling = text.trim();
    const folded = fold(spelling);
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
        if (rows === undefined) return [];
        // Repeated terms can outscore any length bonus. Keep MiniSearch order within each tier.
        const literal: Array<SearchRow> = [];
        const equivalent: Array<SearchRow> = [];
        const rest: Array<SearchRow> = [];
        for (const row of rows) {
          if (row.name === spelling) literal.push(row);
          else if (fold(row.name) === folded) equivalent.push(row);
          else rest.push(row);
        }
        return [
          [group, [...literal, ...equivalent, ...rest].map((row) => this.#option(row))] as const,
        ];
      }),
    );
  }

  #option(row: SearchRow): SearchRow {
    const name = this.#numbered.get(row.key);
    return name === undefined ? row : { ...row, name };
  }

  row(key: string): SearchRow | undefined {
    const [document = ""] = key.split("@");
    return this.#rows(document)
      .map(([, row]) => this.#option(row))
      .find((row) => row.key === key);
  }

  find(text: string): SearchRow | undefined {
    const spot = this.#data.file.spots.findIndex(({ sel }) => sel === text);
    if (spot !== -1) return this.row(`spot:${spot}`);
    const keyed = this.row(text);
    if (keyed !== undefined) return keyed;
    // Details aren't indexed. A comma can also belong to the name, so verify the whole label.
    for (let at = text.indexOf(", "); at !== -1; at = text.indexOf(", ", at + 2)) {
      for (const id of this.#byName.get(text.slice(0, at)) ?? []) {
        const row = this.row(id);
        if (row !== undefined && labelOf(row) === text) return row;
      }
    }
    const named = (this.#byName.get(text) ?? []).flatMap((id) => this.row(id) ?? []);
    return named.length === 1 ? named[0] : undefined;
  }
}

function numbered(rows: ReadonlyArray<SearchRow>): ReadonlyMap<string, string> {
  const places = new Map<string, Array<SearchRow>>();
  for (const row of rows) {
    const label = labelOf(row);
    const known = places.get(label);
    if (known === undefined) places.set(label, [row]);
    else known.push(row);
  }
  const result = new Map<string, string>();
  for (const same of places.values()) {
    if (same.length < 2) continue;
    same.forEach((row, number) => {
      result.set(row.key, i18next.t("search.numbered", { name: row.name, number: number + 1 }));
    });
  }
  return result;
}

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
