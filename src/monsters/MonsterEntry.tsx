import { Button } from "@ui-sdk/react/button";
import type { ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { textOf } from "../data/names.ts";
import type { BestiaryEntry, LootFile, StringsFile } from "../data/schema.ts";
import { formatNumber } from "../i18n/numbers.ts";
import { QuestLink } from "../quests/QuestLink.tsx";
import { CATALOG_ACTION } from "../ui/CatalogDetails.tsx";
import { BestiaryText } from "./BestiaryText.tsx";
import {
  entryName,
  familyName,
  familyOf,
  levelLabel,
  upscaledLevel,
  type BestiaryIndex,
  type LevelRange,
} from "./model.ts";
import { MonsterDrops } from "./MonsterDrops.tsx";
import { Weaknesses } from "./Weaknesses.tsx";

const HEADING = "text-w3-title w3-type-counter";

// One bestiary entry: its icon, name, family and level, what it is weak to, what it drops, its
// contracts and its bestiary text. The card shows one per entry of a spawn; the monster view shows
// one alone (docs/ui.md section 6.28).
export function MonsterEntry(props: {
  readonly entry: BestiaryEntry;
  readonly index: BestiaryIndex;
  readonly strings: StringsFile | undefined;
  readonly displayName?: string | undefined;
  readonly controlName?: string | undefined;
  readonly loot: LootFile | undefined;
  // The spawn's templates' level; `playerLevel`, a save's, which enemy upscaling raises it to.
  readonly level?: LevelRange | undefined;
  readonly playerLevel?: number | undefined;
  // `totalSpawnLimit`, how many the spawn makes in all.
  readonly limit?: number | undefined;
  readonly known?: boolean | undefined;
  readonly unlocked?: ReadonlySet<string> | undefined;
  readonly textOpen?: boolean | undefined;
  readonly onShowAll?: (() => void) | undefined;
}): ReactNode {
  const { t, i18n } = useTranslation();
  const { entry, index, strings } = props;
  const name = props.displayName ?? entryName(entry, strings);
  const controlName = props.controlName ?? name;
  const family = familyOf(index, entry);
  const kind = family === undefined ? undefined : familyName(family, strings);
  const number = (value: number) => formatNumber(value, i18n.language);
  const level = props.level === undefined ? undefined : levelLabel(props.level, t, i18n.language);
  const upscaled =
    props.level === undefined || props.playerLevel === undefined
      ? undefined
      : upscaledLevel(props.level, props.playerLevel);
  const titles = new Map(index.file.quests.map((quest) => [quest.id, quest.titleStringId]));
  return (
    <section
      aria-label={controlName}
      className="grid gap-w3-block border-t border-w3-frame pt-w3-block"
    >
      <div className="flex items-center gap-2">
        {entry.icon === undefined ? null : (
          <img
            src={`${import.meta.env.BASE_URL}${entry.icon}`}
            alt=""
            width={64}
            height={64}
            className="size-12 shrink-0 rounded-full border border-w3-frame"
          />
        )}
        <div className="grid min-w-0">
          <h4 className={HEADING}>{name}</h4>
          {kind === undefined ? null : <p className="text-w3-sub">{kind}</p>}
          {level === undefined ? null : (
            <p>
              {upscaled === undefined
                ? t("monster.level", { level })
                : t("monster.levelUpscaled", {
                    level,
                    upscaled: levelLabel(upscaled, t, i18n.language),
                  })}
            </p>
          )}
          {props.limit === undefined ? null : (
            <p className="text-w3-sub">
              {t("monster.limit", { count: props.limit, number: number(props.limit) })}
            </p>
          )}
          {props.known === true ? <p className="text-w3-quest">{t("monster.known")}</p> : null}
        </div>
      </div>
      <Weaknesses
        weaknesses={entry.weaknesses}
        name={controlName}
        loot={props.loot}
        strings={strings}
      />
      <MonsterDrops
        drops={entry.drops}
        uncertain={entry.uncertainDrops}
        name={controlName}
        loot={props.loot}
        strings={strings}
      />
      {entry.quests.length === 0 ? null : (
        <section
          aria-label={t("monster.contractsOf", { name: controlName })}
          className="grid gap-1"
        >
          <h5 className={HEADING}>{t("monster.contracts")}</h5>
          {entry.quests.map((quest) => (
            <QuestLink
              key={quest}
              quest={quest}
              title={textOf(strings, titles.get(quest))}
              bare
              owner={controlName}
            />
          ))}
        </section>
      )}
      <BestiaryText
        entry={entry}
        name={controlName}
        title={name}
        unlocked={props.unlocked}
        initiallyOpen={props.textOpen}
      />
      {props.onShowAll === undefined ? null : (
        <Button
          className={CATALOG_ACTION}
          aria-label={t("monster.showAll", { name: controlName })}
          onClick={props.onShowAll}
        >
          {t("monster.showAll", { name })}
        </Button>
      )}
    </section>
  );
}
