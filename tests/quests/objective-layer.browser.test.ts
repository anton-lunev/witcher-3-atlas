import { Schema } from "effect";
import type VectorLayer from "ol/layer/Vector";
import type VectorSource from "ol/source/Vector";
import CircleStyle from "ol/style/Circle";
import Style from "ol/style/Style";
import { afterEach, expect, test } from "vitest";
import { QuestId, WorldPosition } from "../../src/data/schema.ts";
import type { Marker } from "../../src/quests/model.ts";
import { createObjectiveLayer, refreshObjectiveTokens } from "../../src/quests/objective-layer.ts";
import "../../src/index.css";

const QUEST = Schema.decodeSync(QuestId)("A0000000-00000000-00000000-00000001");
const KINDS = ["area", "point", "mobile"] as const;

const marker = (kind: Marker["kind"], conditional: boolean, x: number): Marker => ({
  quest: QUEST,
  source: "start",
  kind,
  position: Schema.decodeSync(WorldPosition)({ x, y: 0, z: 0 }),
  radius: kind === "area" ? 25 : 0,
  conditional,
  floorId: undefined,
  featureId: undefined,
});

/** One marker per kind, plain then conditional. */
const MARKERS = KINDS.flatMap((kind, at) => [
  marker(kind, false, at * 100),
  marker(kind, true, at * 100 + 50),
]);

/** What the layer's style function draws for each feature, in the source's order. */
const drawnStyles = (layer: VectorLayer<VectorSource>) => {
  const style = layer.getStyleFunction();
  return layer
    .getSource()!
    .getFeatures()
    .map((feature) => {
      const drawn = style?.(feature, 1);
      if (!(drawn instanceof Style)) return `${String(feature.get("kind"))}: no style`;
      const image = drawn.getImage();
      const circle = image instanceof CircleStyle ? image : undefined;
      const stroke = drawn.getStroke() ?? circle?.getStroke() ?? null;
      const fill = drawn.getFill() ?? circle?.getFill() ?? null;
      return {
        kind: feature.get("kind"),
        conditional: feature.get("conditional"),
        image: circle === undefined ? "none" : "circle",
        fill: fill?.getColor() ?? "none",
        stroke: stroke?.getColor() ?? "none",
        lineDash: stroke?.getLineDash() ?? "none",
      };
    });
};

/** `getFeatures()` promises no order, so both sides are sorted. */
const sorted = (rows: ReadonlyArray<unknown>): ReadonlyArray<unknown> =>
  rows.toSorted((one, other) => (JSON.stringify(one) < JSON.stringify(other) ? -1 : 1));

afterEach(() => {
  document.documentElement.style.removeProperty("--w3-quest");
});

test("each kind is drawn by its own style, and a conditional marker's line is dashed", () => {
  const layer = createObjectiveLayer(MARKERS);
  const quest = "rgb(255, 204, 0)";
  const outline = "rgb(55, 53, 53)";
  const translucent = [255, 204, 0, 0.298];
  const row = (
    kind: Marker["kind"],
    conditional: boolean,
    image: string,
    fill: unknown,
    stroke: string,
  ) => ({ kind, conditional, image, fill, stroke, lineDash: conditional ? [6, 4] : "none" });
  expect(sorted(drawnStyles(layer))).toEqual(
    sorted([
      row("area", false, "none", translucent, quest),
      row("area", true, "none", translucent, quest),
      row("point", false, "circle", quest, outline),
      row("point", true, "circle", quest, outline),
      row("mobile", false, "circle", "none", quest),
      row("mobile", true, "circle", "none", quest),
    ]),
  );
});

test("refreshing the tokens draws with the page's new quest colour", () => {
  const layer = createObjectiveLayer([marker("point", false, 0)]);
  const fillOf = () => {
    const [feature] = layer.getSource()!.getFeatures();
    const drawn = feature === undefined ? undefined : layer.getStyleFunction()?.(feature, 1);
    const image = drawn instanceof Style ? drawn.getImage() : null;
    return image instanceof CircleStyle ? image.getFill()?.getColor() : undefined;
  };
  expect(fillOf()).toBe("rgb(255, 204, 0)");
  document.documentElement.style.setProperty("--w3-quest", "#00ff00");
  expect(fillOf()).toBe("rgb(255, 204, 0)");
  refreshObjectiveTokens(layer);
  expect(fillOf()).toBe("rgb(0, 255, 0)");
});
