import { useAtom } from "@effect/atom-react";
import type { ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { interiorsOnMapAtom } from "../state/preferences.ts";
import { useRegionSearch } from "../state/url.ts";
import { LAYER_CHECK } from "../ui/classes.ts";
import { GameCheckbox } from "../ui/GameCheckbox.tsx";

export function InteriorsToggle(): ReactNode {
  const { t } = useTranslation();
  const [shown, setShown] = useAtom(interiorsOnMapAtom);
  const { search, writeSearch } = useRegionSearch();
  const change = (next: boolean) => {
    // Turning indoor maps off leaves the plan: the chosen floor would keep its plan drawn.
    if (!next && search.floor !== undefined) {
      void writeSearch({ floor: undefined }, { replace: true }).then(() => setShown(false));
      return;
    }
    setShown(next);
  };
  return (
    <label className={LAYER_CHECK}>
      <GameCheckbox checked={shown} onChange={change} />
      <span>{t("interior.onMap")}</span>
    </label>
  );
}
