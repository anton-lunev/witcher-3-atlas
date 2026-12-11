import { Button } from "@ui-sdk/react/button";
import type { TFunction } from "i18next";
import { type ReactNode, type Ref, useId } from "react";
import { Trans, useTranslation } from "react-i18next";
import { namedItemText, plainGameText, regionName, textOf } from "../data/names.ts";
import type {
  AtlasEntry,
  LootFile,
  RegionId,
  SearchFile,
  StringId,
  StringsFile,
} from "../data/schema.ts";
import { formatNumber } from "../i18n/numbers.ts";
import { QuestLink } from "../quests/QuestLink.tsx";
import { PANEL_GLASS, TEXT_BUTTON } from "../ui/classes.ts";
import { CloseButton } from "../ui/CloseButton.tsx";
import { CopyLinkButton } from "../ui/CopyLinkButton.tsx";
import { ItemIcon, QUALITY } from "../ui/ItemList.tsx";
import { CatalogSources } from "./CatalogSources.tsx";
import { LootSources, type MonsterOpener } from "./LootSources.tsx";
import { hasLootWays, lootWays } from "./loot-ways.ts";
import { QUEST_LIST } from "./quest-list.ts";
import { catalogEntry, withCatalogStrings } from "./catalog-browse.ts";
import { type ItemSources, type RegionTotal, regionTotals } from "./sources.ts";
import type { ItemCatalogState } from "./useItemCatalog.ts";

const SUB = "w3-type-counter text-w3-sub";
const HEADING = "w3-type-counter text-w3-title";
const ROW_BUTTON =
  "flex w-full cursor-pointer items-center gap-2 px-2 py-1 text-start odd:bg-w3-row transition-colors ease-out hover:bg-w3-row-hover hover:text-w3-bright pointer-coarse:min-h-11";

// "Picked at 52 spots · Sold by 3 merchants", in the order search sums up an item.
export function sourceSummary(
  total: RegionTotal,
  t: TFunction,
  language: string | undefined,
): string {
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

export type ItemSourcesState =
  | { readonly _tag: "loading" }
  | { readonly _tag: "failed" }
  | { readonly _tag: "ready"; readonly file: SearchFile; readonly found: ItemSources | undefined };

// docs/ui.md section 6.22: the panel chooses, the map shows. It names the item, sums up this
// region's sources and lists the other regions that have any; no place is listed.
export function ItemSourcesPanel(props: {
  readonly ref?: Ref<HTMLElement>;
  readonly name: StringId;
  readonly state: ItemSourcesState;
  readonly region: RegionId;
  readonly regions: AtlasEntry["regions"];
  readonly strings: StringsFile | undefined;
  readonly onFit: (() => void) | undefined;
  readonly onOpenItem: (name: StringId) => void;
  readonly onRegion: (region: RegionId) => void;
  readonly onClose: () => void;
  readonly onCopyLink?: ((opener: HTMLElement) => void) | undefined;
  // Asked for once the search file holds no row for the item (docs/ui.md section 6.22).
  readonly catalog?: ItemCatalogState;
  // How the loot tables give the item; undefined until the loot file loads.
  readonly loot?: LootFile | undefined;
  readonly onOpenMonster?: MonsterOpener | undefined;
  readonly className?: string;
}): ReactNode {
  const { t, i18n } = useTranslation();
  const headingId = useId();
  const { state } = props;
  const catalog = props.catalog ?? { _tag: "off" };
  const strings =
    catalog._tag === "ready" ? withCatalogStrings(props.strings, catalog.strings) : props.strings;
  const questTitle = (id: StringId) => {
    const text = textOf(strings, id);
    return text === undefined ? undefined : plainGameText(text);
  };
  const name = namedItemText(strings, props.name) ?? t("items.unnamed");
  const heading = t("items.heading", { name });
  const found = state._tag === "ready" ? state.found : undefined;
  const file = state._tag === "ready" ? state.file : undefined;
  const entry =
    state._tag === "ready" && found === undefined && catalog._tag === "ready"
      ? catalogEntry(catalog.catalog, props.name)
      : undefined;
  const totals = found === undefined ? [] : regionTotals(found);
  const here = file === undefined ? -1 : file.regions.indexOf(props.region);
  const hereTotal = totals.find((total) => total.region === here);
  const others = totals.flatMap((total) => {
    const id = file?.regions[total.region];
    const listed = props.regions.find((each) => each.id === id);
    return id === undefined || total.region === here
      ? []
      : [{ id, name: listed === undefined ? id : regionName(listed, strings), total }];
  });
  const diagrams = (found?.crafted ?? []).flatMap((at) => {
    const diagram = file?.items[at];
    const diagramName = namedItemText(strings, diagram?.nameStringId);
    return diagram === undefined || diagramName === undefined
      ? []
      : [{ diagram, name: diagramName }];
  });
  const quests = (found?.quests ?? []).flatMap((at) => {
    const quest = file?.quests[at];
    return quest === undefined ? [] : [quest];
  });
  const ways =
    props.loot === undefined
      ? undefined
      : lootWays(props.loot, props.name, catalog._tag === "ready" ? catalog.catalog : undefined);
  const given = (how: "sold" | "found" | "may" | "picked") =>
    totals.some((total) => total[how] > 0);
  const baseName = namedItemText(strings, found?.ngPlusOf);
  const status =
    state._tag === "loading"
      ? t("items.loading")
      : state._tag === "failed"
        ? t("items.failed")
        : found === undefined && catalog._tag === "loading"
          ? t("items.loading")
          : found === undefined && catalog._tag === "failed"
            ? t("items.catalogFailed")
            : entry !== undefined
              ? entry.craftedBy.length +
                  entry.rewardOf.length +
                  entry.givenBy.length +
                  entry.placedBy.length >
                  0 ||
                entry.unnamedQuest !== undefined ||
                entry.known ||
                entry.account ||
                ways === undefined ||
                hasLootWays(ways)
                ? t("items.noPlace")
                : entry.notGiven
                  ? t("items.notGiven")
                  : t("items.noSource")
              : found === undefined ||
                  (totals.length === 0 && diagrams.length === 0 && quests.length === 0)
                ? t("items.unknown")
                : undefined;
  return (
    <section
      ref={props.ref}
      aria-labelledby={headingId}
      className={`${PANEL_GLASS} grid gap-2 p-2.5 text-w3-body ${props.className ?? ""}`}
    >
      <div className="flex items-start gap-2.5">
        <ItemIcon icon={found?.icon ?? entry?.icon} />
        <div className="grid min-w-0 flex-1">
          {/* One sentence, so a language may put the name anywhere in it. */}
          <h2 id={headingId} className="w3-type-row text-w3-sub">
            <Trans
              i18nKey="items.headingRich"
              values={{ name }}
              components={{
                name: <span className={QUALITY.get(found?.quality ?? entry?.quality ?? 1)} />,
              }}
            />
          </h2>
          {status === undefined ? (
            <p className={SUB}>
              {hereTotal === undefined
                ? t("items.noneHere")
                : t("items.here", { summary: sourceSummary(hereTotal, t, i18n.language) })}
            </p>
          ) : (
            <p role="status" className={SUB}>
              {status}
            </p>
          )}
        </div>
        {/* 6 px out, so the × sits 4 px inside the frame, as the place card's does. */}
        <CloseButton
          label={t("items.closeLabel", { heading })}
          onClick={props.onClose}
          className="-me-1.5 -mt-1.5"
        />
      </div>
      {baseName === undefined ? null : (
        <p className={SUB}>{t("items.ngPlus", { base: baseName })}</p>
      )}
      {props.onFit === undefined && props.onCopyLink === undefined ? null : (
        <div className="flex flex-wrap items-stretch gap-2.5">
          {props.onFit === undefined ? null : (
            <Button onClick={props.onFit} className={`${TEXT_BUTTON} min-h-10`}>
              {t("items.fit")}
            </Button>
          )}
          {props.onCopyLink === undefined ? null : (
            <CopyLinkButton name={t("share.item")} onCopy={props.onCopyLink} className="min-h-10" />
          )}
        </div>
      )}
      {entry === undefined || catalog._tag !== "ready" ? null : (
        <CatalogSources
          entry={entry}
          strings={catalog.strings}
          onOpenItem={props.onOpenItem}
          ways={ways}
        />
      )}
      {ways === undefined || state._tag !== "ready" ? null : (
        <LootSources
          ways={ways}
          strings={strings}
          soldOnMap={given("sold")}
          heldOnMap={given("found") || given("may")}
          pickedOnMap={given("picked")}
          onOpenMonster={props.onOpenMonster}
        />
      )}
      {diagrams.length === 0 ? null : (
        <div className="grid gap-1">
          <h3 className={HEADING}>{t("items.craftedFrom")}</h3>
          <ul>
            {diagrams.map(({ diagram, name: diagramName }) => (
              <li key={diagram.nameStringId} className="contents">
                <Button
                  onClick={() => props.onOpenItem(diagram.nameStringId)}
                  aria-label={t("items.craftedFromItem", { name: diagramName })}
                  className={ROW_BUTTON}
                >
                  <ItemIcon icon={diagram.icon} />
                  <span className={QUALITY.get(diagram.quality ?? 1)}>{diagramName}</span>
                </Button>
              </li>
            ))}
          </ul>
        </div>
      )}
      {quests.length === 0 ? null : (
        <div className="grid gap-1">
          <h3 className={HEADING}>{t("items.rewards")}</h3>
          <div className={QUEST_LIST}>
            {quests.map((quest) => (
              <QuestLink key={quest.id} quest={quest.id} title={questTitle(quest.titleStringId)} />
            ))}
          </div>
        </div>
      )}
      {others.length === 0 ? null : (
        <div className="grid gap-1">
          <h3 className={HEADING}>{t("items.otherRegions")}</h3>
          <ul>
            {others.map((other) => {
              const summary = sourceSummary(other.total, t, i18n.language);
              return (
                <li key={other.id} className="contents">
                  <Button
                    onClick={() => props.onRegion(other.id)}
                    aria-label={t("items.regionLabel", { region: other.name, summary })}
                    className={`${ROW_BUTTON} flex-col items-start gap-0`}
                  >
                    <span className="w3-type-row text-w3-text">{other.name}</span>
                    <span className={SUB}>{summary}</span>
                  </Button>
                </li>
              );
            })}
          </ul>
        </div>
      )}
    </section>
  );
}
