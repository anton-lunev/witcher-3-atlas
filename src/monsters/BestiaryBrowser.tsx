import { useAtom, useAtomValue } from "@effect/atom-react";
import { FilterInput } from "../ui/FilterInput.tsx";
import { NumberInput, NumberInputControl, NumberInputGroup } from "@ui-sdk/react/number-input";
import { useDeferredValue, useId, useState, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { lootAtom, successOf, useOptionalDataAtom } from "../data/atlas-data.ts";
import { lootIndex } from "../data/loot-contents.ts";
import { namedItemText, regionName } from "../data/names.ts";
import type { AtlasEntry, BestiaryId, BestiaryWeakness, StringsFile } from "../data/schema.ts";
import { formatNumber } from "../i18n/numbers.ts";
import { BestiaryRow, type OpenEntry } from "./BestiaryRow.tsx";
import { knownBestiaryAtom } from "../saves/save-view.ts";
import { fold } from "../search/normalize.ts";
import { bestiaryBrowseAtom, type BestiaryFilters } from "../state/preferences.ts";
import { BrowseChoice } from "../ui/BrowseChoice.tsx";
import { CutLine } from "../ui/CutLine.tsx";
import {
  GROUP_BAND,
  COUNT_LINE,
  FIELD_FRAME,
  FILTER_INPUT,
  PANEL_STACK,
  PANEL_TOOLS,
} from "../ui/classes.ts";
import { usePanelAction } from "../ui/usePanelAction.ts";
import { useLayout } from "../ui/layout.ts";
import { GameCheckbox } from "../ui/GameCheckbox.tsx";
import { LEGEND_CHECK_LABEL, LEGEND_CHECK_ROW } from "../ui/GroupPinsSetting.tsx";
import {
  distinctMonsterNames,
  entryName,
  familyName,
  familyOf,
  signName,
  type BestiaryIndex,
} from "./model.ts";
import { useNamedItems } from "./useNamedItems.ts";

const ANY = "all";

const weaknessKey = (weakness: BestiaryWeakness): string =>
  weakness._tag === "Sign" ? `sign:${weakness.sign}` : `item:${weakness.item}`;

export function BestiaryBrowser(props: {
  readonly shown: boolean;
  readonly index: BestiaryIndex | undefined;
  readonly failed: boolean;
  readonly strings: StringsFile | undefined;
  readonly regions: AtlasEntry["regions"];
  readonly onEntry: OpenEntry | undefined;
  readonly onChoose: (entry: BestiaryId) => void;
}): ReactNode {
  const { t, i18n } = useTranslation();
  const knownWhy = useId();
  const known = useAtomValue(knownBestiaryAtom);
  const [filters, setFilters] = useAtom(bestiaryBrowseAtom);
  const { query, family, weakness, region, from, to, knownOnly } = filters;
  const onChoose = usePanelAction(props.onChoose);
  const onEntry = usePanelAction((id: BestiaryId, opener: HTMLElement) =>
    props.onEntry?.(id, opener),
  );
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
    <section aria-label={t("monster.browse.library")} className={`${PANEL_STACK} text-w3-body`}>
      {index === undefined ? (
        <p role="status">
          {props.failed ? t("monster.browse.failed") : t("monster.browse.loading")}
        </p>
      ) : (
        <>
          <div className={PANEL_TOOLS}>
            <div className={FIELD_FRAME}>
              <FilterInput
                aria-label={t("monster.browse.nameFilter")}
                placeholder={t("monster.browse.nameFilter")}
                value={query}
                onValueChange={setQuery}
                className={FILTER_INPUT}
              />
            </div>
            <div className="grid min-w-0 grid-cols-2 gap-w3-tools">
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
            <div className="grid min-w-0 grid-cols-2 gap-w3-tools">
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
                describedBy={known === undefined ? knownWhy : undefined}
                onChange={setKnownOnly}
              />
              <span className={LEGEND_CHECK_LABEL}>{t("monster.browse.known")}</span>
            </label>
            {known === undefined ? (
              <p className="text-w3-sub" id={knownWhy}>
                {t("monster.browse.knownUnavailable")}
              </p>
            ) : null}
          </div>
          <BestiaryRows
            index={index}
            strings={strings}
            onEntry={props.onEntry === undefined ? undefined : onEntry}
            onChoose={onChoose}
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
      <NumberInputGroup className={FIELD_FRAME}>
        <NumberInputControl
          aria-label={props.label}
          placeholder={props.placeholder}
          className={FILTER_INPUT}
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
    return {
      value,
      label:
        each._tag === "Sign"
          ? signName(each, props.strings, t)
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
  readonly language: string;
  readonly onEntry: OpenEntry | undefined;
  readonly onChoose: (entry: BestiaryId) => void;
}): ReactNode {
  const { t } = useTranslation();
  const { index, strings, language } = props;
  const layout = useLayout();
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
  const rows = entries.map(({ entry, name, family }, at) => ({
    entry,
    name: fold(name),
    family,
    content: (
      <BestiaryRow
        sheet={layout === "sheet"}
        key={entry.id}
        entry={entry}
        strings={strings}
        name={names[at] ?? name}
        family={
          (family === undefined ? undefined : familyName(family, strings)) ??
          t("monster.browse.otherFamily")
        }
        onEntry={props.onEntry}
        onChoose={props.onChoose}
      />
    ),
  }));
  return <FilteredRows entries={rows} index={index} strings={strings} language={language} />;
}

function FilteredRows({
  entries,
  index,
  strings,
  language,
}: {
  readonly entries: ReadonlyArray<{
    readonly entry: BestiaryIndex["file"]["entries"][number];
    readonly family: ReturnType<typeof familyOf>;
    readonly name: string;
    readonly content: ReactNode;
  }>;
  readonly index: BestiaryIndex;
  readonly strings: StringsFile | undefined;
  readonly language: string;
}): ReactNode {
  const { t } = useTranslation();
  const filters = useDeferredValue(useAtomValue(bestiaryBrowseAtom));
  const { from, to } = filters;
  const query = fold(filters.query.trim());
  const known = useAtomValue(knownBestiaryAtom, (ids) => (filters.knownOnly ? ids : undefined));
  const rows = entries.filter(({ entry, name, family }) => {
    const levels = entry.levels;
    return !(
      !name.includes(query) ||
      (filters.family !== ANY && filters.family !== family?.id) ||
      (filters.weakness !== ANY &&
        !entry.weaknesses.some((each) => weaknessKey(each) === filters.weakness)) ||
      (filters.region !== ANY &&
        !entry.regions.some((each) => each.region === filters.region && each.spawns > 0)) ||
      (from !== null && (levels === undefined || levels.max < from)) ||
      (to !== null && (levels === undefined || levels.min > to)) ||
      (from !== null && to !== null && from > to) ||
      (known !== undefined && !known.has(entry.id))
    );
  });
  return (
    <>
      <p role="status" className={COUNT_LINE}>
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
          <div key={family?.id ?? ANY} className="grid min-w-0 gap-w3-heading">
            <h3 className={`${GROUP_BAND} ps-2 text-w3-header-open`}>
              <CutLine
                className="min-w-0 flex-1 text-xl/[1.1]"
                text={label ?? t("monster.browse.otherFamily")}
              />
              <span className="text-w3-title w3-type-counter">
                {formatNumber(group.length, language)}
              </span>
            </h3>
            <div className="grid min-w-0">{group.map((row) => row.content)}</div>
          </div>
        );
      })}
    </>
  );
}
