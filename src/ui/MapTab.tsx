import type { ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { GameSymbol } from "./gameUi.tsx";

export function MapTab(): ReactNode {
  const { t } = useTranslation();
  return (
    <span className="relative isolate flex w-27.5 flex-col items-center text-black w3-type-tab">
      <span aria-hidden="true" className="absolute -top-1.25 -left-1 -z-10">
        <GameSymbol name="tabSelectedBand" />
      </span>
      <span aria-hidden="true" className="flex size-11.75 items-center justify-center">
        <GameSymbol name="tabIconMapSelected" />
      </span>
      {t("nav.map")}
    </span>
  );
}
