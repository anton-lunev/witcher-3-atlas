import { cva } from "class-variance-authority";
import { CONTROL_FRAME, CONTROL_GAP, CONTROL_PAD_X, CONTROL_SIZE } from "./classes.ts";

// The frame every select and menu list opens in. A `list` scrolls within the room beside its
// trigger; the short language menu sizes to its content, since a scroll box repaints its text.
export const popupSurface = cva("p-1", {
  variants: {
    fill: { solid: CONTROL_FRAME, glass: "w3-frame w3-glass" },
    fit: {
      list: "max-h-(--available-height) min-w-(--anchor-width) overflow-y-auto overscroll-y-contain",
      content: "",
    },
  },
  defaultVariants: { fill: "solid", fit: "list" },
});

// Each list keeps the look it had; `size` alone sets the row height, so one height for every
// list is a change of `size` at each call site.
export const menuItem = cva(
  `flex cursor-pointer items-center ${CONTROL_PAD_X} transition-colors ease-out`,
  {
    variants: {
      kind: {
        command: `pt-px w3-type-control data-[highlighted]:bg-w3-row-hover data-[highlighted]:text-w3-bright`,
        option: `w3-sel-map ${CONTROL_GAP} py-1 w3-type-row hover:bg-w3-row-hover hover:text-w3-bright data-[highlighted]:bg-w3-row-hover data-[highlighted]:text-w3-bright data-[selected]:text-w3-bright data-disabled:cursor-default data-disabled:text-w3-disabled`,
        locale: `gap-2.5 text-w3-text w3-type-row hover:text-w3-bright data-[highlighted]:bg-w3-row-hover data-[highlighted]:text-w3-bright`,
        place: `w3-sel-map ${CONTROL_GAP} bg-w3-list-band py-1 w3-type-row hover:bg-w3-row-hover hover:text-w3-bright aria-[current=page]:text-w3-bright data-[highlighted]:after:visible`,
      },
      size: {
        row: "min-h-8 pointer-coarse:min-h-11",
        control: CONTROL_SIZE,
        touch: "min-h-11",
        region: "min-h-12",
      },
    },
  },
);
