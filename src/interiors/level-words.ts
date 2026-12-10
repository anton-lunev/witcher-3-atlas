import type { TFunction } from "i18next";
import { formatNumber } from "../i18n/numbers.ts";
import type { LevelBadge } from "./plans.ts";

// The level badge in words, for the tooltip, the card and the level picker (docs/ui.md, 6.17).
export function levelWords(t: TFunction, at: LevelBadge, language: string | undefined): string {
  const number = formatNumber(at.number, language);
  switch (at.place) {
    case "below":
      return t("interior.levelBelow", { number });
    case "above":
      return t("interior.levelAbove", { number });
    case "ground":
      return t("interior.levelGround", { number });
  }
}
