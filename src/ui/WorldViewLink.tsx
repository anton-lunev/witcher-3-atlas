import { Link } from "@tanstack/react-router";
import { Button } from "@ui-sdk/react/button";
import { ArrowLeftIcon } from "lucide-react";
import type { ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { cn } from "../lib/utils.ts";

export function WorldViewLink(props: { readonly className?: string }): ReactNode {
  const { t } = useTranslation();
  return (
    <Button
      render={<Link to="/" />}
      aria-label={t("nav.worldMap")}
      title={t("nav.worldMap")}
      className={cn(
        "w3-control w3-frame w3-sel-map grid size-12 shrink-0 cursor-pointer place-items-center transition-colors ease-out",
        props.className,
      )}
    >
      <ArrowLeftIcon aria-hidden="true" className="size-5" />
    </Button>
  );
}
