import { useLayoutEffect, useRef, type CSSProperties, type ReactNode, type RefObject } from "react";
import { useTranslation } from "react-i18next";
import { Button } from "../components/ui/button.tsx";
import { PANEL, TEXT_BUTTON } from "../ui/classes.ts";
import type { PreviewTarget } from "../map/selection.ts";
import { FloorPicture, type OpenFloor } from "./InteriorDialog.tsx";

export const PREVIEW_OFFSET = 12;
type PreviewPosition = Pick<PreviewTarget, "clientX" | "clientY">;
const PREVIEW_TEXT = "text-center w3-type-counter text-w3-location";

export function FloorPreview(props: {
  readonly found: OpenFloor;
  readonly baseUrl: string;
  readonly position: RefObject<PreviewPosition>;
  readonly pinned: boolean;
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
  // The desktop lower bar is 110 px (1080 − 970, docs/ui.md section 9.2).
  // Shift inward at the viewport edges so the preview and its Open button stay reachable.
  return (
    <div ref={placement} className="contents">
      <PreviewPanel
        found={found}
        baseUrl={baseUrl}
        pinned={pinned}
        onOpen={onOpen}
        className="fixed z-30 w-max max-w-[min(260px,calc(100vw-20px))] [--preview-bottom-gutter:10px] lg:[--preview-bottom-gutter:110px]"
        style={{
          left,
          top,
          translate: `min(0px, calc(100vw - ${left} - 10px - 100%)) min(0px, calc(100dvh - var(--preview-bottom-gutter) - ${top} - 100%))`,
        }}
      />
    </div>
  );
}

/** The preview panel can also be shown inline on the components page. */
export function PreviewPanel(props: {
  readonly found: OpenFloor;
  readonly baseUrl: string;
  readonly pinned: boolean;
  readonly onOpen: () => void;
  readonly className?: string;
  readonly style?: CSSProperties;
}): ReactNode {
  const { t } = useTranslation();
  return (
    <figure
      aria-label={t("interior.preview")}
      className={`${PANEL} grid justify-items-center gap-2 p-[10px] ${props.pinned ? "pointer-events-auto" : "pointer-events-none"} ${props.className ?? ""}`}
      style={props.style}
    >
      <FloorPicture open={props.found} baseUrl={props.baseUrl} missingClassName={PREVIEW_TEXT} />
      <figcaption className={PREVIEW_TEXT}>
        {t("interior.description", {
          number: props.found.number,
          total: props.found.interior.floors.length,
        })}
      </figcaption>
      {props.pinned ? (
        <Button className={TEXT_BUTTON} onClick={props.onOpen}>
          {t("feature.open")}
        </Button>
      ) : null}
    </figure>
  );
}
