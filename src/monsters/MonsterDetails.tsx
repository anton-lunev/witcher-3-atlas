import { Button } from "../components/ui/button.tsx";
import type { ReactNode } from "react";
import { useTranslation } from "react-i18next";
import type { BestiaryEntry, LootFile, MonsterSpawnEntry, StringsFile } from "../data/schema.ts";
import { formatNumber } from "../i18n/numbers.ts";
import { SECTION_HEADING, SUB_TEXT } from "../ui/classes.ts";
import { Contracts } from "./Contracts.tsx";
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
import { MonsterIcon } from "./MonsterIcon.tsx";
import { traitNames } from "./trait-names.ts";
import { SpawnImmunities, SpawnResistances, SpawnTraitLine } from "./SpawnTraits.tsx";
import { Weaknesses } from "./Weaknesses.tsx";

export function MonsterDetails(props: {
  readonly Heading: "h3" | "h4";
  readonly entry: BestiaryEntry;
  readonly index: BestiaryIndex;
  readonly strings: StringsFile | undefined;
  readonly displayName?: string | undefined;
  readonly controlName?: string | undefined;
  readonly loot: LootFile | undefined;
  // The spawn's templates' level; `playerLevel`, a save's, which enemy upscaling raises it to.
  readonly level?: LevelRange | undefined;
  readonly playerLevel?: number | undefined;
  readonly traits?: MonsterSpawnEntry | undefined;
  readonly known?: boolean | undefined;
  readonly unlocked?: ReadonlySet<string> | undefined;
  readonly textOpen?: boolean | undefined;
  readonly onShowAll?: (() => void) | undefined;
}): ReactNode {
  const { t, i18n } = useTranslation();
  const { entry, index, strings, traits } = props;
  const limit = traits?.limit;
  const Subheading = props.Heading === "h3" ? "h4" : "h5";
  const name = props.displayName ?? entryName(entry, strings);
  const controlName = props.controlName ?? name;
  const names = traitNames(index.file.labels, strings, t);
  const kind = familyName(familyOf(index, entry), strings);
  const level = props.level === undefined ? undefined : levelLabel(props.level, t, i18n.language);
  const upscaled =
    props.level === undefined || props.playerLevel === undefined
      ? undefined
      : upscaledLevel(props.level, props.playerLevel);
  return (
    <section
      aria-label={controlName}
      className="grid gap-w3-block border-t border-w3-frame pt-w3-block"
    >
      <div className="flex flex-row-reverse items-center gap-2">
        <MonsterIcon file={entry.icon} size="size-12" />
        <div className="grid min-w-0 flex-1 gap-w3-heading">
          <props.Heading className={SECTION_HEADING}>{name}</props.Heading>
          {kind === undefined ? null : <p className={SUB_TEXT}>{kind}</p>}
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
          {traits === undefined ? null : <SpawnTraitLine traits={traits} names={names} />}
          {traits?.respawns === true ? (
            <p className={SUB_TEXT}>{t("monster.respawns")}</p>
          ) : limit === undefined ? null : (
            <p className={SUB_TEXT}>
              {t("monster.limit", { count: limit, number: formatNumber(limit, i18n.language) })}
            </p>
          )}
          {props.known === true ? <p className="text-w3-quest">{t("monster.known")}</p> : null}
        </div>
      </div>
      <Weaknesses
        Heading={Subheading}
        weaknesses={entry.weaknesses}
        name={controlName}
        loot={props.loot}
        strings={strings}
      />
      {traits === undefined ? null : (
        <>
          <SpawnResistances Heading={Subheading} traits={traits} name={controlName} names={names} />
          <SpawnImmunities Heading={Subheading} traits={traits} name={controlName} names={names} />
        </>
      )}
      <MonsterDrops
        Heading={Subheading}
        // The spawn's own templates' tables where the extract gives them, not every kind's of the entry.
        drops={traits?.drops ?? entry.drops}
        carries={traits?.carries}
        uncertain={traits?.drops === undefined ? entry.uncertainDrops : traits.uncertainDrops}
        name={controlName}
        loot={props.loot}
        strings={strings}
      />
      <Contracts
        Heading={Subheading}
        entry={entry}
        index={index}
        strings={strings}
        name={controlName}
      />
      <BestiaryText
        entry={entry}
        name={controlName}
        title={name}
        unlocked={props.unlocked}
        initiallyOpen={props.textOpen}
      />
      {props.onShowAll === undefined ? null : (
        <Button
          variant="action"
          aria-label={t("monster.showAll", { name: controlName })}
          onClick={props.onShowAll}
        >
          {t("monster.showAll", { name })}
        </Button>
      )}
    </section>
  );
}
