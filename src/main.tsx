// `effect/reactivity` is marked unstable by Effect.
// @effect-diagnostics unstableApiUsage:off
import { AtomRegistry } from "effect/reactivity";
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { App } from "./App.tsx";
import { createAppRouter } from "./router.tsx";

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <App router={createAppRouter()} registry={AtomRegistry.make()} />
  </StrictMode>,
);
