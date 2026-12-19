import { Tooltip, TooltipContent, TooltipTrigger } from "@ui-sdk/react/tooltip";
import { cva, type VariantProps } from "class-variance-authority";
import type { ReactNode } from "react";
import {
  CONTROL_DENSITY,
  CONTROL_GAP,
  CONTROL_PAD_X,
  CONTROL_SIZE,
  TOOLTIP_BOX,
} from "./classes.ts";
import { GameCheckbox } from "./GameCheckbox.tsx";

const ROW =
  "w3-sel-check cursor-pointer items-center transition-colors ease-out has-focus-visible:after:visible";
const ART_FOCUS = "has-[img]:has-focus-visible:after:border-w3-accent";
const HOVER_BOX = "group/shortcut-check";
const FOUND = `relative inline-flex shrink-0 ${ART_FOCUS} has-disabled:cursor-default`;
// The box has a border of its own, so no frame goes round it (owner, 2026-12-18: "remove second
// border from checkboxes ... from everywhere"); a row lights up under the pointer instead.
const FRAMELESS = `${CONTROL_SIZE} w3-type-control hover:bg-w3-row-hover hover:text-w3-bright`;
const LABEL = "text-w3-control-text";

const checkControl = cva(ROW, {
  variants: {
    variant: {
      tool: `${FRAMELESS} ${LABEL} ${HOVER_BOX} flex ${CONTROL_GAP} ${CONTROL_PAD_X}`,
      // 8 px puts the box on the legend rows' icon column (docs/ui.md §6.5).
      legend: `${FRAMELESS} ${LABEL} flex w-fit gap-0.5 ps-2 pe-2 ${ART_FOCUS}`,
      layer: `${FRAMELESS} ${LABEL} ${HOVER_BOX} flex ${CONTROL_GAP} ${CONTROL_PAD_X}`,
      // The game's label offset, 24.9 px from the box's centre (docs/ui.md §6.11).
      dialog: `${FRAMELESS} ${LABEL} ${HOVER_BOX} flex max-w-full gap-2.75 ${CONTROL_PAD_X} ${ART_FOCUS}`,
      action: `${FRAMELESS} ${CONTROL_GAP} ${CONTROL_PAD_X} ${FOUND}`,
      // A dense row's lone box sits in the middle of its cell (docs/ui.md §9.6).
      dense: `min-h-8.75 justify-center px-1.25 hover:bg-w3-row-hover pointer-coarse:min-h-11 pointer-coarse:min-w-11 w3-type-counter ${FOUND}`,
    },
    size: CONTROL_DENSITY,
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
      <TooltipContent className={`${TOOLTIP_BOX} max-w-[calc(100vw-1rem)]`}>
        {props.tooltip}
      </TooltipContent>
    </Tooltip>
  );
}

export function CheckControl(props: {
  readonly variant: Variant;
  readonly size?: keyof typeof CONTROL_DENSITY;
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
