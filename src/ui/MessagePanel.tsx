import type { ReactNode } from "react";
import { DIALOG_FILL } from "./classes.ts";

export function MessagePanel(props: { readonly children: ReactNode }): ReactNode {
  return (
    <div
      className={`${DIALOG_FILL} w3-frame-dialog mx-auto flex w-fit max-w-[min(--spacing(180),100%)] flex-col items-center gap-2.5 p-5 text-center text-w3-dialog-text w3-type-item`}
    >
      {props.children}
    </div>
  );
}
