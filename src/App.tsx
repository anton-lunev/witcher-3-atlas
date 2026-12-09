// `@effect/atom-react` and `effect/reactivity` are marked unstable by Effect.
// @effect-diagnostics unstableApiUsage:off
import { RegistryContext } from "@effect/atom-react";
import { RouterProvider } from "@tanstack/react-router";
import type { AtomRegistry } from "effect/reactivity";
import { Suspense } from "react";
import "./i18n/i18n.ts";
import type { createAppRouter } from "./router.tsx";

export function App({
  router,
  registry,
}: {
  router: ReturnType<typeof createAppRouter>;
  registry: AtomRegistry.AtomRegistry;
}) {
  return (
    <RegistryContext.Provider value={registry}>
      <Suspense fallback={null}>
        <RouterProvider router={router} />
      </Suspense>
    </RegistryContext.Provider>
  );
}
