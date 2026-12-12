import { useAtomValue } from "@effect/atom-react";
import { PawPrintIcon } from "lucide-react";
import { useId, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import type { StringsFile } from "../data/schema.ts";
import { familyName } from "../monsters/model.ts";
import type { Monsters } from "../monsters/useMonsters.ts";
import { hideLegendCountsAtom } from "../state/preferences.ts";
import { badgeFit, FilterGrid, FilterGroup, FilterHeader, FilterRow } from "./FilterRow.tsx";

// The legend's Monsters group (docs/ui.md section 6.28): a switch for the layer, off by default,
// and while it is on a row per family the region's spawns hold.
export function MonsterFilters(props: {
  readonly monsters: Monsters;
  readonly strings: StringsFile | undefined;
}): ReactNode {
  const { t } = useTranslation();
  const layerId = useId();
  const familiesId = useId();
  const hideCounts = useAtomValue(hideLegendCountsAtom);
  const { monsters, strings } = props;
  if (monsters.total === 0) return null;
  return (
    <div className="grid gap-1">
      <FilterGroup labelledBy={layerId}>
        <FilterHeader id={layerId} name={t("monster.legend")} />
        <FilterRow
          name={t("monster.layer")}
          ariaLabel={t("monster.layer")}
          icon={<PawPrintIcon aria-hidden="true" className="size-5" />}
          shown={monsters.on}
          onToggle={monsters.setOn}
          number={monsters.total}
          hideCount={hideCounts}
        />
      </FilterGroup>
      {monsters.on && monsters.counts.length > 0 ? (
        <FilterGroup labelledBy={familiesId}>
          <FilterHeader id={familiesId} name={t("monster.families")} />
          <FilterGrid
            fit={badgeFit(monsters.counts.map(({ spawns }) => ({ found: 0, total: spawns })))}
          >
            {monsters.counts.map(({ family, spawns }) => {
              const name = familyName(family, strings) ?? family.id;
              return (
                <FilterRow
                  key={family.id}
                  name={name}
                  ariaLabel={t("monster.familyFilter", { name, id: family.id })}
                  number={spawns}
                  hideCount={hideCounts}
                  shown={!monsters.hidden.includes(family.id)}
                  onToggle={() => monsters.toggleFamily(family.id)}
                />
              );
            })}
          </FilterGrid>
        </FilterGroup>
      ) : null}
    </div>
  );
}
