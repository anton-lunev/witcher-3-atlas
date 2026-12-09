import { Link, useRouterState } from "@tanstack/react-router";
import type { ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { GameSymbol } from "./gameUi.tsx";

/**
 * The tab row of docs/ui.md section 6.3: one tab per page, centred at y 16 between the two
 * change-menu arrows. The Map tab is the current page on the home page and on a region page.
 *
 * The game's top bar (common movie, `mcPlayerDetails/mcTopBar`) places the arrows (`btnChangeMenu`,
 * 29 × 26 at scale 1) 27.25 px below the tab icon's top, starting 143.75 px right of the bar's
 * centre and ending 152.75 px left of it, the left one turned by 180°. Decorative: there is no
 * other tab to change to.
 */
export function TopBar(): ReactNode {
  const current = useRouterState({
    select: (state) =>
      state.matches.some((match) => match.routeId === "/" || match.routeId === "/$region"),
  });
  const arrow = "absolute top-[43.25px] h-[26px] w-[29px]";
  return (
    <nav className="relative flex h-[110px] items-start justify-center pt-[16px]">
      <span aria-hidden="true" className={`${arrow} left-[calc(50%-181.75px)] rotate-180`}>
        <GameSymbol name="changeArrow" className="block" />
      </span>
      <MapTab current={current} />
      <span aria-hidden="true" className={`${arrow} left-[calc(50%+143.75px)]`}>
        <GameSymbol name="changeArrow" className="block" />
      </span>
    </nav>
  );
}

/**
 * One tab: the tab icon (46.92 px) over the label, 110.42 px wide, both at the top bar's scale
 * 0.552. The selected tab shows the selected bands (121.03 × 76.19, from 4.2 px left of the tab and
 * 4.95 px above the icon, as the game places them) behind the icon and a #000000 label.
 */
export function MapTab(props: { readonly current: boolean }): ReactNode {
  const { t } = useTranslation();
  return (
    <Link
      to="/"
      // Not TanStack's own match, which counts "/" as active on every page.
      activeOptions={{ exact: true }}
      aria-current={props.current ? "page" : undefined}
      className="relative isolate flex w-[110.42px] flex-col items-center text-w3-tab w3-type-tab aria-[current=page]:text-black"
    >
      {props.current ? (
        <span
          aria-hidden="true"
          className="absolute top-[-4.95px] left-[-4.2px] -z-10 h-[76.19px] w-[121.03px]"
        >
          <GameSymbol name="tabSelectedBand" className="block" />
        </span>
      ) : null}
      <span aria-hidden="true" className="size-[46.92px]">
        <GameSymbol name="tabIconMap" className="block" />
      </span>
      {t("nav.map")}
    </Link>
  );
}
