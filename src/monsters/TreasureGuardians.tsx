import { Button } from "@ui-sdk/react/button";
import type { ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { plainGameText, textOf } from "../data/names.ts";
import type { MonsterSpawn, StringsFile } from "../data/schema.ts";
import { SECTION_HEADING } from "../ui/classes.ts";
import { listRow } from "../ui/ListRow.tsx";
import { MonsterIcon } from "./MonsterIcon.tsx";
import {
  type BestiaryIndex,
  entryName,
  levelOf,
  monsterControlNames,
  monsterLevelText,
} from "./model.ts";

const ROW = listRow({ kind: "browse" });

export function TreasureGuardians(props: {
  readonly spawns: ReadonlyArray<MonsterSpawn>;
  readonly index: BestiaryIndex;
  readonly strings: StringsFile | undefined;
  readonly onSelect: (spawn: MonsterSpawn) => void;
}): ReactNode {
  const { t, i18n } = useTranslation();
  const seen = new Set<string>();
  const rows = props.spawns.flatMap((spawn) => {
    // Story conditions stay unsaid but for a guardian's one quest (docs/ui.md, Guarded Treasure).
    const title = textOf(props.strings, spawn.guardQuest?.titleStringId);
    const quest = title === undefined ? undefined : plainGameText(title);
    const when =
      quest === undefined
        ? undefined
        : spawn.guardQuest?.when === "during"
          ? t("monster.guardianDuring", { quest })
          : t("monster.guardianAfter", { quest });
    return spawn.entries.flatMap((each) => {
      const key = `${each.entry}/${each.level}/${each.levelMax}/${when}`;
      const entry = props.index.entries.get(each.entry);
      if (entry === undefined || seen.has(key)) return [];
      seen.add(key);
      const name = entryName(entry, props.strings);
      const level = monsterLevelText(levelOf(each), t, i18n.language);
      return [{ key, spawn, entry, name, level, when }];
    });
  });
  if (rows.length === 0) return null;
  const labels = monsterControlNames(
    rows.map(({ name, level, when }) =>
      when === undefined
        ? t("monster.guardianLink", { name, level })
        : t("monster.guardianLinkWhen", { name, level, when }),
    ),
    t,
    i18n.language,
  );
  return (
    <section
      aria-label={t("monster.guardedBy")}
      className="grid gap-w3-heading border-t border-w3-frame pt-w3-block"
    >
      <h4 className={`${SECTION_HEADING} w3-list-icon-heading`}>{t("monster.guardedBy")}</h4>
      <div>
        {rows.map(({ key, spawn, entry, name, level, when }, row) => (
          <Button
            key={key}
            className={ROW}
            aria-label={labels[row]}
            onClick={() => props.onSelect(spawn)}
          >
            <MonsterIcon file={entry.icon ?? entry.picture} size="size-8" />
            <span className="grid min-w-0">
              <span className="text-w3-title w3-type-row">{name}</span>
              <span className="text-w3-sub w3-type-counter">{level}</span>
              {when === undefined ? null : (
                <span className="text-w3-sub w3-type-counter">{when}</span>
              )}
            </span>
          </Button>
        ))}
      </div>
    </section>
  );
}
