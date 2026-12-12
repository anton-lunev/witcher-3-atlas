import type { ReactNode } from "react";
import { useTruncatedTitle } from "./truncated-title.ts";

export function CutLine(props: { readonly text: string; readonly className?: string }): ReactNode {
  const cut = useTruncatedTitle(props.text);
  return (
    <span ref={cut.ref} title={cut.title} className={`truncate ${props.className ?? ""}`}>
      {props.text}
    </span>
  );
}
