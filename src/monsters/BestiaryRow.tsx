import { Button } from "@ui-sdk/react/button";
import { Popover, PopoverTrigger, PopoverContent } from "@ui-sdk/react/popover";
import { Info } from "lucide-react";
import { useRef, useState, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { lootAtom, successOf, useDataAtom } from "../data/atlas-data.ts";
import { lootIndex } from "../data/loot-contents.ts";
import { itemName, plainGameText, textOf } from "../data/names.ts";
import type { BestiaryEntry, BestiaryId, StringsFile } from "../data/schema.ts";
import { formatNumber } from "../i18n/numbers.ts";
import { ROW_BUTTON } from "../items/browse-row.tsx";
import { TEXT_BUTTON } from "../ui/classes.ts";
import { ItemIcon, QUALITY } from "../ui/ItemList.tsx";
import { entryLevel, levelLabel } from "./model.ts";
import { MonsterIcon } from "./MonsterIcon.tsx";
import { Resistances } from "./Resistances.tsx";
import { healthLabel, places } from "./traits.ts";
import { useNamedItems } from "./useNamedItems.ts";

export type OpenEntry = (id: BestiaryId, opener: HTMLElement) => void;

export function BestiaryRow(props: {
  readonly entry: BestiaryEntry;
  readonly name: string;
  readonly family: string;
  readonly sheet: boolean;
  readonly strings: StringsFile | undefined;
  readonly onChoose: (id: BestiaryId) => void;
  readonly onEntry: OpenEntry | undefined;
}): ReactNode {
  const { entry, name } = props;
  const { t, i18n } = useTranslation();
  const level = entryLevel(entry);
  const label =
    level === undefined
      ? t("monster.browse.levelUnknown")
      : t("monster.level", { level: levelLabel(level, t, i18n.language) });
  const [open, setOpen] = useState(false);
  const info = useRef<HTMLButtonElement>(null);
  const row = useRef<HTMLDivElement>(null);
  const [anchor] = useState(() => ({
    getBoundingClientRect: () => row.current?.getBoundingClientRect() ?? new DOMRect(),
  }));
  const preview = t("monster.full.preview", { name });
  const choose = () => {
    setOpen(false);
    props.onChoose(entry.id);
  };
  const show = (target: HTMLElement) => {
    setOpen(false);
    props.onEntry?.(entry.id, target);
  };
  return (
    <Popover
      open={open}
      onOpenChange={(next, details) => {
        if (
          !next &&
          details.reason === "focus-out" &&
          row.current?.contains(document.activeElement)
        ) {
          details.cancel();
          return;
        }
        setOpen(next);
      }}
    >
      <div
        ref={row}
        className="relative min-w-0 odd:bg-w3-list-band"
        onPointerEnter={(event) => {
          if (
            event.pointerType === "mouse" &&
            !(event.target instanceof Node && info.current?.contains(event.target))
          )
            setOpen(true);
        }}
        onPointerLeave={(event) => {
          if (
            event.pointerType === "mouse" &&
            !event.currentTarget.contains(document.activeElement)
          )
            setOpen(false);
        }}
      >
        <Button
          aria-label={t("monster.browse.choose", { name })}
          className={`${ROW_BUTTON} pe-36! odd:bg-transparent! hover:bg-w3-row-hover!`}
          onFocus={() => setOpen(true)}
          onClick={choose}
        >
          <MonsterIcon file={entry.icon} />
          <span className="grid min-w-0">
            <span className="text-w3-title w3-type-row">{name}</span>
            <span className="text-w3-sub w3-type-counter">{label}</span>
          </span>
        </Button>
        <div className="absolute inset-y-0 end-0 flex items-center">
          <Button
            disabled={props.onEntry === undefined}
            aria-label={t("monster.full.openOf", { name })}
            className="min-h-11 cursor-pointer px-2 text-w3-quest underline underline-offset-2 hover:text-w3-bright"
            onClick={(event) => show(event.currentTarget)}
          >
            {t("monster.full.open")}
          </Button>
          <PopoverTrigger
            ref={info}
            aria-label={preview}
            className="grid size-11 cursor-pointer place-items-center text-w3-control-text hover:bg-w3-row-hover hover:text-w3-bright"
          >
            <Info aria-hidden="true" className="size-5" />
          </PopoverTrigger>
        </div>
        <PopoverContent
          initialFocus="none"
          anchor={anchor}
          side={props.sheet ? "bottom" : "right"}
          align="start"
          collisionPadding={8}
          aria-label={preview}
          className="z-50 grid max-h-[calc(100dvh-1rem)] w-88 max-w-w3-viewport-inner w3-frame gap-3 overflow-y-auto bg-w3-panel p-3 text-w3-body w3-type-counter w3-scroll"
        >
          {open ? (
            <>
              <div className="flex items-center gap-2">
                <MonsterIcon file={entry.icon} />
                <div className="min-w-0">
                  <h4 className="text-w3-title w3-type-row">{name}</h4>
                  <p>{props.family}</p>
                  <p>{label}</p>
                </div>
              </div>
              <PreviewTraits entry={entry} strings={props.strings} />
              <div className="flex flex-wrap gap-2">
                <Button
                  className={TEXT_BUTTON}
                  disabled={props.onEntry === undefined}
                  aria-label={t("monster.full.openPreview", { name })}
                  onClick={(event) => show(info.current ?? event.currentTarget)}
                >
                  {t("monster.full.open")}
                </Button>
                {places(entry) === 0 ? null : (
                  <Button
                    className={TEXT_BUTTON}
                    aria-label={t("monster.full.mapPreview", { name })}
                    onClick={choose}
                  >
                    {t("monster.full.map")}
                  </Button>
                )}
              </div>
            </>
          ) : null}
        </PopoverContent>
      </div>
    </Popover>
  );
}

function PreviewTraits(props: {
  readonly entry: BestiaryEntry;
  readonly strings: StringsFile | undefined;
}): ReactNode {
  const { entry } = props;
  const { t, i18n } = useTranslation();
  const ids = entry.weaknesses.flatMap((w) => (w._tag === "Item" ? [w.item] : []));
  const loot = successOf(useDataAtom(lootAtom));
  const { items, strings } = useNamedItems(ids, lootIndex(loot).items, props.strings);
  const health = healthLabel(entry, t, i18n.language);
  const count = places(entry);
  return (
    <>
      {health ? <p>{health}</p> : null}
      {entry.weaknesses.length === 0 ? null : (
        <section className="grid gap-1">
          <h5 className="text-w3-title">{t("monster.weaknesses")}</h5>
          <ul className="flex flex-wrap items-center gap-2">
            {entry.weaknesses.map((w) => {
              if (w._tag === "Sign")
                return (
                  <li key={w.sign}>{plainGameText(textOf(strings, w.labelStringId) ?? w.sign)}</li>
                );
              const item = items.get(w.item);
              const name = itemName(strings, item);
              return (
                <li key={w.item} title={name} className={QUALITY.get(item?.quality ?? 1)}>
                  {item?.icon === undefined ? (
                    name
                  ) : (
                    <>
                      <ItemIcon icon={item.icon} />
                      <span className="sr-only">{name}</span>
                    </>
                  )}
                </li>
              );
            })}
          </ul>
        </section>
      )}
      <Resistances compact values={entry.resistances ?? []} />
      <p className="text-w3-sub">
        {count === 0
          ? t("monster.view.unplaced")
          : t("monster.full.places", { count, number: formatNumber(count, i18n.language) })}
      </p>
    </>
  );
}
