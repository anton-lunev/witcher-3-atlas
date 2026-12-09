// The names of the interface symbols and bitmaps the extractor reads from the
// game's menu movies (`tools/extract/ui-elements.ts`), written once for the
// browser and for the tools. This module imports nothing.

export const UI_SYMBOL_NAMES = [
  "legendArrowLeft",
  "legendArrowRight",
  "legendDisabled",
  "mapCategoryArrowLeft",
  "mapCategoryArrowRight",
  "mapLegendArrowUp",
  "mapLegendArrowDown",
  "tooltipDelimiter",
  "pinGlow",
  "checkOff",
  "checkOn",
  "dialogHeader",
  "changeArrow",
  "tabSelectedBand",
  "tabIconMap",
  "tabIconMapSelected",
  "questBarMain",
  "questBarSecondary",
  "questBarContract",
  "questBarTreasureHunt",
  "groupArrowClosed",
  "groupArrowOpen",
  "questRowGradient",
  "crestAny",
  "crestNoMansLand",
  "crestSkellige",
  "crestKaerMorhen",
  "crestWhiteOrchard",
  "crestVizima",
  "crestIsleOfMists",
  "crestSpiral",
  "crestVelen",
  "crestToussaint",
  "objectiveCheck",
  "objectiveOver",
  "questDetailMain",
  "questDetailSecondary",
  "questDetailContract",
  "questDetailTreasureHunt",
  "trackIndicator",
  "trackerPinQuest",
  "trackerPinGeneric",
  "trackerPinObjective",
] as const;
export type UiSymbolName = (typeof UI_SYMBOL_NAMES)[number];

export const UI_BITMAP_NAMES = ["vignette"] as const;
export type UiBitmapName = (typeof UI_BITMAP_NAMES)[number];
