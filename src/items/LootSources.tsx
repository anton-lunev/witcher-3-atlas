import type { ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { plainGameText, textOf } from "../data/names.ts";
import type { StringsFile } from "../data/schema.ts";
import { formatNumber } from "../i18n/numbers.ts";
import { QuestLink } from "../quests/QuestLink.tsx";
import type { LootWays } from "./loot-ways.ts";

const HEADING = "w3-type-counter text-w3-title";
const SUB = "w3-type-counter text-w3-sub";

// docs/ui.md section 6.22, Loot: how the loot tables give the item, beside its pins. A shop's
// stock or a container's pool shows only when no pin of that kind already says so.
export function LootSources(props: {
  readonly ways: LootWays;
  readonly strings: StringsFile | undefined;
  readonly soldOnMap: boolean;
  readonly heldOnMap: boolean;
}): ReactNode {
  const { t, i18n } = useTranslation();
  const { ways, strings } = props;
  const creatures = ways.creatures.map((creature) => {
    const name = textOf(strings, creature.nameStringId) ?? creature.name;
    return {
      key: creature.name,
      text:
        creature.chance === undefined
          ? name
          : t("items.dropChance", {
              name,
              weight: formatNumber(creature.chance.weight, i18n.language),
              total: formatNumber(creature.chance.total, i18n.language),
            }),
    };
  });
  const lines = [
    ...(ways.manyCreatures ? [t("items.droppedByMany")] : []),
    ...(ways.questLoot && ways.quests.length === 0 ? [t("items.questLootUnknown")] : []),
    ...(ways.shop && !props.soldOnMap ? [t("items.soldUnplaced")] : []),
    ...(ways.containers && !props.heldOnMap ? [t("items.containerLoot")] : []),
  ];
  return (
    <>
      {creatures.length === 0 ? null : (
        <div className="grid gap-1">
          <h3 className={HEADING}>{t("items.droppedBy")}</h3>
          <ul className="grid gap-0.5 px-2">
            {creatures.map(({ key, text }) => (
              <li key={key} className="w3-type-row text-w3-text">
                {text}
              </li>
            ))}
          </ul>
        </div>
      )}
      {ways.quests.length === 0 ? null : (
        <div className="grid gap-1">
          <h3 className={HEADING}>{t("items.questLoot")}</h3>
          {ways.quests.map((quest) => {
            const title = textOf(strings, quest.titleStringId);
            return (
              <QuestLink
                key={quest.id}
                quest={quest.id}
                title={title === undefined ? undefined : plainGameText(title)}
                owner={t("items.questLoot")}
              />
            );
          })}
        </div>
      )}
      {lines.map((line) => (
        <p key={line} className={SUB}>
          {line}
        </p>
      ))}
    </>
  );
}
