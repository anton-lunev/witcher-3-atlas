// The numbers of docs/data-sources.md from alignment tables that run.ts wrote:
//   node tools/plan-alignment/report.ts --before <run out> --after <run out> [--table <tsv out>]
//   node tools/plan-alignment/report.ts --offsets-from <run out> [--applied <offsets json>] --offsets <json out>
// Per region it prints the roof status counts, the median roof offset of the measured levels and
// the quartiles of the confident shifts; `--table` writes each level's before and after status;
// `--offsets` writes the artwork offsets the table implies, which the tile stage reads.
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { parseArgs } from "node:util";
import type { ArtworkOffsets } from "../tiles/calibration.ts";
import {
  type AlignmentRow,
  type Status,
  artworkOffsets,
  eaveScales,
  parseAlignment,
  quartiles,
  roofConfident,
  roofMeasured,
  statusOf,
} from "./summary.ts";

const { values } = parseArgs({
  options: {
    before: { type: "string" },
    after: { type: "string" },
    table: { type: "string" },
    "offsets-from": { type: "string" },
    applied: { type: "string" },
    offsets: { type: "string" },
  },
});

const tableOf = (dir: string) => parseAlignment(readFileSync(join(dir, "alignment.tsv"), "utf8"));
const keyOf = (row: AlignmentRow) => `${row["region"]}|${row["plan"]}|${row["level"]}`;
const STATUSES: ReadonlyArray<Status> = ["within", "near", "off", "unmeasured"];

if (values["offsets-from"] !== undefined && values.offsets !== undefined) {
  const applied: ArtworkOffsets =
    values.applied === undefined ? {} : JSON.parse(readFileSync(values.applied, "utf8"));
  const offsets = artworkOffsets(tableOf(values["offsets-from"]), applied);
  writeFileSync(values.offsets, `${JSON.stringify(offsets, undefined, 2)}\n`);
  process.stdout.write(`${JSON.stringify(offsets)}\n`);
}

function describe(label: string, rows: ReadonlyArray<AlignmentRow>): Map<string, Status> {
  const eaves = eaveScales(rows);
  const statuses = new Map(rows.map((row) => [keyOf(row), statusOf(row, eaves).roof]));
  const buildings = rows.filter((row) => row["building"] === "building");
  const regions = [...new Set(buildings.map((row) => row["region"] ?? ""))].toSorted();
  for (const region of ["all", ...regions]) {
    const mine = buildings.filter((row) => region === "all" || row["region"] === region);
    const counts = STATUSES.map(
      (status) => `${status} ${mine.filter((row) => statuses.get(keyOf(row)) === status).length}`,
    );
    const measured = mine.filter(roofMeasured);
    const offset = quartiles(measured.map((row) => Number(row["roof_offset_m"])))[1];
    const confident = mine.filter(roofConfident);
    const east = quartiles(confident.map((row) => Number(row["roof_dx_m"])));
    const north = quartiles(confident.map((row) => Number(row["roof_dy_m"])));
    process.stdout.write(
      `${label}\t${region}\tlevels ${mine.length}\t${counts.join(", ")}\tmedian offset ${offset.toFixed(2)} m of ${measured.length}\tconfident ${confident.length}: east ${east.map((v) => v.toFixed(2)).join(" ")}, north ${north.map((v) => v.toFixed(2)).join(" ")}\n`,
    );
  }
  return statuses;
}

if (values.before !== undefined && values.after !== undefined) {
  const before = tableOf(values.before);
  const after = tableOf(values.after);
  const was = describe("before", before);
  describe("after", after);
  if (values.table !== undefined) {
    const eaves = eaveScales(after);
    const lines = [
      "region\tplan\tlevel\tkind\tpictures\tbefore_roof\tafter_roof\tafter_trigger\tafter_status\tfailed\troof_offset_m\troof_rot_deg\troof_scale_over_eaves\tfp_offset_m\tfp_rot_deg\tfp_scale",
    ];
    for (const row of after) {
      const { roof, trigger } = statusOf(row, eaves);
      const within = roof === "within" && trigger !== "off";
      const failed = [roof === "within" ? "" : "roof", trigger === "off" ? "trigger" : ""]
        .filter((name) => name !== "")
        .join("+");
      lines.push(
        [
          row["region"],
          row["plan"],
          row["level"],
          row["building"],
          row["pictures"],
          was.get(keyOf(row)) ?? "unmeasured",
          roof,
          trigger,
          within ? "within" : roof === "unmeasured" ? "unmeasured" : "above",
          failed,
          row["roof_offset_m"],
          row["roof_rot_deg"],
          roofMeasured(row)
            ? (Number(row["roof_scale"]) / (eaves.get(row["region"] ?? "") ?? 1)).toFixed(3)
            : "",
          row["fp_offset_m"],
          row["fp_rot_deg"],
          row["fp_scale"],
        ].join("\t"),
      );
    }
    writeFileSync(values.table, `${lines.join("\n")}\n`);
  }
}
