import { join } from "node:path";
import { Schema } from "effect";
import { ContainersFile, type Feature, StringId } from "../../src/data/schema.ts";
import { hiddenLayerGroups } from "../../tools/extract/collectibles.ts";
import { buildContainers } from "../../tools/extract/containers.ts";
import { scanLayers } from "../../tools/extract/layers.ts";
import {
  createLootPlacementCollector,
  type LootPlacement,
} from "../../tools/extract/loot-placements.ts";
import { type LootIndex, readLootIndex } from "../../tools/extract/loot.ts";
import { fixtureRegion, openFixture, readJson, withStageContext } from "./helpers.ts";

export const containerFixture = (gameRoot?: string, tags?: ReadonlySet<string>) => {
  const game = openFixture(gameRoot);
  const collector = createLootPlacementCollector(game, hiddenLayerGroups(game), undefined, tags);
  scanLayers(game, fixtureRegion.worldDirs, [collector.visitor]);
  const lootIndex = readLootIndex(game);

  const buildWith = (
    placements: ReadonlyArray<LootPlacement>,
    pins: ReadonlyArray<Feature> = [],
    {
      loot = lootIndex,
      names,
      factWriters = new Set<string>(),
    }: {
      readonly loot?: LootIndex;
      readonly names?: ReadonlyMap<number, string>;
      readonly factWriters?: Pick<ReadonlySet<string>, "has">;
    } = {},
  ) =>
    withStageContext({}, (context) => {
      const dir = join(context.dataDir, "regions", fixtureRegion.id);
      const english = context.english;
      const written = buildContainers(
        names === undefined
          ? context
          : {
              ...context,
              english: { ...english, strings: new Map([...english.strings, ...names]) },
              useString: (id) => Schema.decodeSync(StringId)(String(id)),
            },
        fixtureRegion,
        dir,
        placements,
        { noLootParam: 0, missingTemplate: 0, noPosition: 0, herbNoPosition: 0 },
        pins,
        undefined,
        loot,
        collector.layerHashes,
        factWriters,
      );
      return {
        file: Schema.decodeUnknownSync(ContainersFile)(readJson(join(dir, written.file))),
        tables: written.tables,
        coverage: context.coverage.build("0.0.0.1"),
      };
    });
  return { collector, lootIndex, buildWith };
};
