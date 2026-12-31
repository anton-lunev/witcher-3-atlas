import type { BrowseFilters } from "./browse.ts";

// The initial URL and preferences need these before the inventory browser loads.
export const MAP_ITEMS_MAX = 100;
export const ALL_CATEGORIES = "all";
export const NO_FILTERS: BrowseFilters = {
  text: "",
  category: ALL_CATEGORIES,
  quality: "any",
  expansion: "all",
  sort: "level",
};
