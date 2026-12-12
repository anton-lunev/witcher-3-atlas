import * as React from "react";
import { Button as ButtonPrimitive } from "@ui-sdk/react/button";
import { cva, type VariantProps } from "class-variance-authority";
import { cn } from "cn";
import { CONTROL, CONTROL_INSET, CONTROL_PAD_X_COMPACT } from "../../ui/classes.ts";

// A disabled button keeps its pointer events, so its title still shows; w3-control holds its hover.
// No variant repeats a base utility, so buttonVariants() on another part needs no merge.
const buttonVariants = cva(
  "shrink-0 cursor-pointer items-center bg-clip-padding outline-none select-none transition-colors ease-out disabled:cursor-default aria-disabled:cursor-default",
  {
    variants: {
      variant: {
        // The game's framed text button (docs/ui.md §12).
        frame: `${CONTROL} w3-sel-map inline-flex ${CONTROL_INSET} max-w-full justify-center gap-1.5 font-normal whitespace-normal wrap-anywhere active:after:visible data-pressed:after:visible aria-pressed:after:visible disabled:text-w3-disabled aria-disabled:text-w3-disabled`,
        // A framed action that fills its column, its label at the start.
        action: `${CONTROL} w3-sel-map flex w-full ${CONTROL_INSET} text-start focus-visible:after:visible`,
        // The generated ghost look under HeaderButton and the tracker's title, until they get their own variant.
        ghost:
          "group/button inline-flex justify-center gap-1.5 rounded-lg px-2.5 text-sm font-medium whitespace-nowrap active:not-aria-[haspopup]:translate-y-px disabled:pointer-events-none hover:bg-muted hover:text-foreground aria-expanded:bg-muted aria-expanded:text-foreground dark:hover:bg-muted/50 [&_svg]:pointer-events-none [&_svg]:shrink-0 [&_svg:not([class*='size-'])]:size-4 h-8 has-data-[icon=inline-end]:pr-2 has-data-[icon=inline-start]:pl-2",
      },
      size: {
        default: "",
        // Below 64 rem the place card's actions fit one row at 360 px (docs/ui.md §6.8, Actions).
        compact: CONTROL_PAD_X_COMPACT,
      },
    },
    defaultVariants: {
      variant: "frame",
      size: "default",
    },
  },
);

function Button({
  className,
  variant = "frame",
  size = "default",
  ...props
}: React.ComponentProps<typeof ButtonPrimitive> & VariantProps<typeof buttonVariants>) {
  return (
    <ButtonPrimitive className={cn(buttonVariants({ variant, size, className }))} {...props} />
  );
}

export { Button, buttonVariants };
