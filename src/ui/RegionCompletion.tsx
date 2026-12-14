import { useAtomValue } from "@effect/atom-react";
import { AsyncResult } from "effect/reactivity";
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
import { CompletionMeter } from "./CompletionMeter.tsx";
import { Disclosure, DisclosurePanel, DisclosureTrigger } from "./Disclosure.tsx";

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
  const { t } = useTranslation();
  const completion = useRegionTallies(props);
  if (completion === undefined) return null;
  return (
    <CompletionMeter
      label={t("completion.region")}
      caption={t("completion.heading")}
      found={completion.overall.found}
      total={completion.overall.total}
      className="px-2"
    />
  );
}

// Completion by category, in the Filters tab's View options.
export function CompletionDetails(props: RegionProps): ReactNode {
  const { t, i18n } = useTranslation();
  const completion = useRegionTallies(props);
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
    <Disclosure>
      <DisclosureTrigger>{t("completion.details")}</DisclosureTrigger>
      <DisclosurePanel>
        <dl className="mt-1 grid grid-cols-1 gap-x-4 gap-y-0.5 px-2 lg:grid-cols-2">
          {completion.tallies.map(({ group, total, found }) => (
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
      </DisclosurePanel>
    </Disclosure>
  );
}
