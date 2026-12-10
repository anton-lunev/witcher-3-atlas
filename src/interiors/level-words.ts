import type { TFunction } from "i18next";
import { formatNumber } from "../i18n/numbers.ts";
import type { IndoorAt } from "./plans.ts";

// A floor in words, for the tooltip, the card and the level picker (docs/ui.md, 6.17). A cave has
// no ground floor or upstairs, only levels at and above its entrance.
export function levelWords(
  t: TFunction,
  at: Pick<IndoorAt, "number" | "place" | "building">,
  language: string | undefined,
): string {
  const number = formatNumber(at.number, language);
  switch (at.place) {
    case "below":
      return t("interior.levelBelow", { number });
    case "ground":
      return at.building
        ? t("interior.levelGround", { number })
        : t("interior.levelEntrance", { number });
    case "above":
      return at.building
        ? t("interior.levelAbove", { number })
        : t("interior.levelOverEntrance", { number });
    case "unknown":
      return t("interior.level", { number });
  }
}
