import "./index.css";
import { Option, Schema } from "effect";
import { AtomRegistry } from "effect/reactivity";
import { StrictMode } from "react";
import { createRoot, hydrateRoot } from "react-dom/client";
import { App } from "./App.tsx";
import { RegionId } from "./data/schema.ts";
import { i18nReady } from "./i18n/i18n.ts";
import { applyLocale } from "./i18n/switch-locale.ts";
import { createAppRouter } from "./router.tsx";
import { seedAtom, siteAtom } from "./seo/page-atoms.ts";
import { PageSeed } from "./seo/page-data.ts";
import { bindServerEntry, releaseServerEntry } from "./seo/server-entry.ts";
import { rememberEntityRegion } from "./seo/site-rewrite.ts";
import {
  DEFAULT_SITE,
  ENTITY_TYPES,
  entityKey,
  localePrefix,
  parseEntityPath,
  splitLocale,
  type SiteConfig,
} from "./seo/site.ts";
import { prepareRegion } from "./ui/prepare.ts";
import { localeAtom, migrateJournalKey, removeRetiredKeys } from "./state/preferences.ts";

const SiteJson = Schema.fromJsonString(
  Schema.Struct({
    englishPrefix: Schema.Boolean,
    staticTypes: Schema.Array(Schema.Literals(ENTITY_TYPES)),
    workerTypes: Schema.Array(Schema.Literals(ENTITY_TYPES)),
  }),
);
const siteContent = document.querySelector<HTMLMetaElement>('meta[name="atlas-site"]')?.content;
const site: SiteConfig =
  siteContent === undefined
    ? DEFAULT_SITE
    : Option.getOrElse(Schema.decodeOption(SiteJson)(siteContent), () => DEFAULT_SITE);

// A prerendered page carries TanStack's dehydrated router: the app hydrates its markup. A host's
// fallback page served at another address (a development preview) is rendered afresh instead.
const canonical = document.querySelector<HTMLLinkElement>('link[rel="canonical"]')?.href;
const hydrating =
  "$_TSR" in window && canonical !== undefined && new URL(canonical).pathname === location.pathname;
const registry = AtomRegistry.make({ initialValues: [[siteAtom, site]] });

// A page's address names its language; only an unprefixed address the app renders itself (a
// development server) keeps the stored or detected one.
const split = splitLocale(location.pathname, site);
const named = split !== undefined && (hydrating || localePrefix(split.lang, site) !== "");
await i18nReady;
await applyLocale(registry, named ? split.lang : registry.get(localeAtom));

// Storage that refuses access (a blocked site) leaves the old keys as they are.
try {
  migrateJournalKey(localStorage);
  removeRetiredKeys(localStorage);
} catch {}

const decodeSeed = Schema.decodeOption(Schema.fromJsonString(PageSeed));
const router = createAppRouter({
  site,
  hydrate: (data) => {
    const seed = Option.getOrElse(decodeSeed(data.seed), (): PageSeed => ({}));
    registry.set(seedAtom, seed);
    if (seed.region === undefined) return;
    const address = parseEntityPath(location.pathname, site);
    prepareRegion(registry, Schema.decodeSync(RegionId)(seed.region), address?.type ?? "region");
    if (address !== undefined)
      rememberEntityRegion(entityKey(address.type, address.slug), seed.region);
  },
});

// The entry the page carries outside the root closes with its × or Escape until the app's own
// dialog replaces it, and goes whenever no entry is open.
bindServerEntry(() => {
  void router.navigate({
    to: ".",
    search: (prev: Record<string, unknown>) => ({ ...prev, entity: undefined }),
    replace: true,
  });
});
router.subscribe("onResolved", ({ toLocation }) => {
  if (!("entity" in toLocation.search) || toLocation.search.entity === undefined)
    releaseServerEntry();
});

const root = document.getElementById("root")!;
const app = (
  <StrictMode>
    <App router={router} registry={registry} hydrate={hydrating} />
  </StrictMode>
);
if (hydrating) hydrateRoot(root, app);
else createRoot(root).render(app);

if (import.meta.env.PROD && import.meta.env.MODE !== "test" && "serviceWorker" in navigator) {
  const register = () => {
    const workers = navigator.serviceWorker;
    if (!workers.controller) {
      // The first page fetched its region before the worker took control. Reuse the HTTP cache.
      workers.addEventListener(
        "controllerchange",
        () => {
          for (const { name } of performance.getEntriesByType("resource")) {
            const url = new URL(name);
            if (
              url.origin === location.origin &&
              /^\/(?:assets\/|data\/|pages\/|atlas\.json$)/u.test(url.pathname)
            )
              void fetch(url, { cache: "force-cache" }).catch(() => {});
          }
        },
        { once: true },
      );
    }
    void workers.register("/sw.js", { scope: "/" }).catch(() => {});
  };
  if (document.readyState === "complete") register();
  else window.addEventListener("load", register, { once: true });
}

// The bridge can discover mounted controls. Browsers without WebMCP cannot register its tools.
const context = "modelContext" in document ? document.modelContext : undefined;
if (
  typeof context === "object" &&
  context !== null &&
  "registerTool" in context &&
  typeof context.registerTool === "function"
) {
  const register = () => {
    void import("./agent.ts");
  };
  if (typeof requestIdleCallback === "function") requestIdleCallback(register, { timeout: 2000 });
  else setTimeout(register, 0);
}
