import { useAtom, useAtomSet, useAtomValue } from "@effect/atom-react";
import { Option } from "effect";
import { Atom } from "effect/reactivity";
import type { ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { Button } from "../components/ui/button.tsx";
import { MAX_PLAYER_LEVEL } from "../data/gear.ts";
import { namedItemText } from "../data/names.ts";
import type { EquipmentSlot, ItemId, StringId } from "../data/schema.ts";
import { formatNumber } from "../i18n/numbers.ts";
import { saveLabelKey } from "../saves/save-store.ts";
import { shownSaveAtom } from "../saves/save-view.ts";
import { BrowseChoice } from "../ui/BrowseChoice.tsx";
import { NumberField } from "../ui/NumberField.tsx";
import { COUNT_LINE, GROUP_BAND, PANEL_TOOLS, SUB_TEXT } from "../ui/classes.ts";
import {
  GEAR_PER_SLOT,
  gearGroups,
  gearWindow,
  type GearRarity,
  type GearRow,
  type GearSlot,
} from "./gear-for-level.ts";
import type { RowWords } from "./row-label.ts";

interface Level {
  readonly save: string | undefined;
  readonly value: number | null;
  readonly typed: boolean;
}

const playerLevel = (value: number | null) =>
  value === null ? null : Math.max(1, Math.min(MAX_PLAYER_LEVEL, Math.round(value)));

const levelAtom = Atom.writable<Level, number | null>(
  (get) => {
    const source = get(shownSaveAtom);
    const save = source && saveLabelKey(source.label);
    const previous = Option.getOrUndefined(get.self<Level>());
    if (previous?.typed && (save === undefined || previous.save === save)) return previous;
    return { save, value: playerLevel(source?.snapshot?.player.level ?? null), typed: false };
  },
  (ctx, value) => {
    const source = ctx.get(shownSaveAtom);
    ctx.setSelf({
      save: source && saveLabelKey(source.label),
      value: playerLevel(value),
      typed: true,
    });
  },
).pipe(Atom.keepAlive);
const rarityAtom = Atom.make<GearRarity>("relic").pipe(Atom.keepAlive);
const expandedAtom = Atom.make<ReadonlySet<string>>(new Set<string>()).pipe(Atom.keepAlive);

const slots: Record<GearSlot, EquipmentSlot> = {
  steelsword: "steelSword",
  silversword: "silverSword",
  crossbow: "rangedWeapon",
  armor: "armor",
  gloves: "gloves",
  pants: "pants",
  boots: "boots",
};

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
  readonly words: RowWords;
  readonly hidden: ReadonlySet<StringId>;
  readonly nameOf: (id: ItemId) => StringId | undefined;
  readonly renderRow: (
    row: GearRow,
    name: string,
    stat: string,
    note: string | undefined,
  ) => ReactNode;
  readonly renderMap: (names: ReadonlyArray<StringId>) => ReactNode;
}): ReactNode {
  const { t, i18n } = useTranslation();
  const { file, strings } = props.words;
  const { value: level } = useAtomValue(levelAtom);
  const rarity = useAtomValue(rarityAtom);
  const [expanded, setExpanded] = useAtom(expandedAtom);
  const source = useAtomValue(shownSaveAtom);
  const format = (n: number) => formatNumber(n, i18n.language);
  const name = (id: StringId) => namedItemText(strings, id) ?? "";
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
          const worn = source?.snapshot?.inventory?.equipped.find(
            (entry) => entry.slot === slots[group.slot],
          );
          const id = worn && props.nameOf(worn.item);
          const gear =
            id &&
            file.items.find((item) => item.nameStringId === id && item.category === group.slot)
              ?.gear;
          const fixed =
            gear && !gear.autogen && !gear.variants?.some((v) => v.autogen)
              ? gear.fixed
              : undefined;
          const equipped =
            id && fixed && fixed.min === fixed.max
              ? { name: name(id), value: fixed.min }
              : undefined;
          return { key, heading, shown, left: rows.length - shown.length, equipped };
        });
  const ids = groups.flatMap((group) => group.shown.map((row) => row.item.nameStringId));
  const statText = ({ stat, item }: GearRow) => {
    if (!stat) return "";
    const value =
      stat.min === stat.max
        ? format(stat.min)
        : t("items.gear.range", { min: format(stat.min), max: format(stat.max) });
    if (item.gear?.stat === "attack_power") return t("items.gear.power", { value });
    return item.gear?.stat === "armor"
      ? t("items.gear.armor", { value })
      : t("items.gear.damage", { value });
  };
  return (
    <>
      <div className={PANEL_TOOLS}>
        <p className={COUNT_LINE} aria-live="polite">
          {bounds ? t("items.gear.window", bounds) : t("items.gear.prompt")}
        </p>
        {ids.length ? props.renderMap(ids) : null}
      </div>
      {groups.map(({ key, heading, shown, left, equipped }) => (
        <div key={key} className="grid min-w-0 gap-w3-heading">
          <h3 className={`${GROUP_BAND} ps-2 text-w3-header-open`}>{heading}</h3>
          {shown.length === 0 && bounds ? (
            <p className={SUB_TEXT}>{t("items.gear.none", bounds)}</p>
          ) : (
            <ul className="grid gap-0.5">
              {shown.map((row) => (
                <li key={row.item.nameStringId} className="contents">
                  {props.renderRow(
                    row,
                    name(row.item.nameStringId),
                    statText(row),
                    equipped && row.stat && row.stat.max <= equipped.value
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
