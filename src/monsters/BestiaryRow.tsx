import { entryIntent } from "../ui/prepare.ts";
import { useAtomValue } from "@effect/atom-react";
import { ownedItemsAtom } from "../saves/save-view.ts";
import { useOwnedBadges } from "../saves/owned-words.ts";
import { Button } from "@ui-sdk/react/button";
import { Button as TextButton, buttonVariants } from "../components/ui/button.tsx";
import { Popover, PopoverTrigger, PopoverContent } from "@ui-sdk/react/popover";
import { Info } from "lucide-react";
import { useRef, useState, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { lootAtom, successOf, useDataAtom } from "../data/atlas-data.ts";
import { lootIndex } from "../data/loot-contents.ts";
import { itemName } from "../data/names.ts";
import type { BestiaryEntry, BestiaryId, StringsFile } from "../data/schema.ts";
import { formatNumber } from "../i18n/numbers.ts";
import { ActionRow } from "../ui/ActionRow.tsx";
import { PANEL_GLASS, PANEL_STACK } from "../ui/classes.ts";
import { listRow } from "../ui/ListRow.tsx";
import { ItemIcon, OWNED_MARK, QUALITY } from "../ui/ItemList.tsx";
import { entryLevel, monsterLevelText, weaknessItems, signName } from "./model.ts";
import { MonsterIcon } from "./MonsterIcon.tsx";
import { Resistances } from "./Resistances.tsx";
import { healthLabel, places, useTraitNames } from "./traits.ts";
import { useNamedItems } from "./useNamedItems.ts";

const ROW = listRow({ kind: "browse", band: "none", trailing: "action" });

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
  const label = monsterLevelText(entryLevel(entry), t, i18n.language);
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
          className={ROW}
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
          <PopoverTrigger
            ref={info}
            aria-label={preview}
            className={buttonVariants({ variant: "header" })}
          >
            <Info aria-hidden="true" className="size-5" />
          </PopoverTrigger>
        </div>
        <PopoverContent
          container={document.body}
          sideOffset={0}
          initialFocus="none"
          anchor={anchor}
          side={props.sheet ? "bottom" : "right"}
          align="start"
          collisionPadding={8}
          aria-label={preview}
          className={`${PANEL_GLASS} ${PANEL_STACK} z-50 max-h-[calc(100dvh-1rem)] w-88 max-w-w3-viewport-inner overflow-y-auto overscroll-contain p-w3-inset text-w3-body w3-type-counter w3-scroll`}
        >
          {open ? (
            <>
              <div className="flex flex-row-reverse items-center gap-2">
                <MonsterIcon file={entry.icon} />
                <div className="grid min-w-0 flex-1 gap-w3-heading">
                  <h4 className="text-w3-title w3-type-row">{name}</h4>
                  <p>{props.family}</p>
                  <p>{label}</p>
                </div>
              </div>
              <PreviewTraits entry={entry} strings={props.strings} />
              <ActionRow placement="view">
                <TextButton
                  {...entryIntent}
                  disabled={props.onEntry === undefined}
                  aria-label={t("monster.full.openPreview", { name })}
                  onClick={(event) => show(info.current ?? event.currentTarget)}
                >
                  {t("monster.full.open")}
                </TextButton>
                {places(entry) === 0 ? null : (
                  <TextButton aria-label={t("monster.full.mapPreview", { name })} onClick={choose}>
                    {t("monster.full.map")}
                  </TextButton>
                )}
              </ActionRow>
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
  const ids = weaknessItems(entry.weaknesses);
  const { line: ownedLine } = useOwnedBadges();
  const owned = useAtomValue(ownedItemsAtom);
  const loot = successOf(useDataAtom(lootAtom));
  const { items, strings } = useNamedItems(ids, lootIndex(loot).items, props.strings);
  const names = useTraitNames(props.strings);
  const health = healthLabel(entry, names, t, i18n.language);
  const count = places(entry);
  return (
    <>
      {health ? <p>{health}</p> : null}
      {entry.weaknesses.length === 0 ? null : (
        <section className="grid gap-w3-heading">
          <h5 className="text-w3-title w3-type-counter">{t("monster.weaknesses")}</h5>
          <ul className="flex flex-wrap items-center gap-2">
            {entry.weaknesses.map((w) => {
              if (w._tag === "Sign") return <li key={w.sign}>{signName(w, props.strings, t)}</li>;
              const item = items.get(w.item);
              const name = itemName(strings, item);
              const mark = ownedLine(owned.get(w.item));
              return (
                <li
                  key={w.item}
                  className={`flex flex-wrap items-center gap-1 ${QUALITY.get(item?.quality ?? 1) ?? ""}`}
                >
                  {item?.icon === undefined ? null : <ItemIcon icon={item.icon} />}
                  <span>{name}</span>
                  {mark && <span className={OWNED_MARK}>{mark}</span>}
                </li>
              );
            })}
          </ul>
        </section>
      )}
      <Resistances Heading="h5" compact values={entry.resistances ?? []} names={names} />
      <p className="text-w3-sub">
        {count === 0
          ? t("monster.view.unplaced")
          : t("monster.full.places", { count, number: formatNumber(count, i18n.language) })}
      </p>
    </>
  );
}
