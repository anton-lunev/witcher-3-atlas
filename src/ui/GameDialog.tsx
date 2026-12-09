import type { ReactNode } from "react";
import { DIALOG_FILL } from "./classes.ts";
import { GameSymbol } from "./gameUi.tsx";

export function GameDialogPanel(props: {
  readonly className?: string;
  readonly title: ReactNode;
  readonly children: ReactNode;
}): ReactNode {
  return (
    <div className={`pt-0.5 ${props.className ?? ""}`}>
      <div className={`${DIALOG_FILL} w3-frame-dialog relative text-w3-dialog-text`}>
        <div className="pointer-events-none absolute inset-x-0 -top-0.5 overflow-hidden">
          <GameSymbol name="dialogHeader" className="relative left-1/2 -translate-x-1/2" />
        </div>
        <div className="relative min-h-21 px-1 pt-6 text-center">{props.title}</div>
        {props.children}
      </div>
    </div>
  );
}
