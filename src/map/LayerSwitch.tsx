import { useId, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import type { LayerKind, RegionManifest } from "../data/schema.ts";

/** One radio per manifest layer; an unavailable layer's radio is disabled and says so. */
export function LayerSwitch(props: {
  readonly manifest: RegionManifest;
  readonly value: LayerKind | undefined;
  readonly onChange: (kind: LayerKind) => void;
}): ReactNode {
  const { t } = useTranslation();
  // The radio group's name, and the prefix of the notes' IDs: unique per switch.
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
  return (
    <fieldset>
      <legend>{t("map.layerSwitch")}</legend>
      {props.manifest.layers.map((layer) => {
        const unavailable = layer._tag === "Unavailable";
        // The note is outside the label, so it is not part of the radio's name; it describes it.
        const note = `${id}-${layer.kind}-note`;
        return (
          <div key={layer.kind}>
            <label>
              <input
                type="radio"
                name={id}
                value={layer.kind}
                checked={props.value === layer.kind}
                disabled={unavailable}
                aria-describedby={unavailable ? note : undefined}
                onChange={() => props.onChange(layer.kind)}
              />
              {labelOf(layer.kind)}
            </label>
            {unavailable ? <small id={note}>{t("map.layer.unavailable")}</small> : null}
          </div>
        );
      })}
    </fieldset>
  );
}
