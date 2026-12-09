import { useId, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import type { LayerKind, RegionManifest } from "../data/schema.ts";
import { PANEL } from "../ui/classes.ts";
import { GameSymbol } from "../ui/gameUi.tsx";

/**
 * The layer switch of docs/ui.md section 6.6, the game's pin category button: the current layer
 * between two arrows that step to the previous and the next available layer, wrapping round. An
 * unavailable layer is skipped, and the group's description says it is not available.
 */
export function LayerSwitch(props: {
  readonly manifest: RegionManifest;
  readonly value: LayerKind | undefined;
  readonly onChange: (kind: LayerKind) => void;
  readonly keyShortcuts?: string | undefined;
}): ReactNode {
  const { t } = useTranslation();
  // The prefix of the notes' IDs: unique per switch.
  const id = useId();
  // A literal key per kind, so the catalog checks see both keys in use.
  const labelOf = (kind: LayerKind): string => {
    switch (kind) {
      case "regional":
        return t("map.layer.regional");
      case "outdoor":
        return t("map.layer.outdoor");
    }
  };
  const available = props.manifest.layers
    .filter((layer) => layer._tag === "Available")
    .map((layer) => layer.kind);
  const unavailable = props.manifest.layers.filter((layer) => layer._tag === "Unavailable");
  const noteOf = (kind: LayerKind): string => `${id}-${kind}-note`;
  const step = (by: number): void => {
    const at = props.value === undefined ? 0 : available.indexOf(props.value);
    const next = available[(at + by + available.length) % available.length];
    if (next !== undefined) props.onChange(next);
  };
  const stuck = available.length < 2;
  // Section 6.6: the arrows are 35.35 x 33.25, the size of the game's symbols drawn in them; the
  // button keeps that size while they load.
  const arrow = "h-[33.25px] w-[35.35px] shrink-0";
  return (
    <fieldset
      aria-keyshortcuts={props.keyShortcuts}
      aria-describedby={
        unavailable.length === 0
          ? undefined
          : unavailable.map((layer) => noteOf(layer.kind)).join(" ")
      }
      className={`${PANEL} w3-sel-map flex h-[47.15px] w-[348.42px] items-center has-focus-visible:after:visible`}
    >
      <legend className="sr-only">{t("map.layerSwitch")}</legend>
      <button
        type="button"
        aria-label={t("map.layerPrevious")}
        disabled={stuck}
        onClick={() => step(-1)}
        className={arrow}
      >
        <GameSymbol name="mapCategoryArrowLeft" />
      </button>
      {/* Section 6.6: #ebe3d9, a colour section 2.2 has no token for. */}
      <output className="flex-1 truncate text-center text-[#ebe3d9] w3-type-select">
        {props.value === undefined ? null : labelOf(props.value)}
      </output>
      <button
        type="button"
        aria-label={t("map.layerNext")}
        disabled={stuck}
        onClick={() => step(1)}
        className={arrow}
      >
        <GameSymbol name="mapCategoryArrowRight" />
      </button>
      {unavailable.map((layer) => (
        <p key={layer.kind} id={noteOf(layer.kind)} className="sr-only">
          {t("map.layer.unavailable", { name: labelOf(layer.kind) })}
        </p>
      ))}
    </fieldset>
  );
}
