import { useAtom, useAtomValue } from "@effect/atom-react";
import { useRef, useState, type MouseEventHandler, type ReactNode, type Ref } from "react";
import { useTranslation } from "react-i18next";
import { QuestLink } from "../quests/QuestLink.tsx";
import { Button } from "../components/ui/button.tsx";
import {
  activeLocaleAtom,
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
import { cardExpandedAtom } from "../state/preferences.ts";
import { CARD_COMPACT_PERCENT, cardPanel } from "./classes.ts";
import { ActionRow } from "./ActionRow.tsx";
import { CardHeader } from "./CardHeader.tsx";
import { FoundHeaderCheck, FoundToggle, useFooterToggle } from "./FoundToggle.tsx";
import { GuideLinks, useGuideSites } from "./GuideLinks.tsx";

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
  readonly onCopyLink?: ((opener: HTMLElement) => void) | undefined;
  readonly onClose: () => void;
  // The floating desktop card opens compact, offers Expand and keeps room under its frame; a card in
  // a panel fills the panel's height.
  readonly floating?: boolean;
  readonly ref?: Ref<HTMLElement>;
}): ReactNode {
  const { t } = useTranslation();
  const [expanded, setExpanded] = useAtom(cardExpandedAtom);
  const [tall, setTall] = useState(false);
  const titleProbe = useRef<HTMLDivElement>(null);
  const compact = props.floating === true && !expanded;
  const expandable = props.floating === true && tall;
  const guideSites = useGuideSites(props.guideTitle);
  // Below 64 rem Go inside, the found toggle and one guide share one row (docs/ui.md §6.8, Actions).
  const footerToggle = useFooterToggle(props.progressKey);
  const compactActions =
    props.floating !== true &&
    props.onGoInside !== undefined &&
    footerToggle &&
    guideSites.length === 1;
  const hasActions = props.onGoInside !== undefined || footerToggle || guideSites.length > 0;
  function watchHeight(content: HTMLElement | null) {
    if (props.floating !== true) return;
    const card = content?.closest("section");
    const body = content?.parentElement;
    const probe = titleProbe.current;
    const header = probe?.parentElement;
    if (content == null || card == null || body == null || probe == null || header == null) return;
    const measure = () => {
      // Expand can wrap the title and keep itself visible. Measure the header without it.
      const extraTitleHeight = header.offsetHeight - probe.offsetHeight;
      setTall(
        card.offsetHeight - body.clientHeight + content.offsetHeight - extraTitleHeight >
          (innerHeight * CARD_COMPACT_PERCENT) / 100,
      );
    };
    const observer = new ResizeObserver(measure);
    observer.observe(content);
    observer.observe(body);
    observer.observe(card);
    observer.observe(probe);
    addEventListener("resize", measure);
    measure();
    return () => {
      observer.disconnect();
      removeEventListener("resize", measure);
    };
  }
  return (
    <section
      ref={ref}
      aria-label={t("feature.card")}
      aria-description={
        props.levelNote === undefined ? props.level : `${props.level ?? ""} ${props.levelNote}`
      }
      data-item-frame=""
      style={compact ? { maxHeight: `${CARD_COMPACT_PERCENT}dvh` } : undefined}
      // The floating card keeps its 16 px under the frame, as the tooltip does (docs/ui.md §6.8).
      className={`${cardPanel(props.floating === false)} flex max-h-full min-h-0 flex-col ${props.floating === true ? "mb-4" : ""}`}
    >
      {/* The header sits above the scrolling body, so nothing scrolls behind the title and a group
          heading sticks flush under it (docs/ui.md §6.8). */}
      <CardHeader
        title={props.title}
        {...(props.onCopyLink === undefined
          ? {}
          : { copy: { name: t("share.place"), onCopy: props.onCopyLink } })}
        {...(expandable
          ? {
              expand: {
                label: expanded ? t("feature.collapse") : t("feature.expand"),
                expanded,
                onToggle: () => setExpanded(!expanded),
              },
            }
          : {})}
        close={{ label: t("feature.close"), onClose: props.onClose }}
        {...(props.progressKey === undefined
          ? {}
          : {
              check: (
                <FoundHeaderCheck
                  progressKey={props.progressKey}
                  label={t("progress.markFeature", { name: props.title })}
                  name={props.title}
                  keyShortcut={props.progressShortcut}
                />
              ),
            })}
        {...(props.floating === true ? { probeRef: titleProbe } : {})}
      />
      {/* Only the body scrolls, so the title stays in view and a group heading sticks under it. The
          padding takes the last text line's one pixel of overflow, which showed a track. */}
      <div className="min-h-0 flex-1 overflow-x-hidden overflow-y-auto overscroll-y-contain pb-0.5 w3-scroll">
        <div ref={watchHeight}>
          {props.level === undefined ? null : (
            <p className="mt-1 px-3.5 text-center text-w3-title w3-type-counter">{props.level}</p>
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
        </div>
      </div>
      {/* Outside the body, so these stay in view in both heights. */}
      {hasActions ? (
        <ActionRow placement="card" density={compactActions ? "compact" : "default"}>
          {props.onGoInside === undefined ? null : (
            <Button onClick={props.onGoInside}>{t("feature.goInside")}</Button>
          )}
          {props.progressKey === undefined || !footerToggle ? null : (
            <FoundToggle
              progressKey={props.progressKey}
              {...(compactActions ? { text: t("progress.found") } : {})}
              label={t("progress.markFeature", { name: props.title })}
              name={props.title}
              keyShortcut={props.progressShortcut}
            />
          )}
          {props.guideTitle === undefined ? null : <GuideLinks title={props.guideTitle} />}
        </ActionRow>
      ) : null}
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
  const strings = successOf(useDataAtom(stringsAtom(useAtomValue(activeLocaleAtom))));
  const legend = successOf(useDataAtom(legendAtom));
  const quests = successOf(useDataAtom(questsAtom(region)));
  const description = featureDescription(feature, strings, legend, entrance === undefined);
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
  return (
    <div data-details className="mt-1 flex flex-col items-center gap-2 px-3.5 text-center">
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
