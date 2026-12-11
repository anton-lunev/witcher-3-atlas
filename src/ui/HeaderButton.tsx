import type { MouseEventHandler, ReactNode } from "react";
import { Button } from "../components/ui/button.tsx";
import { cn } from "../lib/utils.ts";

// A panel's frameless 44 px header control; the × and the card's Copy link and Expand are all this
// one, so they share the hit area, colour, hover and focus (docs/ui.md §6.8, Header controls).
export function HeaderButton(props: {
  readonly label: string;
  readonly onClick: MouseEventHandler<HTMLElement>;
  readonly children: ReactNode;
  readonly className?: string | undefined;
}): ReactNode {
  return (
    <Button
      variant="ghost"
      aria-label={props.label}
      title={props.label}
      onClick={props.onClick}
      className={cn(
        "grid size-11 shrink-0 cursor-pointer place-items-center rounded-none bg-transparent text-w3-control-text transition-colors ease-out not-disabled:hover:bg-w3-row-hover not-disabled:hover:text-w3-bright",
        props.className,
      )}
    >
      {props.children}
    </Button>
  );
}
