import { RegistryContext } from "@effect/atom-react";
import { RouterProvider } from "@tanstack/react-router";
import { RouterClient } from "@tanstack/react-router/ssr/client";
import type { AtomRegistry } from "effect/reactivity";
import { Suspense, useEffect } from "react";
import "./i18n/i18n.ts";
import { applyLocale } from "./i18n/switch-locale.ts";
import type { createAppRouter } from "./router.tsx";
import { siteAtom } from "./seo/page-atoms.ts";
import { splitLocale } from "./seo/site.ts";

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
  useEffect(() => {
    let language = document.documentElement.lang;
    return router.history.subscribe(({ action, location }) => {
      const split = splitLocale(location.pathname, registry.get(siteAtom));
      if (split === undefined || split.lang === language) return;
      language = split.lang;
      if (action.type !== "PUSH" && action.type !== "REPLACE")
        void applyLocale(registry, split.lang).catch(() => window.location.reload());
    });
  }, [router, registry]);
  return (
    <RegistryContext.Provider value={registry}>
      <Suspense fallback={null}>
        {hydrate ? <RouterClient router={router} /> : <RouterProvider router={router} />}
      </Suspense>
    </RegistryContext.Provider>
  );
}
