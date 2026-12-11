import { use, type MouseEventHandler, type ReactNode, type Ref } from "react";
import { useTranslation } from "react-i18next";
import { QuestLink } from "../quests/QuestLink.tsx";
import { Button } from "../components/ui/button.tsx";
import {
  DEFAULT_LOCALE,
  legendAtom,
  questsAtom,
  stringsAtom,
  successOf,
  useDataAtom,
} from "../data/atlas-data.ts";
import {
  featureDescription,
  plainGameText,
  questLevelText,
  questsLeadingTo,
  questsStartedAt,
  textOf,
} from "../data/names.ts";
import type {
  Feature,
  FeatureId,
  MerchantId,
  Quest,
  QuestIndex,
  RegionId,
} from "../data/schema.ts";
import { GwentPlayerSection } from "../gwent/GwentPlayerSection.tsx";
import { formatList } from "../i18n/numbers.ts";
import { CARD_ACTIONS_FLUSH, CARD_PANEL, TEXT_BUTTON } from "./classes.ts";
import { FoundToggle } from "./FoundToggle.tsx";
import { GameSymbol, GameUiContext } from "./gameUi.tsx";
import { GuideLinks } from "./GuideLinks.tsx";

interface Entrance {
  readonly building: boolean;
  readonly inside: ReadonlyArray<string>;
}

export function FeatureCard({
  ref,
  ...props
}: {
  readonly title: string;
  // An indoor place's floor in words.
  readonly level?: string | undefined;
  // Said under the floor when the game has no plan of it.
  readonly levelNote?: string | undefined;
  // A pin with its region, whose quest index lists the quests that start at it.
  readonly feature?: { readonly pin: Feature; readonly region: RegionId } | undefined;
  readonly details?: ReactNode;
  // The merchant the card shows, whose Gwent games the card then adds.
  readonly merchant?: { readonly id: MerchantId; readonly region: RegionId } | undefined;
  // What an entrance leads into: a building or a cave, and the places inside it.
  readonly entrance?: Entrance | undefined;
  // Selects another place, as the merchant a Gwent player also trades as.
  readonly onSelectPlace?: (id: FeatureId) => void;
  readonly guideTitle?: string | undefined;
  readonly progressKey?: string | undefined;
  readonly progressShortcut?: string | undefined;
  readonly onGoInside: MouseEventHandler<HTMLElement> | undefined;
  readonly onClose: () => void;
  readonly ref?: Ref<HTMLElement>;
}): ReactNode {
  const { t } = useTranslation();
  const band = use(GameUiContext)?.symbols.get("tooltipDelimiter");
  return (
    <section
      ref={ref}
      aria-label={t("feature.card")}
      aria-description={
        props.levelNote === undefined ? props.level : `${props.level ?? ""} ${props.levelNote}`
      }
      data-item-frame=""
      className={`${CARD_PANEL} mb-4 flex max-h-full min-h-0 flex-col`}
    >
      <div className="relative shrink-0">
        {/* The band follows the last line when the title wraps (docs/ui.md §6.8). */}
        {band === undefined ? null : (
          <div
            className="pointer-events-none absolute right-px -bottom-2.25 left-0.5"
            style={{ height: band.height }}
          >
            <GameSymbol name="tooltipDelimiter" className="h-full w-full" />
          </div>
        )}
        <h3 className="relative px-3.5 pt-2.25 text-center leading-w3-card! text-w3-title w3-type-title">
          {props.title}
        </h3>
      </div>
      {/* Only the body scrolls, so the title stays in view and a group heading sticks under it. */}
      <div className="min-h-0 flex-1 overflow-x-hidden overflow-y-auto overscroll-y-contain w3-scroll">
        {props.level === undefined ? null : (
          <p className="mt-3.25 px-3.5 text-center text-w3-title w3-type-counter">{props.level}</p>
        )}
        {props.levelNote === undefined ? null : (
          <p className="px-3.5 text-center text-w3-sub w3-type-counter">{props.levelNote}</p>
        )}
        {props.feature === undefined ? null : (
          <FeatureDetails {...props.feature} owner={props.title} entrance={props.entrance} />
        )}
        {props.details}
        {props.feature?.pin.pinType === "GwentPlayer" ? (
          <GwentPlayerSection
            feature={props.feature.pin.id}
            region={props.feature.region}
            onSelectPlace={props.onSelectPlace}
          />
        ) : props.merchant === undefined ? null : (
          <GwentPlayerSection merchant={props.merchant.id} region={props.merchant.region} />
        )}
        <div className={CARD_ACTIONS_FLUSH}>
          {props.onGoInside === undefined ? null : (
            <Button className={TEXT_BUTTON} onClick={props.onGoInside}>
              {t("feature.goInside")}
            </Button>
          )}
          <Button className={TEXT_BUTTON} onClick={props.onClose}>
            {t("feature.close")}
          </Button>
          {props.progressKey === undefined ? null : (
            <FoundToggle
              progressKey={props.progressKey}
              label={t("progress.markFeature", { name: props.title })}
              keyShortcut={props.progressShortcut}
            />
          )}
          {props.guideTitle === undefined ? null : <GuideLinks title={props.guideTitle} />}
        </div>
      </div>
    </section>
  );
}

function FeatureDetails({
  pin: feature,
  region,
  owner,
  entrance,
}: {
  readonly pin: Feature;
  readonly region: RegionId;
  // The card's title, which tells its quest links from the journal's rows.
  readonly owner: string;
  readonly entrance: Entrance | undefined;
}): ReactNode {
  const { t, i18n } = useTranslation();
  const strings = successOf(useDataAtom(stringsAtom(DEFAULT_LOCALE)));
  const legend = successOf(useDataAtom(legendAtom));
  const quests = successOf(useDataAtom(questsAtom(region)));
  const description = featureDescription(feature, strings, legend);
  const starting = quests === undefined ? [] : questsStartedAt(quests.quests, feature.id);
  const started = questItems(starting, quests);
  // A treasure the journal's objectives lead to, linked by the quest's own data (docs/ui.md §6.8).
  const leading = questItems(
    quests === undefined
      ? []
      : questsLeadingTo(quests.quests, feature).filter((quest) => !starting.includes(quest)),
    quests,
  );
  if (
    description === undefined &&
    started.length === 0 &&
    leading.length === 0 &&
    entrance === undefined
  )
    return null;
  function questItems(list: ReadonlyArray<Quest>, index: QuestIndex | undefined) {
    return list.flatMap((quest) => {
      const title = textOf(strings, quest.titleStringId);
      if (title === undefined || index === undefined) return [];
      return [{ quest, title, level: questLevelText(quest, index, strings, i18n.language) }];
    });
  }
  const questList = (items: typeof started, label: string) => (
    <ul aria-label={label} className="flex flex-col items-center gap-1">
      {items.map(({ quest, title, level }) => (
        <li key={quest.id} className="flex flex-col items-center">
          <span className="text-w3-body w3-type-body">
            <QuestLink bare quest={quest.id} title={title} owner={owner} />
          </span>
          {level === undefined ? null : (
            <span className="text-w3-title w3-type-counter">{level}</span>
          )}
        </li>
      ))}
    </ul>
  );
  // The description sits 4 px under the delimiter (docs/ui.md §6.8).
  return (
    <div data-details className="mt-3.25 flex flex-col items-center gap-2 px-3.5 text-center">
      {description === undefined ? null : (
        <p className="whitespace-pre-line text-w3-body w3-type-body">
          {plainGameText(description)}
        </p>
      )}
      {entrance === undefined ? null : (
        <p className="text-w3-body w3-type-body">
          {entrance.building ? t("feature.leadsIntoBuilding") : t("feature.leadsIntoCave")}
          {entrance.inside.length === 0
            ? null
            : ` ${t("feature.inside", { places: formatList(entrance.inside, i18n.language) })}`}
        </p>
      )}
      {started.length === 0 ? null : questList(started, t("feature.quests"))}
      {leading.length === 0 ? null : (
        <>
          <p className="text-w3-sub w3-type-counter">
            {t("feature.partOf", { count: leading.length })}
          </p>
          {questList(leading, t("feature.partOf", { count: leading.length }))}
        </>
      )}
    </div>
  );
}
