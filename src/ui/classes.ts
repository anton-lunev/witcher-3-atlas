// Controls inside a panel take its translucent fill without a blur of their own.
export const PANEL = "w3-frame bg-w3-panel";
// Every panel over the map: translucent, blurring what lies under it so no pin reads through (docs/ui.md §4.2).
export const PANEL_GLASS = "w3-frame w3-glass";
// A dialog lies over the 0.9 backdrop, where a blur would show nothing, so it takes the plain panel fill.
export const DIALOG_FILL = "bg-w3-panel";

// The generated dialog parts supply their own font size and leading.
export const DIALOG_TITLE =
  "text-2xl! leading-7! font-normal tracking-w3-dialog text-w3-dialog-title uppercase [text-box:trim-start_cap_alphabetic]";
export const DIALOG_MESSAGE =
  "text-2xl! leading-7! text-center text-w3-dialog-text [text-box:trim-start_cap_alphabetic]";

export const HINT_LABEL = "text-w3-hint-size text-w3-hint w3-glow";
export const HEADER_LINE = "inline-flex min-h-12 items-center px-2.5 pt-px";

// Override the generated button's text-sm and press offset (docs/ui.md §12).
export const TEXT_BUTTON = [
  PANEL,
  "w3-sel-map w3-type-header! text-w3-muted",
  HEADER_LINE,
  "h-auto justify-center whitespace-nowrap pb-0 font-normal",
  "cursor-pointer transition-colors ease-out not-disabled:hover:bg-w3-row-hover not-disabled:hover:text-w3-bright focus-visible:border-transparent",
  "active:after:visible active:not-aria-[haspopup]:translate-y-0 data-pressed:after:visible aria-pressed:after:visible",
  "disabled:cursor-default disabled:text-w3-disabled disabled:opacity-100",
].join(" ");

export const NOTICE = "text-xs leading-4 text-w3-quiet max-[22rem]:tracking-tight";
export const QUIET_LINK =
  "cursor-pointer text-w3-quiet underline transition-colors ease-out hover:text-w3-bright";

export const QUIET_TEXT = "w3-type-body text-w3-sub";

export const PAGE_GUTTER = "p-2.5 lg:px-15";

export const PAGE_HEADING = "text-w3-title w3-type-title";

// The left panel's tabs share one content inset and its right edge (docs/ui.md §9.6).
export const PANEL_SCROLL =
  "max-h-[inherit] overflow-x-hidden overflow-y-auto overscroll-y-contain p-2 w3-scroll";

// The game's text input frame (§6.4); the filter fields of the journal, the Gwent list and a
// merchant's stock share one height with the controls beside them (§9.6).
export const FIELD_FRAME =
  "flex w3-frame-input items-center w3-sel-map bg-w3-input-fill transition-colors ease-out hover:bg-w3-row-hover";
export const FILTER_INPUT =
  "h-10 pointer-coarse:h-11 min-w-0 flex-1 cursor-text px-2 text-xl text-w3-input placeholder:text-w3-input/60 hover:text-w3-bright";
export const FILTER_CHECK = `${PANEL} group/shortcut-check w3-sel-check flex min-h-10 pointer-coarse:min-h-11 cursor-pointer items-center gap-1.5 pe-2 ps-0.5 text-w3-muted w3-type-counter transition-colors ease-out hover:text-w3-bright has-focus-visible:after:visible`;

// The game's key cap (§4.4), in the shortcut list, the hint bar and the About page.
export const KEY_CAP =
  "w3-key relative inline-flex min-h-8 min-w-9.5 items-start justify-center rounded-w3-keycap bg-w3-keycap px-2 font-w3 text-w3-keycap-size whitespace-nowrap text-w3-key-letter";
// The fallback aligns the cap in browsers without text-box-trim (§13).
export const KEY_CAP_TEXT =
  "relative mt-2 leading-3.75 [text-box:trim-both_cap_alphabetic] not-supports-[text-box:trim-both_cap_alphabetic]:mt-2.5";

// The desktop place card opens at this share of the window's height, 540 px at 1080 (docs/ui.md §6.8).
export const CARD_COMPACT_PERCENT = 50;
// The place card and the quest-start card share the map tooltip's frame; the quest-start card's
// action row stretches its controls to the tallest so they line up (docs/ui.md §6.8).
export const CARD_PANEL = `${PANEL_GLASS} w-full max-w-full lg:w-155`;
export const CARD_ACTIONS =
  "mt-6 mb-4 flex flex-wrap justify-center gap-2.5 px-2.5 [[data-details]+&]:mt-4";
