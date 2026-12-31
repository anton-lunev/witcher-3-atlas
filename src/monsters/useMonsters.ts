import { useAtom } from "@effect/atom-react";
import i18next from "i18next";
import { Schema } from "effect";
import { memoize } from "effect/Function";
import {
  bestiaryAtom,
  isSettledFailure,
  monstersAtom,
  successOf,
  useDeferredDataAtom,
} from "../data/atlas-data.ts";
import { catalogFeature } from "../data/catalog.ts";
import type {
  BestiaryId,
  Feature,
  FeatureId,
  MonsterSpawn,
  MonstersFile,
  RegionId,
} from "../data/schema.ts";
import { StringsFile } from "../data/schema.ts";
import { formatList } from "../i18n/numbers.ts";
import { monsterPinType } from "../map/monsters.ts";
import { filtersAtom } from "../state/preferences.ts";
import { toggled } from "../ui/FilterRow.tsx";
import {
  bestiaryIndex,
  entryName,
  familyCounts,
  levelOf,
  spawnShown,
  type BestiaryIndex,
} from "./model.ts";

const EMPTY_PINS: ReadonlyArray<Feature> = [];
const NO_FAMILIES: ReadonlyArray<string> = [];
const NO_STRINGS = Schema.decodeSync(StringsFile)({ locale: "en", strings: {} });
// docs/ui.md section 6.28: more names than this read as the first and a count.
const LISTED_NAMES = 3;

const spawnsById = memoize(
  (file: MonstersFile): ReadonlyMap<string, MonsterSpawn> =>
    new Map(file.spawns.map((spawn) => [spawn.id, spawn])),
);

// The names of a spawn's entries in one line: the pin's tooltip and the card's title.
export function spawnTitle(
  spawn: MonsterSpawn,
  index: BestiaryIndex,
  strings: StringsFile | undefined,
): string {
  const names = [
    ...new Set(
      spawn.entries.flatMap(({ entry }) => {
        const found = index.entries.get(entry);
        return found === undefined ? [] : [entryName(found, strings)];
      }),
    ),
  ];
  const [first = spawn.id] = names;
  return names.length <= LISTED_NAMES
    ? formatList(names.length === 0 ? [first] : names, i18next.language)
    : i18next.t("monster.titleMany", { name: first, count: names.length - 1 });
}

const spawnPin = (
  spawn: MonsterSpawn,
  index: BestiaryIndex,
  strings: StringsFile,
  entry = spawn.entries[0].entry,
): Feature =>
  catalogFeature(
    spawn.id,
    monsterPinType(entry),
    spawnTitle(spawn, index, strings),
    spawn.position,
    spawn.floorId,
    spawn.expansion,
  );

const shownPins = memoize((file: MonstersFile) =>
  memoize((index: BestiaryIndex) =>
    memoize((strings: StringsFile) =>
      memoize((hidden: ReadonlyArray<string>) =>
        file.spawns.flatMap((spawn) =>
          spawnShown(spawn, index, hidden) ? [spawnPin(spawn, index, strings)] : [],
        ),
      ),
    ),
  ),
);

// The selected spawn while its group or family is hidden, as a selected container is drawn alone.
const selectionPin = memoize((spawn: MonsterSpawn) =>
  memoize((index: BestiaryIndex) =>
    memoize((strings: StringsFile): ReadonlyArray<Feature> => [spawnPin(spawn, index, strings)]),
  ),
);

export function useMonsters(
  region: RegionId,
  selected: FeatureId | undefined,
  strings: StringsFile | undefined,
  panelOpen: boolean,
  shown?: BestiaryId,
) {
  const [filters, setFilters] = useAtom(filtersAtom);
  const on = filters.monsters === true;
  // Selected nests and guarded treasure can link encounters even with the layer switched off.
  const wanted = on || panelOpen || selected !== undefined || shown !== undefined;
  // Keep the previous tab's rows intact while the next panel loads.
  const bestiaryResult = useDeferredDataAtom(wanted, false, bestiaryAtom);
  const bestiary = successOf(bestiaryResult);
  const file = successOf(useDeferredDataAtom(wanted, false, monstersAtom(region)));
  const index = bestiary === undefined ? undefined : bestiaryIndex(bestiary);
  const hidden = filters.hiddenFamilies ?? NO_FAMILIES;
  const spawn =
    selected === undefined || file === undefined ? undefined : spawnsById(file).get(selected);
  const text = strings ?? NO_STRINGS;
  const pins =
    !on || file === undefined || index === undefined
      ? EMPTY_PINS
      : shownPins(file)(index)(text)(hidden);
  const selectionPins =
    spawn === undefined || index === undefined || pins.some(({ id }) => id === spawn.id)
      ? EMPTY_PINS
      : selectionPin(spawn)(index)(text);
  const viewSpawns =
    shown === undefined
      ? []
      : (file?.spawns.filter((spawn) => spawn.entries.some(({ entry }) => entry === shown)) ?? []);
  const viewPins =
    index === undefined || shown === undefined
      ? EMPTY_PINS
      : viewSpawns.map((spawn) => spawnPin(spawn, index, text, shown));
  const nests = new Set(viewSpawns.flatMap(({ nest }) => nest ?? []));
  const levels = viewSpawns.flatMap((spawn) =>
    spawn.entries.flatMap((each) => (each.entry !== shown ? [] : (levelOf(each) ?? []))),
  );
  return {
    file,
    index,
    failed:
      isSettledFailure(bestiaryResult) ||
      (bestiary === undefined && bestiaryResult._tag === "Success"),
    on,
    setOn: (monsters: boolean) => setFilters((current) => ({ ...current, monsters })),
    hidden,
    toggleFamily: (family: string) =>
      setFilters((current) => ({
        ...current,
        hiddenFamilies: toggled(current.hiddenFamilies ?? NO_FAMILIES, family),
      })),
    counts: file === undefined || index === undefined ? [] : familyCounts(file)(index),
    total: file?.spawns.length ?? 0,
    pins,
    selectionPins,
    viewPins,
    nests,
    viewLevel:
      levels.length === 0
        ? undefined
        : {
            level: Math.min(...levels.map(({ level }) => level)),
            levelMax: Math.max(...levels.map(({ level, levelMax }) => levelMax ?? level)),
          },
    spawn,
    // The spawns a nest pin links (docs/ui.md section 6.28).
    nestSpawns: (nest: FeatureId | undefined): ReadonlyArray<MonsterSpawn> =>
      nest === undefined || file === undefined
        ? []
        : file.spawns.filter((each) => each.nest === nest),
  };
}

export type Monsters = ReturnType<typeof useMonsters>;
