import type { TFunction } from "i18next";
import type { ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { lootAtom, successOf, useDataAtom } from "../data/atlas-data.ts";
import type { BestiaryId, MonsterSpawn, StringsFile } from "../data/schema.ts";
import { formatNumber } from "../i18n/numbers.ts";
import { ItemTipsProvider } from "../ui/ItemList.tsx";
import {
  distinctMonsterNames,
  entryName,
  isNight,
  levelOf,
  minutesOfDay,
  timeSlotOf,
  type BestiaryIndex,
} from "./model.ts";
import { MonsterDetails } from "./MonsterDetails.tsx";

const times = new Map<string | undefined, Intl.DateTimeFormat>();
function formatTime(seconds: number, language: string | undefined): string {
  let format = times.get(language);
  if (format === undefined) {
    format = new Intl.DateTimeFormat(language, {
      hour: "numeric",
      minute: "2-digit",
      timeZone: "UTC",
    });
    times.set(language, format);
  }
  return format.format(minutesOfDay(seconds) * 60_000);
}

// When the spawn is out: by its time slot, from a new game or once the story enables it. Story
// conditions stay unsaid, as on a merchant's card (docs/ui.md sections 6.8, 6.28).
function whenText(spawn: MonsterSpawn, t: TFunction, language: string | undefined): string {
  const slot = timeSlotOf(spawn);
  const later = spawn.availability === "story";
  if (slot === undefined) return later ? t("monster.when.later") : t("monster.when.fromStart");
  const times = { begin: formatTime(slot.begin, language), end: formatTime(slot.end, language) };
  if (isNight(slot))
    return later ? t("monster.when.nightLater", times) : t("monster.when.nightFromStart", times);
  return later ? t("monster.when.slotLater", times) : t("monster.when.slotFromStart", times);
}

// The body of a monster pin's card: where and when the spawn is out, then each of its entries.
// A save adds the entries it knows, the paragraph GUIDs it unlocked and the player's level.
export function MonsterCard(props: {
  readonly spawn: MonsterSpawn;
  readonly index: BestiaryIndex;
  readonly strings: StringsFile | undefined;
  readonly known?: ReadonlySet<BestiaryId> | undefined;
  readonly unlocked?: ReadonlySet<string> | undefined;
  readonly playerLevel?: number | undefined;
  readonly onShowAll?: ((entry: BestiaryId) => void) | undefined;
}): ReactNode {
  const { t, i18n } = useTranslation();
  const loot = successOf(useDataAtom(lootAtom));
  const { spawn, index, strings } = props;
  const onShowAll = props.onShowAll;
  const entries = spawn.entries.flatMap((each) => {
    const entry = index.entries.get(each.entry);
    return entry === undefined ? [] : [{ each, entry }];
  });
  const names = distinctMonsterNames(
    entries.map(({ entry }) => entryName(entry, strings)),
    (name, number) => t("monster.numbered", { name, number: formatNumber(number, i18n.language) }),
  );
  return (
    <ItemTipsProvider linkNames>
      <div data-details className="mt-1 grid gap-w3-block px-3.5 pb-2 text-w3-body w3-type-counter">
        <p>{whenText(spawn, t, i18n.language)}</p>
        {spawn.across === 0 ? null : (
          <p>{t("monster.area", { metres: formatNumber(spawn.across, i18n.language) })}</p>
        )}
        {entries.map(({ each, entry }, row) => (
          <MonsterDetails
            Heading="h4"
            key={each.entry}
            entry={entry}
            index={index}
            strings={strings}
            controlName={names[row]}
            loot={loot}
            level={levelOf(each)}
            playerLevel={props.playerLevel}
            limit={each.limit}
            traits={each}
            known={props.known?.has(each.entry)}
            unlocked={props.unlocked}
            onShowAll={onShowAll === undefined ? undefined : () => onShowAll(each.entry)}
          />
        ))}
      </div>
    </ItemTipsProvider>
  );
}
