import type { ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { Button } from "../components/ui/button.tsx";
import { TEXT_BUTTON } from "./classes.ts";

// Every view says "Copy link"; the name adds what it links to, so each control has its own name.
export function CopyLinkButton(props: {
  readonly name: string;
  readonly onCopy: (opener: HTMLElement) => void;
  readonly className?: string;
}): ReactNode {
  const { t } = useTranslation();
  return (
    <Button
      aria-label={props.name}
      className={`${TEXT_BUTTON} ${props.className ?? ""}`}
      onClick={(event) => props.onCopy(event.currentTarget)}
    >
      {t("share.copy")}
    </Button>
  );
}
