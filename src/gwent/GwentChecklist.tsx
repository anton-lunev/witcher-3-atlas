import { useAtom, useAtomValue } from "@effect/atom-react";
import {
  Accordion,
  AccordionHeader,
  AccordionItem,
  AccordionPanel,
  AccordionTrigger,
} from "@ui-sdk/react/accordion";
import { FilterField } from "../ui/FilterField.tsx";
import { MapPinIcon } from "lucide-react";
import { useDeferredValue, useId, useState, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { Button } from "../components/ui/button.tsx";
import { textOf } from "../data/names.ts";
import type {
  GwentCard,
  GwentCardId,
  GwentFaction,
  GwentFile,
  StringId,
  StringsFile,
} from "../data/schema.ts";
import { formatNumber } from "../i18n/numbers.ts";
import { matchesFilter } from "../quests/model.ts";
import { cardFilterAtom, hideOwnedCardsAtom } from "../state/preferences.ts";
import { found, gwentProgressKey } from "../state/progress-model.ts";
import { progressAtom } from "../state/progress-storage.ts";
import {
  COUNT_LINE,
  GROUP_BAND,
  ROW_TITLE,
  PANEL_STACK,
  SECTION_HEADING,
  SUB_TEXT,
} from "../ui/classes.ts";
import { CheckControl } from "../ui/CheckControl.tsx";
import { DisclosureArrow } from "../ui/Disclosure.tsx";
import { CutLine } from "../ui/CutLine.tsx";
import {
  cardLabels,
  cardName,
  cardsByRow,
  cardStrength,
  checklistGroups,
  gameWord,
  sourceKinds,
  type CardRow,
  type SourceKind,
} from "./checklist.ts";
import { ItemPopover, MissingItem } from "../ui/ItemList.tsx";
import { usePanelAction } from "../ui/usePanelAction.ts";
import { CardPicture, GwentCardTip } from "./GwentCardView.tsx";
import { OwnedCheck } from "./OwnedCheck.tsx";

const SCROLL =
  "[scrollbar-color:var(--w3-scroll-thumb-inner)_var(--w3-scroll-track)] [scrollbar-width:thin]";

interface GwentChecklistProps {
  readonly gwent: GwentFile | undefined;
  readonly failed: boolean;
  readonly strings: StringsFile | undefined;
  // The item selected from a list, by its name: a card of that name shows as chosen.
  readonly chosen: StringId | undefined;
  readonly onMissing: (() => void) | undefined;
  // Selects the card's name in place, so the map shows its places (docs/ui.md §6.23).
  readonly onChoose: (name: StringId) => void;
}

// Every Gwent card by deck and row, with the owned marks; choosing a card shows its places
// (docs/ui.md §6.23).
export function GwentChecklist(props: GwentChecklistProps): ReactNode {
  const onChoose = usePanelAction(props.onChoose);
  return <Checklist {...props} onChoose={onChoose} />;
}

function Checklist(props: GwentChecklistProps): ReactNode {
  const { t, i18n } = useTranslation();
  const { gwent, strings, onChoose } = props;
  const pinId = useId();
  if (gwent === undefined) {
    return (
      <Shell>
        <p className="text-w3-body w3-type-body">
          {props.failed ? t("gwent.checklist.failed") : t("gwent.checklist.loading")}
        </p>
      </Shell>
    );
  }
  if (gwent.cards.length === 0) {
    return (
      <Shell>
        <p className="text-w3-body w3-type-body">{t("gwent.checklist.empty")}</p>
      </Shell>
    );
  }
  const nameOf = (card: GwentCard) => cardName(card, strings);
  const labels = cardLabels(gwent.cards, nameOf, (name, number) =>
    t("gwent.checklist.numbered", { name, number: formatNumber(number, i18n.language) }),
  );
  const labelOf = (card: GwentCard) => labels.get(card.id) ?? nameOf(card);
  const heroWord = gameWord(strings, gwent.labels?.hero) ?? t("gwent.checklist.hero");
  const kindWord = (kind: SourceKind): string => {
    switch (kind) {
      case "won":
        return t("gwent.checklist.kind.won");
      case "sold":
        return t("gwent.checklist.kind.sold");
      case "found":
        return t("gwent.checklist.kind.found");
      case "quest":
        return t("gwent.checklist.kind.quest");
      case "random":
        return t("gwent.checklist.kind.random");
    }
  };
  const kindWords = (card: GwentCard) => {
    const kinds = sourceKinds(card);
    return kinds.length === 0
      ? t("gwent.checklist.noSourceShort")
      : kinds.map(kindWord).join(" · ");
  };
  // The counts and filtering change independently of the cards in a deck.
  const faces = new Map(
    gwent.cards.map(
      (card) =>
        [
          card.id,
          <li
            key={card.id}
            data-current={
              card.nameStringId !== undefined && card.nameStringId === props.chosen ? "" : undefined
            }
            // `auto` keeps the measured height when a name wraps (docs/ui.md 9.2).
            className="flex items-stretch [contain-intrinsic-size:auto_3.5rem] [content-visibility:auto] odd:bg-w3-list-band data-current:bg-w3-row-hover"
          >
            {/* Hover or keyboard focus shows the whole card; the info button opens it on touch. */}
            <ItemPopover
              label={t("gwent.checklist.details", { name: labelOf(card) })}
              name={labelOf(card)}
              nameStringId={card.nameStringId}
              tip={<GwentCardTip card={card} gwent={gwent} strings={strings} />}
              row={
                <OwnedCheck
                  card={card.id}
                  name={labelOf(card)}
                  pin={card.nameStringId === undefined ? undefined : pinId + card.id}
                >
                  <span className="flex min-w-0 flex-1 items-center gap-2 px-1">
                    <CardFace card={card} label={labelOf(card)} kinds={kindWords(card)} />
                  </span>
                  <Strength card={card} hero={heroWord} />
                </OwnedCheck>
              }
            />
            {card.nameStringId === undefined ? (
              // A card with no name has no places to show (docs/ui.md §6.22); the room keeps its
              // strength in the column.
              <span aria-hidden="true" className="w-11 shrink-0" />
            ) : (
              <ChooseCard
                id={pinId + card.id}
                name={card.nameStringId}
                label={labelOf(card)}
                current={card.nameStringId === props.chosen}
                onChoose={onChoose}
              />
            )}
          </li>,
        ] as const,
    ),
  );
  return (
    <Decks
      faces={faces}
      gwent={gwent}
      strings={strings}
      nameOf={nameOf}
      chosen={props.chosen}
      onMissing={props.onMissing}
    />
  );
}

function Decks({
  faces,
  gwent,
  strings,
  nameOf,
  chosen,
  onMissing,
}: {
  readonly faces: ReadonlyMap<GwentCardId, ReactNode>;
  readonly gwent: GwentFile;
  readonly strings: StringsFile | undefined;
  readonly nameOf: (card: GwentCard) => string;
  readonly chosen: StringId | undefined;
  readonly onMissing: (() => void) | undefined;
}): ReactNode {
  const { t, i18n } = useTranslation();
  const progress = useAtomValue(progressAtom);
  const hideOwned = useAtomValue(hideOwnedCardsAtom);
  const filter = useDeferredValue(useAtomValue(cardFilterAtom));
  const owned = (card: GwentCardId) => found(progress, gwentProgressKey(card));
  const rowWord = (row: CardRow): string => {
    const word = gameWord(strings, gwent.labels?.[row]);
    if (word !== undefined) return word;
    switch (row) {
      case "leader":
        return t("gwent.checklist.row.leader");
      case "close":
        return t("gwent.checklist.row.close");
      case "ranged":
        return t("gwent.checklist.row.ranged");
      case "siege":
        return t("gwent.checklist.row.siege");
      case "agile":
        return t("gwent.checklist.row.agile");
      case "special":
        return t("gwent.checklist.row.special");
      case "weather":
        return t("gwent.checklist.row.weather");
    }
  };
  const factionName = (faction: GwentFaction) =>
    textOf(strings, gwent.factions.find((each) => each.faction === faction)?.nameStringId) ??
    faction;
  // UI SDK looks up accordion actions by item value, so the values are the visible names.
  const [closed, setClosed] = useState<ReadonlyArray<GwentFaction>>([]);
  const groups = checklistGroups(gwent, owned);
  const unknown = (card: GwentCardId) => progress.unknown?.(gwentProgressKey(card));
  const partial = gwent.cards.some((card) => unknown(card.id));
  const total = gwent.cards.length;
  const ownedTotal = groups.reduce((sum, group) => sum + group.owned, 0);
  const shown = groups
    .map((group) => ({
      ...group,
      rows: group.cards.filter(
        (card) => !(hideOwned && owned(card.id)) && matchesFilter(cardName(card, strings), filter),
      ),
    }))
    .filter(({ rows }) => rows.length > 0);
  const missing =
    chosen !== undefined &&
    !shown.some(({ rows }) => rows.some((card) => card.nameStringId === chosen));
  return (
    <Shell>
      {missing && onMissing ? <MissingItem clear={onMissing} /> : null}
      <ChecklistTools />
      <p className={COUNT_LINE}>
        {partial
          ? t("save.gwentUnknown")
          : t("gwent.checklist.total", {
              owned: formatNumber(ownedTotal, i18n.language),
              total: formatNumber(total, i18n.language),
            })}
      </p>
      {shown.length === 0 ? (
        <p className="text-w3-body w3-type-body">{t("gwent.checklist.none")}</p>
      ) : (
        <Accordion
          multiple
          aria-label={t("gwent.checklist.groups")}
          value={shown.flatMap(({ faction }) =>
            closed.includes(faction) ? [] : [factionName(faction)],
          )}
          onValueChange={(names) =>
            setClosed(
              groups.flatMap(({ faction }) => {
                const listed = shown.some((group) => group.faction === faction);
                const shut = listed
                  ? !names.includes(factionName(faction))
                  : closed.includes(faction);
                return shut ? [faction] : [];
              }),
            )
          }
          className="grid gap-1"
        >
          {shown.map((group) => (
            <AccordionItem key={group.faction} value={factionName(group.faction)}>
              <AccordionHeader render={<h3 />}>
                <AccordionTrigger
                  className={`${GROUP_BAND} w3-sel-map cursor-pointer ps-21 text-w3-muted transition-colors ease-out hover:bg-w3-row-hover hover:text-w3-bright data-open:text-w3-header-open`}
                >
                  <CutLine
                    text={factionName(group.faction)}
                    className="min-w-0 flex-1 text-xl/[1.1]"
                  />
                  <span className="text-w3-title normal-case w3-type-counter">
                    {group.cards.some((card) => unknown(card.id))
                      ? t("save.unknownProgress")
                      : t("gwent.checklist.groupCount", {
                          owned: formatNumber(group.owned, i18n.language),
                          total: formatNumber(group.cards.length, i18n.language),
                        })}
                  </span>
                  <DisclosureArrow />
                </AccordionTrigger>
              </AccordionHeader>
              <AccordionPanel>
                {cardsByRow(group.rows, nameOf, i18n.language).map(({ row, cards }) => (
                  <div key={row} className="pt-1">
                    <h4 className={`${SECTION_HEADING} px-1`}>{rowWord(row)}</h4>
                    <ul className="grid gap-0.5 py-1">{cards.map((card) => faces.get(card.id))}</ul>
                  </div>
                ))}
              </AccordionPanel>
            </AccordionItem>
          ))}
        </Accordion>
      )}
    </Shell>
  );
}

function Shell(props: { readonly children: ReactNode }): ReactNode {
  const { t } = useTranslation();
  return (
    <section
      aria-label={t("gwent.checklist.heading")}
      className={`${PANEL_STACK} content-start text-w3-body w3-type-counter ${SCROLL}`}
    >
      {props.children}
    </section>
  );
}

function ChooseCard(props: {
  readonly id: string;
  readonly name: StringId;
  readonly label: string;
  readonly current: boolean;
  readonly onChoose: (name: StringId) => void;
}): ReactNode {
  const { t } = useTranslation();
  return (
    <Button
      id={props.id}
      aria-label={t("gwent.checklist.choose", { name: props.label })}
      aria-current={props.current ? "true" : undefined}
      onClick={() => props.onChoose(props.name)}
      variant="header"
      iconStyle="selectable"
    >
      <MapPinIcon aria-hidden="true" className="size-5" />
    </Button>
  );
}

function CardFace(props: {
  readonly card: GwentCard;
  readonly label: string;
  readonly kinds: string;
}): ReactNode {
  return (
    <>
      <CardPicture file={props.card.picture?.small} />
      {/* 2 px on top centre the two lines on the art by their caps (docs/ui.md §6.23). */}
      <span className="grid min-w-0 pt-0.5">
        <span className={`${ROW_TITLE} text-w3-title`}>{props.label}</span>
        <CutLine text={props.kinds} className={SUB_TEXT} />
      </span>
    </>
  );
}

// The list's filter field and Hide owned, as the journal's tools (docs/ui.md §6.13).
function ChecklistTools(): ReactNode {
  const { t } = useTranslation();
  const [filter, setFilter] = useAtom(cardFilterAtom);
  const [hideOwned, setHideOwned] = useAtom(hideOwnedCardsAtom);
  return (
    <div className="flex flex-wrap gap-w3-tools">
      <FilterField
        label={t("gwent.checklist.filter")}
        placeholder={t("gwent.checklist.filterPlaceholder")}
        value={filter}
        onValueChange={setFilter}
        className="min-w-0 flex-1 basis-48"
      />
      <CheckControl
        variant="tool"
        label={t("gwent.checklist.hideOwned")}
        text={t("gwent.checklist.hideOwned")}
        checked={hideOwned}
        onChange={setHideOwned}
      />
    </div>
  );
}

// The card's strength as the game's card shows it, a hero's on its own disc; a column of one width
// whether or not the card has strength, so every row's number ends at one edge (docs/ui.md §6.23).
function Strength(props: { readonly card: GwentCard; readonly hero: string }): ReactNode {
  const { i18n } = useTranslation();
  const strength = cardStrength(props.card);
  const hero = props.card.types.includes("Hero");
  return (
    <span data-strength="" className="flex w-8 shrink-0 justify-end">
      {strength === undefined ? null : (
        <span
          title={hero ? props.hero : undefined}
          className={`grid h-7 min-w-7 place-items-center rounded-full border px-1 pt-px tabular-nums w3-type-counter ${hero ? "border-w3-quest bg-w3-screen text-w3-quest" : "border-transparent text-w3-title"}`}
        >
          {formatNumber(strength, i18n.language)}
        </span>
      )}
    </span>
  );
}
