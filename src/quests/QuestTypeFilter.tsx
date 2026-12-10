import { useAtom, useAtomValue } from "@effect/atom-react";
import { useId, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { QuestType, type QuestIndex } from "../data/schema.ts";
import { filtersAtom, hideLegendCountsAtom } from "../state/preferences.ts";
import { progressAtom } from "../state/progress-storage.ts";
import { found, questProgressKey } from "../state/progress-model.ts";
import { FILTER_GRID, FilterGroup, FilterHeader, FilterRow, toggled } from "../ui/FilterRow.tsx";
import { StartCycler } from "../ui/PinCycler.tsx";
import { GameSymbol } from "../ui/gameUi.tsx";
import type { UiSymbolName } from "../ui/ui-element-names.ts";

export const QUEST_TYPE_KEYS = {
  main: "quests.journalType.main",
  secondary: "quests.journalType.secondary",
  contract: "quests.journalType.contract",
  "treasure-hunt": "quests.journalType.treasureHunt",
} as const satisfies Record<QuestType, string>;

// One quest of the type, for its start cycler: "Next main quest start".
const START_TYPE_KEYS = {
  main: "quests.startType.main",
  secondary: "quests.startType.secondary",
  contract: "quests.startType.contract",
  "treasure-hunt": "quests.startType.treasureHunt",
} as const satisfies Record<QuestType, string>;

const LEGEND_TYPE_KEYS = {
  main: "quests.legendType.main",
  secondary: "quests.legendType.secondary",
  contract: "quests.legendType.contract",
  "treasure-hunt": "quests.legendType.treasureHunt",
} as const satisfies Record<QuestType, string>;

// The letter a start pin carries for its type (docs/ui.md §12, Quest type mark).
export const TYPE_MARK_KEYS = {
  main: "quests.mark.main",
  secondary: "quests.mark.secondary",
  contract: "quests.mark.contract",
  "treasure-hunt": "quests.mark.treasureHunt",
} as const satisfies Record<QuestType, string>;

export const QUEST_BARS = {
  main: "questBarMain",
  secondary: "questBarSecondary",
  contract: "questBarContract",
  "treasure-hunt": "questBarTreasureHunt",
} as const satisfies Record<QuestType, UiSymbolName>;

export function QuestTypeRow(props: {
  readonly type: QuestType;
  readonly shown: boolean;
  readonly onToggle: () => void;
  readonly found?: number;
  readonly total?: number;
  readonly hideCount?: boolean;
  readonly cycle?: ReactNode;
}): ReactNode {
  const { t } = useTranslation();
  return (
    <FilterRow
      cycle={props.cycle}
      name={t(QUEST_TYPE_KEYS[props.type])}
      ariaLabel={t(LEGEND_TYPE_KEYS[props.type])}
      shown={props.shown}
      icon={
        <span className="flex items-center gap-1">
          <GameSymbol name={QUEST_BARS[props.type]} scale={30 / 77} />
          <span className="grid h-4.5 min-w-4.5 place-items-center border border-w3-accent bg-w3-row px-0.5 text-sm/none text-w3-title">
            {t(TYPE_MARK_KEYS[props.type])}
          </span>
        </span>
      }
      onToggle={props.onToggle}
      {...(props.found === undefined ? {} : { found: props.found })}
      {...(props.total === undefined ? {} : { number: props.total })}
      {...(props.hideCount === undefined ? {} : { hideCount: props.hideCount })}
    />
  );
}

export function QuestTypeFilter(props: { readonly quests?: QuestIndex | undefined }): ReactNode {
  const { t } = useTranslation();
  const [filters, setFilters] = useAtom(filtersAtom);
  const progress = useAtomValue(progressAtom);
  const hideCounts = useAtomValue(hideLegendCountsAtom);
  const id = useId();
  const hidden = filters.hiddenQuestTypes ?? [];
  // A region without quests of a type, such as the Isle of Mists, shows no row for it.
  const types = QuestType.literals.filter((type) =>
    props.quests?.quests.some((quest) => quest.type === type),
  );
  if (types.length === 0) return null;
  return (
    <FilterGroup labelledBy={id}>
      <FilterHeader id={id} name={t("quests.typeFilter")} />
      <div className={FILTER_GRID}>
        {types.map((type) => {
          const quests = props.quests?.quests.filter((quest) => quest.type === type) ?? [];
          const done = (quest: (typeof quests)[number]) =>
            found(progress, questProgressKey(quest.id));
          const marked = quests.filter(done).length;
          const shown = !hidden.includes(type);
          return (
            <QuestTypeRow
              key={type}
              type={type}
              shown={shown}
              cycle={<StartCycler name={t(START_TYPE_KEYS[type])} type={type} />}
              found={marked}
              total={quests.length}
              hideCount={hideCounts}
              onToggle={() =>
                setFilters((current) => ({
                  ...current,
                  hiddenQuestTypes: toggled(current.hiddenQuestTypes ?? [], type),
                }))
              }
            />
          );
        })}
      </div>
    </FilterGroup>
  );
}
