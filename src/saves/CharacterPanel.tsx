import { useAtomValue } from "@effect/atom-react";
import { Collapsible, CollapsiblePanel, CollapsibleTrigger } from "@ui-sdk/react/collapsible";
import { AsyncResult } from "effect/reactivity";
import { type ReactNode, use, useState } from "react";
import { useTranslation } from "react-i18next";
import {
  catalogStringsAtom,
  activeLocaleAtom,
  isSettledFailure,
  itemCatalogAtom,
  successOf,
  useOptionalDataAtom,
} from "../data/atlas-data.ts";
import type { ItemCatalogFile, ItemId, SaveInventory, StringsFile } from "../data/schema.ts";
import { formatNumber } from "../i18n/numbers.ts";
import { categoryName } from "../items/category-name.ts";
import { OpenItem } from "../items/open-item.ts";
import { CutLine } from "../ui/CutLine.tsx";
import { ExpanderArrow } from "../ui/ExpanderArrow.tsx";
import {
  ItemIcon,
  ItemLine,
  ItemTipsProvider,
  LINE_TEXT,
  lineContexts,
  type TipCatalog,
  type TipItem,
} from "../ui/ItemList.tsx";
import { type CharacterGroup, type CharacterRow, characterGroups, rowName } from "./character.ts";
import { GEAR_SLOTS, HORSE_SLOTS, type ShownSlot, slotItems } from "./owned.ts";
import { shownSaveAtom } from "./save-view.ts";
import { slotName } from "./slot-name.ts";

const NO_ITEMS: ReadonlyMap<ItemId, TipItem> = new Map();
type Quests = Pick<ItemCatalogFile, "quests"> | undefined;
const HEADING = "text-w3-title w3-type-counter";
const SUB = "text-w3-sub";
const TRIGGER =
  "w3-sel-map flex min-h-10 w-full cursor-pointer items-center gap-2 pe-1 py-0.5 text-start transition-colors ease-out hover:bg-w3-row-hover pointer-coarse:min-h-11";

// The Character disclosure of Progress settings (docs/ui.md 6.26): the chosen save's equipped gear
// in its slots, then the inventory and the stash by category. The item catalogue loads on opening.
// `onLeave` closes the dialog as an item view takes over the map.
export function CharacterPanel(props: { readonly onLeave: () => void }): ReactNode {
  const { t } = useTranslation();
  const inventory = useAtomValue(shownSaveAtom)?.snapshot?.inventory;
  const [open, setOpen] = useState(false);
  const openItem = use(OpenItem);
  if (inventory === undefined) return null;
  return (
    <Collapsible open={open} onOpenChange={setOpen} className="w3-frame-input-area grid gap-2 p-1">
      <CollapsibleTrigger className={`${TRIGGER} ps-1 text-w3-text w3-type-row`}>
        {t("save.character")}
        <ExpanderArrow />
      </CollapsibleTrigger>
      <CollapsiblePanel className="grid gap-3 px-1 pb-1">
        {open ? (
          <OpenItem
            value={
              openItem === undefined
                ? undefined
                : (name) => {
                    props.onLeave();
                    openItem(name);
                  }
            }
          >
            <Contents inventory={inventory} />
          </OpenItem>
        ) : null}
      </CollapsiblePanel>
    </Collapsible>
  );
}

function Contents(props: { readonly inventory: SaveInventory }): ReactNode {
  const { t, i18n } = useTranslation();
  const catalogResult = useOptionalDataAtom(true, itemCatalogAtom);
  const stringsResult = useOptionalDataAtom(
    true,
    catalogStringsAtom(useAtomValue(activeLocaleAtom)),
  );
  const strings = successOf(stringsResult);
  if (isSettledFailure(catalogResult) || isSettledFailure(stringsResult)) {
    return <p className="w3-type-counter">{t("save.characterFailed")}</p>;
  }
  if (!AsyncResult.isSuccess(catalogResult) || strings === undefined) {
    return (
      <p role="status" className="w3-type-counter">
        {t("save.characterLoading")}
      </p>
    );
  }
  // An extract without a catalogue shows every item by its game name.
  const catalog = catalogResult.value;
  const items: ReadonlyMap<ItemId, TipItem> =
    catalog === undefined ? NO_ITEMS : new Map(catalog.items.map((item) => [item.id, item]));
  const tips: TipCatalog = { items, strings };
  const quests = catalog === undefined ? undefined : { quests: catalog.quests };
  const collator = new Intl.Collator(i18n.language);
  const compare = (one: string, other: string) => collator.compare(one, other);
  const carried = characterGroups(props.inventory.items, items, strings, compare);
  const stash =
    props.inventory.stash === undefined
      ? undefined
      : characterGroups(props.inventory.stash, items, strings, compare);
  return (
    <ItemTipsProvider catalog={tips}>
      <div className="grid gap-3 w3-type-counter">
        <Slots inventory={props.inventory} items={items} strings={strings} quests={quests} />
        <section aria-label={t("save.inventory")} className="grid gap-1">
          <h4 className={HEADING}>{t("save.inventory")}</h4>
          <Groups
            groups={carried}
            where={t("save.inventory")}
            strings={strings}
            items={items}
            quests={quests}
          />
        </section>
        {stash === undefined ? null : (
          <section aria-label={t("save.stash")} className="grid gap-1">
            <h4 className={HEADING}>{t("save.stash")}</h4>
            {stash.length === 0 ? (
              <p className={`${SUB} w3-type-counter`}>{t("save.stashEmpty")}</p>
            ) : (
              <Groups
                groups={stash}
                where={t("save.stash")}
                strings={strings}
                items={items}
                quests={quests}
              />
            )}
          </section>
        )}
      </div>
    </ItemTipsProvider>
  );
}

function Slots(props: {
  readonly inventory: SaveInventory;
  readonly items: ReadonlyMap<ItemId, TipItem>;
  readonly strings: StringsFile | undefined;
  readonly quests: Quests;
}): ReactNode {
  const { t } = useTranslation();
  const held = slotItems(props.inventory);
  const list = (slots: ReadonlyArray<ShownSlot>) => (
    <ul className="grid gap-x-2 sm:grid-cols-2">
      {slots.map((slot) => (
        <Slot
          key={slot}
          slot={slot}
          id={held.get(slot)}
          items={props.items}
          strings={props.strings}
          quests={props.quests}
        />
      ))}
    </ul>
  );
  return (
    <section aria-label={t("save.equipped")} className="grid gap-1">
      <h4 className={`${HEADING} w3-list-icon-heading`}>{t("save.equipped")}</h4>
      {list(GEAR_SLOTS)}
      <h5 className={`${SUB} w3-list-icon-heading w3-type-counter`}>{t("save.horse")}</h5>
      {list(HORSE_SLOTS)}
    </section>
  );
}

function Slot(props: {
  readonly slot: ShownSlot;
  readonly id: ItemId | undefined;
  readonly items: ReadonlyMap<ItemId, TipItem>;
  readonly strings: StringsFile | undefined;
  readonly quests: Quests;
}): ReactNode {
  const { t, i18n } = useTranslation();
  const label = slotName(props.slot, t, i18n.language);
  const item = props.id === undefined ? undefined : props.items.get(props.id);
  const name = props.id === undefined ? undefined : rowName(props.id, item, props.strings);
  const caption = <span className={SUB}>{label}</span>;
  if (props.id === undefined || name === undefined) {
    return (
      <li className="flex min-h-10 items-center gap-2 w3-list-inset py-1 odd:bg-w3-list-band">
        <span aria-hidden="true" className="size-8 shrink-0 border border-dashed border-w3-frame" />
        <span className="grid">
          {caption}
          <span className="text-w3-disabled w3-type-counter">{t("save.emptySlot")}</span>
        </span>
      </li>
    );
  }
  return (
    <Row
      row={{ id: props.id, item, name, quantity: 1 }}
      where={label}
      caption={caption}
      strings={props.strings}
      quests={props.quests}
    />
  );
}

function Groups(props: {
  readonly groups: ReadonlyArray<CharacterGroup>;
  readonly where: string;
  readonly items: ReadonlyMap<ItemId, TipItem>;
  readonly strings: StringsFile | undefined;
  readonly quests: Quests;
}): ReactNode {
  return (
    <ul className="grid">
      {props.groups.map((group) => (
        <Group
          key={group.category}
          group={group}
          where={props.where}
          items={props.items}
          strings={props.strings}
          quests={props.quests}
        />
      ))}
    </ul>
  );
}

// Each category opens on its own: a full inventory holds about 900 rows.
function Group(props: {
  readonly group: CharacterGroup;
  readonly where: string;
  readonly items: ReadonlyMap<ItemId, TipItem>;
  readonly strings: StringsFile | undefined;
  readonly quests: Quests;
}): ReactNode {
  const { t, i18n } = useTranslation();
  const [open, setOpen] = useState(false);
  const { group } = props;
  const name = categoryName(group.category, t);
  const section = t("save.groupIn", { group: name, where: props.where });
  const contexts = open
    ? (lineContexts(
        [{ section, ids: group.rows.map(({ id }) => id) }],
        props.items,
        props.strings,
      )[0] ?? [])
    : [];
  return (
    <li className="contents">
      <Collapsible open={open} onOpenChange={setOpen}>
        <CollapsibleTrigger
          aria-label={t("save.groupLabel", {
            group: name,
            where: props.where,
            count: group.rows.length,
            formatted: formatNumber(group.rows.length, i18n.language),
          })}
          className={`${TRIGGER} w3-list-icon-heading text-w3-text w3-type-counter`}
        >
          <CutLine className="min-w-0 flex-1" text={name} />
          <span className={SUB}>{formatNumber(group.rows.length, i18n.language)}</span>
          <ExpanderArrow />
        </CollapsibleTrigger>
        <CollapsiblePanel>
          {open ? (
            <ul className="grid">
              {group.rows.map((row, at) => (
                <Row
                  key={row.id}
                  row={row}
                  where={section}
                  context={contexts[at]}
                  strings={props.strings}
                  quests={props.quests}
                />
              ))}
            </ul>
          ) : null}
        </CollapsiblePanel>
      </Collapsible>
    </li>
  );
}

function Row(props: {
  readonly row: CharacterRow;
  readonly where: string;
  readonly strings: StringsFile | undefined;
  readonly quests: Quests;
  readonly caption?: ReactNode;
  readonly context?: Parameters<typeof ItemLine>[0]["context"];
}): ReactNode {
  const { i18n } = useTranslation();
  const { row } = props;
  const count =
    row.quantity > 1 ? (
      <span className={SUB}>{formatNumber(row.quantity, i18n.language)}</span>
    ) : null;
  if (row.item === undefined) {
    return (
      <li className="flex min-h-10 flex-wrap items-center gap-x-2 w3-list-inset py-1 odd:bg-w3-list-band">
        <ItemIcon icon={undefined} />
        <span className="grid min-w-0">
          {props.caption}
          <span className="break-all text-w3-text">{row.name}</span>
        </span>
        {count}
      </li>
    );
  }
  return (
    <ItemLine
      id={row.id}
      item={row.item}
      loot={props.quests}
      strings={props.strings}
      section={props.where}
      context={props.context}
    >
      <span className={LINE_TEXT}>{props.caption}</span>
      {count === null ? null : <span className={LINE_TEXT}>{count}</span>}
    </ItemLine>
  );
}
