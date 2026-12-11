import type { ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { Button } from "../components/ui/button.tsx";
import { textOf } from "../data/names.ts";
import type { GwentCard, GwentFile, QuestId, RegionId, StringsFile } from "../data/schema.ts";
import { formatNumber } from "../i18n/numbers.ts";
import { OpenQuest } from "../quests/open-quest.ts";
import { QuestLink } from "../quests/QuestLink.tsx";
import { TEXT_BUTTON } from "../ui/classes.ts";
import { otherRegions, isRandomCard, type CardPlaces } from "./checklist.ts";
import { GwentCardView } from "./GwentCardView.tsx";
import { OwnedCheck } from "./OwnedCheck.tsx";

const SUB = "text-w3-sub";

// The chosen card: its places here and a jump to each other region that has some, as search
// offers; its quest rewards open the journal (docs/ui.md §6.21).
export function ChosenCard(props: {
  readonly card: GwentCard;
  readonly label: string;
  readonly gwent: GwentFile;
  readonly strings: StringsFile | undefined;
  readonly places: CardPlaces | undefined;
  readonly region: RegionId;
  readonly regions: ReadonlyArray<RegionId>;
  readonly regionName: (region: RegionId) => string;
  readonly onClear: () => void;
  readonly onShowHere: () => void;
  readonly onJump: (region: RegionId) => void;
  readonly onQuest: (quest: QuestId, region: RegionId) => void;
}): ReactNode {
  const { t, i18n } = useTranslation();
  const { card, places } = props;
  const here = places?.places.filter((place) => place.region === props.region).length ?? 0;
  const others = otherRegions(places?.places ?? [], props.region, props.regions);
  const placed = places?.quests ?? [];
  // A card-game quest with no region has no row in the search index; its title stays plain text.
  const quests = [
    ...new Set(
      card.sources.flatMap((source) =>
        source._tag === "Quest" && source.quest !== undefined ? [source.quest] : [],
      ),
    ),
  ];
  const questTitle = (quest: QuestId) =>
    props.gwent.quests?.find((each) => each.id === quest)?.titleStringId ??
    placed.find((each) => each.id === quest)?.titleStringId;
  const random = isRandomCard(card);
  const nothing = card.sources.length === 0 && !random;
  const questRegion = (quest: QuestId) => placed.find((each) => each.id === quest)?.regionId;
  return (
    <section
      aria-label={t("gwent.checklist.chosen")}
      className="grid gap-2 border-b border-w3-frame pb-2.5 text-w3-body w3-type-counter"
    >
      <GwentCardView
        card={card}
        gwent={props.gwent}
        strings={props.strings}
        section={t("gwent.checklist.chosen")}
      />
      <div className="flex flex-wrap items-center gap-2.5">
        <label className="flex min-h-9 cursor-pointer items-center gap-1.5 text-w3-muted hover:text-w3-bright">
          <OwnedCheck
            card={card.id}
            label={t("gwent.checklist.ownedChosen", { name: props.label })}
          />
          {t("gwent.checklist.ownedText")}
        </label>
        <Button className={TEXT_BUTTON} onClick={props.onClear}>
          {t("gwent.checklist.clear")}
        </Button>
      </div>
      {places === undefined ? (
        <p className={SUB}>{t("gwent.checklist.loading")}</p>
      ) : nothing ? (
        <p>{t("gwent.checklist.noSource")}</p>
      ) : (
        <>
          <div className="flex flex-wrap items-center gap-2.5">
            <p>
              {here === 0
                ? t("gwent.checklist.hereNone")
                : t("gwent.checklist.here", {
                    count: here,
                    formatted: formatNumber(here, i18n.language),
                  })}
            </p>
            {here === 0 ? null : (
              <Button className={TEXT_BUTTON} onClick={props.onShowHere}>
                {t("gwent.checklist.showHere")}
              </Button>
            )}
          </div>
          {others.length === 0 ? null : (
            <div className="grid gap-1">
              <h4 className={SUB}>{t("gwent.checklist.otherRegions")}</h4>
              <div className="flex flex-wrap gap-1">
                {others.map(({ region, count }) => (
                  <Button key={region} className={TEXT_BUTTON} onClick={() => props.onJump(region)}>
                    {t("gwent.checklist.showIn", {
                      region: props.regionName(region),
                      count,
                      formatted: formatNumber(count, i18n.language),
                    })}
                  </Button>
                ))}
              </div>
            </div>
          )}
          {quests.length === 0 ? null : (
            <OpenQuest
              value={(quest) => {
                const region = questRegion(quest);
                return region === undefined ? undefined : () => props.onQuest(quest, region);
              }}
            >
              <div className="grid gap-1">
                <h4 className={SUB}>{t("gwent.checklist.questRewards")}</h4>
                {quests.map((quest) => (
                  <QuestLink
                    bare
                    key={quest}
                    quest={quest}
                    owner={props.label}
                    title={textOf(props.strings, questTitle(quest))}
                  />
                ))}
              </div>
            </OpenQuest>
          )}
          {random ? <p>{t("gwent.checklist.random")}</p> : null}
        </>
      )}
    </section>
  );
}
