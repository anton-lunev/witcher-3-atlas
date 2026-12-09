import { Array as Arr, Schema } from "effect";

export const RegionId = Schema.String.pipe(Schema.brand("RegionId"));
export type RegionId = typeof RegionId.Type;

export const FeatureId = Schema.String.pipe(Schema.brand("FeatureId"));
export type FeatureId = typeof FeatureId.Type;

export const FloorId = Schema.String.pipe(Schema.brand("FloorId"));
export type FloorId = typeof FloorId.Type;

export const StringId = Schema.String.check(Schema.isPattern(/^[0-9]+$/)).pipe(
  Schema.brand("StringId"),
);
export type StringId = typeof StringId.Type;

export const QuestId = Schema.String.pipe(Schema.brand("QuestId"));
export type QuestId = typeof QuestId.Type;

export const ObjectiveId = Schema.String.pipe(Schema.brand("ObjectiveId"));
export type ObjectiveId = typeof ObjectiveId.Type;

export const LocaleTag = Schema.String.pipe(Schema.brand("LocaleTag"));
export type LocaleTag = typeof LocaleTag.Type;

export const WorldMetres = Schema.Finite.pipe(Schema.brand("WorldMetres"));
export type WorldMetres = typeof WorldMetres.Type;

export const LayerPixels = Schema.Finite.pipe(Schema.brand("LayerPixels"));
export type LayerPixels = typeof LayerPixels.Type;

// A tile column or row. Not checked for sign: a level without any tile has the
// empty box from 0 to -1 (Plan 03, Task 2).
export const TileCoord = Schema.Int.pipe(Schema.brand("TileCoord"));
export type TileCoord = typeof TileCoord.Type;

export const Expansion = Schema.Literals(["base", "hearts-of-stone", "blood-and-wine"]);
export type Expansion = typeof Expansion.Type;

export const LayerKind = Schema.Literals(["regional", "outdoor"]);
export type LayerKind = typeof LayerKind.Type;

export const SourceRef = Schema.Struct({
  bundle: Schema.String,
  depotPath: Schema.String,
  recordIndex: Schema.Natural,
  contentHash: Schema.String,
});
export type SourceRef = typeof SourceRef.Type;

export const WorldPoint = Schema.Struct({
  x: WorldMetres,
  y: WorldMetres,
});
export type WorldPoint = typeof WorldPoint.Type;

export const WorldPosition = Schema.Struct({ ...WorldPoint.fields, z: WorldMetres });
export type WorldPosition = typeof WorldPosition.Type;

export const Feature = Schema.Struct({
  id: FeatureId,
  sourceTag: Schema.String,
  kind: Schema.String,
  pinType: Schema.String,
  position: WorldPosition,
  teleportPosition: Schema.optionalKey(WorldPosition),
  nameStringId: Schema.optionalKey(StringId),
  expansion: Expansion,
  source: SourceRef,
});
export type Feature = typeof Feature.Type;

export const FeaturesFile = Schema.Struct({
  region: RegionId,
  features: Schema.Array(Feature),
});
export type FeaturesFile = typeof FeaturesFile.Type;

export const TileLevel = Schema.Struct({
  z: Schema.Natural,
  minX: TileCoord,
  maxX: TileCoord,
  minY: TileCoord,
  maxY: TileCoord,
  absent: Schema.Array(Schema.Struct({ x: TileCoord, y: TileCoord })),
});
export type TileLevel = typeof TileLevel.Type;

// Metres per pixel of each level, coarsest first: OpenLayers refuses a tile
// grid whose resolutions do not strictly decrease.
const Resolutions = Schema.NonEmptyArray(Schema.Finite.check(Schema.isGreaterThan(0))).check(
  Schema.makeFilter((resolutions) =>
    Arr.zip(resolutions, resolutions.slice(1)).every(([coarser, finer]) => finer < coarser)
      ? undefined
      : "each resolution must be smaller than the one before it (coarsest first)",
  ),
);

export const TileLayer = Schema.TaggedUnion({
  Available: {
    kind: LayerKind,
    urlTemplate: Schema.String,
    tileSize: Schema.Int.check(Schema.isGreaterThan(0)),
    origin: WorldPoint,
    resolutions: Resolutions,
    levels: Schema.Array(TileLevel),
  },
  Unavailable: {
    kind: LayerKind,
    reason: Schema.Literals(["not-in-build", "not-extracted"]),
  },
});
export type TileLayer = typeof TileLayer.Type;

export const ControlPoint = Schema.Struct({
  name: Schema.String,
  featureId: Schema.optionalKey(FeatureId),
  world: WorldPoint,
  layer: LayerKind,
  pixel: Schema.Struct({ x: LayerPixels, y: LayerPixels }),
  heldOut: Schema.Boolean,
});
export type ControlPoint = typeof ControlPoint.Type;

export const RegionManifest = Schema.Struct({
  id: RegionId,
  gameWorld: Schema.String,
  // Zero area is allowed: a settings table can have an empty visible rectangle.
  bounds: Schema.Struct({
    minX: WorldMetres,
    minY: WorldMetres,
    maxX: WorldMetres,
    maxY: WorldMetres,
  }).check(
    Schema.makeFilter(({ minX, minY, maxX, maxY }) => [
      ...(minX <= maxX ? [] : [{ path: ["minX"], issue: "minX must not be greater than maxX" }]),
      ...(minY <= maxY ? [] : [{ path: ["minY"], issue: "minY must not be greater than maxY" }]),
    ]),
  ),
  layers: Schema.Array(TileLayer),
  controlPoints: Schema.Array(ControlPoint),
  files: Schema.Struct({
    features: Schema.String,
    interiors: Schema.optionalKey(Schema.String),
    quests: Schema.optionalKey(Schema.String),
  }),
});
export type RegionManifest = typeof RegionManifest.Type;

// A record whose key schema has a check selects only the matching keys and
// drops the rest. Selection uses the encoded key, so keying on a plain string
// that decodes to a StringId makes a key such as "abc" fail instead.
const StringIdKey = Schema.String.pipe(Schema.decodeTo(StringId));

export const StringsFile = Schema.Struct({
  locale: LocaleTag,
  strings: Schema.Record(StringIdKey, Schema.String),
});
export type StringsFile = typeof StringsFile.Type;

export const CoverageSource = Schema.Struct({
  family: Schema.String,
  region: Schema.optionalKey(RegionId),
  found: Schema.Finite,
  emitted: Schema.Finite,
  expected: Schema.optionalKey(Schema.Finite),
  skipped: Schema.Array(Schema.Struct({ reason: Schema.String, count: Schema.Finite })),
});
export type CoverageSource = typeof CoverageSource.Type;

export const CoverageReport = Schema.Struct({
  gameBuild: Schema.String,
  sources: Schema.Array(CoverageSource),
  collisions: Schema.Array(
    Schema.Struct({
      region: RegionId,
      kind: Schema.String,
      sourceTag: Schema.String,
      ids: Schema.Array(FeatureId),
    }),
  ),
  unresolved: Schema.Array(
    Schema.Struct({
      kind: Schema.String,
      reference: Schema.String,
      reason: Schema.String,
    }),
  ),
  encodings: Schema.Array(
    Schema.Struct({
      region: RegionId,
      layer: LayerKind,
      setting: Schema.String,
      bytes: Schema.Finite,
    }),
  ),
});
export type CoverageReport = typeof CoverageReport.Type;

// Building interiors: each placed interior, its floors with their pictures and
// where each picture lies in the world, and the entrance pins linked to them.
export const InteriorId = Schema.String.pipe(Schema.brand("InteriorId"));
export type InteriorId = typeof InteriorId.Type;

export const FloorImage = Schema.Struct({
  // Relative to the region manifest's folder, as the app and validate-dist resolve it.
  path: Schema.String,
  width: Schema.Int.check(Schema.isGreaterThan(0)),
  height: Schema.Int.check(Schema.isGreaterThan(0)),
});
export type FloorImage = typeof FloorImage.Type;

export const InteriorFloor = Schema.Struct({
  id: FloorId,
  // The game's picture name, "" when the area has none.
  name: Schema.String,
  // Absent for an unmapped floor.
  image: Schema.optionalKey(FloorImage),
  centre: WorldPoint,
  // Degrees.
  yaw: Schema.Finite,
  metresPerPixel: Schema.Finite,
  footprint: Schema.Array(WorldPoint),
  minZ: WorldMetres,
  maxZ: WorldMetres,
});
export type InteriorFloor = typeof InteriorFloor.Type;

export const InteriorEntrance = Schema.Struct({
  featureId: FeatureId,
  floorId: FloorId,
  position: WorldPosition,
  link: Schema.Literals(["inside", "nearest"]),
  // Metres; 0 for an `inside` link.
  distance: Schema.Finite,
});
export type InteriorEntrance = typeof InteriorEntrance.Type;

export const Interior = Schema.Struct({
  id: InteriorId,
  kind: Schema.Literals(["entity", "component"]),
  tags: Schema.Array(Schema.String),
  position: WorldPosition,
  expansion: Expansion,
  floors: Schema.Array(InteriorFloor),
  entrances: Schema.Array(InteriorEntrance),
  source: SourceRef,
  evidence: Schema.Struct({
    placement: Schema.Literals(["entity-position", "component-position"]),
    footprint: Schema.Literals(["stored", "computed"]),
    entrances: Schema.Literal("position"),
  }),
});
export type Interior = typeof Interior.Type;

export const InteriorIndex = Schema.Struct({
  region: RegionId,
  interiors: Schema.Array(Interior),
});
export type InteriorIndex = typeof InteriorIndex.Type;

export const QuestType = Schema.Literals(["main", "secondary", "contract", "treasure-hunt"]);
export type QuestType = typeof QuestType.Type;

export const QuestEvidence = Schema.Struct({
  join: Schema.Literals(["layer-entity", "cooked-quest-pin", "community"]),
  bundle: Schema.String,
  depotPath: Schema.String,
  index: Schema.Natural,
});
export type QuestEvidence = typeof QuestEvidence.Type;

export const QuestPoint = Schema.TaggedStruct("Point", {
  tag: Schema.String,
  position: WorldPosition,
  featureId: Schema.optionalKey(FeatureId),
  floorId: Schema.optionalKey(FloorId),
  evidence: QuestEvidence,
});
export type QuestPoint = typeof QuestPoint.Type;

export const QuestSearchArea = Schema.TaggedStruct("SearchArea", {
  tag: Schema.String,
  centre: WorldPosition,
  radius: WorldMetres,
  floorId: Schema.optionalKey(FloorId),
  evidence: QuestEvidence,
});
export type QuestSearchArea = typeof QuestSearchArea.Type;

export const QuestMobileTarget = Schema.TaggedStruct("MobileTarget", {
  entityTag: Schema.String,
  knownPositions: Schema.Array(WorldPosition),
  evidence: Schema.Array(QuestEvidence),
});
export type QuestMobileTarget = typeof QuestMobileTarget.Type;

export const QuestUnresolved = Schema.TaggedStruct("Unresolved", {
  tag: Schema.optionalKey(Schema.String),
  reason: Schema.Literals(["no-map-pin", "no-tag", "other-region", "not-found"]),
});
export type QuestUnresolved = typeof QuestUnresolved.Type;

export const DirectLocation = Schema.Union([
  QuestPoint,
  QuestSearchArea,
  QuestMobileTarget,
  QuestUnresolved,
]);
export type DirectLocation = typeof DirectLocation.Type;

export const QuestConditionalTarget = Schema.TaggedStruct("ConditionalTarget", {
  condition: Schema.Literal("disabled-at-start"),
  target: DirectLocation,
});
export type QuestConditionalTarget = typeof QuestConditionalTarget.Type;

export const QuestLocation = Schema.Union([
  QuestPoint,
  QuestSearchArea,
  QuestMobileTarget,
  QuestUnresolved,
  QuestConditionalTarget,
]);
export type QuestLocation = typeof QuestLocation.Type;

export const QuestStart = Schema.Struct({
  marker: Schema.Literals(["notice-board", "quest-available"]),
  graph: Schema.Struct({
    bundle: Schema.String,
    depotPath: Schema.String,
    index: Schema.Natural,
  }),
  location: QuestLocation,
});
export type QuestStart = typeof QuestStart.Type;

export const QuestObjective = Schema.Struct({
  id: ObjectiveId,
  order: Schema.Natural,
  stage: Schema.Natural,
  branch: Schema.optionalKey(Schema.Int),
  textStringId: StringId,
  count: Schema.optionalKey(Schema.Natural),
  locations: Schema.Array(QuestLocation),
});
export type QuestObjective = typeof QuestObjective.Type;

export const Quest = Schema.Struct({
  id: QuestId,
  type: QuestType,
  titleStringId: StringId,
  expansion: Expansion,
  journal: Schema.Struct({ bundle: Schema.String, depotPath: Schema.String }),
  starts: Schema.Array(QuestStart),
  objectives: Schema.Array(QuestObjective),
});
export type Quest = typeof Quest.Type;

export const QuestIndex = Schema.Struct({
  region: RegionId,
  quests: Schema.Array(Quest),
});
export type QuestIndex = typeof QuestIndex.Type;

// The extractor's model of the game's vector art, from which it writes the art files
// (tools/extract/art.ts); no file the app reads holds it. Pin symbols are in twips of the
// game's 1920 × 1080 stage (20 per pixel), with the pin's anchor at (0, 0). Path data holds only
// absolute M, L, Q and Z, and a number has at most one decimal.
const PATH_NUMBER = String.raw`-?\d+(?:\.\d)?`;
const POINT = `${PATH_NUMBER} ${PATH_NUMBER}`;
export const PinPath = Schema.String.check(
  Schema.isPattern(new RegExp(`^(?:M${POINT}(?:L${POINT}|Q${POINT} ${POINT}|M${POINT}|Z)*)+$`)),
).pipe(Schema.brand("PinPath"));
export type PinPath = typeof PinPath.Type;

export const PinSymbolId = Schema.String.check(Schema.isPattern(/^[A-Za-z][A-Za-z0-9_]*$/)).pipe(
  Schema.brand("PinSymbolId"),
);
export type PinSymbolId = typeof PinSymbolId.Type;

export const PinPaintRole = Schema.Literals([
  "glyph",
  "dark",
  "disabled",
  "quest",
  "questAvailable",
  "travel",
  "heartsOfStone",
  "bloodAndWine",
]);
export type PinPaintRole = typeof PinPaintRole.Type;

const HexColour = Schema.String.check(Schema.isPattern(/^#[0-9a-f]{6}$/));

export const PinPaint = Schema.Struct({
  colour: HexColour,
  role: Schema.optionalKey(PinPaintRole),
  // Only below 1: the colour's alpha over 255, to 4 decimals. A pin symbol never has it.
  alpha: Schema.optionalKey(Schema.Finite.check(Schema.isBetween({ minimum: 0, maximum: 1 }))),
});
export type PinPaint = typeof PinPaint.Type;

const fill = { d: PinPath, paint: PinPaint };
const stroke = {
  d: PinPath,
  paint: PinPaint,
  width: Schema.Int.check(Schema.isGreaterThan(0)),
  cap: Schema.Literals(["round", "butt", "square"]),
  join: Schema.Literals(["round", "bevel", "miter"]),
  miterLimit: Schema.optionalKey(Schema.Finite.check(Schema.isGreaterThan(0))),
};
export const PinPaintLayer = Schema.TaggedUnion({ Fill: fill, Stroke: stroke });
export type PinPaintLayer = typeof PinPaintLayer.Type;

const image = {
  // The `contentHash` of the bitmap's size and pixels, which the extractor keeps beside the layers.
  bitmap: Schema.String.check(Schema.isPattern(/^[0-9a-f]{16}$/)),
  width: Schema.Int.check(Schema.isGreaterThan(0)),
  height: Schema.Int.check(Schema.isGreaterThan(0)),
  matrix: Schema.Tuple([
    Schema.Finite,
    Schema.Finite,
    Schema.Finite,
    Schema.Finite,
    Schema.Finite,
    Schema.Finite,
  ]),
  clip: PinPath,
  smooth: Schema.Boolean,
};
export const PinFilter = Schema.Struct({
  type: Schema.Literals(["dropShadow", "glow"]),
  colour: HexColour,
  alpha: Schema.Finite.check(Schema.isBetween({ minimum: 0, maximum: 1 })),
  blurX: Schema.Finite.check(Schema.isGreaterThanOrEqualTo(0)),
  blurY: Schema.Finite.check(Schema.isGreaterThanOrEqualTo(0)),
  passes: Schema.Int.check(Schema.isBetween({ minimum: 1, maximum: 31 })),
  strength: Schema.Finite.check(Schema.isGreaterThanOrEqualTo(0)),
  angle: Schema.Finite,
  distance: Schema.Finite,
  knockout: Schema.Boolean,
});
export type PinFilter = typeof PinFilter.Type;
export const PinFilteredLayer = Schema.TaggedUnion({ Fill: fill, Stroke: stroke, Image: image });
export type PinFilteredLayer = typeof PinFilteredLayer.Type;
export const PinLayer = Schema.TaggedUnion({
  Fill: fill,
  Stroke: stroke,
  Image: image,
  Clip: { clips: Schema.NonEmptyArray(PinPath), layers: Schema.NonEmptyArray(PinPaintLayer) },
  Filter: {
    filters: Schema.NonEmptyArray(PinFilter),
    layers: Schema.NonEmptyArray(PinFilteredLayer),
  },
});
export type PinLayer = typeof PinLayer.Type;

export const PinSymbol = Schema.Struct({
  id: PinSymbolId,
  frame: Schema.Natural,
  viewBox: Schema.Tuple([
    Schema.Int,
    Schema.Int,
    Schema.Int.check(Schema.isGreaterThan(0)),
    Schema.Int.check(Schema.isGreaterThan(0)),
  ]),
  layers: Schema.NonEmptyArray(PinLayer),
});
export type PinSymbol = typeof PinSymbol.Type;

// The art files the extractor writes from the model (docs/data-sources.md, Art files), relative to
// atlas.json: an SVG document, or a lossless WebP or PNG for an element that is one bitmap.
export const ArtFile = Schema.String.check(
  Schema.isPattern(/^data\/(?:pins|ui)\/[A-Za-z][A-Za-z0-9_-]*\.[0-9a-f]{16}\.(?:svg|webp|png)$/),
);
export type ArtFile = typeof ArtFile.Type;

// One file per device pixel ratio 1, 2 and 3: no line is thinner than one device pixel, and a
// bitmap drawn smaller than its pixels is sampled on the device pixels. Equal files share one name.
export const ArtFiles = Schema.Tuple([ArtFile, ArtFile, ArtFile]);
export type ArtFiles = typeof ArtFiles.Type;

const CssPixels = Schema.Int.check(Schema.isGreaterThan(0));

// A pin's picture at one scale: its size in CSS px, and where the pin's anchor lies in it.
export const PinPicture = Schema.Struct({
  files: ArtFiles,
  width: CssPixels,
  height: CssPixels,
  anchor: Schema.Tuple([Schema.Finite, Schema.Finite]),
});
export type PinPicture = typeof PinPicture.Type;

export const PinArt = Schema.Struct({
  id: PinSymbolId,
  viewBox: PinSymbol.fields.viewBox,
  map: PinPicture,
  legend: PinPicture,
});
export type PinArt = typeof PinArt.Type;

export const PinSymbolsFile = Schema.Struct({
  source: SourceRef,
  spriteClass: Schema.String,
  symbols: Schema.Array(PinArt),
});
export type PinSymbolsFile = typeof PinSymbolsFile.Type;

// The interface elements of the game's menu movies, in the layer model of the
// pin symbols. A frame is drawn as a nine-slice image, a symbol at its size, a
// bitmap from CSS.
export const UiElementName = Schema.String.check(Schema.isPattern(/^[a-z][A-Za-z0-9]*$/)).pipe(
  Schema.brand("UiElementName"),
);
export type UiElementName = typeof UiElementName.Type;

export const UiSymbol = Schema.Struct({
  name: UiElementName,
  viewBox: PinSymbol.fields.viewBox,
  layers: Schema.NonEmptyArray(PinLayer),
});
export type UiSymbol = typeof UiSymbol.Type;

export const UiFrame = Schema.Struct({
  ...UiSymbol.fields,
  // Stage pixels from each edge.
  slice: Schema.Finite.check(Schema.isGreaterThan(0)),
  // The centre slice is drawn too.
  fill: Schema.Boolean,
});
export type UiFrame = typeof UiFrame.Type;

// The files of the interface elements. A symbol is drawn at its size, a frame as a nine-slice
// image with its slice in CSS px, a bitmap from CSS.
export const UiSymbolArt = Schema.Struct({
  name: UiElementName,
  files: ArtFiles,
  width: CssPixels,
  height: CssPixels,
});
export type UiSymbolArt = typeof UiSymbolArt.Type;

export const UiFrameArt = Schema.Struct({
  ...UiSymbolArt.fields,
  slice: CssPixels,
  // The centre slice is drawn too.
  fill: Schema.Boolean,
});
export type UiFrameArt = typeof UiFrameArt.Type;

export const UiBitmapArt = Schema.Struct({
  name: UiElementName,
  file: ArtFile,
  width: CssPixels,
  height: CssPixels,
});
export type UiBitmapArt = typeof UiBitmapArt.Type;

export const UiElementsFile = Schema.Struct({
  // One per movie read: worldmap, overlay, common, journal.
  sources: Schema.Array(SourceRef),
  frames: Schema.Array(UiFrameArt),
  symbols: Schema.Array(UiSymbolArt),
  bitmaps: Schema.Array(UiBitmapArt),
  // The selected pin's glow (`pinGlow`) at the map's scale, centred on the pin's anchor.
  glow: Schema.optionalKey(PinPicture),
});
export type UiElementsFile = typeof UiElementsFile.Type;

// The game's names of the pin types that occur in this build and of the five filter categories.
// A type or category whose key the English table lacks has no `nameStringId`.
export const LegendFile = Schema.Struct({
  pinTypes: Schema.Array(
    Schema.Struct({ pinType: Schema.String, nameStringId: Schema.optionalKey(StringId) }),
  ),
  categories: Schema.Array(
    Schema.Struct({ id: Schema.String, nameStringId: Schema.optionalKey(StringId) }),
  ),
});
export type LegendFile = typeof LegendFile.Type;

export const AtlasEntry = Schema.Struct({
  schemaVersion: Schema.Literal(1),
  gameBuild: Schema.String,
  regions: Schema.Array(
    Schema.Struct({
      id: RegionId,
      manifest: Schema.String,
      nameStringIds: Schema.Array(StringId),
    }),
  ),
  locales: Schema.Array(
    Schema.Struct({
      tag: LocaleTag,
      table: Schema.String,
      strings: Schema.String,
    }),
  ),
  coverage: Schema.String,
  // The legend file relative to atlas.json.
  legend: Schema.String,
  // The pin art index relative to atlas.json; absent when the game has no usable movie.
  pinSymbols: Schema.optionalKey(Schema.String),
  // The interface elements index relative to atlas.json; absent when the game has none of the menu movies.
  uiElements: Schema.optionalKey(Schema.String),
});
export type AtlasEntry = typeof AtlasEntry.Type;
