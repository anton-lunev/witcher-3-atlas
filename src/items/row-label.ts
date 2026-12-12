// No browser import: the unit tests run this module in Node.
import type { TFunction } from "i18next";
import { regionName, textOf } from "../data/names.ts";
import type { AtlasEntry, SearchFile, StringsFile } from "../data/schema.ts";
import { formatList, formatNumber } from "../i18n/numbers.ts";
import type { ListRow } from "./catalog-browse.ts";
import { categoryName } from "./category-name.ts";
import { expansionName, qualityName, schoolName } from "./item-words.ts";
import type { Distinction, RowName } from "./row-names.ts";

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

// Each fact in the words the tab's own Selects use, the game's where the data has them.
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

// The distinction as the row's second line says it, after the level the line already shows.
export function distinctionLine(parts: ReadonlyArray<Distinction>, words: RowWords): string {
  return parts
    .filter(({ _tag }) => _tag !== "level")
    .map((part) => partText(part, words))
    .join(" · ");
}

// The row's button name (docs/ui.md section 6.25, Rows): a shared name adds its distinction, so
// every name is unique.
export function chooseLabel(row: ListRow, name: RowName, words: RowWords): string {
  const { t } = words;
  const distinction = name.distinction.map((part) => partText(part, words)).join(", ");
  if (distinction === "")
    return row._tag === "map"
      ? t("items.browse.choose", { name: row.row.name })
      : t("items.browse.chooseCatalog", { name: row.row.name });
  return row._tag === "map"
    ? t("items.browse.chooseDistinct", { name: row.row.name, distinction })
    : t("items.browse.chooseCatalogDistinct", { name: row.row.name, distinction });
}
