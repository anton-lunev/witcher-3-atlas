export const PANEL = "w3-frame bg-w3-panel";
// Panels that hold reading matter over the map: no map label ghosts through them (docs/ui.md §9.6).
export const PANEL_SOLID = "w3-frame bg-w3-panel-solid";
export const DIALOG_FILL = "bg-w3-dialog-fill";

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

// The desktop place card opens at this share of the window's height, 540 px at 1080 (docs/ui.md §6.8).
export const CARD_COMPACT_PERCENT = 50;
// The place card and the quest-start card share the map tooltip's frame; the quest-start card's
// action row stretches its controls to the tallest so they line up (docs/ui.md §6.8).
export const CARD_PANEL = `${PANEL_SOLID} w-full max-w-full lg:w-155`;
export const CARD_ACTIONS =
  "mt-6 mb-4 flex flex-wrap justify-center gap-2.5 px-2.5 [[data-details]+&]:mt-4";
