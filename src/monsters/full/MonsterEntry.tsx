import { useAtomValue } from "@effect/atom-react";
import { Button } from "../../components/ui/button.tsx";
import { useLayoutEffect, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { lootAtom, successOf, useDataAtom } from "../../data/atlas-data.ts";
import { lootIndex } from "../../data/loot-contents.ts";
import { regionName } from "../../data/names.ts";
import type { AtlasEntry, BestiaryEntry, StringsFile } from "../../data/schema.ts";
import { formatNumber } from "../../i18n/numbers.ts";
import { saveBestiaryAtom } from "../../saves/save-view.ts";
import { PANEL_STACK } from "../../ui/classes.ts";
import { ItemTipsProvider } from "../../ui/ItemList.tsx";
import { Paragraphs } from "../BestiaryText.tsx";
import { Contracts } from "../Contracts.tsx";
import {
  dropsOf,
  entryLevel,
  entryName,
  familyOf,
  familyName,
  levelLabel,
  type BestiaryIndex,
} from "../model.ts";
import { MonsterPicture } from "../MonsterPicture.tsx";
import { Resistances } from "../Resistances.tsx";
import { places, traitList, useTraitNames } from "../traits.ts";
import { useNamedItems } from "../useNamedItems.ts";
import { Weaknesses } from "../Weaknesses.tsx";
import { MonsterLoot } from "./MonsterLoot.tsx";
import { MonsterTraits } from "./MonsterTraits.tsx";

export function MonsterEntry(props: {
  readonly entry: BestiaryEntry;
  readonly index: BestiaryIndex;
  readonly strings: StringsFile | undefined;
  readonly regions: AtlasEntry["regions"];
  readonly onMap: () => void;
  readonly titled?: boolean;
  readonly onShown?: (() => void) | undefined;
}): ReactNode {
  const { t, i18n } = useTranslation();
  const { entry, index, strings, onShown } = props;
  useLayoutEffect(() => {
    onShown?.();
  }, [onShown]);
  const save = useAtomValue(saveBestiaryAtom);
  const loot = successOf(useDataAtom(lootAtom));
  const { items, tables } = lootIndex(loot);
  const { guaranteed, possible, pools } = dropsOf(entry.drops, tables, entry.uncertainDrops);
  const drops = [...guaranteed, ...pools.flatMap((pool) => pool.entries), ...possible];
  const catalog = useNamedItems(
    [
      ...(entry.oils ?? []),
      ...(entry.carries ?? []),
      ...drops.map(({ item }) => item),
      ...entry.weaknesses.flatMap((w) => (w._tag === "Item" ? [w.item] : [])),
    ],
    items,
    strings,
  );
  const Heading = props.titled ? "h2" : "h3";
  const name = entryName(entry, strings, t("monster.browse.unnamed"));
  const owner = t("monster.entryOf", { name });
  const family = familyOf(index, entry);
  const kind = family === undefined ? undefined : familyName(family, strings);
  const level = entryLevel(entry);
  const count = places(entry);
  const counts = new Map(entry.regions.map((site) => [site.region, site.spawns]));
  const number = (value: number) => formatNumber(value, i18n.language);
  const names = useTraitNames(strings);
  const immunities = (entry.immunities ?? []).map(names.effect);
  return (
    <ItemTipsProvider catalog={catalog} linkNames>
      <article
        aria-label={owner}
        className={`${PANEL_STACK} items-start wrap-anywhere text-w3-body w3-type-counter lg:grid-cols-[minmax(0,2fr)_minmax(0,3fr)]`}
      >
        <div className={`${PANEL_STACK} empty:hidden`}>
          {entry.picture === undefined ? null : (
            <MonsterPicture
              src={`${import.meta.env.BASE_URL}${entry.picture}`}
              name={owner}
              title={name}
            />
          )}
          {props.titled && kind === undefined && level === undefined ? null : (
            <div className="grid gap-w3-heading">
              {props.titled ? null : <h2 className="text-w3-title w3-type-title">{name}</h2>}
              {kind === undefined ? null : <p className="text-w3-title w3-type-row">{kind}</p>}
              {level === undefined ? null : (
                <p>{t("monster.full.level", { level: levelLabel(level, t, i18n.language) })}</p>
              )}
            </div>
          )}
          <MonsterTraits
            Heading={Heading}
            entry={entry}
            name={name}
            catalog={catalog}
            names={names}
          />
          {count === 0 ? null : (
            <section className="grid gap-w3-heading">
              <Heading className="text-w3-title w3-type-counter">{t("monster.full.where")}</Heading>
              <p>{t("monster.full.places", { count, number: number(count) })}</p>
              <ul>
                {props.regions.map((region) => {
                  const total = counts.get(region.id);
                  return !total ? null : (
                    <li
                      key={region.id}
                      className="flex justify-between gap-2 w3-list-inset py-1 odd:bg-w3-list-band"
                    >
                      <span>{regionName(region, strings)}</span>
                      <span className="shrink-0 text-w3-sub tabular-nums">
                        {t("monster.view.spawns", { count: total, formatted: number(total) })}
                      </span>
                    </li>
                  );
                })}
              </ul>
              <Button
                className="mt-w3-tools justify-self-start"
                aria-label={t("monster.full.mapOf", { name })}
                onClick={props.onMap}
              >
                {t("monster.full.map")}
              </Button>
            </section>
          )}
        </div>
        <div className={`${PANEL_STACK} empty:hidden`}>
          {entry.descriptions.length === 0 ? null : (
            <div className="grid gap-w3-block empty:hidden">
              <Paragraphs entry={entry} name={owner} unlocked={save?.unlocked} full />
            </div>
          )}
          <Weaknesses
            Heading={Heading}
            weaknesses={entry.weaknesses}
            name={owner}
            loot={loot}
            strings={strings}
          />
          <Resistances Heading={Heading} values={entry.resistances ?? []} names={names} />
          {immunities.length === 0 ? null : (
            <section className="grid gap-w3-heading">
              <Heading className="text-w3-title w3-type-counter">
                {t("monster.full.immune")}
              </Heading>
              <p>{traitList(immunities, i18n.language)}</p>
            </section>
          )}
          <MonsterLoot
            Heading={Heading}
            entry={entry}
            name={owner}
            loot={loot}
            catalog={catalog}
            drops={drops}
          />
          <Contracts Heading={Heading} entry={entry} index={index} strings={strings} name={owner} />
        </div>
      </article>
    </ItemTipsProvider>
  );
}
