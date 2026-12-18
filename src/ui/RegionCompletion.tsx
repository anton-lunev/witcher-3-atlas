import { useAtomValue } from "@effect/atom-react";
import { AsyncResult } from "effect/reactivity";
import { Popover, PopoverContent, PopoverTitle, PopoverTrigger } from "@ui-sdk/react/popover";
import { useRef, useState, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import {
  featuredContainersAtom,
  featuresAtom,
  merchantsAtom,
  questsAtom,
  successOf,
  useDataAtom,
} from "../data/atlas-data.ts";
import { completionKeys, sumTallies, tallyGroups } from "../data/completion.ts";
import { categoryName } from "../data/names.ts";
import type { CompletionGroup, LegendFile, RegionId, StringsFile } from "../data/schema.ts";
import { formatNumber } from "../i18n/numbers.ts";
import { hideLegendCountsAtom } from "../state/preferences.ts";
import { progressAtom } from "../state/progress-storage.ts";
import { CompletionMeter } from "./CompletionMeter.tsx";
import { popupSurface } from "./menu-classes.ts";

// A pointer passing over the row on its way down the tab opens nothing (docs/ui.md section 6.21).
const CARD_DELAY = 200;
const CARD_CLOSE_DELAY = 150;

interface RegionProps {
  readonly region: RegionId;
  readonly legend: LegendFile | undefined;
  readonly strings: StringsFile | undefined;
}

// The region's figure over the files its legend counts, so it always agrees with the row counts
// (docs/ui.md section 6.21). The atoms are the page's own, so this makes no request of its own.
function useRegionTallies(props: RegionProps) {
  const progress = useAtomValue(progressAtom);
  const hideCounts = useAtomValue(hideLegendCountsAtom);
  const featuresFile = successOf(useDataAtom(featuresAtom(props.region)));
  const featured = useDataAtom(featuredContainersAtom(props.region));
  const quests = useDataAtom(questsAtom(props.region));
  const merchants = useDataAtom(merchantsAtom(props.region));
  // Only every counted file loaded gives the rows' sum: one still loading would make the figure
  // grow, one failed would drop its groups and disagree with the world view.
  if (
    hideCounts ||
    featuresFile === undefined ||
    !AsyncResult.isSuccess(featured) ||
    !AsyncResult.isSuccess(quests) ||
    !AsyncResult.isSuccess(merchants)
  ) {
    return undefined;
  }
  const tallies = tallyGroups(
    completionKeys({
      features: featuresFile.features,
      featured: featured.value,
      quests: quests.value,
      merchants: merchants.value,
    }),
    progress,
  );
  const overall = sumTallies(tallies);
  return overall.total === 0 ? undefined : { tallies, overall };
}

export function RegionCompletion(props: RegionProps): ReactNode {
  const { t, i18n } = useTranslation();
  const completion = useRegionTallies(props);
  const line = useRef<HTMLDivElement>(null);
  // The card spans the tab's top row, completion and View, on the panel's content edges.
  const [anchor] = useState(() => ({
    getBoundingClientRect: (): DOMRect =>
      (line.current?.parentElement?.parentElement ?? line.current)?.getBoundingClientRect() ??
      new DOMRect(),
  }));
  if (completion === undefined) return null;
  const names: Readonly<Record<CompletionGroup, string>> = {
    general: t("filters.group.travel"),
    exploration:
      categoryName("exploration", props.strings, props.legend) ?? t("filters.category.exploration"),
    buffs: categoryName("buffs", props.strings, props.legend) ?? t("filters.category.buffs"),
    other: t("filters.category.other"),
    hidden: t("filters.category.hidden"),
    main: t("quests.journalType.main"),
    secondary: t("quests.journalType.secondary"),
    contract: t("quests.journalType.contract"),
    "treasure-hunt": t("quests.journalType.treasureHunt"),
    notable: t("catalog.notableContainers"),
    merchants: t("catalog.merchants"),
  };
  return (
    <Popover openOnHover delay={CARD_DELAY} closeDelay={CARD_CLOSE_DELAY}>
      <div ref={line} className="relative">
        <CompletionMeter
          label={t("completion.region")}
          caption={t("completion.heading")}
          found={completion.overall.found}
          total={completion.overall.total}
          className="px-2"
        />
        {/* The meter stays a meter for readers and agents; the trigger lies over it, unnamed by it. */}
        <PopoverTrigger
          aria-label={t("completion.details")}
          // The row's height, as View beside it, so touch has its 44 px (docs/ui.md section 6.21).
          className="absolute inset-x-0 top-1/2 min-h-10 -translate-y-1/2 cursor-default pointer-coarse:min-h-11"
        />
      </div>
      <PopoverContent
        // In the page's top layer its glass blurs what is under it; inside the panel it would not.
        container={document.body}
        anchor={anchor}
        side="bottom"
        align="start"
        sideOffset={4}
        collisionPadding={8}
        className={popupSurface({
          fill: "glass",
          className:
            "pointer-events-auto z-50 grid w-(--anchor-width) max-w-(--available-width) gap-1 border border-w3-control-edge w3-scroll *:mx-0.75",
        })}
      >
        <PopoverTitle className="pt-1 text-w3-body w3-type-counter">
          {t("completion.details")}
        </PopoverTitle>
        <dl className="grid grid-cols-1 gap-x-4 gap-y-w3-tools pb-1 lg:grid-cols-2">
          {completion.tallies.map(({ group, total, found }) => (
            <div key={group} className="flex items-baseline gap-2 w3-type-counter">
              <dt className="min-w-0 text-w3-body">{names[group]}</dt>
              <dd className="ms-auto text-w3-title whitespace-nowrap tabular-nums">
                {t("progress.foundCount", {
                  found: formatNumber(found, i18n.language),
                  total: formatNumber(total, i18n.language),
                })}
              </dd>
            </div>
          ))}
        </dl>
      </PopoverContent>
    </Popover>
  );
}
