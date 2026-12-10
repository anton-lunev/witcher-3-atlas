import type { ReactNode } from "react";
import { GameSymbol } from "./gameUi.tsx";

// The journal's group arrows on every expander, read from its trigger's aria-expanded (docs/ui.md §6.5).
export function ExpanderArrow(): ReactNode {
  return (
    <span aria-hidden="true" className="ms-auto grid shrink-0 place-items-center ps-2">
      <GameSymbol name="groupArrowOpen" className="hidden in-aria-expanded:block" />
      <GameSymbol name="groupArrowClosed" className="in-aria-expanded:hidden" />
    </span>
  );
}
