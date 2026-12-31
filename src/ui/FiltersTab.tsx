import { memoize } from "effect/Function";
import type { ReactNode } from "react";
import type {
  Feature,
  InteriorId,
  LegendFile,
  QuestIndex,
  RegionId,
  StringsFile,
} from "../data/schema.ts";
import type { CatalogFilterState } from "../data/useCatalog.ts";
import { WithShownLevels } from "../interiors/WithShownLevels.tsx";
import { countFeatures } from "../map/filters.ts";
import type { PinArtSet } from "../map/pin-art.ts";
import type { Monsters } from "../monsters/useMonsters.ts";
import { SaveInvite } from "../saves/SaveInvite.tsx";
import { SaveStatusChip } from "../saves/SaveStatusChip.tsx";
import { progressKeyOf, type ProgressAliases } from "../state/feature-progress.ts";
import type { Filters } from "../state/preferences.ts";
import { progressOf, type Progress } from "../state/progress-model.ts";
import { MapFilters } from "./MapFilters.tsx";
import { MonsterFilters } from "./MonsterFilters.tsx";
import { RegionCompletion } from "./RegionCompletion.tsx";

const regionFeatureCounts = memoize((features: ReadonlyArray<Feature>) =>
  memoize((filters: Filters) =>
    memoize((progress: Progress) =>
      memoize((aliases: ProgressAliases) =>
        countFeatures(features, filters, (id) => progressOf(progress, progressKeyOf(aliases, id))),
      ),
    ),
  ),
);

export function FiltersTab(props: {
  readonly region: RegionId;
  readonly features: ReadonlyArray<Feature>;
  readonly filters: Filters;
  readonly progress: Progress;
  readonly progressAliases: ProgressAliases;
  readonly legend: LegendFile | undefined;
  readonly strings: StringsFile | undefined;
  readonly art: PinArtSet | undefined;
  readonly quests: QuestIndex | undefined;
  readonly catalog: CatalogFilterState;
  readonly monsters: Monsters;
  readonly onResetCatalog: () => void;
  readonly onHideCatalog: () => void;
  readonly onOpenProgress: () => void;
  readonly drawnFor?:
    | ((shown: ReadonlyMap<InteriorId, number>) => {
        readonly visible: number;
        readonly total: number;
      })
    | undefined;
}): ReactNode {
  const counts = regionFeatureCounts(props.features)(props.filters)(props.progress)(
    props.progressAliases,
  );
  // The chip while a save source exists, else the invitation to link one; both open Your
  // progress, which has no button of its own (docs/ui.md 6.24).
  const status = (
    <>
      <SaveStatusChip onOpenSettings={props.onOpenProgress} />
      <SaveInvite onOpenSettings={props.onOpenProgress} />
    </>
  );
  return (
    <WithShownLevels>
      {(shown) => (
        <MapFilters
          legend={props.legend}
          strings={props.strings}
          counts={counts}
          art={props.art}
          quests={props.quests}
          status={status}
          catalog={props.catalog}
          monsters={<MonsterFilters monsters={props.monsters} strings={props.strings} />}
          summary={
            <RegionCompletion region={props.region} legend={props.legend} strings={props.strings} />
          }
          onResetCatalog={props.onResetCatalog}
          onHideCatalog={props.onHideCatalog}
          {...(props.drawnFor === undefined ? {} : { drawn: props.drawnFor(shown) })}
        />
      )}
    </WithShownLevels>
  );
}
