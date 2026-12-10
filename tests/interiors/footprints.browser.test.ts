import { Schema } from "effect";
import { Style } from "ol/style";
import { expect, test } from "vitest";
import "../../src/index.css";
import { FloorId } from "../../src/data/schema.ts";
import {
  createFootprintLayer,
  setFootprintHover,
  setFootprintIndoor,
} from "../../src/interiors/footprints.ts";
import { readMapTokens } from "../../src/map/tokens.ts";
import { FOOTPRINT_OVERLAY } from "../../src/map/selection.ts";
import { floor, index, interior, rect } from "../builders.ts";

const plain = (id: string, footprint: ReturnType<typeof rect>, minZ: number, maxZ: number) =>
  floor(id, "", { x: 0, y: 0 }, 0, footprint, minZ, maxZ);
const HOUSE = interior("house", [
  plain("house.1", rect(-103, -153, -97, -147), 20, 22.75),
  plain("house.2", rect(-104, -154, -96, -146), 23, 26),
]);

test("each floor becomes one closed outline with its ID and its lowest height", () => {
  const layer = createFootprintLayer(
    index([interior("cave", [plain("cave.t", rect(-110, -120, -50, -80), -5, 5)]), HOUSE]),
  );
  const source = layer.getSource()!;
  expect(
    source
      .getFeatures()
      .map((footprint) => `${footprint.getId()} from ${footprint.get("minZ")}`)
      .sort(),
  ).toEqual(["cave.t from -5", "house.1 from 20", "house.2 from 23"]);
  expect(source.getFeatureById("cave.t")?.getGeometry()?.getCoordinates()).toEqual([
    [
      [-110, -120],
      [-50, -120],
      [-50, -80],
      [-110, -80],
      [-110, -120],
    ],
  ]);
  expect([layer.get("overlay"), FOOTPRINT_OVERLAY, layer.getZIndex()]).toEqual([
    "footprints",
    "footprints",
    10,
  ]);
});

test("an index without interiors gives an empty layer", () => {
  expect(createFootprintLayer(index([])).getSource()?.getFeatures()).toEqual([]);
});

test("a footprint is a 1 px line in the outline token, and 2 px in the accent token while hovered (docs/ui.md section 7.2)", () => {
  const layer = createFootprintLayer(index([HOUSE]));
  const tokens = readMapTokens(document.documentElement);
  const stroke = (id: string) => {
    const style = layer.getStyleFunction()!(layer.getSource()!.getFeatureById(id)!, 1);
    expect(style).toBeInstanceOf(Style);
    if (!(style instanceof Style)) throw new Error("Expected a footprint style");
    return [style.getStroke()?.getColor(), style.getStroke()?.getWidth()];
  };
  expect([stroke("house.1"), stroke("house.2")]).toEqual([
    [tokens.outline, 1],
    [tokens.outline, 1],
  ]);
  setFootprintHover(layer, Schema.decodeSync(FloorId)("house.2"));
  expect([stroke("house.1"), stroke("house.2")]).toEqual([
    [tokens.outline, 1],
    [tokens.accent, 2],
  ]);
  setFootprintHover(layer, undefined);
  expect(stroke("house.2")).toEqual([tokens.outline, 1]);
});

test("with indoor maps a drawn plan's footprint loses its line but still takes clicks", () => {
  const layer = createFootprintLayer(index([HOUSE]));
  const tokens = readMapTokens(document.documentElement);
  const style = (resolution: number) => {
    const found = layer.getStyleFunction()!(
      layer.getSource()!.getFeatureById("house.1")!,
      resolution,
    );
    if (!(found instanceof Style)) throw new Error("Expected a footprint style");
    return [found.getStroke()?.getColor(), found.getFill() === null ? "no fill" : "fill"];
  };
  setFootprintIndoor(layer, true);
  // A building is drawn from 0.5 m per pixel in (docs/ui.md, 6.16).
  expect(style(0.5)).toEqual([undefined, "fill"]);
  expect(style(1)).toEqual([tokens.outline, "fill"]);
  setFootprintIndoor(layer, false);
  expect(style(0.5)).toEqual([tokens.outline, "fill"]);
});
