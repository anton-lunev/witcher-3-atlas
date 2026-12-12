import { useAtom } from "@effect/atom-react";
import type { ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { interiorsOnMapAtom } from "../state/preferences.ts";
import { useRegionSearch } from "../state/url.ts";
import { CheckControl } from "../ui/CheckControl.tsx";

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
    <CheckControl variant="layer" text={t("interior.onMap")} checked={shown} onChange={change} />
  );
}
