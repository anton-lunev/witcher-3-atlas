import { Schema } from "effect";
import type { ReactNode } from "react";
import { useTranslation } from "react-i18next";
import {
  DEFAULT_LOCALE,
  merchantsAtom,
  stringsAtom,
  successOf,
  useDataAtom,
} from "../data/atlas-data.ts";
import { merchantKindName } from "../data/catalog.ts";
import { plainGameText, textOf } from "../data/names.ts";
import { type FeatureId, type MerchantId, RegionId, type StringId } from "../data/schema.ts";
import { gwentAtom } from "./gwent-data.ts";
import { merchantsAt, playerOfFeature, playerOfMerchant } from "./pairing.ts";

const LABEL = "text-w3-title w3-type-counter";
const VALUE = "text-w3-body w3-type-body";

type Props =
  | { readonly feature: FeatureId; readonly merchant?: undefined }
  | { readonly merchant: MerchantId; readonly feature?: undefined };

// What a Gwent player adds to its own pin's card or to the card of the merchant it trades as: the
// decks' factions, what a win gives, the Gwent cards the merchant sells and the quest.
export function GwentPlayerSection(props: Props): ReactNode {
  const { t, i18n } = useTranslation();
  const id = props.feature ?? props.merchant;
  const region = Schema.decodeSync(RegionId)(id.slice(0, id.indexOf("/")));
  const gwent = successOf(useDataAtom(gwentAtom));
  const strings = successOf(useDataAtom(stringsAtom(DEFAULT_LOCALE)));
  const merchantsFile = successOf(useDataAtom(merchantsAtom(region)));
  const player =
    props.feature === undefined
      ? playerOfMerchant(gwent, props.merchant)
      : playerOfFeature(gwent, props.feature);
  if (gwent === undefined || player === undefined) return null;

  const trades =
    props.feature === undefined ? [props.merchant] : merchantsAt(player, props.feature);
  const list = new Intl.ListFormat(i18n.language, { type: "conjunction" });
  const textsOf = (ids: ReadonlyArray<StringId | undefined>): ReadonlyArray<string> => [
    ...new Set(ids.flatMap((each) => textOf(strings, each) ?? [])),
  ];
  const cardNames = (ids: ReadonlyArray<StringId | undefined>) => textsOf(ids).map(plainGameText);
  const factions = textsOf(
    player.games.map((game) => {
      const faction = gwent.decks.find((deck) => deck.id === game.deck)?.faction;
      return gwent.factions.find((each) => each.faction === faction)?.nameStringId;
    }),
  );
  const won = cardNames(
    player.games.flatMap((game) =>
      game.rewards.map((card) => gwent.cards.find((each) => each.id === card)?.nameStringId),
    ),
  );
  const sold = cardNames(
    gwent.cards
      .filter((card) =>
        card.sources.some(
          (source) =>
            source._tag === "Stock" && source.merchants.some((each) => trades.includes(each)),
        ),
      )
      .map((card) => card.nameStringId),
  );
  const random = player.games.some((game) => game.randomReward);
  const likely = player.games.some((game) => game.opponentInferred === true);
  const questIds = [...new Set(player.games.flatMap((game) => game.quest ?? []))];
  const questTitles = questIds.map((quest) => {
    const title = textOf(strings, gwent.quests?.find((each) => each.id === quest)?.titleStringId);
    return title === undefined ? t("gwent.unnamedQuest") : plainGameText(title);
  });
  const kinds =
    props.feature === undefined
      ? []
      : [
          ...new Set(
            trades.flatMap((each) => {
              const merchant = merchantsFile?.merchants.find((one) => one.id === each);
              return merchant === undefined
                ? []
                : [merchantKindName(merchant.pinType, merchantsFile, strings)];
            }),
          ),
        ];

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
        {sold.length === 0 ? null : (
          <div className="flex flex-col items-center">
            <dt className={LABEL}>{t("gwent.sold")}</dt>
            <dd className={VALUE}>{list.format(sold)}</dd>
          </div>
        )}
        {questTitles.length === 0 ? null : (
          <div className="flex flex-col items-center">
            <dt className={LABEL}>{t("gwent.quest")}</dt>
            <dd className={VALUE}>{list.format(questTitles)}</dd>
          </div>
        )}
      </dl>
      {likely ? <p className={VALUE}>{t("gwent.likely")}</p> : null}
      {kinds.length === 0 ? null : (
        <p className={VALUE}>{t("gwent.alsoMerchant", { kind: list.format(kinds) })}</p>
      )}
    </section>
  );
}
