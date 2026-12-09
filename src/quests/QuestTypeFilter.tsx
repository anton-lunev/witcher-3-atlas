import { useAtom } from "@effect/atom-react";
import { useId, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { QuestType } from "../data/schema.ts";
import { filtersAtom } from "../state/preferences.ts";
import {
  FILTER_GROUP,
  FilterHeader,
  FilterRow,
  LEGEND_ICON_BOX,
  toggled,
} from "../ui/FilterRow.tsx";
import { GameSymbol } from "../ui/gameUi.tsx";
import type { UiSymbolName } from "../ui/ui-element-names.ts";

export const TYPE_KEYS = {
  main: "quests.type.main",
  secondary: "quests.type.secondary",
  contract: "quests.type.contract",
  "treasure-hunt": "quests.type.treasureHunt",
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
      name={t(TYPE_KEYS[props.type])}
      shown={props.shown}
      icon={
        <span className={LEGEND_ICON_BOX}>
          <GameSymbol name={QUEST_BARS[props.type]} scale={29.75 / 77} />
        </span>
      }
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
    <div role="group" aria-labelledby={id} className={FILTER_GROUP}>
      <FilterHeader id={id} name={t("quests.typeFilter")} />
      {QuestType.literals.map((type) => (
        <QuestTypeRow
          key={type}
          type={type}
          shown={!hidden.includes(type)}
          onToggle={() => setFilters({ ...filters, hiddenQuestTypes: toggled(hidden, type) })}
        />
      ))}
    </div>
  );
}
