import { useAtom, useAtomValue } from "@effect/atom-react";
import type { ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { QuestType, type QuestIndex } from "../data/schema.ts";
import { filtersAtom, hideLegendCountsAtom } from "../state/preferences.ts";
import { progressAtom } from "../state/progress-storage.ts";
import { found, questProgressKey, progressOf } from "../state/progress-model.ts";
import { FilterGrid, FilterRow, toggled } from "../ui/FilterRow.tsx";
import { FilterSection, groupShown } from "../ui/FilterSection.tsx";
import { GameSymbol } from "../ui/gameUi.tsx";
import { TypeMark } from "../ui/TypeMark.tsx";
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
  readonly found?: number | null;
  readonly total?: number;
  readonly hideCount?: boolean;
}): ReactNode {
  const { t } = useTranslation();
  return (
    <FilterRow
      name={t(QUEST_TYPE_KEYS[props.type])}
      ariaLabel={t(LEGEND_TYPE_KEYS[props.type])}
      shown={props.shown}
      icon={
        <span className="flex items-center gap-1">
          <GameSymbol name={QUEST_BARS[props.type]} scale={30 / 77} />
          <TypeMark size="quest">{t(TYPE_MARK_KEYS[props.type])}</TypeMark>
        </span>
      }
      onToggle={props.onToggle}
      found={props.found}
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
  const hidden = filters.hiddenQuestTypes ?? [];
  const rows = QuestType.literals.flatMap((type) => {
    const quests = props.quests?.quests.filter((quest) => quest.type === type) ?? [];
    if (quests.length === 0) return [];
    const marked = quests.some(
      (quest) => progressOf(progress, questProgressKey(quest.id)) === undefined,
    )
      ? null
      : quests.filter((quest) => found(progress, questProgressKey(quest.id))).length;
    return [{ type, found: marked, total: quests.length }];
  });
  if (rows.length === 0) return null;
  const types = rows.map(({ type }) => type);
  return (
    <FilterSection
      id="quests"
      name={t("quests.typeFilter")}
      count={{
        found: rows.some((row) => row.found === null)
          ? null
          : rows.reduce((sum, row) => sum + (row.found ?? 0), 0),
        total: rows.reduce((sum, row) => sum + row.total, 0),
      }}
      shown={groupShown(types.map((type) => !hidden.includes(type)))}
      onShownChange={(shown) =>
        setFilters((current) => ({
          ...current,
          hiddenQuestTypes: [
            ...(current.hiddenQuestTypes ?? []).filter((type) => !types.includes(type)),
            ...(shown ? [] : types),
          ],
        }))
      }
    >
      <FilterGrid>
        {rows.map(({ type, found: marked, total }) => (
          <QuestTypeRow
            key={type}
            type={type}
            shown={!hidden.includes(type)}
            found={marked}
            total={total}
            hideCount={hideCounts}
            onToggle={() =>
              setFilters((current) => ({
                ...current,
                hiddenQuestTypes: toggled(current.hiddenQuestTypes ?? [], type),
              }))
            }
          />
        ))}
      </FilterGrid>
    </FilterSection>
  );
}
