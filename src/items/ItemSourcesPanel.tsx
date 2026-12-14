import { useAtomValue } from "@effect/atom-react";
import type { TFunction } from "i18next";
import { type ReactNode, useId } from "react";
import { Trans, useTranslation } from "react-i18next";
import { successOf, useOptionalDataAtom } from "../data/atlas-data.ts";
import { itemDetailsAtom } from "../data/item-details-data.ts";
import { namedItemText } from "../data/names.ts";
import { formatNumber } from "../i18n/numbers.ts";
import type {
  ItemId,
  LootFile,
  SearchFile,
  SearchItem,
  StringId,
  StringsFile,
} from "../data/schema.ts";
import { PANEL_GLASS, SECTION_HEADING, SUB_COUNTER } from "../ui/classes.ts";
import { ListAction } from "../ui/ListRow.tsx";
import { Facts, ItemIcon, LINE_TEXT, OWNED_MARK, QUALITY } from "../ui/ItemList.tsx";
import { ownedOfIds } from "../saves/owned.ts";
import { ownedLine } from "../saves/owned-words.ts";
import { ownedItemsAtom, ownedNamesAtom } from "../saves/save-view.ts";
import { detailPath, equippedAtom } from "./equipped-gear.ts";
import { ViewHeader } from "../ui/ViewHeader.tsx";
import { CatalogSources } from "./CatalogSources.tsx";
import { LootSources } from "./LootSources.tsx";
import { hasLootWays, type LootWays, lootWays } from "./loot-ways.ts";
import { QuestSources } from "./QuestSources.tsx";
import { type CatalogEntry, catalogEntry, withCatalogStrings } from "./catalog-browse.ts";
import {
  FitSources,
  OtherRegions,
  type SourcePanelProps,
  sourceRegions,
  sourceStatus,
} from "./SourceRegions.tsx";
import { type ItemSources, regionTotals } from "./sources.ts";
import { type ItemCatalogState, useItemCatalog } from "./useItemCatalog.ts";

function ItemComparison(props: {
  readonly listing: SearchItem | undefined;
  readonly name: StringId;
  readonly category: string;
  readonly loot: LootFile;
  readonly strings: StringsFile | undefined;
}): ReactNode {
  const { t, i18n } = useTranslation();
  const equipped = useAtomValue(equippedAtom(props.category));
  const catalog = useItemCatalog(equipped?.stats !== undefined);
  if (!equipped?.stats) return null;
  const matches = (item: { readonly nameStringId?: StringId; readonly category: string }) =>
    item.nameStringId === props.name && item.category === props.category;
  const listed = catalog._tag === "ready" ? catalog.catalog.items.filter(matches) : [];
  const items = listed.length ? listed : props.loot.items.filter(matches);
  const strings =
    catalog._tag === "ready" ? withCatalogStrings(props.strings, catalog.strings) : props.strings;
  return items.map((item, i) => (
    <ComparisonLines
      key={item.id}
      listing={props.listing}
      id={item.id}
      loot={props.loot}
      strings={strings}
      variant={
        items.length > 1
          ? t("items.browse.variant", { number: formatNumber(i + 1, i18n.language) })
          : undefined
      }
    />
  ));
}

function ComparisonLines(props: {
  readonly listing: SearchItem | undefined;
  readonly id: ItemId;
  readonly variant: string | undefined;
  readonly loot: LootFile;
  readonly strings: StringsFile | undefined;
}): ReactNode {
  const path = detailPath(props.loot, props.id);
  const details = successOf(useOptionalDataAtom(path !== undefined, itemDetailsAtom(path ?? "")));
  const facts = details?.items.find((item) => item.id === props.id);
  return facts ? (
    <div className="grid gap-w3-heading">
      {props.variant ? <h3 className={SECTION_HEADING}>{props.variant}</h3> : null}
      <Facts
        comparisonOnly
        listing={props.listing}
        facts={facts}
        loot={props.loot}
        strings={props.strings}
      />
    </div>
  ) : null;
}

function catalogStatus(entry: CatalogEntry, ways: LootWays | undefined, t: TFunction): string {
  if (
    entry.craftedBy.length > 0 ||
    entry.rewardOf.length > 0 ||
    entry.givenBy.length > 0 ||
    entry.placedBy.length > 0 ||
    entry.unnamedQuest !== undefined ||
    entry.known ||
    entry.account ||
    ways === undefined ||
    hasLootWays(ways)
  )
    return t("items.noPlace");
  return entry.notGiven ? t("items.notGiven") : t("items.noSource");
}

export type ItemSourcesState =
  | { readonly _tag: "loading" }
  | { readonly _tag: "failed" }
  | { readonly _tag: "ready"; readonly file: SearchFile; readonly found: ItemSources | undefined };

// docs/ui.md section 6.22: the panel chooses, the map shows. It names the item, sums up this
// region's sources and lists the other regions that have any; no place is listed.
export function ItemSourcesPanel(
  props: SourcePanelProps & {
    readonly name: StringId;
    readonly state: ItemSourcesState;
    // Asked for once the search file holds no row for the item (docs/ui.md section 6.22).
    readonly catalog?: ItemCatalogState;
    // How the loot tables give the item; undefined until the loot file loads.
    readonly loot?: LootFile | undefined;
    // 1 where the item is the page's subject: its entry dialog at the item's own address.
    readonly headingLevel?: 1 | 2;
  },
): ReactNode {
  const { t, i18n } = useTranslation();
  const headingId = useId();
  const { state } = props;
  const catalog = props.catalog ?? { _tag: "off" };
  const strings =
    catalog._tag === "ready" ? withCatalogStrings(props.strings, catalog.strings) : props.strings;
  const name = namedItemText(strings, props.name) ?? t("items.unnamed");
  const heading = t("items.heading", { name });
  const found = state._tag === "ready" ? state.found : undefined;
  const file = state._tag === "ready" ? state.file : undefined;
  const entry =
    state._tag === "ready" && found === undefined && catalog._tag === "ready"
      ? catalogEntry(catalog.catalog, props.name)
      : undefined;
  const totals = found === undefined ? [] : regionTotals(found);
  const { current, others } = sourceRegions(file, totals, props.region, props.regions, strings);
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
  const listing = file?.items.find((item) => item.nameStringId === props.name);
  const category = entry?.category ?? listing?.category;
  const ownedItems = useAtomValue(ownedItemsAtom);
  const ownedNames = useAtomValue(ownedNamesAtom);
  // The catalogue names every item, the loot file only those with a way to get them.
  const owned = ownedLine(
    catalog._tag === "ready"
      ? ownedOfIds(
          ownedItems,
          catalog.catalog.items.flatMap((item) =>
            item.nameStringId === props.name ? [item.id] : [],
          ),
        )
      : ownedNames.get(props.name),
    t,
    i18n.language,
  );

  function status(): string | undefined {
    if (state._tag === "loading") return t("items.loading");
    if (state._tag === "failed") return t("items.failed");
    if (found === undefined) {
      if (catalog._tag === "loading") return t("items.loading");
      if (catalog._tag === "failed") return t("items.catalogFailed");
      return entry === undefined ? t("items.unknown") : catalogStatus(entry, ways, t);
    }
    if (totals.length === 0 && diagrams.length === 0 && quests.length === 0)
      return t("items.unknown");
    return undefined;
  }

  return (
    <section
      ref={props.ref}
      tabIndex={-1}
      aria-labelledby={headingId}
      className={`${props.embedded ? "" : PANEL_GLASS} grid gap-w3-block p-w3-inset text-w3-body w3-type-counter ${props.className ?? ""}`}
    >
      <ViewHeader
        headingId={headingId}
        level={props.headingLevel ?? 2}
        tone="sentence"
        heading={
          // One sentence, so a language may put the name anywhere in it.
          <Trans
            i18nKey="items.headingRich"
            values={{ name }}
            components={{
              name: <span className={QUALITY.get(found?.quality ?? entry?.quality ?? 1)} />,
            }}
          />
        }
        {...sourceStatus(status(), current, t, i18n.language)}
        icon={<ItemIcon icon={found?.icon ?? entry?.icon} />}
        {...(props.onCopyLink === undefined
          ? {}
          : { copy: { name: t("share.item"), onCopy: props.onCopyLink } })}
        close={{ label: t("items.closeLabel", { heading }), onClose: props.onClose }}
      />
      {baseName === undefined ? null : (
        <p className={SUB_COUNTER}>{t("items.ngPlus", { base: baseName })}</p>
      )}
      {owned === undefined ? null : (
        <p className={OWNED_MARK}>{t("items.inYourSave", { owned })}</p>
      )}
      <FitSources onFit={props.onFit} />
      {category && props.loot ? (
        <ItemComparison
          listing={listing}
          name={props.name}
          category={category}
          loot={props.loot}
          strings={strings}
        />
      ) : null}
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
          <h3 className={SECTION_HEADING}>{t("items.craftedFrom")}</h3>
          <ul>
            {diagrams.map(({ diagram, name: diagramName }) => {
              const label = t("items.craftedFromItem", { name: diagramName });
              const learned = ownedLine(ownedNames.get(diagram.nameStringId), t, i18n.language);
              return (
                <li key={diagram.nameStringId} className="odd:bg-w3-list-band">
                  <ListAction
                    onClick={() => props.onOpenItem(diagram.nameStringId)}
                    aria-label={
                      learned === undefined
                        ? label
                        : t("items.withOwned", { label, owned: learned })
                    }
                  >
                    <ItemIcon icon={diagram.icon} />
                    <span className={`${LINE_TEXT} ${QUALITY.get(diagram.quality ?? 1) ?? ""}`}>
                      {diagramName}
                    </span>
                    {learned === undefined ? null : (
                      <span className={`${LINE_TEXT} ${OWNED_MARK}`}>{learned}</span>
                    )}
                  </ListAction>
                </li>
              );
            })}
          </ul>
        </div>
      )}
      <QuestSources
        reward
        heading={t("items.rewards")}
        quests={quests}
        strings={strings}
        className="grid gap-w3-heading"
      />
      <OtherRegions others={others} onRegion={props.onRegion} />
    </section>
  );
}
