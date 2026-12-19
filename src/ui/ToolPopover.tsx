import { Button } from "@ui-sdk/react/button";
import { Popover, PopoverContent, PopoverTitle } from "@ui-sdk/react/popover";
import { Separator } from "@ui-sdk/react/separator";
import { useId, type ReactNode } from "react";
import {
  CONTROL_GAP,
  CONTROL_PAD_X,
  CONTROL_SIZE,
  PANEL_GLASS,
  PANEL_SCROLL,
  PANEL_TOOLS,
} from "./classes.ts";

// docs/ui.md §6.5, Tool popovers.
const PLACEMENT = {
  below: { side: "bottom", align: "end", sideOffset: 4, collisionPadding: 8 },
  beside: { side: "left", align: "center", sideOffset: 8, collisionPadding: 10 },
  besideEnd: { side: "left", align: "end", sideOffset: 8, collisionPadding: 10 },
  above: { side: "top", align: "center", sideOffset: 8, collisionPadding: 10 },
} as const;

const ROW = `${CONTROL_SIZE} flex ${CONTROL_GAP} ${CONTROL_PAD_X} w3-type-control text-w3-control-text`;

export function ToolPopover(props: {
  readonly title: string;
  readonly trigger: ReactNode;
  readonly placement: keyof typeof PLACEMENT;
  readonly anchor?: HTMLElement | null;
  readonly readOnly?: boolean;
  readonly children: ReactNode;
}): ReactNode {
  const height =
    props.placement === "beside" || props.placement === "besideEnd"
      ? "w3-corner-popover"
      : "max-h-(--available-height)";
  return (
    <Popover>
      {props.trigger}
      <PopoverContent
        {...PLACEMENT[props.placement]}
        anchor={props.anchor ?? null}
        // In the body its blur samples the page; inside the glass panel it would be switched off.
        container={document.body}
        data-label-cover=""
        className={`${PANEL_GLASS} ${height} pointer-events-auto max-w-(--available-width) before:z-10 before:border-w3-frame ${props.anchor ? "w-(--anchor-width)" : ""}`}
      >
        <PopoverTitle className="sr-only">{props.title}</PopoverTitle>
        <div className={`${PANEL_TOOLS} ${PANEL_SCROLL}`} tabIndex={props.readOnly ? 0 : undefined}>
          {props.children}
        </div>
      </PopoverContent>
    </Popover>
  );
}

export function ToolSection(props: {
  readonly heading: string;
  readonly children: ReactNode;
}): ReactNode {
  const id = useId();
  return (
    <div role="group" aria-labelledby={id} className={PANEL_TOOLS}>
      <p id={id} className={`${CONTROL_PAD_X} pt-1 text-w3-title uppercase w3-type-counter`}>
        {props.heading}
      </p>
      {props.children}
    </div>
  );
}

export function ToolSeparator(): ReactNode {
  return <Separator className="h-px bg-w3-frame" />;
}

// A command row: its icon fills the check box's 28 px column, so its label starts with theirs.
export function ToolAction(props: {
  readonly icon: ReactNode;
  readonly onPress: () => void;
  readonly children: ReactNode;
}): ReactNode {
  return (
    <Button
      onClick={props.onPress}
      className={`${ROW} w3-sel-map cursor-pointer items-center text-start transition-colors ease-out hover:bg-w3-row-hover hover:text-w3-bright focus-visible:after:visible`}
    >
      <span className="grid size-7 shrink-0 place-items-center">{props.icon}</span>
      <span className="pt-px">{props.children}</span>
    </Button>
  );
}
