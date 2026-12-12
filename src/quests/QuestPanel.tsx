import { useAtom, useAtomValue } from "@effect/atom-react";
import {
  Accordion,
  AccordionHeader,
  AccordionItem,
  AccordionPanel,
  AccordionTrigger,
} from "@ui-sdk/react/accordion";
import { Button } from "@ui-sdk/react/button";
import { FilterField } from "../ui/FilterField.tsx";
import { SegmentedControl, SegmentedControlItem } from "@ui-sdk/react/segmented-control";
import { useDeferredValue, useId, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { Button as TextButton } from "../components/ui/button.tsx";
import {
  allQuestsAtom,
  entryAtom,
  isSettledFailure,
  successOf,
  useOptionalDataAtom,
} from "../data/atlas-data.ts";
import {
  plainGameText,
  questAfterText,
  questLevelText,
  regionName,
  textOf,
} from "../data/names.ts";
import {
  QuestType,
  type AtlasEntry,
  type Expansion,
  type ObjectiveId,
  type Quest,
  type QuestId,
  type QuestIndex,
  type RegionId,
  type StringsFile,
} from "../data/schema.ts";
import { formatNumber } from "../i18n/numbers.ts";
import {
  filtersAtom,
  journalFilterAtom,
  journalViewAtom,
  spoilersAtom,
} from "../state/preferences.ts";
import { failedOf } from "../saves/progress.ts";
import { shownSaveAtom, questActive, saveDecidesAtom } from "../saves/save-view.ts";
import { editProgressAtom, progressAtom, progressStorageAtom } from "../state/progress-storage.ts";
import { found, objectiveProgressKey, questProgressKey } from "../state/progress-model.ts";
import { CONTROL_INSET, CONTROL_SIZE, PANEL, ROW_TITLE } from "../ui/classes.ts";
import { usePanelAction } from "../ui/usePanelAction.ts";
import { CutLine } from "../ui/CutLine.tsx";
import { CopyLinkButton } from "../ui/CopyLinkButton.tsx";
import { CheckControl } from "../ui/CheckControl.tsx";
import { FoundCheck, FoundHeaderCheck, FoundToggle, useFooterToggle } from "../ui/FoundToggle.tsx";
import { GameCheckbox } from "../ui/GameCheckbox.tsx";
import { GameSymbol } from "../ui/gameUi.tsx";
import { ActionRow } from "../ui/ActionRow.tsx";
import { GuideLinks } from "../ui/GuideLinks.tsx";
import type { UiSymbolName } from "../ui/ui-element-names.ts";
import {
  focusOf,
  hiddenCount,
  markersOf,
  matchesFilter,
  objectiveRows,
  orderJournal,
  visibleDescriptions,
  type FloorOwner,
  type Focus,
  type JournalEntry,
  type ObjectiveRow,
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

export const crestOf = (region: string): UiSymbolName => CRESTS[region] ?? "crestAny";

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
          className="absolute top-1 left-0 h-14.25 w-full transition-colors ease-out group-hover/header:bg-w3-row-hover group-active/header:bg-w3-row-pressed group-data-open/header:bg-w3-row-pressed"
        />
        <span className="w3-frame-header absolute top-1 left-0 h-14.5 w-141.5 max-w-[calc(100%+--spacing(0.25))] group-active/header:invisible group-data-open/header:invisible" />
        <span className="w3-frame-header-down invisible absolute top-1 left-0 h-14.5 w-141.5 max-w-[calc(100%+--spacing(0.25))] group-active/header:visible group-data-open/header:visible" />
        <GameSymbol name={QUEST_BARS[type]} className="absolute top-1 left-0 h-14.5 w-2" />
        <CutLine
          text={t(QUEST_TYPE_KEYS[type])}
          className="absolute top-5.25 right-11 left-6.5 text-2xl/[1.1] text-w3-muted uppercase group-data-open/header:text-w3-header-open"
        />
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

// A compact journal row, half the game's height: the title, and the level under it
// (docs/ui.md §6.13). The done box sits outside the button, at the row's right end.
export function QuestRow(props: {
  readonly type: QuestType;
  readonly expansion: Expansion;
  readonly crest: UiSymbolName;
  readonly title: string;
  // Told apart from another quest of the same title: its accessible name. The second line is its
  // description, so the title alone names the row.
  readonly label?: string | undefined;
  readonly details?: string | undefined;
  // The quest the game tracks carries the journal's selection mark (docs/ui.md 6.24, Journal).
  readonly tracked?: boolean | undefined;
  readonly failed?: boolean | undefined;
  readonly onSelect: (button: HTMLElement) => void;
}): ReactNode {
  const { t } = useTranslation();
  const description = [props.details, props.tracked ? t("save.tracked") : undefined]
    .filter((part) => part !== undefined)
    .join(" · ");
  return (
    <Button
      onClick={(event) => props.onSelect(event.currentTarget)}
      title={props.title}
      aria-label={props.label ?? props.title}
      aria-description={description === "" ? undefined : description}
      data-selected={props.tracked ? "" : undefined}
      className="group/quest w3-sel-journal flex min-h-12.5 w-143.5 max-w-full cursor-pointer flex-col justify-center py-0.75 pr-12 pl-17.5 text-left [--w3-sel-h:calc(100%_-_--spacing(0.5))] [--w3-sel-inset:--spacing(0.25)_auto_auto_--spacing(3)] [--w3-sel-w:calc(100%_-_--spacing(3))] before:absolute before:[inset:var(--w3-sel-inset)] before:h-(--w3-sel-h) before:w-(--w3-sel-w) before:transition-colors before:ease-out hover:before:bg-w3-frame"
    >
      <GameSymbol
        name={QUEST_BARS[props.type]}
        scale={42 / 77}
        className="absolute top-1/2 left-4 -translate-y-1/2"
      />
      {/* The crest, the title and the second line centre on the row by their ink (docs/ui.md §6.13). */}
      <GameSymbol
        name={props.crest}
        scale={0.6}
        className="absolute top-1/2 left-6.5 -translate-y-1/2"
      />
      <span
        className={`${ROW_TITLE} relative text-xl/[1.2] ${props.failed ? "text-w3-title-failed" : TITLE_COLOURS[props.expansion]}`}
      >
        {props.title}
      </span>
      {props.details === undefined ? null : (
        <CutLine text={props.details} className="relative text-base/[1.2] text-w3-quiet" />
      )}
    </Button>
  );
}

export function QuestDetailHeader(props: {
  readonly type: QuestType;
  readonly crest: UiSymbolName;
  readonly title: string;
  readonly level?: string | undefined;
  // The header's one control, Copy link, at its top right.
  readonly onCopyLink?: ((opener: HTMLElement) => void) | undefined;
  readonly copyName?: string | undefined;
  // The quest's found box, beside Copy link: the crest holds the top left (owner, 2026-12-12).
  readonly check?: ReactNode;
}): ReactNode {
  const copy = props.onCopyLink !== undefined;
  // 44 px per header control plus the row's 4 px inset (docs/ui.md §6.8, Header controls).
  const room = props.check === undefined ? (copy ? "pr-12" : "pr-1") : copy ? "pr-23" : "pr-12";
  return (
    <div className={`relative min-h-27.5 w-141 max-w-full pt-2.5 ${room} pl-22`}>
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
      <div className="absolute top-1 right-1 flex">
        {props.check}
        {props.onCopyLink === undefined || props.copyName === undefined ? null : (
          <CopyLinkButton name={props.copyName} onCopy={props.onCopyLink} />
        )}
      </div>
    </div>
  );
}

function ObjectiveCheck(props: {
  readonly keys: ReadonlyArray<string>;
  readonly label: string;
  readonly keyShortcut?: string | undefined;
}): ReactNode {
  const { t } = useTranslation();
  const storage = useAtomValue(progressStorageAtom);
  const shown = useAtomValue(progressAtom);
  const edit = useAtomValue(editProgressAtom);
  // A dense row: while the save decides, the box shows the save's state (docs/ui.md 6.24).
  const decides = props.keys.some(useAtomValue(saveDecidesAtom));
  const checked = props.keys.every((key) => found(decides ? shown : storage.progress, key));
  const disabled = decides || !storage.writable || edit === undefined;
  return (
    <label
      title={decides ? t("save.decides") : undefined}
      className="group/shortcut-check absolute start-0 top-0 z-1 grid h-8 w-11 cursor-pointer place-items-center has-disabled:cursor-default has-focus-visible:outline-2 has-focus-visible:outline-w3-accent pointer-coarse:h-11"
    >
      <GameCheckbox
        label={props.label}
        description={decides ? t("save.decides") : undefined}
        keyShortcut={disabled ? undefined : props.keyShortcut}
        checked={checked}
        disabled={disabled}
        onChange={(marked) => void edit?.({ keys: props.keys, marked })}
      />
    </label>
  );
}

export function QuestObjectiveRow(props: {
  readonly text: string;
  readonly labels?: ReadonlyArray<string>;
  readonly done?: boolean;
  readonly failed?: boolean;
  readonly current?: boolean;
  readonly onFocusObjective?: (() => void) | undefined;
  readonly check?: ReactNode;
}): ReactNode {
  const content = (
    <span
      className={`relative block w-117.5 max-w-full break-words ${props.failed ? "text-w3-title-failed" : props.done ? "opacity-60" : ""}`}
    >
      {props.text}
    </span>
  );
  const row =
    "relative block min-h-8 pointer-coarse:min-h-11 w-full pt-0.75 ps-13 text-start text-2xl/[1.1] text-w3-quiet";
  return (
    <li className="relative w-137.5 max-w-full">
      {props.check ?? <GameSymbol name="objectiveCheck" className="absolute start-2 top-0" />}
      {props.onFocusObjective === undefined ? (
        <div className={row}>{content}</div>
      ) : (
        <Button
          onClick={props.onFocusObjective}
          aria-current={props.current ? "true" : undefined}
          className={`${row} group/objective w3-sel-objective [--w3-sel-inset:--spacing(-1.75)_auto_--spacing(-1)_--spacing(0.25)] [--w3-sel-w:min(--spacing(131.5),calc(100%_-_--spacing(0.25)))] cursor-pointer transition-colors ease-out hover:text-w3-bright focus-visible:text-w3-title aria-[current=true]:text-w3-title`}
        >
          <GameSymbol
            name="objectiveOver"
            className="invisible absolute -top-1 left-11 group-hover/objective:visible"
          />
          {content}
        </Button>
      )}
      {props.labels?.map((label) => (
        <p key={label} className="ps-13 text-xl/[1.1] text-w3-quiet">
          {label}
        </p>
      ))}
    </li>
  );
}

// The objective's status in the player's words (docs/ui.md §6.13).
export function useObjectiveLabels(): (
  quest: QuestId,
  row: Pick<ObjectiveRow, "id" | "locations">,
) => ReadonlyArray<string> {
  const { t } = useTranslation();
  return (quest, row) => {
    const markers = markersOf(quest, row.id, row.locations);
    if (markers.length === 0) return [t("quests.noPosition")];
    return [
      markers.some(({ kind }) => kind === "area") ? t("quests.kind.area") : undefined,
      markers.some(({ kind }) => kind === "mobile") ? t("quests.kind.mobile") : undefined,
      markers.every(({ conditional }) => conditional)
        ? t("quests.kind.conditional")
        : markers.some(({ conditional }) => conditional)
          ? t("quests.kind.partlyConditional")
          : undefined,
    ].filter((label) => label !== undefined);
  };
}

export interface QuestPanelProps {
  readonly quests: QuestIndex;
  readonly strings: StringsFile | undefined;
  readonly interiors: ReadonlyArray<FloorOwner>;
  readonly selected: QuestId | undefined;
  // A quest of another region, from the All regions view, names its region.
  readonly onSelect: (quest: QuestId | undefined, region?: RegionId) => void;
  readonly onFocus: (focus: Focus, objective?: ObjectiveId) => void;
  readonly progressShortcut?: string | undefined;
  readonly focusedObjective?: ObjectiveId | undefined;
  readonly onCopyLink?: ((opener: HTMLElement) => void) | undefined;
}

interface Listed extends JournalEntry {
  readonly region: RegionId;
}

export function QuestPanel(props: QuestPanelProps): ReactNode {
  const scroller = useRef<HTMLDivElement>(null);
  const returnTo = useRef<{ quest: QuestId; offset: number; detail: number }>(undefined);
  useLayoutEffect(() => {
    const saved = returnTo.current;
    const box = scroller.current;
    if (saved === undefined || box === null) return;
    if (props.selected !== undefined) {
      if (props.selected === saved.quest) box.scrollTop = saved.detail;
      else returnTo.current = undefined;
      return;
    }
    const button = box.querySelector<HTMLButtonElement>(
      `[data-quest-row="${CSS.escape(saved.quest)}"] button`,
    );
    if (button === null) return;
    // A translation can reorder the list and wrap the tools above it.
    box.scrollTop +=
      button.getBoundingClientRect().top - box.getBoundingClientRect().top - saved.offset;
    if (document.activeElement === document.body) button.focus({ preventScroll: true });
  }, [props.selected]);
  const [openGroups, setOpenGroups] = useState<QuestType[]>(() => [...QuestType.literals]);
  const onSelect = usePanelAction((row: Listed, button: HTMLElement) => {
    if (row.region !== props.quests.region) {
      props.onSelect(row.quest.id, row.region);
      return;
    }
    returnTo.current = {
      quest: row.quest.id,
      offset:
        button.getBoundingClientRect().top - (scroller.current?.getBoundingClientRect().top ?? 0),
      detail: 0,
    };
    props.onSelect(row.quest.id);
  });
  const { t } = useTranslation();
  const quest = props.quests.quests.find(({ id }) => id === props.selected);
  const title = textOf(props.strings, quest?.titleStringId);
  const crest = crestOf(props.quests.region);
  const { nameOf } = useJournalNames(quest === undefined ? [] : [props.quests], props.strings);
  const onBack = () => props.onSelect(undefined);
  const content =
    props.selected === undefined ? (
      <Journal
        quests={props.quests}
        strings={props.strings}
        onSelect={onSelect}
        openGroups={openGroups}
        setOpenGroups={setOpenGroups}
      />
    ) : quest === undefined || title === undefined ? (
      <div className="flex flex-col items-start gap-2.5">
        <p className="text-w3-body w3-type-body">{t("quests.unknown")}</p>
        <TextButton onClick={onBack}>{t("quests.back")}</TextButton>
      </div>
    ) : (
      <QuestDetail
        quest={quest}
        index={props.quests}
        title={title}
        markLabel={t("progress.markQuest", {
          name: nameOf({ quest, title, region: props.quests.region }),
        })}
        crest={crest}
        strings={props.strings}
        interiors={props.interiors}
        onFocus={props.onFocus}
        onBack={onBack}
        progressShortcut={props.progressShortcut}
        focusedObjective={props.focusedObjective}
        onCopyLink={props.onCopyLink}
      />
    );

  return (
    <section
      key={props.selected}
      aria-label={t("quests.heading")}
      className={`w3-frame lg:w3-glass pointer-events-auto flex min-h-0 w-w3-quest-panel max-w-full before:z-1 max-lg:h-full max-lg:w-full max-lg:before:hidden`}
    >
      <div
        ref={scroller}
        onScroll={(event) => {
          const saved = returnTo.current;
          if (saved !== undefined && saved.quest === props.selected)
            saved.detail = event.currentTarget.scrollTop;
        }}
        data-part="quest-scroll"
        className="min-w-0 flex-1 overflow-x-hidden overflow-y-auto w3-scroll"
      >
        {/* The other tabs' inset: 8 px in the desktop panel, the sheet's 4 px of focus room below
            64 rem (docs/ui.md §9.6). */}
        <div className="p-2 max-lg:p-1">{content}</div>
      </div>
    </section>
  );
}

function useJournalNames(
  indexes: ReadonlyArray<QuestIndex>,
  strings: StringsFile | undefined,
  regions?: AtlasEntry["regions"],
) {
  const { t, i18n } = useTranslation();
  const listed: Array<Listed> = indexes.flatMap((index) =>
    index.quests.flatMap((each) => {
      const name = textOf(strings, each.titleStringId);
      return name === undefined ? [] : [{ quest: each, title: name, region: index.region }];
    }),
  );
  const titles = new Map<string, Array<Listed>>();
  for (const each of listed) {
    const group = titles.get(each.title);
    if (group === undefined) titles.set(each.title, [each]);
    else group.push(each);
  }
  const regionLabel = (region: RegionId): string | undefined => {
    const listedRegion = regions?.find(({ id }) => id === region);
    return listedRegion === undefined ? undefined : regionName(listedRegion, strings);
  };
  // Two journal quests of one region can share a title (Toussaint's "Wine Wars: Belgaard"): each
  // is numbered by its part in story order. Across regions a shared title takes its region, so
  // every control keeps a name of its own.
  const nameOf = ({ quest: each, title: name, region }: Listed): string => {
    const all = titles.get(name) ?? [];
    if (all.length < 2) return name;
    const mates = all.filter((other) => other.region === region);
    const numbered =
      mates.length < 2
        ? name
        : t("quests.numbered", {
            name,
            number: formatNumber(
              each.part ?? mates.findIndex((other) => other.quest.id === each.id) + 1,
              i18n.language,
            ),
          });
    const place = mates.length === all.length ? undefined : regionLabel(region);
    return place === undefined ? numbered : t("quests.inRegion", { name: numbered, region: place });
  };
  return { listed, nameOf, regionLabel };
}

interface GroupState {
  readonly openGroups: ReadonlyArray<QuestType>;
  readonly setOpenGroups: (types: QuestType[]) => void;
}

function Journal(
  props: Pick<QuestPanelProps, "quests" | "strings"> &
    GroupState & { readonly onSelect: (row: Listed, button: HTMLElement) => void },
): ReactNode {
  const { t, i18n } = useTranslation();
  const source = useAtomValue(shownSaveAtom);
  const allRegions = useAtomValue(journalViewAtom, (view) => view.allRegions);
  const { onSelect } = props;
  const everyResult = useOptionalDataAtom(allRegions, allQuestsAtom);
  const everyRegion = successOf(everyResult);
  const everyFailed = allRegions && isSettledFailure(everyResult);
  const entry = successOf(useOptionalDataAtom(allRegions, entryAtom));
  const indexes: ReadonlyArray<QuestIndex> =
    allRegions && everyRegion !== undefined ? everyRegion : [props.quests];
  const { listed, nameOf, regionLabel } = useJournalNames(indexes, props.strings, entry?.regions);
  const levelLabels = new Map(indexes.map((index) => [index.region, index]));
  // The second line: the level, the part of a shared title and, across regions, the region.
  const rowDetails = ({ quest: each, region }: Listed): string | undefined => {
    const index = levelLabels.get(region);
    const parts = [
      failedOf(source, questProgressKey(each.id)) ? t("save.failed") : undefined,
      index === undefined ? undefined : questLevelText(each, index, props.strings, i18n.language),
      each.part === undefined
        ? undefined
        : t("quests.part", { number: formatNumber(each.part, i18n.language) }),
      allRegions ? regionLabel(region) : undefined,
    ].filter((part) => part !== undefined);
    return parts.length === 0 ? undefined : parts.join(" · ");
  };
  const rows = listed.map((row) => {
    const name = nameOf(row);
    return {
      ...row,
      content: (
        <li
          key={row.quest.id}
          data-quest-row={row.quest.id}
          className="relative [contain-intrinsic-size:auto_3.125rem] [content-visibility:auto]"
        >
          <QuestRow
            type={row.quest.type}
            crest={crestOf(row.region)}
            title={row.title}
            label={name === row.title ? undefined : name}
            details={rowDetails(row)}
            expansion={row.quest.expansion}
            tracked={source?.trackedQuest === row.quest.id}
            failed={failedOf(source, questProgressKey(row.quest.id))}
            onSelect={(button) => onSelect(row, button)}
          />
          <div className="absolute inset-y-0 end-1 flex items-center">
            <FoundCheck
              progressKey={questProgressKey(row.quest.id)}
              label={t("progress.markQuest", { name })}
              done
            />
          </div>
        </li>
      ),
    };
  });
  return (
    <div className="flex flex-col gap-2.5">
      <JournalTools />
      {everyFailed ? <p className="text-w3-body w3-type-body">{t("quests.loadFailed")}</p> : null}
      {allRegions && everyRegion === undefined && !everyFailed ? (
        <p className="text-w3-body w3-type-body">{t("quests.loading")}</p>
      ) : (
        <JournalGroups
          listed={rows}
          empty={props.quests.quests.length === 0 && !allRegions}
          openGroups={props.openGroups}
          setOpenGroups={props.setOpenGroups}
        />
      )}
    </div>
  );
}

function JournalGroups({
  listed,
  empty,
  openGroups,
  setOpenGroups,
}: GroupState & {
  readonly listed: ReadonlyArray<Listed & { readonly content: ReactNode }>;
  readonly empty: boolean;
}): ReactNode {
  const { t, i18n } = useTranslation();
  const source = useAtomValue(shownSaveAtom);
  const view = useAtomValue(journalViewAtom);

  // UI SDK looks up accordion actions by item value, even when it reads the trigger's caption.
  const groupName = (type: QuestType) => t(QUEST_TYPE_KEYS[type]);
  const hiddenTypes = useAtomValue(filtersAtom, (filters) => filters.hiddenQuestTypes);
  const filter = useDeferredValue(useAtomValue(journalFilterAtom));
  const progress = useAtomValue(progressAtom, (value) => (view.hideDone ? value : undefined));
  // While a save is active, its active quests come first, then the journal's order (docs/ui.md 6.24).
  const activeFirst = (rows: typeof listed): typeof listed =>
    source === undefined
      ? rows
      : [
          ...rows.filter(({ quest: each }) => questActive(source, each.id)),
          ...rows.filter(({ quest: each }) => !questActive(source, each.id)),
        ];
  const groups = QuestType.literals
    .filter((type) => !hiddenTypes?.includes(type))
    .map((type) => ({
      type,
      rows: activeFirst(
        orderJournal(
          listed.filter(
            ({ quest: each, title: name }) =>
              each.type === type &&
              !(progress !== undefined && found(progress, questProgressKey(each.id))) &&
              matchesFilter(name, filter),
          ),
          view.order,
          i18n.language,
        ),
      ),
    }))
    .filter(({ rows }) => rows.length > 0);

  return groups.length === 0 ? (
    <p className="text-w3-body w3-type-body">{empty ? t("quests.empty") : t("quests.none")}</p>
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
            <ul>{rows.map((row) => row.content)}</ul>
          </AccordionPanel>
        </AccordionItem>
      ))}
    </Accordion>
  );
}

const SEGMENT = `w3-sel-map ${CONTROL_SIZE} min-w-0 flex-auto cursor-pointer ${CONTROL_INSET} text-w3-muted w3-type-control transition-colors ease-out hover:bg-w3-row-hover hover:text-w3-bright data-checked:bg-w3-row-pressed data-checked:text-w3-bright`;

// The list's filter field and switches (docs/ui.md §6.13, Journal tools).
function JournalTools(): ReactNode {
  const { t } = useTranslation();
  const [view, setView] = useAtom(journalViewAtom);
  const [filter, setFilter] = useAtom(journalFilterAtom);
  return (
    <div className="grid gap-w3-tools">
      <FilterField
        label={t("quests.filter")}
        placeholder={t("quests.filterPlaceholder")}
        value={filter}
        onValueChange={setFilter}
      />
      {/* On a desktop a switch is never narrower than its labels, so a longer language wraps the second. */}
      <div className="flex flex-wrap gap-w3-tools">
        <SegmentedControl
          aria-label={t("quests.order")}
          value={view.order}
          onValueChange={(order) => {
            if (order !== null) setView({ ...view, order });
          }}
          className={`${PANEL} flex min-w-0 flex-1 basis-56 lg:min-w-fit`}
        >
          <SegmentedControlItem value="suggested" className={SEGMENT}>
            {t("quests.orderSuggested")}
          </SegmentedControlItem>
          <SegmentedControlItem value="title" className={SEGMENT}>
            {t("quests.orderTitle")}
          </SegmentedControlItem>
        </SegmentedControl>
        <SegmentedControl
          aria-label={t("quests.scope")}
          value={view.allRegions ? "all" : "region"}
          onValueChange={(scope) => setView({ ...view, allRegions: scope === "all" })}
          className={`${PANEL} flex min-w-0 flex-1 basis-56 lg:min-w-fit`}
        >
          <SegmentedControlItem value="region" className={SEGMENT}>
            {t("quests.scopeRegion")}
          </SegmentedControlItem>
          <SegmentedControlItem value="all" className={SEGMENT}>
            {t("quests.scopeAll")}
          </SegmentedControlItem>
        </SegmentedControl>
        <CheckControl
          variant="tool"
          label={t("quests.hideDone")}
          text={t("quests.hideDone")}
          checked={view.hideDone}
          onChange={(hideDone) => setView({ ...view, hideDone })}
        />
      </div>
    </div>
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
  onCopyLink,
}: Pick<
  QuestPanelProps,
  "strings" | "interiors" | "onFocus" | "focusedObjective" | "onCopyLink"
> & {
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
  const progress = useAtomValue(progressAtom);
  const source = useAtomValue(shownSaveAtom);
  const labelsOf = useObjectiveLabels();
  const footerToggle = useFooterToggle(questProgressKey(quest.id));
  const revealed = spoilers.includes(quest.id);
  const done = (id: ObjectiveId) => found(progress, objectiveProgressKey(id));
  const hidden = hiddenCount(quest, revealed, done);
  const shown = visibleDescriptions(quest, revealed);
  const hiddenEntries = (quest.descriptionStringIds?.length ?? 0) - shown.length;
  const questShortcut = focusedObjective === undefined ? progressShortcut : undefined;
  const descriptions = shown.flatMap((id) => {
    const text = textOf(strings, id);
    return text === undefined ? [] : [{ id, text: plainGameText(text) }];
  });
  const after = questAfterText(quest, strings, i18n.language);
  const rows = objectiveRows(quest, revealed, strings, done);
  const ordered = rows.filter((row) => !row.orderUnknown);
  const unordered = rows.filter((row) => row.orderUnknown);
  const unorderedHeading = useId();
  // Numbers run on across both lists, so each check box keeps its own name.
  const renderRow = (row: ObjectiveRow): ReactNode => {
    const number = rows.indexOf(row);
    const focus = focusOf(row, quest.id, interiors);
    const keys = row.ids.map(objectiveProgressKey);
    const current = focusedObjective !== undefined && row.ids.includes(focusedObjective);
    const failed = keys.some((key) => failedOf(source, key));
    return (
      <QuestObjectiveRow
        key={row.id}
        text={row.text}
        labels={failed ? [t("save.failed"), ...labelsOf(quest.id, row)] : labelsOf(quest.id, row)}
        done={keys.every((key) => found(progress, key))}
        failed={failed}
        current={current}
        onFocusObjective={focus === undefined ? undefined : () => onFocus(focus, row.id)}
        check={
          <ObjectiveCheck
            keys={keys}
            label={t("progress.markObjective", {
              name: row.text,
              number: formatNumber(number + 1, i18n.language),
            })}
            keyShortcut={current ? progressShortcut : undefined}
          />
        }
      />
    );
  };
  return (
    <div className="flex flex-col items-start gap-2.5">
      <QuestDetailHeader
        type={quest.type}
        crest={crest}
        title={title}
        level={questLevelText(quest, index, strings, i18n.language)}
        onCopyLink={onCopyLink}
        copyName={t("share.quest")}
        check={
          <FoundHeaderCheck
            progressKey={questProgressKey(quest.id)}
            label={markLabel}
            name={title}
            done
            keyShortcut={questShortcut}
          />
        }
      />
      {/* One wrapping row of actions, as the place card has (docs/ui.md §6.15). */}
      <ActionRow placement="view">
        <TextButton onClick={onBack}>{t("quests.back")}</TextButton>
        {footerToggle ? (
          <FoundToggle
            progressKey={questProgressKey(quest.id)}
            label={markLabel}
            name={title}
            text={t("progress.markDone")}
            keyShortcut={questShortcut}
          />
        ) : null}
        <GuideLinks title={title} />
      </ActionRow>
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
      <ol className="w-full space-y-1.5">{ordered.map(renderRow)}</ol>
      {unordered.length === 0 ? null : (
        <>
          {/* The quest graph never reaches these steps, so their place among the others is a guess. */}
          <h3 id={unorderedHeading} className="text-2xl/[1.1] text-w3-muted uppercase">
            {t("quests.orderUnknown")}
          </h3>
          <ol aria-labelledby={unorderedHeading} className="w-full space-y-1.5">
            {unordered.map(renderRow)}
          </ol>
        </>
      )}
      {hidden === 0 ? null : (
        <p className="text-w3-body w3-type-body">{t("quests.hidden", { count: hidden })}</p>
      )}
      {hiddenEntries === 0 ? null : (
        <p className="text-w3-body w3-type-body">
          {t("quests.hiddenEntries", { count: hiddenEntries })}
        </p>
      )}
      {hidden === 0 && hiddenEntries === 0 ? null : (
        <TextButton onClick={() => setSpoilers([...spoilers, quest.id])}>
          {t("quests.reveal")}
        </TextButton>
      )}
    </div>
  );
}
