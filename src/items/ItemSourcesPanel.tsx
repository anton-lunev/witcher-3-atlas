import { Button } from "@ui-sdk/react/button";
import { Button as TextButton } from "../components/ui/button.tsx";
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
import { LIST_ACTION, PANEL_GLASS } from "../ui/classes.ts";
import { CloseButton } from "../ui/CloseButton.tsx";
import { CopyLinkButton } from "../ui/CopyLinkButton.tsx";
import { ItemIcon, LINE_TEXT, QUALITY } from "../ui/ItemList.tsx";
import { CatalogSources } from "./CatalogSources.tsx";
import { LootSources } from "./LootSources.tsx";
import { hasLootWays, lootWays } from "./loot-ways.ts";
import { QUEST_LIST } from "./quest-list.ts";
import { catalogEntry, withCatalogStrings } from "./catalog-browse.ts";
import { type ItemSources, type RegionTotal, regionTotals } from "./sources.ts";
import type { ItemCatalogState } from "./useItemCatalog.ts";

const SUB = "w3-type-counter text-w3-sub";
const HEADING = "w3-type-counter text-w3-title";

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
  readonly embedded?: boolean;
  // 1 where the item is the page's subject: its entry dialog at the item's own address.
  readonly headingLevel?: 1 | 2;
  readonly className?: string;
}): ReactNode {
  const { t, i18n } = useTranslation();
  const headingId = useId();
  const { state } = props;
  const Heading = props.headingLevel === 1 ? "h1" : "h2";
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
      tabIndex={-1}
      aria-labelledby={headingId}
      className={`${props.embedded ? "" : PANEL_GLASS} grid gap-w3-block p-w3-inset text-w3-body w3-type-counter ${props.className ?? ""}`}
    >
      <div className="flex items-start gap-2.5">
        <div className="grid min-w-0 flex-1">
          {/* One sentence, so a language may put the name anywhere in it. */}
          <Heading id={headingId} className="w3-type-row text-w3-sub">
            <Trans
              i18nKey="items.headingRich"
              values={{ name }}
              components={{
                name: <span className={QUALITY.get(found?.quality ?? entry?.quality ?? 1)} />,
              }}
            />
          </Heading>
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
        <ItemIcon icon={found?.icon ?? entry?.icon} />
        {/* 4 px out, so the × sits 4 px inside the frame. */}
        <div className="-me-1 -mt-1 flex">
          {props.onCopyLink === undefined ? null : (
            <CopyLinkButton name={t("share.item")} onCopy={props.onCopyLink} />
          )}
          <CloseButton label={t("items.closeLabel", { heading })} onClick={props.onClose} />
        </div>
      </div>
      {baseName === undefined ? null : (
        <p className={SUB}>{t("items.ngPlus", { base: baseName })}</p>
      )}
      {props.onFit === undefined ? null : (
        <div className="flex flex-wrap items-stretch gap-2.5">
          <TextButton onClick={props.onFit}>{t("items.fit")}</TextButton>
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
        />
      )}
      {diagrams.length === 0 ? null : (
        <div className="grid gap-w3-heading">
          <h3 className={HEADING}>{t("items.craftedFrom")}</h3>
          <ul>
            {diagrams.map(({ diagram, name: diagramName }) => (
              <li key={diagram.nameStringId} className="odd:bg-w3-list-band">
                <Button
                  onClick={() => props.onOpenItem(diagram.nameStringId)}
                  aria-label={t("items.craftedFromItem", { name: diagramName })}
                  className={LIST_ACTION}
                >
                  <ItemIcon icon={diagram.icon} />
                  <span className={`${LINE_TEXT} ${QUALITY.get(diagram.quality ?? 1) ?? ""}`}>
                    {diagramName}
                  </span>
                </Button>
              </li>
            ))}
          </ul>
        </div>
      )}
      {quests.length === 0 ? null : (
        <div className="grid gap-w3-heading">
          <h3 className={HEADING}>{t("items.rewards")}</h3>
          <div className={QUEST_LIST}>
            {quests.map((quest) => (
              <QuestLink key={quest.id} quest={quest.id} title={questTitle(quest.titleStringId)} />
            ))}
          </div>
        </div>
      )}
      {others.length === 0 ? null : (
        <div className="grid gap-w3-heading">
          <h3 className={HEADING}>{t("items.otherRegions")}</h3>
          <ul>
            {others.map((other) => {
              const summary = sourceSummary(other.total, t, i18n.language);
              return (
                <li key={other.id} className="odd:bg-w3-list-band">
                  <Button
                    onClick={() => props.onRegion(other.id)}
                    aria-label={t("items.regionLabel", { region: other.name, summary })}
                    className={`${LIST_ACTION} flex-col items-start gap-0`}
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
