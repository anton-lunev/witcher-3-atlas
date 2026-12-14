import { createContext } from "react";
import type { RegionId, StringId } from "../data/schema.ts";

// The region page's region and its way to the same selection in another region; undefined
// outside a region page, where a selected row has no line under it (docs/ui.md 6.25, Where else).
export const RowPlace = createContext<
  | {
      readonly region: RegionId;
      readonly learned: ReadonlySet<StringId> | undefined;
      readonly onRegion: (region: RegionId) => void;
      readonly onArrival: (button: HTMLButtonElement) => void;
    }
  | undefined
>(undefined);
