import type { Feature, SourceRef } from "../data/schema.ts";

interface Mouth {
  readonly floorId: string;
  readonly tag: string;
  readonly position: (typeof Feature.Encoded)["position"];
  readonly source: Omit<SourceRef, "bundle">;
}

// Zero terrain samples in tools/atlas3d/portals.mjs, matched to a single unmarked plan
// and within half a metre of its opaque floor image. recordIndex counts 16-bit samples.
export const sceneMouths: Readonly<Record<string, ReadonlyArray<Mouth>>> = {
  skellige: [
    {
      floorId: "78F4A106-4C42ECCD-43D26B87-7E3B3FB2.61A9E9EF-452F6EE7-5855D2A4-7F117EF2",
      tag: "terrain_ard_skellig_castle_cave",
      position: { x: 858.98, y: 568.93, z: 74.92 },
      source: {
        depotPath: "levels/skellige/terrain_tiles/tile_18_x_19_res512.w2ter.2.buffer",
        recordIndex: 114523,
        contentHash: "a16227577aa24756",
      },
    },
    {
      floorId: "0DFA586E-44352A52-39372694-5EDF9AA8.61A9E9EF-452F6EE7-5855D2A4-7F117EF2",
      tag: "terrain_hidden_elven_cave_exit_route_02",
      position: { x: 234.18, y: 644.63, z: 97.53 },
      source: {
        depotPath: "levels/skellige/terrain_tiles/tile_18_x_17_res512.w2ter.2.buffer",
        recordIndex: 199169,
        contentHash: "2c694eaf090f2d93",
      },
    },
    {
      floorId: "4AFC4CDB-494B2C74-285F0A8E-025B97F2.61A9E9EF-452F6EE7-5855D2A4-7F117EF2",
      tag: "terrain_mq2052_cave_02",
      position: { x: 589.45, y: -686.13, z: 39.5 },
      source: {
        depotPath: "levels/skellige/terrain_tiles/tile_13_x_18_res512.w2ter.2.buffer",
        recordIndex: 16140,
        contentHash: "29a42dca2ccd8832",
      },
    },
    {
      floorId: "DD2D26A4-4144DC98-5E116AB2-AD82DA64.61A9E9EF-452F6EE7-5855D2A4-7F117EF2",
      tag: "terrain_prison_island_dungeon",
      position: { x: -1357.9, y: 434.85, z: 11.29 },
      source: {
        depotPath: "levels/skellige/terrain_tiles/tile_17_x_10_res512.w2ter.2.buffer",
        recordIndex: 225886,
        contentHash: "adbb85e3d3e82a89",
      },
    },
    {
      floorId: "0A267557-45E78DBC-C5403FB5-ECCB4EE8.61A9E9EF-452F6EE7-5855D2A4-7F117EF2",
      tag: "terrain_sk12_tomb_1_02",
      position: { x: 113.33, y: 502.8, z: 20.9 },
      source: {
        depotPath: "levels/skellige/terrain_tiles/tile_18_x_16_res512.w2ter.2.buffer",
        recordIndex: 40184,
        contentHash: "cf19da6007de013f",
      },
    },
    {
      floorId: "1035E288-407D2CD0-3D812490-AD7385F1.61A9E9EF-452F6EE7-5855D2A4-7F117EF2",
      tag: "terrain_skellige_bear_cave_entrance_tile_28_16_02",
      position: { x: 2876.11, y: -18.47, z: 53.58 },
      source: {
        depotPath: "levels/skellige/terrain_tiles/tile_15_x_28_res512.w2ter.2.buffer",
        recordIndex: 241314,
        contentHash: "3417f0dc655b7fe1",
      },
    },
    {
      floorId: "780A7AAD-41ED3BCE-ECC3FF92-CBE168C5.61A9E9EF-452F6EE7-5855D2A4-7F117EF2",
      tag: "terrain_wet_belly_cave_01",
      position: { x: 1424.03, y: 1979.05, z: 9.57 },
      source: {
        depotPath: "levels/skellige/terrain_tiles/tile_24_x_22_res512.w2ter.2.buffer",
        recordIndex: 124466,
        contentHash: "f6ceaf47ba7747e0",
      },
    },
  ],
  toussaint: [
    {
      floorId: "FB0E0B13-425909B7-1689E6AF-6EE66172.F841C668-4D1BBBA8-5EB1BBA8-F43C28D1",
      tag: "terrain_catacombs001",
      position: { x: -467.53, y: -1474.85, z: 85.47 },
      source: {
        depotPath: "dlc/bob/data/levels/bob/terrain_tiles/tile_10_x_14_res512.w2ter.2.buffer",
        recordIndex: 26178,
        contentHash: "535f26b7e0719cfe",
      },
    },
  ],
  "velen-novigrad": [
    {
      floorId: "E03208B2-41104BFE-A0FAFC9B-7385159A.61A9E9EF-452F6EE7-5855D2A4-7F117EF2",
      tag: "lynx_dungeon_entrance",
      position: { x: 422.06, y: 2253.48, z: 10 },
      source: {
        depotPath: "levels/novigrad/terrain_tiles/tile_35_x_25_res512.w2ter.2.buffer",
        recordIndex: 4736,
        contentHash: "a7f6d17fbb034f3a",
      },
    },
    {
      floorId: "347731E6-4ECFB01B-41B276A0-008585E8.61A9E9EF-452F6EE7-5855D2A4-7F117EF2",
      tag: "terrain_ep1_crypt_01",
      position: { x: 2551.21, y: 2533.26, z: 4.35 },
      source: {
        depotPath: "levels/novigrad/terrain_tiles/tile_36_x_36_res512.w2ter.2.buffer",
        recordIndex: 133942,
        contentHash: "6990d34c2314d7b3",
      },
    },
    {
      floorId: "5B08A3CE-4F249EFC-543406AC-BFDD7455.61A9E9EF-452F6EE7-5855D2A4-7F117EF2",
      tag: "terrain_everec_crypt_1",
      position: { x: 2159.36, y: 2041.44, z: 46.01 },
      source: {
        depotPath: "levels/novigrad/terrain_tiles/tile_33_x_34_res512.w2ter.2.buffer",
        recordIndex: 232712,
        contentHash: "db5be0eff5dcbab6",
      },
    },
    {
      floorId: "8DFF45B4-4B9D96EC-5E3E04A2-A29635CD.61A9E9EF-452F6EE7-5855D2A4-7F117EF2",
      tag: "terrain_novigrad_q111_cave_07",
      position: { x: 997.38, y: -1018.62, z: 9.29 },
      source: {
        depotPath: "levels/novigrad/terrain_tiles/tile_17_x_28_res512.w2ter.2.buffer",
        recordIndex: 148643,
        contentHash: "5660756d0e9b57ee",
      },
    },
    {
      floorId: "170EA543-4D3CCDBA-DF09D79C-04CAB9BC.61A9E9EF-452F6EE7-5855D2A4-7F117EF2",
      tag: "terrain_simpa_shrine_cave_01",
      position: { x: 2053.53, y: -64.64, z: 52.88 },
      source: {
        depotPath: "levels/novigrad/terrain_tiles/tile_22_x_33_res512.w2ter.2.buffer",
        recordIndex: 172007,
        contentHash: "f2630cdf58848abf",
      },
    },
  ],
  "white-orchard": [
    {
      floorId: "F0509594-449EA93B-5F68C490-0976FF72.61A9E9EF-452F6EE7-5855D2A4-7F117EF2",
      tag: "terrain_prologue_well_cave_01",
      position: { x: 31.01, y: -261.96, z: 13.11 },
      source: {
        depotPath: "levels/prolog_village/terrain_tiles/tile_5_x_8_res256.w2ter.2.buffer",
        recordIndex: 59199,
        contentHash: "4009f727a6d57223",
      },
    },
  ],
};
