import type { ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { Button } from "../components/ui/button.tsx";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "../components/ui/dialog.tsx";
import type { FloorId, WorldPosition } from "../data/schema.ts";
import type { FloorMarker } from "../quests/model.ts";
import { DIALOG_FILL, TEXT_BUTTON } from "../ui/classes.ts";
import { GameSymbol } from "../ui/gameUi.tsx";
import { isMapped, worldToFloor, type findFloor } from "./model.ts";

export type OpenFloor = NonNullable<ReturnType<typeof findFloor>>;
const DIALOG_MESSAGE = "text-center w3-type-item! text-w3-dialog-text";

export function FloorPicture(props: {
  readonly open: OpenFloor;
  readonly baseUrl: string;
  readonly missingClassName: string;
  readonly markers?: ReadonlyArray<FloorMarker> | undefined;
}): ReactNode {
  const { t } = useTranslation();
  const { floor, interior, number } = props.open;
  if (!isMapped(floor)) return <p className={props.missingClassName}>{t("interior.missing")}</p>;

  const { image } = floor;
  const drawMark = (
    id: string,
    marker: { readonly floorId: FloorId; readonly position: WorldPosition },
    label: string,
    colour: string,
  ) => {
    if (marker.floorId !== floor.id) return null;
    const { u, v } = worldToFloor(floor, marker.position);
    if (u < 0 || v < 0 || u >= image.width || v >= image.height) return null;
    return (
      <span
        key={id}
        role="img"
        aria-label={label}
        className={`absolute size-2.5 -translate-x-1/2 -translate-y-1/2 rounded-full border border-w3-pin-outline ${colour}`}
        style={{ left: `${(u / image.width) * 100}%`, top: `${(v / image.height) * 100}%` }}
      />
    );
  };
  const questMarks = new Map(
    props.markers?.map((marker) => {
      const {
        floorId,
        label,
        position: { x, y, z },
      } = marker;
      return [JSON.stringify([floorId, label, x, y, z]), marker] as const;
    }),
  );
  return (
    <div className="relative mx-auto w-fit max-w-full">
      <img
        src={props.baseUrl + image.path}
        width={image.width}
        height={image.height}
        alt={t("interior.imageAlt", { number })}
        className="block h-auto max-w-full"
      />
      {interior.entrances.map((entrance) =>
        drawMark(entrance.featureId, entrance, t("interior.entrance"), "bg-w3-accent"),
      )}
      {Array.from(questMarks, ([id, marker]) => drawMark(id, marker, marker.label, "bg-w3-quest"))}
    </div>
  );
}

interface InteriorPanelProps {
  readonly open: OpenFloor;
  readonly baseUrl: string;
  readonly name: string | undefined;
  readonly markers?: ReadonlyArray<FloorMarker> | undefined;
  readonly onFloorChange: (floor: FloorId) => void;
  readonly onClose: () => void;
}

/** The message dialog's panel, also shown inline as a static sample on the components page. */
export function InteriorPanel(props: InteriorPanelProps & { readonly modal?: boolean }): ReactNode {
  const { t } = useTranslation();
  const { floor, interior, number } = props.open;
  const Title = props.modal ? DialogTitle : "h3";
  const Description = props.modal ? DialogDescription : "p";
  return (
    <div className={`w3-frame-dialog w-full max-w-[720px] ${DIALOG_FILL} text-w3-dialog-text`}>
      <div className="relative grid min-h-[64px] place-items-center px-[10px]">
        <div className="pointer-events-none absolute inset-x-0 top-0 h-[64px] overflow-hidden">
          <GameSymbol
            name="dialogHeader"
            className="absolute top-0 left-1/2 h-[64px] w-[512px] -translate-x-1/2"
          />
        </div>
        <Title className="relative text-center w3-type-header! font-normal tracking-[1px] text-w3-dialog-title uppercase">
          {props.name ?? t("interior.title")}
        </Title>
      </div>
      <div className="space-y-[10px] px-[10px] pb-[10px]">
        <Description className={DIALOG_MESSAGE}>
          {t("interior.description", { number, total: interior.floors.length })}
        </Description>
        {interior.floors.length > 1 ? (
          <div
            role="group"
            aria-label={t("interior.floors")}
            className="w3-frame-input-area flex flex-wrap justify-center gap-2 p-2"
          >
            {interior.floors.map((choice, position) => (
              <Button
                key={choice.id}
                className={TEXT_BUTTON}
                aria-pressed={choice.id === floor.id}
                onClick={() => props.onFloorChange(choice.id)}
              >
                {t("interior.floor", { number: position + 1 })}
              </Button>
            ))}
          </div>
        ) : null}
        <FloorPicture
          open={props.open}
          baseUrl={props.baseUrl}
          missingClassName={DIALOG_MESSAGE}
          markers={props.markers}
        />
        <div className="w3-frame-input-area flex justify-center p-2">
          <Button className={TEXT_BUTTON} onClick={props.onClose}>
            {t("interior.close")}
          </Button>
        </div>
      </div>
    </div>
  );
}

export function InteriorDialog(
  props: Omit<InteriorPanelProps, "open"> & {
    readonly open: OpenFloor | undefined;
  },
): ReactNode {
  return (
    <Dialog
      open={props.open !== undefined}
      onOpenChange={(next) => {
        if (!next) props.onClose();
      }}
    >
      {props.open === undefined ? null : (
        <DialogContent
          className="z-50 max-h-[calc(100dvh-20px)] w-[calc(100%-20px)] max-w-[720px] gap-0 overflow-auto rounded-none bg-transparent p-0 ring-0 duration-0 sm:max-w-[720px] data-closed:animate-none data-open:animate-none"
          showCloseButton={false}
          // Focus starts on the current floor's button, which is pressed; with one floor, on Close.
          initialFocus={props.open.interior.floors.length > 1 ? '[aria-pressed="true"]' : "auto"}
        >
          <InteriorPanel {...props} open={props.open} modal />
        </DialogContent>
      )}
    </Dialog>
  );
}
