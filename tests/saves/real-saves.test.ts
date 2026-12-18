import { readFileSync, readdirSync } from "node:fs";
import path from "node:path";
import { expect, test } from "vitest";
import { saveReport } from "./save-report.ts";

const root = process.env["ATLAS_SAVES_ROOT"];

test.skipIf(!root || !!process.env["CI"])(
  "the saves in ATLAS_SAVES_ROOT decode with their expected parts or are unsupported",
  { timeout: 600_000 },
  () => {
    const files = readdirSync(root!, { withFileTypes: true })
      .filter((entry) => entry.isFile() && entry.name.toLowerCase().endsWith(".sav"))
      .map((entry) => entry.name)
      .toSorted();
    const lines: Array<string> = [];
    const failures: Array<string> = [];
    const counts = { Decoded: 0, UnsupportedVersion: 0, NewerGame: 0, Corrupt: 0, Error: 0 };
    for (const file of files) {
      const report = saveReport(() => readFileSync(path.join(root!, file)));
      counts[report.outcome]++;
      const line = `${file}: ${report.line}`;
      lines.push(line);
      if (report.failed) failures.push(line);
    }
    lines.push(
      `${files.length} saves: ${counts.Decoded} decoded, ${counts.UnsupportedVersion} unsupported, ${counts.NewerGame} from a newer game, ${counts.Corrupt} corrupt, ${counts.Error} errors`,
    );
    console.log(lines.join("\n"));
    expect(files.length, "no .sav file in the folder").toBeGreaterThan(0);
    expect(failures).toEqual([]);
  },
);
