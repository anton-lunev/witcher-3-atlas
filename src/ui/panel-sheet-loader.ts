import type { ComponentType } from "react";
import type { PanelSheetProps } from "./PanelSheet.tsx";

let loaded: ComponentType<PanelSheetProps> | undefined;
let pending: Promise<ComponentType<PanelSheetProps>> | undefined;

export function getLoadedPanelSheet(): ComponentType<PanelSheetProps> | undefined {
  return loaded;
}

// Preloaded with the region route below 64 rem so phones never suspend mid-render, while desktops
// never fetch the drawer chunk.
export function loadPanelSheet(): Promise<ComponentType<PanelSheetProps>> {
  return (pending ??= import("./PanelSheet.tsx").then((mod) => {
    loaded = mod.PanelSheet;
    return mod.PanelSheet;
  }));
}
