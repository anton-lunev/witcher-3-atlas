import { Collapsible, CollapsiblePanel, CollapsibleTrigger } from "@ui-sdk/react/collapsible";
import { ChevronRightIcon } from "lucide-react";
import { use, type ComponentProps, type ReactNode } from "react";
import { buttonVariants } from "../components/ui/button.tsx";
import { GameSymbol, GameUiContext } from "./gameUi.tsx";

const ROW =
  "flex w-full items-center gap-2 py-0.5 text-start transition-colors hover:bg-w3-row-hover";
const CHARACTER_ROW = `${ROW} w3-sel-map min-h-10 cursor-pointer pe-1 text-w3-text ease-out pointer-coarse:min-h-11`;

const TRIGGERS = {
  action: buttonVariants({ variant: "action" }),
  toolbar: buttonVariants({ variant: "toolbar", className: "grow text-start" }),
  row: `${CHARACTER_ROW} ps-1 w3-type-row`,
  group: `${CHARACTER_ROW} w3-list-icon-heading w3-type-counter`,
  card: `${ROW} px-1`,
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

export function DisclosureArrow(): ReactNode {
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
