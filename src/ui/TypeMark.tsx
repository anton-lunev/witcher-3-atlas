import type { ReactNode } from "react";
import {
  LEVEL_ARROW_GAP,
  LEVEL_BOX_HEIGHT,
  LEVEL_BOX_INSET,
  LEVEL_TEXT,
} from "../map/pin-symbols.ts";

const FRAME = "border border-w3-accent bg-w3-row text-w3-title";
const SIZES = {
  quest: "grid h-4.5 min-w-4.5 place-items-center px-0.5 text-sm/none",
  level: "inline-flex items-center leading-none tabular-nums",
};
const LEVEL_STYLE = {
  height: LEVEL_BOX_HEIGHT,
  gap: LEVEL_ARROW_GAP,
  paddingInline: LEVEL_BOX_INSET,
  fontSize: LEVEL_TEXT,
};

export function TypeMark(props: {
  readonly size: keyof typeof SIZES;
  readonly children: ReactNode;
}): ReactNode {
  return (
    <span
      className={`${FRAME} ${SIZES[props.size]}`}
      style={props.size === "level" ? LEVEL_STYLE : undefined}
    >
      {props.children}
    </span>
  );
}
