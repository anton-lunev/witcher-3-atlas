import { join } from "node:path";
import { Schema } from "effect";
import { ITEM_DETAIL_SHARDS, itemShard } from "../../src/data/item-details.ts";
import { ItemCatalogFile, ItemDetailsFile, LootFile } from "../../src/data/schema.ts";
import { runExtract } from "../../tools/extract/run.ts";
import { emptyDir, fixtureGame, loadAtlas, readJson } from "./helpers.ts";

const reader =
  (dir: string) =>
  <S extends Schema.ConstraintDecoder<unknown>>(path: string | undefined, schema: S) => {
    if (path === undefined) throw new Error(`missing fixture file in ${dir}`);
    return Schema.decodeUnknownSync(schema)(readJson(join(dir, path)));
  };

export const extractFixture = async () => {
  const gameRoot = fixtureGame();
  const out = emptyDir();
  const entry = await runExtract({ gameRoot, out, detailRegions: ["fixture-land"] });
  const data = loadAtlas(out, "fixture-land");
  return { gameRoot, out, entry, data, read: reader(out), readRegion: reader(data.regionDir) };
};

export const extractItems = async () => {
  const fixture = await extractFixture();
  const {
    read,
    data: { atlas },
  } = fixture;
  const loot = read(atlas.loot, LootFile);
  const catalog = read(atlas.itemCatalog, ItemCatalogFile);
  const row = (id: string) => catalog.items.find((item) => item.id === id);
  const detail = (id: string) => {
    const path = loot.details?.[itemShard(id, ITEM_DETAIL_SHARDS)];
    return read(path, ItemDetailsFile).items.find((item) => item.id === id);
  };
  return { ...fixture, loot, catalog, row, detail };
};
