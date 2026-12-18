import { useAtomValue } from "@effect/atom-react";
import type { ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { namedItemText, textOf } from "../data/names.ts";
import type { StringId, StringsFile } from "../data/schema.ts";
import { SECTION_HEADING, SUB_COUNTER } from "../ui/classes.ts";
import type { Owned } from "../saves/owned.ts";
import { ownedItemsAtom } from "../saves/save-view.ts";
import { useOwnedBadges } from "../saves/owned-words.ts";
import { ItemIcon, type ItemLook, LINE_TEXT, OWNED_MARK, QUALITY } from "../ui/ItemList.tsx";
import { ListAction, listLine } from "../ui/ListRow.tsx";
import type { CatalogEntry } from "./catalog-browse.ts";
import { type LootWays, withoutQuestLoot } from "./loot-ways.ts";
import { QuestSources } from "./QuestSources.tsx";

const ROW = listLine({ kind: "action" });

// docs/ui.md section 6.22, An item with no place: how to get it instead. A diagram opens its own
// view, whose places are pins; a quest opens in the journal when this region lists it. A quest
// whose loot already holds the item is left to the loot's group.
export function CatalogSources(props: {
  readonly entry: CatalogEntry;
  readonly strings: StringsFile;
  readonly onOpenItem: (name: StringId) => void;
  readonly ways?: LootWays | undefined;
}): ReactNode {
  const { t } = useTranslation();
  const owned = useAtomValue(ownedItemsAtom);
  const { entry, strings, ways } = props;
  // The loot's own line says so when a quest's loot holds it.
  const unnamed =
    ways === undefined ||
    (!ways.questLoot && ways.quests.length === 0 && !ways.placedUnknown && ways.placed.length === 0)
      ? entry.unnamedQuest
      : undefined;
  const diagrams = entry.craftedBy.map((diagram) => ({
    diagram,
    name:
      namedItemText(strings, diagram.nameStringId) ??
      (diagram.kindStringId === undefined ? undefined : textOf(strings, diagram.kindStringId)),
  }));
  return (
    <>
      {entry.known ? <p className={SUB_COUNTER}>{t("items.known")}</p> : null}
      {entry.account ? <p className={SUB_COUNTER}>{t("items.account")}</p> : null}
      {diagrams.length === 0 ? null : (
        <div className="grid gap-1">
          <h3 className={SECTION_HEADING}>{t("items.craftedFrom")}</h3>
          <ul>
            {diagrams.map(({ diagram, name }) => (
              <DiagramLine
                key={diagram.id}
                diagram={diagram}
                name={name}
                owned={owned.get(diagram.id)}
                onOpenItem={props.onOpenItem}
              />
            ))}
          </ul>
        </div>
      )}
      <QuestSources reward heading={t("items.rewards")} quests={entry.rewardOf} strings={strings} />
      <QuestSources
        heading={t("items.givenIn")}
        quests={withoutQuestLoot(entry.givenBy, ways)}
        strings={strings}
      />
      <QuestSources
        heading={t("items.placedIn")}
        quests={withoutQuestLoot(entry.placedBy, ways)}
        strings={strings}
      />
      {unnamed === undefined ? null : (
        <p className={SUB_COUNTER}>
          {t(unnamed === "given" ? "items.givenUnknown" : "items.placedUnknown")}
        </p>
      )}
    </>
  );
}

export function DiagramLine(props: {
  readonly diagram: ItemLook;
  readonly name: string | undefined;
  readonly owned: Owned | undefined;
  readonly onOpenItem: (name: StringId) => void;
}): ReactNode {
  const { t } = useTranslation();
  const { diagram, name } = props;
  const { line: ownedLine } = useOwnedBadges();
  const mark = ownedLine(props.owned, diagram.category);
  const named = diagram.nameStringId;
  const label = t("items.craftedFromItem", { name: name ?? t("items.unnamed") });
  const content = (
    <>
      <ItemIcon icon={diagram.icon} />
      <span className={`min-w-0 wrap-anywhere ${LINE_TEXT}`}>
        <span className={QUALITY.get(diagram.quality ?? 1)}>{name ?? t("items.unnamed")}</span>
        {mark && <span className={`ms-2 ${OWNED_MARK}`}>{mark}</span>}
      </span>
    </>
  );
  return (
    <li className="odd:bg-w3-list-band">
      {named === undefined || name === undefined ? (
        <span className={ROW}>{content}</span>
      ) : (
        <ListAction
          onClick={() => props.onOpenItem(named)}
          aria-label={mark ? t("items.withOwned", { label, owned: mark }) : label}
        >
          {content}
        </ListAction>
      )}
    </li>
  );
}
