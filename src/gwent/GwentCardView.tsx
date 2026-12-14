import { PopoverTitle } from "@ui-sdk/react/popover";
import { Disclosure, DisclosurePanel, DisclosureTrigger } from "../ui/Disclosure.tsx";
import { type ReactNode, use, useState } from "react";
import { useTranslation } from "react-i18next";
import type { GwentCard, GwentFile, StringsFile } from "../data/schema.ts";
import { plainGameText, textOf } from "../data/names.ts";
import { formatList, formatNumber } from "../i18n/numbers.ts";
import { QuestLink } from "../quests/QuestLink.tsx";
import { SUB_TEXT } from "../ui/classes.ts";
import { cardName, gameWord, questTitle } from "./checklist.ts";
import { GameUiContext } from "../ui/gameUi.tsx";
import { cardParts, GwentCardFace } from "./GwentCardFace.tsx";

interface CardFacts {
  readonly name: string;
  readonly faction: string | undefined;
  readonly type: string | undefined;
  readonly row: string | undefined;
  readonly strength: number | undefined;
  readonly abilityTitle: string | undefined;
  readonly ability: string | undefined;
  readonly quote: string | undefined;
}

// What the game's card tooltip says, in its own words, by the rule of `GetGwintCardDescription`.
export function cardFacts(
  card: GwentCard,
  gwent: GwentFile,
  strings: StringsFile | undefined,
  language: string,
): CardFacts {
  const labels = gwent.labels;
  const is = (type: GwentCard["types"][number]) => card.types.includes(type);
  const creature = is("Creature");
  const type = is("Leader")
    ? gameWord(strings, labels?.leader)
    : !creature
      ? [
          gameWord(strings, labels?.special),
          is("Weather") ? gameWord(strings, labels?.weather) : undefined,
        ]
          .filter((part) => part !== undefined)
          .join(", ") || undefined
      : gameWord(strings, is("Hero") ? labels?.hero : labels?.creature);
  const rows = creature
    ? [
        is("Melee") ? gameWord(strings, labels?.close) : undefined,
        is("Ranged") ? gameWord(strings, labels?.ranged) : undefined,
        !is("Melee") && !is("Ranged") && is("Siege") ? gameWord(strings, labels?.siege) : undefined,
      ].filter((part) => part !== undefined)
    : [];
  return {
    name: cardName(card, strings),
    faction: gameWord(
      strings,
      gwent.factions.find((each) => each.faction === card.faction)?.nameStringId,
    ),
    type,
    row: rows.length === 0 ? undefined : formatList(rows, language, "unit"),
    strength: creature ? card.power : undefined,
    abilityTitle: gameWord(strings, card.abilityTitleStringId),
    ability: gameWord(strings, card.abilityStringId),
    quote: gameWord(strings, card.descriptionStringId),
  };
}

export function CardPicture(props: {
  readonly file: string | undefined;
  readonly large?: boolean;
}): ReactNode {
  const size = props.large === true ? "h-55 w-38" : "h-13 w-9";
  if (props.file === undefined) {
    return (
      <span aria-hidden="true" className={`${size} shrink-0 border border-w3-frame bg-w3-row`} />
    );
  }
  return (
    <img
      src={`${import.meta.env.BASE_URL}${props.file}`}
      alt=""
      loading="lazy"
      decoding="async"
      width={props.large === true ? 152 : 36}
      height={props.large === true ? 220 : 52}
      className={`${size} shrink-0 object-contain`}
    />
  );
}

// The labelled facts of a card's details, in the order of the game's card tooltip.
export function CardFactList(props: {
  readonly facts: CardFacts;
  readonly gwent: GwentFile;
  readonly strings: StringsFile | undefined;
}): ReactNode {
  const { t, i18n } = useTranslation();
  const { facts, gwent, strings } = props;
  const labels = gwent.labels;
  // The game's "Unit Card Combat Row" and its two siblings are tutorial titles; English gets short
  // labels, every other language keeps the game's own words (docs/ui.md, section 12, Gwent cards).
  const english = new Intl.Locale(i18n.language).language === "en";
  const rows: ReadonlyArray<readonly [string | undefined, string | undefined]> = [
    [gameWord(strings, labels?.faction), facts.faction],
    [gameWord(strings, labels?.type), facts.type],
    [english ? t("gwent.label.row") : gameWord(strings, labels?.range), facts.row],
    [
      english ? t("gwent.label.strength") : gameWord(strings, labels?.strength),
      facts.strength === undefined ? undefined : formatNumber(facts.strength, i18n.language),
    ],
    [english ? t("gwent.label.ability") : gameWord(strings, labels?.ability), facts.abilityTitle],
  ];
  return (
    <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-0.5">
      {rows.map(([label, value]) =>
        label === undefined || value === undefined ? null : (
          <div key={label} className="contents">
            <dt className={SUB_TEXT}>{label}</dt>
            <dd>{value}</dd>
          </div>
        ),
      )}
    </dl>
  );
}

// A card named in a list: its picture, name and short facts; pressing it shows the large picture
// and the full facts in place. The large picture is requested only when the details open.
export function GwentCardView(props: {
  readonly card: GwentCard;
  readonly gwent: GwentFile;
  readonly strings: StringsFile | undefined;
  readonly section: string;
}): ReactNode {
  const { t, i18n } = useTranslation();
  const [open, setOpen] = useState(false);
  const { card, gwent, strings } = props;
  const facts = cardFacts(card, gwent, strings, i18n.language);
  const quests = card.sources.flatMap((source) =>
    source._tag === "Quest" && source.quest !== undefined ? [source.quest] : [],
  );
  const short = [
    facts.faction,
    facts.row,
    facts.strength === undefined ? undefined : formatNumber(facts.strength, i18n.language),
    facts.abilityTitle,
  ].filter((part) => part !== undefined);
  return (
    <Disclosure open={open} onOpenChange={setOpen} className="grid gap-1">
      <DisclosureTrigger
        aria-label={t("gwent.cardIn", { name: facts.name, section: props.section })}
        variant="card"
      >
        <CardPicture file={card.picture?.small} />
        <span className="grid min-w-0">
          <span className="text-w3-title">{facts.name}</span>
          <span className={SUB_TEXT}>{short.join(" · ")}</span>
        </span>
      </DisclosureTrigger>
      <DisclosurePanel className="grid gap-2 px-1 pb-1 sm:grid-cols-[auto_1fr]">
        {open ? <CardPicture file={card.picture?.large} large /> : null}
        <div className="grid content-start gap-2">
          <CardFactList facts={facts} gwent={gwent} strings={strings} />
          {facts.ability === undefined ? null : <p>{facts.ability}</p>}
          {facts.quote === undefined ? null : <p className={SUB_TEXT}>{facts.quote}</p>}
          {quests.map((quest) => (
            <QuestLink
              key={quest}
              quest={quest}
              owner={facts.name}
              title={questTitle(gwent, strings, quest)}
            />
          ))}
        </div>
      </DisclosurePanel>
    </Disclosure>
  );
}

// Keep the text facts visible when an extract or a failed image leaves a gap in the face.
export function GwentCardTip(props: {
  readonly card: GwentCard;
  readonly gwent: GwentFile;
  readonly strings: StringsFile | undefined;
}): ReactNode {
  const { i18n } = useTranslation();
  const { card, gwent, strings } = props;
  const ui = use(GameUiContext);
  const [failed, setFailed] = useState<"picture" | "part">();
  const facts = cardFacts(card, gwent, strings, i18n.language);
  // A newline keeps the leader's break and separates the words in the bridge's textContent.
  const name = textOf(strings, card.nameStringId);
  const title = (
    <PopoverTitle render={<span className="whitespace-pre-line" />}>
      {name === undefined ? facts.name : plainGameText(name).trim()}
    </PopoverTitle>
  );
  const quote = facts.quote === undefined ? null : <p className={SUB_TEXT}>{facts.quote}</p>;
  if (
    card.face !== undefined &&
    card.picture !== undefined &&
    failed === undefined &&
    ui !== undefined &&
    cardParts(card, card.face).every((part) => ui.symbols.has(part))
  ) {
    return (
      <div className="grid gap-2 wrap-anywhere">
        <div className="justify-self-center pt-1.75 pl-2.25">
          <GwentCardFace
            key={`${card.id}-${ui.pixelRatio}`}
            card={card}
            face={card.face}
            title={title}
            onFailure={setFailed}
          />
        </div>
        <div className="sr-only">
          <CardFactList
            facts={{ ...facts, abilityTitle: undefined }}
            gwent={gwent}
            strings={strings}
          />
        </div>
        {facts.abilityTitle === undefined && facts.ability === undefined ? null : (
          <div className="grid">
            {facts.abilityTitle === undefined ? null : (
              <span className="text-w3-title">{facts.abilityTitle}</span>
            )}
            {facts.ability === undefined ? null : <p>{facts.ability}</p>}
          </div>
        )}
        {quote}
      </div>
    );
  }
  return (
    <div className="grid gap-2 wrap-anywhere">
      <PopoverTitle render={<span className="text-w3-title" />}>{facts.name}</PopoverTitle>
      {card.picture === undefined || failed === "picture" ? null : (
        <img
          src={`${import.meta.env.BASE_URL}${card.picture.large}`}
          onError={() => setFailed("picture")}
          alt=""
          decoding="async"
          width={152}
          height={220}
          className="h-55 w-38 object-contain"
        />
      )}
      <CardFactList facts={facts} gwent={gwent} strings={strings} />
      {facts.ability === undefined ? null : <p>{facts.ability}</p>}
      {quote}
    </div>
  );
}
