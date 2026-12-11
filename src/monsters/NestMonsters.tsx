import { Button } from "@ui-sdk/react/button";
import type { ReactNode } from "react";
import { useTranslation } from "react-i18next";
import type { MonsterSpawn, StringsFile } from "../data/schema.ts";
import { formatNumber } from "../i18n/numbers.ts";
import { CATALOG_ACTION } from "../ui/CatalogDetails.tsx";
import { distinctMonsterNames, type BestiaryIndex } from "./model.ts";
import { spawnTitle } from "./useMonsters.ts";

// A nest's card names the spawns it links; each opens its own monster pin a few metres away
// (docs/ui.md section 6.28).
export function NestMonsters(props: {
  readonly spawns: ReadonlyArray<MonsterSpawn>;
  readonly index: BestiaryIndex;
  readonly strings: StringsFile | undefined;
  readonly onSelect: (spawn: MonsterSpawn) => void;
}): ReactNode {
  const { t, i18n } = useTranslation();
  if (props.spawns.length === 0) return null;
  const names = distinctMonsterNames(
    props.spawns.map((spawn) => spawnTitle(spawn, props.index, props.strings)),
    (name, number) => t("monster.numbered", { name, number: formatNumber(number, i18n.language) }),
  );
  return (
    <section
      aria-label={t("monster.nest")}
      className="mt-2 grid gap-1 px-3.5 text-w3-body w3-type-counter"
    >
      <h4 className="text-w3-title w3-type-counter">{t("monster.nest")}</h4>
      {props.spawns.map((spawn, row) => (
        <Button
          key={spawn.id}
          className={CATALOG_ACTION}
          aria-label={t("monster.nestLink", { name: names[row] ?? spawn.id })}
          onClick={() => props.onSelect(spawn)}
        >
          {names[row]}
        </Button>
      ))}
    </section>
  );
}
