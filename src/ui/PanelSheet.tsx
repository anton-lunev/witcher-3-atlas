import {
  Drawer,
  DrawerContent,
  DrawerHandle,
  DrawerTitle,
  type SnapPoint,
} from "@ui-sdk/react/drawer";
import { useLayoutEffect, useRef, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { isDismissKey } from "../shortcuts/escape.ts";
import { HALF, PEEK } from "./MapPanels.tsx";

const SNAP_POINTS: Array<SnapPoint> = [PEEK, HALF, 1];

export interface PanelSheetProps {
  readonly snap: SnapPoint;
  readonly onSnapChange: (snap: SnapPoint) => void;
  // The page's Escape: the drawer takes every Escape inside it, even when it is not dismissible.
  readonly onEscape: (() => void) | undefined;
  readonly children: ReactNode;
}

export function PanelSheet(props: PanelSheetProps): ReactNode {
  const { t } = useTranslation();
  const sheet = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    if (props.snap !== PEEK) return;
    const panel = document.activeElement?.closest('[role="tabpanel"]');
    if (panel && sheet.current?.contains(panel))
      sheet.current
        .querySelector<HTMLElement>('[role="tab"][aria-selected="true"]')
        ?.focus({ preventScroll: true });
  }, [props.snap]);
  return (
    // Always open and never modal: the map stays usable beside it, and it rests at its peek.
    <Drawer
      open
      modal={false}
      dismissible={false}
      driver="pointer"
      expandOnScroll
      snapPoints={SNAP_POINTS}
      snapPoint={props.snap}
      onSnapPointChange={props.onSnapChange}
    >
      <DrawerContent
        ref={sheet}
        initialFocus="none"
        onKeyDown={(event) => {
          const target = event.target;
          if (!(target instanceof Element)) return;
          const own = target.closest('[role="dialog"]');
          if (
            !isDismissKey(event.nativeEvent) ||
            event.currentTarget.querySelector('[role="tooltip"][data-open]') !== null ||
            props.onEscape === undefined ||
            own !== event.currentTarget ||
            target.closest(
              '[aria-haspopup][aria-expanded="true"], [role="listbox"], [role="menu"]',
            ) !== null
          )
            return;
          event.preventDefault();
          event.stopPropagation();
          props.onEscape();
        }}
        // UI SDK 0.1.0-beta.25 loads the sheet code after a drawer that is open from the start has
        // rendered; until the code sets `data-driver`, the content would cover the map unplaced.
        className="flex h-[calc(100dvh-var(--spacing-w3-top-row))] w-full flex-col w3-frame w3-glass px-2.5 not-data-driver:invisible"
      >
        {/* The drawer keeps its full height for its snap points, but what it holds ends at the
            screen's bottom, so a scroller's last row can scroll into view at every height. */}
        <div
          className={`flex min-h-0 flex-1 flex-col gap-2.5 pb-2.5 ${props.snap === PEEK ? "max-h-w3-sheet-peek" : props.snap === HALF ? "max-h-[50dvh]" : ""}`}
        >
          <DrawerTitle className="sr-only">{t("layout.panels")}</DrawerTitle>
          <DrawerHandle
            aria-label={t("layout.handle")}
            className="-mb-2.5 grid h-11 w-full shrink-0 cursor-grab place-items-center text-w3-muted hover:text-w3-bright"
          >
            <span aria-hidden="true" className="h-1 w-12 rounded-full bg-current" />
          </DrawerHandle>
          {props.children}
        </div>
      </DrawerContent>
    </Drawer>
  );
}
