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
      <div className="flex min-h-dvh flex-col pb-8 max-[26rem]:pb-12 phone-map:has-[.atlas-map]:pb-w3-phone-map phone-scroll:pb-0">
        <h1 className="sr-only">{t("app.title")}</h1>
        <main className="flex-1">
          <Outlet />
        </main>
        <footer
          data-map-cover="bottom"
          className={`${NOTICE} pointer-events-none fixed bottom-1 left-1 z-26 max-w-[calc(100%-2*--spacing(1))] bg-w3-panel-solid px-1.5 phone-scroll:relative phone-scroll:inset-auto phone-scroll:m-1 phone-scroll:self-start`}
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
