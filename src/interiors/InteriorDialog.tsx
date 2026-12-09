import { Toggle, ToggleGroup } from "@ui-sdk/react/toggle";
import type { ComponentProps, ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { cn } from "cn";
import { Button, buttonVariants } from "../components/ui/button.tsx";
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogTitle,
} from "../components/ui/dialog.tsx";
import type { FloorId, WorldPosition } from "../data/schema.ts";
import type { FloorMarker } from "../quests/model.ts";
import { DIALOG_MESSAGE, DIALOG_TITLE, TEXT_BUTTON } from "../ui/classes.ts";
import { GameDialogPanel } from "../ui/GameDialog.tsx";
import { isMapped, worldToFloor, type findFloor } from "./model.ts";

export type OpenFloor = NonNullable<ReturnType<typeof findFloor>>;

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
      {props.markers?.map((marker) =>
        drawMark(
          JSON.stringify([
            marker.floorId,
            marker.position.x,
            marker.position.y,
            marker.position.z,
            marker.label,
          ]),
          marker,
          marker.label,
          "bg-w3-quest",
        ),
      )}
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

export function InteriorPanel(props: InteriorPanelProps & { readonly modal?: boolean }): ReactNode {
  const { t } = useTranslation();
  const { floor, interior, number } = props.open;
  const Title = props.modal ? DialogTitle : "h3";
  const Description = props.modal ? DialogDescription : "p";
  return (
    <GameDialogPanel
      className="w-full max-w-w3-dialog"
      title={<Title className={DIALOG_TITLE}>{props.name ?? t("interior.title")}</Title>}
    >
      <div className="space-y-2.5 px-2.5 pb-2.5">
        <Description className={DIALOG_MESSAGE}>
          {t("interior.description", { number, total: interior.floors.length })}
        </Description>
        {interior.floors.length > 1 ? (
          <ToggleGroup<FloorId>
            aria-label={t("interior.floors")}
            className="w3-frame-input-area flex flex-wrap justify-center gap-2 p-2"
            value={[floor.id]}
            deselectable={false}
            onValueChange={([id]) => {
              if (id !== undefined) props.onFloorChange(id);
            }}
          >
            {interior.floors.map((choice, position) => (
              <Toggle
                key={choice.id}
                value={choice.id}
                render={
                  <button
                    type="button"
                    className={cn(buttonVariants({ className: TEXT_BUTTON }))}
                  />
                }
              >
                {t("interior.floor", { number: position + 1 })}
              </Toggle>
            ))}
          </ToggleGroup>
        ) : null}
        <FloorPicture
          open={props.open}
          baseUrl={props.baseUrl}
          missingClassName={DIALOG_MESSAGE}
          markers={props.markers}
        />
        <div className="w3-frame-input-area flex justify-center p-2">
          {props.modal ? (
            <DialogClose render={<Button className={TEXT_BUTTON} />}>
              {t("interior.close")}
            </DialogClose>
          ) : (
            <Button className={TEXT_BUTTON} onClick={props.onClose}>
              {t("interior.close")}
            </Button>
          )}
        </div>
      </div>
    </GameDialogPanel>
  );
}

export function InteriorDialog(
  props: Omit<InteriorPanelProps, "open"> & {
    readonly open: OpenFloor | undefined;
    readonly finalFocus?: ComponentProps<typeof DialogContent>["finalFocus"];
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
          className="z-50 max-h-w3-dialog-height w-w3-viewport-inner max-w-w3-dialog gap-0 overflow-auto rounded-none bg-transparent p-0 ring-0 duration-0 sm:max-w-w3-dialog data-closed:animate-none data-open:animate-none"
          showCloseButton={false}
          initialFocus={props.open.interior.floors.length > 1 ? '[aria-pressed="true"]' : "auto"}
          {...(props.finalFocus === undefined ? {} : { finalFocus: props.finalFocus })}
        >
          <InteriorPanel {...props} open={props.open} modal />
        </DialogContent>
      )}
    </Dialog>
  );
}
