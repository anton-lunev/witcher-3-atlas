import { useAtom, useAtomSet, useAtomValue } from "@effect/atom-react";
import { Atom } from "effect/reactivity";
import { type ReactNode, useId } from "react";
import { useTranslation } from "react-i18next";
import { Button } from "../components/ui/button.tsx";
import {
  isSword,
  MAX_PLAYER_LEVEL,
  shownMain,
  shownMainValue,
  type StatRange,
  weaponHit,
} from "../data/gear.ts";
import { namedItemText } from "../data/names.ts";
import type { ItemId, LootItem, StringId } from "../data/schema.ts";
import { formatNumber } from "../i18n/numbers.ts";
import { ItemIcon, ItemPopover, ItemTip, MissingItem, QUALITY } from "../ui/ItemList.tsx";
import { equippedGearAtom, levelAtom, statRange } from "./equipped-gear.ts";
import { BrowseChoice } from "../ui/BrowseChoice.tsx";
import { NumberField } from "../ui/NumberField.tsx";
import { COUNT_LINE, GROUP_BAND, PANEL_TOOLS, SUB_TEXT } from "../ui/classes.ts";
import {
  GEAR_PER_SLOT,
  gearGroups,
  gearWindow,
  type GearRarity,
  type GearRow,
  statDifference,
} from "./gear-for-level.ts";
import { browseCategory } from "./browse.ts";
import { categoryName } from "./category-name.ts";
import type { RowWords } from "./row-label.ts";
import { useWhereElse } from "./WhereElse.tsx";

const rarityAtom = Atom.make<GearRarity>("relic").pipe(Atom.keepAlive);
const expandedAtom = Atom.make<ReadonlySet<string>>(new Set<string>()).pipe(Atom.keepAlive);

export function GearTools(): ReactNode {
  const { t } = useTranslation();
  const [{ value: level }, setLevel] = useAtom(levelAtom);
  const [rarity, setRarity] = useAtom(rarityAtom);
  const setExpanded = useAtomSet(expandedAtom);
  return (
    <div className="grid grid-cols-[1fr_2fr] gap-w3-tools">
      <NumberField
        label={t("items.gear.level")}
        placeholder={t("items.gear.level")}
        value={level}
        min={1}
        max={MAX_PLAYER_LEVEL}
        className="min-w-0"
        onValueChange={(value) => {
          setLevel(value);
          setExpanded(new Set<string>());
        }}
      />
      <BrowseChoice
        label={t("items.gear.rarity")}
        value={rarity}
        options={[
          { value: "relic", label: t("items.gear.relic") },
          { value: "magic", label: t("items.gear.magic") },
        ]}
        onChange={(value) => {
          setRarity(value === "magic" ? "magic" : "relic");
          setExpanded(new Set<string>());
        }}
      />
    </div>
  );
}

export function GearForLevel(props: {
  readonly chosen: StringId | undefined;
  readonly equippedSelected: boolean;
  readonly onChoose: (name: StringId, equipped?: boolean) => void;
  readonly onMissing: (() => void) | undefined;
  readonly words: RowWords;
  readonly hidden: ReadonlySet<StringId>;
  readonly itemOf: (
    id: ItemId,
  ) => Pick<LootItem, "id" | "category" | "nameStringId" | "icon" | "quality"> | undefined;
  readonly renderRow: (
    row: GearRow,
    name: string,
    stat: string,
    difference: StatRange | undefined,
    note: string | undefined,
  ) => ReactNode;
  readonly renderMap: (names: ReadonlyArray<StringId>) => ReactNode;
}): ReactNode {
  const { t, i18n } = useTranslation();
  const { file, strings } = props.words;
  const { value: level } = useAtomValue(levelAtom);
  const rarity = useAtomValue(rarityAtom);
  const [expanded, setExpanded] = useAtom(expandedAtom);
  const worn = useAtomValue(equippedGearAtom);
  const equippedId = useId();
  const format = (n: number) => formatNumber(n, i18n.language);
  const name = (id: StringId) => namedItemText(strings, id) ?? "";
  const gear = new Map(
    [...worn].flatMap(([category, piece]) => {
      const definition = props.itemOf(piece.item);
      const nameStringId = definition?.nameStringId;
      if (!nameStringId) return [];
      const item = {
        ...definition,
        nameStringId,
        quality: piece.copy.quality ?? definition.quality,
      };
      return [
        [
          category,
          {
            id: item.nameStringId,
            item,
            label: t("items.gear.worn", {
              name: name(item.nameStringId),
              slot: categoryName(browseCategory(category), t),
            }),
            name: name(item.nameStringId),
            main: piece.main,
            value: statRange(piece.main),
            tip: <ItemTip id={piece.item} item={item} strings={strings} saved={piece} />,
          },
        ] as const,
      ];
    }),
  );
  const selected = props.equippedSelected ? props.chosen : undefined;
  const where = useWhereElse(selected, selected ? name(selected) : "", props.words);
  const window = level === null ? undefined : gearWindow(level);
  const bounds = window && { from: format(window.min), to: format(window.max) };
  const labels = {
    steelsword: t("items.gear.slots.steelsword"),
    silversword: t("items.gear.slots.silversword"),
    crossbow: t("items.gear.slots.crossbow"),
    armor: t("items.gear.slots.armor"),
    gloves: t("items.gear.slots.gloves"),
    pants: t("items.gear.slots.pants"),
    boots: t("items.gear.slots.boots"),
  };
  const groups =
    level === null
      ? []
      : gearGroups(file.items, level, rarity, name, i18n.language).map((group) => {
          const key = `${group.slot}-${group.class ?? ""}`;
          const rows = group.rows.filter(
            (row) => !props.hidden.has(row.item.nameStringId) && name(row.item.nameStringId) !== "",
          );
          const shown = expanded.has(key) ? rows : rows.slice(0, GEAR_PER_SLOT);
          const slot = labels[group.slot];
          const heading =
            group.class === "light"
              ? t("items.gear.light", { slot })
              : group.class === "medium"
                ? t("items.gear.medium", { slot })
                : group.class === "heavy"
                  ? t("items.gear.heavy", { slot })
                  : slot;
          return {
            key,
            heading,
            shown,
            left: rows.length - shown.length,
            equipped: gear.get(group.slot),
          };
        });
  const ids = groups.flatMap((group) => group.shown.map((row) => row.item.nameStringId));
  const missing =
    props.chosen !== undefined &&
    (props.equippedSelected
      ? ![...gear.values()].some((piece) => piece.id === props.chosen)
      : !ids.includes(props.chosen));
  const statText = (stat: StatRange | undefined, category: string | undefined) => {
    if (!stat) return "";
    const range = ({ min, max }: StatRange) =>
      min === max ? format(min) : t("items.gear.range", { min: format(min), max: format(max) });
    const shown = shownMain(category, stat);
    const value = !isSword(category)
      ? range(shown)
      : shown.min === shown.max
        ? range(weaponHit(shown.min))
        : t("catalog.valueSpan", { min: format(shown.min), max: format(shown.max) });
    if (category === "crossbow") return t("items.gear.power", { value });
    return category !== "steelsword" && category !== "silversword"
      ? t("items.gear.armor", { value })
      : t("items.gear.damage", { value });
  };
  return (
    <>
      {missing && props.onMissing ? <MissingItem clear={props.onMissing} /> : null}
      <div className={PANEL_TOOLS}>
        <p className={COUNT_LINE} aria-live="polite">
          {bounds ? t("items.gear.window", bounds) : t("items.gear.prompt")}
        </p>
        {ids.length ? props.renderMap(ids) : null}
      </div>
      {gear.size ? (
        <div className="grid gap-w3-heading">
          <p className={COUNT_LINE}>{t("items.gear.compared")}</p>
          <ul className="grid gap-0.5">
            {[...gear].map(([category, piece]) => (
              <li key={category} className="min-w-0">
                <ItemPopover
                  label={t("items.dialog", { name: piece.label })}
                  selection={{
                    label: piece.label,
                    description:
                      [
                        piece.main && `${equippedId}-${category}`,
                        selected === piece.id && where?.id,
                      ]
                        .filter(Boolean)
                        .join(" ") || undefined,
                    current: selected === piece.id,
                    choose: () => props.onChoose(piece.id, true),
                  }}
                  name={piece.name}
                  nameStringId={piece.id}
                  tip={piece.tip}
                >
                  <ItemIcon icon={piece.item.icon} />
                  <span className={QUALITY.get(piece.item.quality ?? 1)}>{piece.name}</span>
                  <span id={`${equippedId}-${category}`} className={`ms-auto text-end ${SUB_TEXT}`}>
                    {statText(piece.main, category)}
                  </span>
                </ItemPopover>
                {selected === piece.id ? where?.line : null}
              </li>
            ))}
          </ul>
        </div>
      ) : null}
      {groups.map(({ key, heading, shown, left, equipped }) => (
        <div key={key} className="grid min-w-0 gap-w3-heading">
          <h3 className={`${GROUP_BAND} ps-2 text-w3-header-open`}>{heading}</h3>
          {shown.length === 0 && bounds ? (
            <p className={SUB_TEXT}>{t("items.gear.none", bounds)}</p>
          ) : (
            <ul className="grid gap-0.5">
              {shown.map((row) => (
                <li key={row.item.nameStringId} className="min-w-0 odd:bg-w3-list-band">
                  {props.renderRow(
                    row,
                    name(row.item.nameStringId),
                    statText(row.stat, row.item.category),
                    statDifference(row, equipped?.value),
                    equipped?.value !== undefined &&
                      row.stat &&
                      shownMainValue(row.item.category, row.key) <=
                        shownMainValue(row.item.category, equipped.value.min)
                      ? t("items.gear.equipped", { item: equipped.name })
                      : undefined,
                  )}
                </li>
              ))}
            </ul>
          )}
          {left > 0 ? (
            <Button
              className="justify-self-start"
              onClick={() => setExpanded(new Set(expanded).add(key))}
            >
              {t("items.gear.more", { formatted: format(left), slot: heading })}
            </Button>
          ) : null}
        </div>
      ))}
    </>
  );
}
