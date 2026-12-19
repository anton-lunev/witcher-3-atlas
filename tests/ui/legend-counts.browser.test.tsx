import { RegistryContext, useAtomValue } from "@effect/atom-react";
import { AtomRegistry } from "effect/reactivity";
import { Suspense } from "react";
import { beforeEach, expect, test } from "vitest";
import { page } from "vitest/browser";
import { render } from "vitest-browser-react";
import "../../src/index.css";
import type { Feature } from "../../src/data/schema.ts";
import i18n from "../../src/i18n/i18n.ts";
import { countFeatures } from "../../src/map/filters.ts";
import type { PinArtSet } from "../../src/map/pin-art.ts";
import { filtersAtom } from "../../src/state/preferences.ts";
import { CompletionMeter } from "../../src/ui/CompletionMeter.tsx";
import { MapFilters } from "../../src/ui/MapFilters.tsx";
import { pinArtSet } from "../browser.ts";
import { feature } from "../builders.ts";

const FEATURES = [
  feature("a", "RoadSign"),
  ...Array.from({ length: 12 }, (_, index) => feature(`b${index}`, "Harbor")),
  ...Array.from({ length: 123 }, (_, index) => feature(`n${index}`, "NoticeBoard")),
  feature("c", "Whetstone"),
  feature("d", "Rift"),
  feature("f", "Entrance", 0, 0, { expansion: "hearts-of-stone" }),
];

function Harness(props: {
  readonly art: PinArtSet;
  readonly found?: ((id: Feature["id"]) => boolean) | undefined;
}) {
  const filters = useAtomValue(filtersAtom);
  return (
    <MapFilters
      counts={countFeatures(FEATURES, filters, props.found)}
      art={props.art}
      legend={undefined}
      strings={undefined}
      summary={
        <CompletionMeter label="Region completion" caption="Completion" found={3} total={140} />
      }
    />
  );
}

let art: PinArtSet;

beforeEach(async () => {
  localStorage.clear();
  await page.viewport(1440, 900);
  art = await pinArtSet(["RoadSign", "Harbor", "NoticeBoard", "Whetstone", "Rift", "Entrance"]);
});

const renderLegend = async (found?: (id: Feature["id"]) => boolean) => {
  await render(
    <Suspense fallback={null}>
      <RegistryContext.Provider value={AtomRegistry.make()}>
        <Harness art={art} found={found} />
      </RegistryContext.Provider>
    </Suspense>,
  );
  await expect
    .poll(() => document.querySelectorAll('[data-part="label"]').length)
    .toBeGreaterThan(5);
};

test("with a save's marks a row's count reads found / total", async () => {
  // FEATURES lists one road sign and 12 harbours before the notice boards.
  const marked = new Set(FEATURES.slice(13, 113).map(({ id }) => id));
  await renderLegend((id) => marked.has(id));
  const counts = [...document.querySelectorAll('[data-part="label"]')].map(
    (label) => label.nextElementSibling?.textContent,
  );
  expect(counts).toContain("100 / 123");
});

test("View opens its check rows, then Show all, Hide all and Reset filters", async () => {
  await renderLegend();
  const trigger = page.getByRole("button", { name: i18n.t("filters.viewOptions"), exact: true });
  await trigger.click();
  const panel = page.getByRole("dialog", { name: i18n.t("filters.viewOptions") });
  await expect.element(panel).toBeVisible();
  expect(panel.element().querySelectorAll("label").length).toBeGreaterThan(0);
  const commands = [...panel.element().querySelectorAll("button:not([role=checkbox])")];
  expect(commands.map((command) => command.textContent)).toEqual([
    i18n.t("filters.showAll"),
    i18n.t("filters.hideAll"),
    i18n.t("filters.reset"),
  ]);
});
