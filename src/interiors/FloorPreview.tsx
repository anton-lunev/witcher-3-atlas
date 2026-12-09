import type { ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { Button } from "../components/ui/button.tsx";
import { PANEL, TEXT_BUTTON } from "../ui/classes.ts";
import { FloorPicture, type OpenFloor } from "./InteriorDialog.tsx";

export const PREVIEW_OFFSET = 12;

export function FloorPreview(props: {
  readonly found: OpenFloor;
  readonly baseUrl: string;
  readonly clientX: number;
  readonly clientY: number;
  readonly pinned: boolean;
  readonly onOpen: () => void;
}): ReactNode {
  return (
    <PreviewPanel
      {...props}
      className="fixed z-30 w-max max-w-[min(260px,calc(100vw-20px))] [--preview-bottom-gutter:10px] lg:[--preview-bottom-gutter:110px]"
      left={props.clientX + PREVIEW_OFFSET}
      top={props.clientY + PREVIEW_OFFSET}
    />
  );
}

/** The preview panel can also be shown inline on the components page. */
export function PreviewPanel(props: {
  readonly found: OpenFloor;
  readonly baseUrl: string;
  readonly pinned: boolean;
  readonly onOpen: () => void;
  readonly className?: string;
  readonly left?: number;
  readonly top?: number;
}): ReactNode {
  const { t } = useTranslation();
  const { left, top } = props;
  return (
    <figure
      aria-label={t("interior.preview")}
      className={`${PANEL} grid justify-items-center gap-2 p-[10px] ${props.pinned ? "pointer-events-auto" : "pointer-events-none"} ${props.className ?? ""}`}
      style={{
        left,
        top,
        // Keep the preview and its Open button reachable near the viewport edges.
        translate:
          left === undefined || top === undefined
            ? undefined
            : `min(0px, calc(100vw - ${left + 10}px - 100%)) min(0px, calc(100dvh - var(--preview-bottom-gutter) - ${top}px - 100%))`,
      }}
    >
      <FloorPicture open={props.found} baseUrl={props.baseUrl} />
      <figcaption className="text-center w3-type-counter text-w3-location">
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
