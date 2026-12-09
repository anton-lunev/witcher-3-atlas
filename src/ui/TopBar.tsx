import { Link, useRouterState } from "@tanstack/react-router";
import { Button } from "@ui-sdk/react/button";
import type { ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { GameSymbol } from "./gameUi.tsx";

export function TopBar(): ReactNode {
  const current = useRouterState({
    select: (state) =>
      state.matches.some((match) => match.routeId === "/" || match.routeId === "/$region"),
  });
  // Decorative: there is no other tab to change to (docs/ui.md section 6.3).
  const arrow = "absolute top-8.5 left-1/2";
  return (
    <nav className="relative flex h-27.5 items-start justify-center overflow-x-clip pt-1.75">
      <span aria-hidden="true" className={`${arrow} -ml-45.5 rotate-180`}>
        <GameSymbol name="changeArrow" />
      </span>
      <MapTab current={current} />
      <span aria-hidden="true" className={`${arrow} ml-36`}>
        <GameSymbol name="changeArrow" />
      </span>
    </nav>
  );
}

export function MapTab(props: { readonly current: boolean }): ReactNode {
  const { t } = useTranslation();
  return (
    <Button
      render={
        <Link
          to="/"
          // Not TanStack's own match, which counts "/" as active on every page.
          activeOptions={{ exact: true }}
          aria-current={props.current ? "page" : undefined}
        />
      }
      className="relative isolate flex w-27.5 flex-col items-center text-w3-tab w3-type-tab aria-[current=page]:text-black"
    >
      {props.current ? (
        <span aria-hidden="true" className="absolute -top-1.25 -left-1 -z-10">
          <GameSymbol name="tabSelectedBand" />
        </span>
      ) : null}
      <span aria-hidden="true" className="flex size-11.75 items-center justify-center">
        <GameSymbol name={props.current ? "tabIconMapSelected" : "tabIconMap"} />
      </span>
      {t("nav.map")}
    </Button>
  );
}
