import { useAtom, useAtomValue } from "@effect/atom-react";
import {
  Accordion,
  AccordionHeader,
  AccordionItem,
  AccordionPanel,
  AccordionTrigger,
} from "@ui-sdk/react/accordion";
import { Button } from "@ui-sdk/react/button";
import { Order } from "effect";
import { useState, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { Button as TextButton } from "../components/ui/button.tsx";
import { plainGameText, questAfterText, questLevelText, textOf } from "../data/names.ts";
import {
  QuestType,
  type Expansion,
  type ObjectiveId,
  type Quest,
  type QuestId,
  type QuestIndex,
  type StringsFile,
} from "../data/schema.ts";
import { filtersAtom, spoilersAtom } from "../state/preferences.ts";
import { progressAtom } from "../state/progress-storage.ts";
import { found, objectiveProgressKey, questProgressKey } from "../state/progress-model.ts";
import { PANEL_SOLID, TEXT_BUTTON } from "../ui/classes.ts";
import { FoundToggle } from "../ui/FoundToggle.tsx";
import { GameSymbol } from "../ui/gameUi.tsx";
import { GuideLinks } from "../ui/GuideLinks.tsx";
import type { UiSymbolName } from "../ui/ui-element-names.ts";
import { formatNumber } from "../i18n/numbers.ts";
import {
  focusOf,
  hiddenCount,
  markersOf,
  visibleDescriptions,
  visibleObjectives,
  type FloorOwner,
  type Focus,
} from "./model.ts";
import { QUEST_BARS, QUEST_TYPE_KEYS } from "./QuestTypeFilter.tsx";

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
  return (
    <Accordion value={props.open ? [props.type] : []} onValueChange={props.onToggle}>
      <AccordionItem value={props.type}>
        <QuestGroupTrigger type={props.type} />
        <AccordionPanel />
      </AccordionItem>
    </Accordion>
  );
}

function QuestGroupTrigger({ type }: { readonly type: QuestType }): ReactNode {
  const { t } = useTranslation();
  return (
    <AccordionHeader render={<h2 />}>
      <AccordionTrigger className="group/header w3-sel-header block cursor-pointer transition-[filter] ease-out hover:brightness-125 h-16.5 w-141 max-w-[calc(100%+--spacing(0.5))] text-left [--w3-sel-h:--spacing(16.5)] [--w3-sel-inset:0_auto_auto_--spacing(-1.25)] [--w3-sel-w:min(--spacing(143.25),calc(100%+--spacing(2)))]">
        <span
          data-part="band"
          className="absolute top-1 left-0 h-14.25 w-full bg-w3-panel-solid transition-colors ease-out group-hover/header:bg-w3-row-hover group-active/header:bg-w3-row-pressed group-data-open/header:bg-w3-row-pressed"
        />
        <span className="w3-frame-header absolute top-1 left-0 h-14.5 w-141.5 max-w-[calc(100%+--spacing(0.25))] group-active/header:invisible group-data-open/header:invisible" />
        <span className="w3-frame-header-down invisible absolute top-1 left-0 h-14.5 w-141.5 max-w-[calc(100%+--spacing(0.25))] group-active/header:visible group-data-open/header:visible" />
        <GameSymbol name={QUEST_BARS[type]} className="absolute top-1 left-0 h-14.5 w-2" />
        <span className="absolute top-5.5 right-11 left-6.5 truncate text-2xl/[1.1] text-w3-muted uppercase group-data-open/header:text-w3-header-open">
          {t(QUEST_TYPE_KEYS[type])}
        </span>
        <GameSymbol
          name="groupArrowOpen"
          className="absolute top-6 right-5 hidden group-data-open/header:block"
        />
        <GameSymbol
          name="groupArrowClosed"
          className="absolute top-6.5 right-5 group-data-open/header:hidden"
        />
      </AccordionTrigger>
    </AccordionHeader>
  );
}

export function QuestRow(props: {
  readonly type: QuestType;
  readonly expansion: Expansion;
  readonly crest: UiSymbolName;
  readonly title: string;
  // Told apart from another quest of the same title: its accessible name, and a visible line.
  readonly label?: string | undefined;
  readonly context?: string | undefined;
  readonly onSelect: () => void;
}): ReactNode {
  // The hover fill takes the selection frame's box, not the button's (docs/ui.md §6.15).
  return (
    <Button
      onClick={props.onSelect}
      aria-label={props.label}
      className="group/quest w3-sel-journal block h-23 w-143.5 max-w-full cursor-pointer text-left [--w3-sel-h:--spacing(22.25)] [--w3-sel-inset:--spacing(0.5)_auto_auto_--spacing(3)] [--w3-sel-w:min(--spacing(141.25),calc(100%_-_--spacing(2)))] before:absolute before:[inset:var(--w3-sel-inset)] before:h-(--w3-sel-h) before:w-(--w3-sel-w) before:transition-colors before:ease-out hover:before:bg-w3-frame"
    >
      <GameSymbol name="questRowGradient" className="absolute top-1.5 left-4.5" />
      <GameSymbol
        name="questRowGradient"
        className="absolute top-1.5 left-4.5 opacity-0 transition-opacity ease-out group-hover/quest:opacity-100"
      />
      <GameSymbol name={QUEST_BARS[props.type]} className="absolute top-2 left-4" />
      <GameSymbol name={props.crest} className="absolute top-4.5 left-7" />
      <span
        className={`absolute top-3.5 right-0.5 left-31 truncate text-2xl/[1.15] ${TITLE_COLOURS[props.expansion]}`}
      >
        {props.title}
      </span>
      {props.context === undefined ? null : (
        <span className="absolute top-11.5 right-40 left-31 truncate text-xl/[1.1] text-w3-quiet">
          {props.context}
        </span>
      )}
    </Button>
  );
}

export function QuestDetailHeader(props: {
  readonly type: QuestType;
  readonly crest: UiSymbolName;
  readonly title: string;
  readonly level?: string | undefined;
}): ReactNode {
  return (
    <div className="relative min-h-27.5 w-141 max-w-full pt-2.5 pr-1 pl-22">
      <GameSymbol name={DETAIL_BANDS[props.type]} className="absolute top-0 left-0 max-w-full" />
      <GameSymbol name={props.crest} className="absolute top-7 left-3.5" />
      {/* Focus target when a click on the open quest's start brings the journal forward. */}
      <h2
        data-quest-title
        tabIndex={-1}
        className="relative text-w3-quest-detail/[1.1] text-wrap break-words text-w3-title"
      >
        {props.title}
      </h2>
      {/* The difficulty field, white as the journal draws it without a player level. */}
      {props.level === undefined ? null : (
        <p className="relative text-w3-title w3-type-counter">{props.level}</p>
      )}
    </div>
  );
}

export function QuestObjectiveRow(props: {
  readonly text: string;
  readonly labels?: ReadonlyArray<string>;
  readonly onFocusObjective?: (() => void) | undefined;
  readonly progressAction?: ReactNode;
}): ReactNode {
  const { t } = useTranslation();
  const content = (
    <>
      <GameSymbol name="objectiveCheck" className="absolute top-0 left-2" />
      <span className="relative block w-117.5 max-w-full break-words">{props.text}</span>
    </>
  );
  const row = "relative block min-h-8 w-full pt-0.5 pl-13 text-left text-2xl/[1.1] text-w3-quiet";
  return (
    <li className="w-137.5 max-w-full">
      {props.onFocusObjective === undefined ? (
        <>
          <div className={row}>{content}</div>
          <p className="pl-13 text-xl/[1.1] text-w3-quiet">{t("quests.noPosition")}</p>
        </>
      ) : (
        <Button
          onClick={props.onFocusObjective}
          className={`${row} group/objective w3-sel-objective [--w3-sel-inset:--spacing(-1.75)_auto_--spacing(-1)_--spacing(0.25)] [--w3-sel-w:min(--spacing(131.5),calc(100%_-_--spacing(0.25)))] cursor-pointer transition-colors ease-out hover:text-w3-bright focus-visible:text-w3-title`}
        >
          <GameSymbol
            name="objectiveOver"
            className="invisible absolute -top-1 -left-1 group-hover/objective:visible"
          />
          {content}
        </Button>
      )}
      {props.labels?.map((label) => (
        <p key={label} className="pl-13 text-xl/[1.1] text-w3-quiet">
          {label}
        </p>
      ))}
      {props.progressAction}
    </li>
  );
}

export interface QuestPanelProps {
  readonly quests: QuestIndex;
  readonly strings: StringsFile | undefined;
  readonly interiors: ReadonlyArray<FloorOwner>;
  readonly selected: QuestId | undefined;
  readonly onSelect: (quest: QuestId | undefined) => void;
  readonly onFocus: (focus: Focus, objective?: ObjectiveId) => void;
  readonly progressShortcut?: string | undefined;
  readonly focusedObjective?: ObjectiveId | undefined;
}

export function QuestPanel(props: QuestPanelProps): ReactNode {
  const { t, i18n } = useTranslation();
  const filters = useAtomValue(filtersAtom);
  const progress = useAtomValue(progressAtom);
  const [openGroups, setOpenGroups] = useState<QuestType[]>(() => [...QuestType.literals]);
  // UI SDK looks up accordion actions by item value, even when it reads the trigger's caption.
  const groupName = (type: QuestType) => t(QUEST_TYPE_KEYS[type]);
  const crest = CRESTS[props.quests.region] ?? "crestAny";
  const quest = props.quests.quests.find(({ id }) => id === props.selected);
  const title = textOf(props.strings, quest?.titleStringId);
  const titles = new Map<string, Array<QuestId>>();
  for (const entry of props.quests.quests) {
    const name = textOf(props.strings, entry.titleStringId);
    if (name === undefined) continue;
    const ids = titles.get(name);
    if (ids === undefined) titles.set(name, [entry.id]);
    else ids.push(entry.id);
  }
  // Two journal quests can share a title (Toussaint's "Wine Wars: Belgaard"); each is numbered by
  // its part in story order, else the index's order, so every control keeps a name of its own.
  const duplicateNumber = (id: QuestId, name: string): string | undefined => {
    const ids = titles.get(name);
    if (ids === undefined || ids.length < 2) return undefined;
    const part = props.quests.quests.find((entry) => entry.id === id)?.part;
    return formatNumber(part ?? ids.indexOf(id) + 1, i18n.language);
  };
  const markLabel = (id: QuestId, name: string): string => {
    const number = duplicateNumber(id, name);
    return number === undefined
      ? t("progress.markQuest", { name })
      : t("progress.markQuestNumbered", { name, number });
  };
  const rowLabel = (id: QuestId, name: string): string | undefined => {
    const number = duplicateNumber(id, name);
    return number === undefined ? undefined : t("quests.numbered", { name, number });
  };
  // The part tells two same-titled rows apart on screen.
  const rowContext = (quest: Quest, name: string): string | undefined => {
    const number = duplicateNumber(quest.id, name);
    return number === undefined ? undefined : t("quests.part", { number });
  };
  const onBack = () => props.onSelect(undefined);
  const groups = QuestType.literals
    .filter((type) => !(filters.hiddenQuestTypes ?? []).includes(type))
    .map((type) => ({
      type,
      rows: props.quests.quests
        .flatMap((entry) => {
          if (entry.type !== type) return [];
          if (filters.hideFound === true && found(progress, questProgressKey(entry.id))) return [];
          const title = textOf(props.strings, entry.titleStringId);
          return title === undefined ? [] : [{ entry, title }];
        })
        .sort(byTitle),
    }))
    .filter(({ rows }) => rows.length > 0);

  const content =
    props.selected === undefined ? (
      groups.length === 0 ? (
        <p className="text-w3-body w3-type-body">
          {props.quests.quests.length === 0 ? t("quests.empty") : t("quests.none")}
        </p>
      ) : (
        <Accordion
          multiple
          aria-label={t("quests.journalGroups")}
          value={openGroups.map(groupName)}
          onValueChange={(names) =>
            setOpenGroups(QuestType.literals.filter((type) => names.includes(groupName(type))))
          }
        >
          {groups.map(({ type, rows }) => (
            <AccordionItem key={type} value={groupName(type)} className="w-143.5 max-w-full">
              <div className="pl-3">
                <QuestGroupTrigger type={type} />
              </div>
              <AccordionPanel>
                <ul className="-space-y-1">
                  {rows.map(({ entry, title }) => (
                    <li key={entry.id} className="relative">
                      <QuestRow
                        type={type}
                        crest={crest}
                        title={title}
                        label={rowLabel(entry.id, title)}
                        context={rowContext(entry, title)}
                        expansion={entry.expansion}
                        onSelect={() => props.onSelect(entry.id)}
                      />
                      <div className="absolute end-2 bottom-2">
                        <FoundToggle
                          progressKey={questProgressKey(entry.id)}
                          label={markLabel(entry.id, title)}
                          text={t("progress.markDone")}
                        />
                      </div>
                    </li>
                  ))}
                </ul>
              </AccordionPanel>
            </AccordionItem>
          ))}
        </Accordion>
      )
    ) : quest === undefined || title === undefined ? (
      <div className="flex flex-col items-start gap-2.5">
        <p className="text-w3-body w3-type-body">{t("quests.unknown")}</p>
        <TextButton className={TEXT_BUTTON} onClick={onBack}>
          {t("quests.back")}
        </TextButton>
      </div>
    ) : (
      <QuestDetail
        quest={quest}
        index={props.quests}
        title={title}
        markLabel={markLabel(quest.id, title)}
        crest={crest}
        strings={props.strings}
        interiors={props.interiors}
        onFocus={props.onFocus}
        onBack={onBack}
        progressShortcut={props.progressShortcut}
        focusedObjective={props.focusedObjective}
      />
    );

  return (
    <section
      key={props.selected}
      aria-label={t("quests.heading")}
      className={`${PANEL_SOLID} pointer-events-auto flex min-h-0 w-w3-quest-panel max-w-full before:z-1 max-lg:max-h-[max(--spacing(50),calc(100svh_-_--spacing(32.5)))] phone-map:max-h-w3-phone-panel max-lg:w-full`}
    >
      <div
        data-part="quest-scroll"
        className="min-w-0 flex-1 overflow-x-hidden overflow-y-auto [scrollbar-color:var(--w3-scroll-thumb-inner)_var(--w3-scroll-track)] [scrollbar-width:thin]"
      >
        <div className="p-2.5">{content}</div>
      </div>
    </section>
  );
}

function QuestDetail({
  quest,
  index,
  title,
  markLabel,
  crest,
  strings,
  interiors,
  onFocus,
  onBack,
  progressShortcut,
  focusedObjective,
}: Pick<QuestPanelProps, "strings" | "interiors" | "onFocus" | "focusedObjective"> & {
  readonly quest: Quest;
  readonly index: QuestIndex;
  readonly title: string;
  readonly markLabel: string;
  readonly crest: UiSymbolName;
  readonly onBack: () => void;
  readonly progressShortcut: string | undefined;
}): ReactNode {
  const { t, i18n } = useTranslation();
  const [spoilers, setSpoilers] = useAtom(spoilersAtom);
  const revealed = spoilers.includes(quest.id);
  const hidden = hiddenCount(quest, revealed);
  const shown = visibleDescriptions(quest, revealed);
  const hiddenEntries = (quest.descriptionStringIds?.length ?? 0) - shown.length;
  const questShortcut = focusedObjective === undefined ? progressShortcut : undefined;
  const descriptions = shown.flatMap((id) => {
    const text = textOf(strings, id);
    return text === undefined ? [] : [{ id, text: plainGameText(text) }];
  });
  const after = questAfterText(quest, strings, i18n.language);
  return (
    <div className="flex flex-col items-start gap-2.5">
      <QuestDetailHeader
        type={quest.type}
        crest={crest}
        title={title}
        level={questLevelText(quest, index, strings, i18n.language)}
      />
      {/* One wrapping row of actions, as the place card has (docs/ui.md §6.15). */}
      <div className="flex flex-wrap items-stretch gap-2.5">
        <TextButton className={TEXT_BUTTON} onClick={onBack}>
          {t("quests.back")}
        </TextButton>
        <QuestFoundAction id={quest.id} label={markLabel} shortcut={questShortcut} />
        <GuideLinks title={title} />
      </div>
      {after === undefined ? null : (
        <p className="w-137.5 max-w-full text-w3-body w3-type-body">
          {t("quests.startsAfter", { quests: after })}
        </p>
      )}
      {descriptions.map(({ id, text }) => (
        <p
          key={id}
          className="w-137.5 max-w-full text-2xl/[1.1] whitespace-pre-line break-words text-w3-quiet"
        >
          {text}
        </p>
      ))}
      <ol className="w-full space-y-1.5">
        {visibleObjectives(quest, revealed).map((objective, index) => {
          const text = textOf(strings, objective.textStringId);
          if (text === undefined) return null;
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
              text={text}
              labels={labels}
              onFocusObjective={
                focus === undefined ? undefined : () => onFocus(focus, objective.id)
              }
              progressAction={
                <FoundToggle
                  progressKey={objectiveProgressKey(objective.id)}
                  label={t("progress.markObjective", {
                    name: text,
                    number: formatNumber(index + 1, i18n.language),
                  })}
                  text={t("progress.markDone")}
                  keyShortcut={focusedObjective === objective.id ? progressShortcut : undefined}
                  className="ms-13"
                />
              }
            />
          );
        })}
      </ol>
      {hidden === 0 ? null : (
        <p className="text-w3-body w3-type-body">{t("quests.hidden", { count: hidden })}</p>
      )}
      {hiddenEntries === 0 ? null : (
        <p className="text-w3-body w3-type-body">
          {t("quests.hiddenEntries", { count: hiddenEntries })}
        </p>
      )}
      {hidden === 0 && hiddenEntries === 0 ? null : (
        <TextButton className={TEXT_BUTTON} onClick={() => setSpoilers([...spoilers, quest.id])}>
          {t("quests.reveal")}
        </TextButton>
      )}
    </div>
  );
}

function QuestFoundAction(props: {
  readonly id: QuestId;
  readonly label: string;
  readonly shortcut: string | undefined;
}): ReactNode {
  const { t } = useTranslation();
  return (
    <FoundToggle
      progressKey={questProgressKey(props.id)}
      label={props.label}
      text={t("progress.markDone")}
      keyShortcut={props.shortcut}
    />
  );
}
