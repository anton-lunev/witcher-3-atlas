import { Effect, Schema } from "effect";
import { expect, test } from "vitest";
import { SearchFile, LootFile, ContainersFile, ItemCatalogFile } from "../../src/data/schema.ts";
import { decodeManifest } from "../../src/data/manifest.ts";
import { buildSyntheticDataset } from "./synthetic-manifests.ts";

test("concurrent large manifests match inline decoding, including cross-record validation", async () => {
  const files = buildSyntheticDataset();
  const check = async <S extends Schema.ConstraintDecoder<unknown>>(schema: S, text: string) => {
    const expected = Schema.decodeSync(Schema.fromJsonString(schema))(text);
    const decoded = await Effect.runPromise(decodeManifest(schema, text));
    expect(JSON.stringify(decoded)).toBe(JSON.stringify(expected));
  };
  await Promise.all([
    check(SearchFile, files.searchJson),
    check(LootFile, files.lootJson),
    check(ContainersFile, files.containersJson),
    check(ItemCatalogFile, files.itemCatalogJson),
  ]);
  const broken = files.searchJson.replace('"region":0', '"region":999');
  expect(await Effect.runPromise(Effect.flip(decodeManifest(SearchFile, broken)))).toContain("999");
}, 30000);
