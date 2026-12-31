import type { ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { useRegionParam } from "../state/url.ts";
import { CONTROL_FRAME, HEADER_LINE } from "./classes.ts";
import { useRegionName } from "./region-name.ts";

export function RegionPending(): ReactNode {
  const { t } = useTranslation();
  const name = useRegionName(useRegionParam());
  return (
    <RegionFrame>
      <div
        className={`${CONTROL_FRAME} ${HEADER_LINE} absolute start-2.5 top-2.5 w-fit max-w-w3-viewport-inner text-w3-control-text w3-type-header lg:start-15`}
      >
        {name ?? t("map.label")}
      </div>
    </RegionFrame>
  );
}

// No stretched low-resolution tile behind the wait (owner, 2026-12-11: it blinked before the map).
export function RegionFrame({ children }: { readonly children: ReactNode }): ReactNode {
  const { t } = useTranslation();
  return (
    <div className="w3-map-pending [@media(scripting:none)]:hidden fixed inset-0 grid place-items-center overflow-hidden">
      <div className="absolute inset-0 w3-vignette" />
      {children}
      <p role="status" className="w3-wait relative w3-glass p-2.5 text-w3-body w3-type-body">
        {t("region.loading")}
      </p>
    </div>
  );
}
