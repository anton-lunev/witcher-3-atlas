import { Link, Outlet } from "@tanstack/react-router";
import type { ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { NOTICE, PAGE_GUTTER, QUIET_TEXT, TEXT_BUTTON } from "../ui/classes.ts";
import { GameUiProvider } from "../ui/gameUi.tsx";
import { MessagePanel } from "../ui/MessagePanel.tsx";
import { TopBar } from "../ui/TopBar.tsx";

export function Root(): ReactNode {
  const { t } = useTranslation();
  // The provider adds no element: the top bar draws game symbols too.
  return (
    <GameUiProvider>
      <div className="flex min-h-dvh flex-col">
        {/* Header and footer sit above the region page's full-screen stage layers (section 9.2). */}
        <header className="relative z-20">
          <TopBar />
          {/* The game's build 5.0 has no screen title (docs/ui.md section 6.3). */}
          <h1 className="sr-only">{t("app.title")}</h1>
        </header>
        <main className="flex-1">
          <Outlet />
        </main>
        {/* Section 12, the fan-work notice; from 64 rem its text starts at (59.2, 1011.75). */}
        <footer
          className={`${NOTICE} ${PAGE_GUTTER} relative z-20 flex flex-wrap gap-x-[0.5em] lg:h-[68.25px] lg:py-0`}
        >
          <span>{t("about.notice")}</span>
          <Link to="/about" className="underline hover:text-w3-bright">
            {t("nav.about")}
          </Link>
        </footer>
      </div>
    </GameUiProvider>
  );
}

export function Pending(): ReactNode {
  const { t } = useTranslation();
  return <p className={`${QUIET_TEXT} p-[10px] text-center`}>{t("loading")}</p>;
}

export function NotFound(): ReactNode {
  const { t } = useTranslation();
  return (
    <div className="p-[10px]">
      <MessagePanel>
        <p>{t("notFound.message")}</p>
        <Link to="/" className={TEXT_BUTTON}>
          {t("nav.home")}
        </Link>
      </MessagePanel>
    </div>
  );
}
