import { Maximize2Icon, Minimize2Icon } from "lucide-react";
import type { ReactNode, Ref } from "react";
import { CloseButton } from "./CloseButton.tsx";
import { CopyLinkButton } from "./CopyLinkButton.tsx";
import { HeaderButton } from "./HeaderButton.tsx";

// Header control insets are derived in docs/ui.md §6.8.
const TITLE_ROOM = { 1: "px-12", 2: "px-23", 3: "px-34" } as const;
// The padding puts the first line's centre on the 44 px controls' centre line, whatever the font's
// line height, and a one-line title makes the header exactly as tall as the controls.
const CARD_TITLE =
  "py-[calc((--spacing(11)-1lh)/2)] text-center leading-w3-card! wrap-anywhere text-w3-title w3-type-title";

// A card's header: the title, with no frame of its own inside the card's, and Copy link, Expand and
// the × in one row at its top right (docs/ui.md §6.8, Header).
export function CardHeader(props: {
  readonly title: string;
  readonly titleRef?: Ref<HTMLHeadingElement>;
  // 1 for an entry dialog, which is the page's subject at the entry's own address.
  readonly level?: 1 | 3;
  readonly copy?: { readonly name: string; readonly onCopy: (opener: HTMLElement) => void };
  // The name is the action, so no aria-expanded: a screen reader would say both.
  readonly expand?: {
    readonly label: string;
    readonly expanded: boolean;
    readonly onToggle: () => void;
  };
  readonly close: { readonly label: string; readonly onClose: () => void };
  // The found box, at the top left, level with the × (owner, 2026-12-12).
  readonly check?: ReactNode;
  // A hidden copy of the title laid out without Expand, which the floating card measures.
  readonly probeRef?: Ref<HTMLDivElement>;
}): ReactNode {
  const Title = props.level === 1 ? "h1" : "h3";
  const { copy, expand, close } = props;
  const fixed = copy === undefined ? 1 : 2;
  return (
    <div className="relative shrink-0">
      <Title
        ref={props.titleRef}
        tabIndex={props.titleRef === undefined ? undefined : -1}
        className={`${TITLE_ROOM[expand === undefined ? fixed : fixed === 1 ? 2 : 3]} ${CARD_TITLE} focus:outline-none!`}
      >
        {props.title}
      </Title>
      {props.probeRef === undefined ? null : (
        <div
          ref={props.probeRef}
          aria-hidden="true"
          className={`invisible absolute inset-x-0 top-0 ${TITLE_ROOM[fixed]} ${CARD_TITLE}`}
        >
          {props.title}
        </div>
      )}
      {props.check === undefined ? null : (
        <div className="absolute top-0 left-1 flex">{props.check}</div>
      )}
      <div data-card-header-actions="" className="absolute top-0 right-1 flex">
        {copy === undefined ? null : <CopyLinkButton name={copy.name} onCopy={copy.onCopy} />}
        {expand === undefined ? null : (
          <HeaderButton label={expand.label} onClick={expand.onToggle}>
            {expand.expanded ? (
              <Minimize2Icon aria-hidden="true" className="size-5" />
            ) : (
              <Maximize2Icon aria-hidden="true" className="size-5" />
            )}
          </HeaderButton>
        )}
        <CloseButton label={close.label} onClick={close.onClose} />
      </div>
    </div>
  );
}
