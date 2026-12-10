import { Order, Schema } from "effect";
import {
  type Container,
  type ContainerFlag,
  type ContainerKind,
  ContainersFile,
  type ContainerTemplate,
  type Feature,
  type InteriorIndex,
  type NotableRule,
} from "../../src/data/schema.ts";
import { writeHashed } from "../hash.ts";
import { BEEHIVE, BEEHIVE_CLASSES, CONTAINER_CLASSES, HOLLOW_TREE } from "./collectibles.ts";
import { centimetres } from "./herbs.ts";
import { encodeTag } from "./ids.ts";
import { stableJson } from "./json.ts";
import {
  DEFAULT_PICK,
  type LootParamDraft,
  type LootPlacement,
  type PlacementTally,
  TREASURE_HUNT_CLASS,
  type TemplateLoot,
  floorOf,
  kindByName,
  numberedTags,
} from "./loot-placements.ts";
import { CERTAIN_CHANCE, type LootIndex, RELIC_QUALITY, guaranteedItems } from "./loot.ts";
import type { RegionSource } from "./regions.ts";
import type { ExtractContext } from "./run.ts";

/** The pin types of the game's treasure: each owns the container nearest to it (Container loot, Notable, N3). */
export const TREASURE_PIN_TYPES: ReadonlySet<string> = new Set([
  "BossAndTreasure",
  "TreasureHuntMappin",
  "Contraband",
  "SpoilsOfWar",
  "PlayerStash",
]);
/** How far from a treasure pin its container may be, metres in X and Y: the atlas's own choice, from the measured distances. */
export const PIN_OWNERSHIP_METRES = 15;
/** A placement repeats another of the same template closer than this in each axis, metres (C2). */
export const REPEAT_METRES = 0.1;
/** A layer under a quest folder holds props that may exist for one quest phase only (C1). */
export const QUEST_LAYER = /(^|\/)quests?\//;

/** A container before it has an ID: the placement, its tables resolved, and what the stage worked out. */
interface ContainerDraft {
  readonly placement: LootPlacement;
  readonly kind: ContainerKind;
  readonly template: TemplateLoot;
  readonly flags: ReadonlyArray<ContainerFlag>;
  readonly guaranteed: ReadonlyArray<{ readonly table: string; readonly item: string }>;
  readonly interior: { readonly interior: string; readonly floor: string } | undefined;
}

type ContainerJson = typeof Container.Encoded;
type TemplateJson = typeof ContainerTemplate.Encoded;
type NotableJson = typeof NotableRule.Encoded;

const encodeContainers = Schema.encodeSync(ContainersFile);
const decodeContainers = Schema.decodeSync(ContainersFile);
const byPlace = Order.combine(
  Order.mapInput(Order.String, (placement: LootPlacement) => placement.layer),
  Order.mapInput(Order.Number, (placement: LootPlacement) => placement.chunk),
);
const cell = (value: number): number => Math.round(value / REPEAT_METRES);
const byText = Order.String;

/** The kind of container `placement` is: a hollow tree or beehive by the rules of the Collectibles section, otherwise by its template's name. */
export function kindOf(placement: LootPlacement): ContainerKind {
  if (BEEHIVE_CLASSES.has(placement.className)) return "beehive";
  if (CONTAINER_CLASSES.has(placement.className) && placement.template.hollowTree) {
    return "hollow-tree";
  }
  return kindByName(placement.template.path);
}

/** `values` as a non-empty list, or `undefined` for none: an empty list is left out of the file. */
function nonEmpty<A>(values: ReadonlyArray<A>): readonly [A, ...Array<A>] | undefined {
  const [first, ...rest] = values;
  return first === undefined ? undefined : [first, ...rest];
}

const isCollectible = (kind: ContainerKind): boolean =>
  kind === "hollow-tree" || kind === "beehive";

/** True when every one of `count` options is taken by `pick`: no pick stored, the default, or a minimum of at least `count`. */
const takesAll = (pick: { readonly min: number } | undefined, count: number): boolean =>
  pick === undefined || pick.min === DEFAULT_PICK || pick.min >= count;

/**
 * The table and item of each entry that a container from `template` with the pick `pick`
 * always holds (Container loot, Randomness): a parameter that is always present or that the
 * pick takes with all the others, a table of it that is taken with all the others and has no
 * chance below `CERTAIN_CHANCE`, and an entry whose odds are `Guaranteed`.
 */
export function guaranteedEntries(
  template: TemplateLoot,
  pick: { readonly min: number } | undefined,
  loot: LootIndex,
): ReadonlyArray<{ readonly table: string; readonly item: string }> {
  const allParams = takesAll(pick, template.params.length);
  return template.params.flatMap((param: LootParamDraft) => {
    if (!param.alwaysPresent && !allParams) return [];
    if (!takesAll(param.use, param.tables.length)) return [];
    return param.tables.flatMap(({ table, chance }) => {
      if (chance !== undefined && chance < CERTAIN_CHANCE) return [];
      const known = loot.tables.get(table);
      return known === undefined ? [] : guaranteedItems(known).map((item) => ({ table, item }));
    });
  });
}

/** The quest or place codes in a pin's tag, such as `gf200` in `gf200_mp_nml`, lower case. */
export function pinCodes(tag: string): ReadonlyArray<string> {
  return tag
    .toLowerCase()
    .split(/[_\s]+/)
    .filter((token) => /^[a-z]+\d+[a-z]?$/.test(token) && !/^(?:ep|dlc)\d+$/.test(token));
}

/** The template of the file: its path, its known tables and its pick. */
function templateJson(template: TemplateLoot, loot: LootIndex): TemplateJson {
  return {
    path: template.path,
    params: template.params.map((param) => ({
      tables: param.tables
        .filter(({ table }) => loot.tables.has(table))
        .map(({ table, chance }) => ({ table, ...(chance === undefined ? {} : { chance }) })),
      ...(param.use === undefined ? {} : { use: param.use }),
      alwaysPresent: param.alwaysPresent,
    })),
    ...(template.pick === undefined ? {} : { pick: template.pick }),
  };
}

/** A containers file of `rows`: the templates, layers and floors they name, sorted, and the rows sorted by ID. */
function fileOf(
  region: RegionSource,
  rows: ReadonlyArray<{
    readonly draft: ContainerDraft;
    readonly json: Omit<ContainerJson, "template" | "source" | "floor">;
  }>,
  layerHashes: ReadonlyMap<string, string>,
  loot: LootIndex,
): ContainersFile {
  const templates = [
    ...new Map(rows.map(({ draft }) => [draft.template.path, draft.template])).values(),
  ].toSorted(Order.mapInput(byText, (template: TemplateLoot) => template.path));
  const templateIndex = new Map(templates.map((template, index) => [template.path, index]));
  const layers = [
    ...new Map(rows.map(({ draft }) => [draft.placement.layer, draft.placement.bundle])),
  ].toSorted(Order.mapInput(byText, ([layer]: readonly [string, string]) => layer));
  const layerIndex = new Map(layers.map(([layer], index) => [layer, index]));
  const floorKey = (at: ContainerDraft["interior"]): string | undefined =>
    at === undefined ? undefined : `${at.interior}\n${at.floor}`;
  const floors = [...new Set(rows.flatMap(({ draft }) => floorKey(draft.interior) ?? []))].toSorted(
    byText,
  );
  const floorIndex = new Map(floors.map((key, index) => [key, index]));
  return decodeContainers({
    region: region.id,
    layers: layers.map(([depotPath, bundle]) => ({
      bundle,
      depotPath,
      contentHash: layerHashes.get(depotPath) ?? "",
    })),
    templates: templates.map((template) => templateJson(template, loot)),
    floors: floors.map((key) => {
      const [interior = "", floor = ""] = key.split("\n");
      return { interior, floor };
    }),
    containers: rows
      .map(({ draft, json }): ContainerJson => {
        const floor = floorIndex.get(floorKey(draft.interior) ?? "");
        return {
          ...json,
          template: templateIndex.get(draft.template.path) ?? 0,
          ...(floor === undefined ? {} : { floor }),
          source: {
            layer: layerIndex.get(draft.placement.layer) ?? 0,
            chunk: draft.placement.chunk,
          },
        };
      })
      .toSorted(Order.mapInput(byText, (row: ContainerJson) => row.id)),
  });
}

/** What the container stage wrote for one region. */
export interface RegionContainers {
  /** `containers.<hash>.json`, in the region's folder: every container. */
  readonly file: string;
  /** `containers-featured.<hash>.json`: the notable containers and those a pin shows. */
  readonly featured: string;
  /** The loot tables the containers draw from. */
  readonly tables: ReadonlySet<string>;
}

/**
 * The container stage of a region, the rules of `docs/data-sources.md`, section Container
 * loot. Of `containers`, in layer path and chunk order, a container with the class and GUID of
 * one before it, or with the template of one before it at the same place (`REPEAT_METRES`),
 * is left out, as is one whose tables are all in no loot file. Each other container gets its
 * kind, flags, floor of `interiors`, notable rules N1 to N3, badges and pins: a hollow tree or
 * beehive the feature of its type with its GUID as tag, a treasure pin of `features` the
 * container it owns. Writes every container to `containers.<hash>.json` and the notable or
 * pinned ones to `containers-featured.<hash>.json` in `regionDir`, adds the region's
 * `containers` coverage row and the unresolved loot table names, and returns the file names.
 */
export function buildContainers(
  context: ExtractContext,
  region: RegionSource,
  regionDir: string,
  containers: ReadonlyArray<LootPlacement>,
  tally: Readonly<PlacementTally>,
  features: ReadonlyArray<Feature>,
  interiors: InteriorIndex | undefined,
  loot: LootIndex,
  layerHashes: ReadonlyMap<string, string>,
): RegionContainers {
  const { coverage } = context;
  const skipped = { unknown: 0, guid: 0, place: 0 };
  const unknownNames = new Map<string, number>();
  const guids = new Set<string>();
  const places = new Set<string>();
  const drafts: Array<ContainerDraft> = [];
  for (const placement of containers.toSorted(byPlace)) {
    const { template } = placement;
    const names = template.params.flatMap((param) => param.tables.map(({ table }) => table));
    const known = names.filter((name) => loot.tables.has(name));
    for (const name of names) {
      if (!loot.tables.has(name)) unknownNames.set(name, (unknownNames.get(name) ?? 0) + 1);
    }
    if (known.length === 0) {
      skipped.unknown++;
      continue;
    }
    const guidKey = `${placement.className}/${placement.guid}`;
    if (placement.guid !== "" && guids.has(guidKey)) {
      skipped.guid++;
      continue;
    }
    guids.add(guidKey);
    const { x, y, z } = placement.position;
    const place = `${template.path}|${cell(x)}|${cell(y)}|${cell(z)}`;
    if (places.has(place)) {
      skipped.place++;
      continue;
    }
    places.add(place);
    const locked = placement.lockedByKey ?? template.lockedByKey;
    const flags: Array<ContainerFlag> = [
      ...(QUEST_LAYER.test(placement.layer.toLowerCase()) ? ["quest-layer" as const] : []),
      ...(placement.hiddenAtStart ? ["hidden-at-start" as const] : []),
      ...(locked ? ["locked" as const] : []),
      ...(placement.lootingDisabled ? ["looting-disabled" as const] : []),
    ];
    drafts.push({
      placement,
      kind: kindOf(placement),
      template,
      flags,
      guaranteed: guaranteedEntries(template, placement.pick ?? template.pick, loot),
      interior: floorOf(interiors, placement.position),
    });
  }
  for (const [name, count] of unknownNames) {
    coverage.unresolved({
      kind: "container-loot-table",
      reference: `${region.id}: ${name}`,
      reason: `in no loot file; containers: ${count}`,
    });
  }

  const tags = numberedTags(
    drafts,
    ({ placement }) => `${placement.className}/${encodeTag(placement.guid)}`,
  );
  const ids = drafts.map((_, at) => `${region.id}/${tags[at] ?? ""}`);

  // N3: each treasure pin owns the nearest container within reach, preferring one in a layer that names the pin's code.
  const owners = new Map<
    number,
    Array<{ readonly featureId: string; readonly distance: number }>
  >();
  for (const pin of features.filter((feature) => TREASURE_PIN_TYPES.has(feature.pinType))) {
    const codes = pinCodes(pin.sourceTag);
    const near = drafts.flatMap((draft, at) => {
      if (isCollectible(draft.kind)) return [];
      const distance = Math.hypot(
        draft.placement.position.x - pin.position.x,
        draft.placement.position.y - pin.position.y,
      );
      return distance <= PIN_OWNERSHIP_METRES ? [{ at, distance, draft }] : [];
    });
    const coded = near.filter(({ draft }) =>
      codes.some((code) => draft.placement.layer.toLowerCase().includes(code)),
    );
    const [owner] = (coded.length > 0 ? coded : near).toSorted(
      Order.combine(
        Order.mapInput(Order.Number, (entry: (typeof near)[number]) => entry.distance),
        Order.mapInput(byText, (entry: (typeof near)[number]) => ids[entry.at] ?? ""),
      ),
    );
    if (owner !== undefined) {
      owners.set(owner.at, [
        ...(owners.get(owner.at) ?? []),
        { featureId: pin.id, distance: Math.round(owner.distance * 1000) / 1000 },
      ]);
    }
  }
  const collectiblePins = new Map(
    features
      .filter((feature) => feature.pinType === HOLLOW_TREE || feature.pinType === BEEHIVE)
      .map((feature) => [`${feature.pinType}/${feature.sourceTag}`, feature.id]),
  );

  const rows = drafts.map((draft, at) => {
    const { placement, kind, guaranteed } = draft;
    const treasure = guaranteed.filter(({ item }) => {
      const known = loot.items.get(item);
      return known !== undefined && (known.quest || (known.quality ?? 0) >= RELIC_QUALITY);
    });
    const owned = (owners.get(at) ?? []).toSorted(
      Order.mapInput(byText, (entry: { readonly featureId: string }) => entry.featureId),
    );
    const treasureHunt = !isCollectible(kind) && placement.className === TREASURE_HUNT_CLASS;
    const questLayer = draft.flags.includes("quest-layer");
    const [firstTreasure, ...moreTreasure] = treasure;
    const guaranteedTreasure =
      !isCollectible(kind) &&
      firstTreasure !== undefined &&
      (!questLayer || treasureHunt || owned.length > 0);
    const notable: Array<NotableJson> = [
      ...(guaranteedTreasure && firstTreasure !== undefined
        ? [
            {
              _tag: "GuaranteedTreasure" as const,
              entries: [firstTreasure, ...moreTreasure] as const,
            },
          ]
        : []),
      ...(treasureHunt ? [{ _tag: "TreasureHunt" as const }] : []),
      ...owned.map((entry) => ({ _tag: "PinnedByGame" as const, ...entry })),
    ];
    const badges = [
      ...(guaranteed.some(({ item }) => loot.items.get(item)?.quest === true)
        ? ["quest" as const]
        : []),
      ...(guaranteed.some(({ item }) => (loot.items.get(item)?.quality ?? 0) >= RELIC_QUALITY)
        ? ["relic" as const]
        : []),
    ];
    const collectiblePin =
      kind === "hollow-tree" || kind === "beehive"
        ? collectiblePins.get(`${kind === "hollow-tree" ? HOLLOW_TREE : BEEHIVE}/${placement.guid}`)
        : undefined;
    const pins = [
      ...(collectiblePin === undefined ? [] : [collectiblePin]),
      ...owned.map((entry) => entry.featureId),
    ];
    const pinList = nonEmpty(pins);
    const key = placement.keyItemName ?? draft.template.keyItemName;
    const notableList = nonEmpty(notable);
    const badgeList = nonEmpty(badges);
    const flagList = nonEmpty(draft.flags);
    return {
      draft,
      json: {
        id: ids[at] ?? "",
        ...(placement.idTag === "" ? {} : { sourceTag: placement.idTag }),
        className: placement.className,
        kind,
        position: {
          x: centimetres(placement.position.x),
          y: centimetres(placement.position.y),
          z: centimetres(placement.position.z),
        },
        ...(placement.pick === undefined ? {} : { pick: placement.pick }),
        ...(notableList === undefined ? {} : { notable: notableList }),
        ...(badgeList === undefined ? {} : { badges: badgeList }),
        ...(flagList === undefined ? {} : { flags: flagList }),
        ...(key === undefined || key === "" ? {} : { key }),
        ...(placement.factOnOpen === undefined || placement.factOnOpen === ""
          ? {}
          : { factOnOpen: placement.factOnOpen }),
        ...(pinList === undefined ? {} : { pins: pinList }),
      },
    };
  });

  const all = fileOf(region, rows, layerHashes, loot);
  const featured = fileOf(
    region,
    rows.filter(({ json }) => json.notable !== undefined || json.pins !== undefined),
    layerHashes,
    loot,
  );
  coverage.source({
    family: "containers",
    region: region.id,
    found: containers.length + tally.noLootParam + tally.missingTemplate + tally.noPosition,
    emitted: rows.length,
    skipped: [
      { reason: "no-loot-param", count: tally.noLootParam },
      { reason: "missing-template", count: tally.missingTemplate },
      { reason: "no-position", count: tally.noPosition },
      { reason: "unknown-loot-name", count: skipped.unknown },
      { reason: "repeats a container of the same class and GUID", count: skipped.guid },
      { reason: `repeats its template within ${REPEAT_METRES} m`, count: skipped.place },
    ],
  });
  const tables = new Set(
    drafts.flatMap(({ template }) =>
      template.params.flatMap((param) =>
        param.tables.map(({ table }) => table).filter((table) => loot.tables.has(table)),
      ),
    ),
  );
  return {
    file: writeHashed(regionDir, "containers", "json", stableJson(encodeContainers(all))),
    featured: writeHashed(
      regionDir,
      "containers-featured",
      "json",
      stableJson(encodeContainers(featured)),
    ),
    tables,
  };
}
