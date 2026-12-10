import { posix } from "node:path";
import { Order, Schema } from "effect";
import { type RegionId, WorldPosition } from "../../src/data/schema.ts";
import { contentHash } from "../hash.ts";
import { utf8Text } from "./bytes.ts";
import { parseResource } from "./cr2w.ts";
import type { Game, GameResource } from "./game.ts";
import type { RawFeature } from "./ids.ts";
import type { LayerEntity, LayerVisitor } from "./layers.ts";
import { expansionOf } from "./regions.ts";
import type { CoverageCollector } from "./report.ts";

/** The pin types the atlas gives the placed objects of `docs/data-sources.md`, section Collectibles. */
export const HOLLOW_TREE = "HollowTree";
export const BEEHIVE = "Beehive";
export type CollectibleType = typeof HOLLOW_TREE | typeof BEEHIVE;
export const COLLECTIBLE_TYPES: ReadonlySet<string> = new Set<CollectibleType>([
  HOLLOW_TREE,
  BEEHIVE,
]);

/** The entity classes of the hanging and the standing hive; both give honeycomb. */
export const BEEHIVE_CLASSES: ReadonlySet<string> = new Set([
  "CBeehiveEntity",
  "W3BeehiveStandingEntity",
]);

/** The container classes whose templates are read for the hollow tree's meshes. */
export const CONTAINER_CLASSES: ReadonlySet<string> = new Set([
  "W3AnimatedContainer",
  "W3Container",
]);

/** A container whose template includes one of these, directly or through another include, is a hollow tree. */
export const HOLLOW_TREE_MESHES: ReadonlySet<string> = new Set([
  "gameplay/containers/_container_definitions/_mesh_entities/cont_tree_log.w2ent",
  "gameplay/containers/_container_definitions/_mesh_entities/cont_tree_stump.w2ent",
]);

/** The suffix of a world's table of the layer groups hidden when a game starts. */
export const LAYER_GROUPS_SUFFIX = "_lg.csv";

const TEMPLATE_SUFFIX = ".w2ent";
const decodePosition = Schema.decodeSync(WorldPosition);
const byText = Order.String;

/**
 * The layer folders, each ending in `/`, of the groups that the `_lg.csv` tables of
 * `game` list: the layer groups hidden when a game starts. A table beside a world
 * (`levels/novigrad/novigrad_lg.csv`) lists `world\<group>` relative to its own
 * folder; an add-on's table (`dlc/ep1/levels/novigrad_lg.csv`) lists
 * `world\dlc\<add-on>\<group>` relative to `dlc/<add-on>/levels/<world>/`, and any
 * other `world\<group>` relative to the base world's `levels/<world>/`.
 * Lower case, sorted, distinct.
 */
export function hiddenLayerGroups(game: Game): ReadonlyArray<string> {
  const folders = new Set<string>();
  for (const { entry } of game.list(LAYER_GROUPS_SUFFIX)) {
    const path = entry.path.toLowerCase();
    const dir = posix.dirname(path) === "." ? "" : `${posix.dirname(path)}/`;
    const world = posix.basename(path, LAYER_GROUPS_SUFFIX);
    const addOn = /^dlc\/([^/]+)\/levels\/$/.exec(dir)?.[1];
    const [, ...rows] = utf8Text(game.read(entry.path), entry.path).split(/\r?\n/);
    for (const row of rows) {
      const group = row
        .trim()
        .replaceAll("\\", "/")
        .toLowerCase()
        .replace(/^world\//, "");
      if (group === "") continue;
      const inAddOn = `dlc/${addOn}/`;
      folders.add(
        addOn === undefined
          ? `${dir}${group}/`
          : group.startsWith(inAddOn)
            ? `${dir}${world}/${group.slice(inAddOn.length)}/`
            : `levels/${world}/${group}/`,
      );
    }
  }
  return [...folders].toSorted(byText);
}

/** True when the layer at `layerPath` is in a group of `hidden` (`hiddenLayerGroups`). */
export function hiddenAtStart(layerPath: string, hidden: ReadonlyArray<string>): boolean {
  const path = layerPath.toLowerCase();
  return hidden.some((folder) => path.startsWith(folder));
}

/**
 * Two objects of one type closer than this, in metres, are one object placed twice: less
 * than half a stump's width, while the closest pairs kept are hives 0.36 m apart
 * (docs/data-sources.md, Collectibles).
 */
export const REPEAT_DISTANCE = 0.2;

const near = (a: WorldPosition, b: WorldPosition): boolean =>
  Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z) < REPEAT_DISTANCE;

/** The objects kept, and per type how many were dropped as repeats by GUID and by place. */
interface Kept {
  readonly features: ReadonlyArray<RawFeature>;
  readonly repeats: ReadonlyMap<string, { sameGuid: number; samePlace: number }>;
}

/** The counts of one pin type for the coverage report. */
interface Tally {
  found: number;
  hidden: number;
}

/** The placed objects of the layers its visitor is handed. */
export interface CollectibleCollector {
  readonly visitor: LayerVisitor;
  /**
   * The objects found so far as features without IDs, in layer path and chunk order,
   * without those in hidden layer groups and without repeats; a repeat is an object
   * of the same type with the GUID of one before it, or less than `REPEAT_DISTANCE`
   * from one kept before it, as the winter world of White Orchard repeats the summer one.
   */
  features(): ReadonlyArray<RawFeature>;
  /** Adds one coverage row per pin type for `region`. */
  report(coverage: CoverageCollector, region: RegionId): void;
}

/**
 * A collector of the hollow trees and beehives in the layers of `game`, the rule of
 * `docs/data-sources.md`, section Collectibles: a beehive is an entity of a class in
 * `BEEHIVE_CLASSES`; a hollow tree is an entity of a class in `CONTAINER_CLASSES` whose
 * template includes a mesh of `HOLLOW_TREE_MESHES`. A layer in a group of `hidden` is
 * passed over. A template that is not in the game includes nothing.
 */
export function createCollectibleCollector(
  game: Game,
  hidden: ReadonlyArray<string>,
): CollectibleCollector {
  const includes = new Map<string, ReadonlySet<string>>();
  const includesOf = (template: string): ReadonlySet<string> => {
    const known = includes.get(template);
    if (known !== undefined) return known;
    // A template that includes itself through a cycle reads as including nothing more.
    includes.set(template, new Set());
    const direct =
      game.find(template) === undefined
        ? []
        : parseResource(game.read(template), template)
            .imports.map((entry) => entry.path)
            .filter((path) => path.endsWith(TEMPLATE_SUFFIX));
    const all = new Set(direct);
    for (const path of direct) {
      for (const deeper of includesOf(path)) all.add(deeper);
    }
    includes.set(template, all);
    return all;
  };
  const typeOf = (entity: LayerEntity): CollectibleType | undefined => {
    if (BEEHIVE_CLASSES.has(entity.className)) return BEEHIVE;
    const { template } = entity;
    if (!CONTAINER_CLASSES.has(entity.className) || template === undefined) return undefined;
    for (const path of includesOf(template)) {
      if (HOLLOW_TREE_MESHES.has(path)) return HOLLOW_TREE;
    }
    return undefined;
  };

  const tallies = new Map<CollectibleType, Tally>([
    [HOLLOW_TREE, { found: 0, hidden: 0 }],
    [BEEHIVE, { found: 0, hidden: 0 }],
  ]);
  const found: Array<{ readonly type: CollectibleType; readonly feature: RawFeature }> = [];
  const visitor: LayerVisitor = (entities, layer: GameResource) => {
    let layerHash: string | undefined;
    const isHidden = hiddenAtStart(layer.entry.path, hidden);
    for (const entity of entities) {
      const type = typeOf(entity);
      if (type === undefined || !entity.transform.positionStored) continue;
      const tally = tallies.get(type);
      if (tally === undefined) continue;
      tally.found++;
      if (isHidden) {
        tally.hidden++;
        continue;
      }
      layerHash ??= contentHash(game.read(layer.entry.path));
      found.push({
        type,
        feature: {
          sourceTag: entity.guid,
          kind: "entity",
          pinType: type,
          position: decodePosition(entity.transform.position),
          expansion: expansionOf(entity.layer),
          source: {
            bundle: entity.bundle,
            depotPath: entity.layer,
            recordIndex: entity.chunk,
            contentHash: layerHash,
          },
        },
      });
    }
  };

  const kept = (): Kept => {
    const seen = new Set<string>();
    const placed: Array<RawFeature> = [];
    const repeats = new Map<string, { sameGuid: number; samePlace: number }>(
      [...tallies.keys()].map((type) => [type, { sameGuid: 0, samePlace: 0 }]),
    );
    const ordered = found.toSorted(
      Order.combine(
        Order.mapInput(byText, ({ feature }) => feature.source.depotPath),
        Order.mapInput(Order.Number, ({ feature }) => feature.source.recordIndex),
      ),
    );
    for (const { type, feature } of ordered) {
      const counts = repeats.get(type) ?? { sameGuid: 0, samePlace: 0 };
      const key = `${type}/${feature.sourceTag}`;
      if (feature.sourceTag !== "" && seen.has(key)) {
        counts.sameGuid++;
        continue;
      }
      seen.add(key);
      if (
        placed.some((other) => other.pinType === type && near(other.position, feature.position))
      ) {
        counts.samePlace++;
        continue;
      }
      placed.push(feature);
    }
    return { features: placed, repeats };
  };

  return {
    visitor,
    features: () => kept().features,
    report: (coverage, region) => {
      const { features, repeats } = kept();
      for (const [type, tally] of tallies) {
        const { sameGuid, samePlace } = repeats.get(type) ?? { sameGuid: 0, samePlace: 0 };
        const emitted = features.filter((feature) => feature.pinType === type).length;
        coverage.source({
          family: `collectibles-${type}`,
          region,
          found: tally.found,
          emitted,
          skipped: [
            { reason: "layer group hidden at start", count: tally.hidden },
            { reason: "repeats an object of the same GUID", count: sameGuid },
            {
              reason: `within ${REPEAT_DISTANCE} m of an object of the same type`,
              count: samePlace,
            },
          ],
        });
      }
    },
  };
}
