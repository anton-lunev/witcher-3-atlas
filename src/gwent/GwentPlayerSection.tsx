import { Schema } from "effect";
import type { ReactNode } from "react";
import { Button } from "@ui-sdk/react/button";
import { Trans, useTranslation } from "react-i18next";
import { formatList } from "../i18n/numbers.ts";
import {
  DEFAULT_LOCALE,
  merchantsAtom,
  stringsAtom,
  successOf,
  useDataAtom,
} from "../data/atlas-data.ts";
import { featureId, merchantKindName } from "../data/catalog.ts";
import { plainGameText, textOf } from "../data/names.ts";
import {
  type FeatureId,
  type GwentCard,
  type MerchantId,
  RegionId,
  type StringId,
} from "../data/schema.ts";
import { QuestLink } from "../quests/QuestLink.tsx";
import { GwentCardView } from "./GwentCardView.tsx";
import { gwentAtom } from "./gwent-data.ts";
import { merchantsAt, playerOfFeature, playerOfMerchant } from "./pairing.ts";

const LABEL = "text-w3-sub";

type Props =
  | {
      readonly feature: FeatureId;
      readonly merchant?: undefined;
      // Selects the merchant the player also trades as.
      readonly onSelectPlace?: ((id: FeatureId) => void) | undefined;
    }
  | {
      readonly merchant: MerchantId;
      readonly feature?: undefined;
      readonly onSelectPlace?: undefined;
    };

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
  const textsOf = (ids: ReadonlyArray<StringId | undefined>): ReadonlyArray<string> => [
    ...new Set(ids.flatMap((each) => textOf(strings, each) ?? [])),
  ];
  const factions = textsOf(
    player.games.map((game) => {
      const faction = gwent.decks.find((deck) => deck.id === game.deck)?.faction;
      return gwent.factions.find((each) => each.faction === faction)?.nameStringId;
    }),
  );
  const won = [...new Set(player.games.flatMap((game) => game.rewards))].flatMap(
    (id) => gwent.cards.find((each) => each.id === id) ?? [],
  );
  const sold = gwent.cards.filter((card) =>
    card.sources.some(
      (source) => source._tag === "Stock" && source.merchants.some((each) => trades.includes(each)),
    ),
  );
  const cards = (list: ReadonlyArray<GwentCard>, section: string) =>
    list.map((card) => (
      <GwentCardView key={card.id} card={card} gwent={gwent} strings={strings} section={section} />
    ));
  const random = player.games.some((game) => game.randomReward);
  const likely = player.games.some((game) => game.opponentInferred === true);
  const questIds = [...new Set(player.games.flatMap((game) => game.quest ?? []))];

  const kinds =
    props.feature === undefined
      ? []
      : trades.flatMap((each) => {
          const merchant = merchantsFile?.merchants.find((one) => one.id === each);
          return merchant === undefined
            ? []
            : [{ id: each, kind: merchantKindName(merchant.pinType, merchantsFile, strings) }];
        });

  // Left-aligned in the card's column, the reward's picture first (docs/ui.md §6.8).
  return (
    <section
      data-details
      aria-label={t("gwent.section")}
      className="mt-3.25 grid gap-2 px-3.5 text-w3-body w3-type-counter"
    >
      {won.length === 0 && !random ? null : (
        <div className="grid gap-1">
          <h4 className={LABEL}>{t("gwent.won")}</h4>
          {cards(won, t("gwent.won"))}
          {random ? <p>{t("gwent.randomCard")}</p> : null}
        </div>
      )}
      <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-1">
        {factions.length === 0 ? null : (
          <>
            <dt className={LABEL}>{t("gwent.deck")}</dt>
            <dd>{formatList(factions, i18n.language)}</dd>
          </>
        )}
        {questIds.length === 0 ? null : (
          <>
            <dt className={LABEL}>{t("gwent.quest")}</dt>
            <dd className="grid justify-items-start">
              {questIds.map((quest) => (
                <QuestLink
                  bare
                  key={quest}
                  quest={quest}
                  owner={plainGameText(textOf(strings, player.nameStringId) ?? t("gwent.section"))}
                  title={textOf(
                    strings,
                    gwent.quests?.find((each) => each.id === quest)?.titleStringId,
                  )}
                />
              ))}
            </dd>
          </>
        )}
      </dl>
      {sold.length === 0 ? null : (
        <div className="grid gap-1">
          <h4 className={LABEL}>{t("gwent.sold")}</h4>
          {cards(sold, t("gwent.sold"))}
        </div>
      )}
      {likely ? <p>{t("gwent.likely")}</p> : null}
      {kinds.map(({ id, kind }) => {
        const select = props.onSelectPlace;
        return (
          <p key={id}>
            <Trans
              i18nKey="gwent.alsoMerchant"
              values={{ kind }}
              components={{
                merchant:
                  select === undefined ? (
                    <span />
                  ) : (
                    <Button
                      onClick={() => select(featureId(id))}
                      className="text-start text-w3-quest underline underline-offset-2 hover:text-w3-bright"
                    />
                  ),
              }}
            />
          </p>
        );
      })}
    </section>
  );
}
