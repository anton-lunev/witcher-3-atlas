import { Button } from "@ui-sdk/react/button";
import type { ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { namedItemText, plainGameText, textOf } from "../data/names.ts";
import type { StringId, StringsFile } from "../data/schema.ts";
import { QuestLink } from "../quests/QuestLink.tsx";
import { ItemIcon, QUALITY } from "../ui/ItemList.tsx";
import type { CatalogEntry } from "./catalog-browse.ts";

const HEADING = "w3-type-counter text-w3-title";
const SUB = "w3-type-counter text-w3-sub";
const ROW_BUTTON =
  "flex w-full cursor-pointer items-center gap-2 px-2 py-1 text-start odd:bg-w3-row transition-colors ease-out hover:bg-w3-row-hover hover:text-w3-bright pointer-coarse:min-h-11";
const ROW = "flex w-full items-center gap-2 px-2 py-1 odd:bg-w3-row";

// docs/ui.md section 6.22, An item with no place: how to get it instead. A diagram opens its own
// view, whose places are pins; a quest opens in the journal when this region lists it.
export function CatalogSources(props: {
  readonly entry: CatalogEntry;
  readonly strings: StringsFile;
  readonly onOpenItem: (name: StringId) => void;
}): ReactNode {
  const { t } = useTranslation();
  const { entry, strings } = props;
  const diagrams = entry.craftedBy.map((diagram) => ({
    diagram,
    name:
      namedItemText(strings, diagram.nameStringId) ??
      (diagram.kindStringId === undefined ? undefined : textOf(strings, diagram.kindStringId)),
  }));
  return (
    <>
      {entry.known ? <p className={SUB}>{t("items.known")}</p> : null}
      {entry.account ? <p className={SUB}>{t("items.account")}</p> : null}
      {diagrams.length === 0 ? null : (
        <div className="grid gap-1">
          <h3 className={HEADING}>{t("items.craftedFrom")}</h3>
          <ul>
            {diagrams.map(({ diagram, name }) => {
              const label = (
                <>
                  <ItemIcon icon={diagram.icon} />
                  <span className={QUALITY.get(diagram.quality ?? 1)}>
                    {name ?? t("items.unnamed")}
                  </span>
                </>
              );
              const named = diagram.nameStringId;
              return (
                <li key={diagram.id} className="contents">
                  {named === undefined || name === undefined ? (
                    <span className={ROW}>{label}</span>
                  ) : (
                    <Button
                      onClick={() => props.onOpenItem(named)}
                      aria-label={t("items.craftedFromItem", { name })}
                      className={ROW_BUTTON}
                    >
                      {label}
                    </Button>
                  )}
                </li>
              );
            })}
          </ul>
        </div>
      )}
      {entry.rewardOf.length === 0 ? null : (
        <div className="grid gap-1">
          <h3 className={HEADING}>{t("items.rewards")}</h3>
          {entry.rewardOf.map((quest) => {
            const title = textOf(strings, quest.titleStringId);
            return (
              <QuestLink
                key={quest.id}
                quest={quest.id}
                title={title === undefined ? undefined : plainGameText(title)}
              />
            );
          })}
        </div>
      )}
    </>
  );
}
