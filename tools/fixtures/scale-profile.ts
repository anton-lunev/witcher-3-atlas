// Magnitudes of a real-game extraction (counts and sizes only, measured with `tools/perf/shape.ts`
// on the 2026-12-11 extract, game build 4.04): what `--scale real` grows the fixture to. R1 is the
// region with the most pins, R2 the next; the fixture's one region becomes R1 and a copy of it R2.

export interface RegionScale {
  readonly features: number;
  readonly containers: number;
  readonly containerTemplates: number;
  readonly containerLayers: number;
  readonly featuredContainers: number;
  readonly containerFloors: number;
  readonly herbKinds: number;
  readonly herbPoints: number;
  readonly interiors: number;
  readonly merchants: number;
  readonly spawns: number;
  readonly quests: number;
  // Metres; the region's square side, so pins keep the real density.
  readonly side: number;
  // Tiles per level, coarsest first, of the regional art and the outdoor minimap.
  readonly regionalTiles: ReadonlyArray<number>;
  readonly outdoorTiles: ReadonlyArray<number>;
  // Average bytes of one tile, and of one interior floor picture.
  readonly regionalTileBytes: number;
  readonly outdoorTileBytes: number;
  readonly floorPictures: number;
  readonly floorPictureBytes: number;
}

export interface Scale {
  readonly regions: readonly [RegionScale, RegionScale];
  readonly items: number;
  readonly lootItems: number;
  readonly lootTables: number;
  readonly lootFiles: number;
  readonly lootQuests: number;
  readonly catalogQuests: number;
  readonly searchItems: number;
  readonly searchSpots: number;
  readonly searchQuests: number;
  readonly bestiary: number;
  readonly gwentCards: number;
  readonly gwentPlayers: number;
  readonly gwentDecks: number;
  readonly strings: number;
  readonly itemStrings: number;
  readonly bestiaryStrings: number;
  // Average characters of a string in the main, item and bestiary tables.
  readonly stringLength: number;
  readonly itemStringLength: number;
  readonly bestiaryStringLength: number;
  readonly itemIcons: number;
  readonly itemIconBytes: number;
  readonly bestiaryPictures: number;
  readonly bestiaryPictureBytes: number;
  readonly gwentPictures: number;
  readonly gwentPictureBytes: number;
}

export const REAL_SCALE: Scale = {
  regions: [
    {
      features: 833,
      containers: 10192,
      containerTemplates: 1193,
      containerLayers: 1037,
      featuredContainers: 630,
      containerFloors: 4311,
      herbKinds: 31,
      herbPoints: 16606,
      interiors: 797,
      merchants: 127,
      spawns: 641,
      quests: 185,
      side: 6000,
      regionalTiles: [1, 9, 36, 121],
      outdoorTiles: [1, 2, 4, 14, 44, 160, 585],
      regionalTileBytes: 288_000,
      outdoorTileBytes: 72_000,
      floorPictures: 413,
      floorPictureBytes: 6_500,
    },
    {
      features: 488,
      containers: 3544,
      containerTemplates: 610,
      containerLayers: 404,
      featuredContainers: 342,
      containerFloors: 1449,
      herbKinds: 30,
      herbPoints: 8891,
      interiors: 362,
      merchants: 50,
      spawns: 435,
      quests: 87,
      side: 7000,
      regionalTiles: [1, 4, 16, 64, 256],
      outdoorTiles: [1, 4, 16, 49, 156, 598],
      regionalTileBytes: 101_000,
      outdoorTileBytes: 36_500,
      floorPictures: 181,
      floorPictureBytes: 8_700,
    },
  ],
  items: 4087,
  lootItems: 2884,
  lootTables: 2529,
  lootFiles: 693,
  lootQuests: 177,
  catalogQuests: 310,
  searchItems: 1979,
  searchSpots: 2516,
  searchQuests: 389,
  bestiary: 129,
  gwentCards: 228,
  gwentPlayers: 139,
  gwentDecks: 56,
  strings: 9636,
  itemStrings: 926,
  bestiaryStrings: 278,
  stringLength: 90,
  itemStringLength: 34,
  bestiaryStringLength: 600,
  itemIcons: 1650,
  itemIconBytes: 2_850,
  bestiaryPictures: 247,
  bestiaryPictureBytes: 45_000,
  gwentPictures: 432,
  gwentPictureBytes: 13_300,
};
