import type { ReactNode, Ref } from "react";

// Header control insets are derived in docs/ui.md §6.8.
export const TITLE_ROOM = { 1: "px-12", 2: "px-23", 3: "px-34" } as const;
// The padding puts the first line's centre on the 44 px controls' centre line, whatever the font's
// line height, and a one-line title makes the header exactly as tall as the controls.
export const CARD_TITLE =
  "py-[calc((--spacing(11)-1lh)/2)] text-center leading-w3-card! wrap-anywhere text-w3-title w3-type-title";

// A card's header: the title, with no frame of its own inside the card's, and the controls in one
// row at its top right (docs/ui.md §6.8, Header).
export function CardHeader(props: {
  readonly title: string;
  readonly titleRef?: Ref<HTMLHeadingElement>;
  readonly room: keyof typeof TITLE_ROOM;
  readonly controls: ReactNode;
  readonly children?: ReactNode;
  // 1 for an entry dialog, which is the page's subject at the entry's own address.
  readonly level?: 1 | 3;
}): ReactNode {
  const Title = props.level === 1 ? "h1" : "h3";
  return (
    <div className="relative shrink-0">
      <Title
        ref={props.titleRef}
        tabIndex={props.titleRef === undefined ? undefined : -1}
        className={`${TITLE_ROOM[props.room]} ${CARD_TITLE} focus:outline-none!`}
      >
        {props.title}
      </Title>
      {props.children}
      <div className="absolute top-0 right-1 flex">{props.controls}</div>
    </div>
  );
}
