import { Option, Record, Schema } from "effect";
import { ControlPoint, type Feature } from "../../src/data/schema.ts";
import { layerPixel } from "../../src/map/layer-pixel.ts";
import type { LayerPlan } from "./calibration.ts";

/** The pin type of a signpost, the only kind of feature a control point is placed on. */
const SIGNPOST = "RoadSign";

const decodeControlPoint = Schema.decodeSync(ControlPoint);

/**
 * The signposts that check the calibration, by game world. A held-out point
 * is not used to fit the calibration, only to test it.
 */
export const CONTROL_POINT_TAGS: Readonly<
  Record<string, ReadonlyArray<{ readonly sourceTag: string; readonly heldOut: boolean }>>
> = {
  novigrad: [
    { sourceTag: "downwarren", heldOut: false },
    { sourceTag: "crossroads_inn", heldOut: false },
    { sourceTag: "temple_bridge_south", heldOut: false },
    { sourceTag: "oxenfurt_west", heldOut: false },
    { sourceTag: "mudwell", heldOut: false },
    { sourceTag: "shipwreck_shore", heldOut: false },
    { sourceTag: "demolished_mansion", heldOut: false },
    { sourceTag: "gustfields_vinyards", heldOut: false },
    { sourceTag: "marauders_bridge", heldOut: false },
    { sourceTag: "popiels_tower", heldOut: false },
    { sourceTag: "novigrad_garrison", heldOut: true },
    { sourceTag: "ep1_arnskrone_castle", heldOut: true },
    { sourceTag: "grassy_knoll_lighthouse", heldOut: true },
    { sourceTag: "reef_fort", heldOut: true },
  ],
  fixture_land: [{ sourceTag: "fixture_crossing", heldOut: false }],
};

/**
 * The control points of `gameWorld` on the layers of `plans`: for each tag of
 * `CONTROL_POINT_TAGS`, the feature with that tag and pin type `RoadSign`, one
 * point per plan, in the order of the tags and then of the plans. A tag
 * without such a feature is passed to `report` and yields no point.
 */
export function controlPointsFor(
  gameWorld: string,
  features: ReadonlyArray<Feature>,
  plans: ReadonlyArray<LayerPlan>,
  report: (missingTag: string) => void,
): ReadonlyArray<ControlPoint> {
  // An own key only: a world named like an `Object` property has no tags.
  const tags = Option.getOrElse(Record.get(CONTROL_POINT_TAGS, gameWorld), () => []);
  return tags.flatMap(({ sourceTag, heldOut }) => {
    // Another kind of pin can share the tag, such as a harbour named like a signpost.
    const feature = features.find(
      (candidate) => candidate.sourceTag === sourceTag && candidate.pinType === SIGNPOST,
    );
    if (feature === undefined) {
      report(sourceTag);
      return [];
    }
    const world = { x: feature.position.x, y: feature.position.y };
    return plans.map((plan) =>
      decodeControlPoint({
        name: sourceTag,
        featureId: feature.id,
        world,
        layer: plan.kind,
        pixel: layerPixel(plan, world),
        heldOut,
      }),
    );
  });
}
