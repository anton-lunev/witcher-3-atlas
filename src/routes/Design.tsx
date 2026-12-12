// Barlow Condensed, only here: the owner compares it with the atlas family (docs/ui.md section 3.1).
import "@fontsource/barlow-condensed/latin-400.css";
import "@fontsource/barlow-condensed/latin-ext-400.css";
import { Link } from "@tanstack/react-router";
import { Button as ButtonPrimitive } from "@ui-sdk/react/button";
import { SelectValue } from "@ui-sdk/react/select";
import { type ReactNode, useState } from "react";
import { useTranslation } from "react-i18next";
import { Button } from "../components/ui/button.tsx";
import {
  pinSymbolsAtom,
  successOf,
  uiElementsAtom,
  useDataAtom,
  worldViewAtom,
} from "../data/atlas-data.ts";
import { QuestType, type PinArt, type PinPicture } from "../data/schema.ts";
import { formatNumber } from "../i18n/numbers.ts";
import { LEVEL_MAX, LEVEL_MIN } from "../items/browse.ts";
import { COUNT_BOX_OFFSET, countBoxAbove } from "../map/pin-symbols.ts";
import {
  QuestDetailHeader,
  QuestGroupHeader,
  QuestObjectiveRow,
  QuestRow,
} from "../quests/QuestPanel.tsx";
import { TrackerRow, TrackerTitle } from "../quests/QuestTracker.tsx";
import { QuestTypeRow } from "../quests/QuestTypeFilter.tsx";
import { shortcuts } from "../shortcuts/registry.ts";
import { KeyHint, ShortcutCheckRow, ShortcutHelpPanel } from "../shortcuts/ShortcutHelp.tsx";
import { ActionRow } from "../ui/ActionRow.tsx";
import { CheckControl } from "../ui/CheckControl.tsx";
import { NOTICE, PAGE_GUTTER, PAGE_HEADING, PANEL, NAV_LINK } from "../ui/classes.ts";
import { Disclosure, DisclosurePanel, DisclosureTrigger } from "../ui/Disclosure.tsx";
import { FeatureCard } from "../ui/FeatureCard.tsx";
import { FilterField, TextField } from "../ui/FilterField.tsx";
import { NumberField } from "../ui/NumberField.tsx";
import { artFile, GameSymbol, usePixelRatio } from "../ui/gameUi.tsx";
import { FilterRow, LegendIcon } from "../ui/FilterRow.tsx";
import { ListAction, listRow } from "../ui/ListRow.tsx";
import { LevelBadgeSample } from "../ui/MapKey.tsx";
import { menuItem } from "../ui/menu-classes.ts";
import { SelectField } from "../ui/SelectField.tsx";
import { UI_SYMBOL_NAMES } from "../ui/ui-element-names.ts";
import { ViewHeader } from "../ui/ViewHeader.tsx";
import { RegionName } from "../ui/RegionName.tsx";
import { SearchField, SearchListSample } from "../ui/SearchBox.tsx";
import { MapTab } from "../ui/MapTab.tsx";
import { WorldViewLink } from "../ui/WorldViewLink.tsx";

const ignore = (): void => {};
const SAMPLE_GROUP = "flex flex-wrap items-start gap-4";
const BROWSE_ROW = listRow({ kind: "browse" });
// Focus held still for the picture: a descendant variant's selector outranks the generated
// outline-none (docs/ui.md section 10).
const SEARCH_SAMPLE = "[&>*]:w-82.25";
const HELD_SEARCH_FOCUS = "[&_.w3-sel-map]:after:visible [&_input]:w3-focus-held";

// Frame boxes are whole px: Chromium paints a fractional box on whole CSS px, which would move a
// frame's far edges by a fraction the fidelity check cannot place (docs/ui.md section 11.6).
const FRAMES = [
  { name: "frameMap", className: `${PANEL} h-14.5 w-70.75` },
  { name: "frameInput", className: "w3-frame-input h-12.5 w-75" },
  { name: "frameInputArea", className: "w3-frame-input-area h-12.25 w-85.25" },
  { name: "frameDialog", className: "w3-frame-dialog h-63.25 w-128.5" },
  { name: "frameKey", className: "w3-key relative h-8 w-9.5" },
  { name: "frameCheckRow", className: "w3-sel-check h-10.5 w-190", selected: true },
  { name: "frameSelectMap", className: "w3-sel-map h-9 w-87", selected: true },
  { name: "frameHeader", className: "w3-frame-header h-14.5 w-141.5" },
  { name: "frameHeaderDown", className: "w3-frame-header-down h-14.5 w-141.5" },
  { name: "frameHeaderFocus", className: "w3-sel-header h-16.5 w-143.25", selected: true },
  { name: "frameSelectJournal", className: "w3-sel-journal h-22.25 w-141.25", selected: true },
  { name: "frameSelectObjective", className: "w3-sel-objective h-10.75 w-131.5", selected: true },
  { name: "frameSelectTracker", className: "w3-sel-tracker h-8.5 w-166.5", selected: true },
] as const;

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

export function Design(): ReactNode {
  const { t } = useTranslation();
  const label = t("design.sampleLabel");
  const sample = t("design.sample");
  return (
    <div className={`${PAGE_GUTTER} flex flex-col gap-6`}>
      <div>
        <ButtonPrimitive render={<Link to="/" />} className={NAV_LINK}>
          {t("nav.home")}
        </ButtonPrimitive>
        <h2 className={PAGE_HEADING}>{t("design.title")}</h2>
      </div>

      <section className={SAMPLE_GROUP}>
        <Box name="shell/tab/selected" inert>
          <MapTab />
        </Box>
        <Box name="shell/notice/rest">
          <p className={NOTICE}>{t("about.notice")}</p>
        </Box>
        <Box name="shell/region-name/rest">
          <RegionName name={sample} />
        </Box>
        <Box name="shell/world-link/rest">
          <WorldViewLink />
        </Box>
      </section>

      <section className={SAMPLE_GROUP}>
        <Box name="button/text/rest">
          <Button>{t("nav.home")}</Button>
        </Box>
        <Box name="button/text/hover">
          <Button className="text-w3-bright">{t("nav.home")}</Button>
        </Box>
        <Box name="button/text/pressed" pulse="first">
          <Button aria-pressed="true">{t("nav.home")}</Button>
        </Box>
        <Box name="button/text/disabled">
          <Button disabled>{t("nav.home")}</Button>
        </Box>
        <Box name="button/text/focus" pulse="first" className="[&_button]:w3-focus-held">
          <Button data-selected>{t("nav.home")}</Button>
        </Box>
      </section>

      <CheckBoxes />
      <FieldBoxes />
      <MenuBoxes />
      <LegendBoxes />
      <QuestBoxes />

      <section className={SAMPLE_GROUP}>
        <Box name="card/feature/rest">
          <FeatureCard title={label} onGoInside={ignore} onClose={ignore} />
        </Box>
        <Box name="view/header/rest" className={`${PANEL} grid w-80 gap-w3-block p-w3-inset`}>
          <ViewHeader
            headingId="design-view-heading"
            heading={label}
            status={t("items.noneHere")}
            copy={{ name: t("share.item"), onCopy: ignore }}
            close={{
              label: t("items.closeLabel", { heading: label }),
              onClose: ignore,
            }}
          />
          <ActionRow placement="view">
            <Button onClick={ignore}>{t("items.fit")}</Button>
          </ActionRow>
        </Box>
        <Box name="disclosure/action/open" className="w-80">
          <Disclosure defaultOpen>
            <DisclosureTrigger>{t("mapKey.heading")}</DisclosureTrigger>
            <DisclosurePanel className="pt-w3-heading text-w3-body w3-type-counter">
              {t("mapKey.group")}
            </DisclosurePanel>
          </Disclosure>
        </Box>
        <Box name="list/rows/rest" inert className={`${PANEL} w-80`}>
          <ul>
            <li>
              <ButtonPrimitive className={BROWSE_ROW}>{label}</ButtonPrimitive>
            </li>
            <li>
              <ButtonPrimitive className={BROWSE_ROW}>{label}</ButtonPrimitive>
            </li>
            <li className="odd:bg-w3-list-band">
              <ListAction onClick={ignore}>{label}</ListAction>
            </li>
            <li className="odd:bg-w3-list-band">
              <ListAction layout="stacked" onClick={ignore}>
                <span className="w3-type-row text-w3-text">{label}</span>
                <span className="text-w3-sub w3-type-counter">{t("items.noneHere")}</span>
              </ListAction>
            </li>
          </ul>
        </Box>
      </section>

      <section className={SAMPLE_GROUP}>
        <Box name="search/field/rest" inert className={SEARCH_SAMPLE}>
          <SearchField value={label} readOnly />
        </Box>
        <Box
          name="search/field/focus"
          pulse="first"
          inert
          className={`${SEARCH_SAMPLE} ${HELD_SEARCH_FOCUS}`}
        >
          <SearchField value={label} readOnly />
        </Box>
        <Box name="search/field/placeholder" inert className={SEARCH_SAMPLE}>
          <SearchField value="" readOnly />
        </Box>
        <Box name="search/list/active" pulse="first" inert className={SEARCH_SAMPLE}>
          <SearchListSample text={label} />
        </Box>
      </section>

      <section className={SAMPLE_GROUP}>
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

      <section className={SAMPLE_GROUP}>
        <Box name="keys/hint/rest">
          <KeyHint hotkey={shortcuts[0].hotkey} label={shortcuts[0].label(t)} />
        </Box>
      </section>

      <section className={SAMPLE_GROUP}>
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

      <section className={SAMPLE_GROUP}>
        {UI_SYMBOL_NAMES.map((name) => (
          <Box key={name} name={`symbols/${name}/rest`}>
            <GameSymbol name={name} />
          </Box>
        ))}
      </section>

      <WorldBoxes />

      <PinBoxes />

      <section className="flex flex-col gap-2">
        {TYPE_ROLES.map((role) => (
          <p key={role} className={role}>
            {sample}
          </p>
        ))}
      </section>

      <section className="grid gap-6 md:grid-cols-2">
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

const HELD_ROW_FOCUS = "[&_button]:after:visible [&_button]:w3-focus-held";

function LegendBoxes(): ReactNode {
  const { t } = useTranslation();
  const roadSign = successOf(useDataAtom(pinSymbolsAtom))?.symbols.find(
    (symbol) => symbol.id === "RoadSign",
  );
  const icon = roadSign === undefined ? null : <LegendIcon symbol={roadSign} />;
  const general = t("filters.category.general");
  return (
    <section className={SAMPLE_GROUP}>
      <Box name="legend/row/shown" className="w-48">
        <FilterRow name={general} number={12} shown icon={icon} onToggle={ignore} />
      </Box>
      <Box name="legend/row/hidden" className="w-48">
        <FilterRow name={general} number={12} shown={false} icon={icon} onToggle={ignore} />
      </Box>
      <Box name="legend/row/focus" pulse="first" className={`w-48 ${HELD_ROW_FOCUS}`}>
        <FilterRow name={general} number={12} shown icon={icon} onToggle={ignore} />
      </Box>
      {QuestType.literals.map((type) => (
        <Box key={type} name={`legend/quest-type/${type}`} className="w-48">
          <QuestTypeRow type={type} shown onToggle={ignore} />
        </Box>
      ))}
    </section>
  );
}

function QuestBoxes(): ReactNode {
  const { t } = useTranslation();
  const title = t("quests.samples.title");
  const text = t("quests.samples.objective");
  const header = { type: "main", onToggle: ignore } as const;
  const quest = { type: "main", crest: "crestAny", title } as const;
  return (
    <section className={SAMPLE_GROUP}>
      <Box name="quests/header/rest" inert>
        <QuestGroupHeader {...header} open={false} />
      </Box>
      <Box name="quests/header/over" inert className="[&_[data-part=band]]:bg-w3-row-hover">
        <QuestGroupHeader {...header} open={false} />
      </Box>
      <Box name="quests/header/open" inert>
        <QuestGroupHeader {...header} open />
      </Box>
      <Box name="quests/header/focus" inert pulse="first" className={HELD_ROW_FOCUS}>
        <QuestGroupHeader {...header} open />
      </Box>
      <Box name="quests/row/rest" inert>
        <QuestRow {...quest} expansion="base" onSelect={ignore} />
      </Box>
      <Box name="quests/row/focus" inert pulse="first" className={HELD_ROW_FOCUS}>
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
        className={`${HELD_ROW_FOCUS} [&_button]:text-w3-title`}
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
      <Box name="quests/tracker/highlighted" inert pulse="first">
        <ol>
          <TrackerRow text={text} highlighted onFocusObjective={ignore} />
        </ol>
      </Box>
    </section>
  );
}

function PinImage(props: { readonly picture: PinPicture; readonly className?: string }): ReactNode {
  const ratio = usePixelRatio();
  const { picture } = props;
  return (
    <img
      alt=""
      src={`${import.meta.env.BASE_URL}${artFile(picture.files, ratio)}`}
      width={picture.width}
      height={picture.height}
      className={`block max-w-none ${props.className ?? ""}`}
    />
  );
}

// Both pictures share JPEXS's box with the anchor at one place, so they lie over each other
// (docs/ui.md section 7.1).
function SelectedPin(props: {
  readonly picture: PinPicture;
  readonly glow: PinPicture | undefined;
}): ReactNode {
  return (
    <div className="relative">
      {props.glow === undefined ? null : (
        <PinImage picture={props.glow} className="absolute top-0 left-0" />
      )}
      <PinImage picture={props.picture} className="relative" />
    </div>
  );
}

function SymbolBoxes(props: {
  readonly symbol: PinArt;
  readonly glow: PinPicture | undefined;
}): ReactNode {
  const { symbol, glow } = props;
  return (
    <>
      <Box name={`pins/${symbol.id}/map`}>
        <PinImage picture={symbol.map} />
      </Box>
      <Box name={`pins/${symbol.id}/legend`}>
        <PinImage picture={symbol.legend} />
      </Box>
      <Box name={`pins/${symbol.id}/selected`}>
        <SelectedPin picture={symbol.map} glow={glow} />
      </Box>
    </>
  );
}

// docs/ui.md section 12: the count box is placed as on the map, at ratio 1.
function CountedPin(props: { readonly symbol: PinArt; readonly count: string }): ReactNode {
  const { map, viewBox } = props.symbol;
  const above = countBoxAbove(viewBox[1], 1);
  return (
    <div className="relative">
      <PinImage picture={map} />
      <span
        className="absolute flex h-6 -translate-y-1/2 items-center border border-w3-frame bg-w3-row px-1 text-w3-title tabular-nums w3-type-counter"
        style={{
          left: Math.round(map.anchor[0]) + COUNT_BOX_OFFSET,
          top: Math.round(map.anchor[1]) - above,
        }}
      >
        {props.count}
      </span>
    </div>
  );
}

// Each world view hub's icon at rest, one stage px per CSS px; the page draws hover with CSS.
function WorldBoxes(): ReactNode {
  const ratio = usePixelRatio();
  const hubs = successOf(useDataAtom(worldViewAtom))?.hubs ?? [];
  return (
    <section className={SAMPLE_GROUP}>
      {hubs.map(({ hub, rest }) => (
        <Box key={hub} name={`world/${hub}/rest`}>
          <img
            alt=""
            aria-hidden="true"
            src={`${import.meta.env.BASE_URL}${artFile(rest.files, ratio)}`}
            width={rest.box[2]}
            height={rest.box[3]}
            className="block max-w-none will-change-transform"
          />
        </Box>
      ))}
    </section>
  );
}

// The map draws the badge, the count box and the label on its canvas; these are CSS samples of them.
function PinBoxes(): ReactNode {
  const { t, i18n } = useTranslation();
  const symbols = successOf(useDataAtom(pinSymbolsAtom))?.symbols ?? [];
  const glow = successOf(useDataAtom(uiElementsAtom))?.glow;
  const [first] = symbols;
  return (
    <section className={SAMPLE_GROUP}>
      {symbols.map((symbol) => (
        <SymbolBoxes key={symbol.id} symbol={symbol} glow={glow} />
      ))}
      <Box name="pins/badge/rest">
        <span className="grid size-7.5 place-items-center rounded-full border border-w3-frame bg-w3-row text-w3-title tabular-nums w3-type-counter">
          {formatNumber(12, i18n.language)}
        </span>
      </Box>
      <Box name="pins/cluster-one-type/rest">
        {first === undefined ? null : (
          <CountedPin symbol={first} count={formatNumber(3, i18n.language)} />
        )}
      </Box>
      <Box name="pins/level-below/rest">
        <LevelBadgeSample direction="down" number={formatNumber(1, i18n.language)} />
      </Box>
      <Box name="pins/level-above/rest">
        <LevelBadgeSample direction="up" number={formatNumber(3, i18n.language)} />
      </Box>
      <Box name="pins/label/rest">
        {first === undefined ? null : (
          <span className="block w3-pin-label">{t("design.sampleLabel")}</span>
        )}
      </Box>
    </section>
  );
}

function CheckBoxes(): ReactNode {
  const { t } = useTranslation();
  const label = t("design.sampleLabel");
  const variants = [
    "tool",
    "legend",
    "layer",
    "dialog",
    "action",
    "action-compact",
    "dense",
  ] as const;
  return (
    <section className={SAMPLE_GROUP}>
      {variants.map((variant) => (
        <div key={variant}>
          {["off", "on"].map((state) => (
            <Box key={state} name={`check/${variant}/${state}`} inert>
              <CheckControl
                variant={variant === "action-compact" ? "action" : variant}
                size={variant === "action-compact" ? "compact" : "default"}
                label={label}
                text={variant === "dense" ? undefined : label}
                checked={state === "on"}
                onChange={ignore}
              />
            </Box>
          ))}
        </div>
      ))}
    </section>
  );
}

function FieldBoxes(): ReactNode {
  const { t } = useTranslation();
  const [query, setQuery] = useState("");
  const [level, setLevel] = useState<number | null>(12);
  const [save, setSave] = useState("latest");
  const options = [
    { value: "latest", label: t("save.latest") },
    { value: "manual", label: t("save.manualOnly") },
  ];
  return (
    <section className={SAMPLE_GROUP}>
      <Box name="field/filter/rest" className="w-64">
        <FilterField
          label={t("items.browse.filter")}
          placeholder={t("items.browse.filterPlaceholder")}
          value={query}
          onValueChange={setQuery}
        />
      </Box>
      <Box name="field/text/rest" className="w-64">
        <TextField aria-label={t("region.currentMap")} value={t("design.sampleLabel")} readOnly />
      </Box>
      <Box name="field/number/rest" className="w-40">
        <NumberField
          label={t("items.browse.levelFrom")}
          placeholder={t("items.browse.levelFrom")}
          min={LEVEL_MIN}
          max={LEVEL_MAX}
          value={level}
          onValueChange={setLevel}
        />
      </Box>
      {(["default", "chip"] as const).map((size) => (
        <Box key={size} name={`select/${size}/rest`} className="w-64">
          <SelectField
            label={size === "chip" ? t("save.pickerCompact") : t("save.picker")}
            size={size}
            options={options}
            value={save}
            onValueChange={setSave}
          >
            <SelectValue />
          </SelectField>
        </Box>
      ))}
    </section>
  );
}

function MenuBoxes(): ReactNode {
  const { t } = useTranslation();
  const samples = [
    { kind: "locale", size: "row", label: t("language.heading") },
    { kind: "command", size: "control", label: t("filters.showAll") },
    { kind: "option", size: "touch", label: t("save.manualOnly") },
    { kind: "place", size: "region", label: t("design.sampleLabel") },
  ] as const;
  return (
    <section className={SAMPLE_GROUP}>
      {samples.map(({ kind, size, label }) => (
        <Box key={size} name={`menu/${size}/rest`} className="w-56" inert>
          <div className={menuItem({ kind, size })}>{label}</div>
        </Box>
      ))}
    </section>
  );
}

function FamilySample(props: {
  readonly label: string;
  readonly className: string;
  readonly sample: string;
}): ReactNode {
  return (
    <div className={`flex flex-col gap-2 ${props.className}`}>
      <p className="text-w3-muted w3-type-header">{props.label}</p>
      <p className="w3-type-title">{props.sample}</p>
      <p className="w3-type-body">{props.sample}</p>
      <p className="w3-type-row">{props.sample}</p>
    </div>
  );
}

// Samples are hidden from agents, so the agent snapshot lists no fake controls; inert also keeps
// a box out of the accessibility tree and the tab order.
function Box(props: {
  readonly name: string;
  readonly pulse?: "first" | undefined;
  readonly className?: string;
  readonly inert?: boolean;
  readonly children: ReactNode;
}): ReactNode {
  return (
    <div
      data-fidelity={props.name}
      data-pulse-frame={props.pulse}
      data-agent-hidden
      inert={props.inert}
      className={`max-w-full overflow-x-auto p-3 ${props.className ?? ""}`}
    >
      {props.children}
    </div>
  );
}
