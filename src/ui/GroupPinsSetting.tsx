import { useAtom } from "@effect/atom-react";
import type { ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { groupPinsAtom } from "../state/preferences.ts";
import { CheckControl } from "./CheckControl.tsx";

// The check box row (overlay 406) on the legend's row band (docs/ui.md section 6.5).
export function GroupPinsSetting(): ReactNode {
  const { t } = useTranslation();
  const [grouped, setGrouped] = useAtom(groupPinsAtom);
  return (
    <CheckControl
      variant="legend"
      title={t("filters.groupPins")}
      label={t("filters.groupPins")}
      text={t("filters.groupPinsLabel")}
      checked={grouped}
      onChange={setGrouped}
    />
  );
}
