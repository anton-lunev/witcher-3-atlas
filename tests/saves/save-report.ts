import type { SaveDecodeResult, SaveSnapshot } from "../../src/data/schema.ts";
import { decodeSave } from "../../src/saves/decode.ts";
import { readContainer, readVersions } from "../../src/saves/formats/sav3.ts";

const partsOf = ({ inventory, facts, knownRecipes }: SaveSnapshot): string =>
  [
    inventory === undefined
      ? "inventory absent"
      : `inventory ${inventory.items.length} items, ${inventory.equipped.length} equipped`,
    inventory?.stash === undefined ? "stash absent" : `stash ${inventory.stash.length}`,
    facts === undefined ? "facts absent" : `facts ${facts.length}`,
    knownRecipes === undefined ? "recipes absent" : `recipes ${knownRecipes.length}`,
  ].join(", ");

const versionsOf = (bytes: Uint8Array): string => {
  try {
    const { saveVersion, gameVersion, resourceVersion } = readVersions(readContainer(bytes));
    return `save ${saveVersion}, game ${gameVersion}, resource ${resourceVersion}`;
  } catch {
    return "versions unreadable";
  }
};

// Both decoder reasons and thrown errors can quote text from a save.
export function saveReport(read: () => Uint8Array): {
  readonly outcome: SaveDecodeResult["_tag"] | "Error";
  readonly line: string;
  readonly failed: boolean;
} {
  try {
    const bytes = read();
    const result = decodeSave(bytes);
    const outcome = result._tag;
    const head = `${versionsOf(bytes)}: ${outcome}`;
    switch (outcome) {
      case "Decoded": {
        const { snapshot } = result;
        const unread = snapshot.unread?.map(({ part, reason }) => `${part} (${reason})`).join(", ");
        const failed =
          !!unread ||
          (snapshot.saveVersion >= 66 &&
            (snapshot.inventory === undefined || snapshot.facts === undefined));
        const line = `${head} (${partsOf(snapshot)})`;
        return { outcome, line: unread ? `${line}, unread: ${unread}` : line, failed };
      }
      case "UnsupportedVersion":
        return { outcome, line: head, failed: false };
      case "NewerGame":
      case "Corrupt": {
        const { offset } = result.error;
        const location = offset === undefined ? "" : ` at offset ${offset}`;
        const truncated = outcome === "Corrupt" && result.error.truncated ? ", truncated" : "";
        return { outcome, line: head + location + truncated, failed: true };
      }
    }
  } catch {
    return { outcome: "Error", line: "Read or decoder error", failed: true };
  }
}
