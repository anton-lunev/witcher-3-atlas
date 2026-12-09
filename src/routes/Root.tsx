import { Link, Outlet } from "@tanstack/react-router";
import { Button } from "@ui-sdk/react/button";
import type { ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { NOTICE, PAGE_GUTTER, QUIET_TEXT, TEXT_BUTTON } from "../ui/classes.ts";
import { GameUiProvider } from "../ui/gameUi.tsx";
import { MessagePanel } from "../ui/MessagePanel.tsx";
import { TopBar } from "../ui/TopBar.tsx";

export function Root(): ReactNode {
  const { t } = useTranslation();
  return (
    <GameUiProvider>
      <div className="flex min-h-dvh flex-col phone-map:has-[.atlas-map]:pb-w3-phone-map">
        {/* Above the region page's full-screen stage layers (section 9.2). */}
        <header className="relative z-20">
          <TopBar />
          {/* The game shows no screen title (docs/ui.md section 6.3). */}
          <h1 className="sr-only">{t("app.title")}</h1>
        </header>
        <main className="flex-1">
          <Outlet />
        </main>
        {/* The fan-work notice, docs/ui.md sections 9.2 and 12. */}
        <footer
          className={`${NOTICE} ${PAGE_GUTTER} relative z-20 flex flex-wrap gap-x-[0.5em] lg:h-17 lg:py-0`}
        >
          <span>{t("about.notice")}</span>
          <Button render={<Link to="/about" />} className="underline hover:text-w3-bright">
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
