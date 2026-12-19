import { RegistryContext } from "@effect/atom-react";
import { use, useEffect, useState } from "react";

export type SaveUi = typeof import("./lazy-save-ui.ts");

let loaded: SaveUi | undefined;
let loading: Promise<SaveUi> | undefined;

export const loadSaveUi = (): Promise<SaveUi> => {
  loading ??= import("./lazy-save-ui.ts")
    .then((mod) => {
      loaded = mod;
      return mod;
    })
    .catch((cause: unknown) => {
      loading = undefined;
      throw cause;
    });
  return loading;
};

// Loads the save UI chunk on demand and holds folderStatusAtom mounted before consumers render, so
// AtomRegistry does not dispose folderRuntime between useSyncExternalStore snapshot and subscribe.
export function useSaveUi(active: boolean): SaveUi | undefined {
  const registry = use(RegistryContext);
  const [ui, setUi] = useState<SaveUi | undefined>(undefined);
  useEffect(() => {
    if (!active) return;
    let mounted = true;
    let unmount: (() => void) | undefined;
    const ready = (mod: SaveUi): void => {
      if (!mounted) return;
      unmount = registry.mount(mod.folderStatusAtom);
      setUi(mod);
    };
    if (loaded !== undefined) ready(loaded);
    else void loadSaveUi().then(ready);
    return () => {
      mounted = false;
      unmount?.();
    };
  }, [active, registry]);
  return active ? ui : undefined;
}
