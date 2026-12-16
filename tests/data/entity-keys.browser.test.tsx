import { RegistryContext } from "@effect/atom-react";
import { AtomRegistry } from "effect/reactivity";
import { expect, onTestFinished, test } from "vitest";
import { page } from "vitest/browser";
import { render } from "vitest-browser-react";
import { publishedSlugsAtom, useEntityKeys } from "../../src/seo/entity-keys.ts";
import { slugsUrl } from "../../src/seo/shards.ts";
import { requestedUrls, serve } from "../browser.ts";
import { CATALOG_FILES } from "../agent/fixture.ts";

const SLUGS = slugsUrl(import.meta.env.BASE_URL);

function Keys(props: { readonly label: string }) {
  const keys = useEntityKeys("items", true);
  return <p>{`${props.label}: ${keys === undefined ? "none" : "known"}`}</p>;
}

// An entry dialog commits after its lazy module loads, so its reader can mount after the slugs
// failed; the refresh that mount starts must not take the English names from a shown entry.
test("a reader that mounts after the slugs failed keeps the English names known to the others", async () => {
  const fetch = serve(CATALOG_FILES);
  const registry = AtomRegistry.make();
  const seen: Array<string> = [];
  const screen = await render(
    <RegistryContext.Provider value={registry}>
      <Keys label="first" />
    </RegistryContext.Provider>,
  );
  const observer = new MutationObserver(() => {
    seen.push(screen.container.textContent);
  });
  observer.observe(screen.container, { subtree: true, characterData: true, childList: true });
  onTestFinished(() => {
    observer.disconnect();
  });
  await expect.element(page.getByText("first: known")).toBeVisible();
  // The slugs file failed after its one retry.
  expect(requestedUrls(fetch).filter((url) => url === SLUGS)).toHaveLength(2);
  const shown = seen.length;
  await screen.rerender(
    <RegistryContext.Provider value={registry}>
      <Keys label="first" />
      <Keys label="second" />
    </RegistryContext.Provider>,
  );
  await expect.element(page.getByText("second: known")).toBeVisible();
  // The second reader's mount asks for the slugs again, and that request fails again.
  await expect.poll(() => requestedUrls(fetch).filter((url) => url === SLUGS)).toHaveLength(4);
  await expect.poll(() => registry.get(publishedSlugsAtom).waiting).toBe(false);
  expect(seen.slice(shown).filter((text) => text.includes("first: none"))).toEqual([]);
});
