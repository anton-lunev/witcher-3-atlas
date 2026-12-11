import type { TFunction } from "i18next";
import type { BrowseCategory } from "./browse.ts";

// The atlas's own word for a category whose game word the data lacks.
export function categoryName(category: BrowseCategory, t: TFunction): string {
  switch (category) {
    case "steelsword":
      return t("items.browse.categoryName.steelsword");
    case "silversword":
      return t("items.browse.categoryName.silversword");
    case "secondary":
      return t("items.browse.categoryName.secondary");
    case "crossbow":
      return t("items.browse.categoryName.crossbow");
    case "bolt":
      return t("items.browse.categoryName.bolt");
    case "armor":
      return t("items.browse.categoryName.armor");
    case "gloves":
      return t("items.browse.categoryName.gloves");
    case "pants":
      return t("items.browse.categoryName.pants");
    case "boots":
      return t("items.browse.categoryName.boots");
    case "upgrade":
      return t("items.browse.categoryName.upgrade");
    case "crafting_schematic":
      return t("items.browse.categoryName.crafting_schematic");
    case "alchemy_recipe":
      return t("items.browse.categoryName.alchemy_recipe");
    case "potion":
      return t("items.browse.categoryName.potion");
    case "oil":
      return t("items.browse.categoryName.oil");
    case "petard":
      return t("items.browse.categoryName.petard");
    case "crafting_ingredient":
      return t("items.browse.categoryName.crafting_ingredient");
    case "alchemy_ingredient":
      return t("items.browse.categoryName.alchemy_ingredient");
    case "edibles":
      return t("items.browse.categoryName.edibles");
    case "book":
      return t("items.browse.categoryName.book");
    case "dye":
      return t("items.browse.categoryName.dye");
    case "mask":
      return t("items.browse.categoryName.mask");
    case "key":
      return t("items.browse.categoryName.key");
    case "junk":
      return t("items.browse.categoryName.junk");
    case "misc":
      return t("items.browse.categoryName.misc");
  }
}
