// The class lists the atlas's own components share, built from the utilities of the stylesheet
// (docs/ui.md section 2.3). A component passes one as `className` to its own element or to a
// generated component; the generated files under src/components/ui are never edited (section 6.2).

/** Section 4.2: the panel fill inside the map panel frame (frame 616). */
export const PANEL = "w3-frame bg-w3-panel";

/** The message dialog body fill (section 6.10), which section 2.2 has no token for. */
export const DIALOG_FILL = "bg-[rgb(14_13_12/0.949)]";

/**
 * Overlay 400's title and message (sections 3.3 and 6.10), 24 px with the fields' leading of 2: lines
 * (18100 + 4240) / 20480 × 24 + 2 = 28.18 px apart. Each block starts at its first line's cap top, so
 * a block put at the game's field y + 2 px gutter + (18100 / 20480 − 0.707) × 24 has its baseline
 * where the game's is, whatever the face's own ascent. They keep the game's size on every screen
 * (section 3.4). Size and line height are important because the generated dialog title and
 * description set their own.
 */
export const DIALOG_TITLE =
  "text-[24px]! leading-[28.18px]! font-normal tracking-[1px] text-w3-dialog-title uppercase [text-box:trim-start_cap_alphabetic]";
export const DIALOG_MESSAGE =
  "text-[24px]! leading-[28.18px]! text-center text-w3-dialog-text [text-box:trim-start_cap_alphabetic]";

/** Key hint labels use the game's text colour, size and glow (sections 3.3 and 4.5). */
export const HINT_LABEL = "text-[22px] text-w3-hint w3-glow";

/**
 * The region box's label line (worldmap 792, frame 790), which the text buttons share: 48.14 px
 * tall, 10 px on each side, the baseline 31.51 px below the top (the field at y 895.25 in a box
 * from 886.95, then the 2 px gutter and 18100 / 20480 × 24): centred, then 1.3 px lower.
 */
export const HEADER_LINE = "inline-flex min-h-[48.14px] items-center px-[10px] pt-[1.3px]";

/**
 * Section 12, text buttons: frame 616 with the panel fill, the region box's 24 px #a08968 in upper
 * case, #ede0ce under the pointer, the map's white selection frame while pressed, #635f5e disabled.
 * Works on a generated `Button` and on a link; on a `Button` it also replaces the generated
 * colours, size, weight, press offset, fade and transition, which the game does not have. The type
 * role is important because the generated `text-sm` comes later in the stylesheet and would win.
 * The label sits on the region box's line (`HEADER_LINE`).
 */
export const TEXT_BUTTON = [
  PANEL,
  "w3-sel-map w3-type-header! text-w3-muted",
  HEADER_LINE,
  "h-auto justify-center whitespace-nowrap pb-0 font-normal",
  "transition-none hover:bg-w3-panel hover:text-w3-bright focus-visible:border-transparent",
  "active:after:visible active:not-aria-[haspopup]:translate-y-0 aria-pressed:after:visible",
  "disabled:text-w3-disabled disabled:opacity-100",
].join(" ");

/** Section 12, the fan-work notice: the tab label's colour at 16 px. */
export const NOTICE = "text-[16px] text-w3-tab";

/** The atlas's own secondary text (section 2.2, --w3-text-sub). */
export const QUIET_TEXT = "w3-type-body text-w3-sub";

/** Section 9.2: the game's left margin. */
export const PAGE_GUTTER = "p-[10px] lg:px-[59.2px]";

/** A page's heading: the title role in the title colour. */
export const PAGE_HEADING = "text-w3-title w3-type-title";
