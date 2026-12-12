import { isDismissKey } from "../shortcuts/escape.ts";
import { useAtom, useAtomValue } from "@effect/atom-react";
import { Button } from "@ui-sdk/react/button";
import { Collapsible, CollapsiblePanel, CollapsibleTrigger } from "@ui-sdk/react/collapsible";
import { Tooltip, TooltipContent, TooltipTrigger } from "@ui-sdk/react/tooltip";
import { ExternalLinkIcon } from "lucide-react";
import { useRef, useState, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { plainGameText } from "../data/names.ts";
import { guideSitesAtom, GuideSite } from "../state/preferences.ts";
import { CONTROL, CONTROL_INSET, CONTROL_PAD_X_COMPACT, TOOLBAR_INSET } from "./classes.ts";
import { toggled } from "./FilterRow.tsx";
import { ExpanderArrow } from "./ExpanderArrow.tsx";
import { GameCheckbox } from "./GameCheckbox.tsx";
import { LEGEND_CHECK_LABEL, LEGEND_CHECK_ROW } from "./GroupPinsSetting.tsx";

const WIKIS = {
  fandom: { base: "https://witcher.fandom.com/wiki/", separator: "_" },
  fextralife: {
    base: "https://thewitcher3.wiki.fextralife.com/",
    separator: "+",
  },
} as const;

export function guideUrl(site: GuideSite, title: string): string {
  const { base, separator } = WIKIS[site];
  return base + plainGameText(title).trim().split(/\s+/u).map(encodeURIComponent).join(separator);
}

export function useGuideSites(title: string | undefined): ReadonlyArray<GuideSite> {
  const sites = useAtomValue(guideSitesAtom);
  return title === undefined || plainGameText(title).trim() === "" ? [] : sites;
}

export function GuideLinks(props: {
  readonly title: string;
  readonly compact?: boolean;
}): ReactNode {
  const { t } = useTranslation();
  const names = { fandom: t("guides.fandom"), fextralife: t("guides.fextralife") };
  const sites = useGuideSites(props.title);
  if (sites.length === 0) return null;
  const compact = props.compact;
  return (
    <nav aria-label={t("guides.links")} className="flex flex-wrap justify-center gap-2.5">
      {GuideSite.literals
        .filter((site) => sites.includes(site))
        .map((site) => {
          const link = (
            <Button
              key={site}
              aria-label={t("guides.open", { wiki: names[site], name: props.title })}
              render={
                <a href={guideUrl(site, props.title)} target="_blank" rel="noopener noreferrer" />
              }
              className={`${CONTROL} ${compact ? `min-h-11 ${CONTROL_PAD_X_COMPACT}` : CONTROL_INSET} w3-sel-map relative inline-flex cursor-pointer items-center transition-colors ease-out focus-visible:after:visible`}
            >
              {compact ? <ExternalLinkIcon aria-hidden="true" className="size-6.5" /> : names[site]}
            </Button>
          );
          return compact ? (
            <Tooltip key={site}>
              <TooltipTrigger render={link} />
              <TooltipContent className="w3-frame bg-w3-panel px-2 py-1 text-w3-body w3-type-counter">
                {names[site]}
              </TooltipContent>
            </Tooltip>
          ) : (
            link
          );
        })}
    </nav>
  );
}

export function GuideLinksSetting(): ReactNode {
  const { t } = useTranslation();
  const names = { fandom: t("guides.fandom"), fextralife: t("guides.fextralife") };
  const [sites, setSites] = useAtom(guideSitesAtom);
  const [open, setOpen] = useState(false);
  const trigger = useRef<HTMLButtonElement>(null);
  return (
    <Collapsible
      className="contents"
      open={open}
      onOpenChange={setOpen}
      // Escape folds the open list first, as it closes the other panels, before it reaches the map.
      onKeyDown={(event) => {
        if (!isDismissKey(event.nativeEvent) || !open) return;
        event.preventDefault();
        event.stopPropagation();
        setOpen(false);
        trigger.current?.focus();
      }}
    >
      <CollapsibleTrigger
        ref={trigger}
        aria-label={t("guides.settings")}
        title={t("guides.settings")}
        className={`${CONTROL} w3-sel-map relative flex grow cursor-pointer items-center justify-center ${TOOLBAR_INSET} text-start transition-colors ease-out focus-visible:after:visible`}
      >
        {t("guides.settingsLabel")}
        <ExpanderArrow />
      </CollapsibleTrigger>
      <CollapsiblePanel className="order-last flex basis-full flex-wrap gap-w3-tools">
        {GuideSite.literals.map((site) => (
          <label key={site} className={LEGEND_CHECK_ROW}>
            <GameCheckbox
              label={t("guides.toggle", { wiki: names[site] })}
              checked={sites.includes(site)}
              onChange={(checked) =>
                setSites((current) =>
                  checked === current.includes(site) ? current : toggled(current, site),
                )
              }
            />
            <span className={LEGEND_CHECK_LABEL}>{names[site]}</span>
          </label>
        ))}
      </CollapsiblePanel>
    </Collapsible>
  );
}
