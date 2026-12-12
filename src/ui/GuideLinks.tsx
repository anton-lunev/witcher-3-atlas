import { isDismissKey } from "../shortcuts/escape.ts";
import { useAtom, useAtomValue } from "@effect/atom-react";
import { Button } from "../components/ui/button.tsx";
import { Tooltip, TooltipContent, TooltipTrigger } from "@ui-sdk/react/tooltip";
import { ExternalLinkIcon } from "lucide-react";
import { use, useRef, useState, type ReactNode } from "react";
import type { TFunction } from "i18next";
import { useTranslation } from "react-i18next";
import { plainGameText } from "../data/names.ts";
import { guideSitesAtom, GuideSite } from "../state/preferences.ts";
import { toggled } from "./FilterRow.tsx";
import { Disclosure, DisclosurePanel, DisclosureTrigger } from "./Disclosure.tsx";
import { ActionDensityContext } from "./action-density.ts";
import { CheckControl } from "./CheckControl.tsx";

const WIKIS = {
  fandom: { base: "https://witcher.fandom.com/wiki/", separator: "_" },
  fextralife: {
    base: "https://thewitcher3.wiki.fextralife.com/",
    separator: "+",
  },
} as const;

function guideNames(t: TFunction) {
  return { fandom: t("guides.fandom"), fextralife: t("guides.fextralife") };
}

function guideUrl(site: GuideSite, title: string): string {
  const { base, separator } = WIKIS[site];
  return base + plainGameText(title).trim().split(/\s+/u).map(encodeURIComponent).join(separator);
}

export function useGuideSites(title: string | undefined): ReadonlyArray<GuideSite> {
  const sites = useAtomValue(guideSitesAtom);
  return title === undefined || plainGameText(title).trim() === "" ? [] : sites;
}

// In a compact action row each link is an icon that names its site in a tooltip (docs/ui.md §6.8).
export function GuideLinks(props: { readonly title: string }): ReactNode {
  const { t } = useTranslation();
  const names = guideNames(t);
  const sites = useGuideSites(props.title);
  const compact = use(ActionDensityContext) === "compact";
  if (sites.length === 0) return null;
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
              variant="guide"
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
  const names = guideNames(t);
  const [sites, setSites] = useAtom(guideSitesAtom);
  const [open, setOpen] = useState(false);
  const trigger = useRef<HTMLButtonElement>(null);
  return (
    <Disclosure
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
      <DisclosureTrigger
        ref={trigger}
        aria-label={t("guides.settings")}
        title={t("guides.settings")}
        variant="toolbar"
      >
        {t("guides.settingsLabel")}
      </DisclosureTrigger>
      <DisclosurePanel className="order-last flex basis-full flex-wrap gap-w3-tools">
        {GuideSite.literals.map((site) => (
          <CheckControl
            key={site}
            variant="legend"
            label={t("guides.toggle", { wiki: names[site] })}
            text={names[site]}
            checked={sites.includes(site)}
            onChange={(checked) =>
              setSites((current) =>
                checked === current.includes(site) ? current : toggled(current, site),
              )
            }
          />
        ))}
      </DisclosurePanel>
    </Disclosure>
  );
}
