import * as React from "react";
import { Button as ButtonPrimitive } from "@ui-sdk/react/button";
import { cva, type VariantProps } from "class-variance-authority";
import { cn } from "cn";
import { ActionDensityContext } from "../../ui/action-density.ts";
import { CONTROL, CONTROL_INSET, CONTROL_PAD_X_COMPACT } from "../../ui/classes.ts";

const framed = `${CONTROL} w3-sel-map`;
// The Filters toolbar fits one row at 390 px in English and Russian (docs/ui.md §9.6).
const TOOLBAR_INSET = "px-1.5 pt-px";

// Keep pointer events on disabled buttons so the browser can show their titles.
const buttonVariants = cva(
  "shrink-0 cursor-pointer items-center outline-none select-none transition-colors ease-out disabled:cursor-default aria-disabled:cursor-default",
  {
    variants: {
      variant: {
        // At fractional dialog offsets Chromium paints the close frame differently if its fill is clipped.
        frame: `${framed} data-[slot=button]:bg-clip-padding inline-flex ${CONTROL_INSET} max-w-full justify-center gap-1.5 font-normal whitespace-normal wrap-anywhere not-disabled:not-aria-disabled:active:after:visible data-pressed:after:visible aria-pressed:after:visible disabled:text-w3-disabled aria-disabled:text-w3-disabled`,
        action: `${framed} flex w-full ${CONTROL_INSET} text-start focus-visible:after:visible`,
        toolbar: `${framed} inline-flex justify-center ${TOOLBAR_INSET} focus-visible:after:visible`,
        guide: `${framed} inline-flex focus-visible:after:visible`,
        // 44 px: docs/ui.md §6.8, Header controls.
        header:
          "grid place-items-center bg-transparent not-disabled:hover:bg-w3-row-hover not-disabled:hover:text-w3-bright",
        tile: "w3-control w3-frame w3-sel-map grid size-12 place-items-center",
        corner:
          "w3-control w3-sel-map grid size-9 place-items-center lg:size-10 pointer-coarse:size-11 aria-pressed:text-w3-bright",
      },
      iconStyle: {
        default: null,
        selectable: "w3-sel-map w-11 text-w3-muted aria-[current=true]:text-w3-bright",
        framed: "w3-frame pointer-events-auto",
        accentOnOpen: "data-open:text-w3-accent",
      },
      size: {
        default: "",
        // Below 64 rem the place card's actions fit one row at 360 px (docs/ui.md §6.8, Actions).
        compact: CONTROL_PAD_X_COMPACT,
      },
    },
    compoundVariants: [
      { variant: "header", iconStyle: "default", className: "size-11 text-w3-control-text" },
      { variant: "guide", size: "default", className: CONTROL_INSET },
      { variant: "guide", size: "compact", className: "min-h-11" },
    ],
    defaultVariants: {
      variant: "frame",
      iconStyle: "default",
      size: "default",
    },
  },
);

function Button({
  className,
  variant = "frame",
  iconStyle,
  size,
  ...props
}: React.ComponentProps<typeof ButtonPrimitive> & VariantProps<typeof buttonVariants>) {
  // A button in an action row takes the row's density unless it names a size.
  const density = React.use(ActionDensityContext);
  return (
    <ButtonPrimitive
      className={cn(buttonVariants({ variant, iconStyle, size: size ?? density, className }))}
      {...props}
    />
  );
}

export { Button, buttonVariants };
