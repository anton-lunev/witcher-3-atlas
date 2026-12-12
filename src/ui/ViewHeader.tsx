import type { ReactNode } from "react";
import { CloseButton } from "./CloseButton.tsx";
import { CopyLinkButton } from "./CopyLinkButton.tsx";

const TONE = {
  title: "text-w3-title",
  // A sentence that colours its own name, as an item's heading does.
  sentence: "text-w3-sub",
} as const;

// A side view's header: the heading and its status line, an optional icon, then Copy link and ×.
export function ViewHeader(props: {
  readonly headingId: string;
  readonly heading: ReactNode;
  readonly level?: 1 | 2;
  readonly tone?: keyof typeof TONE;
  readonly status: ReactNode;
  readonly statusRole?: "status";
  readonly icon?: ReactNode;
  readonly copy?: { readonly name: string; readonly onCopy: (opener: HTMLElement) => void };
  readonly close: { readonly label: string; readonly onClose: () => void };
}): ReactNode {
  const Heading = props.level === 1 ? "h1" : "h2";
  const { copy, close } = props;
  return (
    <div className="flex items-start gap-w3-block">
      <div className="grid min-w-0 flex-1">
        <Heading id={props.headingId} className={`w3-type-row ${TONE[props.tone ?? "title"]}`}>
          {props.heading}
        </Heading>
        <p role={props.statusRole} className="w3-type-counter text-w3-sub">
          {props.status}
        </p>
      </div>
      {props.icon}
      {/* 4 px out, so the × sits 4 px inside the frame. */}
      <div className="-me-1 -mt-1 flex">
        {copy === undefined ? null : <CopyLinkButton name={copy.name} onCopy={copy.onCopy} />}
        <CloseButton label={close.label} onClick={close.onClose} />
      </div>
    </div>
  );
}
