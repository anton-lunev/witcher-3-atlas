import { Link, Outlet } from "@tanstack/react-router";
import { Button } from "@ui-sdk/react/button";
import type { ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { Attribution } from "../ui/Attribution.tsx";
import { QUIET_TEXT, TEXT_BUTTON } from "../ui/classes.ts";
import { GameUiProvider } from "../ui/gameUi.tsx";
import { MessagePanel } from "../ui/MessagePanel.tsx";

export function Root(): ReactNode {
  const { t } = useTranslation();
  return (
    <GameUiProvider>
      {/* Below 64 rem the map's panels carry the attribution, and the phone's world view ends its
          list with it, so it never lies over content (docs/ui.md section 6.3). */}
      <div className="group/root flex min-h-dvh flex-col pb-8 max-[26rem]:pb-12">
        <h1 className="sr-only">{t("app.title")}</h1>
        <main className="flex-1">
          <Outlet />
        </main>
        <Attribution
          data-map-cover="bottom"
          className="pointer-events-none fixed bottom-1 left-1 z-26 max-w-[calc(100%-2*--spacing(1))] bg-w3-panel-solid px-1.5 group-has-[.atlas-map]/root:max-lg:hidden group-has-[[data-world-list]]/root:hidden"
        />
      </div>
    </GameUiProvider>
  );
}

export function Pending(): ReactNode {
  const { t } = useTranslation();
  return <p className={`${QUIET_TEXT} p-2.5 text-center`}>{t("loading")}</p>;
}

export function NotFound(): ReactNode {
  const { t } = useTranslation();
  return (
    <div className="p-2.5">
      <MessagePanel>
        <p>{t("notFound.message")}</p>
        <Button render={<Link to="/" />} className={TEXT_BUTTON}>
          {t("nav.home")}
        </Button>
      </MessagePanel>
    </div>
  );
}
