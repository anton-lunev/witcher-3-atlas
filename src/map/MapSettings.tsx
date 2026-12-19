import { useAtom } from "@effect/atom-react";
import { PopoverTrigger } from "@ui-sdk/react/popover";
import { SettingsIcon } from "lucide-react";
import type { ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { InteriorsToggle } from "../interiors/InteriorsToggle.tsx";
import { placeNamesAtom } from "../state/preferences.ts";
import { buttonVariants } from "../components/ui/button.tsx";
import { CheckControl } from "../ui/CheckControl.tsx";
import { GuideSiteToggles } from "../ui/GuideLinks.tsx";
import { ToolPopover, ToolSection, ToolSeparator } from "../ui/ToolPopover.tsx";

export function MapSettings(): ReactNode {
  const { t } = useTranslation();
  const [names, setNames] = useAtom(placeNamesAtom);
  return (
    <ToolPopover
      title={t("settings.title")}
      placement="beside"
      trigger={
        <PopoverTrigger
          aria-label={t("settings.title")}
          title={t("settings.title")}
          className={buttonVariants({ variant: "corner", iconStyle: "accentOnOpen" })}
        >
          <SettingsIcon aria-hidden="true" className="size-4" />
        </PopoverTrigger>
      }
    >
      <ToolSection heading={t("settings.map")}>
        <InteriorsToggle />
        <CheckControl
          variant="layer"
          text={t("filters.placeNames")}
          checked={names}
          onChange={setNames}
        />
      </ToolSection>
      <ToolSeparator />
      <ToolSection heading={t("settings.guides")}>
        <GuideSiteToggles />
      </ToolSection>
    </ToolPopover>
  );
}
