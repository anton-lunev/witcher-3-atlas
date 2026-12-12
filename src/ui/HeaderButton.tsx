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
      variant="header"
      aria-label={props.label}
      title={props.label}
      onClick={props.onClick}
      className={cn("active:translate-y-px", props.className)}
    >
      {props.children}
    </Button>
  );
}
