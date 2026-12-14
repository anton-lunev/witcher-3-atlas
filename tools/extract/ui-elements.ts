import { Order, Schema } from "effect";
import { type SourceRef, UiBitmapArt, UiElementsFile } from "../../src/data/schema.ts";
import { MAP_SCALE } from "../../src/map/pin-symbols.ts";
import type {
  GwentCardPartName,
  UiBitmapName,
  UiSymbolName,
} from "../../src/ui/ui-element-names.ts";
import { writeHashed } from "../hash.ts";
import { ArtWriter } from "./art.ts";
import { stableJson } from "./json.ts";
import { UiFrame, UiSymbol } from "./model.ts";
import {
  type FrameWalkOptions,
  PIN_MOVIE,
  type PinBitmaps,
  type PinSources,
  TWIPS_PER_PIXEL,
  findPlacement,
  hex,
  loadMovie,
  walkFrame,
  type WalkedFrame,
} from "./pin-symbols.ts";
import { wholeView, type SvgBitmap } from "./svg.ts";
import type { ExtractContext } from "./run.ts";
import type { SwfFrame, SwfMovie } from "./swf.ts";
import { rounded } from "./swf-shapes.ts";

/** The menu movies the interface elements are read from, by the name `UI_ELEMENTS` uses. */
export const UI_MOVIES: Readonly<
  Record<"worldmap" | "overlay" | "common" | "journal" | "deckBuilder", string>
> = {
  worldmap: PIN_MOVIE,
  overlay: "gameplay/gui_new/swf/overlay/panel_overlay.redswf",
  common: "gameplay/gui_new/swf/common/panel_common.redswf",
  journal: "gameplay/gui_new/swf/journal/panel_journal_quests.redswf",
  deckBuilder: "gameplay/gui_new/swf/gwint/deck_builder.redswf",
};

export interface UiElementSource {
  /** The sprite of this SymbolClass name; the movie's root timeline when absent. */
  readonly className?: string;
  /** The frame of that sprite (frame 0 when absent). */
  readonly label?: string;
  /** Inside it, the first placement in depth order whose path, joined with "/", matches. */
  readonly child?: RegExp;
  /** That placement's sprite, at the frame with this label; a placement whose sprite has no such frame does not match. */
  readonly childLabel?: string;
  /**
   * The search for `child` passes through a sprite whose path matches one of these at the frame
   * with its label, and through any other sprite at its frame labelled `up`.
   */
  readonly frames?: ReadonlyArray<readonly [RegExp, string]>;
  /** Where the ActionScript puts the found child at run time, in stage pixels: it replaces the child's matrix. */
  readonly place?: { readonly scale: number; readonly x: number; readonly y: number };
}

export interface UiElementEntry {
  readonly name: string;
  readonly kind: "frame" | "symbol" | "bitmap";
  readonly movie: keyof typeof UI_MOVIES;
  readonly source: UiElementSource;
  /** Keeps the placements whose path, joined with "/", matches one of these, with everything under them; all when absent. */
  readonly keep?: ReadonlyArray<RegExp>;
  /** Leaves out the fills of this colour and alpha (`#rrggbbaa`): a frame whose panel fill is the host's background. */
  readonly withoutFill?: string;
  /** Keeps only the paints of this colour (`#rrggbb`). */
  readonly onlyColour?: string;
  /** The size in stage pixels; another size is a finding. */
  readonly size: readonly [number, number];
  /** The picture's box in stage pixels (x, y, width, height) instead of the drawing's bounds. */
  readonly box?: readonly [number, number, number, number];
  readonly slice?: number;
  readonly fill?: boolean;
}

/**
 * A row of `UI_ELEMENTS`. A symbol row's name is a `UiSymbolName` and a bitmap
 * row's a `UiBitmapName`, so a name the browser draws cannot be misspelled in
 * the table, and a frame row has a slice; `uiElements` and the tests take any
 * `UiElementEntry`.
 */
export type UiElementRow = UiElementEntry &
  (
    | { readonly kind: "symbol"; readonly name: UiSymbolName }
    | { readonly kind: "bitmap"; readonly name: UiBitmapName }
    | { readonly kind: "frame"; readonly slice: number }
  );

/** The placements named `name`, with everything under them. */
const named = (name: string): RegExp => new RegExp(`^${name}(/|$)`);

/** The journal's sprites of the quest types' accent bars, the region crests and the group arrows. */
const BAR = "panel_journal_quests_fla.mc_list_type_header_38";
const CREST = "panel_journal_quests_fla.mc_crests_8";
const ARROWS = "panel_journal_quests_fla.DropDownArrows_39";

// The deck builder draws a card at its "deckBuilder" state, 188 × 355 round the card's origin, and
// places the parts there (`CardSlot.updateCardSetup`, docs/ui.md section 6.23). Each part is drawn
// over one box, so the browser stacks them without positions of its own: the card and the 9 × 7 px
// the hero badge reaches past its top left corner.
const CARD_SCALE = 355 / 584;
const CARD_BOX = [-103, -184.5, 197, 362] as const;
const CORNER = { scale: CARD_SCALE, x: -94, y: -177 };

const cardPart = (
  name: GwentCardPartName,
  child: string,
  label: string,
  place: { readonly scale: number; readonly x: number; readonly y: number },
  size: readonly [number, number],
): UiElementRow => ({
  name,
  kind: "symbol",
  movie: "deckBuilder",
  source: {
    className: "CardSlotRef",
    label: "normal",
    child: new RegExp(`^${child}$`),
    childLabel: label,
    place,
  },
  size,
  box: CARD_BOX,
});

// TYPE_ICON_OFFSET_X and _Y and EFFECT_OFFSET_X are ints, so 68.5, 167.5 and 43.5 are 68, 167 and 43.
const ROW = { scale: CARD_SCALE, x: -94 + 68 * CARD_SCALE, y: -177 + 167 * CARD_SCALE };
const ABILITY = { scale: CARD_SCALE, x: -94 + 43 * CARD_SCALE, y: 0 };
const DESC = { scale: CARD_SCALE, x: 0, y: 177 };

const GWENT_CARD_PARTS: ReadonlyArray<UiElementRow> = [
  cardPart("gwentBannerMonsters", "mcFactionBanner", "NoMansLand", CORNER, [50.43, 282.02]),
  cardPart("gwentBannerNilfgaard", "mcFactionBanner", "Nilfgaard", CORNER, [49.88, 277.79]),
  cardPart("gwentBannerNorthernRealms", "mcFactionBanner", "NorthKingdom", CORNER, [50.73, 282.02]),
  cardPart("gwentBannerScoiatael", "mcFactionBanner", "Scoiatael", CORNER, [51.04, 282.02]),
  cardPart("gwentBannerSkellige", "mcFactionBanner", "Skellige", CORNER, [51.06, 282.05]),
  cardPart("gwentBadgeHero", "mcPowerIndicator", "Hero", CORNER, [107.38, 107.39]),
  cardPart("gwentBadgeDefault", "mcPowerIndicator", "Default", CORNER, [54.13, 54.58]),
  cardPart("gwentBadgeHorn", "mcPowerIndicator", "horn", CORNER, [56.8, 54.58]),
  cardPart("gwentBadgeClearsky", "mcPowerIndicator", "clearsky", CORNER, [56.8, 56.8]),
  cardPart("gwentBadgeFrost", "mcPowerIndicator", "frost", CORNER, [56.8, 56.95]),
  cardPart("gwentBadgeFog", "mcPowerIndicator", "fog", CORNER, [56.8, 54.58]),
  cardPart("gwentBadgeRain", "mcPowerIndicator", "rain", CORNER, [54.13, 58.72]),
  cardPart("gwentBadgeDummy", "mcPowerIndicator", "dummy", CORNER, [56.8, 56.8]),
  cardPart("gwentBadgeScorch", "mcPowerIndicator", "scorch", CORNER, [54.13, 56.8]),
  cardPart("gwentBadgeMushroom", "mcPowerIndicator", "mushroom", CORNER, [54.13, 56.8]),
  cardPart("gwentBadgeStorm", "mcPowerIndicator", "storm", CORNER, [56.8, 54.58]),
  cardPart("gwentRowRangedMelee", "mcTypeIcon", "RangedMelee", ROW, [47.04, 47.04]),
  cardPart("gwentRowMelee", "mcTypeIcon", "Melee", ROW, [47.04, 47.04]),
  cardPart("gwentRowRanged", "mcTypeIcon", "Ranged", ROW, [47.04, 47.04]),
  cardPart("gwentRowSiege", "mcTypeIcon", "Siege", ROW, [47.04, 47.04]),
  cardPart("gwentAbilityHorn", "mcEffectIcon1", "horn", ABILITY, [56.8, 47.04]),
  cardPart("gwentAbilitySummonClones", "mcEffectIcon1", "summonClones", ABILITY, [56.8, 47.04]),
  cardPart("gwentAbilityNurse", "mcEffectIcon1", "nurse", ABILITY, [47.04, 56.8]),
  cardPart("gwentAbilitySpy", "mcEffectIcon1", "spy", ABILITY, [56.8, 47.04]),
  cardPart("gwentAbilityStMorale", "mcEffectIcon1", "stMorale", ABILITY, [56.8, 47.04]),
  cardPart("gwentAbilityImpNeighbours", "mcEffectIcon1", "impNeighbours", ABILITY, [56.8, 47.04]),
  cardPart("gwentAbilityAgile", "mcEffectIcon1", "agile", ABILITY, [56.8, 47.04]),
  cardPart("gwentAbilityScorch", "mcEffectIcon1", "scorch", ABILITY, [47.04, 56.8]),
  cardPart("gwentAbilityMushroom", "mcEffectIcon1", "mushroom", ABILITY, [47.04, 56.8]),
  cardPart("gwentAbilityMorph", "mcEffectIcon1", "morph", ABILITY, [47.04, 56.8]),
  cardPart("gwentAbilitySpeScorch", "mcEffectIcon1", "spe_scorch", ABILITY, [47.04, 56.8]),
  cardPart("gwentAbilitySuicideSummon", "mcEffectIcon1", "suicide_summon", ABILITY, [47.04, 47.04]),
  cardPart("gwentDescHero", "mcDesc", "Hero", DESC, [187.35, 91.86]),
  cardPart("gwentDescDefault", "mcDesc", "Default", DESC, [187.35, 91.86]),
];

/**
 * The elements Plan 04 uses, then the journal and tracker elements of Plan 05's
 * quest panel. Sizes are stage pixels of the 1920 × 1080 stage,
 * as the extractor reads them from build 5.0.0.1145604. The sources of
 * `frameKey`, `legendDisabled`, `changeArrow`, `tabSelectedBand` and
 * `tabIconMap`, and the sizes of `frameDialog`, `mapLegendArrow*` and
 * `pinGlow`, were checked against that build and differ from the prototype's
 * table.
 */
export const UI_ELEMENTS: ReadonlyArray<UiElementRow> = [
  {
    name: "frameMap",
    kind: "frame",
    movie: "worldmap",
    source: { child: /^mcWorldMapButton\/mcBackground$/ },
    withoutFill: "#0e0d0ce5",
    size: [283.2, 58.15],
    slice: 8,
  },
  {
    name: "frameSelectMap",
    kind: "frame",
    movie: "worldmap",
    source: { className: "HubMapPinCategoryListRendererRef", child: /^mcSelectionAnim$/ },
    size: [348.3, 35.84],
    slice: 9,
  },
  {
    name: "frameKey",
    kind: "frame",
    movie: "worldmap",
    // The key cap as the button hint places it, at 0.75.
    source: { className: "InputFeedbackButtonRef", label: "up", child: /^mcKeyboardIcon$/ },
    size: [37.58, 31.52],
    slice: 8,
    fill: true,
  },
  {
    name: "frameDialog",
    kind: "frame",
    movie: "overlay",
    source: { className: "ConfirmationPopupRef" },
    keep: [named("mcBackground")],
    onlyColour: "#423831",
    // Once `onlyColour` leaves a paint out, the bounds come from the kept layers' path data, and a
    // stroke adds half its width (the prototype says 252.65); the scaling grid's cells come from
    // the whole sprite, whose dark fill reaches 0.25 px further down than the frame.
    size: [513.55, 252.7],
    slice: 12,
  },
  {
    name: "frameInputArea",
    kind: "frame",
    movie: "overlay",
    source: { className: "ConfirmationPopupRef" },
    keep: [named("mcInputBackground")],
    onlyColour: "#241d17",
    size: [340.75, 49.45],
    slice: 9,
  },
  {
    name: "frameInput",
    kind: "frame",
    movie: "overlay",
    source: { className: "MC_TextInput" },
    keep: [named("mcBorder")],
    size: [299.99, 50],
    slice: 8,
  },
  {
    name: "frameCheckRow",
    kind: "frame",
    movie: "overlay",
    source: { className: "ModuleFilters_CheckboxListItem", label: "selected_up" },
    keep: [named("mcSelection")],
    size: [759.83, 42.3],
    slice: 9,
  },
  {
    name: "legendArrowLeft",
    kind: "symbol",
    movie: "worldmap",
    source: { className: "HubMapPinCategoryListRendererRef", label: "up" },
    keep: [/ArrowLeft/],
    size: [24.75, 24.75],
  },
  {
    name: "legendArrowRight",
    kind: "symbol",
    movie: "worldmap",
    source: { className: "HubMapPinCategoryListRendererRef", label: "up" },
    keep: [/ArrowRight/],
    size: [24.75, 24.75],
  },
  {
    name: "legendDisabled",
    kind: "symbol",
    movie: "worldmap",
    source: { className: "HubMapPinCategoryListRendererRef", label: "up" },
    keep: [/mcDisabled/],
    size: [17, 17],
  },
  {
    name: "mapLegendArrowUp",
    kind: "symbol",
    movie: "worldmap",
    source: { child: /^mcHubMapPinPanel\/mcHubMapPinArrowUp$/ },
    size: [38.95, 24],
  },
  {
    name: "mapLegendArrowDown",
    kind: "symbol",
    movie: "worldmap",
    source: { child: /^mcHubMapPinPanel\/mcHubMapPinArrowDown$/ },
    size: [38.95, 24],
  },
  {
    name: "tooltipDelimiter",
    kind: "symbol",
    movie: "worldmap",
    source: { className: "TooltipMap" },
    keep: [named("delimiterLine")],
    size: [615.25, 42.9],
  },
  {
    name: "pinGlow",
    kind: "symbol",
    movie: "worldmap",
    source: { className: "PinGlow" },
    size: [33.85, 33.85],
  },
  {
    name: "checkOff",
    kind: "symbol",
    movie: "overlay",
    source: { className: "ModuleFilters_CheckboxListItem", child: /./, childLabel: "off" },
    size: [33, 31.5],
  },
  {
    name: "checkOn",
    kind: "symbol",
    movie: "overlay",
    source: { className: "ModuleFilters_CheckboxListItem", child: /./, childLabel: "on" },
    size: [33, 31.5],
  },
  {
    name: "dialogHeader",
    kind: "symbol",
    movie: "overlay",
    source: { className: "ConfirmationPopupRef" },
    keep: [named("mcHeader")],
    size: [512, 64],
  },
  {
    name: "changeArrow",
    kind: "symbol",
    movie: "common",
    source: { className: "btnChangeMenu", label: "up" },
    // The arrow without the button's transparent hit box.
    keep: [named("#3")],
    size: [29, 26],
  },
  {
    name: "tabSelectedBand",
    kind: "symbol",
    movie: "common",
    // The tab the top bar places, at the bar's scale 0.552.
    source: { child: /^mcPlayerDetails\/mcTopBar\/mcTestElem$/, childLabel: "selected_up" },
    keep: [named("mcTestElem/#2")],
    size: [121.03, 76.19],
  },
  {
    name: "tabIconMap",
    kind: "symbol",
    movie: "common",
    // The Map icon as the placed tab draws it at rest: the bar's scale and the tab's colour transform.
    source: { child: /^mcPlayerDetails\/mcTopBar\/mcTestElem\/mcIcon$/, childLabel: "MapMenu" },
    size: [46.93, 46.93],
  },
  {
    name: "tabIconMapSelected",
    kind: "symbol",
    movie: "common",
    // The selected tab's icon: another sprite, whose 78 px bitmap at scale 1.0897 and colour
    // multiply 0 draws black at the at-rest icon's size.
    source: {
      child: /^mcPlayerDetails\/mcTopBar\/mcTestElem\/mcIcon$/,
      childLabel: "MapMenu",
      frames: [[/^mcPlayerDetails\/mcTopBar\/mcTestElem$/, "selected_up"]],
    },
    size: [46.93, 46.93],
  },
  {
    name: "vignette",
    kind: "bitmap",
    movie: "worldmap",
    source: { child: /^#182$/ },
    size: [2930.5, 1053.5],
  },
  {
    name: "frameHeader",
    kind: "frame",
    movie: "journal",
    source: { className: "QuestDropDownListItem", label: "up" },
    keep: [named("#3")],
    size: [565.75, 57.9],
    slice: 9,
  },
  {
    name: "frameHeaderDown",
    kind: "frame",
    movie: "journal",
    source: { className: "QuestDropDownListItem", label: "down" },
    keep: [named("#3")],
    // The shape also holds the #000000 band.
    onlyColour: "#352a23",
    size: [565.75, 57.9],
    slice: 9,
  },
  {
    name: "frameHeaderFocus",
    kind: "frame",
    movie: "journal",
    // The journal selection sprite as the header places it, unscaled.
    source: { className: "QuestDropDownListItem", label: "down", child: /^mcSelectionHighlight$/ },
    size: [573, 65.5],
    slice: 9,
  },
  {
    name: "frameSelectJournal",
    kind: "frame",
    movie: "journal",
    // As the quest row places it.
    source: { className: "QuestListItem", label: "selected_up", child: /^mcSelectionHighlight$/ },
    size: [565.19, 88.82],
    slice: 9,
  },
  {
    name: "frameSelectObjective",
    kind: "frame",
    movie: "journal",
    source: { className: "SubListItem", label: "selected_up" },
    keep: [named("mcSelectionGlow")],
    size: [525.57, 42.71],
    slice: 9,
  },
  {
    name: "frameSelectTracker",
    kind: "frame",
    movie: "worldmap",
    source: { className: "MC_HubMapQuestTracker_ObjSelector" },
    keep: [named("mcSelection")],
    size: [665.85, 34],
    slice: 9,
  },
  {
    name: "questBarMain",
    kind: "symbol",
    movie: "journal",
    source: { className: BAR, label: "main" },
    size: [8, 77],
  },
  {
    name: "questBarSecondary",
    kind: "symbol",
    movie: "journal",
    source: { className: BAR, label: "secondary" },
    size: [8, 77],
  },
  {
    name: "questBarContract",
    kind: "symbol",
    movie: "journal",
    source: { className: BAR, label: "contract" },
    size: [8, 77],
  },
  {
    name: "questBarTreasureHunt",
    kind: "symbol",
    movie: "journal",
    source: { className: BAR, label: "treasurehunt" },
    size: [8, 77],
  },
  {
    name: "groupArrowClosed",
    kind: "symbol",
    movie: "journal",
    source: { className: ARROWS, label: "closed" },
    size: [18, 14],
  },
  {
    name: "groupArrowOpen",
    kind: "symbol",
    movie: "journal",
    source: { className: ARROWS, label: "opened" },
    size: [18, 14],
  },
  {
    name: "questRowGradient",
    kind: "symbol",
    movie: "journal",
    source: { className: "QuestListItem", label: "up" },
    keep: [named("#4")],
    size: [187, 80],
  },
  {
    name: "crestAny",
    kind: "symbol",
    movie: "journal",
    source: { className: CREST, label: "panel_journal_filters_area_any" },
    size: [61, 63],
  },
  {
    name: "crestNoMansLand",
    kind: "symbol",
    movie: "journal",
    source: { className: CREST, label: "panel_journal_filters_area_no_mans_land" },
    size: [59, 62],
  },
  {
    name: "crestSkellige",
    kind: "symbol",
    movie: "journal",
    source: { className: CREST, label: "panel_journal_filters_area_skellige" },
    size: [59, 62],
  },
  {
    name: "crestKaerMorhen",
    kind: "symbol",
    movie: "journal",
    source: { className: CREST, label: "panel_journal_filters_area_kaer_morhen" },
    size: [61, 63],
  },
  {
    name: "crestWhiteOrchard",
    kind: "symbol",
    movie: "journal",
    // The game's spelling.
    source: { className: CREST, label: "panel_journal_filters_area_prolgue_village" },
    size: [61, 63],
  },
  {
    name: "crestVizima",
    kind: "symbol",
    movie: "journal",
    source: { className: CREST, label: "panel_journal_filters_area_wyzima" },
    size: [58, 61],
  },
  {
    name: "crestIsleOfMists",
    kind: "symbol",
    movie: "journal",
    source: { className: CREST, label: "panel_journal_filters_area_island_of_myst" },
    size: [61, 63],
  },
  {
    name: "crestSpiral",
    kind: "symbol",
    movie: "journal",
    source: { className: CREST, label: "panel_journal_filters_area_spiral" },
    size: [61, 63],
  },
  {
    name: "crestVelen",
    kind: "symbol",
    movie: "journal",
    source: { className: CREST, label: "panel_journal_filters_area_velen" },
    size: [58, 60],
  },
  {
    name: "crestToussaint",
    kind: "symbol",
    movie: "journal",
    source: { className: CREST, label: "panel_journal_filters_area_bob" },
    size: [58, 60],
  },
  {
    name: "objectiveCheck",
    kind: "symbol",
    movie: "journal",
    source: { className: "SubListItem", label: "up" },
    keep: [named("mcCheckboxFrame")],
    size: [29, 29],
  },
  {
    name: "objectiveOver",
    kind: "symbol",
    movie: "journal",
    source: { className: "SubListItem", label: "over" },
    keep: [named("mcOverBackground")],
    size: [187, 36.05],
  },
  {
    name: "questDetailMain",
    kind: "symbol",
    movie: "journal",
    // As placed: alpha 0.59.
    source: { className: "MC_MODULE_TextAreaLegend", child: /^headerColor$/, childLabel: "main" },
    size: [563.05, 109.96],
  },
  {
    name: "questDetailSecondary",
    kind: "symbol",
    movie: "journal",
    source: {
      className: "MC_MODULE_TextAreaLegend",
      child: /^headerColor$/,
      childLabel: "secondary",
    },
    size: [563.05, 109.96],
  },
  {
    name: "questDetailContract",
    kind: "symbol",
    movie: "journal",
    source: {
      className: "MC_MODULE_TextAreaLegend",
      child: /^headerColor$/,
      childLabel: "contract",
    },
    size: [563.05, 109.96],
  },
  {
    name: "questDetailTreasureHunt",
    kind: "symbol",
    movie: "journal",
    source: {
      className: "MC_MODULE_TextAreaLegend",
      child: /^headerColor$/,
      childLabel: "treasurehunt",
    },
    size: [563.05, 109.96],
  },
  {
    name: "trackIndicator",
    kind: "symbol",
    movie: "worldmap",
    source: { className: "HubMapQuestTrackerRendererItemRef", child: /^mcTrackIndicator$/ },
    size: [27.41, 27.41],
  },
  {
    name: "trackerPinQuest",
    kind: "symbol",
    movie: "worldmap",
    source: {
      className: "HubMapQuestTrackerRef",
      child: /^mcHubMapQuestTrackerQuest\/mcPinIcon$/,
      childLabel: "Quest",
    },
    size: [28, 34.6],
  },
  {
    name: "trackerPinGeneric",
    kind: "symbol",
    movie: "worldmap",
    source: {
      className: "HubMapQuestTrackerRendererItemRef",
      child: /^mcPinIcon$/,
      childLabel: "GenericPin",
    },
    size: [27.4, 27.4],
  },
  {
    name: "trackerPinObjective",
    kind: "symbol",
    movie: "worldmap",
    source: {
      className: "HubMapQuestTrackerRendererItemRef",
      child: /^mcPinIcon$/,
      childLabel: "QuestObjective",
    },
    size: [30, 30],
  },
  ...GWENT_CARD_PARTS,
];

/** A movie of `UI_MOVIES` and what its bitmap fills draw from. */
export interface UiMovie {
  readonly movie: SwfMovie;
  readonly sources: PinSources;
}

/** An element of the kind `bitmap`: the key of its one bitmap and the bitmap's size in pixels. */
export interface UiBitmapElement {
  readonly name: string;
  readonly bitmap: string;
  readonly width: number;
  readonly height: number;
}

export interface UiElementSet {
  readonly frames: ReadonlyArray<UiFrame>;
  readonly symbols: ReadonlyArray<UiSymbol>;
  readonly bitmaps: ReadonlyArray<UiBitmapElement>;
  /** The pixels of every element's Image layers, by key. */
  readonly pixels: PinBitmaps;
  readonly missing: ReadonlyArray<{
    readonly movie: string;
    readonly name: string;
    readonly reason: string;
  }>;
}

/** The selected pin's glow (docs/ui.md section 7.1), which the map and the components page draw under the pin. */
const GLOW: UiSymbolName = "pinGlow";
/** How close a view box must come to the table's size, in stage pixels. */
const SIZE_TOLERANCE = 0.05;

const byName = Order.mapInput(Order.String, (element: { readonly name: string }) => element.name);
const decodeFrame = Schema.decodeSync(UiFrame);
const decodeSymbol = Schema.decodeSync(UiSymbol);
const decodeBitmap = Schema.decodeSync(UiBitmapArt);

const labelled = (frames: ReadonlyArray<SwfFrame>, label: string): SwfFrame | undefined =>
  frames.find((frame) => frame.label === label);

/** A nested sprite is drawn at its frame labelled `up` when it has one, as the menus show it at rest. */
const atRest = (frames: ReadonlyArray<SwfFrame>): SwfFrame | undefined => labelled(frames, "up");

/** What `entry` draws in `movie`, before its size is checked; a reason when it cannot be found or drawn. */
function walkEntry(
  { movie, sources }: UiMovie,
  entry: UiElementEntry,
): ReturnType<typeof walkFrame> | { readonly reason: string } {
  const { className, label, child, childLabel, frames: searchFrames = [] } = entry.source;
  const id = className === undefined ? undefined : movie.classes.get(className);
  const character = id === undefined ? undefined : movie.characters.get(id);
  if (className !== undefined && character?.kind !== "sprite") {
    return { reason: `no class ${className}` };
  }
  const frames = character?.kind === "sprite" ? character.frames : movie.root;
  const frame = label === undefined ? frames[0] : labelled(frames, label);
  if (frame === undefined) {
    return { reason: `no frame ${label ?? 0}` };
  }
  let display = frame.display;
  if (child !== undefined) {
    const found = findPlacement(
      movie,
      display,
      (path, placement) => {
        if (!child.test(path.join("/"))) return false;
        if (childLabel === undefined) return true;
        const placed = movie.characters.get(placement.characterId);
        return placed?.kind === "sprite" && labelled(placed.frames, childLabel) !== undefined;
      },
      (spriteFrames, path) => {
        const joined = path.join("/");
        const searched = searchFrames.find(([pattern]) => pattern.test(joined));
        return labelled(spriteFrames, searched?.[1] ?? "up");
      },
    );
    if (found === undefined) {
      return {
        reason: `no child matches ${child}${childLabel === undefined ? "" : ` with a frame ${childLabel}`}`,
      };
    }
    const { place } = entry.source;
    display = [
      place === undefined
        ? found
        : {
            ...found,
            matrix: {
              a: place.scale,
              b: 0,
              c: 0,
              d: place.scale,
              tx: place.x * TWIPS_PER_PIXEL,
              ty: place.y * TWIPS_PER_PIXEL,
            },
          },
    ];
  }
  let matched = entry.keep === undefined;
  const { keep, withoutFill, onlyColour } = entry;
  const options: FrameWalkOptions = {
    allowAlpha: true,
    dropText: true,
    // The found child is the walk's one placement: it is drawn at `childLabel`.
    spriteFrame: (spriteFrames, path) =>
      childLabel !== undefined && path.length === 1
        ? labelled(spriteFrames, childLabel)
        : atRest(spriteFrames),
    ...(keep === undefined
      ? {}
      : {
          keep: (path) => {
            const joined = path.join("/");
            const kept = keep.some((pattern) => pattern.test(joined));
            matched ||= kept;
            return kept;
          },
        }),
    ...(withoutFill === undefined && onlyColour === undefined
      ? {}
      : {
          paint: (rgba, kind) =>
            !(
              kind === "fill" &&
              `${hex(rgba)}${rgba[3].toString(16).padStart(2, "0")}` === withoutFill
            ) &&
            (onlyColour === undefined || hex(rgba) === onlyColour),
        }),
  };
  const walked = walkFrame(movie, display, sources, options);
  if (!matched) {
    return { reason: `nothing matches ${(keep ?? []).join(", ")}` };
  }
  return walked;
}

/**
 * The interface elements of `entries` found in `movies` (keyed by depot path),
 * by the rules of the plan task "Interface elements from the menu movies":
 * each is located by its source, walked, and kept when its view box has the
 * entry's size; otherwise it is missing with the reason. Results are sorted
 * by name.
 */
export function uiElements(
  movies: ReadonlyMap<string, UiMovie>,
  entries: ReadonlyArray<UiElementEntry>,
): UiElementSet {
  const frames: Array<UiFrame> = [];
  const symbols: Array<UiSymbol> = [];
  const bitmaps: Array<UiBitmapElement> = [];
  const pixels = new Map<string, SvgBitmap>();
  const missing: Array<UiElementSet["missing"][number]> = [];
  for (const entry of entries) {
    const file = UI_MOVIES[entry.movie];
    const movie = movies.get(file);
    if (movie === undefined) continue;
    const fail = (reason: string): void => {
      missing.push({ movie: file, name: entry.name, reason });
    };
    const walked = walkEntry(movie, entry);
    if ("reason" in walked) {
      fail(walked.reason);
      continue;
    }
    if ("skipped" in walked) {
      fail(`skipped: ${walked.skipped}`);
      continue;
    }
    // The size is the exact bounds of the kept layers; the view box is those bounds rounded out
    // to whole twips, up to 0.1 px larger, and is what the browser draws.
    const { layers, bounds } = walked;
    const twips = (side: number): number => side * TWIPS_PER_PIXEL;
    const viewBox: WalkedFrame["viewBox"] =
      entry.box === undefined
        ? walked.viewBox
        : [twips(entry.box[0]), twips(entry.box[1]), twips(entry.box[2]), twips(entry.box[3])];
    const keep = (): void => {
      for (const [key, bitmap] of walked.bitmaps) pixels.set(key, bitmap);
    };
    const [width, height] = [
      rounded((bounds.xMax - bounds.xMin) / TWIPS_PER_PIXEL, 2),
      rounded((bounds.yMax - bounds.yMin) / TWIPS_PER_PIXEL, 2),
    ];
    const [expectedWidth, expectedHeight] = entry.size;
    if (
      Math.abs(width - expectedWidth) > SIZE_TOLERANCE ||
      Math.abs(height - expectedHeight) > SIZE_TOLERANCE
    ) {
      fail(`size ${width} × ${height}, expected ${expectedWidth} × ${expectedHeight}`);
      continue;
    }
    switch (entry.kind) {
      case "frame":
        frames.push(
          decodeFrame({
            name: entry.name,
            viewBox,
            slice: entry.slice ?? 0,
            fill: entry.fill ?? false,
            layers,
          }),
        );
        keep();
        break;
      case "symbol":
        symbols.push(decodeSymbol({ name: entry.name, viewBox, layers }));
        keep();
        break;
      case "bitmap": {
        const images = layers.flatMap((layer) => (layer._tag === "Image" ? [layer] : []));
        const [image] = images;
        if (images.length !== 1 || image === undefined) {
          fail(`${images.length} Image layers, expected 1`);
          break;
        }
        bitmaps.push({
          name: entry.name,
          bitmap: image.bitmap,
          width: image.width,
          height: image.height,
        });
        keep();
        break;
      }
    }
  }
  return {
    frames: frames.toSorted(byName),
    symbols: symbols.toSorted(byName),
    bitmaps: bitmaps.toSorted(byName),
    pixels,
    missing: missing.toSorted(byName),
  };
}

const encodeFile = Schema.encodeSync(UiElementsFile);

/**
 * The interface elements stage: reads the menu movies of `UI_MOVIES` the game
 * has, writes each element's files (`ArtWriter`) and their index to
 * `context.dataDir`, adds the coverage rows, and returns the index's name;
 * `undefined`, writing nothing, when no element was found. A symbol is written
 * at its size, a frame nine-sliced to its size in whole pixels, a bitmap as it
 * is, and the pin glow also at the map's scale, centred on the pin's anchor.
 */
export async function buildUiElements(
  context: ExtractContext,
  entries: ReadonlyArray<UiElementEntry> = UI_ELEMENTS,
): Promise<string | undefined> {
  const { game, coverage } = context;
  const movies = new Map<string, UiMovie>();
  const sources: Array<SourceRef> = [];
  for (const file of Object.values(UI_MOVIES)) {
    if (game.find(file) === undefined) {
      coverage.unresolved({
        kind: "ui-elements",
        reference: file,
        reason: "not in any bundle; its elements are not drawn",
      });
      continue;
    }
    const { movie, textures, source } = loadMovie(game, file);
    movies.set(file, { movie, sources: { textures } });
    sources.push(source);
  }

  const found = entries.filter((entry) => movies.has(UI_MOVIES[entry.movie]));
  const set = uiElements(movies, found);
  for (const file of movies.keys()) {
    const reasons = set.missing.filter((each) => each.movie === file);
    if (reasons.length === 0) continue;
    coverage.unresolved({
      kind: "ui-elements",
      reference: file,
      reason: `missing ${reasons.map(({ name, reason }) => `${name}: ${reason}`).join("; ")}; not drawn`,
    });
  }
  const emitted = set.frames.length + set.symbols.length + set.bitmaps.length;
  coverage.source({ family: "ui-elements", found: found.length, emitted, skipped: [] });
  if (emitted === 0) {
    return undefined;
  }

  const writer = new ArtWriter(context.dataDir);
  const { pixels } = set;
  const frames = await Promise.all(
    set.frames.map(async ({ name, layers, viewBox, slice, fill }) => ({
      name,
      ...(await writer.frame(name, { layers, viewBox, slice }, pixels)),
      slice,
      fill,
    })),
  );
  const symbols = await Promise.all(
    set.symbols.map(async ({ name, layers, viewBox }) => {
      const { width, height } = wholeView(viewBox, 1, 1);
      const files = await writer.picture(
        "ui",
        name,
        layers,
        (ratio) => wholeView(viewBox, 1, ratio),
        pixels,
      );
      return { name, files, width, height };
    }),
  );
  const bitmaps = await Promise.all(
    set.bitmaps.map(async ({ name, bitmap, width, height }) => {
      const found = pixels.get(bitmap);
      if (found === undefined) throw new Error(`no pixels for the bitmap of ${name}`);
      return decodeBitmap({ name, file: await writer.raster("ui", name, found), width, height });
    }),
  );
  const glowSymbol = set.symbols.find((symbol) => symbol.name === GLOW);
  const glow =
    glowSymbol === undefined
      ? undefined
      : await writer.pin("ui", `${GLOW}-selected`, glowSymbol.layers, MAP_SCALE, pixels, [
          glowSymbol.viewBox[0] + glowSymbol.viewBox[2] / 2,
          glowSymbol.viewBox[1] + glowSymbol.viewBox[3] / 2,
        ]);
  return writeHashed(
    context.dataDir,
    "ui-elements",
    "json",
    stableJson(
      encodeFile({ sources, frames, symbols, bitmaps, ...(glow === undefined ? {} : { glow }) }),
    ),
  );
}
