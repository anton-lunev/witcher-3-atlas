import { RegistryContext } from "@effect/atom-react";
import { RouterProvider } from "@tanstack/react-router";
import type { AtomRegistry } from "effect/reactivity";
import { Suspense } from "react";
import "./i18n/i18n.ts";
import type { createAppRouter } from "./router.tsx";
import { ShortcutsProvider } from "./shortcuts/ShortcutsProvider.tsx";

export function App({
  router,
  registry,
}: {
  router: ReturnType<typeof createAppRouter>;
  registry: AtomRegistry.AtomRegistry;
}) {
  return (
    <RegistryContext.Provider value={registry}>
      <ShortcutsProvider>
        <Suspense fallback={null}>
          <RouterProvider router={router} />
        </Suspense>
      </ShortcutsProvider>
    </RegistryContext.Provider>
  );
}
