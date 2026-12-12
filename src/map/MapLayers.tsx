import { useAtom } from "@effect/atom-react";
import { Popover, PopoverContent, PopoverTitle, PopoverTrigger } from "@ui-sdk/react/popover";
import { LayersIcon } from "lucide-react";
import type { ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { InteriorsToggle } from "../interiors/InteriorsToggle.tsx";
import { placeNamesAtom } from "../state/preferences.ts";
import { buttonVariants } from "../components/ui/button.tsx";
import { LAYER_CHECK, PANEL_GLASS, PANEL_TOOLS } from "../ui/classes.ts";
import { GameCheckbox } from "../ui/GameCheckbox.tsx";

export function MapLayers(): ReactNode {
  const { t } = useTranslation();
  const [names, setNames] = useAtom(placeNamesAtom);
  return (
    <Popover>
      <PopoverTrigger
        aria-label={t("filters.layers")}
        title={t("filters.layers")}
        className={buttonVariants({ variant: "corner", className: "data-open:text-w3-accent" })}
      >
        <LayersIcon aria-hidden="true" className="size-4" />
      </PopoverTrigger>
      <PopoverContent
        container={document.body}
        data-label-cover=""
        side="left"
        sideOffset={8}
        collisionPadding={10}
        className={`${PANEL_GLASS} ${PANEL_TOOLS} max-h-w3-dialog-height max-w-(--available-width) overflow-y-auto p-w3-inset w3-scroll`}
      >
        <PopoverTitle className="sr-only">{t("filters.layers")}</PopoverTitle>
        <InteriorsToggle />
        <label className={LAYER_CHECK}>
          <GameCheckbox checked={names} onChange={setNames} />
          <span>{t("filters.placeNames")}</span>
        </label>
      </PopoverContent>
    </Popover>
  );
}
