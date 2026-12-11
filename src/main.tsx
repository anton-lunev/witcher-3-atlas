import "./index.css";
import { AtomRegistry } from "effect/reactivity";
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { App } from "./App.tsx";
import { loadLocaleFont } from "./fonts.ts";
import i18n, { i18nReady } from "./i18n/i18n.ts";
import { createAppRouter } from "./router.tsx";
import { migrateJournalKey } from "./state/preferences.ts";

// i18next settles its language after `init` has run, so the face waits for it.
await i18nReady;
await loadLocaleFont(i18n.language);

// Storage that refuses access (a blocked site) leaves the old key as it is.
try {
  migrateJournalKey(localStorage);
} catch {}

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <App router={createAppRouter()} registry={AtomRegistry.make()} />
  </StrictMode>,
);

// After the first render: the bridge finds the components already on the page, stays out of the
// first download, and a failure to register its tools cannot stop the app from rendering.
void import("./agent.ts");
