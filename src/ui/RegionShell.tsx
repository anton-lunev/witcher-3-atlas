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
import type { RegionId } from "../data/schema.ts";
import { useRegionName } from "./region-name.ts";
import { RegionFrame } from "./RegionPending.tsx";
import { RegionSwitcher } from "./RegionSwitcher.tsx";
import { WorldViewLink } from "./WorldViewLink.tsx";

// The map's own header before the map: prerendered, so a direct visit's first paint has it where
// the loaded page keeps it (docs/ui.md section 9.1). Its end padding holds the search button's place.
export function RegionShell({ id }: { readonly id: RegionId }): ReactNode {
  const { t } = useTranslation();
  const name = useRegionName(id) ?? t("map.label");
  const regions = successOf(useDataAtom(entryAtom))?.regions ?? [];
  const strings = successOf(useDataAtom(stringsAtom(useAtomValue(activeLocaleAtom))));
  return (
    <RegionFrame>
      <div
        data-region-header=""
        className="absolute inset-x-2.5 top-2.5 flex min-w-0 items-start gap-1 pe-13 side:right-auto side:w-[calc(var(--spacing-w3-side-panel)-2*--spacing(2.5))] lg:right-auto lg:w-(--spacing-w3-legend-wide) lg:pe-0 2xl:[--spacing-w3-legend-wide:--spacing(128)]"
      >
        <WorldViewLink />
        <RegionSwitcher
          menuAnchor="[data-region-header]"
          current={id}
          name={name}
          regions={regions}
          strings={strings}
        />
      </div>
    </RegionFrame>
  );
}
