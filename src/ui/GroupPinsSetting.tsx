import { useAtom } from "@effect/atom-react";
import type { ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { groupPinsAtom } from "../state/preferences.ts";
import { FILTER_CONTROL } from "./FilterRow.tsx";
import { GameCheckbox } from "./GameCheckbox.tsx";

export const LEGEND_CHECK_ROW = `${FILTER_CONTROL} w3-sel-check flex min-h-8.75 w-fit items-center gap-0.5 pr-2 pl-2 text-w3-text [&>span:last-child]:pt-0.5 w3-type-row lg:[&>span:last-child]:pt-px has-focus-visible:after:visible has-[img]:has-focus-visible:after:border-w3-accent forced-colors:has-focus-visible:after:invisible lg:min-h-7.5 lg:w3-type-counter`;

// The check box row (overlay 406) on the legend's row band (docs/ui.md section 6.5).
export function GroupPinsSetting(): ReactNode {
  const { t } = useTranslation();
  const [grouped, setGrouped] = useAtom(groupPinsAtom);
  return (
    <label className={LEGEND_CHECK_ROW}>
      <GameCheckbox checked={grouped} onChange={setGrouped} />
      <span>{t("filters.groupPins")}</span>
    </label>
  );
}
