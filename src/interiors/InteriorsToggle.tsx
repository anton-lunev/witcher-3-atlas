import { useAtom } from "@effect/atom-react";
import type { ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { interiorsOnMapAtom } from "../state/preferences.ts";
import { PANEL } from "../ui/classes.ts";
import { GameCheckbox } from "../ui/GameCheckbox.tsx";

export function InteriorsToggle(): ReactNode {
  const { t } = useTranslation();
  const [shown, setShown] = useAtom(interiorsOnMapAtom);
  return (
    <label
      className={`${PANEL} w3-sel-check flex min-h-10.5 max-w-full cursor-pointer items-center gap-2.75 px-2 text-w3-check-size text-w3-check-text has-focus-visible:after:visible has-[img]:has-focus-visible:after:border-w3-accent forced-colors:has-focus-visible:after:invisible`}
    >
      <GameCheckbox checked={shown} onChange={setShown} />
      <span>{t("interior.onMap")}</span>
    </label>
  );
}
