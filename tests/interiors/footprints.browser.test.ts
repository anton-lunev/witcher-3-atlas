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
import { findPlan } from "../../src/interiors/plans.ts";
import { cavePiece, floor, index, interior, rect } from "../builders.ts";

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
  setFootprintIndoor(layer, true, undefined);
  // A building is drawn from 0.5 m per pixel in (docs/ui.md, 6.17).
  expect(style(0.5)).toEqual([undefined, "fill"]);
  expect(style(1)).toEqual([tokens.outline, "fill"]);
  setFootprintIndoor(layer, false, undefined);
  expect(style(0.5)).toEqual([tokens.outline, "fill"]);
});

test("with indoor maps an unchosen cave under a town has no footprint to click; chosen, it has", () => {
  const house = (name: string, x: number) =>
    interior(name, [
      floor(
        `${name}.1`,
        `fixture_${name}`,
        { x, y: 0 },
        0,
        rect(x - 4, -4, x + 4, 4),
        20,
        25,
        [64, 64],
      ),
    ]);
  const sewer = cavePiece(
    "sewer",
    floor("sewer.t", "fixture_sewer", { x: 0, y: 0 }, 0, rect(-40, -40, 40, 40), 0, 5, [640, 640]),
  );
  const town = index([sewer, house("a", -20), house("b", 0), house("c", 20)]);
  const layer = createFootprintLayer(town);
  const sewerFloor = Schema.decodeSync(FloorId)("sewer.t");
  const styled = (resolution: number) =>
    layer.getStyleFunction()!(layer.getSource()!.getFeatureById("sewer.t")!, resolution) !==
    undefined;
  setFootprintIndoor(layer, true, undefined);
  expect([styled(1), styled(4)]).toEqual([false, false]);
  setFootprintIndoor(layer, true, findPlan(town, sewerFloor));
  expect(styled(1)).toBe(true);
  setFootprintIndoor(layer, false, undefined);
  expect(styled(1)).toBe(true);
});
