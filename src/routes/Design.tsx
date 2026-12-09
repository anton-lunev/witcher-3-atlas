// Barlow Condensed, only here: the owner compares it with the atlas family (docs/ui.md section 3.1).
import "@fontsource/barlow-condensed/latin-400.css";
import "@fontsource/barlow-condensed/latin-ext-400.css";
import { Schema } from "effect";
import type Style from "ol/style/Style";
import type { ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { Button } from "../components/ui/button.tsx";
import { successOf, useDataAtom } from "../data/atlas-data.ts";
import {
  Interior,
  QuestType,
  RegionManifest,
  type LayerKind,
  type PinSymbol,
} from "../data/schema.ts";
import { PreviewPanel } from "../interiors/FloorPreview.tsx";
import { InteriorPanel } from "../interiors/InteriorDialog.tsx";
import { LayerSwitch } from "../map/LayerSwitch.tsx";
import { pinArtAtom } from "../map/pin-art.ts";
import {
  glowRoom,
  LEGEND_SCALE,
  MAP_SCALE,
  symbolSprite,
  type PinArt,
  type Sprite,
} from "../map/pin-symbols.ts";
import { PinStyles } from "../map/symbols.ts";
import { tokensOnceFontsReady, type MapTokens } from "../map/tokens.ts";
import {
  QuestDetailHeader,
  QuestGroupHeader,
  QuestObjectiveRow,
  QuestRow,
} from "../quests/QuestPanel.tsx";
import { TrackerRow, TrackerTitle } from "../quests/QuestTracker.tsx";
import { QuestTypeRow } from "../quests/QuestTypeFilter.tsx";
import { shortcuts } from "../shortcuts/registry.ts";
import { ShortcutCheckRow, ShortcutHelpPanel, ShortcutKey } from "../shortcuts/ShortcutHelp.tsx";
import {
  HINT_LABEL,
  NOTICE,
  PAGE_GUTTER,
  PAGE_HEADING,
  PANEL,
  TEXT_BUTTON,
} from "../ui/classes.ts";
import { FeatureCard } from "../ui/FeatureCard.tsx";
import { GameSymbol } from "../ui/gameUi.tsx";
import { FilterRow, LegendIcon } from "../ui/FilterRow.tsx";
import { FilterList } from "../ui/MapFilters.tsx";
import { UI_SYMBOL_NAMES } from "../ui/ui-element-names.ts";
import { RegionName } from "../ui/RegionName.tsx";
import { SearchField, SearchOption } from "../ui/SearchBox.tsx";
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
const SAMPLE_FLOOR = {
  id: "design.1",
  name: "design",
  centre: { x: 0, y: 0 },
  yaw: 0,
  metresPerPixel: 0.125,
  footprint: [],
  minZ: 0,
  maxZ: 0,
};

function sampleInterior() {
  const canvas = document.createElement("canvas");
  canvas.width = 128;
  canvas.height = 128;
  const context = canvas.getContext("2d");
  if (context !== null) {
    context.fillStyle = "gray";
    context.fillRect(0, 0, canvas.width, canvas.height);
  }
  return Schema.decodeSync(Interior)({
    id: "design",
    kind: "component",
    tags: [],
    position: { x: 0, y: 0, z: 0 },
    expansion: "base",
    floors: [
      {
        ...SAMPLE_FLOOR,
        image: { path: canvas.toDataURL(), width: canvas.width, height: canvas.height },
      },
      { ...SAMPLE_FLOOR, id: "design.2" },
    ],
    entrances: [],
    source: {
      bundle: "design",
      depotPath: "design",
      recordIndex: 0,
      contentHash: "0000000000000000",
    },
    evidence: { placement: "component-position", footprint: "stored", entrances: "position" },
  });
}

// Keyboard focus held still for the picture: the outline of the stylesheet's :focus-visible rule
// (docs/ui.md section 10), set from the box as a descendant variant (`[&_button]:w3-focus-held`),
// whose selector outranks the generated outline-none; the text button adds the selection frame,
// which the stylesheet shows for data-selected. On the layer switch: its selection frame and the
// outline of its first arrow.
const HELD_LAYER_FOCUS = "[&_fieldset]:after:visible [&_legend+button]:w3-focus-held";
const SEARCH_SAMPLE = "[&>*]:w-[329.2px]";
const HELD_SEARCH_FOCUS = "[&_.w3-sel-map]:after:visible [&_input]:w3-focus-held";

// Each frame of section 4.1 that Plan 04 uses, at the size of the game element it comes from.
const FRAMES = [
  { name: "frameMap", className: `${PANEL} h-[58.15px] w-[283.2px]` },
  { name: "frameInput", className: "w3-frame-input h-[50px] w-[299.99px]" },
  { name: "frameInputArea", className: "w3-frame-input-area h-[49.45px] w-[340.75px]" },
  { name: "frameDialog", className: "w3-frame-dialog h-[252.74px] w-[513.55px]" },
  { name: "frameKey", className: "w3-key relative h-[31.52px] w-[37.58px]" },
  { name: "frameCheckRow", className: "w3-sel-check h-[42.3px] w-[759.83px]", selected: true },
  { name: "frameSelectMap", className: "w3-sel-map h-[35.84px] w-[348.3px]", selected: true },
  { name: "frameHeader", className: "w3-frame-header h-[57.9px] w-[565.75px]" },
  { name: "frameHeaderDown", className: "w3-frame-header-down h-[57.9px] w-[565.75px]" },
  { name: "frameHeaderFocus", className: "w3-sel-header h-[65.5px] w-[573px]", selected: true },
  {
    name: "frameSelectJournal",
    className: "w3-sel-journal h-[88.82px] w-[565.19px]",
    selected: true,
  },
  {
    name: "frameSelectObjective",
    className: "w3-sel-objective h-[42.71px] w-[525.57px]",
    selected: true,
  },
  { name: "frameSelectTracker", className: "w3-sel-tracker h-[34px] w-[665.85px]", selected: true },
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

      <LegendBoxes />
      <QuestBoxes />

      <section className="flex flex-wrap items-start gap-[16px]">
        <Box name="card/feature/rest">
          <FeatureCard title={t("design.sampleLabel")} onOpen={ignore} onClose={ignore} />
        </Box>
      </section>

      <section className="flex flex-wrap items-start gap-[16px]">
        <Box name="search/field/rest" inert className={SEARCH_SAMPLE}>
          <SearchField value={t("design.sampleLabel")} readOnly />
        </Box>
        <Box
          name="search/field/focus"
          pulse="first"
          inert
          className={`${SEARCH_SAMPLE} ${HELD_SEARCH_FOCUS}`}
        >
          <SearchField value={t("design.sampleLabel")} readOnly />
        </Box>
        <Box name="search/field/placeholder" inert className={SEARCH_SAMPLE}>
          <SearchField value="" readOnly />
        </Box>
        <Box name="search/list/active" pulse="first" inert className={SEARCH_SAMPLE}>
          <ul role="listbox" aria-label={t("search.results")}>
            <SearchOption selected>{t("design.sampleLabel")}</SearchOption>
          </ul>
        </Box>
      </section>

      <section className="flex flex-wrap items-start gap-[16px]">
        <InteriorBoxes />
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

      <section className="flex flex-wrap items-start gap-[16px]">
        <Box name="keys/hint/rest">
          <span className="flex items-center gap-[15px]">
            <ShortcutKey hotkey={shortcuts[0].hotkey} />
            <span className={HINT_LABEL}>{t("shortcuts.search")}</span>
          </span>
        </Box>
      </section>

      <section className="flex flex-wrap items-start gap-[16px]">
        <Box name="dialog/shortcuts/rest" inert>
          <ShortcutHelpPanel singleKeys onSingleKeysChange={ignore} onClose={ignore} />
        </Box>
        <Box name="dialog/checkRow/off" inert>
          <ShortcutCheckRow checked={false} onChange={ignore} />
        </Box>
        <Box name="dialog/checkRow/on" inert>
          <ShortcutCheckRow checked onChange={ignore} />
        </Box>
        <Box
          name="dialog/checkRow/focus"
          pulse="first"
          inert
          className="[&_label]:after:visible [&_button]:w3-focus-held"
        >
          <ShortcutCheckRow checked={false} onChange={ignore} />
        </Box>
      </section>

      {/* Each symbol of the game's interface at its size; empty until the elements load. */}
      <section className="flex flex-wrap items-start gap-[16px]">
        {UI_SYMBOL_NAMES.map((name) => (
          <Box key={name} name={`symbols/${name}/rest`}>
            <GameSymbol name={name} />
          </Box>
        ))}
      </section>

      <PinBoxes />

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

function InteriorBoxes(): ReactNode {
  const interior = sampleInterior();
  const [mapped, missing] = interior.floors;
  if (mapped === undefined || missing === undefined) return null;
  const found = { interior, floor: mapped, number: 1 };
  const panel = { baseUrl: "", name: undefined, onFloorChange: ignore, onClose: ignore };
  return (
    <>
      <Box name="preview/floor/rest" inert>
        <PreviewPanel found={found} baseUrl="" pinned={false} onOpen={ignore} />
      </Box>
      <Box name="preview/floor/pinned" inert>
        <PreviewPanel found={found} baseUrl="" pinned onOpen={ignore} />
      </Box>
      <Box name="dialog/interior/rest" inert>
        <InteriorPanel {...panel} open={found} />
      </Box>
      <Box name="dialog/interior/missing" inert>
        <InteriorPanel {...panel} open={{ interior, floor: missing, number: 2 }} />
      </Box>
    </>
  );
}

// The legend row's focus held still: the outline of its button and the selection frame of its band.
const HELD_ROW_FOCUS = "[&_[data-part=band]]:after:visible [&_button]:w3-focus-held";

/**
 * The legend's rows and its arrows (docs/ui.md section 6.5), with the catalog's names. The rows
 * show the road sign's symbol once an extraction is loaded.
 */
function LegendBoxes(): ReactNode {
  const { t } = useTranslation();
  const art = successOf(useDataAtom(pinArtAtom));
  const roadSign = art?.symbols.get("RoadSign");
  const icon =
    roadSign === undefined || art === undefined ? null : <LegendIcon symbol={roadSign} art={art} />;
  const general = t("filters.category.general");
  const rows = [
    general,
    t("filters.category.exploration"),
    t("filters.category.buffs"),
    t("filters.category.other"),
    t("filters.category.hidden"),
    t("filters.expansion.base"),
    t("filters.expansion.heartsOfStone"),
    t("filters.expansion.bloodAndWine"),
  ];
  return (
    <section className="flex flex-wrap items-start gap-[16px]">
      <Box name="legend/row/shown">
        <FilterRow name={general} number={12} shown icon={icon} onToggle={ignore} />
      </Box>
      <Box name="legend/row/hidden">
        <FilterRow name={general} number={12} shown={false} icon={icon} onToggle={ignore} />
      </Box>
      <Box name="legend/row/focus" pulse="first" className={HELD_ROW_FOCUS}>
        <FilterRow name={general} number={12} shown icon={icon} onToggle={ignore} />
      </Box>
      {QuestType.literals.map((type) => (
        <Box key={type} name={`legend/quest-type/${type}`}>
          <QuestTypeRow type={type} shown onToggle={ignore} />
        </Box>
      ))}
      {/* Eight rows, one scrolled under the list's bottom, so that both arrows show. */}
      <Box name="legend/arrows/rest" className="pt-[36px] pb-[38px]">
        <FilterList initialScrollRows={1}>
          {rows.map((name, index) => (
            <FilterRow key={name} name={name} number={index} shown onToggle={ignore} />
          ))}
        </FilterList>
      </Box>
    </section>
  );
}

const HELD_QUEST_FOCUS = "[&_button]:after:visible [&_button]:w3-focus-held";

function QuestBoxes(): ReactNode {
  const { t } = useTranslation();
  const title = t("quests.samples.title");
  const text = t("quests.samples.objective");
  const header = { type: "main", onToggle: ignore } as const;
  const quest = { type: "main", crest: "crestAny", title } as const;
  return (
    <section className="flex flex-wrap items-start gap-[16px]">
      <Box name="quests/header/rest" inert>
        <QuestGroupHeader {...header} open={false} />
      </Box>
      <Box name="quests/header/over" inert className="[&_[data-part=band]]:bg-w3-row-hover">
        <QuestGroupHeader {...header} open={false} />
      </Box>
      <Box name="quests/header/open" inert>
        <QuestGroupHeader {...header} open />
      </Box>
      <Box name="quests/header/focus" inert pulse="first" className={HELD_QUEST_FOCUS}>
        <QuestGroupHeader {...header} open />
      </Box>
      <Box name="quests/row/rest" inert>
        <QuestRow {...quest} expansion="base" onSelect={ignore} />
      </Box>
      <Box name="quests/row/focus" inert pulse="first" className={HELD_QUEST_FOCUS}>
        <QuestRow {...quest} expansion="base" onSelect={ignore} />
      </Box>
      <Box name="quests/detail/main" inert>
        <QuestDetailHeader {...quest} />
      </Box>
      <Box name="quests/objective/rest" inert>
        <ol>
          <QuestObjectiveRow text={text} onFocusObjective={ignore} />
        </ol>
      </Box>
      <Box
        name="quests/objective/focus"
        inert
        pulse="first"
        className={`${HELD_QUEST_FOCUS} [&_button]:text-w3-title`}
      >
        <ol>
          <QuestObjectiveRow text={text} onFocusObjective={ignore} />
        </ol>
      </Box>
      <Box name="quests/tracker/box" inert>
        <TrackerTitle title={title} />
      </Box>
      <Box name="quests/tracker/row" inert>
        <ol>
          <TrackerRow text={text} highlighted={false} onFocusObjective={ignore} />
        </ol>
      </Box>
      <Box
        name="quests/tracker/highlighted"
        inert
        pulse="first"
        className="[&_button]:after:visible"
      >
        <ol>
          <TrackerRow text={text} highlighted onFocusObjective={ignore} />
        </ol>
      </Box>
    </section>
  );
}

/** A part of a drawn canvas, in its pixels. */
interface Picture {
  readonly source: CanvasImageSource;
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
}
type Paint = (pixelRatio: number, tokens: MapTokens) => Picture | undefined;

/** A sprite with its glow room cut off: the symbol's view box. */
const viewBoxOf = (sprite: Sprite, pixelRatio: number): Picture => {
  const room = glowRoom(pixelRatio);
  return {
    source: sprite.canvas,
    x: room,
    y: room,
    width: sprite.canvas.width - 2 * room,
    height: sprite.canvas.height - 2 * room,
  };
};

const wholeSprite = (sprite: Sprite): Picture => ({
  source: sprite.canvas,
  x: 0,
  y: 0,
  width: sprite.canvas.width,
  height: sprite.canvas.height,
});

/** The image of a style of `PinStyles`, at the size it is drawn. */
const styleImage = (style: Style): Picture | undefined => {
  const image = style.getImage();
  const [width, height] = image?.getImageSize() ?? [];
  if (image === null || width === undefined || height === undefined) return undefined;
  return { source: image.getImage(1), x: 0, y: 0, width, height };
};

/** Draws `paint`'s picture into `canvas`, one CSS pixel per device pixel ratio of canvas pixels. */
function showPicture(canvas: HTMLCanvasElement, paint: Paint, tokens: MapTokens): void {
  const ratio = window.devicePixelRatio;
  const picture = paint(ratio, tokens);
  const context = canvas.getContext("2d");
  if (picture === undefined || context === null) return;
  canvas.width = picture.width;
  canvas.height = picture.height;
  canvas.style.width = `${picture.width / ratio}px`;
  canvas.style.height = `${picture.height / ratio}px`;
  const { source, x, y, width, height } = picture;
  context.drawImage(source, x, y, width, height, 0, 0, width, height);
}

/** A canvas drawn once the page's fonts are ready, so a count or label is set in the atlas family. */
function PictureCanvas(props: { readonly paint: Paint }): ReactNode {
  return (
    <canvas
      className="block"
      ref={(canvas) => {
        if (canvas !== null)
          void tokensOnceFontsReady().then((tokens) => showPicture(canvas, props.paint, tokens));
      }}
    />
  );
}

/** Each pin symbol at the map and legend scales and selected (Task 16 compares them). */
function SymbolBoxes(props: { readonly art: PinArt; readonly symbol: PinSymbol }): ReactNode {
  const { art, symbol } = props;
  return (
    <>
      <Box name={`pins/${symbol.id}/map`}>
        <PictureCanvas
          paint={(ratio, tokens) =>
            viewBoxOf(symbolSprite(symbol, art, tokens, ratio, MAP_SCALE, false), ratio)
          }
        />
      </Box>
      <Box name={`pins/${symbol.id}/legend`}>
        <PictureCanvas
          paint={(ratio, tokens) =>
            viewBoxOf(symbolSprite(symbol, art, tokens, ratio, LEGEND_SCALE, false), ratio)
          }
        />
      </Box>
      <Box name={`pins/${symbol.id}/selected`}>
        <PictureCanvas
          paint={(ratio, tokens) =>
            wholeSprite(symbolSprite(symbol, art, tokens, ratio, MAP_SCALE, true))
          }
        />
      </Box>
    </>
  );
}

/**
 * The pins of the extraction and the atlas's own badge. Without an extraction only the badge is
 * drawn; the one-type cluster and the label boxes stay empty.
 */
function PinBoxes(): ReactNode {
  const { t, i18n } = useTranslation();
  const language = i18n.language;
  const art = successOf(useDataAtom(pinArtAtom));
  const stylesOf = (ratio: number, tokens: MapTokens): PinStyles =>
    new PinStyles(art, tokens, ratio, () => language);
  const symbols = art === undefined ? [] : [...art.symbols.values()];
  const [first] = symbols;
  const label = t("design.sampleLabel");
  return (
    <section className="flex flex-wrap items-start gap-[16px]">
      {art === undefined
        ? null
        : symbols.map((symbol) => <SymbolBoxes key={symbol.id} art={art} symbol={symbol} />)}
      <Box name="pins/badge/rest">
        <PictureCanvas
          paint={(ratio, tokens) =>
            styleImage(stylesOf(ratio, tokens).cluster(12, undefined, false))
          }
        />
      </Box>
      <Box name="pins/cluster-one-type/rest">
        {first === undefined ? null : (
          <PictureCanvas
            paint={(ratio, tokens) =>
              styleImage(stylesOf(ratio, tokens).cluster(3, first.id, false))
            }
          />
        )}
      </Box>
      <Box name="pins/label/rest">
        {first === undefined ? null : (
          <PictureCanvas
            paint={(ratio, tokens) =>
              styleImage(stylesOf(ratio, tokens).label(label, first.id, false))
            }
          />
        )}
      </Box>
    </section>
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
