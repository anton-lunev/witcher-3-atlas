import { createContext } from "react";

// An action row's density reaches its buttons, found toggle and guide links, so no call site sets
// their padding (docs/ui.md §6.8, Actions).
export type ActionDensity = "default" | "compact";
export const ActionDensityContext = createContext<ActionDensity>("default");
