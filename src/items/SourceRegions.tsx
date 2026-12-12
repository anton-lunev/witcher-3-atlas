import type { TFunction } from "i18next";
import type { ReactNode, Ref } from "react";
import { useTranslation } from "react-i18next";
import { Button as TextButton } from "../components/ui/button.tsx";
import { regionName } from "../data/names.ts";
import type { AtlasEntry, RegionId, SearchFile, StringId, StringsFile } from "../data/schema.ts";
import { formatNumber } from "../i18n/numbers.ts";
import { ActionRow } from "../ui/ActionRow.tsx";
import { SECTION_HEADING, SUB_COUNTER } from "../ui/classes.ts";
import { ListAction } from "../ui/ListRow.tsx";
import type { RegionTotal } from "./sources.ts";

// "Picked at 52 spots · Sold by 3 merchants", in the order search sums up an item.
function sourceSummary(total: RegionTotal, t: TFunction, language: string | undefined): string {
  const part = (
    key:
      | "search.picked"
      | "search.soldByCount"
      | "search.foundInCount"
      | "items.wonFromCount"
      | "items.randomFromCount"
      | "items.mayHoldCount",
    count: number,
  ) => (count === 0 ? [] : [t(key, { count, formatted: formatNumber(count, language) })]);
  return [
    ...part("search.picked", total.picked),
    ...part("items.wonFromCount", total.won),
    ...part("search.soldByCount", total.sold),
    ...part("search.foundInCount", total.found),
    ...part("items.randomFromCount", total.random),
    ...part("items.mayHoldCount", total.may),
  ].join(" · ");
}

export interface SourcePanelProps {
  readonly ref?: Ref<HTMLElement>;
  readonly region: RegionId;
  readonly regions: AtlasEntry["regions"];
  readonly strings: StringsFile | undefined;
  readonly onFit: (() => void) | undefined;
  readonly onOpenItem: (name: StringId) => void;
  readonly onRegion: (region: RegionId) => void;
  readonly onClose: () => void;
  readonly onCopyLink?: ((opener: HTMLElement) => void) | undefined;
  readonly embedded?: boolean;
  readonly className?: string;
}

export function sourceRegions(
  file: SearchFile | undefined,
  totals: ReadonlyArray<RegionTotal>,
  region: RegionId,
  regions: AtlasEntry["regions"],
  strings: StringsFile | undefined,
) {
  const here = file?.regions.indexOf(region) ?? -1;
  const current = totals.find((total) => total.region === here);
  const others = totals.flatMap((total) => {
    const id = file?.regions[total.region];
    if (id === undefined || total.region === here) return [];
    const listed = regions.find((each) => each.id === id);
    return [{ id, name: listed === undefined ? id : regionName(listed, strings), total }];
  });
  return { current, others };
}

export function sourceStatus(
  status: string | undefined,
  current: RegionTotal | undefined,
  t: TFunction,
  language: string,
) {
  if (status !== undefined) return { status, statusRole: "status" as const };
  return {
    status:
      current === undefined
        ? t("items.noneHere")
        : t("items.here", { summary: sourceSummary(current, t, language) }),
  };
}

export function FitSources(props: Pick<SourcePanelProps, "onFit">): ReactNode {
  const { t } = useTranslation();
  if (props.onFit === undefined) return null;
  return (
    <ActionRow placement="view">
      <TextButton onClick={props.onFit}>{t("items.fit")}</TextButton>
    </ActionRow>
  );
}

export function OtherRegions(props: {
  readonly others: ReturnType<typeof sourceRegions>["others"];
  readonly onRegion: SourcePanelProps["onRegion"];
}): ReactNode {
  const { t, i18n } = useTranslation();
  const { others } = props;
  if (others.length === 0) return null;
  return (
    <div className="grid gap-w3-heading">
      <h3 className={SECTION_HEADING}>{t("items.otherRegions")}</h3>
      <ul>
        {others.map((other) => {
          const summary = sourceSummary(other.total, t, i18n.language);
          return (
            <li key={other.id} className="odd:bg-w3-list-band">
              <ListAction
                onClick={() => props.onRegion(other.id)}
                aria-label={t("items.regionLabel", { region: other.name, summary })}
                layout="stacked"
              >
                <span className="w3-type-row text-w3-text">{other.name}</span>
                <span className={SUB_COUNTER}>{summary}</span>
              </ListAction>
            </li>
          );
        })}
      </ul>
    </div>
  );
}
