import { Button } from "@ui-sdk/react/button";
import type { TFunction } from "i18next";
import { useContext, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { bestiaryAtom, successOf, useOptionalDataAtom } from "../data/atlas-data.ts";
import { plainGameText, textOf } from "../data/names.ts";
import type { StringsFile } from "../data/schema.ts";
import { formatList, formatNumber } from "../i18n/numbers.ts";
import { bestiaryIndex, distinctMonsterNames, entryName } from "../monsters/model.ts";
import { OpenMonster } from "../monsters/open-monster.ts";
import { QuestLink } from "../quests/QuestLink.tsx";
import type { Creature, LootWays, MonsterDrop } from "./loot-ways.ts";
import { QUEST_LIST } from "./quest-list.ts";

const HEADING = "w3-list-inset w3-type-counter text-w3-title";
const SUB = "w3-type-counter text-w3-sub";
const LINK =
  "justify-self-start text-start text-w3-quest underline underline-offset-2 hover:text-w3-bright pointer-coarse:min-h-11";

// docs/ui.md section 6.22, Loot: the bestiary entries that drop the item, each placed one a link
// to its monster view. An entry some of whose kinds may not drop the item says so.
function MonsterLinks(props: {
  readonly monsters: ReadonlyArray<MonsterDrop>;
  readonly strings: StringsFile | undefined;
}): ReactNode {
  const { t, i18n } = useTranslation();
  const openMonster = useContext(OpenMonster);
  const file = successOf(useOptionalDataAtom(props.monsters.length > 0, bestiaryAtom));
  if (file === undefined) return null;
  const index = bestiaryIndex(file);
  const rows = props.monsters.flatMap(({ entry: id, tables }) => {
    const entry = index.entries.get(id);
    if (entry === undefined) return [];
    const name = entryName(entry, props.strings);
    const uncertain = tables.every((table) => entry.uncertainDrops?.includes(table) === true);
    const placed = entry.regions.some(({ spawns }) => spawns > 0);
    return [{ id, name, uncertain, placed }];
  });
  if (rows.length === 0) return null;
  const names = distinctMonsterNames(
    rows.map(({ name }) => name),
    (name, number) => t("monster.numbered", { name, number: formatNumber(number, i18n.language) }),
  );
  return (
    <div className="grid gap-0.5">
      <h4 className={`${SUB} w3-list-inset`}>{t("items.droppedByMonsters")}</h4>
      <ul className="grid gap-0.5 w3-type-row">
        {rows.map(({ id, name: original, uncertain, placed }, at) => {
          const name = names[at] ?? original;
          return (
            <li
              key={id}
              className="flex flex-wrap items-baseline gap-x-1.5 w3-list-inset odd:bg-w3-list-band"
            >
              {openMonster === undefined || !placed ? (
                <span className="text-w3-text">{name}</span>
              ) : (
                <Button
                  onClick={() => openMonster(id)}
                  aria-label={t("items.monsterShow", { name })}
                  className={LINK}
                >
                  {name}
                </Button>
              )}
              {uncertain ? (
                <span className="text-w3-sub">{t("items.monsterUncertain")}</span>
              ) : null}
            </li>
          );
        })}
      </ul>
    </div>
  );
}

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
          <ul className="grid gap-0.5">
            {creatures.map(({ key, text }) => (
              <li key={key} className="w3-list-inset w3-type-row text-w3-text odd:bg-w3-list-band">
                {text}
              </li>
            ))}
          </ul>
          <MonsterLinks monsters={ways.monsters} strings={strings} />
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
