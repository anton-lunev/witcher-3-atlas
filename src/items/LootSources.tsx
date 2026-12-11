import type { TFunction } from "i18next";
import type { ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { plainGameText, textOf } from "../data/names.ts";
import type { StringsFile } from "../data/schema.ts";
import { formatList, formatNumber } from "../i18n/numbers.ts";
import { QuestLink } from "../quests/QuestLink.tsx";
import type { Creature, LootWays } from "./loot-ways.ts";
import { QUEST_LIST } from "./quest-list.ts";

const HEADING = "w3-type-counter text-w3-title";
const SUB = "w3-type-counter text-w3-sub";

// "Drowner · chance 4 · 2–3 drops per kill", "Bandit · always": the game's own number and the
// table's drops, never a computed percentage (docs/ui.md section 6.22, Loot).
export function dropLine(creature: Creature, name: string, t: TFunction, language: string): string {
  const { odds, rolls } = creature;
  // Several tables of one name: "chance 25 or 35", in the language's own word for "or".
  const either = (items: ReadonlyArray<string>) => formatList(items, language, "disjunction");
  const stated = odds.flatMap((each) =>
    each._tag === "Stated" ? [formatNumber(each.value, language)] : [],
  );
  const chance = either([
    ...(odds.some(({ _tag }) => _tag === "Guaranteed") ? [t("items.dropAlways")] : []),
    ...(stated.length === 0 ? [] : [t("items.dropStated", { value: either(stated) })]),
    ...(odds.some(({ _tag }) => _tag === "Pool" || _tag === "Unstated")
      ? [t("items.dropMay")]
      : []),
  ]);
  const drops =
    rolls === undefined
      ? []
      : rolls.min === rolls.max
        ? [t("items.dropRolls", { count: rolls.min, formatted: formatNumber(rolls.min, language) })]
        : [
            t("items.dropRollsRange", {
              from: formatNumber(rolls.min, language),
              to: formatNumber(rolls.max, language),
            }),
          ];
  return [name, chance, ...drops].join(" · ");
}

// docs/ui.md section 6.22, Loot: how the loot tables give the item, beside its pins. A shop's
// stock, a container's pool or a herb shows only when no pin of that kind already says so.
export function LootSources(props: {
  readonly ways: LootWays;
  readonly strings: StringsFile | undefined;
  readonly soldOnMap: boolean;
  readonly heldOnMap: boolean;
  readonly pickedOnMap?: boolean;
}): ReactNode {
  const { t, i18n } = useTranslation();
  const { ways, strings } = props;
  const creatures = ways.creatures.map((creature) => ({
    key: creature.table,
    text: dropLine(
      creature,
      textOf(strings, creature.nameStringId) ?? creature.name,
      t,
      i18n.language,
    ),
  }));
  const lines = [
    ...(ways.manyCreatures ? [t("items.droppedByMany")] : []),
    ...(ways.questLoot ? [t("items.questLootUnknown")] : []),
    ...(ways.placedUnknown ? [t("items.placedUnknown")] : []),
    ...(ways.shop && !props.soldOnMap ? [t("items.soldUnplaced")] : []),
    ...(ways.containers && !props.heldOnMap ? [t("items.containerLoot")] : []),
    ...(ways.herb && props.pickedOnMap !== true ? [t("items.herbUnplaced")] : []),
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
          <div className={QUEST_LIST}>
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
        </div>
      )}
      {ways.placed.length === 0 ? null : (
        <div className="grid gap-1">
          <h3 className={HEADING}>{t("items.placedIn")}</h3>
          <div className={QUEST_LIST}>
            {ways.placed.map((quest) => {
              const title = textOf(strings, quest.titleStringId);
              return (
                <QuestLink
                  key={quest.id}
                  quest={quest.id}
                  title={title === undefined ? undefined : plainGameText(title)}
                  owner={t("items.placedIn")}
                />
              );
            })}
          </div>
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
