import { RegistryContext } from "@effect/atom-react";
import { RouterProvider } from "@tanstack/react-router";
import { RouterClient } from "@tanstack/react-router/ssr/client";
import type { AtomRegistry } from "effect/reactivity";
import { Suspense } from "react";
import "./i18n/i18n.ts";
import type { createAppRouter } from "./router.tsx";

export function App({
  router,
  registry,
  hydrate = false,
}: {
  router: ReturnType<typeof createAppRouter>;
  registry: AtomRegistry.AtomRegistry;
  // Over prerendered markup: `RouterClient` restores the server's matches before it renders.
  hydrate?: boolean;
}) {
  return (
    <RegistryContext.Provider value={registry}>
      <Suspense fallback={null}>
        {hydrate ? <RouterClient router={router} /> : <RouterProvider router={router} />}
      </Suspense>
    </RegistryContext.Provider>
  );
}
