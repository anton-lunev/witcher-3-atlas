import { Button } from "@ui-sdk/react/button";
import { useId, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import type { LayerKind, RegionManifest } from "../data/schema.ts";
import { cn } from "../lib/utils.ts";
import { PANEL } from "../ui/classes.ts";
import { GameSymbol } from "../ui/gameUi.tsx";
import { availableLayers, stepLayer } from "./region.ts";

export function LayerSwitch(props: {
  readonly manifest: RegionManifest;
  readonly value: LayerKind | undefined;
  readonly onChange: (kind: LayerKind) => void;
  readonly keyShortcuts?: string | undefined;
  readonly className?: string;
}): ReactNode {
  const { t } = useTranslation();
  const id = useId();
  const labelOf = (kind: LayerKind): string => {
    switch (kind) {
      case "regional":
        return t("map.layer.regional");
      case "outdoor":
        return t("map.layer.outdoor");
    }
  };
  const unavailable = props.manifest.layers.filter((layer) => layer._tag === "Unavailable");
  const noteOf = (kind: LayerKind): string => `${id}-${kind}-note`;
  const step = (by: number): void => {
    const next = stepLayer(props.manifest, props.value, by);
    if (next !== undefined) props.onChange(next);
  };
  const stuck = availableLayers(props.manifest).length < 2;
  // Keep the arrow targets available while the art loads (docs/ui.md §6.6).
  const arrow = "flex h-8.5 w-9 shrink-0 items-start";
  return (
    <fieldset
      aria-keyshortcuts={props.keyShortcuts}
      aria-describedby={
        unavailable.length === 0
          ? undefined
          : unavailable.map((layer) => noteOf(layer.kind)).join(" ")
      }
      className={cn(
        PANEL,
        "w3-sel-map flex h-12 w-w3-legend items-center has-focus-visible:after:visible",
        props.className,
      )}
    >
      <legend className="sr-only">{t("map.layerSwitch")}</legend>
      <Button
        aria-label={t("map.layerPrevious")}
        disabled={stuck}
        onClick={() => step(-1)}
        className={arrow}
      >
        <GameSymbol name="mapCategoryArrowLeft" />
      </Button>
      <output className="flex-1 truncate text-center text-w3-select w3-type-select">
        {props.value === undefined ? null : labelOf(props.value)}
      </output>
      <Button
        aria-label={t("map.layerNext")}
        disabled={stuck}
        onClick={() => step(1)}
        className={arrow}
      >
        <GameSymbol name="mapCategoryArrowRight" />
      </Button>
      {unavailable.map((layer) => (
        <p key={layer.kind} id={noteOf(layer.kind)} className="sr-only">
          {t("map.layer.unavailable", { name: labelOf(layer.kind) })}
        </p>
      ))}
    </fieldset>
  );
}
