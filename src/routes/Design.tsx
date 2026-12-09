// Barlow Condensed, only here: the owner compares it with the atlas family (docs/ui.md section 3.1).
import "@fontsource/barlow-condensed/latin-400.css";
import "@fontsource/barlow-condensed/latin-ext-400.css";
import { Schema } from "effect";
import type { ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { Button } from "../components/ui/button.tsx";
import { RegionManifest, type LayerKind } from "../data/schema.ts";
import { LayerSwitch } from "../map/LayerSwitch.tsx";
import { NOTICE, PAGE_GUTTER, PAGE_HEADING, PANEL, TEXT_BUTTON } from "../ui/classes.ts";
import { GameSymbol } from "../ui/gameUi.tsx";
import { UI_SYMBOL_NAMES } from "../ui/ui-element-names.ts";
import { RegionName } from "../ui/RegionName.tsx";
import { MapTab } from "../ui/TopBar.tsx";

const decodeManifest = Schema.decodeSync(RegionManifest);
const availableLayer = (kind: LayerKind) =>
  ({
    _tag: "Available",
    kind,
    urlTemplate: "",
    tileSize: 1,
    origin: { x: 0, y: 0 },
    resolutions: [1],
    levels: [],
  }) as const;
// A manifest for the layer switch, which reads only its layers.
const manifestWith = (layers: (typeof RegionManifest.Encoded)["layers"]): RegionManifest =>
  decodeManifest({
    id: "design",
    gameWorld: "design",
    bounds: { minX: 0, minY: 0, maxX: 0, maxY: 0 },
    layers,
    controlPoints: [],
    files: { features: "" },
  });
const BOTH_LAYERS = manifestWith([availableLayer("regional"), availableLayer("outdoor")]);
const OUTDOOR_ONLY = manifestWith([
  { _tag: "Unavailable", kind: "regional", reason: "not-extracted" },
  availableLayer("outdoor"),
]);
const ignore = (): void => {};

// Keyboard focus held still for the picture: the outline of the stylesheet's :focus-visible rule
// (docs/ui.md section 10), set from the box as a descendant variant (`[&_button]:w3-focus-held`),
// whose selector outranks the generated outline-none; the text button adds the selection frame,
// which the stylesheet shows for data-selected. On the layer switch: its selection frame and the
// outline of its first arrow.
const HELD_LAYER_FOCUS = "[&_fieldset]:after:visible [&_legend+button]:w3-focus-held";

// Each frame of section 4.1 that Plan 04 uses, at the size of the game element it comes from.
const FRAMES = [
  { name: "frameMap", className: `${PANEL} h-[58.15px] w-[283.2px]` },
  { name: "frameInput", className: "w3-frame-input h-[50px] w-[299.99px]" },
  { name: "frameInputArea", className: "w3-frame-input-area h-[49.45px] w-[340.75px]" },
  { name: "frameDialog", className: "w3-frame-dialog h-[252.74px] w-[513.55px]" },
  { name: "frameKey", className: "w3-key relative h-[31.52px] w-[37.58px]" },
  { name: "frameCheckRow", className: "w3-sel-check h-[42.3px] w-[759.83px]", selected: true },
  { name: "frameSelectMap", className: "w3-sel-map h-[35.84px] w-[348.3px]", selected: true },
] as const;

// The type roles of section 2.3, one sample line each.
const TYPE_ROLES = [
  "w3-type-screen",
  "w3-type-title",
  "w3-type-heading",
  "w3-type-select",
  "w3-type-header",
  "w3-type-item",
  "w3-type-body",
  "w3-type-row",
  "w3-type-sub",
  "w3-type-counter",
  "w3-type-tab",
] as const;

/**
 * The components page: every element and state the atlas draws, each in its own box named
 * `<group>/<element>/<state>`, the name the fidelity check compares it under. A state the game
 * draws on a timeline is pinned to one frame with `data-pulse-frame`.
 */
export function Design(): ReactNode {
  const { t } = useTranslation();
  const sample = t("design.sample");
  return (
    <div className={`${PAGE_GUTTER} flex flex-col gap-[24px]`}>
      <h2 className={PAGE_HEADING}>{t("design.title")}</h2>

      <section className="flex flex-wrap items-start gap-[16px]">
        {/* Inert: a second current-page Map link would be announced and focusable in the page. */}
        <Box name="shell/tab/selected" inert>
          <MapTab current />
        </Box>
        <Box name="shell/notice/rest">
          <p className={NOTICE}>{t("about.notice")}</p>
        </Box>
        <Box name="shell/region-name/rest">
          <RegionName name={sample} />
        </Box>
      </section>

      <section className="flex flex-wrap items-start gap-[16px]">
        <Box name="button/text/rest">
          <Button className={TEXT_BUTTON}>{t("nav.home")}</Button>
        </Box>
        <Box name="button/text/hover">
          <Button className={`${TEXT_BUTTON} text-w3-bright`}>{t("nav.home")}</Button>
        </Box>
        <Box name="button/text/pressed" pulse="first">
          <Button className={TEXT_BUTTON} aria-pressed="true">
            {t("nav.home")}
          </Button>
        </Box>
        <Box name="button/text/disabled">
          <Button className={TEXT_BUTTON} disabled>
            {t("nav.home")}
          </Button>
        </Box>
        <Box name="button/text/focus" pulse="first" className="[&_button]:w3-focus-held">
          <Button className={TEXT_BUTTON} data-selected>
            {t("nav.home")}
          </Button>
        </Box>
      </section>

      <section className="flex flex-wrap items-start gap-[16px]">
        <Box name="layer/switch/regional">
          <LayerSwitch manifest={BOTH_LAYERS} value="regional" onChange={ignore} />
        </Box>
        <Box name="layer/switch/outdoor">
          <LayerSwitch manifest={BOTH_LAYERS} value="outdoor" onChange={ignore} />
        </Box>
        <Box name="layer/switch/one-available">
          <LayerSwitch manifest={OUTDOOR_ONLY} value="outdoor" onChange={ignore} />
        </Box>
        <Box name="layer/switch/focus" pulse="first" className={HELD_LAYER_FOCUS}>
          <LayerSwitch manifest={BOTH_LAYERS} value="regional" onChange={ignore} />
        </Box>
      </section>

      <section className="flex flex-wrap items-start gap-[16px]">
        {FRAMES.map((frame) => (
          <Box
            key={frame.name}
            name={`frames/${frame.name}/rest`}
            pulse={"selected" in frame ? "first" : undefined}
          >
            <div
              className={frame.className}
              data-selected={"selected" in frame ? true : undefined}
            />
          </Box>
        ))}
      </section>

      {/* Each symbol of the game's interface at its size; empty until the elements load. */}
      <section className="flex flex-wrap items-start gap-[16px]">
        {UI_SYMBOL_NAMES.map((name) => (
          <Box key={name} name={`symbols/${name}/rest`}>
            <GameSymbol name={name} className="block" />
          </Box>
        ))}
      </section>

      <section className="flex flex-col gap-[8px]">
        {TYPE_ROLES.map((role) => (
          <p key={role} className={role}>
            {sample}
          </p>
        ))}
      </section>

      <section className="grid gap-[24px] md:grid-cols-2">
        <FamilySample label={t("design.family.sofia")} sample={sample} className="font-w3" />
        <FamilySample
          label={t("design.family.barlow")}
          sample={sample}
          className="font-['Barlow_Condensed','Arial_Narrow',sans-serif]"
        />
      </section>
    </div>
  );
}

/** One font family, named, in the title, body and row roles. */
function FamilySample(props: {
  readonly label: string;
  readonly className: string;
  readonly sample: string;
}): ReactNode {
  return (
    <div className={`flex flex-col gap-[8px] ${props.className}`}>
      <p className="text-w3-muted w3-type-header">{props.label}</p>
      <p className="w3-type-title">{props.sample}</p>
      <p className="w3-type-body">{props.sample}</p>
      <p className="w3-type-row">{props.sample}</p>
    </div>
  );
}

/** One element in one state, under the name the fidelity check knows it by. */
function Box(props: {
  readonly name: string;
  readonly pulse?: "first" | "lowest" | undefined;
  readonly className?: string;
  /** Kept out of the accessibility tree and the tab order; the pixels stay. */
  readonly inert?: boolean;
  readonly children: ReactNode;
}): ReactNode {
  return (
    <div
      data-fidelity={props.name}
      data-pulse-frame={props.pulse}
      inert={props.inert}
      className={`max-w-full overflow-x-auto p-[12px] ${props.className ?? ""}`}
    >
      {props.children}
    </div>
  );
}
