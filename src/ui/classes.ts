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

// Every control in a panel, card or dialog is one height (docs/ui.md §9.6); only the top row's
// region box and its neighbours keep the game's 48 px.
export const CONTROL_SIZE = "w3-control-size";
// A framed control: dn's palette, the control height and the control label (§6.2, §9.6).
export const CONTROL = `w3-control w3-frame ${CONTROL_SIZE} w3-type-control`;

// The side inset every framed control shares, so buttons, checks and links side by side match.
export const CONTROL_PAD_X = "px-2.5";
// 1 px down puts the caps, not the line box, on the middle (docs/ui.md §9.6, Control labels).
export const CONTROL_INSET = `${CONTROL_PAD_X} pt-px`;
// The room between a control's check box or icon and its label.
export const CONTROL_GAP = "gap-2";
// Below 64 rem the place card's three actions fit one row at 360 px (docs/ui.md §6.8, Actions).
export const CONTROL_PAD_X_COMPACT = "px-2!";
// The Filters toolbar's actions keep both rows on one line at 390 px in English and Russian (docs/ui.md §9.6).
export const TOOLBAR_INSET = "px-1.5 pt-px";
export const HEADER_LINE = `inline-flex min-h-12 items-center ${CONTROL_INSET}`;

// Override the generated button's text-sm and press offset (docs/ui.md §12).
export const TEXT_BUTTON = [
  "w3-control w3-frame w3-sel-map w3-type-control!",
  CONTROL_SIZE,
  `inline-flex items-center ${CONTROL_INSET}`,
  "h-auto max-w-full justify-center whitespace-normal wrap-anywhere font-normal",
  "cursor-pointer transition-colors ease-out",
  "active:after:visible active:not-aria-[haspopup]:translate-y-0 data-pressed:after:visible aria-pressed:after:visible",
  "disabled:cursor-default disabled:text-w3-disabled disabled:opacity-100",
].join(" ");

export const CORNER_BUTTON =
  "w3-control w3-sel-map relative grid size-9 cursor-pointer place-items-center transition-colors ease-out disabled:cursor-default lg:size-10 pointer-coarse:size-11";

export const NOTICE = "text-xs leading-4 text-w3-quiet max-[22rem]:tracking-tight";
export const LINK_TARGET = "min-h-6 min-w-6 cursor-pointer pointer-coarse:min-h-11";
export const DETAIL_LINK = `${LINK_TARGET} text-start text-w3-quest underline underline-offset-2 hover:text-w3-bright`;
export const QUIET_LINK =
  "cursor-pointer text-w3-quiet underline transition-colors ease-out hover:text-w3-bright";

export const QUIET_TEXT = "w3-type-body text-w3-sub";

export const PAGE_GUTTER = "p-2.5 lg:px-15";

export const PAGE_HEADING = "text-w3-title w3-type-title";

// The left panel's tabs share one content inset and its right edge (docs/ui.md §9.6).
export const PANEL_SCROLL =
  "max-h-[inherit] overflow-x-hidden overflow-y-auto overscroll-y-contain p-w3-inset w3-scroll";

// The game's text input frame (§6.4); the filter fields of the journal, the Gwent list and a
// merchant's stock share one height with the controls beside them (§9.6).
export const FIELD_FRAME =
  "flex min-w-0 w3-control w3-frame-input items-center w3-sel-map transition-colors ease-out";
export const FILTER_INPUT =
  "h-w3-control pointer-coarse:h-w3-control-coarse min-w-0 flex-1 cursor-text px-w3-inset w3-type-control placeholder:text-w3-muted";
export const FILTER_CHECK = `${CONTROL} group/shortcut-check w3-sel-check flex cursor-pointer items-center ${CONTROL_GAP} ${CONTROL_PAD_X} transition-colors ease-out has-focus-visible:after:visible`;

export const LAYER_CHECK = `${CONTROL_SIZE} group/shortcut-check w3-sel-check flex cursor-pointer items-center ${CONTROL_GAP} ${CONTROL_PAD_X} w3-type-control text-w3-control-text transition-colors ease-out hover:bg-w3-row-hover hover:text-w3-bright has-focus-visible:after:visible [&>span:last-child]:pt-px`;

// The shortcut dialog's check box row keeps the game's label offset, 24.9 px from the box's centre (docs/ui.md §6.11).
export const CHECK_CONTROL = `${CONTROL} group/shortcut-check w3-sel-check flex max-w-full cursor-pointer items-center gap-2.75 ${CONTROL_PAD_X} [&>span:last-child]:pt-px transition-colors ease-out has-focus-visible:after:visible has-[img]:has-focus-visible:after:border-w3-accent forced-colors:has-focus-visible:after:invisible`;

// A panel's tools (fields, selects, check rows) stand one gap apart both ways, and the list under
// them one block gap below (docs/ui.md §9.6).
export const PANEL_TOOLS = "grid min-w-0 gap-w3-tools";
export const PANEL_STACK = "grid min-w-0 gap-w3-block";
export const GROUP_BAND =
  "flex min-h-11 w-full items-center gap-2 bg-w3-row pt-0.5 pe-2 text-start uppercase";
export const ROW_TITLE = "line-clamp-2 wrap-anywhere";
export const COUNT_LINE = "text-w3-title w3-type-counter";

export const CONTROL_FRAME =
  "w3-frame border border-w3-control-edge bg-w3-control text-w3-control-text";
export const SELECT_OPTION = `w3-sel-map flex min-h-10 cursor-pointer items-center ${CONTROL_GAP} ${CONTROL_PAD_X} py-1 w3-type-row transition-colors ease-out hover:bg-w3-row-hover hover:text-w3-bright data-[highlighted]:bg-w3-row-hover data-[highlighted]:text-w3-bright data-[selected]:text-w3-bright pointer-coarse:min-h-11`;

export const LIST_ACTION =
  "flex w-full cursor-pointer items-center gap-2 w3-list-inset py-1 text-start transition-colors ease-out hover:bg-w3-row-hover hover:text-w3-bright pointer-coarse:min-h-11";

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
export const cardPanel = (embedded: boolean) =>
  `${embedded ? "" : PANEL_GLASS} w-full max-w-full pt-1 lg:w-155`;
export const CARD_ACTIONS =
  "mt-6 mb-4 flex flex-wrap justify-center gap-2.5 px-2.5 [[data-details]+&]:mt-4";
