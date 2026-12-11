import type { ReactNode } from "react";
import { HEADER_LINE, PANEL_GLASS } from "./classes.ts";

export function RegionName(props: { readonly name: string }): ReactNode {
  return (
    <h2
      className={`${PANEL_GLASS} ${HEADER_LINE} h-12 w-fit whitespace-nowrap text-w3-muted w3-type-header`}
    >
      {props.name}
    </h2>
  );
}
