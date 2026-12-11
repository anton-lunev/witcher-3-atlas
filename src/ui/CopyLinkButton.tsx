import { LinkIcon } from "lucide-react";
import type { ReactNode } from "react";
import { HeaderButton } from "./HeaderButton.tsx";

// Every view says "Copy link"; the name adds what it links to, so each control has its own name.
// The map corner's "Copy link to this view" draws the same icon (docs/ui.md §6.27).
export function CopyLinkButton(props: {
  readonly name: string;
  readonly onCopy: (opener: HTMLElement) => void;
  readonly className?: string | undefined;
}): ReactNode {
  return (
    <HeaderButton
      label={props.name}
      onClick={(event) => props.onCopy(event.currentTarget)}
      className={props.className}
    >
      <LinkIcon aria-hidden="true" className="size-5" />
    </HeaderButton>
  );
}
