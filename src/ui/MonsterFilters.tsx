import { useAtomSet, useAtomValue } from "@effect/atom-react";
import { PawPrintIcon } from "lucide-react";
import type { ReactNode } from "react";
import { useTranslation } from "react-i18next";
import type { StringsFile } from "../data/schema.ts";
import { familyName } from "../monsters/model.ts";
import type { Monsters } from "../monsters/useMonsters.ts";
import { filtersAtom, hideLegendCountsAtom } from "../state/preferences.ts";
import { FilterGrid, FilterHeader, FilterRow } from "./FilterRow.tsx";
import { FilterSection } from "./FilterSection.tsx";

// The legend's Monsters group (docs/ui.md section 6.28): a switch for the layer, off by default,
// and while it is on a row per family the region's spawns hold.
export function MonsterFilters(props: {
  readonly monsters: Monsters;
  readonly strings: StringsFile | undefined;
}): ReactNode {
  const { t } = useTranslation();
  const hideCounts = useAtomValue(hideLegendCountsAtom);
  const setFilters = useAtomSet(filtersAtom);
  const { monsters, strings } = props;
  if (monsters.total === 0) return null;
  const families = monsters.counts.map(({ family }) => family.id);
  return (
    <FilterSection
      id="monsters"
      name={t("monster.legend")}
      count={{ total: monsters.total }}
      shown={
        !monsters.on ? false : families.some((id) => monsters.hidden.includes(id)) ? "mixed" : true
      }
      onShownChange={(shown) =>
        setFilters((current) => ({
          ...current,
          monsters: shown,
          ...(shown
            ? {
                hiddenFamilies: (current.hiddenFamilies ?? []).filter(
                  (id) => !families.includes(id),
                ),
              }
            : {}),
        }))
      }
    >
      <FilterRow
        name={t("monster.layer")}
        ariaLabel={t("monster.layer")}
        icon={<PawPrintIcon aria-hidden="true" className="size-5" />}
        shown={monsters.on}
        onToggle={monsters.setOn}
        number={monsters.total}
        hideCount={hideCounts}
      />
      {monsters.on && monsters.counts.length > 0 ? (
        <>
          <FilterHeader name={t("monster.families")} />
          <FilterGrid>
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
        </>
      ) : null}
    </FilterSection>
  );
}
