import { useAtom } from "@effect/atom-react";
import type { ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { interiorsOnMapAtom } from "../state/preferences.ts";
import { useRegionSearch } from "../state/url.ts";
import { PANEL } from "../ui/classes.ts";
import { GameCheckbox } from "../ui/GameCheckbox.tsx";

export function InteriorsToggle(): ReactNode {
  const { t } = useTranslation();
  const [shown, setShown] = useAtom(interiorsOnMapAtom);
  const { search, historyState, writeSearch } = useRegionSearch();
  const change = (next: boolean) => {
    // The level drawn on the map would otherwise open as the floor dialog, so it leaves the URL
    // before indoor maps turn off.
    if (!next && search.floor !== undefined && historyState?.floorOpened !== true) {
      void writeSearch({ floor: undefined }, { replace: true }).then(() => setShown(false));
      return;
    }
    setShown(next);
  };
  return (
    <label
      className={`${PANEL} group/shortcut-check w3-sel-check flex min-h-10.5 max-w-full cursor-pointer items-center gap-2.75 px-2 text-w3-check-size text-w3-check-text transition-colors ease-out hover:text-w3-bright has-focus-visible:after:visible has-[img]:has-focus-visible:after:border-w3-accent forced-colors:has-focus-visible:after:invisible`}
    >
      <GameCheckbox checked={shown} onChange={change} />
      <span>{t("interior.onMap")}</span>
    </label>
  );
}
