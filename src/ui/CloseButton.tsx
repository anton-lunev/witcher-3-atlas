import { XIcon } from "lucide-react";
import type { ReactNode } from "react";
import { Button } from "../components/ui/button.tsx";
import { cn } from "../lib/utils.ts";

// Every panel closes with this frameless 44 px ×; only a lone button over the map keeps a frame,
// as the phone search's does (docs/ui.md §12, Close).
export function CloseButton(props: {
  readonly label: string;
  readonly onClick: () => void;
  readonly className?: string | undefined;
}): ReactNode {
  return (
    <Button
      aria-label={props.label}
      onClick={props.onClick}
      className={cn(
        "grid size-11 shrink-0 cursor-pointer place-items-center rounded-none bg-transparent text-w3-muted transition-colors ease-out not-disabled:hover:bg-w3-row-hover not-disabled:hover:text-w3-bright",
        props.className,
      )}
    >
      <XIcon aria-hidden="true" className="size-5" />
    </Button>
  );
}
