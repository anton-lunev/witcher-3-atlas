import { Link } from "@tanstack/react-router";
import { Button } from "@ui-sdk/react/button";
import { useTranslation } from "react-i18next";
import { PAGE_GUTTER, QUIET_LINK } from "../ui/classes.ts";

export function About() {
  const { t } = useTranslation();
  return (
    <div className={PAGE_GUTTER}>
      <Button render={<Link to="/" />} className={QUIET_LINK}>
        {t("nav.home")}
      </Button>
      <h2>{t("about.heading")}</h2>
      <p>{t("about.credits")}</p>
    </div>
  );
}
