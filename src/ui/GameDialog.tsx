import type { ReactNode } from "react";
import { DIALOG_FILL } from "./classes.ts";
import { GameSymbol } from "./gameUi.tsx";

/**
 * The message dialog of overlay 400 (`ConfirmationPopupRef`, docs/ui.md section 6.10), measured from
 * the top of its frame (`mcBackground`, y −1.35): the header bitmap 512 × 64 at y −2.1, so that 2.1 px
 * of it stand above the frame, drawn over the frame and centred in it (the game's x 1.1 in a frame
 * 513.55 px wide). The title (`DIALOG_TITLE`) has its cap top at 23.79 px, and the head is at least
 * 83.09 px tall, the message's cap top, so the body's first block, the message (`DIALOG_MESSAGE`),
 * starts there. The outer element holds the 2.1 px, so a scrolling parent does not cut the header
 * off; `className` goes on it.
 */
export function GameDialogPanel(props: {
  readonly className?: string;
  readonly title: ReactNode;
  readonly children: ReactNode;
}): ReactNode {
  return (
    <div className={`pt-[2.1px] ${props.className ?? ""}`}>
      <div className={`${DIALOG_FILL} w3-frame-dialog relative text-w3-dialog-text`}>
        <div className="pointer-events-none absolute inset-x-0 top-[-2.1px] h-[64px] overflow-hidden">
          <GameSymbol name="dialogHeader" className="absolute top-0 left-1/2 -translate-x-1/2" />
        </div>
        <div className="relative min-h-[83.09px] px-[4px] pt-[23.79px] text-center">
          {props.title}
        </div>
        {props.children}
      </div>
    </div>
  );
}
