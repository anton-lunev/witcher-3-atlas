// No browser import: the unit tests run this module in Node.
import type { TFunction } from "i18next";
import type { Expansion, ItemSetTag } from "../data/schema.ts";

// The atlas's own word for a rarity whose game word the data lacks.
export function qualityName(quality: number, t: TFunction): string {
  switch (quality) {
    case 2:
      return t("items.browse.qualityName.2");
    case 3:
      return t("items.browse.qualityName.3");
    case 4:
      return t("items.browse.qualityName.4");
    case 5:
      return t("items.browse.qualityName.5");
    default:
      return t("items.browse.qualityName.1");
  }
}

export function schoolName(tag: ItemSetTag, t: TFunction): string {
  switch (tag) {
    case "GryphonSet":
      return t("items.browse.school.GryphonSet");
    case "LynxSet":
      return t("items.browse.school.LynxSet");
    case "BearSet":
      return t("items.browse.school.BearSet");
    case "WolfSet":
      return t("items.browse.school.WolfSet");
    case "RedWolfSet":
      return t("items.browse.school.RedWolfSet");
    case "ViperSet":
      return t("items.browse.school.ViperSet");
    case "VampireSet":
      return t("items.browse.school.VampireSet");
    case "NetflixSet":
      return t("items.browse.school.NetflixSet");
  }
}

export function expansionName(expansion: Expansion, t: TFunction): string {
  switch (expansion) {
    case "base":
      return t("filters.expansion.base");
    case "hearts-of-stone":
      return t("filters.expansion.heartsOfStone");
    case "blood-and-wine":
      return t("filters.expansion.bloodAndWine");
  }
}
