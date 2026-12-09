import "./index.css";
import "./agent.ts";
import { AtomRegistry } from "effect/reactivity";
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { App } from "./App.tsx";
import { loadLocaleFont } from "./fonts.ts";
import i18n, { i18nReady } from "./i18n/i18n.ts";
import { createAppRouter } from "./router.tsx";

// i18next settles its language after `init` has run, so the face waits for it.
await i18nReady;
await loadLocaleFont(i18n.language);

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <App router={createAppRouter()} registry={AtomRegistry.make()} />
  </StrictMode>,
);
