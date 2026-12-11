import type { ReactNode } from "react";
import { DIALOG_FILL } from "./classes.ts";
import { GameSymbol } from "./gameUi.tsx";

export function GameDialogPanel(props: {
  readonly className?: string;
  // A dialog over the map that shows art takes the glass instead (docs/ui.md 6.28, Picture).
  readonly fill?: string;
  readonly title: ReactNode;
  readonly children: ReactNode;
}): ReactNode {
  return (
    <div className={`pt-0.5 ${props.className ?? ""}`}>
      <div className={`${props.fill ?? DIALOG_FILL} w3-frame-dialog relative text-w3-dialog-text`}>
        <div className="pointer-events-none absolute inset-x-0 -top-0.5 overflow-hidden">
          <GameSymbol name="dialogHeader" className="relative left-1/2 -translate-x-1/2" />
        </div>
        <div className="relative min-h-21 px-1 pt-6 text-center">{props.title}</div>
        {props.children}
      </div>
    </div>
  );
}

// Every dialog's footer: Close last at the row's end, other actions at its start, a note above them.
// No frame of its own around the framed buttons (owner, 2026-12-11; docs/ui.md §6.10).
export function DialogFooter(props: {
  readonly note?: ReactNode;
  readonly actions?: ReactNode;
  readonly close: ReactNode;
}): ReactNode {
  return (
    <div className="flex flex-wrap items-center justify-end gap-2.5">
      {props.note === undefined ? null : <div className="basis-full">{props.note}</div>}
      {props.actions === undefined ? null : (
        <div className="me-auto flex flex-wrap gap-2.5">{props.actions}</div>
      )}
      {props.close}
    </div>
  );
}
