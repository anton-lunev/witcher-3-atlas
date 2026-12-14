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
  type ItemId,
  type LootTableId,
  type MonsterSpawnEntry,
  type RegionId,
  type SpawnResistance,
  WorldPosition,
} from "../../src/data/schema.ts";
import { writeMonsters } from "./bestiary.ts";
import type { SpawnFacts } from "./bestiary-rule.ts";
import { type MonsterTraits, RESISTANCE_ORDER, isLiveTemplate } from "./monster-traits.ts";
import { NEST_CLASS, NEST_METRES, NEST_PIN_TYPES } from "./containers.ts";
import { type Resource, readResource } from "./cr2w.ts";
import type { Game } from "./game.ts";
import { hiddenAtStart } from "./collectibles.ts";
import { encodeTag } from "./ids.ts";
import type { LayerEntity, LayerVisitor } from "./layers.ts";
import {
  type CommunityMerchant,
  type PhasePlaces,
  availabilityOf,
  medoid,
  nameClass,
  phaseWorlds,
  placeCommunityPhase,
} from "./merchants.ts";
import { questCode } from "./quest-starts.ts";
import type { TagIndex, TaggedPlace } from "./quests.ts";
import { type AreaRecord, type RegionSource, expansionOf } from "./regions.ts";
import type { ExtractContext } from "./run.ts";
import {
  ENCOUNTER_CLASS,
  type Definition,
  type LevelChange,
  type Occurrence,
  type Slot,
  type WalkedCreature,
  createEncounterWalker,
} from "./spawn-tree.ts";
import { storedFields } from "./stored-fields.ts";

// The monsters' spawns (docs/superpowers/plans/2026-12-11-monsters.md, section 1; docs/data-sources.md,
// Monsters). A source (encounters, communities) turns into `SpawnDraft`s; `resolveSpawns`
// joins their creatures to the bestiary and gives IDs, conditions and floors.

// What the bestiary's kill rule gives a template: its entry's GUID and its base level, absent when
// a quest sets it at run time; `levelWith` the level after a spawn's level initializer.
export interface MonsterJoin {
  readonly entry: string;
  readonly level: number | undefined;
  readonly peaceful?: (spawn: SpawnFacts) => boolean;
  readonly levelWith?:
    | ((change: LevelChange | undefined, spawn: SpawnFacts) => number | undefined)
    | undefined;
  // The template's traits and its level bonuses after a level change (docs/data-sources.md,
  // Monster traits); absent in joins that know only the level.
  readonly traits?: MonsterTraits | undefined;
  readonly bonusesWith?: ((change: LevelChange | undefined) => number | undefined) | undefined;
  readonly levelFakeAddon?: number | undefined;
}

export type JoinTemplate = (template: string) => MonsterJoin | undefined;

const AREA_CLASS = "CTriggerAreaComponent";
const ACTION_POINT_CLASS = "CActionPoint";
const COMMUNITY_SUFFIX = ".w2comm";
const NO_GUID = "00000000-00000000-00000000-00000000";
const ROUND_ACROSS = 10;
const GUARDIAN_METRES = 50;
const GUARDIAN_SPREAD_METRES = 10;
// A fact a quest sets once a deed of it is over (docs/data-sources.md, Monsters, Guarded Treasure).
const DONE_FACT = /_(?:completed|done|finished)(?:_|$)/;

const decodePosition = Schema.decodeSync(WorldPosition);
const decodeFeatureId = Schema.decodeSync(FeatureId);
const decodeBestiaryId = Schema.decodeSync(BestiaryId);

export interface SpawnCreature {
  readonly template: string;
  readonly limit: number | undefined;
  readonly tags?: ReadonlyArray<string> | undefined;
  readonly attitudeGroups?: ReadonlyArray<string | undefined> | undefined;
  // The level initializer of the creature's entries; "Mixed" when they disagree.
  readonly level?: LevelChange | "Mixed" | undefined;
}

// The one level change every occurrence of a creature makes, "Mixed" when they differ.
function levelOfOccurrences(
  occurrences: ReadonlyArray<Occurrence>,
): LevelChange | "Mixed" | undefined {
  const keys = new Set(occurrences.map(({ level }) => JSON.stringify(level ?? null)));
  if (keys.size > 1) return "Mixed";
  return occurrences[0]?.level;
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
  readonly guardBox?: AreaBox;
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
  // The trigger area's box, in which its creatures' guard areas are looked for.
  readonly box: AreaBox | undefined;
  readonly conditions: ReadonlyArray<MerchantCondition>;
  readonly creatures: ReadonlyArray<WalkedCreature>;
  // Joined definitions of the encounter or its included trees that no node of the tree names.
  readonly unnamed: ReadonlyArray<{ readonly name: string; readonly definition: Definition }>;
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
  // The map's world folder; undefined when every world of the region is read.
  readonly worldDir: string | undefined;
  // The `CActionPoint`s of the layers the communities' actions name, by lower-case depot path.
  readonly actionPoints: () => ReadonlyMap<string, ReadonlyArray<TaggedPlace>>;
  // The tagged entities with an area, by tag, in layer path and chunk order.
  readonly guardAreas: () => ReadonlyMap<string, ReadonlyArray<GuardAreaPlace>>;
}

const positionOf = (entity: LayerEntity): WorldPosition | undefined =>
  entity.transform.positionStored ? decodePosition(entity.transform.position) : undefined;

const guidOrNone = (guid: string | undefined): string | undefined =>
  guid === undefined || guid === "" || guid === NO_GUID ? undefined : guid;

// An area's `boundingBox` across X and Y, which the game stores in world metres.
export interface AreaBox {
  readonly minX: number;
  readonly minY: number;
  readonly maxX: number;
  readonly maxY: number;
}

// The box of the entity's first component of a class `classes` names.
function areaBoxOf(entity: LayerEntity, classes: ReadonlySet<string>): AreaBox | undefined {
  const area = entity.components.find((chunk) => classes.has(chunk.className));
  if (area === undefined) return undefined;
  const box = storedFields(entity.layer, `chunk ${area.index}`, area.properties).struct(
    "boundingBox",
  );
  const min = box?.struct("Min");
  const max = box?.struct("Max");
  if (min === undefined || max === undefined) return undefined;
  return {
    minX: min.finite("X") ?? 0,
    minY: min.finite("Y") ?? 0,
    maxX: max.finite("X") ?? 0,
    maxY: max.finite("Y") ?? 0,
  };
}

const acrossOf = (box: AreaBox): number => Math.hypot(box.maxX - box.minX, box.maxY - box.minY);

const TRIGGER_AREAS: ReadonlySet<string> = new Set([AREA_CLASS]);
// A guard area is found by its entity's tag; the entity holds a plain or a trigger area.
const GUARD_AREAS: ReadonlySet<string> = new Set(["CAreaComponent", AREA_CLASS]);

// A tagged entity with an area, where an encounter's creatures may guard.
export interface GuardAreaPlace {
  readonly position: WorldPosition;
  readonly box: AreaBox;
  readonly depotPath: string;
  readonly chunk: number;
}

// As `worldLayers` tells a layer's world; every world when `worldDir` is undefined.
const inWorldDir = (worldDir: string | undefined, depotPath: string): boolean =>
  worldDir === undefined || `/${depotPath}`.includes(`/levels/${worldDir}/`);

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

// In `worldDir`'s layers (all when undefined): the nests, the encounters whose spawn trees put a
// creature `join` names to work, and the action points of the layers `communities` name. `trees` are
// the spawn trees that define one (`spawnTreesFor`).
export function createMonsterCollector(
  game: Game,
  join: JoinTemplate,
  trees: ReadonlySet<string>,
  hidden: ReadonlyArray<string>,
  worldDir?: string,
  communities: ReadonlyArray<CommunityMerchant> = [],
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
  const named = new Set(
    communities.flatMap((community) =>
      community.phases.flatMap((phase) => phase.slots.flatMap((slot) => slot.layers)),
    ),
  );
  const points = new Map<string, Array<TaggedPlace>>();
  const guardAreas = new Map<string, Array<GuardAreaPlace>>();
  const visitor: LayerVisitor = (entities, layer) => {
    let resource: Resource | undefined;
    if (!inWorldDir(worldDir, layer.entry.path)) {
      const count = entities.filter((entity) => entity.className === ENCOUNTER_CLASS).length;
      found += count;
      otherWorld += count;
      return;
    }
    const path = layer.entry.path.toLowerCase();
    for (const entity of entities) {
      if (entity.tags.length > 0) {
        const box = areaBoxOf(entity, GUARD_AREAS);
        const position = positionOf(entity);
        if (box !== undefined && position !== undefined) {
          for (const tag of new Set(entity.tags)) {
            guardAreas.set(tag, [
              ...(guardAreas.get(tag) ?? []),
              { position, box, depotPath: entity.layer, chunk: entity.chunk },
            ]);
          }
        }
      }
      if (entity.className === ACTION_POINT_CLASS && named.has(path)) {
        const position = positionOf(entity);
        if (position !== undefined) {
          points.set(path, [
            ...(points.get(path) ?? []),
            { position, bundle: entity.bundle, depotPath: entity.layer, chunk: entity.chunk },
          ]);
        }
      }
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
      resource ??= readResource(game, layer.entry.path);
      const walked = walk(entity, resource);
      if (walked === undefined) continue;
      if (walked.creatures.length === 0 && walked.unnamed.length === 0) continue;
      const box = areaBoxOf(entity, TRIGGER_AREAS);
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
        across: box === undefined ? undefined : acrossOf(box),
        box,
        conditions: walked.conditions,
        creatures: walked.creatures,
        unnamed: walked.unnamed,
      });
    }
  };
  return {
    visitor,
    found: () => found,
    otherWorld: () => otherWorld,
    encounters: () => encounters,
    nests: () => nests,
    worldDir,
    actionPoints: () => points,
    guardAreas: () => guardAreas,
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
  // Creature occurrences that name a guard area: placed at it, or no such area in the encounter's.
  readonly guardAreas: { readonly placed: number; readonly notInArea: number };
}

// Per encounter with a position: a draft per guard area its creatures stand in, one at its position
// for the rest; each linked to the nest pin whose nest names it (monsters plan, sections 1.2, 1.3).
export function encounterDrafts(
  encounters: ReadonlyArray<EncounterSpawn>,
  nests: ReadonlyArray<NestLink>,
  features: ReadonlyArray<Feature>,
  guardAreas: ReadonlyMap<string, ReadonlyArray<GuardAreaPlace>> = new Map(),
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
  const areas = { placed: 0, notInArea: 0 };
  type Listed = { readonly name: string; readonly definition: Definition };
  const byDefinitionName: Order.Order<Listed> = Order.combine(
    Order.mapInput(Order.String, (creature: Listed) => creature.name),
    Order.mapInput(Order.String, (creature: Listed) => creature.definition.spawnTree ?? ""),
  );
  // Named and unnamed together, by definition name: the pin uses the first entry.
  const creaturesOf = (
    creatures: ReadonlyArray<WalkedCreature>,
    unnamed: ReadonlyArray<Listed>,
  ): ReadonlyArray<SpawnCreature> =>
    [
      ...creatures.map(({ name, definition, occurrences }) => ({
        name,
        definition,
        level: levelOfOccurrences(occurrences),
        attitudeGroups: occurrences.map(({ attitudeGroup }) => attitudeGroup),
      })),
      ...unnamed.map(({ name, definition }) => ({
        name,
        definition,
        level: undefined,
        attitudeGroups: [],
      })),
    ]
      .toSorted(byDefinitionName)
      .map(({ definition, level, attitudeGroups }) => ({
        template: definition.template,
        limit: definition.limit,
        ...(definition.tags.length === 0 ? {} : { tags: definition.tags }),
        ...(attitudeGroups.every((group) => group === undefined) ? {} : { attitudeGroups }),
        ...(level === undefined ? {} : { level }),
      }));
  const drafts = encounters.flatMap((encounter): ReadonlyArray<SpawnDraft> => {
    const { position } = encounter;
    if (position === undefined) {
      noPosition++;
      return [];
    }
    const placeOf = (tag: string | undefined): GuardAreaPlace | undefined => {
      if (tag === undefined) return undefined;
      const place = guardAreaIn(guardAreas.get(tag) ?? [], encounter.box, position);
      if (place === undefined) areas.notInArea++;
      else areas.placed++;
      return place;
    };
    // The encounter's own place first (key ""), then each guard area in tree order.
    const groups = new Map<
      string,
      {
        readonly tag: string;
        readonly place: GuardAreaPlace | undefined;
        readonly creatures: Map<string, WalkedCreature>;
      }
    >();
    const groupOf = (tag: string | undefined, place: GuardAreaPlace | undefined) => {
      const key = place === undefined ? "" : `${place.depotPath}#${place.chunk}`;
      const known = groups.get(key) ?? { tag: tag ?? "", place, creatures: new Map() };
      groups.set(key, known);
      return known.creatures;
    };
    groupOf(undefined, undefined);
    for (const creature of encounter.creatures) {
      for (const occurrence of creature.occurrences) {
        const place = placeOf(occurrence.guardArea);
        const creatures = groupOf(occurrence.guardArea, place);
        const key = `${creature.name}\u0000${creature.definition.spawnTree ?? ""}`;
        const known = creatures.get(key) ?? { ...creature, occurrences: [] };
        known.occurrences.push(occurrence);
        creatures.set(key, known);
      }
    }
    return [...groups.values()].flatMap(({ tag, place, creatures }): ReadonlyArray<SpawnDraft> => {
      const named = [...creatures.values()];
      const unnamed = place === undefined ? encounter.unnamed : [];
      if (named.length === 0 && unnamed.length === 0) return [];
      return [
        {
          kind: "Encounter",
          tag:
            place === undefined
              ? (encounter.tags[0] ??
                (encounter.guid === "" ? String(encounter.source.chunk) : encounter.guid))
              : tag,
          position: place?.position ?? position,
          across: place === undefined ? (encounter.across ?? 0) : acrossOf(place.box),
          ...(place === undefined ? {} : { guardBox: place.box }),
          creatures: creaturesOf(named, unnamed),
          // A creature no node names has no path of its own: the encounter's conditions alone.
          phases:
            named.length === 0
              ? [{ conditions: encounter.conditions, slot: undefined }]
              : named.flatMap(({ occurrences }) =>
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
  });
  return { drafts, noPosition, nests: counts, guardAreas: areas };
}

const contains = (box: AreaBox, { x, y }: WorldPosition): boolean =>
  x >= box.minX && x <= box.maxX && y >= box.minY && y <= box.maxY;

// Only inside the encounter's box, as `findAreasInEncounter` says: `lw_ga_*` tags repeat in every
// living-world encounter. The nearest wins, then layer path and chunk order.
function guardAreaIn(
  places: ReadonlyArray<GuardAreaPlace>,
  box: AreaBox | undefined,
  position: WorldPosition,
): GuardAreaPlace | undefined {
  if (box === undefined) return undefined;
  const distance = (place: GuardAreaPlace): number =>
    Math.hypot(place.position.x - position.x, place.position.y - position.y);
  return places
    .filter((place) => contains(box, place.position))
    .toSorted(
      Order.combineAll([
        Order.mapInput(Order.Number, distance),
        Order.mapInput(Order.String, (place: GuardAreaPlace) => place.depotPath),
        Order.mapInput(Order.Number, (place: GuardAreaPlace) => place.chunk),
      ]),
    )[0];
}

const keyOf = (value: unknown): string => JSON.stringify(value);

export interface CommunityDrafts {
  readonly drafts: ReadonlyArray<SpawnDraft>;
  // The phases of the communities' joined entries that belong to the region: placed, or why not.
  readonly phases: {
    readonly placed: number;
    readonly unplaced: number;
    readonly otherWorld: number;
    readonly none: number;
  };
}

// The spawn point among `places` nearest the phase's cached position, else their medoid.
function spawnPointOf(
  places: ReadonlyArray<TaggedPlace>,
  cached: WorldPosition | undefined,
): TaggedPlace | undefined {
  if (cached === undefined) return medoid(places);
  const distance = (place: TaggedPlace): number =>
    Math.hypot(place.position.x - cached.x, place.position.y - cached.y);
  return places.reduce<TaggedPlace | undefined>(
    (best, place) => (best === undefined || distance(place) < distance(best) ? place : best),
    undefined,
  );
}

// Spawn drafts of the community entries whose entity joins (docs/data-sources.md, Monsters,
// Communities): each phase placed as the merchants place it, else at its spawn points when its worlds
// are the region's or unknown; one draft per entry and place, its phases the story phases there.
// Only `mapWorld` places (every world of the region when undefined), as for encounters.
export function communityDrafts(
  communities: ReadonlyArray<CommunityMerchant>,
  region: PhasePlaces,
  worlds: { readonly mapWorld: string | undefined; readonly regionWorlds: ReadonlyArray<string> },
): CommunityDrafts {
  const { mapWorld, regionWorlds } = worlds;
  const here = (world: string): boolean =>
    mapWorld === undefined ? regionWorlds.includes(world) : world === mapWorld;
  const input: PhasePlaces = {
    ...region,
    places: {
      find: (tag) =>
        region.places.find(tag).filter(({ depotPath }) => inWorldDir(mapWorld, depotPath)),
    },
  };
  const entries = new Map<string, Array<CommunityMerchant>>();
  for (const community of communities) {
    const key = `${community.source.depotPath}#${community.source.entry}`;
    entries.set(key, [...(entries.get(key) ?? []), community]);
  }
  const counts = { placed: 0, unplaced: 0, otherWorld: 0, none: 0 };
  const drafts = [...entries.values()].flatMap((members): ReadonlyArray<SpawnDraft> => {
    const first = members[0]!;
    const places = new Map<
      string,
      {
        readonly position: WorldPosition;
        readonly phases: Array<SpawnPhase>;
        readonly quantities: Array<number | undefined>;
        readonly groups: Array<string | undefined>;
      }
    >();
    for (const phase of first.phases) {
      const worlds = phaseWorlds(first, phase);
      // A phase of another world never borrows a place here, though its tags may repeat in the map's.
      if (worlds.length > 0 && !worlds.some(here)) {
        if (worlds.some((world) => regionWorlds.includes(world))) counts.otherWorld++;
        continue;
      }
      const placed = placeCommunityPhase(input, first, phase, here);
      let position: WorldPosition | undefined;
      let conditions: ReadonlyArray<MerchantCondition> = [];
      if (placed?.location._tag === "ActionPoint" || placed?.location._tag === "Cached") {
        position = placed.location.position;
        conditions = placed.conditions;
      } else {
        const point = spawnPointOf(
          phase.spawnTags.flatMap((tag) => input.places.find(tag)),
          phase.cached,
        );
        if (point !== undefined) {
          position = point.position;
          conditions = [
            ...phase.names.map((name) => ({ _tag: "StoryPhase" as const, phase: name })),
            ...(hiddenAtStart(point.depotPath, input.hidden)
              ? [{ _tag: "HiddenLayer" as const, layer: point.depotPath }]
              : []),
          ];
        }
      }
      if (position === undefined) {
        if (worlds.length > 0) counts.unplaced++;
        continue;
      }
      // Wave files hold slots of quantity 0, which spawn nobody.
      if (phase.quantity === 0) {
        counts.none++;
        continue;
      }
      counts.placed++;
      const key = keyOf(position);
      const known = places.get(key) ?? { position, phases: [], quantities: [], groups: [] };
      known.phases.push({ conditions, slot: undefined });
      known.quantities.push(phase.quantity);
      known.groups.push(phase.attitudeGroup);
      places.set(key, known);
    }
    return [...places.values()].map(({ position, phases, quantities, groups }) => {
      const limit = quantities.every((quantity) => quantity !== undefined)
        ? Math.max(...quantities.map((quantity) => quantity ?? 0))
        : undefined;
      return {
        kind: "Community",
        tag: posix.basename(first.source.depotPath, COMMUNITY_SUFFIX),
        position,
        across: 0,
        // The entity's own initializer, else each phase's here.
        creatures: members.map(({ template, spawnTags, attitudeGroup }) => {
          const attitudeGroups = groups.map((group) => attitudeGroup ?? group);
          return {
            template,
            limit,
            ...(spawnTags.length === 0 ? {} : { tags: spawnTags }),
            ...(attitudeGroups.every((group) => group === undefined) ? {} : { attitudeGroups }),
          };
        }),
        phases,
        nest: undefined,
        source: first.source,
      };
    });
  });
  return { drafts, phases: counts };
}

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

// One template a spawn places for an entry: its shown level without `levelFakeAddon` and its level
// bonuses, for the entry's level range and resistances.
export interface Placement {
  readonly entry: string;
  readonly template: string;
  readonly level: number | undefined;
  readonly bonuses: number | undefined;
  // From a world-layer encounter, not a community.
  readonly encounter: boolean;
}

interface Member {
  readonly template: string;
  readonly joined: MonsterJoin;
  readonly level: number | undefined;
  readonly peaceful: boolean;
  readonly bonuses: number | undefined;
  readonly limit: number | undefined;
}

const intersect = <T>(lists: ReadonlyArray<ReadonlyArray<T>>): ReadonlyArray<T> =>
  (lists[0] ?? []).filter((each) => lists.every((list) => list.includes(each)));

// Unknown levels exclude a member from scaling ranges only. Its fixed resistances still count.
function spawnTraits(
  members: ReadonlyArray<Member>,
  carried: (item: string) => ItemId | undefined,
): Partial<MonsterSpawnEntry> {
  const live = members.flatMap(({ template, joined, bonuses }) =>
    joined.traits !== undefined && isLiveTemplate(template, joined.traits)
      ? [{ traits: joined.traits, bonuses }]
      : [],
  );
  if (live.length === 0) return {};
  const healthTypes = new Set(live.map(({ traits }) => traits.healthType));
  const values = live.map(({ traits, bonuses }) => ({
    known: (type: SpawnResistance["type"]) => bonuses !== undefined || !traits.levelled.has(type),
    of: new Map(traits.resistances(bonuses).map(({ type, value }) => [type, value])),
  }));
  const types = [...new Set(values.flatMap(({ of }) => [...of.keys()]))];
  const resistances = RESISTANCE_ORDER.filter((type) => types.includes(type)).flatMap(
    (type): ReadonlyArray<SpawnResistance> => {
      const known = values.filter((each) => each.known(type)).map(({ of }) => of.get(type) ?? 0);
      const [min, max] = [Math.min(...known), Math.max(...known)];
      if (known.length === 0 || (min === 0 && max === 0)) return [];
      return [{ type, value: min, ...(max > min ? { valueMax: max } : {}) }];
    },
  );
  const immunities = intersect(live.map(({ traits }) => traits.immunities));
  const carries = intersect(
    live.map(({ traits }) => traits.carried.flatMap((item) => carried(item) ?? [])),
  );
  const [healthType] = healthTypes;
  return {
    ...(healthTypes.size === 1 && healthType !== undefined ? { healthType } : {}),
    ...(live.some(({ traits }) => traits.flies) ? { flies: true } : {}),
    ...(resistances.length === 0 ? {} : { resistances }),
    ...(immunities.length === 0 ? {} : { immunities }),
    ...(carries.length === 0 ? {} : { carries: carries.toSorted(Order.String) }),
  };
}

// A template's shipped loot tables and those it always drops; undefined for a template with none.
export type SpawnDrops = (
  template: string,
) =>
  | { readonly tables: ReadonlyArray<LootTableId>; readonly certain: ReadonlySet<LootTableId> }
  | undefined;

// The tables the spawn's own templates name: the entry's drops can hold another kind's, such as the
// q502 forktail the kill rule counts as a wyvern (docs/data-sources.md, Bestiary, Drops).
function spawnDrops(
  members: ReadonlyArray<Member>,
  drops: SpawnDrops,
): Pick<MonsterSpawnEntry, "drops" | "uncertainDrops"> {
  const own = members.map(({ template }) => drops(template));
  const tables = [...new Set(own.flatMap((each) => each?.tables ?? []))].toSorted(Order.String);
  const uncertain = tables.filter((table) => own.some((each) => !each?.certain.has(table)));
  // An empty list keeps the card from falling back to other templates' tables.
  return { drops: tables, ...(uncertain.length === 0 ? {} : { uncertainDrops: uncertain }) };
}

// One entry per joined entry, in definition-name order: the templates' level range and their
// summed `totalSpawnLimit`, when every creature of the entry stores one, and their traits.
function entriesOf(
  creatures: ReadonlyArray<SpawnCreature>,
  join: JoinTemplate,
  carried: (item: string) => ItemId | undefined,
  drops: SpawnDrops | undefined,
): {
  readonly entries: ReadonlyArray<MonsterSpawnEntry>;
  readonly placements: ReadonlyArray<Omit<Placement, "encounter">>;
} {
  const groups = new Map<string, Array<Member>>();
  for (const creature of creatures) {
    const joined = join(creature.template);
    if (joined === undefined) continue;
    const change = creature.level;
    const spawn = { tags: creature.tags ?? [], attitudeGroups: creature.attitudeGroups };
    const level =
      change === "Mixed"
        ? undefined
        : joined.levelWith === undefined
          ? joined.level
          : joined.levelWith(change, spawn);
    const peaceful = level === undefined && joined.peaceful?.(spawn) === true;
    const bonuses = change === "Mixed" ? undefined : joined.bonusesWith?.(change);
    groups.set(joined.entry, [
      ...(groups.get(joined.entry) ?? []),
      { template: creature.template, joined, level, peaceful, bonuses, limit: creature.limit },
    ]);
  }
  const placements = [...groups.values()]
    .flat()
    .map(({ template, joined, level, bonuses }): Omit<Placement, "encounter"> => ({
      entry: joined.entry,
      template,
      level:
        level === undefined
          ? undefined
          : Math.max(0, Math.round(level - (joined.levelFakeAddon ?? 0))),
      bonuses,
    }));
  const entries = [...groups].map(([entry, members]) => {
    // Peaceful members count toward the limit. Only an unknown combat level invalidates the range.
    const combatants = members.filter(({ peaceful }) => !peaceful);
    const known = combatants.flatMap(({ level }) =>
      level === undefined ? [] : [Math.max(0, Math.round(level))],
    );
    const shown = known.length === combatants.length && known.length > 0;
    const [level, levelMax] = shown ? [Math.min(...known), Math.max(...known)] : [0, 0];
    const limits = members.map(({ limit }) => limit);
    const limit = limits.every((each) => each !== undefined)
      ? limits.reduce<number>((sum, each) => sum + (each ?? 0), 0)
      : undefined;
    return {
      entry: decodeBestiaryId(entry),
      ...(shown ? { level } : {}),
      ...(shown && levelMax > level ? { levelMax } : {}),
      ...(limit === undefined ? {} : { limit }),
      ...spawnTraits(members, carried),
      ...(drops === undefined ? {} : spawnDrops(members, drops)),
    };
  });
  return { entries, placements };
}

const sourceOrder = Order.combineAll<MonsterSource>([
  Order.mapInput(Order.String, (source) => source.depotPath),
  Order.mapInput(Order.Number, (source) =>
    source._tag === "Encounter" ? source.chunk : source.entry,
  ),
  Order.mapInput(Order.Number, (source) => (source._tag === "Community" ? source.entity : 0)),
]);

export interface ResolvedSpawns {
  readonly spawns: ReadonlyArray<MonsterSpawn>;
  // Every template the spawns place, for the entries' level ranges and traits.
  readonly placements: ReadonlyArray<Placement>;
  // Drafts that share kind and tag, numbered `~n` in source order.
  readonly collisions: ReadonlyArray<{
    readonly kind: string;
    readonly tag: string;
    readonly ids: ReadonlyArray<FeatureId>;
  }>;
}

type FloorAt = (position: WorldPosition) => FloorId | undefined;

export type GuardQuest = NonNullable<MonsterSpawn["guardQuest"]>;
// What a guardian's conditions say of one quest code: the layers or facts that say it.
export interface GuardClaim {
  readonly code: string;
  readonly when: GuardQuest["when"];
  readonly names: ReadonlyArray<string>;
}
// The one journal quest a claim names, with its title (`guardianQuestReader`).
export type QuestOfClaim = (claim: GuardClaim) => Omit<GuardQuest, "when"> | undefined;

// The quest a guardian's conditions tie it to: a layer of a quest's folder shows it only during
// that quest; a quest's fact that a deed is done, set, only after it. Anything else, or two
// quests or both timings, stays unsaid.
type OneClaim = Omit<GuardClaim, "names"> & { readonly name: string };

export function guardQuestOf(
  conditions: ReadonlyArray<MonsterCondition>,
  questOf: QuestOfClaim,
): GuardQuest | undefined {
  const claims = conditions.flatMap((condition): ReadonlyArray<OneClaim> => {
    if (condition._tag === "HiddenLayer") {
      const parts = condition.layer.split("/");
      const folder = parts.indexOf("quests");
      const code =
        folder < 0
          ? undefined
          : parts
              .slice(folder + 1)
              .map(questCode)
              .find((each) => each !== undefined);
      return code === undefined ? [] : [{ code, when: "during", name: condition.layer }];
    }
    if (condition._tag !== "Fact" || !DONE_FACT.test(condition.fact)) return [];
    const code = questCode(condition.fact);
    const set =
      (condition.operator === ">=" && condition.value >= 1) ||
      (condition.operator === ">" && condition.value >= 0) ||
      (condition.operator === "=" && condition.value >= 1);
    return code === undefined || !set ? [] : [{ code, when: "after", name: condition.fact }];
  });
  const [first] = claims;
  if (first === undefined) return undefined;
  if (claims.some(({ code, when }) => code !== first.code || when !== first.when)) return undefined;
  const quest = questOf({
    code: first.code,
    when: first.when,
    names: claims.map(({ name }) => name),
  });
  return quest === undefined ? undefined : { ...quest, when: first.when };
}

type GuardRecord = { readonly draft: SpawnDraft; readonly spawn: Pick<MonsterSpawn, "floorId"> };

// A wandering pack's wide area often covers a chest too: the guard area nearest the chest and any
// within `GUARDIAN_SPREAD_METRES` of it, else the nearest spawns within `GUARDIAN_METRES`.
function guardsOf(pin: Feature, candidates: ReadonlyArray<GuardRecord>): Array<GuardRecord> {
  // Squared, so equal distances stay equal ties.
  const squared = ({ draft: { position } }: GuardRecord): number =>
    (position.x - pin.position.x) ** 2 + (position.y - pin.position.y) ** 2;
  const containing = candidates.filter(
    ({ draft: { guardBox } }) => guardBox !== undefined && contains(guardBox, pin.position),
  );
  const pool =
    containing.length > 0
      ? containing
      : candidates.filter((candidate) => squared(candidate) <= GUARDIAN_METRES ** 2);
  const nearest = Math.min(...pool.map(squared));
  const limit =
    containing.length > 0 ? (Math.sqrt(nearest) + GUARDIAN_SPREAD_METRES) ** 2 : nearest;
  return pool.filter((candidate) => squared(candidate) <= limit);
}

function guardedTreasures(
  records: ReadonlyArray<GuardRecord>,
  pins: ReadonlyArray<Feature>,
  floorAt: FloorAt | undefined,
) {
  const links = new Map<SpawnDraft, [FeatureId, ...Array<FeatureId>]>();
  for (const pin of pins.toSorted(Order.mapInput(Order.String, (pin: Feature) => pin.id))) {
    const floorId = pin.floorId ?? floorAt?.(pin.position);
    const onFloor = (id: FloorId | undefined) =>
      records.filter(({ spawn }) => spawn.floorId === id);
    // The chest's own floor first; a guard area's spawn often has no floor where a chest on a ruin's
    // upper level has one.
    let guards = guardsOf(pin, onFloor(floorId));
    if (guards.length === 0 && floorId !== undefined) guards = guardsOf(pin, onFloor(undefined));
    for (const { draft } of guards) {
      const ids = links.get(draft);
      if (ids === undefined) links.set(draft, [pin.id]);
      else ids.push(pin.id);
    }
  }
  return links;
}

// The region's spawns from the drafts of every source, sorted by ID. A draft none of whose
// creatures joins is dropped.
export function resolveSpawns(
  region: RegionId,
  drafts: ReadonlyArray<SpawnDraft>,
  join: JoinTemplate,
  floorAt: FloorAt | undefined,
  carried: (item: string) => ItemId | undefined = () => undefined,
  drops?: SpawnDrops,
  treasures: ReadonlyArray<Feature> = [],
  questOf: QuestOfClaim = () => undefined,
): ResolvedSpawns {
  const placements: Array<Placement> = [];
  const records = drafts.flatMap((draft) => {
    const resolved = entriesOf(draft.creatures, join, carried, drops);
    const [first, ...rest] = resolved.entries;
    if (first === undefined) return [];
    const encounter = draft.source._tag === "Encounter";
    placements.push(...resolved.placements.map((placement) => ({ ...placement, encounter })));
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
  const guarded = guardedTreasures(records, treasures, floorAt);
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
      .map((record, index) => {
        const guards = guarded.get(record.draft);
        const guardQuest =
          guards === undefined ? undefined : guardQuestOf(record.spawn.conditions, questOf);
        return {
          id: decodeFeatureId(group.length > 1 ? `${base}~${index + 1}` : base),
          ...record.spawn,
          ...(guards === undefined ? {} : { guards }),
          ...(guardQuest === undefined ? {} : { guardQuest }),
        };
      });
    spawns.push(...numbered);
    const { kind, tag } = group[0]!.draft;
    if (group.length > 1) collisions.push({ kind, tag, ids: numbered.map(({ id }) => id) });
  }
  return {
    spawns: spawns.toSorted(Order.mapInput(Order.String, (spawn: MonsterSpawn) => spawn.id)),
    placements,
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

export function buildMonsters(
  context: Pick<ExtractContext, "coverage">,
  region: RegionId,
  regionDir: string,
  input: {
    readonly collector: MonsterCollector;
    readonly features: ReadonlyArray<Feature>;
    readonly join: JoinTemplate;
    readonly floorAt: FloorAt | undefined;
    // The community entries whose entity joins (`readCommunityMerchants`).
    readonly communities: ReadonlyArray<CommunityMerchant>;
    readonly places: Pick<TagIndex, "find">;
    readonly hidden: ReadonlyArray<string>;
    readonly worldDirs: ReadonlyArray<string>;
    // The carried items a body gives, as `carriedItems` keeps them.
    readonly carried?: (item: string) => ItemId | undefined;
    readonly drops?: SpawnDrops;
    readonly questOf?: QuestOfClaim;
  },
): {
  readonly file: string;
  readonly spawns: ReadonlyArray<MonsterSpawn>;
  readonly placements: ReadonlyArray<Placement>;
} {
  const { collector, join } = input;
  const encounters = encounterDrafts(
    collector.encounters(),
    collector.nests(),
    input.features,
    collector.guardAreas(),
  );
  const communities = communityDrafts(
    input.communities,
    { places: input.places, layerPoints: collector.actionPoints(), hidden: input.hidden },
    { mapWorld: collector.worldDir, regionWorlds: input.worldDirs },
  );
  const treasures = input.features.filter(({ pinType }) => pinType === "BossAndTreasure");
  const { spawns, collisions, placements } = resolveSpawns(
    region,
    [...encounters.drafts, ...communities.drafts],
    join,
    input.floorAt,
    input.carried,
    input.drops,
    treasures,
    input.questOf,
  );
  const guarded = new Set(spawns.flatMap(({ guards }) => guards ?? []));
  context.coverage.source({
    family: "monster-guardians",
    region,
    found: treasures.length,
    emitted: guarded.size,
    skipped: [
      {
        reason: `no guard area and no spawn within ${GUARDIAN_METRES} m`,
        count: treasures.length - guarded.size,
      },
    ],
  });
  const found = collector.found();
  // Encounters, not pins: one encounter gives a spawn per guard area.
  const fromEncounters = new Set(
    spawns.flatMap(({ source }) =>
      source._tag === "Encounter" ? [`${source.depotPath}#${source.chunk}`] : [],
    ),
  ).size;
  context.coverage.source({
    family: "monster-spawns",
    region,
    found,
    emitted: fromEncounters,
    skipped: [
      {
        reason: "no creature joins a bestiary entry",
        count: found - collector.otherWorld() - collector.encounters().length,
      },
      { reason: "in another world of the region than the map's", count: collector.otherWorld() },
      { reason: "no position", count: encounters.noPosition },
    ],
  });
  const { phases } = communities;
  context.coverage.source({
    family: "monster-community-phases",
    region,
    found: phases.placed + phases.unplaced + phases.otherWorld + phases.none,
    emitted: phases.placed,
    skipped: [
      { reason: "its spawn timetable spawns nobody", count: phases.none },
      { reason: "nothing places it in the region", count: phases.unplaced },
      { reason: "in another world of the region than the map's", count: phases.otherWorld },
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
  const { guardAreas } = encounters;
  context.coverage.source({
    family: "monster-guard-areas",
    region,
    found: guardAreas.placed + guardAreas.notInArea,
    emitted: guardAreas.placed,
    skipped: [
      {
        reason: "no area of its tag in the encounter's area: at the encounter",
        count: guardAreas.notInArea,
      },
    ],
  });
  for (const { kind, tag, ids } of collisions) {
    context.coverage.collision({ region, kind, sourceTag: tag, ids });
  }
  return { file: writeMonsters(region, regionDir, spawns), spawns, placements };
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
