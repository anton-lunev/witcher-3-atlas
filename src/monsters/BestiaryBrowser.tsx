import { useAtom, useAtomValue } from "@effect/atom-react";
import { Button } from "@ui-sdk/react/button";
import { Input } from "@ui-sdk/react/input";
import { NumberInput, NumberInputControl, NumberInputGroup } from "@ui-sdk/react/number-input";
import { useState, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { lootAtom, successOf, useOptionalDataAtom } from "../data/atlas-data.ts";
import { lootIndex } from "../data/loot-contents.ts";
import { namedItemText, plainGameText, regionName, textOf } from "../data/names.ts";
import type { AtlasEntry, BestiaryId, BestiaryWeakness, StringsFile } from "../data/schema.ts";
import { formatNumber } from "../i18n/numbers.ts";
import { ROW_BUTTON } from "../items/browse-row.tsx";
import { knownBestiaryAtom } from "../saves/save-view.ts";
import { fold } from "../search/normalize.ts";
import { bestiaryBrowseAtom, type BestiaryFilters } from "../state/preferences.ts";
import { BROWSE_FIELD, BrowseChoice } from "../ui/BrowseChoice.tsx";
import { GameCheckbox } from "../ui/GameCheckbox.tsx";
import { LEGEND_CHECK_LABEL, LEGEND_CHECK_ROW } from "../ui/GroupPinsSetting.tsx";
import {
  distinctMonsterNames,
  entryLevel,
  entryName,
  familyName,
  familyOf,
  levelLabel,
  type BestiaryIndex,
} from "./model.ts";
import { MonsterIcon } from "./MonsterIcon.tsx";
import { useNamedItems } from "./useNamedItems.ts";

const ANY = "all";
const FIELD_INPUT =
  "h-10 w-full min-w-0 cursor-text px-2.25 text-xl text-w3-input placeholder:text-w3-input/60 hover:text-w3-bright";

const weaknessKey = (weakness: BestiaryWeakness): string =>
  weakness._tag === "Sign" ? `sign:${weakness.sign}` : `item:${weakness.item}`;

const SIGN_LABEL = {
  Aard: "monster.sign.Aard",
  Axii: "monster.sign.Axii",
  Igni: "monster.sign.Igni",
  Quen: "monster.sign.Quen",
  Yrden: "monster.sign.Yrden",
} as const;

export function BestiaryBrowser(props: {
  readonly shown: boolean;
  readonly index: BestiaryIndex | undefined;
  readonly failed: boolean;
  readonly strings: StringsFile | undefined;
  readonly regions: AtlasEntry["regions"];
  readonly onChoose: (entry: BestiaryId) => void;
}): ReactNode {
  const { t, i18n } = useTranslation();
  const known = useAtomValue(knownBestiaryAtom);
  const [filters, setFilters] = useAtom(bestiaryBrowseAtom);
  const { query, family, weakness, region, from, to, knownOnly } = filters;
  const set =
    <K extends keyof BestiaryFilters>(key: K) =>
    (value: BestiaryFilters[K]) =>
      setFilters((now) => ({ ...now, [key]: value }));
  const setQuery = set("query");
  const setFamily = set("family");
  const setWeakness = set("weakness");
  const setRegion = set("region");
  const setFrom = set("from");
  const setTo = set("to");
  const setKnownOnly = set("knownOnly");
  const { index, strings } = props;
  return (
    <section
      aria-label={t("monster.browse.library")}
      className="grid min-w-0 gap-2 p-1 text-w3-body"
    >
      {index === undefined ? (
        <p role="status">
          {props.failed ? t("monster.browse.failed") : t("monster.browse.loading")}
        </p>
      ) : (
        <>
          <div className="grid min-w-0 gap-1.5">
            <div className={BROWSE_FIELD}>
              <Input
                type="search"
                aria-label={t("monster.browse.nameFilter")}
                placeholder={t("monster.browse.nameFilter")}
                value={query}
                onValueChange={setQuery}
                className={FIELD_INPUT}
              />
            </div>
            <div className="grid min-w-0 grid-cols-2 gap-1.5">
              <BrowseChoice
                label={t("monster.browse.family")}
                value={family}
                onChange={setFamily}
                options={[
                  { value: ANY, label: t("monster.browse.allFamilies") },
                  ...index.file.families.map((each) => ({
                    value: each.id,
                    label: familyName(each, strings) ?? t("monster.browse.otherFamily"),
                  })),
                ]}
              />
              <WeaknessChoice
                shown={props.shown}
                index={index}
                strings={strings}
                value={weakness}
                onChange={setWeakness}
              />
            </div>
            <BrowseChoice
              label={t("monster.browse.region")}
              value={region}
              onChange={setRegion}
              options={[
                { value: ANY, label: t("monster.browse.allRegions") },
                ...props.regions.map((each) => ({
                  value: each.id,
                  label: regionName(each, strings),
                })),
              ]}
            />
            <div className="grid min-w-0 grid-cols-2 gap-1.5">
              <LevelBound
                label={t("monster.browse.levelFrom")}
                placeholder={t("items.browse.levelFrom")}
                value={from}
                onChange={setFrom}
              />
              <LevelBound
                label={t("monster.browse.levelTo")}
                placeholder={t("items.browse.levelTo")}
                value={to}
                onChange={setTo}
              />
            </div>
            <label className={`${LEGEND_CHECK_ROW} has-aria-disabled:text-w3-sub`}>
              <GameCheckbox
                label={t("monster.browse.known")}
                disabled={known === undefined}
                checked={known !== undefined && knownOnly}
                description={known === undefined ? t("monster.browse.knownUnavailable") : undefined}
                onChange={setKnownOnly}
              />
              <span className={LEGEND_CHECK_LABEL}>{t("monster.browse.known")}</span>
            </label>
          </div>
          <BestiaryRows
            index={index}
            strings={strings}
            onChoose={props.onChoose}
            query={fold(query.trim())}
            family={family}
            weakness={weakness}
            region={region}
            from={from}
            to={to}
            known={knownOnly ? known : undefined}
            language={i18n.language}
          />
        </>
      )}
    </section>
  );
}

function LevelBound(props: {
  readonly label: string;
  readonly placeholder: string;
  readonly value: number | null;
  readonly onChange: (value: number | null) => void;
}): ReactNode {
  return (
    <NumberInput
      value={props.value}
      min={0}
      className="min-w-0"
      onValueChange={(value) => props.onChange(value === null ? null : Math.round(value))}
    >
      <NumberInputGroup className={BROWSE_FIELD}>
        <NumberInputControl
          aria-label={props.label}
          placeholder={props.placeholder}
          className={FIELD_INPUT}
        />
      </NumberInputGroup>
    </NumberInput>
  );
}

function WeaknessChoice(props: {
  readonly shown: boolean;
  readonly index: BestiaryIndex;
  readonly strings: StringsFile | undefined;
  readonly value: string;
  readonly onChange: (value: string) => void;
}): ReactNode {
  const { t, i18n } = useTranslation();
  const [wanted, setWanted] = useState(props.shown);
  if (props.shown && !wanted) setWanted(true);
  const loot = useOptionalDataAtom(wanted, lootAtom);
  const all = new Map(
    props.index.file.entries.flatMap(({ weaknesses }) =>
      weaknesses.map((each) => [weaknessKey(each), each] as const),
    ),
  );
  const ids = [...all.values()].flatMap((each) => (each._tag === "Item" ? [each.item] : []));
  const { items, strings } = useNamedItems(
    ids,
    lootIndex(successOf(loot)).items,
    props.strings,
    wanted,
  );
  const options = [...all].map(([value, each]) => {
    const sign = each._tag === "Sign" ? textOf(props.strings, each.labelStringId) : undefined;
    return {
      value,
      label:
        each._tag === "Sign"
          ? sign === undefined
            ? t(SIGN_LABEL[each.sign])
            : plainGameText(sign)
          : (namedItemText(strings, items.get(each.item)?.nameStringId) ??
            t("monster.browse.unnamedWeakness")),
    };
  });
  const names = distinctMonsterNames(
    options.map(({ label }) => label),
    (name, number) => t("monster.numbered", { name, number: formatNumber(number, i18n.language) }),
  );
  const order = new Intl.Collator(i18n.language);
  return (
    <BrowseChoice
      label={t("monster.browse.weakness")}
      value={props.value}
      onChange={props.onChange}
      options={[
        { value: ANY, label: t("monster.browse.anyWeakness") },
        ...options
          .map(({ value, label }, at) => ({ value, label: names[at] ?? label }))
          .toSorted((a, b) => order.compare(a.label, b.label)),
      ]}
    />
  );
}

function BestiaryRows(props: {
  readonly index: BestiaryIndex;
  readonly strings: StringsFile | undefined;
  readonly query: string;
  readonly family: string;
  readonly weakness: string;
  readonly region: string;
  readonly from: number | null;
  readonly to: number | null;
  readonly known: ReadonlySet<BestiaryId> | undefined;
  readonly language: string;
  readonly onChoose: (entry: BestiaryId) => void;
}): ReactNode {
  const { t } = useTranslation();
  const { index, strings, from, to, known, language } = props;
  const unnamed = t("monster.browse.unnamed");
  const entries = index.file.entries.map((entry) => ({
    entry,
    name: entryName(entry, strings, unnamed),
    family: familyOf(index, entry),
  }));
  const names = distinctMonsterNames(
    entries.map(({ name }) => name),
    (name, number) => t("monster.numbered", { name, number: formatNumber(number, language) }),
  );
  const rows = entries.flatMap(({ entry, name, family }, at) => {
    const levels = entry.levels;
    if (
      !fold(name).includes(props.query) ||
      (props.family !== ANY && props.family !== family?.id) ||
      (props.weakness !== ANY &&
        !entry.weaknesses.some((each) => weaknessKey(each) === props.weakness)) ||
      (props.region !== ANY &&
        !entry.regions.some((each) => each.region === props.region && each.spawns > 0)) ||
      (from !== null && (levels === undefined || levels.max < from)) ||
      (to !== null && (levels === undefined || levels.min > to)) ||
      (from !== null && to !== null && from > to) ||
      (known !== undefined && !known.has(entry.id))
    )
      return [];
    return [{ entry, name: names[at] ?? name, family }];
  });
  return (
    <>
      <p role="status" className="px-1 text-w3-sub">
        {rows.length === 0
          ? t("monster.browse.empty")
          : t("monster.browse.count", {
              count: rows.length,
              formatted: formatNumber(rows.length, language),
            })}
      </p>
      {[...index.file.families, undefined].map((family) => {
        const group = rows.filter((row) => row.family === family);
        if (group.length === 0) return null;
        const label = family === undefined ? undefined : familyName(family, strings);
        return (
          <div key={family?.id ?? ANY} className="grid min-w-0 gap-1">
            <h3 className="px-1 text-w3-title w3-type-counter">
              {label ?? t("monster.browse.otherFamily")}
            </h3>
            <div className="grid min-w-0">
              {group.map(({ entry, name }) => {
                const level = entryLevel(entry);
                return (
                  <Button
                    key={entry.id}
                    aria-label={t("monster.browse.choose", { name })}
                    className={ROW_BUTTON}
                    onClick={() => props.onChoose(entry.id)}
                  >
                    <MonsterIcon file={entry.icon} />
                    <span className="grid min-w-0">
                      <span className="text-w3-title w3-type-row">{name}</span>
                      <span className="text-w3-sub w3-type-counter">
                        {level === undefined
                          ? t("monster.browse.levelUnknown")
                          : t("monster.level", { level: levelLabel(level, t, language) })}
                      </span>
                    </span>
                  </Button>
                );
              })}
            </div>
          </div>
        );
      })}
    </>
  );
}
