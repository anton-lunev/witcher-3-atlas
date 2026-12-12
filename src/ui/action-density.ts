import { createContext } from "react";
import type { CONTROL_DENSITY } from "./classes.ts";

// An action row's density reaches its buttons, found toggle and guide links, so no call site sets
// their padding (docs/ui.md §6.8, Actions).
export type ActionDensity = keyof typeof CONTROL_DENSITY;
export const ActionDensityContext = createContext<ActionDensity>("default");
