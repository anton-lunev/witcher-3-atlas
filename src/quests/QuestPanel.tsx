import { useAtom, useAtomValue } from "@effect/atom-react";
import { Order } from "effect";
import { useState, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { Button } from "../components/ui/button.tsx";
import { textOf } from "../data/names.ts";
import {
  QuestType,
  type Expansion,
  type Quest,
  type QuestId,
  type QuestIndex,
  type StringsFile,
} from "../data/schema.ts";
import { filtersAtom, spoilersAtom } from "../state/preferences.ts";
import { PANEL, TEXT_BUTTON } from "../ui/classes.ts";
import { toggled } from "../ui/FilterRow.tsx";
import { GameSymbol } from "../ui/gameUi.tsx";
import type { UiSymbolName } from "../ui/ui-element-names.ts";
import {
  focusOf,
  hiddenCount,
  markersOf,
  visibleObjectives,
  type FloorOwner,
  type Focus,
} from "./model.ts";
import { QUEST_BARS, TYPE_KEYS } from "./QuestTypeFilter.tsx";

const CRESTS: Readonly<Partial<Record<string, UiSymbolName>>> = {
  "velen-novigrad": "crestNoMansLand",
  skellige: "crestSkellige",
  "kaer-morhen": "crestKaerMorhen",
  "white-orchard": "crestWhiteOrchard",
  vizima: "crestVizima",
  "island-of-mist": "crestIsleOfMists",
  spiral: "crestSpiral",
  toussaint: "crestToussaint",
};

const DETAIL_BANDS = {
  main: "questDetailMain",
  secondary: "questDetailSecondary",
  contract: "questDetailContract",
  "treasure-hunt": "questDetailTreasureHunt",
} as const satisfies Record<QuestType, UiSymbolName>;

const TITLE_COLOURS: Readonly<Record<Expansion, string>> = {
  base: "text-w3-title-main",
  "hearts-of-stone": "text-w3-title-hos",
  "blood-and-wine": "text-w3-title-baw",
};

const byTitle = Order.mapInput(Order.String, ({ title }: { readonly title: string }) => title);

export function QuestGroupHeader(props: {
  readonly type: QuestType;
  readonly open: boolean;
  readonly onToggle: () => void;
}): ReactNode {
  const { t } = useTranslation();
  return (
    <button
      type="button"
      aria-expanded={props.open}
      onClick={props.onToggle}
      className="group/header w3-sel-header block h-[65.45px] w-[564.65px] text-left [--w3-sel-h:65.5px] [--w3-sel-inset:0.5px_auto_auto_-5.1px] [--w3-sel-w:573px] max-lg:max-w-full max-lg:[--w3-sel-w:calc(100%+5.1px)]"
    >
      <span
        data-part="band"
        className="absolute top-[4.65px] left-0 h-[57px] w-full bg-w3-panel-solid group-hover/header:bg-w3-row-hover group-active/header:bg-w3-row-pressed group-aria-expanded/header:bg-w3-row-pressed"
      />
      <span className="w3-frame-header absolute top-[4.25px] left-0 h-[57.9px] w-[565.75px] group-active/header:invisible group-aria-expanded/header:invisible max-lg:max-w-full" />
      <span className="w3-frame-header-down invisible absolute top-[4.25px] left-0 h-[57.9px] w-[565.75px] group-active/header:visible group-aria-expanded/header:visible max-lg:max-w-full" />
      <GameSymbol
        name={QUEST_BARS[props.type]}
        className="absolute top-[4.3px] left-0 h-[57.67px] w-[8px]"
      />
      <span className="absolute top-[21.35px] left-[26.15px] text-[24px]/[1.1] text-w3-muted uppercase group-aria-expanded/header:text-w3-header-open max-lg:right-[45px] max-lg:truncate">
        {t(TYPE_KEYS[props.type])}
      </span>
      {props.open ? (
        <GameSymbol
          name="groupArrowOpen"
          className="absolute top-[23.55px] left-[527.75px] max-lg:right-[18.9px] max-lg:left-auto"
        />
      ) : (
        <GameSymbol
          name="groupArrowClosed"
          className="absolute top-[25.2px] left-[527.75px] max-lg:right-[18.9px] max-lg:left-auto"
        />
      )}
    </button>
  );
}

export function QuestRow(props: {
  readonly type: QuestType;
  readonly expansion: Expansion;
  readonly crest: UiSymbolName;
  readonly title: string;
  readonly onSelect: () => void;
}): ReactNode {
  return (
    <button
      type="button"
      onClick={props.onSelect}
      className="group/quest w3-sel-journal block h-[91.2px] w-[573.75px] text-left [--w3-sel-h:88.82px] [--w3-sel-inset:1.4px_auto_auto_12.6px] [--w3-sel-w:565.19px] max-lg:max-w-full max-lg:[--w3-sel-w:calc(100%-12.6px)]"
    >
      <GameSymbol name="questRowGradient" className="absolute top-[6.3px] left-[17.2px]" />
      <GameSymbol
        name="questRowGradient"
        className="invisible absolute top-[6.3px] left-[17.2px] group-hover/quest:visible"
      />
      <GameSymbol name={QUEST_BARS[props.type]} className="absolute top-[8px] left-[15.85px]" />
      <GameSymbol name={props.crest} className="absolute top-[17.05px] left-[28.2px]" />
      <span
        className={`absolute top-[13.65px] left-[124.65px] w-[447.55px] truncate text-[24px]/[1.15] max-lg:right-[1.55px] max-lg:w-auto ${TITLE_COLOURS[props.expansion]}`}
      >
        {props.title}
      </span>
    </button>
  );
}

export function QuestDetailHeader(props: {
  readonly type: QuestType;
  readonly crest: UiSymbolName;
  readonly title: string;
}): ReactNode {
  return (
    <div className="relative min-h-[109.96px] w-[563.05px] pt-[9.7px] pr-[4.05px] pl-[87.95px] max-lg:max-w-full">
      <GameSymbol
        name={DETAIL_BANDS[props.type]}
        className="absolute top-0 left-0 max-lg:max-w-full"
      />
      <GameSymbol name={props.crest} className="absolute top-[27.15px] left-[13.2px]" />
      <h2 className="relative text-[25px]/[1.1] text-wrap break-words text-w3-title">
        {props.title}
      </h2>
    </div>
  );
}

export function QuestObjectiveRow(props: {
  readonly text: string;
  readonly labels?: ReadonlyArray<string>;
  readonly onFocusObjective?: (() => void) | undefined;
}): ReactNode {
  const { t } = useTranslation();
  const content = (
    <>
      <GameSymbol name="objectiveCheck" className="absolute top-[0.45px] left-[7.1px]" />
      <span className="relative block w-[470.1px] max-lg:max-w-full break-words">{props.text}</span>
    </>
  );
  const row =
    "relative block min-h-[31.4px] w-[549.8px] pt-[1.4px] pl-[52.6px] text-left text-[24px]/[1.1] text-w3-quiet max-lg:max-w-full";
  return (
    <li className="w-[549.8px] max-lg:max-w-full">
      {props.onFocusObjective === undefined ? (
        <>
          <div className={row}>{content}</div>
          <p className="pl-[52.6px] text-[20px]/[1.1] text-w3-quiet">{t("quests.noPosition")}</p>
        </>
      ) : (
        <button
          type="button"
          onClick={props.onFocusObjective}
          className={`${row} group/objective w3-sel-objective [--w3-sel-h:42.71px] [--w3-sel-inset:-6.75px_auto_auto_0.95px] [--w3-sel-w:525.57px] focus-visible:text-w3-title max-lg:[--w3-sel-h:auto] max-lg:[--w3-sel-inset:-6.75px_auto_-4.56px_0.95px] max-lg:[--w3-sel-w:min(525.57px,calc(100%-0.95px))]`}
        >
          <GameSymbol
            name="objectiveOver"
            className="invisible absolute top-[-3.4px] left-[-3.8px] group-hover/objective:visible"
          />
          {content}
        </button>
      )}
      {props.labels?.map((label) => (
        <p key={label} className="pl-[52.6px] text-[20px]/[1.1] text-w3-quiet">
          {label}
        </p>
      ))}
    </li>
  );
}

export interface QuestPanelProps {
  readonly quests: QuestIndex;
  readonly strings: StringsFile | undefined;
  readonly interiors: ReadonlyArray<FloorOwner>;
  readonly selected: QuestId | undefined;
  readonly onSelect: (quest: QuestId | undefined) => void;
  readonly onFocus: (focus: Focus) => void;
}

export function QuestPanel(props: QuestPanelProps): ReactNode {
  const { t } = useTranslation();
  const filters = useAtomValue(filtersAtom);
  const [closed, setClosed] = useState<ReadonlyArray<QuestType>>([]);
  const crest = CRESTS[props.quests.region] ?? "crestAny";
  const quest = props.quests.quests.find(({ id }) => id === props.selected);
  const onBack = () => props.onSelect(undefined);
  const groups = QuestType.literals
    .filter((type) => !(filters.hiddenQuestTypes ?? []).includes(type))
    .map((type) => ({
      type,
      rows: props.quests.quests
        .flatMap((entry) => {
          if (entry.type !== type) return [];
          const title = textOf(props.strings, entry.titleStringId);
          return title === undefined ? [] : [{ entry, title }];
        })
        .sort(byTitle),
    }))
    .filter(({ rows }) => rows.length > 0);

  const content =
    props.selected === undefined ? (
      groups.length === 0 ? (
        <p className="text-w3-body w3-type-body">{t("quests.none")}</p>
      ) : (
        groups.map(({ type, rows }) => {
          const open = !closed.includes(type);
          return (
            <div key={type} className="w-[573.75px] max-lg:max-w-full">
              <div className="pl-[11.35px]">
                <QuestGroupHeader
                  type={type}
                  open={open}
                  onToggle={() => setClosed((previous) => toggled(previous, type))}
                />
              </div>
              {open ? (
                <ul className="space-y-[-3px]">
                  {rows.map(({ entry, title }) => (
                    <li key={entry.id}>
                      <QuestRow
                        type={type}
                        crest={crest}
                        title={title}
                        expansion={entry.expansion}
                        onSelect={() => props.onSelect(entry.id)}
                      />
                    </li>
                  ))}
                </ul>
              ) : null}
            </div>
          );
        })
      )
    ) : quest === undefined ? (
      <div className="flex flex-col items-start gap-[10px]">
        <p className="text-w3-body w3-type-body">{t("quests.unknown")}</p>
        <Button className={TEXT_BUTTON} onClick={onBack}>
          {t("quests.back")}
        </Button>
      </div>
    ) : (
      <QuestDetail
        quest={quest}
        crest={crest}
        strings={props.strings}
        interiors={props.interiors}
        onFocus={props.onFocus}
        onBack={onBack}
      />
    );

  return (
    <section
      key={props.selected}
      aria-label={t("quests.heading")}
      className={`${PANEL} pointer-events-auto flex min-h-0 w-[593.75px] max-w-full max-lg:max-h-[max(200px,calc(100dvh-240px))] max-lg:w-full`}
    >
      {/* The map frame is drawn on the section's ::before, outside the scroller. */}
      <div
        data-part="quest-scroll"
        className="min-w-0 flex-1 overflow-auto [scrollbar-color:var(--w3-scroll-thumb-inner)_rgb(56_75_94/0.12)] [scrollbar-width:thin] max-lg:overflow-x-hidden min-[1063px]:overflow-x-hidden"
      >
        <div className="p-[10px]">{content}</div>
      </div>
    </section>
  );
}

function QuestDetail({
  quest,
  crest,
  strings,
  interiors,
  onFocus,
  onBack,
}: Pick<QuestPanelProps, "strings" | "interiors" | "onFocus"> & {
  readonly quest: Quest;
  readonly crest: UiSymbolName;
  readonly onBack: () => void;
}): ReactNode {
  const { t } = useTranslation();
  const [spoilers, setSpoilers] = useAtom(spoilersAtom);
  const revealed = spoilers.includes(quest.id);
  const hidden = hiddenCount(quest, revealed);
  return (
    <div className="flex flex-col items-start gap-[10px]">
      <QuestDetailHeader
        type={quest.type}
        crest={crest}
        title={textOf(strings, quest.titleStringId) ?? quest.id}
      />
      <Button className={TEXT_BUTTON} onClick={onBack}>
        {t("quests.back")}
      </Button>
      <ol className="space-y-[6.6px] max-lg:w-full">
        {visibleObjectives(quest, revealed).map((objective) => {
          const focus = focusOf(objective, quest.id, interiors);
          const markers = markersOf(quest.id, objective.id, objective.locations);
          const labels = [
            markers.some(({ kind }) => kind === "area") ? t("quests.kind.area") : undefined,
            markers.some(({ kind }) => kind === "mobile") ? t("quests.kind.mobile") : undefined,
            markers.some(({ conditional }) => conditional)
              ? t("quests.kind.conditional")
              : undefined,
          ].filter((label) => label !== undefined);
          return (
            <QuestObjectiveRow
              key={objective.id}
              text={textOf(strings, objective.textStringId) ?? objective.id}
              labels={labels}
              onFocusObjective={focus === undefined ? undefined : () => onFocus(focus)}
            />
          );
        })}
      </ol>
      {hidden === 0 ? null : (
        <>
          <p className="text-w3-body w3-type-body">{t("quests.hidden", { count: hidden })}</p>
          <Button className={TEXT_BUTTON} onClick={() => setSpoilers([...spoilers, quest.id])}>
            {t("quests.reveal")}
          </Button>
        </>
      )}
    </div>
  );
}
