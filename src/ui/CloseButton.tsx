import { XIcon } from "lucide-react";
import type { ReactNode } from "react";
import { HeaderButton } from "./HeaderButton.tsx";

// Every panel closes with this frameless 44 px ×; only a lone button over the map keeps a frame,
// as the phone search's does (docs/ui.md §12, Close).
export function CloseButton(props: {
  readonly label: string;
  readonly onClick: () => void;
  readonly className?: string | undefined;
}): ReactNode {
  return (
    <HeaderButton label={props.label} onClick={props.onClick} className={props.className}>
      <XIcon aria-hidden="true" className="size-5" />
    </HeaderButton>
  );
}
