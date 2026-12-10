import { useLayoutEffect, useRef, type CSSProperties, type ReactNode, type RefObject } from "react";
import { useTranslation } from "react-i18next";
import { Button } from "../components/ui/button.tsx";
import { PANEL, TEXT_BUTTON } from "../ui/classes.ts";
import type { PreviewTarget } from "../map/selection.ts";
import { FloorPicture, type OpenFloor } from "./InteriorDialog.tsx";

const PREVIEW_OFFSET = 12;
type PreviewPosition = Pick<PreviewTarget, "clientX" | "clientY">;
const PREVIEW_TEXT = "text-center w3-type-counter text-w3-location";

export function FloorPreview(props: {
  readonly found: OpenFloor;
  readonly baseUrl: string;
  readonly position: RefObject<PreviewPosition>;
  readonly pinned: boolean;
  // The plan's choices, which the dialog numbers by; the interior's floors without a plan.
  readonly total?: number | undefined;
  readonly onOpen: () => void;
}): ReactNode {
  const { found, baseUrl, pinned, onOpen, position } = props;
  const placement = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const element = placement.current;
    if (element === null) return;
    const place = ({ clientX, clientY }: PreviewPosition): void => {
      element.style.setProperty("--floor-preview-left", `${clientX + PREVIEW_OFFSET}px`);
      element.style.setProperty("--floor-preview-top", `${clientY + PREVIEW_OFFSET}px`);
    };
    place(position.current);
    if (pinned) return;
    const follow = (event: PointerEvent): void => {
      if (event.pointerType === "touch" || event.buttons !== 0) return;
      place(event);
    };
    document.addEventListener("pointermove", follow);
    return () => document.removeEventListener("pointermove", follow);
  }, [pinned, position]);
  const left = "var(--floor-preview-left)";
  const top = "var(--floor-preview-top)";
  // Shift inward at the viewport edges so the preview and its button stay reachable.
  return (
    <div ref={placement} className="contents">
      <PreviewPanel
        found={found}
        baseUrl={baseUrl}
        pinned={pinned}
        total={props.total}
        onOpen={onOpen}
        className="fixed z-30 w-max max-w-[min(var(--container-w3-floor-preview),var(--spacing-w3-viewport-inner))] [--preview-bottom-gutter:--spacing(8)] max-[26rem]:[--preview-bottom-gutter:--spacing(12)]"
        style={{
          left,
          top,
          translate: `min(0px, calc(100vw - ${left} - var(--spacing-w3-edge-gutter) - 100%)) min(0px, calc(100dvh - var(--preview-bottom-gutter) - ${top} - 100%))`,
        }}
      />
    </div>
  );
}

export function PreviewPanel(props: {
  readonly found: OpenFloor;
  readonly baseUrl: string;
  readonly pinned: boolean;
  readonly total?: number | undefined;
  readonly onOpen: () => void;
  readonly className?: string;
  readonly style?: CSSProperties;
}): ReactNode {
  const { t } = useTranslation();
  return (
    <figure
      aria-label={t("interior.preview")}
      className={`${PANEL} grid justify-items-center gap-2 p-2.5 ${props.pinned ? "pointer-events-auto" : "pointer-events-none"} ${props.className ?? ""}`}
      style={props.style}
    >
      <FloorPicture open={props.found} baseUrl={props.baseUrl} missingClassName={PREVIEW_TEXT} />
      <figcaption className={PREVIEW_TEXT}>
        {t("interior.description", {
          number: props.found.number,
          total: props.total ?? props.found.interior.floors.length,
        })}
      </figcaption>
      {props.pinned ? (
        <Button className={TEXT_BUTTON} aria-haspopup="dialog" onClick={props.onOpen}>
          {t("interior.openPreview")}
        </Button>
      ) : null}
    </figure>
  );
}
