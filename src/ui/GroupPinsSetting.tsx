import { useAtom } from "@effect/atom-react";
import type { ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { groupPinsAtom } from "../state/preferences.ts";
import { CONTROL, CONTROL_GAP } from "./classes.ts";
import { GameCheckbox } from "./GameCheckbox.tsx";

// 7 px and the 1 px frame put the box on the legend rows' icon column (docs/ui.md §6.5).
export const LEGEND_CHECK_ROW = `${CONTROL} w3-sel-check flex w-fit cursor-pointer items-center ${CONTROL_GAP} ps-1.75 pe-2.5 transition-colors ease-out has-focus-visible:after:visible has-[img]:has-focus-visible:after:border-w3-accent forced-colors:has-focus-visible:after:invisible`;

// Its caps on the row's middle (docs/ui.md §9.6, Control labels).
export const LEGEND_CHECK_LABEL = "pt-px";

// The check box row (overlay 406) on the legend's row band (docs/ui.md section 6.5).
export function GroupPinsSetting(): ReactNode {
  const { t } = useTranslation();
  const [grouped, setGrouped] = useAtom(groupPinsAtom);
  return (
    <label className={LEGEND_CHECK_ROW} title={t("filters.groupPins")}>
      <GameCheckbox label={t("filters.groupPins")} checked={grouped} onChange={setGrouped} />
      <span className={LEGEND_CHECK_LABEL}>{t("filters.groupPinsLabel")}</span>
    </label>
  );
}
