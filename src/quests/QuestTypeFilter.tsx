import { useAtom, useAtomValue } from "@effect/atom-react";
import { useId, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { QuestType, type QuestIndex } from "../data/schema.ts";
import { startMarkers } from "./model.ts";
import { filtersAtom, hideLegendCountsAtom } from "../state/preferences.ts";
import { progressAtom } from "../state/progress-storage.ts";
import { found, questProgressKey } from "../state/progress-model.ts";
import { FILTER_GRID, FilterHeader, FilterRow, toggled } from "../ui/FilterRow.tsx";
import { StartCycler, type StartStop } from "../ui/PinCycler.tsx";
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
      icon={<GameSymbol name={QUEST_BARS[props.type]} scale={30 / 77} />}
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
  return (
    <div role="group" aria-labelledby={id}>
      <FilterHeader id={id} name={t("quests.typeFilter")} />
      <div className={FILTER_GRID}>
        {QuestType.literals.map((type) => {
          const quests = props.quests?.quests.filter((quest) => quest.type === type) ?? [];
          const done = (quest: (typeof quests)[number]) =>
            found(progress, questProgressKey(quest.id));
          const marked = quests.filter(done).length;
          const shown = !hidden.includes(type);
          // One stop per quest, at its first start, as Hide found leaves the map.
          const stops = !shown
            ? []
            : quests.flatMap((quest): Array<StartStop> => {
                const [first] = startMarkers(quest);
                return first === undefined || (filters.hideFound === true && done(quest))
                  ? []
                  : [{ id: quest.id, position: first.position }];
              });
          return (
            <QuestTypeRow
              key={type}
              type={type}
              shown={shown}
              cycle={<StartCycler name={t(START_TYPE_KEYS[type])} stops={stops} />}
              {...(marked === 0 ? {} : { found: marked, total: quests.length })}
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
    </div>
  );
}
