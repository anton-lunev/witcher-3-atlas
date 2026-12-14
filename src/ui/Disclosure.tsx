import { Collapsible, CollapsiblePanel, CollapsibleTrigger } from "@ui-sdk/react/collapsible";
import { ChevronRightIcon } from "lucide-react";
import { use, type ComponentProps, type ReactNode } from "react";
import { buttonVariants } from "../components/ui/button.tsx";
import { GameSymbol, GameUiContext } from "./gameUi.tsx";
import { listRow } from "./ListRow.tsx";

const LIST_ROW = listRow({ kind: "disclosure" });

const TRIGGERS = {
  action: buttonVariants({ variant: "action" }),
  toolbar: buttonVariants({ variant: "toolbar", className: "grow text-start" }),
  row: `${LIST_ROW} ps-1 w3-type-row`,
  group: `${LIST_ROW} w3-list-icon-heading w3-type-counter`,
  card: "flex w-full items-center gap-2 px-1 py-0.5 text-start transition-colors hover:bg-w3-row-hover",
};

export { Collapsible as Disclosure, CollapsiblePanel as DisclosurePanel };

export function DisclosureTrigger({
  variant = "action",
  children,
  ...props
}: Omit<
  ComponentProps<typeof CollapsibleTrigger>,
  "className" | "style" | "render" | "children"
> & {
  readonly variant?: keyof typeof TRIGGERS;
  readonly children: ReactNode;
}): ReactNode {
  return (
    <CollapsibleTrigger {...props} className={TRIGGERS[variant]}>
      {children}
      <DisclosureArrow />
    </CollapsibleTrigger>
  );
}

// At a trigger's end by default; a legend group's header puts it in the rows' icon column.
export function DisclosureArrow(props: { readonly className?: string }): ReactNode {
  const symbols = use(GameUiContext)?.symbols;
  return (
    <span
      aria-hidden="true"
      className={`grid shrink-0 place-items-center ${props.className ?? "ms-auto ps-2"}`}
    >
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
