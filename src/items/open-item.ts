import { createContext } from "react";
import type { StringId } from "../data/schema.ts";

// The region page's item view opener; undefined outside a region page, where an item line offers
// no way to it.
export const OpenItem = createContext<((name: StringId) => void) | undefined>(undefined);
