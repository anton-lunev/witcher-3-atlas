import { useAtomValue } from "@effect/atom-react";
import type { ReactNode } from "react";
import { useTranslation } from "react-i18next";
import {
  activeLocaleAtom,
  entryAtom,
  stringsAtom,
  successOf,
  useDataAtom,
} from "../data/atlas-data.ts";
import { regionName } from "../data/names.ts";
import { useRegionParam } from "../state/url.ts";
import { CONTROL_FRAME, HEADER_LINE } from "./classes.ts";

export function RegionPending(): ReactNode {
  const { t } = useTranslation();
  const id = useRegionParam();
  const listed = successOf(useDataAtom(entryAtom))?.regions.find((place) => place.id === id);
  const strings = successOf(useDataAtom(stringsAtom(useAtomValue(activeLocaleAtom))));
  return <RegionFrame name={listed === undefined ? t("map.label") : regionName(listed, strings)} />;
}

// No stretched low-resolution tile behind the wait (owner, 2026-12-11: it blinked before the map).
export function RegionFrame({ name }: { readonly name: string }): ReactNode {
  const { t } = useTranslation();
  return (
    <div className="w3-map-pending [@media(scripting:none)]:hidden fixed inset-0 grid place-items-center overflow-hidden">
      <div className="absolute inset-0 w3-vignette" />
      <div
        className={`${CONTROL_FRAME} ${HEADER_LINE} absolute start-2.5 top-2.5 w-fit max-w-w3-viewport-inner text-w3-control-text w3-type-header lg:start-15`}
      >
        {name}
      </div>
      <p role="status" className="w3-wait relative w3-glass p-2.5 text-w3-body w3-type-body">
        {t("region.loading")}
      </p>
    </div>
  );
}
