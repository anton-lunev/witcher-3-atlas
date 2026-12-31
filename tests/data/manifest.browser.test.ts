import { Effect, Schema } from "effect";
import { expect, test, vi } from "vitest";
import {
  SearchFile,
  LootFile,
  ContainersFile,
  ItemCatalogFile,
  InteriorIndex,
  StringsFile,
} from "../../src/data/schema.ts";
import { FIXTURE_INTERIORS } from "../builders.ts";
import { decodeManifest, validatedSearchJson } from "../../src/data/manifest.ts";
import { buildSyntheticDataset, buildSyntheticSearchJson } from "./synthetic-manifests.ts";

test("a validation worker load failure releases concurrent callers and retries on the next file", async () => {
  const text = buildSyntheticSearchJson();
  const expected = Schema.decodeSync(Schema.fromJsonString(SearchFile))(text);
  const url = URL.createObjectURL(
    new Blob(["throw Error('load failed')"], { type: "text/javascript" }),
  );
  const NativeWorker = Worker;
  const read = () => Effect.runPromise(decodeManifest(SearchFile, text));
  try {
    vi.stubGlobal(
      "Worker",
      class extends NativeWorker {
        constructor() {
          super(url);
        }
      },
    );
    for (const file of await Promise.all([read(), read()])) {
      expect(validatedSearchJson(file)).toBeUndefined();
      expect(JSON.stringify(file)).toBe(JSON.stringify(expected));
    }
  } finally {
    vi.unstubAllGlobals();
    URL.revokeObjectURL(url);
  }
  expect(validatedSearchJson(await read())).toBeDefined();
}, 30000);

test("concurrent large manifests match inline decoding, including cross-record validation", async () => {
  const files = buildSyntheticDataset();
  const check = async <S extends Schema.ConstraintDecoder<unknown>>(schema: S, text: string) => {
    const expected = Schema.decodeSync(Schema.fromJsonString(schema))(text);
    const decoded = await Effect.runPromise(decodeManifest(schema, text));
    expect(decoded).toEqual(expected);
  };
  await Promise.all([
    check(SearchFile, files.searchJson),
    check(
      InteriorIndex,
      JSON.stringify({
        region: "fixture-land",
        interiors: Array.from({ length: 300 }, () => FIXTURE_INTERIORS).flat(),
      }),
    ),
    check(StringsFile, files.stringsJson),
    check(LootFile, files.lootJson),
    check(ContainersFile, files.containersJson),
    check(ItemCatalogFile, files.itemCatalogJson),
  ]);
  const broken = files.searchJson.replace('"region":0', '"region":999');
  for (const text of [broken, files.searchJson.slice(0, -1)]) {
    const expected = await Effect.runPromise(
      Effect.flip(Schema.decodeEffect(Schema.fromJsonString(SearchFile))(text)),
    );
    expect(await Effect.runPromise(Effect.flip(decodeManifest(SearchFile, text)))).toBe(
      String(expected),
    );
  }
}, 30000);
