import type { Camera } from "../map/camera.ts";
import { DEFAULT_VIEW } from "../scene/view.ts";
import { regionName, textOf } from "./names.ts";
import type { AtlasEntry, StringsFile, WorldHub } from "./schema.ts";

type Region = AtlasEntry["regions"][number];

export interface WorldPlace {
  readonly key: string;
  readonly region: Region["id"];
  readonly hub: WorldHub | undefined;
  readonly search: Partial<Camera> & { readonly tilt?: number };
  readonly name: string;
}

// The hubs top to bottom, so the tab order follows the map, then the regions without a hub.
export function worldPlaces(
  hubs: ReadonlyArray<WorldHub>,
  regions: ReadonlyArray<Region>,
  strings: StringsFile | undefined,
  preferScene = false,
): Array<WorldPlace> {
  const mode = (region: Region) =>
    preferScene && region.scene !== undefined ? { tilt: DEFAULT_VIEW.tilt } : {};
  const shown = hubs
    .flatMap((hub) => {
      const region = regions.find((candidate) => candidate.id === hub.region);
      return region === undefined
        ? []
        : [
            {
              key: hub.hub,
              region: region.id,
              hub,
              search: { ...hub.camera, ...mode(region) },
              name: textOf(strings, hub.nameStringId) ?? regionName(region, strings),
            },
          ];
    })
    .toSorted((a, b) => a.hub.rest.box[1] - b.hub.rest.box[1]);
  const others = regions
    .filter((region) => !shown.some((place) => place.region === region.id))
    .map((region) => ({
      key: region.id,
      region: region.id,
      hub: undefined,
      search: mode(region),
      name: regionName(region, strings),
    }));
  return [...shown, ...others];
}
