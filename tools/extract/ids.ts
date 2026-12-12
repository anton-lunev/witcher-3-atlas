import { Array as Arr, Order, Schema } from "effect";
import {
  type CoverageReport,
  type Feature,
  FeatureId,
  ItemId,
  LootTableId,
  QuestId,
  type RegionId,
} from "../../src/data/schema.ts";
import type { ExtractContext } from "./run.ts";

export const decodeItemId = Schema.decodeSync(ItemId);
export const decodeQuestId = Schema.decodeSync(QuestId);
export const decodeLootTable = Schema.decodeSync(LootTableId);

export function questReferences(
  context: Pick<ExtractContext, "useString">,
  ids: ReadonlySet<string>,
  titles: ReadonlyMap<string, number | undefined>,
) {
  return [...ids].toSorted(Order.String).map((quest) => {
    const title = titles.get(quest);
    const titleStringId = title === undefined ? undefined : context.useString(title);
    return { id: decodeQuestId(quest), ...(titleStringId === undefined ? {} : { titleStringId }) };
  });
}

/** A map feature before it has an ID. */
export type RawFeature = Omit<Feature, "id">;

/**
 * Records of one region that share pin type and source tag, so their IDs carry
 * `~n`: a row of the coverage report, its `ids` in suffix order, from `~1`.
 */
export type FeatureCollision = CoverageReport["collisions"][number];

const UNSAFE_RUN = /[^A-Za-z0-9_-]+/gu;
const utf8 = new TextEncoder();

/**
 * `tag` with every character outside `[A-Za-z0-9_-]` written as its UTF-8
 * bytes, each `%` and two upper-case hex digits. `~` and `%` are always
 * escaped, so an encoded tag never holds an ID suffix or a bare escape sign.
 */
export function encodeTag(tag: string): string {
  return tag.replaceAll(UNSAFE_RUN, (run) =>
    Array.from(
      utf8.encode(run),
      (byte) => `%${byte.toString(16).toUpperCase().padStart(2, "0")}`,
    ).join(""),
  );
}

/** Depot path, then X, Y and Z, then record index, all ascending; strings by code unit. */
const byPlace: Order.Order<RawFeature> = Order.combineAll([
  Order.mapInput(Order.String, (record: RawFeature) => record.source.depotPath),
  Order.mapInput(Order.Number, (record: RawFeature) => record.position.x),
  Order.mapInput(Order.Number, (record: RawFeature) => record.position.y),
  Order.mapInput(Order.Number, (record: RawFeature) => record.position.z),
  Order.mapInput(Order.Number, (record: RawFeature) => record.source.recordIndex),
]);

const byId = Order.mapInput(Order.String, (feature: Feature) => feature.id);

/** Region, then kind, then source tag, by code unit: one region holds one collision per kind and tag. */
export const byCollision: Order.Order<FeatureCollision> = Order.Struct({
  region: Order.String,
  kind: Order.String,
  sourceTag: Order.String,
});

/**
 * The records of `region` with their stable IDs, the rule of the roadmap,
 * section Stable feature ID: `<region>/<pinType>/<encodeTag(sourceTag)>`, and
 * `~1`, `~2` and so on, in `byPlace` order, for records that share pin type and
 * source tag exactly. The result is independent of the order of `records`:
 * `features` is sorted by ID and `collisions`, one per shared tag, by kind and
 * then source tag.
 *
 * Throws an `Error` naming the ID and both records' depot path and record index
 * when two features get the same ID. Distinct tags can encode alike: a lone
 * surrogate has no UTF-8 form, and `TextEncoder` writes every one as U+FFFD.
 */
export function assignFeatureIds(
  region: RegionId,
  records: ReadonlyArray<RawFeature>,
): {
  readonly features: ReadonlyArray<Feature>;
  readonly collisions: ReadonlyArray<FeatureCollision>;
} {
  const features: Array<Feature> = [];
  const collisions: Array<FeatureCollision> = [];
  for (const [pinType, ofType] of Object.entries(
    Arr.groupBy(records, (record) => record.pinType),
  )) {
    for (const [sourceTag, group] of Object.entries(
      Arr.groupBy(ofType, (record) => record.sourceTag),
    )) {
      // Only the tag is encoded: pin types are game type names and region IDs are checked identifiers.
      const base = `${region}/${pinType}/${encodeTag(sourceTag)}`;
      const shared = group.length > 1;
      const assigned = group.toSorted(byPlace).map((record, index) => ({
        ...record,
        id: Schema.decodeSync(FeatureId)(shared ? `${base}~${index + 1}` : base),
      }));
      features.push(...assigned);
      if (shared) {
        collisions.push({
          region,
          kind: pinType,
          sourceTag,
          ids: assigned.map((feature) => feature.id),
        });
      }
    }
  }
  const sorted = features.toSorted(byId);
  for (const [index, feature] of sorted.entries()) {
    const previous = sorted[index - 1];
    if (previous?.id === feature.id) {
      throw new Error(
        `two features have the ID ${feature.id}: ${place(previous)} and ${place(feature)}`,
      );
    }
  }
  return { features: sorted, collisions: collisions.toSorted(byCollision) };
}

const place = (feature: Feature): string =>
  `${feature.source.depotPath} record ${feature.source.recordIndex}`;
