import { useAtomValue } from "@effect/atom-react";
import { entryIntent, useRegionIntent } from "../ui/prepare.ts";
import { Button } from "@ui-sdk/react/button";
import { Link } from "@tanstack/react-router";
import { useId, type ReactNode, type Ref } from "react";
import { useTranslation } from "react-i18next";
import { lootAtom, successOf, useDataAtom } from "../data/atlas-data.ts";
import { regionName } from "../data/names.ts";
import type { AtlasEntry, BestiaryId, RegionId, StringsFile } from "../data/schema.ts";
import { formatNumber } from "../i18n/numbers.ts";
import { parseRegionSearch } from "../state/url.ts";
import { knownBestiaryAtom, saveBestiaryAtom } from "../saves/save-view.ts";
import { CloseButton } from "../ui/CloseButton.tsx";
import { CopyLinkButton } from "../ui/CopyLinkButton.tsx";
import { ItemTipsProvider } from "../ui/ItemList.tsx";
import { LIST_ACTION, PANEL_GLASS, TEXT_BUTTON } from "../ui/classes.ts";
import { entryLevel, entryName, type BestiaryIndex, type LevelRange } from "./model.ts";
import { MonsterDetails } from "./MonsterDetails.tsx";

export function MonsterView(props: {
  readonly ref: Ref<HTMLElement>;
  readonly id: BestiaryId;
  readonly index: BestiaryIndex | undefined;
  readonly failed: boolean;
  readonly region: RegionId;
  readonly regions: AtlasEntry["regions"];
  readonly strings: StringsFile | undefined;
  readonly localLevel: LevelRange | undefined;
  readonly onEntry: ((entry: BestiaryId, opener: HTMLElement) => void) | undefined;
  readonly onFit: (() => void) | undefined;
  readonly onCopy: (opener: HTMLElement) => void;
  readonly onClose: () => void;
  readonly className: string;
  readonly embedded: boolean;
}): ReactNode {
  const { t, i18n } = useTranslation();
  const loot = successOf(useDataAtom(lootAtom));
  const save = useAtomValue(saveBestiaryAtom);
  const known = useAtomValue(knownBestiaryAtom);
  const intent = useRegionIntent();
  const headingId = useId();
  const { index, region, strings } = props;
  const entry = index?.entries.get(props.id);
  const name =
    entry === undefined ? undefined : entryName(entry, strings, t("monster.browse.unnamed"));
  const heading =
    name === undefined ? t("monster.view.headingUnknown") : t("monster.view.heading", { name });
  const counts = new Map(entry?.regions.map(({ region, spawns }) => [region, spawns]));
  const here = counts.get(region) ?? 0;
  const others = props.regions.flatMap((listed) => {
    const count = counts.get(listed.id) ?? 0;
    return listed.id === region || count === 0 ? [] : [{ listed, count }];
  });
  const status =
    entry === undefined
      ? props.failed
        ? t("monster.browse.failed")
        : index === undefined
          ? t("monster.browse.loading")
          : t("monster.view.unknown")
      : here > 0
        ? t("monster.view.here", { count: here, formatted: formatNumber(here, i18n.language) })
        : others.length === 0
          ? t("monster.view.unplaced")
          : t("monster.view.noneHere");
  const level = entry === undefined ? undefined : (entryLevel(entry) ?? props.localLevel);
  return (
    <section
      ref={props.ref}
      tabIndex={-1}
      aria-labelledby={headingId}
      className={`${props.embedded ? "" : PANEL_GLASS} grid min-w-0 gap-w3-block p-w3-inset text-w3-body w3-type-counter ${props.className}`}
    >
      <div className="flex items-start gap-w3-block">
        <div className="grid min-w-0 flex-1">
          <h2 id={headingId} className="text-w3-title w3-type-row">
            {heading}
          </h2>
          <p role="status" className="text-w3-sub w3-type-counter">
            {status}
          </p>
        </div>
        {/* 4 px out, so the × sits 4 px inside the frame. */}
        <div className="-me-1 -mt-1 flex">
          <CopyLinkButton name={t("monster.view.copy")} onCopy={props.onCopy} />
          <CloseButton label={t("monster.view.close", { heading })} onClick={props.onClose} />
        </div>
      </div>
      {name === undefined ? null : (
        <div className="flex flex-wrap items-stretch gap-w3-block">
          <Button
            className={TEXT_BUTTON}
            aria-label={t("monster.full.openOf", { name })}
            {...entryIntent}
            disabled={props.onEntry === undefined}
            onClick={(event) => props.onEntry?.(props.id, event.currentTarget)}
          >
            {t("monster.full.open")}
          </Button>
          {props.onFit === undefined ? null : (
            <Button className={TEXT_BUTTON} onClick={props.onFit}>
              {t("monster.view.fit")}
            </Button>
          )}
        </div>
      )}
      {others.length === 0 ? null : (
        <section className="grid gap-w3-heading">
          <h3 className="text-w3-title w3-type-counter">{t("monster.view.otherRegions")}</h3>
          <ul>
            {others.map(({ listed, count }) => {
              const name = regionName(listed, strings);
              const spawns = t("monster.view.spawns", {
                count,
                formatted: formatNumber(count, i18n.language),
              });
              return (
                <li key={listed.id} className="odd:bg-w3-list-band">
                  <Button
                    className={`${LIST_ACTION} flex-col items-start gap-0`}
                    aria-label={t("monster.view.region", { name, spawns })}
                    render={
                      <Link
                        to="/$region"
                        {...intent(listed.id)}
                        params={{ region: listed.id }}
                        search={parseRegionSearch({ monster: props.id })}
                      />
                    }
                  >
                    <span className="w3-type-row text-w3-text">{name}</span>
                    <span className="text-w3-sub w3-type-counter">{spawns}</span>
                  </Button>
                </li>
              );
            })}
          </ul>
        </section>
      )}
      {entry === undefined || index === undefined || name === undefined ? null : (
        <ItemTipsProvider linkNames>
          <MonsterDetails
            entry={entry}
            index={index}
            strings={strings}
            displayName={name}
            controlName={t("monster.view.detailsOf", { name })}
            loot={loot}
            level={level}
            known={known?.has(entry.id)}
            unlocked={save?.unlocked}
            playerLevel={save?.playerLevel}
            textOpen
          />
        </ItemTipsProvider>
      )}
    </section>
  );
}
