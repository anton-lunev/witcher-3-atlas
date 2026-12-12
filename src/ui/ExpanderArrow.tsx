import { ChevronRightIcon } from "lucide-react";
import { use, type ReactNode } from "react";
import { GameSymbol, GameUiContext } from "./gameUi.tsx";

// The journal's group arrows on every expander, read from its trigger's aria-expanded (docs/ui.md §6.5).
export function ExpanderArrow(): ReactNode {
  const symbols = use(GameUiContext)?.symbols;
  return (
    <span aria-hidden="true" className="ms-auto grid shrink-0 place-items-center ps-2">
      {symbols?.has("groupArrowOpen") && symbols.has("groupArrowClosed") ? (
        <>
          <GameSymbol name="groupArrowOpen" className="hidden in-aria-expanded:block" />
          <GameSymbol name="groupArrowClosed" className="in-aria-expanded:hidden" />
        </>
      ) : (
        <ChevronRightIcon className="size-4 in-aria-expanded:rotate-90" />
      )}
    </span>
  );
}
