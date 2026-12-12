// The steps from the alignment table that `run.ts` writes to the numbers in docs/data-sources.md:
// which roof fits count, the artwork offsets they imply, and each level's status against the roofs.
import type { ArtworkOffset, ArtworkOffsets } from "../tiles/calibration.ts";

export type AlignmentRow = Readonly<Record<string, string>>;

export function parseAlignment(tsv: string): ReadonlyArray<AlignmentRow> {
  const [head = "", ...lines] = tsv.trim().split("\n");
  const columns = head.split("\t");
  return lines.map((line) => {
    const values = line.split("\t");
    return Object.fromEntries(columns.map((column, at) => [column, values[at] ?? ""]));
  });
}

const number = (row: AlignmentRow, column: string): number =>
  row[column] === undefined || row[column] === "" ? Number.NaN : Number(row[column]);

// Below this roof share under the trigger outline the roof cannot be told from the ground.
export const ROOFED = 0.5;

/** A roof fit that measures its level: the roofs show the building and the fit stopped inside its limits. */
export const roofMeasured = (row: AlignmentRow): boolean =>
  Number.isFinite(number(row, "roof_offset_m")) &&
  number(row, "roofed") >= ROOFED &&
  row["roof_at_limit"] === "0";

// A fit that beats the unshifted plan by this much roof share: a building the roofs pin down.
const CONFIDENT_GAIN = 0.3;

/** A roof fit firm enough to measure the artwork's offset by. */
export const roofConfident = (row: AlignmentRow): boolean =>
  roofMeasured(row) && number(row, "roof_score") - number(row, "roof_baseline") >= CONFIDENT_GAIN;

/** The upper median, as the documented quartiles take it. */
export function quartiles(values: ReadonlyArray<number>): readonly [number, number, number] {
  const sorted = values.toSorted((a, b) => a - b);
  const at = (share: number) => sorted[Math.floor(sorted.length * share)] ?? Number.NaN;
  return [at(0.25), at(0.5), at(0.75)];
}

// Fewer confident fits than this do not move a region's artwork, nor an offset smaller than this.
const MIN_FITS = 20;
const MIN_OFFSET_METRES = 0.6;
// The painted map against the minimap, docs/data-sources.md, Map calibration, "Painted map against minimap".
const PAINTED_AGAINST_MINIMAP: Readonly<Record<string, ArtworkOffset>> = {
  "velen-novigrad": { east: -0.03, north: -0.52 },
  "white-orchard": { east: -0.24, north: -1.95 },
};

const rounded = (value: number) => Math.round(value * 100) / 100 + 0;
const moved = (base: ArtworkOffset | undefined, east: number, north: number): ArtworkOffset => ({
  east: rounded((base?.east ?? 0) + east),
  north: rounded((base?.north ?? 0) + north),
});

/**
 * The artwork offsets per region that a table implies: the median shift of its confident roof
 * fits added to the offsets its extract already applied, `applied`. A region needs `MIN_FITS`
 * fits and a total of `MIN_OFFSET_METRES`; its painted map moves with its minimap, less their
 * measured difference.
 */
export function artworkOffsets(
  rows: ReadonlyArray<AlignmentRow>,
  applied: ArtworkOffsets,
): ArtworkOffsets {
  const result: Record<string, ArtworkOffsets[string]> = {};
  const regions = [...new Set(rows.map((row) => row["region"] ?? ""))].toSorted();
  for (const region of regions) {
    const fits = rows.filter((row) => row["region"] === region && roofConfident(row));
    if (fits.length < MIN_FITS) continue;
    const east = quartiles(fits.map((row) => number(row, "roof_dx_m")))[1];
    const north = quartiles(fits.map((row) => number(row, "roof_dy_m")))[1];
    const outdoor = moved(applied[region]?.outdoor, east, north);
    if (Math.hypot(outdoor.east, outdoor.north) < MIN_OFFSET_METRES) continue;
    const painted = PAINTED_AGAINST_MINIMAP[region];
    const regional =
      painted === undefined ? undefined : moved(outdoor, painted.east, painted.north);
    result[region] = {
      outdoor,
      ...(regional !== undefined && Math.hypot(regional.east, regional.north) >= MIN_OFFSET_METRES
        ? { regional }
        : {}),
    };
  }
  return result;
}

export type Status = "within" | "near" | "off" | "unmeasured";

/** The roof scale of a plan that fits: the median over a region's measured levels, roofs overhanging walls. */
export function eaveScales(rows: ReadonlyArray<AlignmentRow>): ReadonlyMap<string, number> {
  const regions = [...new Set(rows.map((row) => row["region"] ?? ""))];
  return new Map(
    regions.map((region) => [
      region,
      quartiles(
        rows
          .filter((row) => row["region"] === region && roofMeasured(row))
          .map((row) => number(row, "roof_scale")),
      )[1],
    ]),
  );
}

const grade = (offset: number, turn: number, scale: number): Status =>
  offset < 1 && Math.abs(turn) < 1 && Math.abs(scale - 1) <= 0.02
    ? "within"
    : offset < 2 && Math.abs(turn) < 5 && Math.abs(scale - 1) <= 0.1
      ? "near"
      : "off";

/**
 * A level against the roofs, the reference the picture fit does not choose by: its shift, turn and
 * scale over the region's eave scale, graded by the brief's 1 m, 1° and 2% ("within") or 2 m, 5°
 * and 10% ("near"). `trigger` grades the same against the trigger outline.
 */
export function statusOf(
  row: AlignmentRow,
  eaves: ReadonlyMap<string, number>,
): { readonly roof: Status; readonly trigger: Status } {
  const eave = eaves.get(row["region"] ?? "") ?? 1;
  const roof = roofMeasured(row)
    ? grade(
        number(row, "roof_offset_m"),
        number(row, "roof_rot_deg"),
        number(row, "roof_scale") / eave,
      )
    : "unmeasured";
  const trigger = Number.isFinite(number(row, "fp_offset_m"))
    ? grade(number(row, "fp_offset_m"), number(row, "fp_rot_deg"), number(row, "fp_scale"))
    : "unmeasured";
  return { roof, trigger };
}
