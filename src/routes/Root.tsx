import { Link, Outlet } from "@tanstack/react-router";
import { Button } from "@ui-sdk/react/button";
import type { ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { NOTICE, QUIET_LINK, QUIET_TEXT, TEXT_BUTTON } from "../ui/classes.ts";
import { GameUiProvider } from "../ui/gameUi.tsx";
import { MessagePanel } from "../ui/MessagePanel.tsx";

export function Root(): ReactNode {
  const { t } = useTranslation();
  return (
    <GameUiProvider>
      <div className="group/page flex min-h-dvh flex-col has-[.atlas-map]:pb-8 max-[26rem]:has-[.atlas-map]:pb-12 phone-map:has-[.atlas-map]:pb-w3-phone-map phone-scroll:has-[.atlas-map]:pb-0">
        <h1 className="sr-only">{t("app.title")}</h1>
        <main className="flex-1">
          <Outlet />
        </main>
        {/* Over a region map it is fixed; any other page ends with it, so it never lies over content. */}
        <footer
          data-map-cover="bottom"
          className={`${NOTICE} pointer-events-none relative z-26 m-1 max-w-[calc(100%-2*--spacing(1))] self-start bg-w3-panel-solid px-1.5 group-has-[.atlas-map]/page:fixed group-has-[.atlas-map]/page:bottom-1 group-has-[.atlas-map]/page:left-1 group-has-[.atlas-map]/page:m-0 phone-scroll:group-has-[.atlas-map]/page:relative phone-scroll:group-has-[.atlas-map]/page:inset-auto phone-scroll:group-has-[.atlas-map]/page:m-1`}
        >
          <span>{t("about.notice")}</span>
          <Button
            render={<Link to="/about" />}
            className={`${QUIET_LINK} pointer-events-auto ml-1 inline-flex min-h-6 items-center`}
          >
            {t("nav.about")}
          </Button>
        </footer>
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
