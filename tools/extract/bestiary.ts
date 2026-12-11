import { Schema } from "effect";
import {
  BestiaryFile,
  MonstersFile,
  type MonsterSpawn,
  type RegionId,
} from "../../src/data/schema.ts";
import { writeHashed } from "../hash.ts";
import { stableJson } from "./json.ts";

const encodeBestiary = Schema.encodeSync(BestiaryFile);
const encodeMonsters = Schema.encodeSync(MonstersFile);

// The bestiary file in `dataDir`; its name relative to `dataDir`.
export function writeBestiary(dataDir: string, file: BestiaryFile): string {
  return writeHashed(dataDir, "bestiary", "json", stableJson(encodeBestiary(file)));
}

// A region's spawns; its name relative to `regionDir`.
export function writeMonsters(
  region: RegionId,
  regionDir: string,
  spawns: ReadonlyArray<MonsterSpawn>,
): string {
  return writeHashed(regionDir, "monsters", "json", stableJson(encodeMonsters({ region, spawns })));
}
