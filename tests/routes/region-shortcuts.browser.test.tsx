import { HotkeysProvider } from "@tanstack/react-hotkeys";
import { AtomRegistry } from "effect/reactivity";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { page, userEvent } from "vitest/browser";
import { render } from "vitest-browser-react";
import { App } from "../../src/App.tsx";
import type { InteriorIndex } from "../../src/data/schema.ts";
import en from "../../src/i18n/locales/en/ui.json" with { type: "json" };
import { createAppRouter } from "../../src/router.tsx";
import { layerOf, manifestOf, quiet, recordImages, serve } from "../browser.ts";
import { featureJson } from "../builders.ts";
import { Registrations, resetHotkeys } from "../hotkeys.tsx";
import { field, restoreUrl, saveUrl, showing } from "../open-app.ts";

const MOUTH = "fixture-land/Entrance/fixture_cave_mouth";
const DOOR = "fixture-land/Entrance/fixture_house_door";
const manifest = manifestOf("fixture-land", [
  { ...layerOf("regional"), resolutions: [1, 0.5] },
  { ...layerOf("outdoor"), resolutions: [1, 0.5] },
]);
// Only the floor order matters here. Tests for the pictures and footprint geometry live with interiors.
const house: typeof InteriorIndex.Encoded = {
  region: "fixture-land",
  interiors: [
    {
      id: "house",
      kind: "component",
      tags: [],
      position: { x: -100, y: -150, z: 21 },
      expansion: "base",
      floors: [1, 2].map((number) => ({
        id: `house.${number}`,
        name: `fixture_house_${number}`,
        centre: { x: -100, y: -150 },
        yaw: 90,
        metresPerPixel: 0.125,
        footprint: [],
        minZ: 20 + number,
        maxZ: 21 + number,
      })),
      entrances: [
        {
          featureId: DOOR,
          floorId: "house.1",
          position: { x: -100, y: -152, z: 21 },
          link: "inside",
          distance: 0,
        },
      ],
      source: {
        bundle: "startup.bundle",
        depotPath: "levels/fixture_land/a.w2l",
        recordIndex: 1,
        contentHash: "0123456789abcdef",
      },
      evidence: { placement: "component-position", footprint: "stored", entrances: "position" },
    },
  ],
};
const FILES: Readonly<Record<string, unknown>> = {
  "/atlas.json": {
    schemaVersion: 1,
    gameBuild: "0.0.0.1",
    regions: [
      {
        id: "fixture-land",
        manifest: "data/regions/fixture-land/manifest.aaaaaaaaaaaaaaaa.json",
        nameStringIds: ["9000000"],
      },
    ],
    locales: [{ tag: "en", table: "en", strings: "data/strings/en.cccccccccccccccc.json" }],
    coverage: "data/coverage.dddddddddddddddd.json",
    legend: "data/legend.eeeeeeeeeeeeeeee.json",
  },
  "/data/regions/fixture-land/manifest.aaaaaaaaaaaaaaaa.json": {
    ...manifest,
    files: { ...manifest.files, interiors: "interiors.9999999999999999.json" },
  },
  "/data/regions/fixture-land/features.0000000000000000.json": {
    region: "fixture-land",
    features: [
      featureJson("fixture_crossing", "RoadSign", 100, 50, { nameStringId: "9000001" }),
      featureJson("fixture_cave_mouth", "Entrance", -108, -100),
      featureJson("fixture_house_door", "Entrance", -100, -152, { z: 21 }),
    ],
  },
  "/data/regions/fixture-land/interiors.9999999999999999.json": house,
  "/data/legend.eeeeeeeeeeeeeeee.json": {
    pinTypes: [{ pinType: "Entrance", nameStringId: "9000200" }, { pinType: "RoadSign" }],
    categories: [
      { id: "general" },
      { id: "exploration" },
      { id: "buffs" },
      { id: "other" },
      { id: "hidden" },
    ],
  },
  "/data/strings/en.cccccccccccccccc.json": {
    locale: "en",
    strings: { "9000000": "Fixture Land", "9000001": "Fixture Crossing", "9000200": "Entrance" },
  },
};

beforeEach(async () => {
  saveUrl();
  localStorage.clear();
  await page.viewport(1280, 800);
  serve(FILES);
  recordImages();
});
afterEach(async () => {
  await resetHotkeys();
  vi.restoreAllMocks();
  restoreUrl();
  await page.viewport(414, 896);
});

const param = (name: string): string | null => new URLSearchParams(location.search).get(name);
const card = () => page.getByRole("region", { name: en.feature.card });

const mount = (url: string) => {
  history.replaceState(null, "", url);
  return render(
    <HotkeysProvider defaultOptions={{ platform: "windows" }}>
      <App router={createAppRouter()} registry={AtomRegistry.make()} />
      <Registrations />
    </HotkeysProvider>,
  );
};
/** Waits for the pins and for the map to settle before pressing keys. */
const open = async (url: string): Promise<void> => {
  await mount(url);
  await expect.element(showing(3, 3)).toBeVisible();
  await quiet();
};
const registrations = () => page.getByTestId("registrations");

const layerSwitch = () => page.getByRole("group", { name: en.map.layerSwitch });
const blur = (): void => {
  if (document.activeElement instanceof HTMLElement) document.activeElement.blur();
};
const registered = (on: ReadonlyArray<string>): string =>
  ["close", "filters", "floorDown", "floorUp", "help", "layer", "search", "searchPalette"]
    .map((id) => `${id}:${on.includes(id) ? "on" : "off"}`)
    .join(",");
const UNLESS_FLOORS = ["filters", "help", "layer", "search", "searchPalette"];

test("/ and Ctrl+K go to the search field, and keys typed there stay text", async () => {
  await open("/fixture-land?x=-100&y=-150&res=0.5");
  await userEvent.keyboard("/");
  await expect.element(field()).toHaveFocus();
  await expect.element(field()).toHaveValue("");
  await userEvent.keyboard("l?f");
  await expect.element(field()).toHaveValue("l?f");
  await expect.element(page.getByRole("dialog")).not.toBeInTheDocument();
  expect(param("layer")).toBeNull();
  blur();
  await userEvent.keyboard("{Control>}k{/Control}");
  await expect.element(field()).toHaveFocus();
});

test("L switches to the next layer and replaces the history entry", async () => {
  await open("/fixture-land?x=-100&y=-150&res=0.5");
  const entries = history.length;
  await userEvent.keyboard("l");
  await expect.poll(() => param("layer")).toBe("outdoor");
  await expect.element(layerSwitch().getByRole("status")).toHaveTextContent(en.map.layer.outdoor);
  await userEvent.keyboard("l");
  await expect.poll(() => param("layer")).toBe("regional");
  expect(history.length).toBe(entries);
});

test("on a phone F opens and closes the filter panel, and Escape closes the card first, then the panel", async () => {
  await page.viewport(390, 844);
  await mount(`/fixture-land?x=-108&y=-100&res=0.5&sel=${MOUTH}`);
  await expect.element(card()).toBeVisible();
  const button = page.getByRole("button", { name: en.filters.heading });
  await expect.element(button).toHaveAttribute("aria-keyshortcuts", "F");
  await userEvent.keyboard("f");
  await expect.element(button).toHaveAttribute("aria-expanded", "true");
  await userEvent.keyboard("f");
  await expect.element(button).toHaveAttribute("aria-expanded", "false");
  await userEvent.keyboard("f");
  await expect.element(button).toHaveAttribute("aria-expanded", "true");
  await userEvent.keyboard("{Escape}");
  await expect.element(card()).not.toBeInTheDocument();
  await expect.poll(() => param("sel")).toBeNull();
  await expect.element(button).toHaveAttribute("aria-expanded", "true");
  await userEvent.keyboard("{Escape}");
  await expect.element(button).toHaveAttribute("aria-expanded", "false");
  await expect.element(registrations()).toHaveTextContent(registered(UNLESS_FLOORS));
});

test("[ and ] change the floor in the URL and stop at the ends", async () => {
  await open(`/fixture-land?x=-100&y=-150&res=0.5&sel=${DOOR}&floor=house.1`);
  await expect
    .element(registrations())
    .toHaveTextContent(registered(["close", "floorUp", ...UNLESS_FLOORS]));
  const entries = history.length;
  await userEvent.keyboard("]");
  await expect.poll(() => param("floor")).toBe("house.2");
  await expect
    .element(registrations())
    .toHaveTextContent(registered(["close", "floorDown", ...UNLESS_FLOORS]));
  await userEvent.keyboard("]");
  expect(param("floor")).toBe("house.2");
  await userEvent.keyboard("[[");
  await expect.poll(() => param("floor")).toBe("house.1");
  await userEvent.keyboard("[[");
  expect(param("floor")).toBe("house.1");
  expect(history.length).toBe(entries);
  expect(param("sel")).toBe(DOOR);
});

test("? lists every shortcut, and Escape closes only the list", async () => {
  await open(`/fixture-land?x=-108&y=-100&res=0.5&sel=${MOUTH}`);
  const map = page.getByRole("application", { name: en.map.label });
  map.element().focus();
  await userEvent.keyboard("?");
  const help = page.getByRole("dialog", { name: en.shortcuts.heading });
  await expect.element(help).toBeVisible();
  expect([...help.element().querySelectorAll("kbd")].map((key) => key.textContent)).toEqual([
    "/",
    "Ctrl+K",
    "Esc",
    "L",
    "F",
    "[",
    "]",
    "?",
  ]);
  await userEvent.keyboard("{Escape}");
  await expect.element(page.getByRole("dialog")).not.toBeInTheDocument();
  await expect.element(map).toHaveFocus();
  expect(param("sel")).toBe(MOUTH);
});

test("turning single-key shortcuts off keeps Ctrl+K and Escape, and the controls name only those", async () => {
  await open(`/fixture-land?x=-108&y=-100&res=0.5&sel=${MOUTH}`);
  const helpButton = page.getByRole("button", { name: en.shortcuts.open });
  await helpButton.click();
  const box = page.getByRole("checkbox", { name: en.shortcuts.singleKeys });
  await box.click();
  await expect.element(box).not.toBeChecked();
  expect(localStorage.getItem("atlas.singleKeyShortcuts")).toBe("false");
  await page
    .getByRole("dialog", { name: en.shortcuts.heading })
    .getByRole("button", { name: en.shortcuts.closeDialog })
    .click();
  await expect.element(page.getByRole("dialog")).not.toBeInTheDocument();
  await expect.element(helpButton).toHaveFocus();
  await expect.element(field()).toHaveAttribute("aria-keyshortcuts", "Control+K");
  expect(layerSwitch().element().hasAttribute("aria-keyshortcuts")).toBe(false);
  blur();
  await userEvent.keyboard("/l?");
  await expect.element(field()).not.toHaveFocus();
  await expect.element(page.getByRole("dialog")).not.toBeInTheDocument();
  expect(param("layer")).toBeNull();
  await userEvent.keyboard("{Control>}k{/Control}");
  await expect.element(field()).toHaveFocus();
  blur();
  await userEvent.keyboard("{Escape}");
  await expect.poll(() => param("sel")).toBeNull();
});

test("a stored choice of off is read when the page opens", async () => {
  localStorage.setItem("atlas.singleKeyShortcuts", "false");
  await open("/fixture-land?x=-100&y=-150&res=0.5");
  await expect.element(field()).toHaveAttribute("aria-keyshortcuts", "Control+K");
  expect(layerSwitch().element().hasAttribute("aria-keyshortcuts")).toBe(false);
});

test("each shortcut is registered once, and the controls name their keys", async () => {
  await open(`/fixture-land?x=-108&y=-100&res=0.5&sel=${MOUTH}`);
  await expect.element(registrations()).toHaveTextContent(registered(["close", ...UNLESS_FLOORS]));
  await expect.element(field()).toHaveAttribute("aria-keyshortcuts", "/ Control+K");
  await expect
    .element(page.getByRole("button", { name: en.shortcuts.open }))
    .toHaveAttribute("aria-keyshortcuts", "?");
  await expect.element(layerSwitch()).toHaveAttribute("aria-keyshortcuts", "L");
});
