import { useAtom } from "@effect/atom-react";
import type { ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { groupPinsAtom } from "../state/preferences.ts";
import { CheckControl } from "./CheckControl.tsx";

// A row of the View popover (docs/ui.md section 6.5).
export function GroupPinsSetting(): ReactNode {
  const { t } = useTranslation();
  const [grouped, setGrouped] = useAtom(groupPinsAtom);
  return (
    <CheckControl
      variant="layer"
      title={t("filters.groupPins")}
      label={t("filters.groupPins")}
      text={t("filters.groupPinsLabel")}
      checked={grouped}
      onChange={setGrouped}
    />
  );
}
