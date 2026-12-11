import type { ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { Button } from "../components/ui/button.tsx";
import { TEXT_BUTTON } from "./classes.ts";

// Every view says "Copy link"; the name adds what it links to, so each control has its own name.
export function CopyLinkButton(props: {
  readonly name: string;
  readonly onCopy: () => void;
  readonly className?: string;
}): ReactNode {
  const { t } = useTranslation();
  return (
    <Button
      aria-label={props.name}
      className={`${TEXT_BUTTON} ${props.className ?? ""}`}
      onClick={props.onCopy}
    >
      {t("share.copy")}
    </Button>
  );
}
