import { Link } from "@tanstack/react-router";
import { ArrowLeftIcon } from "lucide-react";
import type { ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { Button } from "../components/ui/button.tsx";

export function WorldViewLink(): ReactNode {
  const { t } = useTranslation();
  return (
    <Button
      variant="tile"
      render={<Link to="/" />}
      aria-label={t("nav.worldMap")}
      title={t("nav.worldMap")}
    >
      <ArrowLeftIcon aria-hidden="true" className="size-5" />
    </Button>
  );
}
