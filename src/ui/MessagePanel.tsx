import type { ReactNode } from "react";
import { DIALOG_FILL } from "./classes.ts";

/**
 * The message dialog's body (docs/ui.md sections 6.10 and 6.15) without its backdrop: the body's
 * fill in the dialog frame, the message centred in 24 px #eddec1. The not-found, failed and no-data
 * states put their message and their link in it.
 */
export function MessagePanel(props: { readonly children: ReactNode }): ReactNode {
  return (
    <div
      className={`${DIALOG_FILL} w3-frame-dialog mx-auto flex w-fit max-w-[min(720px,100%)] flex-col items-center gap-[10px] p-[20px] text-center text-w3-dialog-text w3-type-item`}
    >
      {props.children}
    </div>
  );
}
