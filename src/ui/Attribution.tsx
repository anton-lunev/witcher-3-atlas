import { Link } from "@tanstack/react-router";
import { Button } from "@ui-sdk/react/button";
import type { ComponentProps, ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { cn } from "../lib/utils.ts";
import { NOTICE, QUIET_LINK } from "./classes.ts";
import { LanguageSwitch } from "./LanguageSwitch.tsx";

export function Attribution({
  className,
  noticeClassName,
  language = true,
  ...props
}: ComponentProps<"div"> & {
  readonly noticeClassName?: string;
  // The phone's Filters tab holds the language button itself, so its one copy has a unique name.
  readonly language?: boolean;
}): ReactNode {
  const { t } = useTranslation();
  return (
    <div {...props} className={cn("flex flex-wrap items-end gap-2", className)}>
      {language ? <LanguageSwitch /> : null}
      <footer className={cn(NOTICE, noticeClassName)}>
        <span>{t("about.notice")}</span>
        <Button
          render={<Link to="/about" />}
          className={`${QUIET_LINK} pointer-events-auto ml-1 inline-flex min-h-6 items-center justify-center pointer-coarse:min-h-11 pointer-coarse:min-w-11`}
        >
          {t("nav.about")}
        </Button>
      </footer>
    </div>
  );
}
