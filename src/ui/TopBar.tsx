import { Link, useRouterState } from "@tanstack/react-router";
import type { ReactNode } from "react";
import { useTranslation } from "react-i18next";

/**
 * The tab row of docs/ui.md section 6.3: one tab per page, centred at y 16 between the two
 * change-menu arrows. The Map tab is the current page on the home page and on a region page.
 */
export function TopBar(): ReactNode {
  const current = useRouterState({
    select: (state) =>
      state.matches.some((match) => match.routeId === "/" || match.routeId === "/$region"),
  });
  return (
    <nav className="flex h-[110px] items-start justify-center pt-[16px]">
      {/* The change-menu arrows: Task 8's symbol `changeArrow`, drawn through its `GameSymbol`.
          Decorative: there is no other tab to change to. */}
      <span aria-hidden="true" />
      <MapTab current={current} />
      <span aria-hidden="true" className="-scale-x-100" />
    </nav>
  );
}

/**
 * One tab: the tab icon (46.92 px) over the label, 110.42 px wide. The selected tab shows the
 * selected bands and a #000000 label. The icon and the bands are Task 8's symbols `tabIconMap` and
 * `tabSelectedBand`, drawn through its `GameSymbol`; until then the icon is an empty box of its size.
 */
export function MapTab(props: { readonly current: boolean }): ReactNode {
  const { t } = useTranslation();
  return (
    <Link
      to="/"
      // Not TanStack's own match, which counts "/" as active on every page.
      activeOptions={{ exact: true }}
      aria-current={props.current ? "page" : undefined}
      className="flex w-[110.42px] flex-col items-center text-w3-tab w3-type-tab aria-[current=page]:text-black"
    >
      <span aria-hidden="true" className="size-[46.92px]" />
      {t("nav.map")}
    </Link>
  );
}
