import { useAtom } from "@effect/atom-react";
import { useId, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { QuestType } from "../data/schema.ts";
import { filtersAtom } from "../state/preferences.ts";
import { FILTER_GRID, FilterHeader, FilterRow, toggled } from "../ui/FilterRow.tsx";
import { GameSymbol } from "../ui/gameUi.tsx";
import type { UiSymbolName } from "../ui/ui-element-names.ts";

export const QUEST_TYPE_KEYS = {
  main: "quests.journalType.main",
  secondary: "quests.journalType.secondary",
  contract: "quests.journalType.contract",
  "treasure-hunt": "quests.journalType.treasureHunt",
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
}): ReactNode {
  const { t } = useTranslation();
  return (
    <FilterRow
      name={t(QUEST_TYPE_KEYS[props.type])}
      ariaLabel={t(LEGEND_TYPE_KEYS[props.type])}
      shown={props.shown}
      icon={<GameSymbol name={QUEST_BARS[props.type]} scale={30 / 77} />}
      onToggle={props.onToggle}
    />
  );
}

export function QuestTypeFilter(): ReactNode {
  const { t } = useTranslation();
  const [filters, setFilters] = useAtom(filtersAtom);
  const id = useId();
  const hidden = filters.hiddenQuestTypes ?? [];
  return (
    <div role="group" aria-labelledby={id}>
      <FilterHeader id={id} name={t("quests.typeFilter")} />
      <div className={FILTER_GRID}>
        {QuestType.literals.map((type) => (
          <QuestTypeRow
            key={type}
            type={type}
            shown={!hidden.includes(type)}
            onToggle={() =>
              setFilters((current) => ({
                ...current,
                hiddenQuestTypes: toggled(current.hiddenQuestTypes ?? [], type),
              }))
            }
          />
        ))}
      </div>
    </div>
  );
}
