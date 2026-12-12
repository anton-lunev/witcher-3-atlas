import type { ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { lootIndex } from "../data/loot-contents.ts";
import type { ItemId, LootFile, LootTableId, StringsFile } from "../data/schema.ts";
import { useRange } from "../ui/LootEntries.tsx";
import { MonsterLoot } from "./MonsterLoot.tsx";
import { dropsOf } from "./model.ts";
import { useNamedItems } from "./useNamedItems.ts";

// What a kill can leave, grouped as a container's contents are (docs/ui.md sections 6.8, 6.28).
export function MonsterDrops(props: {
  readonly Heading: "h4" | "h5";
  readonly drops: ReadonlyArray<LootTableId>;
  readonly uncertain: ReadonlyArray<LootTableId> | undefined;
  readonly carries?: ReadonlyArray<ItemId> | undefined;
  readonly name: string;
  readonly loot: LootFile | undefined;
  readonly strings: StringsFile | undefined;
}): ReactNode {
  const { t } = useTranslation();
  const range = useRange();
  const { items, tables } = lootIndex(props.loot);
  const carries = props.carries ?? [];
  const { guaranteed, possible, pools } = dropsOf(props.drops, tables, props.uncertain);
  const groups = [
    { key: "always", heading: t("catalog.always"), entries: guaranteed },
    ...pools.map(({ id, rolls, entries }) => ({
      key: id,
      heading: t("catalog.rolls", { number: range(rolls) }),
      entries,
    })),
    { key: "may", heading: t("monster.mayDrop"), entries: possible },
  ];
  const catalog = useNamedItems(
    [...carries, ...groups.flatMap(({ entries }) => entries.map(({ item }) => item))],
    items,
    props.strings,
  );
  if (props.loot === undefined) return null;
  return (
    <MonsterLoot
      Heading={props.Heading}
      name={props.name}
      loot={props.loot}
      catalog={catalog}
      carries={carries}
      groups={groups}
    />
  );
}
