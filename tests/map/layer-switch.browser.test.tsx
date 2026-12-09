import { Schema } from "effect";
import { Suspense } from "react";
import { expect, test } from "vitest";
import { page } from "vitest/browser";
import { render } from "vitest-browser-react";
import { RegionManifest } from "../../src/data/schema.ts";
import en from "../../src/i18n/locales/en/ui.json" with { type: "json" };
import { LayerSwitch } from "../../src/map/LayerSwitch.tsx";
import { layerOf, manifestOf } from "../browser.ts";
import "../../src/i18n/i18n.ts";

const MANIFEST = Schema.decodeUnknownSync(RegionManifest)(
  manifestOf("fixture-land", [layerOf("regional"), layerOf("outdoor")]),
);

test("two switches on one page are two radio groups", async () => {
  await render(
    <Suspense fallback={null}>
      <LayerSwitch manifest={MANIFEST} value="regional" onChange={() => {}} />
      <LayerSwitch manifest={MANIFEST} value="outdoor" onChange={() => {}} />
    </Suspense>,
  );
  const regional = page.getByRole("radio", { name: en.map.layer.regional });
  const outdoor = page.getByRole("radio", { name: en.map.layer.outdoor });
  await expect.element(regional.nth(0)).toBeChecked();
  await expect.element(outdoor.nth(1)).toBeChecked();
});
