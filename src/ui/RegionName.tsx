import type { ReactNode } from "react";
import { HEADER_LINE, CONTROL_FRAME } from "./classes.ts";

export function RegionName(props: { readonly name: string }): ReactNode {
  return (
    <h2 className={`${CONTROL_FRAME} ${HEADER_LINE} h-12 w-fit whitespace-nowrap w3-type-header`}>
      {props.name}
    </h2>
  );
}
