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
  questsStartedAt,
  textOf,
} from "../data/names.ts";
import type { Feature, MerchantId, RegionId } from "../data/schema.ts";
import { GwentPlayerSection } from "../gwent/GwentPlayerSection.tsx";
import { CARD_ACTIONS, CARD_PANEL, TEXT_BUTTON } from "./classes.ts";
import { FoundToggle } from "./FoundToggle.tsx";
import { GameSymbol, GameUiContext } from "./gameUi.tsx";
import { GuideLinks } from "./GuideLinks.tsx";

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
  readonly merchant?: MerchantId | undefined;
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
      className={CARD_PANEL}
    >
      <div className="relative">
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
      {props.level === undefined ? null : (
        <p className="mt-3.25 px-3.5 text-center text-w3-title w3-type-counter">{props.level}</p>
      )}
      {props.levelNote === undefined ? null : (
        <p className="px-3.5 text-center text-w3-sub w3-type-counter">{props.levelNote}</p>
      )}
      {props.feature === undefined ? null : (
        <FeatureDetails {...props.feature} owner={props.title} />
      )}
      {props.details}
      {props.feature?.pin.pinType === "GwentPlayer" ? (
        <GwentPlayerSection feature={props.feature.pin.id} />
      ) : props.merchant === undefined ? null : (
        <GwentPlayerSection merchant={props.merchant} />
      )}
      <div className={CARD_ACTIONS}>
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
    </section>
  );
}

function FeatureDetails({
  pin: feature,
  region,
  owner,
}: {
  readonly pin: Feature;
  readonly region: RegionId;
  // The card's title, which tells its quest links from the journal's rows.
  readonly owner: string;
}): ReactNode {
  const { t, i18n } = useTranslation();
  const strings = successOf(useDataAtom(stringsAtom(DEFAULT_LOCALE)));
  const legend = successOf(useDataAtom(legendAtom));
  const quests = successOf(useDataAtom(questsAtom(region)));
  const description = featureDescription(feature, strings, legend);
  const started = (quests === undefined ? [] : questsStartedAt(quests.quests, feature.id)).flatMap(
    (quest) => {
      const title = textOf(strings, quest.titleStringId);
      if (title === undefined || quests === undefined) return [];
      return [{ quest, title, level: questLevelText(quest, quests, strings, i18n.language) }];
    },
  );
  if (description === undefined && started.length === 0) return null;
  // The description sits 4 px under the delimiter (docs/ui.md §6.8).
  return (
    <div data-details className="mt-3.25 flex flex-col items-center gap-2 px-3.5 text-center">
      {description === undefined ? null : (
        <p className="whitespace-pre-line text-w3-body w3-type-body">
          {plainGameText(description)}
        </p>
      )}
      {started.length === 0 ? null : (
        <ul aria-label={t("feature.quests")} className="flex flex-col items-center gap-1">
          {started.map(({ quest, title, level }) => (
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
      )}
    </div>
  );
}
