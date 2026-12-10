import { Schema } from "effect";
import type { ReactNode } from "react";
import { useTranslation } from "react-i18next";
import {
  DEFAULT_LOCALE,
  questsAtom,
  stringsAtom,
  successOf,
  useDataAtom,
} from "../data/atlas-data.ts";
import { plainGameText, textOf } from "../data/names.ts";
import { type Feature, RegionId, type StringId } from "../data/schema.ts";
import { gwentAtom, playerOfFeature } from "./gwent-data.ts";

const LABEL = "text-w3-title w3-type-counter";
const VALUE = "text-w3-body w3-type-body";

// What a Gwent player's pin adds to the feature card: the decks' factions and what a win gives.
export function GwentPlayerSection({ feature }: { readonly feature: Feature }): ReactNode {
  const { t, i18n } = useTranslation();
  const gwent = successOf(useDataAtom(gwentAtom));
  const strings = successOf(useDataAtom(stringsAtom(DEFAULT_LOCALE)));
  const region = Schema.decodeSync(RegionId)(feature.id.slice(0, feature.id.indexOf("/")));
  const quests = successOf(useDataAtom(questsAtom(region)));
  const player = playerOfFeature(gwent, feature);
  if (gwent === undefined || player === undefined) return null;

  const list = new Intl.ListFormat(i18n.language, { type: "conjunction" });
  const textsOf = (ids: ReadonlyArray<StringId | undefined>): ReadonlyArray<string> => [
    ...new Set(ids.flatMap((id) => textOf(strings, id) ?? [])),
  ];
  const factions = textsOf(
    player.games.map((game) => {
      const faction = gwent.decks.find((deck) => deck.id === game.deck)?.faction;
      return gwent.factions.find((each) => each.faction === faction)?.nameStringId;
    }),
  );
  const won = textsOf(
    player.games.flatMap((game) =>
      game.rewards.map((card) => gwent.cards.find((each) => each.id === card)?.nameStringId),
    ),
  ).map(plainGameText);
  const random = player.games.some((game) => game.randomReward);
  const questTitles = textsOf(
    player.games.map(
      (game) => quests?.quests.find((quest) => quest.id === game.quest)?.titleStringId,
    ),
  );

  // Spaced like the card's description block, which it follows or replaces (docs/ui.md §6.8).
  return (
    <section
      data-details
      aria-label={t("gwent.section")}
      className="mt-3.25 flex flex-col items-center gap-2 px-3.5 text-center"
    >
      <dl className="flex flex-col items-center gap-1">
        {factions.length === 0 ? null : (
          <div className="flex flex-col items-center">
            <dt className={LABEL}>{t("gwent.deck")}</dt>
            <dd className={VALUE}>{list.format(factions)}</dd>
          </div>
        )}
        {won.length === 0 && !random ? null : (
          <div className="flex flex-col items-center">
            <dt className={LABEL}>{t("gwent.won")}</dt>
            {won.length === 0 ? null : <dd className={VALUE}>{list.format(won)}</dd>}
            {random ? <dd className={VALUE}>{t("gwent.randomCard")}</dd> : null}
          </div>
        )}
        {questTitles.length === 0 ? null : (
          <div className="flex flex-col items-center">
            <dt className={LABEL}>{t("gwent.quest")}</dt>
            <dd className={VALUE}>{list.format(questTitles)}</dd>
          </div>
        )}
      </dl>
    </section>
  );
}
