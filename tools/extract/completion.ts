import { join } from "node:path";
import { Schema } from "effect";
import { completionKeys, completionTags } from "../../src/data/completion.ts";
import {
  CompletionFile,
  CompletionKeysFile,
  ContainersFile,
  FeaturesFile,
  MerchantsFile,
  QuestIndex,
} from "../../src/data/schema.ts";
import { writeHashed } from "../hash.ts";
import { stableJson } from "./json.ts";
import type { ExtractContext } from "./run.ts";
import { readJson, type WrittenRegion } from "./search.ts";

const encodeTotals = Schema.encodeSync(CompletionFile);
const encodeKeys = Schema.encodeSync(CompletionKeysFile);

// Reads back the files this run wrote, so the totals are counted from exactly what ships, by the
// region page's own rule (src/data/completion.ts). Returns the totals and keys file names.
export function buildCompletion(
  context: Pick<ExtractContext, "dataDir" | "coverage">,
  regions: ReadonlyArray<WrittenRegion>,
): { readonly totals: string; readonly keys: string } {
  const counted = regions.flatMap(({ id, dir, files }) => {
    const optional = <S extends Schema.ConstraintDecoder<unknown>>(
      file: string | undefined,
      schema: S,
    ): S["Type"] | undefined =>
      file === undefined ? undefined : readJson(join(dir, file), schema);
    const sources = {
      features: readJson(join(dir, files.features), FeaturesFile).features,
      featured: optional(files.featuredContainers, ContainersFile),
      quests: optional(files.quests, QuestIndex),
      merchants: optional(files.merchants, MerchantsFile),
    };
    const groups = completionKeys(sources);
    return groups.length === 0 ? [] : [{ region: id, groups, tags: completionTags(sources) }];
  });
  const keyCount = counted.reduce(
    (sum, { groups }) => sum + groups.reduce((inner, { keys }) => inner + keys.length, 0),
    0,
  );
  context.coverage.source({ family: "completion", found: keyCount, emitted: keyCount });
  const totals = writeHashed(
    context.dataDir,
    "completion",
    "json",
    stableJson(
      encodeTotals({
        regions: counted.map(({ region, groups }) => ({
          region,
          groups: groups.map(({ group, keys }) => ({ group, total: keys.length })),
        })),
      }),
    ),
  );
  const keys = writeHashed(
    context.dataDir,
    "completion-keys",
    "json",
    stableJson(encodeKeys({ regions: counted })),
  );
  return { totals, keys };
}
