import "./index.css";
import { AtomRegistry } from "effect/reactivity";
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { App } from "./App.tsx";
import { i18nReady } from "./i18n/i18n.ts";
import { applyLocale } from "./i18n/switch-locale.ts";
import { createAppRouter } from "./router.tsx";
import { localeAtom, migrateJournalKey } from "./state/preferences.ts";

const registry = AtomRegistry.make();
// The stored or detected locale, its face and its strings before the first render.
await i18nReady;
await applyLocale(registry, registry.get(localeAtom));

// Storage that refuses access (a blocked site) leaves the old key as it is.
try {
  migrateJournalKey(localStorage);
} catch {}

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <App router={createAppRouter()} registry={registry} />
  </StrictMode>,
);

// After the first render: the bridge finds the components already on the page, stays out of the
// first download, and a failure to register its tools cannot stop the app from rendering.
void import("./agent.ts");
