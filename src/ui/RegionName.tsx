import type { ReactNode } from "react";
import { PANEL } from "./classes.ts";

/**
 * The region box of docs/ui.md section 6.7 (worldmap 792, frame 790): 48.14 px tall, the name
 * centred in 24 px #a08968 upper case, as wide as the text plus 10 px on each side. Its baseline is
 * the field's, 31.51 px below the top (y 895.25 in a box from 886.95, then the 2 px gutter and
 * 18100 / 20480 × 24): centred, then 1.3 px lower.
 */
export function RegionName(props: { readonly name: string }): ReactNode {
  return (
    <h2
      className={`${PANEL} inline-flex h-[48.14px] w-fit items-center px-[10px] pt-[1.3px] whitespace-nowrap text-w3-muted w3-type-header`}
    >
      {props.name}
    </h2>
  );
}
