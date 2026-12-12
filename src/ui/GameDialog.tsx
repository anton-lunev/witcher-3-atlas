import { cn } from "cn";
import {
  Dialog as EntryDialog,
  DialogBackdrop,
  DialogContent as EntryDialogContent,
} from "@ui-sdk/react/dialog";
import type { ReactNode } from "react";
import { Dialog, DialogContent } from "../components/ui/dialog.tsx";
import type { CopyLinkState } from "../state/useCopyLink.ts";
import { DIALOG_FILL } from "./classes.ts";
import { CopyLinkStatus } from "./CopyLinkStatus.tsx";

const PANEL_SIZE = {
  message: {
    box: "max-h-w3-dialog-height w-w3-viewport-inner max-w-w3-dialog overflow-y-auto",
    fill: DIALOG_FILL,
  },
  // w-max: the dialog sits at left 50%, so a shrink-to-fit width would stop at half the viewport
  // and a phone would get a half-width picture. Art over the map takes the glass (docs/ui.md 6.28).
  picture: {
    box: "max-h-w3-dialog-height w-max max-w-w3-viewport-inner overflow-y-auto",
    fill: "w3-glass",
  },
} as const;

export function GameDialog(props: {
  readonly open: boolean;
  readonly onOpenChange: (open: boolean) => void;
  readonly mount?: "inline" | "body";
  readonly trigger?: ReactNode;
  readonly initialFocus?: "content";
  readonly finalFocus?: HTMLElement | undefined;
  readonly children: ReactNode;
}): ReactNode {
  const body = props.mount === "body" && props.open && typeof document !== "undefined";
  return (
    <Dialog
      open={props.open}
      onOpenChange={props.onOpenChange}
      {...(props.mount === "body" ? { container: body ? document.body : null } : {})}
    >
      {props.trigger}
      {props.open ? (
        <DialogContent
          variant="game"
          showCloseButton={false}
          {...(props.initialFocus === undefined ? {} : { initialFocus: props.initialFocus })}
          {...(props.finalFocus === undefined ? {} : { finalFocus: props.finalFocus })}
        >
          {props.children}
        </DialogContent>
      ) : null}
    </Dialog>
  );
}

export function GameDialogPanel(props: {
  readonly size?: keyof typeof PANEL_SIZE;
  readonly className?: string;
  readonly title: ReactNode;
  readonly children: ReactNode;
}): ReactNode {
  const size = props.size === undefined ? undefined : PANEL_SIZE[props.size];
  return (
    <div className={cn(size?.box, props.className)}>
      <div className={`${size?.fill ?? DIALOG_FILL} w3-frame-dialog relative text-w3-dialog-text`}>
        {/* The title has no frame of its own inside the dialog's (docs/ui.md §6.10, Header). */}
        <div className="min-h-21 px-1 pt-6 text-center">{props.title}</div>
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

const ENTRY_WIDTH = { xl: "lg:max-w-xl", "5xl": "lg:max-w-5xl" } as const;
const ENTRY_SCROLL = {
  content: "overflow-y-auto overscroll-contain w3-scroll",
  // Each column scrolls on its own under a header that stays.
  columns: "overflow-clip",
} as const;

// While a copied link waits to be copied by hand, Escape closes that notice, not the entry.
export function EntryDialogShell(props: {
  readonly label: string;
  readonly opener: HTMLElement | undefined;
  readonly initialFocus: "content" | (() => HTMLElement | null);
  readonly copy: { readonly state: CopyLinkState; readonly dismiss: () => void };
  readonly width: keyof typeof ENTRY_WIDTH;
  readonly scroll: keyof typeof ENTRY_SCROLL;
  readonly onClose: () => void;
  readonly children: ReactNode;
}): ReactNode {
  const { copy, onClose } = props;
  return (
    <EntryDialog
      defaultOpen
      onOpenChange={(next, details) => {
        if (next) return;
        if (copy.state._tag === "manual" && details.reason === "escape-key") {
          details.cancel();
          copy.dismiss();
        } else onClose();
      }}
    >
      <DialogBackdrop className="fixed inset-0" />
      <EntryDialogContent
        aria-label={props.label}
        initialFocus={props.initialFocus}
        {...(props.opener === undefined ? {} : { finalFocus: props.opener })}
        className={`${DIALOG_FILL} fixed inset-0 z-50 m-auto flex h-dvh w-full w3-frame-dialog flex-col ${ENTRY_SCROLL[props.scroll]} outline-none lg:h-fit lg:max-h-w3-dialog-height ${ENTRY_WIDTH[props.width]}`}
      >
        {props.children}
        <CopyLinkStatus state={copy.state} onDismiss={copy.dismiss} />
      </EntryDialogContent>
    </EntryDialog>
  );
}
