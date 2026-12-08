import { Link, Outlet } from "@tanstack/react-router";
import { useTranslation } from "react-i18next";

export function Root() {
  const { t } = useTranslation();
  return (
    <>
      <header>
        <h1>{t("app.title")}</h1>
        <nav>
          <Link to="/">{t("nav.home")}</Link>
          <Link to="/about">{t("nav.about")}</Link>
        </nav>
      </header>
      <main>
        <Outlet />
      </main>
      <footer>{t("about.notice")}</footer>
    </>
  );
}

export function Pending() {
  const { t } = useTranslation();
  return <p>{t("loading")}</p>;
}

export function NotFound() {
  const { t } = useTranslation();
  return (
    <>
      <p>{t("notFound.message")}</p>
      <Link to="/">{t("nav.home")}</Link>
    </>
  );
}
