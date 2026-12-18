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

// The region's figure; resting on it, focusing it from the keyboard or tapping it shows the
// breakdown by category in a card (docs/ui.md section 6.21).
export function RegionCompletion(props: RegionProps): ReactNode {
  const { t, i18n } = useTranslation();
  const completion = useRegionTallies(props);
  const [open, setOpen] = useState<false | "preview" | "press">(false);
  const card = useRef<HTMLDivElement>(null);
  const line = useRef<HTMLDivElement>(null);
  // The card spans the tab's top row, completion and View, on the panel's content edges.
  const [anchor] = useState(() => ({
    getBoundingClientRect: (): DOMRect =>
      (line.current?.parentElement?.parentElement ?? line.current)?.getBoundingClientRect() ??
      new DOMRect(),
  }));
  // Closing a card that holds focus hands it back to the row; that is not a new visit.
  const returning = useRef(false);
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
    <Popover
      open={open !== false}
      openOnHover
      delay={CARD_DELAY}
      closeDelay={CARD_CLOSE_DELAY}
      onOpenChange={(next, details) => {
        // A press on the previewed row keeps the card, as on an item row.
        if (!next && open === "preview" && details.reason === "trigger-press") {
          details.cancel();
          setOpen("press");
          return;
        }
        if (!next) {
          returning.current =
            details.reason !== "outside-press" &&
            details.reason !== "focus-out" &&
            card.current?.contains(document.activeElement) === true;
        }
        setOpen(next && (details.reason === "trigger-hover" ? "preview" : "press"));
      }}
    >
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
          onFocus={(event) => {
            const back = returning.current;
            returning.current = false;
            if (!open && !back && event.currentTarget.matches(":focus-visible")) setOpen("preview");
          }}
        />
      </div>
      <PopoverContent
        ref={card}
        // In the page's top layer its glass blurs what is under it; inside the panel it would not.
        container={document.body}
        anchor={anchor}
        side="bottom"
        align="start"
        sideOffset={4}
        collisionPadding={8}
        {...(open === "preview" ? { initialFocus: "none", finalFocus: "none" } : {})}
        className={popupSurface({
          fill: "glass",
          fit: "content",
          className:
            "pointer-events-auto z-50 grid w-(--anchor-width) max-w-(--available-width) gap-1",
        })}
      >
        <PopoverTitle className="px-1 pt-1 text-w3-body w3-type-counter">
          {t("completion.details")}
        </PopoverTitle>
        <dl className="grid grid-cols-1 gap-x-4 gap-y-0.5 px-1 pb-1 lg:grid-cols-2">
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
