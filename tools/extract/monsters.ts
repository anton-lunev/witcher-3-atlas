import { posix } from "node:path";
import { Order, Schema } from "effect";
import {
  BestiaryId,
  type Feature,
  FeatureId,
  type FloorId,
  type MerchantCondition,
  type MonsterCondition,
  type MonsterSource,
  type MonsterSpawn,
  type MonsterSpawnEntry,
  type RegionId,
  WorldPosition,
} from "../../src/data/schema.ts";
import { writeMonsters } from "./bestiary.ts";
import { NEST_CLASS, NEST_METRES, NEST_PIN_TYPES } from "./containers.ts";
import { type Resource, parseResource } from "./cr2w.ts";
import type { Game } from "./game.ts";
import { encodeTag } from "./ids.ts";
import type { LayerEntity, LayerVisitor } from "./layers.ts";
import { availabilityOf, nameClass } from "./merchants.ts";
import { type AreaRecord, type RegionSource, expansionOf } from "./regions.ts";
import type { ExtractContext } from "./run.ts";
import {
  ENCOUNTER_CLASS,
  type Definition,
  type Slot,
  type WalkedCreature,
  createEncounterWalker,
} from "./spawn-tree.ts";
import { storedFields } from "./stored-fields.ts";

// The monsters' spawns (docs/superpowers/plans/2026-12-11-monsters.md, section 1; docs/data-sources.md,
// Monsters). A source (encounters now, communities later) turns into `SpawnDraft`s; `resolveSpawns`
// joins their creatures to the bestiary and gives IDs, conditions and floors.

// What the bestiary's kill rule gives a template: its entry's GUID and its base level.
export interface MonsterJoin {
  readonly entry: string;
  readonly level: number;
}
export type JoinTemplate = (template: string) => MonsterJoin | undefined;

const AREA_CLASS = "CTriggerAreaComponent";
const NO_GUID = "00000000-00000000-00000000-00000000";
const ROUND_ACROSS = 10;

const decodePosition = Schema.decodeSync(WorldPosition);
const decodeFeatureId = Schema.decodeSync(FeatureId);
const decodeBestiaryId = Schema.decodeSync(BestiaryId);

export interface SpawnCreature {
  readonly template: string;
  readonly limit: number | undefined;
}

// One path through a source to its creatures, with what must hold on it.
export interface SpawnPhase {
  readonly conditions: ReadonlyArray<MerchantCondition>;
  readonly slot: Slot | undefined;
}

// A spawn before the join. Its ID is `<region>/<kind>/<tag>`, the tag encoded as a feature's.
export interface SpawnDraft {
  readonly kind: string;
  readonly tag: string;
  readonly position: WorldPosition;
  readonly across: number;
  readonly creatures: ReadonlyArray<SpawnCreature>;
  readonly phases: ReadonlyArray<SpawnPhase>;
  readonly nest: FeatureId | undefined;
  readonly source: MonsterSource;
}

// An encounter whose tree puts a joined creature to work.
export interface EncounterSpawn {
  readonly source: Extract<MonsterSource, { readonly _tag: "Encounter" }>;
  readonly guid: string;
  readonly idTag: string | undefined;
  readonly tags: ReadonlyArray<string>;
  readonly position: WorldPosition | undefined;
  // The trigger area's horizontal diagonal in metres; undefined without an area.
  readonly across: number | undefined;
  readonly conditions: ReadonlyArray<MerchantCondition>;
  readonly creatures: ReadonlyArray<WalkedCreature>;
  // Joined definitions of the encounter or its included trees that no node of the tree names.
  readonly unnamed: ReadonlyArray<Definition>;
}

// A `CMonsterNestEntity` and the encounter it links (`linkedEncounterHandle`, `linkedEncounterTag`).
export interface NestLink {
  readonly position: WorldPosition | undefined;
  readonly encounterGuid: string | undefined;
  readonly encounterTag: string | undefined;
}

export interface MonsterCollector {
  readonly visitor: LayerVisitor;
  // Every `CEncounter` of the layers handed over.
  readonly found: () => number;
  // Those in another world of the region than the map's, which are left out.
  readonly otherWorld: () => number;
  // In layer path and chunk order.
  readonly encounters: () => ReadonlyArray<EncounterSpawn>;
  readonly nests: () => ReadonlyArray<NestLink>;
}

const positionOf = (entity: LayerEntity): WorldPosition | undefined =>
  entity.transform.positionStored ? decodePosition(entity.transform.position) : undefined;

const guidOrNone = (guid: string | undefined): string | undefined =>
  guid === undefined || guid === "" || guid === NO_GUID ? undefined : guid;

// The diagonal of the first trigger area's `boundingBox` across X and Y, which the game stores in world metres.
function areaAcross(entity: LayerEntity): number | undefined {
  const area = entity.components.find((chunk) => chunk.className === AREA_CLASS);
  if (area === undefined) return undefined;
  const box = storedFields(entity.layer, `chunk ${area.index}`, area.properties).struct(
    "boundingBox",
  );
  const min = box?.struct("Min");
  const max = box?.struct("Max");
  if (min === undefined || max === undefined) return undefined;
  return Math.hypot(
    (max.finite("X") ?? 0) - (min.finite("X") ?? 0),
    (max.finite("Y") ?? 0) - (min.finite("Y") ?? 0),
  );
}

// The region's map world: its first area's folder in the area table, so White Orchard's winter
// epilogue, a later area on a world file of the same name, is left out (docs/data-sources.md).
export function mapWorldDir(
  areas: ReadonlyArray<AreaRecord>,
  region: Pick<RegionSource, "gameWorld">,
): string | undefined {
  const first = areas.find(
    (area) => area.worldFound && posix.basename(area.worldPath, ".w2w") === region.gameWorld,
  );
  return first === undefined ? undefined : posix.basename(posix.dirname(first.worldPath));
}

// In `worldDir`'s layers (all when undefined): the nests, and the encounters whose spawn trees put
// a creature `join` names to work. `trees` are the spawn trees that define one (`spawnTreesFor`).
export function createMonsterCollector(
  game: Game,
  join: JoinTemplate,
  trees: ReadonlySet<string>,
  hidden: ReadonlyArray<string>,
  worldDir?: string,
): MonsterCollector {
  const walk = createEncounterWalker(
    game,
    (template) => join(template) !== undefined,
    trees,
    hidden,
  );
  let found = 0;
  let otherWorld = 0;
  const encounters: Array<EncounterSpawn> = [];
  const nests: Array<NestLink> = [];
  // As `worldLayers` tells a layer's world.
  const inWorld = (path: string): boolean =>
    worldDir === undefined || `/${path}`.includes(`/levels/${worldDir}/`);
  const visitor: LayerVisitor = (entities, layer) => {
    let resource: Resource | undefined;
    if (!inWorld(layer.entry.path)) {
      const count = entities.filter((entity) => entity.className === ENCOUNTER_CLASS).length;
      found += count;
      otherWorld += count;
      return;
    }
    for (const entity of entities) {
      if (entity.className === NEST_CLASS) {
        const fields = storedFields(entity.layer, `chunk ${entity.chunk}`, entity.properties);
        const tag = fields.string("linkedEncounterTag");
        nests.push({
          position: positionOf(entity),
          encounterGuid: guidOrNone(fields.struct("linkedEncounterHandle")?.string("guid")),
          encounterTag: tag === "" ? undefined : tag,
        });
      }
      if (entity.className !== ENCOUNTER_CLASS) continue;
      found++;
      resource ??= parseResource(game.read(layer.entry.path), layer.entry.path);
      const walked = walk(entity, resource);
      if (walked === undefined) continue;
      if (walked.creatures.length === 0 && walked.unnamed.length === 0) continue;
      encounters.push({
        source: {
          _tag: "Encounter",
          bundle: entity.bundle,
          depotPath: entity.layer,
          chunk: entity.chunk,
        },
        guid: entity.guid,
        idTag: guidOrNone(walked.fields.struct("idTag")?.string("guid")),
        tags: entity.tags,
        position: positionOf(entity),
        across: areaAcross(entity),
        conditions: walked.conditions,
        creatures: walked.creatures,
        unnamed: walked.unnamed.map(({ definition }) => definition),
      });
    }
  };
  return {
    visitor,
    found: () => found,
    otherWorld: () => otherWorld,
    encounters: () => encounters,
    nests: () => nests,
  };
}

// The nest pin under each nest: the nearest nest pin within `NEST_METRES`, as containers own theirs.
function nestPinOf(nest: NestLink, pins: ReadonlyArray<Feature>): FeatureId | undefined {
  const { position } = nest;
  if (position === undefined) return undefined;
  const near = pins
    .map((pin) => ({
      pin,
      distance: Math.hypot(pin.position.x - position.x, pin.position.y - position.y),
    }))
    .filter(({ distance }) => distance <= NEST_METRES)
    .toSorted(
      Order.combine(
        Order.mapInput(
          Order.Number,
          (each: { readonly pin: Feature; readonly distance: number }) => each.distance,
        ),
        Order.mapInput(Order.String, (each: { readonly pin: Feature }) => each.pin.id),
      ),
    );
  return near[0]?.pin.id;
}

export interface EncounterDrafts {
  readonly drafts: ReadonlyArray<SpawnDraft>;
  readonly noPosition: number;
  // The nests of the region: linked to a spawn and under a nest pin, or why not.
  readonly nests: { readonly linked: number; readonly noSpawn: number; readonly noPin: number };
}

// Spawn drafts of the encounters: one per encounter with a position, linked to the nest pin whose
// nest names it by `idTag` GUID, else by tag (monsters plan, section 1.3).
export function encounterDrafts(
  encounters: ReadonlyArray<EncounterSpawn>,
  nests: ReadonlyArray<NestLink>,
  features: ReadonlyArray<Feature>,
): EncounterDrafts {
  const pins = features.filter((feature) => NEST_PIN_TYPES.has(feature.pinType));
  const byIdTag = new Map<string, EncounterSpawn>();
  const byTag = new Map<string, EncounterSpawn>();
  for (const encounter of encounters) {
    if (encounter.idTag !== undefined && !byIdTag.has(encounter.idTag)) {
      byIdTag.set(encounter.idTag, encounter);
    }
    for (const tag of encounter.tags) if (!byTag.has(tag)) byTag.set(tag, encounter);
  }
  const nestOf = new Map<EncounterSpawn, FeatureId>();
  const counts = { linked: 0, noSpawn: 0, noPin: 0 };
  for (const nest of nests) {
    const encounter =
      (nest.encounterGuid === undefined ? undefined : byIdTag.get(nest.encounterGuid)) ??
      (nest.encounterTag === undefined ? undefined : byTag.get(nest.encounterTag));
    const pin = nestPinOf(nest, pins);
    if (encounter === undefined) counts.noSpawn++;
    else if (pin === undefined) counts.noPin++;
    else {
      counts.linked++;
      const known = nestOf.get(encounter);
      if (known === undefined || pin < known) nestOf.set(encounter, pin);
    }
  }
  let noPosition = 0;
  const drafts = encounters.flatMap((encounter): ReadonlyArray<SpawnDraft> => {
    if (encounter.position === undefined) {
      noPosition++;
      return [];
    }
    return [
      {
        kind: "Encounter",
        tag:
          encounter.tags[0] ??
          (encounter.guid === "" ? String(encounter.source.chunk) : encounter.guid),
        position: encounter.position,
        across: encounter.across ?? 0,
        creatures: [
          ...encounter.creatures.map(({ definition }) => definition),
          ...encounter.unnamed,
        ].map(({ template, limit }) => ({ template, limit })),
        // A creature no node names has no path of its own: the encounter's conditions alone.
        phases:
          encounter.creatures.length === 0
            ? [{ conditions: encounter.conditions, slot: undefined }]
            : encounter.creatures.flatMap(({ occurrences }) =>
                occurrences.map(({ conditions, slot }) => ({
                  conditions: [...encounter.conditions, ...conditions],
                  slot,
                })),
              ),
        nest: nestOf.get(encounter),
        source: encounter.source,
      },
    ];
  });
  return { drafts, noPosition, nests: counts };
}

const keyOf = (value: unknown): string => JSON.stringify(value);

const distinct = <T>(values: ReadonlyArray<T>): ReadonlyArray<T> => {
  const seen = new Set<string>();
  return values.filter((value) => {
    const key = keyOf(value);
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
};

// The phase a pin shows: proven for a new game first, then the most neutral names, then the fewest
// conditions; the merchants' default phase without the place (docs/data-sources.md, Merchants).
function defaultPhase(phases: ReadonlyArray<SpawnPhase>): SpawnPhase | undefined {
  const rank = (phase: SpawnPhase): ReadonlyArray<number> => [
    availabilityOf(phase.conditions) === "new-game" ? 0 : 1,
    nameClass(phase.conditions),
    phase.conditions.length,
  ];
  return phases.toSorted((a, b) => {
    const [left, right] = [rank(a), rank(b)];
    for (const [index, value] of left.entries()) {
      const other = right[index] ?? 0;
      if (value !== other) return value - other;
    }
    return 0;
  })[0];
}

// One entry per joined entry in creature order: the templates' level range and their summed
// `totalSpawnLimit`, when every creature of the entry stores one.
function entriesOf(
  creatures: ReadonlyArray<SpawnCreature>,
  join: JoinTemplate,
): ReadonlyArray<MonsterSpawnEntry> {
  const groups = new Map<
    string,
    Array<{ readonly level: number; readonly limit: number | undefined }>
  >();
  for (const creature of creatures) {
    const joined = join(creature.template);
    if (joined === undefined) continue;
    groups.set(joined.entry, [
      ...(groups.get(joined.entry) ?? []),
      { level: joined.level, limit: creature.limit },
    ]);
  }
  return [...groups].map(([entry, members]) => {
    const levels = members.map(({ level }) => Math.max(0, Math.round(level)));
    const [level, levelMax] = [Math.min(...levels), Math.max(...levels)];
    const limits = members.map(({ limit }) => limit);
    const limit = limits.every((each) => each !== undefined)
      ? limits.reduce<number>((sum, each) => sum + (each ?? 0), 0)
      : undefined;
    return {
      entry: decodeBestiaryId(entry),
      level,
      ...(levelMax > level ? { levelMax } : {}),
      ...(limit === undefined ? {} : { limit }),
    };
  });
}

const sourceOrder = Order.combine(
  Order.mapInput(Order.String, (source: MonsterSource) => source.depotPath),
  Order.mapInput(Order.Number, (source: MonsterSource) => source.chunk),
);

export interface ResolvedSpawns {
  readonly spawns: ReadonlyArray<MonsterSpawn>;
  // Drafts that share kind and tag, numbered `~n` in source order.
  readonly collisions: ReadonlyArray<{
    readonly kind: string;
    readonly tag: string;
    readonly ids: ReadonlyArray<FeatureId>;
  }>;
}

// The region's spawns from the drafts of every source, sorted by ID. A draft none of whose
// creatures joins is dropped.
export function resolveSpawns(
  region: RegionId,
  drafts: ReadonlyArray<SpawnDraft>,
  join: JoinTemplate,
  floorAt: ((position: WorldPosition) => FloorId | undefined) | undefined,
): ResolvedSpawns {
  const records = drafts.flatMap((draft) => {
    const [first, ...rest] = entriesOf(draft.creatures, join);
    if (first === undefined) return [];
    const phase = defaultPhase(draft.phases);
    const conditions = distinct(phase?.conditions ?? []);
    const slot = phase?.slot;
    const timed: ReadonlyArray<MonsterCondition> =
      slot === undefined || slot.begin === slot.end
        ? []
        : [{ _tag: "TimeSlot", begin: slot.begin, end: slot.end }];
    const floorId = floorAt?.(draft.position);
    return [
      {
        draft,
        spawn: {
          position: draft.position,
          ...(floorId === undefined ? {} : { floorId }),
          across: Math.round(draft.across / ROUND_ACROSS) * ROUND_ACROSS,
          entries: [first, ...rest] as const,
          conditions: [...conditions, ...timed],
          availability: availabilityOf(conditions),
          ...(draft.nest === undefined ? {} : { nest: draft.nest }),
          expansion: expansionOf(draft.source.depotPath),
          source: draft.source,
        } satisfies Omit<MonsterSpawn, "id">,
      },
    ];
  });
  const groups = new Map<string, Array<(typeof records)[number]>>();
  for (const record of records) {
    const key = `${record.draft.kind}/${encodeTag(record.draft.tag)}`;
    groups.set(key, [...(groups.get(key) ?? []), record]);
  }
  const spawns: Array<MonsterSpawn> = [];
  const collisions: Array<ResolvedSpawns["collisions"][number]> = [];
  for (const [key, group] of groups) {
    const base = `${region}/${key}`;
    const numbered = group
      .toSorted(
        Order.mapInput(sourceOrder, (record: (typeof group)[number]) => record.draft.source),
      )
      .map((record, index) => ({
        id: decodeFeatureId(group.length > 1 ? `${base}~${index + 1}` : base),
        ...record.spawn,
      }));
    spawns.push(...numbered);
    const { kind, tag } = group[0]!.draft;
    if (group.length > 1) collisions.push({ kind, tag, ids: numbered.map(({ id }) => id) });
  }
  return {
    spawns: spawns.toSorted(Order.mapInput(Order.String, (spawn: MonsterSpawn) => spawn.id)),
    collisions: collisions.toSorted(
      Order.combine(
        Order.mapInput(
          Order.String,
          (each: { readonly kind: string; readonly tag: string }) => each.kind,
        ),
        Order.mapInput(Order.String, (each: { readonly tag: string }) => each.tag),
      ),
    ),
  };
}

// Writes the region's `monsters.<hash>.json` and its `monster-spawns` and `monster-nests` rows.
export function buildMonsters(
  context: Pick<ExtractContext, "coverage">,
  region: RegionId,
  regionDir: string,
  input: {
    readonly collector: MonsterCollector;
    readonly features: ReadonlyArray<Feature>;
    readonly join: JoinTemplate;
    readonly floorAt: ((position: WorldPosition) => FloorId | undefined) | undefined;
  },
): { readonly file: string; readonly spawns: ReadonlyArray<MonsterSpawn> } {
  const { collector, join } = input;
  const encounters = encounterDrafts(collector.encounters(), collector.nests(), input.features);
  const { spawns, collisions } = resolveSpawns(region, encounters.drafts, join, input.floorAt);
  const found = collector.found();
  context.coverage.source({
    family: "monster-spawns",
    region,
    found,
    emitted: spawns.length,
    skipped: [
      {
        reason: "no creature joins a bestiary entry",
        count: found - collector.otherWorld() - collector.encounters().length,
      },
      { reason: "in another world of the region than the map's", count: collector.otherWorld() },
      { reason: "no position", count: encounters.noPosition },
    ],
  });
  const { nests } = encounters;
  context.coverage.source({
    family: "monster-nests",
    region,
    found: nests.linked + nests.noSpawn + nests.noPin,
    emitted: nests.linked,
    skipped: [
      { reason: "links no spawn", count: nests.noSpawn },
      { reason: "no nest pin", count: nests.noPin },
    ],
  });
  for (const { kind, tag, ids } of collisions) {
    context.coverage.collision({ region, kind, sourceTag: tag, ids });
  }
  return { file: writeMonsters(region, regionDir, spawns), spawns };
}

// Each entry's spawns per region, for `BestiaryEntry.regions`: regions in the order given.
export function entryRegions(
  byRegion: ReadonlyArray<{
    readonly region: RegionId;
    readonly spawns: ReadonlyArray<MonsterSpawn>;
  }>,
): ReadonlyMap<string, ReadonlyArray<{ readonly region: RegionId; readonly spawns: number }>> {
  const counts = new Map<string, Array<{ readonly region: RegionId; spawns: number }>>();
  for (const { region, spawns } of byRegion) {
    for (const spawn of spawns) {
      for (const entry of new Set(spawn.entries.map(({ entry }) => entry))) {
        const rows = counts.get(entry) ?? [];
        const row = rows.find((each) => each.region === region);
        if (row === undefined) rows.push({ region, spawns: 1 });
        else row.spawns++;
        counts.set(entry, rows);
      }
    }
  }
  return counts;
}
