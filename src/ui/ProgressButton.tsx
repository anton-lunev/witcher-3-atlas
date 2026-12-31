import { EllipsisIcon } from "lucide-react";
import type { ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { Button } from "../components/ui/button.tsx";
import { onIntent } from "../data/prefetch.ts";
import { loadSaveUi } from "../saves/use-save-ui.ts";
import { loadProgressSettings } from "./panel-loaders.ts";
import { warm } from "./prepare.ts";

// The quiet way into Your progress from the save invitation and the save chip (docs/ui.md 6.24).
export function ProgressButton(props: {
  readonly className: string;
  readonly onOpen: () => void;
}): ReactNode {
  const { t } = useTranslation();
  return (
    <Button
      {...onIntent(() => {
        warm(loadProgressSettings());
        warm(loadSaveUi());
      })}
      variant="header"
      aria-label={t("progress.settings")}
      title={t("progress.settings")}
      className={`${props.className} pointer-coarse:size-11`}
      onClick={props.onOpen}
    >
      <EllipsisIcon aria-hidden="true" className="size-4" />
    </Button>
  );
}
