// The plan alignment check: lays every indoor plan over the world tiles under it and estimates how
// far its drawn floor is from the building painted there, as a shift in metres, a turn in degrees
// and a scale factor. Two references: the painted roofs, found by their colour, and the game's
// trigger outline of the floor. Needs an extract of the real game; writes numbers and pictures
// that never enter the repository.
//
// Run: node tools/plan-alignment/run.ts --data <extract out> --out <folder>
//   [--region <ids>] [--match <regular expression>] [--panels] [--no-fit]
//   [--corrections <tsv of region, picture, turn, factor>]
import { mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { parseArgs } from "node:util";
import { Schema } from "effect";
import sharp from "sharp";
import { InteriorIndex, RegionManifest } from "../../src/data/schema.ts";
import { RADIANS_PER_DEGREE, type PlanePoint } from "../../src/interiors/model.ts";
import { isBuilding, plansOf, type Plan } from "../../src/interiors/plans.ts";
import {
  type Field,
  type Fit,
  fitSimilarity,
  footprintScorer,
  type OutlinePoint,
  roofScorer,
  sampleField,
} from "./fit.ts";

const { values } = parseArgs({
  options: {
    data: { type: "string" },
    out: { type: "string" },
    region: { type: "string" },
    match: { type: "string" },
    panels: { type: "boolean", default: false },
    "no-fit": { type: "boolean", default: false },
    corrections: { type: "string" },
  },
});
if (values.data === undefined || values.out === undefined) {
  throw new Error("usage: --data <extract out> --out <folder> [--region <ids>] [--panels]");
}
const dataDir = values.data;
const outDir = values.out;
mkdirSync(outDir, { recursive: true });

interface Picture {
  readonly width: number;
  readonly height: number;
  readonly alpha: Uint8Array;
}

// One picture as the overlay draws it.
interface Drawn {
  readonly src: string;
  readonly centre: PlanePoint;
  readonly yaw: number;
  readonly metresPerPixel: number;
}

const decodeIndex = Schema.decodeUnknownSync(InteriorIndex);
const decodeManifest = Schema.decodeUnknownSync(RegionManifest);

function fileOf(dir: string, prefix: string): string | undefined {
  const name = readdirSync(dir).find((file) => file.startsWith(`${prefix}.`));
  return name === undefined ? undefined : join(dir, name);
}

async function readPicture(file: string): Promise<Picture> {
  const { data, info } = await sharp(file)
    .ensureAlpha()
    .raw()
    .toBuffer({ resolveWithObject: true });
  const alpha = new Uint8Array(info.width * info.height);
  for (let i = 0; i < alpha.length; i += 1) alpha[i] = data[i * 4 + 3] ?? 0;
  return { width: info.width, height: info.height, alpha };
}

// Trial corrections by region and picture, to try a rule before the extractor has it: a turn in
// degrees and a factor on metres per pixel.
const trials = new Map<string, { readonly turn: number; readonly factor: number }>();
if (values.corrections !== undefined) {
  for (const line of readFileSync(values.corrections, "utf8").trim().split("\n").slice(1)) {
    const [region = "", name = "", turn = "0", factor = "1"] = line.split("\t");
    trials.set(`${region}\n${name}`, { turn: Number(turn), factor: Number(factor) });
  }
}

function drawnOf(region: string, plan: Plan, level: number): ReadonlyArray<Drawn> {
  const joined = plan.images[level];
  if (joined !== undefined) {
    const { image, centre, metresPerPixel } = joined;
    return [{ src: image.path, centre, yaw: 0, metresPerPixel }];
  }
  return (plan.levels[level] ?? []).map(({ image, centre, yaw, metresPerPixel, name }) => {
    const trial = trials.get(`${region}\n${name.toLowerCase()}`);
    return {
      src: image.path,
      centre,
      yaw: yaw + (trial?.turn ?? 0),
      metresPerPixel: metresPerPixel * (trial?.factor ?? 1),
    };
  });
}

// Picture pixels (u right, v down) and directions to world metres, as docs/data-sources.md gives it.
function placement(drawn: Drawn, picture: Picture) {
  const yaw = drawn.yaw * RADIANS_PER_DEGREE;
  const cos = Math.cos(yaw);
  const sin = Math.sin(yaw);
  const turn = (a: number, b: number) => ({ x: a * cos - b * sin, y: a * sin + b * cos });
  return {
    point: (u: number, v: number): PlanePoint => {
      const { x, y } = turn(
        (u - picture.width / 2) * drawn.metresPerPixel,
        -(v - picture.height / 2) * drawn.metresPerPixel,
      );
      return { x: drawn.centre.x + x, y: drawn.centre.y + y };
    },
    direction: (du: number, dv: number) => turn(du, -dv),
  };
}

const OPAQUE = 128;

// The edge of the drawn floor: opaque pixels with a transparent 4-neighbour, with the outward normal.
function outlineOf(drawn: Drawn, picture: Picture): Array<OutlinePoint> {
  const { width, height, alpha } = picture;
  const value = (x: number, y: number) =>
    x >= 0 && y >= 0 && x < width && y < height ? (alpha[y * width + x] ?? 0) : 0;
  const solid = (x: number, y: number) => value(x, y) >= OPAQUE;
  const place = placement(drawn, picture);
  const points: Array<OutlinePoint> = [];
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      if (!solid(x, y)) continue;
      if (solid(x - 1, y) && solid(x + 1, y) && solid(x, y - 1) && solid(x, y + 1)) continue;
      const gu =
        value(x + 1, y - 1) +
        2 * value(x + 1, y) +
        value(x + 1, y + 1) -
        (value(x - 1, y - 1) + 2 * value(x - 1, y) + value(x - 1, y + 1));
      const gv =
        value(x - 1, y + 1) +
        2 * value(x, y + 1) +
        value(x + 1, y + 1) -
        (value(x - 1, y - 1) + 2 * value(x, y - 1) + value(x + 1, y - 1));
      const length = Math.hypot(gu, gv);
      if (length === 0) continue;
      const normal = place.direction(-gu / length, -gv / length);
      points.push({ ...place.point(x + 0.5, y + 0.5), nx: normal.x, ny: normal.y });
    }
  }
  return points;
}

// Opaque pixel centres, about `most` of them, and the drawn area in square metres.
function insideOf(
  drawn: Drawn,
  picture: Picture,
  most: number,
): { readonly points: Array<PlanePoint>; readonly area: number } {
  let count = 0;
  for (const value of picture.alpha) if (value >= OPAQUE) count += 1;
  const step = Math.max(1, Math.round(Math.sqrt(count / most)));
  const place = placement(drawn, picture);
  const points: Array<PlanePoint> = [];
  for (let v = 0; v < picture.height; v += step) {
    for (let u = 0; u < picture.width; u += step) {
      if ((picture.alpha[v * picture.width + u] ?? 0) >= OPAQUE) {
        points.push(place.point(u + 0.5, v + 0.5));
      }
    }
  }
  return { points, area: count * drawn.metresPerPixel ** 2 };
}

function polygonOutline(polygon: ReadonlyArray<PlanePoint>): Array<PlanePoint> {
  return polygon.flatMap((corner, at) => {
    const next = polygon[(at + 1) % polygon.length] ?? corner;
    const steps = Math.max(1, Math.round(Math.hypot(next.x - corner.x, next.y - corner.y) / 0.2));
    return Array.from({ length: steps }, (_, i) => ({
      x: corner.x + ((next.x - corner.x) * i) / steps,
      y: corner.y + ((next.y - corner.y) * i) / steps,
    }));
  });
}

function insidePolygon(polygon: ReadonlyArray<PlanePoint>, point: PlanePoint): boolean {
  let inside = false;
  polygon.forEach((corner, at) => {
    const previous = polygon.at(at - 1) ?? corner;
    if (
      corner.y > point.y !== previous.y > point.y &&
      point.x <
        ((previous.x - corner.x) * (point.y - corner.y)) / (previous.y - corner.y) + corner.x
    ) {
      inside = !inside;
    }
  });
  return inside;
}

function solidAt(drawn: Drawn, picture: Picture, point: PlanePoint): boolean {
  const yaw = drawn.yaw * RADIANS_PER_DEGREE;
  const dx = point.x - drawn.centre.x;
  const dy = point.y - drawn.centre.y;
  const a = dx * Math.cos(yaw) + dy * Math.sin(yaw);
  const b = -dx * Math.sin(yaw) + dy * Math.cos(yaw);
  const u = Math.floor(picture.width / 2 + a / drawn.metresPerPixel);
  const v = Math.floor(picture.height / 2 - b / drawn.metresPerPixel);
  if (u < 0 || v < 0 || u >= picture.width || v >= picture.height) return false;
  return (picture.alpha[v * picture.width + u] ?? 0) >= OPAQUE;
}

type Layer = Extract<RegionManifest["layers"][number], { _tag: "Available" }>;
type Tile = { readonly data: Buffer; readonly width: number; readonly height: number };

// Windows of the finest level of a tile layer, in colour; `known` is 0 where no tile exists.
function tileReader(regionDir: string, layer: Layer) {
  const z = layer.resolutions.length - 1;
  const resolution = layer.resolutions[z] ?? 1;
  const cache = new Map<string, Promise<Tile | undefined>>();
  const tile = (x: number, y: number) => {
    const key = `${x}/${y}`;
    const known = cache.get(key);
    if (known !== undefined) return known;
    const path = join(
      regionDir,
      layer.urlTemplate
        .replace("{z}", String(z))
        .replace("{x}", String(x))
        .replace("{y}", String(y)),
    );
    const loaded = sharp(path)
      .removeAlpha()
      .raw()
      .toBuffer({ resolveWithObject: true })
      .then(
        ({ data, info }) => ({ data, width: info.width, height: info.height }),
        () => undefined,
      );
    cache.set(key, loaded);
    return loaded;
  };
  const window = async (col0: number, row0: number, width: number, height: number) => {
    const size = layer.tileSize;
    const rgb = new Uint8Array(width * height * 3).fill(40);
    const known = new Uint8Array(width * height);
    for (let ty = Math.floor(row0 / size); ty <= Math.floor((row0 + height - 1) / size); ty += 1) {
      for (let tx = Math.floor(col0 / size); tx <= Math.floor((col0 + width - 1) / size); tx += 1) {
        const image = await tile(tx, ty);
        if (image === undefined) continue;
        for (let y = 0; y < height; y += 1) {
          const ry = row0 + y - ty * size;
          if (ry < 0 || ry >= image.height) continue;
          for (let x = 0; x < width; x += 1) {
            const rx = col0 + x - tx * size;
            if (rx < 0 || rx >= image.width) continue;
            const from = (ry * image.width + rx) * 3;
            rgb.set(image.data.subarray(from, from + 3), (y * width + x) * 3);
            known[y * width + x] = 1;
          }
        }
      }
    }
    return { rgb, known };
  };
  return { resolution, origin: layer.origin, window, kind: layer.kind };
}

// The painted roofs of the minimap are red to orange: red well above green and blue. A 3×3 mean
// softens the mask so the fit can slide along it.
function roofOf(rgb: Uint8Array, width: number, height: number): Float32Array {
  const hard = new Float32Array(width * height);
  for (let i = 0; i < hard.length; i += 1) {
    const r = rgb[i * 3] ?? 0;
    const g = rgb[i * 3 + 1] ?? 0;
    const b = rgb[i * 3 + 2] ?? 0;
    hard[i] = r >= 70 && r >= 1.35 * g && r >= 1.6 * b ? 1 : 0;
  }
  const soft = new Float32Array(width * height);
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      let sum = 0;
      let count = 0;
      for (let dy = -1; dy <= 1; dy += 1) {
        for (let dx = -1; dx <= 1; dx += 1) {
          const xx = x + dx;
          const yy = y + dy;
          if (xx < 0 || yy < 0 || xx >= width || yy >= height) continue;
          sum += hard[yy * width + xx] ?? 0;
          count += 1;
        }
      }
      soft[y * width + x] = sum / count;
    }
  }
  return soft;
}

interface Row {
  readonly region: string;
  readonly plan: string;
  readonly level: number;
  readonly building: boolean;
  readonly pictures: string;
  readonly yaw: number;
  readonly sizeMetres: number;
  readonly layer: string;
  readonly coverage: number;
  // The roof share under the trigger outline: whether the painted roof can be told from the ground.
  readonly roofed: number;
  readonly roof: Fit | undefined;
  readonly footprint: Fit | undefined;
  // Per entrance of the plan, metres from the drawn floor of its level.
  readonly entranceMetres: ReadonlyArray<number>;
}

const MARGIN_METRES = 12;
const thin = <A>(points: ReadonlyArray<A>, most: number) => {
  const step = Math.max(1, Math.ceil(points.length / most));
  return points.filter((_, at) => at % step === 0);
};
// Below this roof share under the trigger outline the roof is not measured.
const ROOFED = 0.5;

export const panelName = (row: { readonly plan: string; readonly level: number }) =>
  `${row.plan.replace(/[^a-z0-9-]+/gi, "_")}-L${row.level}.png`;

async function measureRegion(regionId: string): Promise<Array<Row>> {
  const regionDir = join(dataDir, "data", "regions", regionId);
  const manifestFile = fileOf(regionDir, "manifest");
  const indexFile = fileOf(regionDir, "interiors");
  if (manifestFile === undefined || indexFile === undefined) return [];
  const manifest = decodeManifest(JSON.parse(readFileSync(manifestFile, "utf8")));
  const index = decodeIndex(JSON.parse(readFileSync(indexFile, "utf8")));
  const available = manifest.layers.filter((layer): layer is Layer => layer._tag === "Available");
  const layer =
    available.find((candidate) => candidate.kind === "outdoor") ??
    available.find((candidate) => candidate.kind === "regional");
  if (layer === undefined) return [];
  const tiles = tileReader(regionDir, layer);
  const pictures = new Map<string, Promise<Picture>>();
  const pictureOf = (src: string) => {
    const known = pictures.get(src);
    if (known !== undefined) return known;
    const loaded = readPicture(join(regionDir, src));
    pictures.set(src, loaded);
    return loaded;
  };
  const rows: Array<Row> = [];
  const panelDir = join(outDir, "panels", regionId);
  if (values.panels) mkdirSync(panelDir, { recursive: true });
  for (const plan of plansOf(index)) {
    const building = isBuilding(plan);
    for (let level = 0; level < plan.levels.length; level += 1) {
      const pieces = plan.levels[level] ?? [];
      const names = [...new Set(pieces.map(({ name }) => name))].join(" ");
      if (values.match !== undefined && !new RegExp(values.match).test(`${plan.id} ${names}`)) {
        continue;
      }
      const drawn = drawnOf(regionId, plan, level);
      if (drawn.length === 0) continue;
      const loaded = await Promise.all(drawn.map(async (d) => ({ d, p: await pictureOf(d.src) })));
      const outline = loaded.flatMap(({ d, p }) => outlineOf(d, p));
      if (outline.length < 8) continue;
      const insides = loaded.map(({ d, p }) => insideOf(d, p, 3000));
      const inside = insides.flatMap(({ points }) => points);
      const area = insides.reduce((sum, part) => sum + part.area, 0);
      const footprints = pieces.map(({ footprint }) => footprint);
      const xs = outline.map(({ x }) => x);
      const ys = outline.map(({ y }) => y);
      const box = {
        minX: Math.min(...xs) - MARGIN_METRES,
        maxX: Math.max(...xs) + MARGIN_METRES,
        minY: Math.min(...ys) - MARGIN_METRES,
        maxY: Math.max(...ys) + MARGIN_METRES,
      };
      const col0 = Math.floor((box.minX - tiles.origin.x) / tiles.resolution);
      const row0 = Math.floor((tiles.origin.y - box.maxY) / tiles.resolution);
      const width = Math.ceil((box.maxX - box.minX) / tiles.resolution) + 1;
      const height = Math.ceil((box.maxY - box.minY) / tiles.resolution) + 1;
      if (width * height > 4_000_000) continue;
      const { rgb, known } = await tiles.window(col0, row0, width, height);
      let knownCount = 0;
      for (const value of known) knownCount += value;
      const coverage = knownCount / known.length;
      const roofField: Field = {
        width,
        height,
        values: roofOf(rgb, width, height),
        // Window pixel centres sit at whole numbers.
        toPixel: ({ x, y }) => ({
          x: (x - tiles.origin.x) / tiles.resolution - col0 - 0.5,
          y: (tiles.origin.y - y) / tiles.resolution - row0 - 0.5,
        }),
      };
      const footprintSamples = footprints.flatMap((polygon) => {
        const pxs = polygon.map(({ x }) => x);
        const pys = polygon.map(({ y }) => y);
        const samples: Array<PlanePoint> = [];
        for (let x = Math.min(...pxs); x <= Math.max(...pxs); x += 0.5) {
          for (let y = Math.min(...pys); y <= Math.max(...pys); y += 0.5) {
            if (insidePolygon(polygon, { x, y })) samples.push({ x, y });
          }
        }
        return samples;
      });
      const roofed =
        footprintSamples.length === 0
          ? 0
          : footprintSamples.reduce((sum, point) => sum + sampleField(roofField, point), 0) /
            footprintSamples.length;
      const centre = {
        x: inside.reduce((sum, { x }) => sum + x, 0) / Math.max(1, inside.length),
        y: inside.reduce((sum, { y }) => sum + y, 0) / Math.max(1, inside.length),
      };
      const fitting = !values["no-fit"] && building;
      const roof =
        fitting && coverage >= 0.6 && roofed >= ROOFED
          ? fitSimilarity(centre, roofScorer(roofField, inside, outline))
          : undefined;
      const footprint =
        fitting && footprints.length > 0
          ? fitSimilarity(centre, footprintScorer(inside, area, footprints))
          : undefined;
      const entranceMetres = plan.entrances
        .filter((entrance) => entrance.level === level)
        .map(({ position }) => {
          if (loaded.some(({ d, p }) => solidAt(d, p, position))) return 0;
          return Math.min(...outline.map(({ x, y }) => Math.hypot(x - position.x, y - position.y)));
        });
      const row: Row = {
        region: regionId,
        plan: plan.id,
        level,
        building,
        pictures: names,
        yaw: pieces[0]?.yaw ?? 0,
        sizeMetres: Math.sqrt(area),
        layer: tiles.kind,
        coverage,
        roofed,
        roof,
        footprint,
        entranceMetres,
      };
      rows.push(row);
      if (values.panels) {
        const png = await renderPanel({
          rgb,
          width,
          height,
          field: roofField,
          outline,
          fit: roof,
          footprints,
          plan,
          level,
        });
        writeFileSync(join(panelDir, panelName(row)), png);
      }
    }
  }
  return rows;
}

// One panel: the tiles, the trigger outline in blue, the drawn outline as placed in red and as
// fitted to the roof in green, entrances in yellow.
async function renderPanel(input: {
  readonly rgb: Uint8Array;
  readonly width: number;
  readonly height: number;
  readonly field: Field;
  readonly outline: ReadonlyArray<OutlinePoint>;
  readonly fit: Fit | undefined;
  readonly footprints: ReadonlyArray<ReadonlyArray<PlanePoint>>;
  readonly plan: Plan;
  readonly level: number;
}): Promise<Buffer> {
  const zoom = Math.max(1, Math.min(8, Math.floor(480 / Math.max(input.width, input.height))));
  const width = input.width * zoom;
  const height = input.height * zoom;
  const rgb = new Uint8Array(width * height * 3);
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      const from = (Math.floor(y / zoom) * input.width + Math.floor(x / zoom)) * 3;
      rgb.set(input.rgb.subarray(from, from + 3), (y * width + x) * 3);
    }
  }
  const plot = (point: PlanePoint, colour: readonly [number, number, number], size = 1) => {
    const pixel = input.field.toPixel(point);
    const cx = Math.round((pixel.x + 0.5) * zoom);
    const cy = Math.round((pixel.y + 0.5) * zoom);
    for (let y = cy - size + 1; y < cy + size; y += 1) {
      for (let x = cx - size + 1; x < cx + size; x += 1) {
        if (x < 0 || y < 0 || x >= width || y >= height) continue;
        rgb.set(colour, (y * width + x) * 3);
      }
    }
  };
  for (const polygon of input.footprints) {
    for (const point of polygonOutline(polygon)) plot(point, [60, 140, 255]);
  }
  const shown = thin(input.outline, 4000);
  if (input.fit !== undefined) {
    for (const point of input.fit.apply(shown)) plot(point, [40, 255, 80]);
  }
  for (const point of shown) plot(point, [255, 30, 30]);
  for (const entrance of input.plan.entrances) {
    if (entrance.level === input.level) plot(entrance.position, [255, 230, 0], 4);
  }
  return sharp(rgb, { raw: { width, height, channels: 3 } })
    .png()
    .toBuffer();
}

const fitColumns = (fit: Fit | undefined) =>
  fit === undefined
    ? ["", "", "", "", "", "", "", ""]
    : [
        fit.dx.toFixed(2),
        fit.dy.toFixed(2),
        Math.hypot(fit.dx, fit.dy).toFixed(2),
        fit.rotation.toFixed(2),
        fit.scale.toFixed(3),
        fit.score.toFixed(3),
        fit.baseline.toFixed(3),
        fit.atLimit ? "1" : "0",
      ];
const fitHeader = (prefix: string) =>
  ["dx_m", "dy_m", "offset_m", "rot_deg", "scale", "score", "baseline", "at_limit"].map(
    (name) => `${prefix}${name}`,
  );
const header = [
  "region",
  "plan",
  "level",
  "building",
  "layer",
  "size_m",
  "coverage",
  "roofed",
  ...fitHeader("roof_"),
  ...fitHeader("fp_"),
  "entrance_m",
  "yaw",
  "pictures",
];
const regions =
  values.region === undefined
    ? readdirSync(join(dataDir, "data", "regions"))
    : values.region.split(",");
const lines: Array<string> = [header.join("\t")];
for (const region of regions) {
  const rows = await measureRegion(region);
  for (const row of rows) {
    lines.push(
      [
        row.region,
        row.plan,
        row.level,
        row.building ? "building" : "cave",
        row.layer,
        row.sizeMetres.toFixed(1),
        row.coverage.toFixed(2),
        row.roofed.toFixed(2),
        ...fitColumns(row.roof),
        ...fitColumns(row.footprint),
        row.entranceMetres.map((metres) => metres.toFixed(1)).join(","),
        row.yaw.toFixed(2),
        row.pictures,
      ].join("\t"),
    );
  }
  process.stdout.write(`${region}: ${rows.length} plan levels\n`);
}
writeFileSync(join(outDir, "alignment.tsv"), `${lines.join("\n")}\n`);
process.stdout.write(`wrote ${lines.length - 1} rows to ${join(outDir, "alignment.tsv")}\n`);
