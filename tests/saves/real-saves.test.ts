import { readFileSync, readdirSync } from "node:fs";
import path from "node:path";
import { describe, expect, test } from "vitest";
import type { SaveDecodeResult } from "../../src/data/schema.ts";
import { decodeSave } from "../../src/saves/decode.ts";
import { readContainer, readVersions } from "../../src/saves/formats/sav3.ts";

const root = process.env["ATLAS_SAVES_ROOT"];

// Saves are personal data: the lines name files, versions and counts, never what a save holds.
const partsOf = (result: Extract<SaveDecodeResult, { _tag: "Decoded" }>): string => {
  const { inventory, facts, knownRecipes } = result.snapshot;
  return [
    inventory === undefined
      ? "inventory absent"
      : `inventory ${inventory.items.length} items, ${inventory.equipped.length} equipped`,
    inventory?.stash === undefined ? "stash absent" : `stash ${inventory.stash.length}`,
    facts === undefined ? "facts absent" : `facts ${facts.length}`,
    knownRecipes === undefined ? "recipes absent" : `recipes ${knownRecipes.length}`,
  ].join(", ");
};

const versionsOf = (bytes: Uint8Array): string => {
  try {
    const { saveVersion, gameVersion } = readVersions(readContainer(bytes));
    return `save ${saveVersion}, game ${gameVersion}`;
  } catch {
    return "versions unreadable";
  }
};

describe.skipIf(root === undefined)("the saves in ATLAS_SAVES_ROOT", () => {
  test("every save decodes or is listed as unsupported", () => {
    const files = readdirSync(root!)
      .filter((name) => name.toLowerCase().endsWith(".sav"))
      .toSorted();
    const lines: Array<string> = [];
    const failures: Array<string> = [];
    const counts = { Decoded: 0, UnsupportedVersion: 0, NewerGame: 0, Corrupt: 0 };
    for (const file of files) {
      const bytes = new Uint8Array(readFileSync(path.join(root!, file)));
      const result = decodeSave(bytes);
      counts[result._tag]++;
      const head = `${file}: ${versionsOf(bytes)}`;
      switch (result._tag) {
        case "Decoded": {
          const { snapshot } = result;
          lines.push(`${head}: Decoded (${partsOf(result)})`);
          // Version 64 has no decoded facts; later versions should always carry both.
          if (snapshot.saveVersion >= 66 && snapshot.inventory === undefined) {
            failures.push(`${file}: decoded without its inventory`);
          }
          if (snapshot.saveVersion >= 66 && snapshot.facts === undefined) {
            failures.push(`${file}: decoded without its facts`);
          }
          break;
        }
        case "UnsupportedVersion":
          lines.push(`${head}: Unsupported`);
          break;
        // After a game patch: the decoder needs updating for the new format.
        case "NewerGame": {
          const { reason, offset } = result.error;
          const detail =
            reason === undefined ? "new save version" : `${reason} at offset ${offset}`;
          lines.push(`${head}: From a newer game (${detail})`);
          failures.push(`${file}: from a newer game (${detail})`);
          break;
        }
        case "Corrupt": {
          const { reason, offset, truncated } = result.error;
          const detail = `${reason} at offset ${offset}${truncated ? ", truncated" : ""}`;
          lines.push(`${head}: Corrupt (${detail})`);
          failures.push(`${file}: corrupt (${detail})`);
          break;
        }
      }
    }
    lines.push(
      `${files.length} saves: ${counts.Decoded} decoded, ${counts.UnsupportedVersion} unsupported, ${counts.NewerGame} from a newer game, ${counts.Corrupt} corrupt`,
    );
    console.log(lines.join("\n"));
    expect(files.length, "no .sav file in the folder").toBeGreaterThan(0);
    expect(failures).toEqual([]);
  }, 600_000);
});
