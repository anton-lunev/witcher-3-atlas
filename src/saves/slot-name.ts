import type { TFunction } from "i18next";
import { formatNumber } from "../i18n/numbers.ts";
import type { ShownSlot } from "./owned.ts";

export function slotName(slot: ShownSlot, t: TFunction, language: string): string {
  switch (slot) {
    case "steelSword":
      return t("save.slotSteelSword");
    case "silverSword":
      return t("save.slotSilverSword");
    case "armor":
      return t("save.slotArmor");
    case "gloves":
      return t("save.slotGloves");
    case "pants":
      return t("save.slotPants");
    case "boots":
      return t("save.slotBoots");
    case "rangedWeapon":
      return t("save.slotCrossbow");
    case "bolt":
      return t("save.slotBolts");
    case "petard1":
      return t("save.slotBomb", { number: formatNumber(1, language) });
    case "petard2":
      return t("save.slotBomb", { number: formatNumber(2, language) });
    case "potion1":
      return t("save.slotPotion", { number: formatNumber(1, language) });
    case "potion2":
      return t("save.slotPotion", { number: formatNumber(2, language) });
    case "potion3":
      return t("save.slotPotion", { number: formatNumber(3, language) });
    case "potion4":
      return t("save.slotPotion", { number: formatNumber(4, language) });
    case "quickslot1":
      return t("save.slotQuick", { number: formatNumber(1, language) });
    case "quickslot2":
      return t("save.slotQuick", { number: formatNumber(2, language) });
    case "skillMutagen1":
      return t("save.slotMutagen", { number: formatNumber(1, language) });
    case "skillMutagen2":
      return t("save.slotMutagen", { number: formatNumber(2, language) });
    case "skillMutagen3":
      return t("save.slotMutagen", { number: formatNumber(3, language) });
    case "skillMutagen4":
      return t("save.slotMutagen", { number: formatNumber(4, language) });
    case "horseSaddle":
      return t("save.slotSaddle");
    case "horseBag":
      return t("save.slotSaddlebags");
    case "horseBlinders":
      return t("save.slotBlinders");
    case "horseTrophy":
      return t("save.slotTrophy");
  }
}
