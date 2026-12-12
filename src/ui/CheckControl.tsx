import { Tooltip, TooltipContent, TooltipTrigger } from "@ui-sdk/react/tooltip";
import { cva, type VariantProps } from "class-variance-authority";
import type { ReactNode } from "react";
import {
  CONTROL,
  CONTROL_GAP,
  CONTROL_PAD_X,
  CONTROL_PAD_X_COMPACT,
  CONTROL_SIZE,
} from "./classes.ts";
import { FILTER_CONTROL } from "./FilterRow.tsx";
import { GameCheckbox } from "./GameCheckbox.tsx";

const ROW =
  "w3-sel-check cursor-pointer items-center transition-colors ease-out has-focus-visible:after:visible";
// Forced colours drop the frame's image; the box's own outline marks focus instead.
const FRAMED_FOCUS = "forced-colors:has-focus-visible:after:invisible";
const ART_FOCUS = "has-[img]:has-focus-visible:after:border-w3-accent";
const HOVER_BOX = "group/shortcut-check";
const FOUND = `relative inline-flex shrink-0 ${ART_FOCUS} ${FRAMED_FOCUS} has-disabled:cursor-default`;

const checkControl = cva(ROW, {
  variants: {
    variant: {
      tool: `${CONTROL} ${HOVER_BOX} flex ${CONTROL_GAP} ${CONTROL_PAD_X} ${FRAMED_FOCUS}`,
      // 7 px and the 1 px frame put the box on the legend rows' icon column (docs/ui.md §6.5).
      legend: `${CONTROL} flex w-fit gap-0.5 ps-1.75 pe-2 ${ART_FOCUS} ${FRAMED_FOCUS}`,
      layer: `${CONTROL_SIZE} ${HOVER_BOX} flex ${CONTROL_GAP} ${CONTROL_PAD_X} w3-type-control text-w3-control-text hover:bg-w3-row-hover hover:text-w3-bright`,
      // The game's label offset, 24.9 px from the box's centre (docs/ui.md §6.11).
      dialog: `${CONTROL} ${HOVER_BOX} flex max-w-full gap-2.75 ${CONTROL_PAD_X} ${ART_FOCUS} ${FRAMED_FOCUS}`,
      action: `${CONTROL} ${CONTROL_GAP} ${CONTROL_PAD_X} ${FOUND}`,
      // A dense row's lone box sits in the middle of its frame (docs/ui.md §9.6).
      dense: `${FILTER_CONTROL} min-h-8.75 pointer-coarse:min-w-11 justify-center border border-w3-frame w3-type-counter px-1.25 ${FOUND}`,
    },
    size: {
      default: "",
      // Below 64 rem the place card's actions fit one row at 360 px (docs/ui.md §6.8, Actions).
      compact: CONTROL_PAD_X_COMPACT,
    },
    disabledTone: { default: null, dim: null },
  },
  compoundVariants: [
    { variant: "legend", disabledTone: "dim", className: "has-aria-disabled:text-w3-sub" },
  ],
});

type Variant = NonNullable<VariantProps<typeof checkControl>["variant"]>;

const toneOf = (variant: Variant, checked: boolean, disabled: boolean): string => {
  if (variant !== "action" && variant !== "dense") return "";
  if (disabled) return "text-w3-disabled";
  return checked ? "text-w3-bright" : "text-w3-muted";
};

export function CheckLabel(props: {
  readonly className: string;
  readonly children: ReactNode;
  readonly title?: string | undefined;
  readonly tooltip?: string | undefined;
}): ReactNode {
  const label = (
    <label className={props.className} title={props.title}>
      {props.children}
    </label>
  );
  if (props.tooltip === undefined) return label;
  return (
    <Tooltip type="label">
      <TooltipTrigger render={label} />
      <TooltipContent className="w3-frame max-w-[calc(100vw-1rem)] bg-w3-panel px-2 py-1 text-w3-body w3-type-counter">
        {props.tooltip}
      </TooltipContent>
    </Tooltip>
  );
}

export function CheckControl(props: {
  readonly variant: Variant;
  readonly size?: "default" | "compact";
  readonly disabledTone?: "default" | "dim";
  readonly label?: string | undefined;
  readonly text?: string | undefined;
  readonly title?: string | undefined;
  readonly tooltip?: string | undefined;
  readonly checked: boolean;
  readonly disabled?: boolean | undefined;
  readonly keyShortcut?: string | undefined;
  readonly description?: string | undefined;
  readonly describedBy?: string | undefined;
  readonly onChange: (checked: boolean) => void;
}): ReactNode {
  return (
    <CheckLabel
      title={props.title}
      tooltip={props.tooltip}
      className={checkControl({
        variant: props.variant,
        size: props.size,
        disabledTone: props.disabledTone,
        className: toneOf(props.variant, props.checked, props.disabled === true),
      })}
    >
      <GameCheckbox
        label={props.label}
        description={props.description}
        describedBy={props.describedBy}
        keyShortcut={props.keyShortcut}
        checked={props.checked}
        disabled={props.disabled}
        onChange={props.onChange}
      />
      {props.text === undefined ? null : <span className="pt-px">{props.text}</span>}
    </CheckLabel>
  );
}
