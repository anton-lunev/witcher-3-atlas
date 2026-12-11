import { useAtom, useAtomValue } from "@effect/atom-react";
import { Collapsible, CollapsiblePanel, CollapsibleTrigger } from "@ui-sdk/react/collapsible";
import { AsyncResult, type Atom } from "effect/reactivity";
import type { ReactNode } from "react";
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
import { CATALOG_ACTION } from "./CatalogDetails.tsx";
import { CompletionMeter } from "./CompletionMeter.tsx";
import { ExpanderArrow } from "./ExpanderArrow.tsx";

// The region's figure over the files its legend counts, so it always agrees with the row badges
// (docs/ui.md section 6.21). The atoms are the page's own, so this makes no request of its own.
export function RegionCompletion(props: {
  readonly region: RegionId;
  readonly legend: LegendFile | undefined;
  readonly strings: StringsFile | undefined;
  readonly openAtom: Atom.Writable<boolean>;
}): ReactNode {
  const { t, i18n } = useTranslation();
  const progress = useAtomValue(progressAtom);
  const hideCounts = useAtomValue(hideLegendCountsAtom);
  const [open, setOpen] = useAtom(props.openAtom);
  const features = useDataAtom(featuresAtom(props.region));
  const featured = useDataAtom(featuredContainersAtom(props.region));
  const quests = useDataAtom(questsAtom(props.region));
  const merchants = useDataAtom(merchantsAtom(props.region));
  const featuresFile = successOf(features);
  // Only every counted file loaded gives the badges' sum: one still loading would make the figure
  // grow, one failed would drop its groups and disagree with the world view.
  if (
    hideCounts ||
    featuresFile === undefined ||
    !AsyncResult.isSuccess(featured) ||
    !AsyncResult.isSuccess(quests) ||
    !AsyncResult.isSuccess(merchants)
  ) {
    return null;
  }
  const tallies = tallyGroups(
    completionKeys({
      features: featuresFile.features,
      featured: successOf(featured),
      quests: successOf(quests),
      merchants: successOf(merchants),
    }),
    progress,
  );
  const overall = sumTallies(tallies);
  if (overall.total === 0) return null;
  const names: Readonly<Record<CompletionGroup, string>> = {
    general: categoryName("general", props.strings, props.legend) ?? t("filters.category.general"),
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
    <div className="grid gap-1 border-b border-w3-frame pb-2 lg:pb-1">
      <CompletionMeter
        label={t("completion.region")}
        caption={t("completion.heading")}
        found={overall.found}
        total={overall.total}
        className="px-2"
      />
      <Collapsible open={open} onOpenChange={setOpen}>
        <CollapsibleTrigger className={CATALOG_ACTION}>
          {t("completion.details")}
          <ExpanderArrow />
        </CollapsibleTrigger>
        <CollapsiblePanel>
          <dl className="mt-1 grid grid-cols-1 gap-x-4 gap-y-0.5 px-2 lg:grid-cols-2">
            {tallies.map(({ group, total, found }) => (
              <div key={group} className="flex items-baseline gap-2 w3-type-counter">
                <dt className="min-w-0 text-w3-body">{names[group]}</dt>
                <dd className="ms-auto text-w3-title tabular-nums">
                  {t("progress.foundCount", {
                    found: formatNumber(found, i18n.language),
                    total: formatNumber(total, i18n.language),
                  })}
                </dd>
              </div>
            ))}
          </dl>
        </CollapsiblePanel>
      </Collapsible>
    </div>
  );
}
