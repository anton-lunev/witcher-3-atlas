import { Order, Schema } from "effect";
import { floorContainerRows } from "../../src/data/catalog-files.ts";
import {
  type Container,
  type ContainerFlag,
  type ContainerKind,
  ContainersFile,
  type ContainerTemplate,
  type Feature,
  type NotableRule,
  type StringId,
} from "../../src/data/schema.ts";
import { writeHashed } from "../hash.ts";
import {
  BEEHIVE,
  BEEHIVE_CLASSES,
  CONTAINER_CLASSES,
  HOLLOW_TREE,
  REPEAT_DISTANCE,
} from "./collectibles.ts";
import { centimetres } from "./herbs.ts";
import { encodeTag } from "./ids.ts";
import type { RegionInteriors } from "./interiors.ts";
import { stableJson } from "./json.ts";
import {
  DEFAULT_PICK,
  type LootParamDraft,
  type LootPlacement,
  type PlacementTally,
  TREASURE_HUNT_CLASS,
  type TemplateLoot,
  createNearIndex,
  floorLocator,
  kindByName,
  kindWord,
  numberedTags,
} from "./loot-placements.ts";
import { CERTAIN_CHANCE, type LootIndex, RELIC_QUALITY, guaranteedItems } from "./loot.ts";
import { type RegionSource, expansionOf } from "./regions.ts";
import type { ExtractContext } from "./run.ts";

/** The Bandit Camp pin, which prefers a container with treasure evidence over a nearer one. */
export const CAMP_PIN = "BanditCampfire";
/** The pin types of the game's treasure: each owns the container nearest to it (Container loot, Notable, N3). */
export const TREASURE_PIN_TYPES: ReadonlySet<string> = new Set([
  "BossAndTreasure",
  CAMP_PIN,
  "TreasureHuntMappin",
  "Contraband",
  "SpoilsOfWar",
  "PlayerStash",
  "PlayerStashDiscoverable",
]);
/** The class of a monster nest, which is itself a loot container. */
export const NEST_CLASS = "CMonsterNestEntity";
/** The pins that stand on a nest: each owns the nest entity under it and no other container (Container loot, Pins). */
export const NEST_PIN_TYPES: ReadonlySet<string> = new Set(["MonsterNest", "InfestedVineyard"]);
/** How far from its pin a nest may be, metres in X and Y: from the measured distances, 0.007 m at most (Container loot, Pins). */
export const NEST_METRES = 1;
/**
 * Pins of a site rather than of its chest, the game's Abandoned Site and Hanse Base: each owns the
 * nearest container with treasure evidence within reach, and none without (Container loot, Pins).
 */
export const SITE_PIN_TYPES: ReadonlySet<string> = new Set(["RescuingTown", "Hideout"]);
/**
 * A template named for treasure: the game's `__treasure__` chests, the camp chests
 * (`lw_campfire_chest_*`, the `militarycamp_bandits` loot) and Toussaint's point-of-interest loot
 * (`*_cont`). A camp pin prefers such a container over a nearer one (Container loot, Pins).
 */
export const TREASURE_TEMPLATE =
  /__treasure__|lw_campfire_chest|militarycamp_bandits|_cont\.w2ent$/;
/** How far from a treasure pin its container may be, metres in X and Y: the atlas's own choice, from the measured distances. */
export const PIN_OWNERSHIP_METRES = 15;
/** A placement repeats another of the same template within this distance, metres (C2). Hollow trees and beehives use `REPEAT_DISTANCE` of Collectibles. */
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
// A placement visible from the start comes before a hidden copy of it, so the visible one is kept.
const byVisibilityAndPlace = Order.combine(
  Order.mapInput(Order.Boolean, (placement: LootPlacement) => placement.hiddenAtStart),
  Order.combine(
    Order.mapInput(Order.String, (placement: LootPlacement) => placement.layer),
    Order.mapInput(Order.Number, (placement: LootPlacement) => placement.chunk),
  ),
);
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

// The tables of `template` a pick of `pick` always takes, in parameter order (Container loot,
// Randomness): of a parameter always present or taken with all the others, taken with all its
// other tables, with no chance below `CERTAIN_CHANCE`.
export function certainTables(
  template: TemplateLoot,
  pick: { readonly min: number } | undefined,
): ReadonlyArray<string> {
  const allParams = takesAll(pick, template.params.length);
  return template.params.flatMap((param: LootParamDraft) => {
    if (!param.alwaysPresent && !allParams) return [];
    if (!takesAll(param.use, param.tables.length)) return [];
    return param.tables.flatMap(({ table, chance }) =>
      chance !== undefined && chance < CERTAIN_CHANCE ? [] : [table],
    );
  });
}

/**
 * The table and item of each entry that a container from `template` with the pick `pick`
 * always holds: a table of `certainTables` and an entry whose odds are `Guaranteed`.
 */
export function guaranteedEntries(
  template: TemplateLoot,
  pick: { readonly min: number } | undefined,
  loot: LootIndex,
): ReadonlyArray<{ readonly table: string; readonly item: string }> {
  return certainTables(template, pick).flatMap((table) => {
    const known = loot.tables.get(table);
    return known === undefined ? [] : guaranteedItems(known).map((item) => ({ table, item }));
  });
}

// A quest puts every item of its placed tables in the container, whatever the template's pick.
const placedEntries = (
  placement: LootPlacement,
  loot: LootIndex,
): ReadonlyArray<{ readonly table: string; readonly item: string }> =>
  (placement.placed ?? []).flatMap((table) => {
    const known = loot.tables.get(table);
    return known === undefined ? [] : guaranteedItems(known).map((item) => ({ table, item }));
  });

/** The quest or place codes in a pin's tag, such as `gf200` in `gf200_mp_nml`, lower case. */
export function pinCodes(tag: string): ReadonlyArray<string> {
  return tag
    .toLowerCase()
    .split(/[_\s]+/)
    .filter((token) => /^[a-z]+\d+[a-z]?$/.test(token) && !/^(?:ep|dlc)\d+$/.test(token));
}

/**
 * The template's name, the `displayName` when the English table has its text, unless its words
 * name another kind of container than the template's, as a hollow tree's or a corpse's "Treasure
 * Chest" does. A template of kind `other` keeps any name (Container loot, Name).
 */
function nameOf(
  template: TemplateLoot,
  strings: Pick<ExtractContext, "english" | "useString">,
): StringId | undefined {
  const { displayName } = template;
  const text = displayName === undefined ? undefined : strings.english.strings.get(displayName);
  if (displayName === undefined || text === undefined) return undefined;
  const named = kindWord(text.toLowerCase());
  const own = template.hollowTree ? "hollow-tree" : kindByName(template.path);
  return named === "other" || own === "other" || named === own
    ? strings.useString(displayName)
    : undefined;
}

/** The template of the file: its path, its known tables, its pick and its name (`nameOf`). */
function templateJson(
  template: TemplateLoot,
  loot: LootIndex,
  strings: Pick<ExtractContext, "english" | "useString">,
): TemplateJson {
  const nameStringId = nameOf(template, strings);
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
    ...(nameStringId === undefined ? {} : { nameStringId }),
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
  strings: Pick<ExtractContext, "english" | "useString">,
  total?: number,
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
    templates: templates.map((template) => templateJson(template, loot, strings)),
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
    ...(total === undefined ? {} : { total }),
  });
}

/** What the container stage wrote for one region. */
export interface RegionContainers {
  /** `containers.<hash>.json`, in the region's folder: every container. */
  readonly file: string;
  /** `containers-featured.<hash>.json`: the notable containers and those a pin shows. */
  readonly featured: string;
  readonly floors: string;
  /** The loot tables the containers draw from. */
  readonly tables: ReadonlySet<string>;
}

/**
 * The container stage of a region, the rules of `docs/data-sources.md`, section Container
 * loot. Of `containers`, those visible from the start first, then in layer path and chunk
 * order, a container with the class and GUID of one before it, with the template of one
 * before it within `REPEAT_METRES`, or a hollow tree or beehive less than `REPEAT_DISTANCE`
 * from one of its kind, is left out, as is one whose tables are all in no loot file. Each
 * other container gets its kind, flags, floor of `interiors`, notable rules N1 to N3, badges
 * and pins: a hollow tree or beehive the feature of its type with its GUID as tag, a treasure
 * pin of `features` the container it owns, a nest pin the nest entity under it. Writes every
 * container to `containers.<hash>.json` and the notable or pinned ones to
 * `containers-featured.<hash>.json` in `regionDir`, adds the region's `containers` coverage
 * row and the unresolved loot table names, and returns the file names. Throws when a hollow
 * tree or beehive pin of `features` links no container or several.
 */
export function buildContainers(
  context: ExtractContext,
  region: RegionSource,
  regionDir: string,
  containers: ReadonlyArray<LootPlacement>,
  tally: Readonly<PlacementTally>,
  features: ReadonlyArray<Feature>,
  interiors: Pick<RegionInteriors, "index" | "floorAt"> | undefined,
  loot: LootIndex,
  layerHashes: ReadonlyMap<string, string>,
  factWriters: Pick<ReadonlySet<string>, "has">,
): RegionContainers {
  const { coverage } = context;
  const skipped = { unknown: 0, guid: 0, place: 0, collectiblePlace: 0 };
  const unknownNames = new Map<string, number>();
  const guids = new Set<string>();
  const places = createNearIndex(REPEAT_METRES);
  // The Collectibles rule, so each hollow tree and beehive pin keeps exactly its own container.
  const collectiblePlaces = createNearIndex(REPEAT_DISTANCE, { strict: true });
  // Whichever sorts first, a copy without quest-placed items yields to a filled one at its spot.
  const filled = createNearIndex(REPEAT_METRES);
  for (const placement of containers) {
    if (placement.placed !== undefined && !isCollectible(kindOf(placement)))
      filled.add(placement.template.path, placement.position);
  }
  const floorOf = floorLocator(interiors);
  const drafts: Array<ContainerDraft> = [];
  for (const placement of containers.toSorted(byVisibilityAndPlace)) {
    const { template } = placement;
    const names = [
      ...template.params.flatMap((param) => param.tables.map(({ table }) => table)),
      ...(placement.placed ?? []),
    ];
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
    const kind = kindOf(placement);
    if (isCollectible(kind)) {
      if (collectiblePlaces.near(kind, placement.position)) {
        skipped.collectiblePlace++;
        continue;
      }
      collectiblePlaces.add(kind, placement.position);
    } else {
      // Containers that hold different quest-placed items are not copies: the Camerlengo's reports
      // share one shelf, closer than REPEAT_METRES.
      const placeKey = [template.path, ...(placement.placed ?? [])].join("\n");
      if (
        places.near(placeKey, placement.position) ||
        (placement.placed === undefined && filled.near(template.path, placement.position))
      ) {
        skipped.place++;
        continue;
      }
      places.add(placeKey, placement.position);
    }
    const locked = placement.lockedByKey ?? template.lockedByKey;
    const flags: Array<ContainerFlag> = [
      ...(QUEST_LAYER.test(placement.layer.toLowerCase()) ? ["quest-layer" as const] : []),
      ...(placement.hiddenAtStart ? ["hidden-at-start" as const] : []),
      ...(locked ? ["locked" as const] : []),
      ...(placement.lootingDisabled ? ["looting-disabled" as const] : []),
    ];
    drafts.push({
      placement,
      kind,
      template,
      flags,
      guaranteed: [
        ...guaranteedEntries(template, placement.pick ?? template.pick, loot),
        ...placedEntries(placement, loot),
      ],
      interior: floorOf(placement.position),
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

  // Treasure evidence: the container holds a quest item or relic, is a treasure hunt's, or its
  // template is named for treasure.
  const evidence = drafts.map(
    ({ placement, template, guaranteed }) =>
      placement.className === TREASURE_HUNT_CLASS ||
      TREASURE_TEMPLATE.test(template.path) ||
      guaranteed.some(({ item }) => {
        const known = loot.items.get(item);
        return known !== undefined && (known.quest || (known.quality ?? 0) >= RELIC_QUALITY);
      }),
  );
  // N3: each treasure pin owns a container within reach, preferring one in a layer that names the
  // pin's code, then the nearest. A camp pin stands among the camp's clutter, so it first prefers a
  // container with treasure evidence; a site pin takes only such a container.
  const owners = new Map<
    number,
    Array<{ readonly featureId: string; readonly distance: number }>
  >();
  for (const pin of features.filter(
    (feature) =>
      TREASURE_PIN_TYPES.has(feature.pinType) ||
      SITE_PIN_TYPES.has(feature.pinType) ||
      NEST_PIN_TYPES.has(feature.pinType),
  )) {
    const nest = NEST_PIN_TYPES.has(pin.pinType);
    const codes = nest ? [] : pinCodes(pin.sourceTag);
    const site = SITE_PIN_TYPES.has(pin.pinType);
    const reach = nest ? NEST_METRES : PIN_OWNERSHIP_METRES;
    const near = drafts.flatMap((draft, at) => {
      // A nest belongs to its own pin alone, and its pin never takes a neighbouring container.
      if ((draft.placement.className === NEST_CLASS) !== nest) return [];
      if (isCollectible(draft.kind) || (site && evidence[at] !== true)) return [];
      const distance = Math.hypot(
        draft.placement.position.x - pin.position.x,
        draft.placement.position.y - pin.position.y,
      );
      return distance <= reach ? [{ at, distance, draft }] : [];
    });
    const coded = near.filter(({ draft }) =>
      codes.some((code) => draft.placement.layer.toLowerCase().includes(code)),
    );
    const [owner] = (coded.length > 0 ? coded : near).toSorted(
      Order.combine(
        Order.mapInput(
          Order.Boolean,
          (entry: (typeof near)[number]) => pin.pinType === CAMP_PIN && evidence[entry.at] !== true,
        ),
        Order.combine(
          Order.mapInput(Order.Number, (entry: (typeof near)[number]) => entry.distance),
          Order.mapInput(byText, (entry: (typeof near)[number]) => ids[entry.at] ?? ""),
        ),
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

  // A fixed item is what the game put in that one container, so it is a find like a relic
  // (docs/data-sources.md, Fixed inventories).
  const fixedFind = ({ table, item }: { readonly table: string; readonly item: string }) =>
    loot.tables.get(table)?.fixed === true && loot.items.get(item)?.quest === false;
  const placedTable = (table: string) => loot.tables.get(table)?.placed === true;
  const rows = drafts.map((draft, at) => {
    const { placement, kind, guaranteed } = draft;
    const questLayer = draft.flags.includes("quest-layer");
    // A non-quest item a quest puts in a container is a find as a fixed one is, but not in a quest
    // layer, whose props (snowballs, bombs, herbs) serve one quest (docs/data-sources.md, Quest-placed items).
    const find = (entry: { readonly table: string; readonly item: string }) =>
      fixedFind(entry) ||
      (!questLayer && placedTable(entry.table) && loot.items.get(entry.item)?.quest === false);
    const treasure = guaranteed.filter((entry) => {
      const known = loot.items.get(entry.item);
      return (
        known !== undefined && (known.quest || (known.quality ?? 0) >= RELIC_QUALITY || find(entry))
      );
    });
    // A quest item a quest puts there is the journal's: it is listed but makes nothing notable.
    const counted = treasure.filter(
      ({ table, item }) => !(placedTable(table) && loot.items.get(item)?.quest === true),
    );
    const owned = (owners.get(at) ?? []).toSorted(
      Order.mapInput(byText, (entry: { readonly featureId: string }) => entry.featureId),
    );
    const collectible = isCollectible(kind);
    const treasureHunt = !collectible && placement.className === TREASURE_HUNT_CLASS;
    // A quest prop whose only treasure is a quest item is the journal's business, not a find.
    const keepsRelic = treasure.some((entry) => {
      const known = loot.items.get(entry.item);
      return (
        known !== undefined &&
        !known.quest &&
        ((known.quality ?? 0) >= RELIC_QUALITY || find(entry))
      );
    });
    const [firstTreasure, ...moreTreasure] = treasure;
    const guaranteedTreasure =
      !collectible &&
      firstTreasure !== undefined &&
      counted.length > 0 &&
      (!questLayer || treasureHunt || owned.length > 0 || keepsRelic);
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
    const collectiblePin = collectible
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
    const placedList = nonEmpty(placement.placed ?? []);
    const expansion = expansionOf(placement.layer);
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
        ...(placedList === undefined ? {} : { placed: placedList }),
        ...(notableList === undefined ? {} : { notable: notableList }),
        ...(badgeList === undefined ? {} : { badges: badgeList }),
        ...(flagList === undefined ? {} : { flags: flagList }),
        ...(key === undefined || key === "" ? {} : { key }),
        ...(placement.factOnOpen === undefined || placement.factOnOpen === ""
          ? {}
          : {
              factOnOpen: placement.factOnOpen,
              ...(placement.factOnOpen === "None" || factWriters.has(placement.factOnOpen)
                ? {}
                : { openedFact: placement.factOnOpen }),
            }),
        ...(pinList === undefined ? {} : { pins: pinList }),
        ...(expansion === "base" ? {} : { expansion }),
      },
    };
  });

  const links = new Map<string, number>();
  for (const { json } of rows) {
    for (const pin of json.pins ?? []) links.set(pin, (links.get(pin) ?? 0) + 1);
  }
  for (const featureId of collectiblePins.values()) {
    const count = links.get(featureId) ?? 0;
    if (count !== 1) {
      throw new Error(
        `${featureId} links ${count} containers; a hollow tree or beehive pin links exactly one (Container loot, Rules, Pins)`,
      );
    }
  }
  const all = fileOf(region, rows, layerHashes, loot, context);
  const featured = fileOf(
    region,
    rows.filter(({ json }) => json.notable !== undefined || json.pins !== undefined),
    layerHashes,
    loot,
    context,
    rows.length,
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
      {
        reason: `less than ${REPEAT_DISTANCE} m from a hollow tree or beehive of its kind`,
        count: skipped.collectiblePlace,
      },
    ],
  });
  const tables = new Set(
    drafts.flatMap(({ template, placement }) =>
      [
        ...template.params.flatMap((param) => param.tables.map(({ table }) => table)),
        ...(placement.placed ?? []),
      ].filter((table) => loot.tables.has(table)),
    ),
  );
  return {
    file: writeHashed(regionDir, "containers", "json", stableJson(encodeContainers(all))),
    floors: writeHashed(regionDir, "container-floors", "json", stableJson(floorContainerRows(all))),
    featured: writeHashed(
      regionDir,
      "containers-featured",
      "json",
      stableJson(encodeContainers(featured)),
    ),
    tables,
  };
}
