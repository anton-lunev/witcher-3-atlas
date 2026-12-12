import type { ReactNode } from "react";
import { useTruncatedTitle } from "./truncated-title.ts";

export function CutLine(props: { readonly text: string; readonly className?: string }): ReactNode {
  const { ref, title } = useTruncatedTitle(props.text);
  return (
    <span ref={ref} title={title} className={`truncate ${props.className ?? ""}`}>
      {props.text}
    </span>
  );
}
