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
import type { Feature, FloorId, InteriorIndex, WorldPosition } from "../data/schema.ts";
import { CATALOG_ACTION } from "../ui/CatalogDetails.tsx";
import { formatNumber } from "../i18n/numbers.ts";
import type { FloorMarker } from "../quests/model.ts";
import { DIALOG_MESSAGE, DIALOG_TITLE, TEXT_BUTTON } from "../ui/classes.ts";
import { GameDialogPanel } from "../ui/GameDialog.tsx";
import { isMapped, worldToFloor, type findFloor } from "./model.ts";
import { findPlan, stopOf } from "./plans.ts";
import { PlanView } from "./PlanView.tsx";
import type { PlanPin } from "./useIndoorFloor.ts";

export type OpenFloor = NonNullable<ReturnType<typeof findFloor>>;

export function FloorPicture(props: {
  readonly open: OpenFloor;
  readonly baseUrl: string;
  readonly missingClassName: string;
  readonly markers?: ReadonlyArray<FloorMarker> | undefined;
}): ReactNode {
  const { t } = useTranslation();
  const { floor, interior, number } = props.open;
  if (!isMapped(floor)) {
    // Without a picture the floor's quest markers are named, not placed.
    const here = [
      ...new Set(
        props.markers?.flatMap((marker) => (marker.floorId === floor.id ? [marker.label] : [])),
      ),
    ];
    return (
      <>
        <p className={props.missingClassName}>{t("interior.missing")}</p>
        {here.length === 0 ? null : (
          <ul aria-label={t("interior.markersHeading")} className="space-y-1">
            {here.map((label) => (
              <li
                key={label}
                className={cn("flex items-center justify-center gap-2", props.missingClassName)}
              >
                <span
                  aria-hidden="true"
                  className="size-2.5 shrink-0 rounded-full border border-w3-pin-outline bg-w3-quest"
                />
                {label}
              </li>
            ))}
          </ul>
        )}
      </>
    );
  }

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
  // With the region's index the panel shows the whole plan the floor belongs to.
  readonly index?: InteriorIndex | undefined;
  readonly entrances?: ReadonlyArray<PlanPin> | undefined;
  readonly pins?: ReadonlyArray<PlanPin> | undefined;
  readonly onPin?: ((pin: PlanPin) => void) | undefined;
  readonly foundOn?: ((floors: ReadonlyArray<FloorId>) => ReadonlyArray<Feature>) | undefined;
  readonly onFound?: ((feature: Feature) => void) | undefined;
  readonly onFloorChange: (floor: FloorId) => void;
  readonly onClose: () => void;
}

// A plan's levels and its floors without a picture replace the interior's floors as the choices.
function floorChoices(props: Pick<InteriorPanelProps, "open" | "index">): number {
  const plan = props.index === undefined ? undefined : findPlan(props.index, props.open.floor.id);
  return plan === undefined ? props.open.interior.floors.length : plan.stops.length;
}

export function InteriorPanel(props: InteriorPanelProps & { readonly modal?: boolean }): ReactNode {
  const { t, i18n } = useTranslation();
  const { floor, interior, number } = props.open;
  const Title = props.modal ? DialogTitle : "h3";
  const Description = props.modal ? DialogDescription : "p";
  const plan = props.index === undefined ? undefined : findPlan(props.index, floor.id);
  const stop = plan === undefined ? 0 : stopOf(plan, floor.id);
  const level = plan?.stops[stop]?.level;
  const pieces = plan?.levels.flat().length ?? 0;
  const description =
    plan === undefined || plan.stops.length > 1 || pieces < 2
      ? t("interior.description", {
          number: plan === undefined ? number : stop + 1,
          total: plan === undefined ? interior.floors.length : Math.max(plan.stops.length, 1),
        })
      : t("interior.joined", { count: pieces });
  const choices =
    plan === undefined ? interior.floors.map(({ id }) => id) : plan.stops.map(({ floor }) => floor);

  const chosen = plan === undefined ? floor.id : choices[stop];
  const floorIds =
    level === undefined ? [floor.id] : (plan?.levels[level]?.map(({ id }) => id) ?? [floor.id]);
  const found = props.foundOn?.(floorIds) ?? [];
  return (
    <GameDialogPanel
      className="w-full max-w-w3-dialog"
      title={<Title className={DIALOG_TITLE}>{props.name ?? t("interior.title")}</Title>}
    >
      <div className="space-y-2.5 px-2.5 pb-2.5">
        <Description className={DIALOG_MESSAGE}>{description}</Description>
        {choices.length > 1 && chosen !== undefined ? (
          <ToggleGroup<FloorId>
            aria-label={t("interior.floors")}
            className="w3-frame-input-area flex flex-wrap justify-center gap-2 p-2"
            value={[chosen]}
            deselectable={false}
            onValueChange={([id]) => {
              if (id !== undefined) props.onFloorChange(id);
            }}
          >
            {choices.map((choice, position) => (
              <Toggle
                key={choice}
                value={choice}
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
        {plan === undefined || level === undefined ? (
          <FloorPicture
            open={props.open}
            baseUrl={props.baseUrl}
            missingClassName={DIALOG_MESSAGE}
            markers={props.markers}
          />
        ) : (
          <PlanView
            key={plan.interiors[0]?.id}
            plan={plan}
            level={level}
            baseUrl={props.baseUrl}
            markers={props.markers}
            entrances={props.entrances}
            pins={props.pins}
            onPin={props.onPin}
          />
        )}
        {found.length === 0 ? null : (
          <section aria-label={t("catalog.found")} className="w3-frame-input-area space-y-1 p-2">
            <h4 className="text-w3-title w3-type-counter">{t("catalog.found")}</h4>
            <ul className="grid gap-1 sm:grid-cols-2">
              {found.map((entry, index) => (
                <li key={entry.id}>
                  <Button
                    aria-label={t("catalog.foundRow", {
                      name: entry.sourceTag,
                      number: formatNumber(plan === undefined ? number : stop + 1, i18n.language),
                      place: formatNumber(index + 1, i18n.language),
                    })}
                    className={CATALOG_ACTION}
                    onClick={() => props.onFound?.(entry)}
                  >
                    {entry.sourceTag}
                  </Button>
                </li>
              ))}
            </ul>
          </section>
        )}
        <div className="w3-frame-input-area flex justify-center p-2">
          {props.modal ? (
            <DialogClose render={<Button className={TEXT_BUTTON} data-part="plan-close" />}>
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
          initialFocus={
            floorChoices({ open: props.open, index: props.index }) > 1
              ? '[aria-pressed="true"]'
              : '[data-part="plan-close"]'
          }
          {...(props.finalFocus === undefined ? {} : { finalFocus: props.finalFocus })}
        >
          <InteriorPanel {...props} open={props.open} modal />
        </DialogContent>
      )}
    </Dialog>
  );
}
