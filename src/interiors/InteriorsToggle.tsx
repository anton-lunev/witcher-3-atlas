import { useAtom } from "@effect/atom-react";
import type { ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { interiorsOnMapAtom } from "../state/preferences.ts";
import { useRegionSearch } from "../state/url.ts";
import { PANEL_GLASS } from "../ui/classes.ts";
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
    <label
      className={`${PANEL_GLASS} group/shortcut-check w3-sel-check flex min-h-10.5 pointer-coarse:min-h-11 max-w-full cursor-pointer items-center gap-2.75 px-2 text-w3-check-size [&>span:last-child]:pt-0.5 text-w3-check-text transition-colors ease-out hover:text-w3-bright has-focus-visible:after:visible has-[img]:has-focus-visible:after:border-w3-accent forced-colors:has-focus-visible:after:invisible`}
    >
      <GameCheckbox checked={shown} onChange={change} />
      <span>{t("interior.onMap")}</span>
    </label>
  );
}
