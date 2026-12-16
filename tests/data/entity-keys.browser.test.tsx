import { RegistryContext, useAtomValue } from "@effect/atom-react";
import { AtomRegistry } from "effect/reactivity";
import { afterEach, expect, onTestFinished, test, vi } from "vitest";
import { page } from "vitest/browser";
import { render } from "vitest-browser-react";
import { activeLocaleAtom } from "../../src/data/atlas-data.ts";
import { publishedSlugsAtom, useEntityKeys } from "../../src/seo/entity-keys.ts";
import { slugsUrl } from "../../src/seo/shards.ts";
import { requestedUrls, serve } from "../browser.ts";
import { CATALOG_FILES } from "../agent/fixture.ts";
import { holdFile } from "../saves/save-fixture.ts";
import { locale } from "./atlas-data-fixture.ts";

const SLUGS = slugsUrl(import.meta.env.BASE_URL);

function Keys(props: { readonly label: string }) {
  const keys = useEntityKeys("items", true);
  const key = keys?.byId.get("9000702");
  const lang = useAtomValue(activeLocaleAtom);
  return <p lang={lang}>{`${props.label}: ${key ?? "none"}`}</p>;
}

const readers = (registry: AtomRegistry.AtomRegistry, count: 1 | 2) => (
  <RegistryContext.Provider value={registry}>
    <Keys label="first" />
    {count === 2 ? <Keys label="second" /> : null}
  </RegistryContext.Provider>
);

afterEach(() => {
  vi.restoreAllMocks();
});

test("two readers share the published keys without loading the English fallback", async () => {
  const fetch = serve({ [SLUGS]: { items: { "9000702": "published-sword" }, bestiary: {} } });
  const registry = AtomRegistry.make();
  const screen = await render(readers(registry, 1));
  await expect.element(page.getByText("first: items/published-sword")).toBeVisible();
  await screen.rerender(readers(registry, 2));
  await expect.element(page.getByText("second: items/published-sword")).toBeVisible();
  expect(requestedUrls(fetch)).toEqual([SLUGS]);
});

// The lazy entry dialog can mount after the first reader has already fallen back to English.
test("a reader that mounts after the slugs failed keeps the English names known to the others", async () => {
  const fetch = serve(CATALOG_FILES);
  const registry = AtomRegistry.make();
  const seen: Array<string> = [];
  const screen = await render(readers(registry, 1));
  const observer = new MutationObserver(() => {
    seen.push(screen.container.textContent);
  });
  observer.observe(screen.container, { subtree: true, characterData: true, childList: true });
  onTestFinished(() => {
    observer.disconnect();
  });
  await expect.element(page.getByText("first: items/fixture-sword")).toBeVisible();
  expect(requestedUrls(fetch).filter((url) => url === SLUGS)).toHaveLength(2);
  const shown = seen.length;
  await screen.rerender(readers(registry, 2));
  await expect.element(page.getByText("second: items/fixture-sword")).toBeVisible();
  await expect.poll(() => requestedUrls(fetch).filter((url) => url === SLUGS)).toHaveLength(4);
  await expect.poll(() => registry.get(publishedSlugsAtom).waiting).toBe(false);
  expect(seen.slice(shown).filter((text) => text.includes("first: none"))).toEqual([]);
});

test("a recovered slug book replaces the English keys even after a language switch", async () => {
  const fetch = serve(CATALOG_FILES);
  const registry = AtomRegistry.make();
  const screen = await render(readers(registry, 1));
  await expect.element(page.getByText("first: items/fixture-sword")).toBeVisible();
  const answer = holdFile(fetch, SLUGS);
  await screen.rerender(readers(registry, 2));
  await expect.poll(() => registry.get(publishedSlugsAtom).waiting).toBe(true);
  registry.set(activeLocaleAtom, locale("ru"));
  await expect.element(page.getByText("first: items/fixture-sword")).toHaveAttribute("lang", "ru");
  await expect.element(page.getByText("second: items/fixture-sword")).toBeVisible();
  answer(Response.json({ items: { "9000702": "published-sword" }, bestiary: {} }));
  await expect.element(page.getByText("first: items/published-sword")).toBeVisible();
  await expect.element(page.getByText("second: items/published-sword")).toBeVisible();
});
