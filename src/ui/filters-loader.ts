import type { FiltersTab } from "./FiltersTab.tsx";

type FiltersModule = { readonly FiltersTab: typeof FiltersTab };

let loaded: FiltersModule | undefined;
let pending: Promise<FiltersModule> | undefined;

export function getLoadedFiltersTab(): FiltersModule | undefined {
  return loaded;
}

// Preloaded with the region route at 90 rem+ where the desktop Filters panel opens on arrival.
export function loadFiltersTab(): Promise<FiltersModule> {
  return (pending ??= import("./FiltersTab.tsx").then(
    (mod) => {
      loaded = mod;
      return mod;
    },
    (cause: unknown) => {
      pending = undefined;
      throw cause;
    },
  ));
}
