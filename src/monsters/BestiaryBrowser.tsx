import { useAtom, useAtomValue } from "@effect/atom-react";
import { useDeferredValue, useId, useState, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { lootAtom, successOf, useOptionalDataAtom } from "../data/atlas-data.ts";
import { lootIndex } from "../data/loot-contents.ts";
import { namedItemText, regionName } from "../data/names.ts";
import type { AtlasEntry, BestiaryId, BestiaryWeakness, StringsFile } from "../data/schema.ts";
import { formatNumber } from "../i18n/numbers.ts";
import { BestiaryRow, type OpenEntry } from "./BestiaryRow.tsx";
import { knownBestiaryAtom, ownedItemsAtom, unreadPartsAtom } from "../saves/save-view.ts";
import { useOwnedBadges } from "../saves/owned-words.ts";
import { fold } from "../search/normalize.ts";
import { bestiaryBrowseAtom, type BestiaryFilters } from "../state/preferences.ts";
import { BrowseChoice } from "../ui/BrowseChoice.tsx";
import { FilterField } from "../ui/FilterField.tsx";
import { NumberField } from "../ui/NumberField.tsx";
import { CutLine } from "../ui/CutLine.tsx";
import { GROUP_BAND, COUNT_LINE, PANEL_STACK, PANEL_TOOLS } from "../ui/classes.ts";
import { usePanelAction } from "../ui/usePanelAction.ts";
import { useLayout } from "../ui/layout.ts";
import { CheckControl } from "../ui/CheckControl.tsx";
import {
  monsterControlNames,
  entryName,
  familyName,
  familyOf,
  signName,
  weaknessItems,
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
  const unread = useAtomValue(unreadPartsAtom);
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
            <FilterField
              label={t("monster.browse.nameFilter")}
              placeholder={t("monster.browse.nameFilter")}
              value={query}
              onValueChange={setQuery}
            />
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
                caption={t("items.browse.levelFrom")}
                value={from}
                onChange={setFrom}
              />
              <LevelBound
                label={t("monster.browse.levelTo")}
                caption={t("items.browse.levelTo")}
                value={to}
                onChange={setTo}
              />
            </div>
            <CheckControl
              variant="legend"
              disabledTone="dim"
              label={t("monster.browse.known")}
              text={t("monster.browse.known")}
              disabled={known === undefined}
              checked={known !== undefined && knownOnly}
              describedBy={known === undefined ? knownWhy : undefined}
              onChange={setKnownOnly}
            />
            {known === undefined ? (
              <p className="text-w3-sub" id={knownWhy}>
                {unread.has("journal")
                  ? t("save.unknownProgress")
                  : t("monster.browse.knownUnavailable")}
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
  readonly caption: string;
  readonly value: number | null;
  readonly onChange: (value: number | null) => void;
}): ReactNode {
  return (
    <NumberField
      label={props.label}
      caption={props.caption}
      value={props.value}
      min={0}
      className="min-w-0"
      onValueChange={(value) => props.onChange(value === null ? null : Math.round(value))}
    />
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
  const ids = weaknessItems([...all.values()]);
  const { line: ownedLine } = useOwnedBadges();
  const owned = useAtomValue(ownedItemsAtom);
  const { items, strings } = useNamedItems(
    ids,
    lootIndex(successOf(loot)).items,
    props.strings,
    wanted,
  );
  const options = [...all].map(([value, each]) => {
    return {
      value,
      note: each._tag === "Item" ? ownedLine(owned.get(each.item)) : undefined,
      label:
        each._tag === "Sign"
          ? signName(each, props.strings, t)
          : (namedItemText(strings, items.get(each.item)?.nameStringId) ??
            t("monster.browse.unnamedWeakness")),
    };
  });
  const names = monsterControlNames(
    options.map(({ label }) => label),
    t,
    i18n.language,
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
          .map(({ value, label, note }, at) => ({ value, label: names[at] ?? label, note }))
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
  const names = monsterControlNames(
    entries.map(({ name }) => name),
    t,
    language,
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
        family={familyName(family, strings) ?? t("monster.browse.otherFamily")}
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
        const label = familyName(family, strings);
        return (
          <div key={family?.id ?? ANY} className="grid min-w-0 gap-w3-heading">
            <h3 className={`${GROUP_BAND} ps-2 text-w3-header-open`}>
              <CutLine
                className="min-w-0 flex-1 text-xl/[1.1]"
                text={label ?? t("monster.browse.otherFamily")}
              />
              <span className={COUNT_LINE}>{formatNumber(group.length, language)}</span>
            </h3>
            <div className="grid min-w-0">{group.map((row) => row.content)}</div>
          </div>
        );
      })}
    </>
  );
}
