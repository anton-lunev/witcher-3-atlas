import { Button } from "@ui-sdk/react/button";
import type { ReactNode } from "react";
import { use, useId } from "react";
import { namedItemText, regionName } from "../data/names.ts";
import type { StringId } from "../data/schema.ts";
import { formatNumber } from "../i18n/numbers.ts";
import { DETAIL_LINK, SUB_TEXT } from "../ui/classes.ts";
import type { RowWords } from "./row-label.ts";
import { RowPlace } from "./selected-row.ts";
import { sourceRegions } from "./SourceRegions.tsx";
import { type ItemSources, type RegionTotal, findSources, regionTotals } from "./sources.ts";

const DIAGRAM = "crafting_schematic";

function kinds(total: RegionTotal, words: RowWords): string {
  const { t, language } = words;
  const part = (
    key:
      | "items.browse.kind.sold"
      | "items.browse.kind.found"
      | "items.browse.kind.picked"
      | "items.browse.kind.may",
    count: number,
  ) => (count === 0 ? [] : [t(key, { count, formatted: formatNumber(count, language) })]);
  return [
    ...part("items.browse.kind.sold", total.sold),
    ...part("items.browse.kind.found", total.found),
    ...part("items.browse.kind.picked", total.picked),
    ...part("items.browse.kind.may", total.may),
  ].join(" · ");
}

function Regions(props: {
  readonly found: ItemSources;
  readonly name: string;
  readonly words: RowWords;
}): ReactNode {
  const place = use(RowPlace);
  const { file, strings, regions, t } = props.words;
  if (place === undefined) return null;
  const { others } = sourceRegions(file, regionTotals(props.found), place.region, regions, strings);
  if (others.length === 0) return null;
  return [
    <span key="">{t("items.selected.elsewhere")}</span>,
    ...others.map((other) => {
      const summary = kinds(other.total, props.words);
      return (
        <Button
          key={other.id}
          onClick={() => place.onRegion(other.id)}
          aria-label={t("items.selected.show", { name: props.name, region: other.name, summary })}
          className={DETAIL_LINK}
        >
          {t("items.selected.region", { region: other.name, summary })}
        </Button>
      );
    }),
  ];
}

export function useWhereElse(selected: StringId | undefined, title: string, words: RowWords) {
  const id = useId();
  if (!selected) return undefined;
  const place = use(RowPlace);
  if (!place) return undefined;
  const { file, strings, regions, t } = words;
  const found = findSources(file, selected);
  if (found?.kind !== "item") return undefined;
  const listed = regions.find((each) => each.id === place.region);
  const here = listed === undefined ? place.region : regionName(listed, strings);
  const totals = regionTotals(found);
  const { current, others } = sourceRegions(file, totals, place.region, regions, strings);
  const diagrams = [...new Set(found.crafted)].flatMap((at) => {
    const item = file.items[at];
    const sources = item && findSources(file, item.nameStringId);
    const name = namedItemText(strings, item?.nameStringId);
    return item && sources && name ? [{ item, sources, name }] : [];
  });
  const lines: Array<ReactNode> = [];
  if (current === undefined && others.length > 0)
    lines.push(
      <span key="own" className="flex flex-wrap items-baseline gap-x-1.5">
        <span>{t("items.selected.notHere", { region: here })}</span>
        <Regions found={found} name={title} words={words} />
      </span>,
    );
  const used = new Set([title]);
  for (const { item, sources, name: base } of diagrams) {
    let name = base;
    for (let index = 2; used.has(name) && index <= used.size + 1; index++)
      name = t("items.browse.distinctName", {
        name: base,
        distinction: t("items.browse.variant", { number: formatNumber(index, words.language) }),
      });
    used.add(name);
    const learned = place.learned?.has(item.nameStringId);
    const local = regionTotals(sources).find(
      (total) => file.regions[total.region] === place.region,
    );
    lines.push(
      <span key={item.nameStringId} className="flex flex-wrap items-baseline gap-x-1.5">
        <span>{t("items.selected.crafted", { name })}</span>
        {learned === undefined ? (
          <span>{t("items.loading")}</span>
        ) : learned ? (
          <span className="text-w3-quest">
            {item.category === DIAGRAM ? t("items.selected.learned") : t("items.selected.known")}
          </span>
        ) : sources.sources.length === 0 ? (
          <span>{t("items.noPlace")}</span>
        ) : (
          <>
            <span>
              {local === undefined
                ? t("items.selected.notHere", { region: here })
                : t("items.selected.here", { summary: kinds(local, words) })}
            </span>
            <Regions found={sources} name={name} words={words} />
          </>
        )}
      </span>,
    );
  }
  if (lines.length === 0) return undefined;
  return {
    id,
    line: (
      <div
        id={id}
        className={`grid gap-0.5 w3-list-inset pb-1 wrap-anywhere ${SUB_TEXT} w3-type-counter`}
      >
        {lines}
      </div>
    ),
  };
}
