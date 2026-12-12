import type { TFunction } from "i18next";
import { regionName, textOf } from "../data/names.ts";
import type { AtlasEntry, SearchFile, StringId, StringsFile } from "../data/schema.ts";
import { formatList, formatNumber } from "../i18n/numbers.ts";
import type { ListRow } from "./catalog-browse.ts";
import { categoryName } from "./category-name.ts";
import { expansionName, qualityName, schoolName } from "./item-words.ts";
import { type Distinction, type RowName, type RowNames, rowId } from "./row-names.ts";

export interface RowWords {
  readonly t: TFunction;
  readonly language: string;
  readonly file: SearchFile;
  readonly strings: StringsFile | undefined;
  readonly regions: AtlasEntry["regions"];
}

export function levelText(
  item: { readonly level?: number | undefined; readonly levelMax?: number | undefined },
  t: TFunction,
  language: string,
): string {
  if (item.level === undefined) return "";
  if (item.levelMax === undefined)
    return t("items.browse.level", { level: formatNumber(item.level, language) });
  return t("items.browse.levelRange", {
    from: formatNumber(item.level, language),
    to: formatNumber(item.levelMax, language),
  });
}

function partText(part: Distinction, words: RowWords): string {
  const { t, file, strings, language } = words;
  switch (part._tag) {
    case "expansion":
      return expansionName(part.expansion, t);
    case "category": {
      const word = file.itemLabels?.categories.find(({ category }) => category === part.category);
      return textOf(strings, word?.nameStringId) ?? categoryName(part.category, t);
    }
    case "quality": {
      const word = file.itemLabels?.rarity.find(({ quality }) => quality === part.quality);
      return textOf(strings, word?.nameStringId) ?? qualityName(part.quality, t);
    }
    case "set":
      return schoolName(part.set, t);
    case "level":
      return levelText(part, t, language);
    case "region":
      return formatList(
        part.regions.map((index) => {
          const id = file.regions[index];
          const listed = words.regions.find((region) => region.id === id);
          return listed === undefined ? (id ?? "") : regionName(listed, strings);
        }),
        language,
      );
    case "variant":
      return t("items.browse.variant", { number: formatNumber(part.number, language) });
  }
}

export function distinctionLine(
  parts: ReadonlyArray<Distinction>,
  words: RowWords,
  includeLevel = false,
): string {
  return parts
    .filter(({ _tag }) => includeLevel || _tag !== "level")
    .map((part) => partText(part, words))
    .join(" · ");
}

export function chooseLabel(
  kind: ListRow["_tag"] | "set",
  name: string,
  row: RowName,
  words: RowWords,
): string {
  const { t } = words;
  const distinction = row.distinction.map((part) => partText(part, words)).join(", ");
  if (kind === "set")
    return distinction === ""
      ? t("items.set.choose", { name })
      : t("items.set.chooseDistinct", { name, distinction });
  if (kind === "catalog")
    return distinction === ""
      ? t("items.browse.chooseCatalog", { name })
      : t("items.browse.chooseCatalogDistinct", { name, distinction });
  return distinction === ""
    ? t("items.browse.choose", { name })
    : t("items.browse.chooseDistinct", { name, distinction });
}

const localized = new WeakMap<
  RowNames,
  {
    language: string;
    regions: RowWords["regions"];
    names: RowNames;
  }
>();

// A translated fact may repeat another, or the item's own title may already end in that fact.
export function localizedNames(base: RowNames, words: RowWords): RowNames {
  const cached = localized.get(base);
  if (cached?.language === words.language && cached.regions === words.regions) return cached.names;
  const changed = new Map<StringId, RowName>();
  const used = new Set<string>();
  const nextVariant = new Map<string, number>();
  for (const row of base.candidates.toSorted((a, b) => Number(rowId(a)) - Number(rowId(b)))) {
    const original = base.of(rowId(row));
    let name = original;
    const initial = chooseLabel(row._tag, row.row.name, name, words);
    let label = initial;
    let number = nextVariant.get(initial) ?? 1;
    while (used.has(label) && number <= used.size) {
      name = { ...original, distinction: [...original.distinction, { _tag: "variant", number }] };
      label = chooseLabel(row._tag, row.row.name, name, words);
      if (label === initial) break;
      number += 1;
    }
    used.add(label);
    if (name !== original) {
      nextVariant.set(initial, number);
      for (const id of name.names) changed.set(id, name);
    }
  }
  const names =
    changed.size === 0 ? base : { ...base, of: (id: StringId) => changed.get(id) ?? base.of(id) };
  localized.set(base, { language: words.language, regions: words.regions, names });
  return names;
}
