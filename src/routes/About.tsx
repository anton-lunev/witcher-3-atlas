import { Link } from "@tanstack/react-router";
import { Button } from "@ui-sdk/react/button";
import { useTranslation } from "react-i18next";
import { PAGE_GUTTER, PAGE_HEADING, QUIET_LINK } from "../ui/classes.ts";

export function About() {
  const { t } = useTranslation();
  return (
    <div className={`${PAGE_GUTTER} flex flex-col items-start gap-2.5`}>
      <Button render={<Link to="/" />} className={QUIET_LINK}>
        {t("nav.home")}
      </Button>
      <h2 className={PAGE_HEADING}>{t("about.heading")}</h2>
      <p className="max-w-prose text-w3-body w3-type-body">{t("about.credits")}</p>
    </div>
  );
}
