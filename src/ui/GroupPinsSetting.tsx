import { useAtom } from "@effect/atom-react";
import type { ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { groupPinsAtom } from "../state/preferences.ts";
import { FILTER_CONTROL } from "./FilterRow.tsx";
import { GameCheckbox } from "./GameCheckbox.tsx";

export const LEGEND_CHECK_ROW = `${FILTER_CONTROL} w3-sel-check flex min-h-8.75 w-fit items-center gap-0.5 pr-2 pl-2 text-w3-text w3-type-row has-focus-visible:after:visible has-[img]:has-focus-visible:after:border-w3-accent forced-colors:has-focus-visible:after:invisible lg:min-h-7.5 lg:w3-type-counter`;

// Its caps on the row's middle: 2 px on top for the phone's larger text, 1 px from 64 rem (docs/ui.md §6.5).
export const LEGEND_CHECK_LABEL = "pt-0.5 lg:pt-px";

// The check box row (overlay 406) on the legend's row band (docs/ui.md section 6.5).
export function GroupPinsSetting(): ReactNode {
  const { t } = useTranslation();
  const [grouped, setGrouped] = useAtom(groupPinsAtom);
  return (
    <label className={LEGEND_CHECK_ROW}>
      <GameCheckbox checked={grouped} onChange={setGrouped} />
      <span className={LEGEND_CHECK_LABEL}>{t("filters.groupPins")}</span>
    </label>
  );
}
