import type { ReactNode } from "react";
import { HEADER_LINE, PANEL } from "./classes.ts";

/**
 * The region box of docs/ui.md section 6.7 (worldmap 792, frame 790): 48.14 px tall, the name
 * centred in 24 px #a08968 upper case, as wide as the text plus 10 px on each side, on the line
 * `HEADER_LINE` describes.
 */
export function RegionName(props: { readonly name: string }): ReactNode {
  return (
    <h2
      className={`${PANEL} ${HEADER_LINE} h-[48.14px] w-fit whitespace-nowrap text-w3-muted w3-type-header`}
    >
      {props.name}
    </h2>
  );
}
