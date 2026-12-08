import { RouterProvider } from "@tanstack/react-router";
import { Suspense } from "react";
import "./i18n/i18n.ts";
import type { createAppRouter } from "./router.tsx";

export function App({ router }: { router: ReturnType<typeof createAppRouter> }) {
  return (
    <Suspense fallback={null}>
      <RouterProvider router={router} />
    </Suspense>
  );
}
