import { HotkeysProvider } from "@tanstack/react-hotkeys";
import { AtomRegistry } from "effect/reactivity";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { page, userEvent } from "vitest/browser";
import { render } from "vitest-browser-react";
import { App } from "../../src/App.tsx";
import en from "../../src/i18n/locales/en/ui.json" with { type: "json" };
import { createAppRouter } from "../../src/router.tsx";
import { CROSSING, DOOR, PLACES, param } from "../agent/fixture.ts";
import { fill, layerOf, manifestOf, settled, recordImages, serve } from "../browser.ts";
import { FIXTURE_INTERIORS, PICTURELESS_INTERIORS } from "../builders.ts";
import { resetHotkeys } from "../hotkeys.tsx";
import {
  card,
  field,
  historyIndex,
  levelButton,
  map,
  openApp,
  restoreUrl,
  saveUrl,
  showing,
} from "../open-app.ts";
import { resultOption } from "../search-box.tsx";
import { allowPageScroll, ATLAS } from "./atlas.ts";

const MOUTH = "fixture-land/Entrance/fixture_cave_mouth";
const manifest = manifestOf("fixture-land", [
  { ...layerOf("regional"), resolutions: [1, 0.5] },
  { ...layerOf("outdoor"), resolutions: [1, 0.5] },
]);
const FILES: Readonly<Record<string, unknown>> = {
  "/atlas.json": ATLAS,
  "/data/regions/fixture-land/manifest.aaaaaaaaaaaaaaaa.json": {
    ...manifest,
    files: { ...manifest.files, interiors: "interiors.9999999999999999.json" },
  },
  "/data/regions/fixture-land/features.0000000000000000.json": {
    region: "fixture-land",
    features: PLACES,
  },
  "/data/regions/fixture-land/interiors.9999999999999999.json": {
    region: "fixture-land",
    interiors: [...FIXTURE_INTERIORS, ...PICTURELESS_INTERIORS],
  },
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
  // These tests start from the open legend; below 1440 px a first visit opens it closed (docs/ui.md 9.2).
  localStorage.setItem("atlas.legendOpen", "true");
  // Indoor maps off: only a floor chosen in the URL is drawn.
  localStorage.setItem("atlas.interiorsOnMap.2", "false");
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

const open = async (url: string): Promise<void> => {
  history.replaceState(null, "", url);
  await render(
    <HotkeysProvider defaultOptions={{ platform: "windows" }}>
      <App router={createAppRouter()} registry={AtomRegistry.make()} />
    </HotkeysProvider>,
  );
  await expect.element(showing(3, 3)).toBeVisible();
  await settled();
};

// The level picker's buttons, named in words: these fixture buildings have their ground floor at
// stop 1, the door's level or, without a door, the lowest.
const ground = (number: number) => levelButton(fill(en.interior.levelGround, { number }));
const upstairs = (number: number) => levelButton(fill(en.interior.levelAbove, { number }));
const blur = (): void => {
  if (document.activeElement instanceof HTMLElement) document.activeElement.blur();
};
test("/ and Ctrl+K go to the search field, and keys typed there stay text", async () => {
  await open("/fixture-land?x=-100&y=-150&res=0.5");
  await userEvent.keyboard("/");
  await expect.element(field()).toHaveFocus();
  await expect.element(field()).toHaveValue("");
  await userEvent.keyboard("l?f");
  await expect.element(field()).toHaveValue("l?f");
  await expect.element(page.getByRole("dialog")).not.toBeInTheDocument();
  blur();
  await userEvent.keyboard("{Control>}k{/Control}");
  await expect.element(field()).toHaveFocus();
});

test.each([
  ["attic.2", 150],
  ["vault.1", 200],
] as const)(
  "a floor with no picture (%s) shows no picker and ignores floor keys",
  async (floor, y) => {
    await open(`/fixture-land?x=150&y=${y}&res=0.5&floor=${floor}`);
    await expect
      .element(page.getByRole("group", { name: en.interior.levels }))
      .not.toBeInTheDocument();
    expect(param("floor")).toBe(floor);
    blur();
    await userEvent.keyboard("[[");
    await settled();
    expect(param("floor")).toBe(floor);
    await expect.element(page.getByRole("dialog")).not.toBeInTheDocument();
  },
);

test("[ and ] step the floors from the level picker and keep the selected place", async () => {
  await open(`/fixture-land?x=-100&y=-150&res=0.5&sel=${DOOR}&floor=house.1`);
  await expect.element(ground(1)).toHaveAttribute("aria-pressed", "true");
  ground(1).element().focus();
  await expect.element(ground(1)).toHaveFocus();
  const before = historyIndex();
  await userEvent.keyboard("]");
  await expect.poll(() => param("floor")).toBe("house.2");
  await expect.element(ground(1)).toHaveAttribute("aria-pressed", "false");
  await expect.element(upstairs(2)).toHaveAttribute("aria-pressed", "true");
  await userEvent.keyboard("]");
  expect(param("floor")).toBe("house.2");
  await userEvent.keyboard("[[");
  await expect.poll(() => param("floor")).toBe("house.1");
  await userEvent.keyboard("[[");
  expect(param("floor")).toBe("house.1");
  expect(historyIndex()).toBe(before);
  expect(param("sel")).toBe(DOOR);
  await expect.element(card()).toBeVisible();
});

test("? lists every shortcut, and Escape closes only the list", async () => {
  await open(`/fixture-land?x=-108&y=-100&res=0.5&sel=${MOUTH}`);
  map().element().focus();
  await userEvent.keyboard("?");
  const help = page.getByRole("dialog", { name: en.shortcuts.heading });
  await expect.element(help).toBeVisible();
  await expect.element(help.getByText(en.shortcuts.quests)).toBeVisible();
  await expect.element(help.getByText("Q", { exact: true })).toBeVisible();
  await expect.element(help).toHaveFocus();
  await expect.element(help.getByText(en.shortcuts.help, { exact: true })).toBeVisible();
  await expect.element(help.getByText(en.shortcuts.filters, { exact: true })).toBeVisible();
  const url = location.search;
  await userEvent.keyboard("lqf/? {Control>}k{/Control}");
  await expect.element(help).toHaveFocus();
  expect(location.pathname + location.search).toBe(`/fixture-land${url}`);
  expect([...help.element().querySelectorAll("kbd")].map((key) => key.textContent)).toEqual([
    "/",
    "Ctrl+K",
    "Esc",
    "F",
    "+",
    "-",
    "N",
    "Shift+N",
    "[",
    "]",
    "?",
    "Q",
    "M",
    // The fixed keys, which no switch turns off.
    "←",
    "↑",
    "↓",
    "→",
    en.shortcuts.keys.shift,
    "←",
    "↑",
    "↓",
    "→",
    en.shortcuts.keys.enter,
    "↑",
    "↓",
    en.shortcuts.keys.enter,
  ]);
  await userEvent.keyboard("{Escape}");
  await expect.element(page.getByRole("dialog")).not.toBeInTheDocument();
  await expect.element(map()).toHaveFocus();
  expect(param("sel")).toBe(MOUTH);
  await expect
    .element(page.getByRole("tab", { name: en.filters.heading }))
    .toHaveAttribute("aria-expanded", "true");
});

test("turning single-key shortcuts off keeps Ctrl+K and Escape, and the controls name only those", async () => {
  await open(`/fixture-land?x=-108&y=-100&res=0.5&sel=${MOUTH}`);
  const mark = card().getByRole("checkbox");
  await expect.element(mark).toHaveAttribute("aria-keyshortcuts", "M");
  const helpButton = page.getByRole("button", { name: en.shortcuts.open });
  await expect.element(field()).toHaveAttribute("aria-keyshortcuts", "/ Control+K");
  await expect.element(helpButton).toHaveAttribute("aria-keyshortcuts", "?");
  const zoomIn = page.getByRole("button", { name: en.overview.zoomIn });
  const zoomOut = page.getByRole("button", { name: en.overview.zoomOut });
  await expect
    .element(zoomIn)
    .toHaveAttribute("title", fill(en.shortcuts.withKey, { label: en.overview.zoomIn, key: "+" }));
  await expect
    .element(zoomOut)
    .toHaveAttribute("title", fill(en.shortcuts.withKey, { label: en.overview.zoomOut, key: "-" }));
  await expect
    .element(helpButton)
    .toHaveAttribute("title", fill(en.shortcuts.withKey, { label: en.shortcuts.open, key: "?" }));
  expect(helpButton.element().hasAttribute("aria-disabled")).toBe(false);
  expect(helpButton.element().hasAttribute("aria-pressed")).toBe(false);
  await helpButton.click();
  const box = page.getByRole("checkbox", { name: en.shortcuts.singleKeys });
  box.element().focus();
  await userEvent.keyboard(" ");
  await expect.element(box).not.toBeChecked();
  expect(localStorage.getItem("atlas.singleKeyShortcuts")).toBe("false");
  const close = page.getByRole("button", { name: en.shortcuts.closeLabel });
  expect(close.element().hasAttribute("aria-disabled")).toBe(false);
  expect(close.element().hasAttribute("aria-pressed")).toBe(false);
  await close.click();
  await expect.element(page.getByRole("dialog")).not.toBeInTheDocument();
  await expect.element(helpButton).toHaveFocus();
  await expect.element(zoomIn).toHaveAttribute("title", en.overview.zoomIn);
  await expect.element(zoomOut).toHaveAttribute("title", en.overview.zoomOut);
  await expect.element(helpButton).toHaveAttribute("title", en.shortcuts.open);
  await expect.element(mark).not.toHaveAttribute("aria-keyshortcuts");
  await expect
    .element(page.getByRole("tab", { name: en.filters.heading }))
    .not.toHaveAttribute("aria-keyshortcuts");
  await expect.element(field()).toHaveAttribute("aria-keyshortcuts", "Control+K");
  blur();
  await userEvent.keyboard("/?");
  await expect.element(field()).not.toHaveFocus();
  await expect.element(page.getByRole("dialog")).not.toBeInTheDocument();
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
});

test("from 64 rem F opens and closes the left panel on its Filters tab, which names the key", async () => {
  await open("/fixture-land?x=-100&y=-150&res=0.5");
  const filters = page.getByRole("tab", { name: en.filters.heading });
  const quests = page.getByRole("tab", { name: en.quests.heading });
  await expect.element(filters).toHaveAttribute("aria-keyshortcuts", "F");
  await quests.click();
  await expect.element(quests).toHaveAttribute("aria-expanded", "true");
  blur();
  await userEvent.keyboard("f");
  await expect.element(filters).toHaveAttribute("aria-expanded", "true");
  await userEvent.keyboard("f");
  await expect.element(filters).toHaveAttribute("aria-expanded", "false");
  await expect.element(page.getByRole("tabpanel")).not.toBeInTheDocument();
  await field().click();
  await userEvent.keyboard("f");
  await expect.element(field()).toHaveValue("f");
  await expect.element(filters).toHaveAttribute("aria-expanded", "false");
});

test("desktop F leaves the phone sheet at its peek when the viewport narrows", async () => {
  await open("/fixture-land?x=-100&y=-150&res=0.5");
  await userEvent.keyboard("f");
  await page.viewport(390, 844);
  const handle = page.getByRole("button", { name: en.layout.handle });
  await expect.element(handle).toHaveAttribute("data-snap-point", "6.5rem");
});

test("one Escape from a focused header icon dismisses the card and returns focus to the map", async () => {
  await open(`/fixture-land?x=-108&y=-100&res=0.5&sel=${MOUTH}`);
  const close = card().getByRole("button", { name: en.feature.close });
  await expect.element(close).toBeVisible();
  close.element().focus();
  await userEvent.tab({ shift: true });
  const copy = card().getByRole("button", { name: en.share.place });
  await expect.element(copy).toHaveFocus();
  await expect.element(page.getByRole("tooltip", { name: en.share.place })).toBeVisible();
  await userEvent.keyboard("{Escape}");
  await expect.element(card()).not.toBeInTheDocument();
  await expect.element(map()).toHaveFocus();
});

test("deselecting a place with the keyboard returns focus to the map", async () => {
  await open(`/fixture-land?x=-108&y=-100&res=0.5&sel=${MOUTH}`);
  const deselect = card().getByRole("button", { name: en.feature.close });
  await expect.element(deselect).toBeVisible();
  deselect.element().focus();
  await userEvent.keyboard("{Enter}");
  await expect.element(card()).not.toBeInTheDocument();
  await expect.element(map()).toHaveFocus();
});

test("with indoor maps [ and ] step the levels of the plan in view, without a dialog", async () => {
  localStorage.setItem("atlas.interiorsOnMap.2", "true");
  await open("/fixture-land?x=-100&y=-150&res=0.5");
  await expect.element(ground(1)).toHaveAttribute("aria-pressed", "true");
  blur();
  await userEvent.keyboard("]");
  await expect.poll(() => param("floor")).toBe("house.2");
  await expect.element(upstairs(2)).toHaveAttribute("aria-pressed", "true");
  await expect.element(page.getByRole("dialog")).not.toBeInTheDocument();
  // "[[" types one "[", as the keyboard syntax escapes it.
  await userEvent.keyboard("[[");
  await expect.poll(() => param("floor")).toBe("house.1");
  await expect.element(ground(1)).toHaveAttribute("aria-pressed", "true");
  expect(location.pathname).toBe("/fixture-land");
});

test("with indoor maps [ and ] leave the level alone while the shortcut list is open", async () => {
  localStorage.setItem("atlas.interiorsOnMap.2", "true");
  await open("/fixture-land?x=-100&y=-150&res=0.5");
  await expect.element(ground(1)).toHaveAttribute("aria-pressed", "true");
  map().element().focus();
  await userEvent.keyboard("?");
  await expect.element(page.getByRole("dialog", { name: en.shortcuts.heading })).toBeVisible();
  await userEvent.keyboard("]");
  await settled();
  expect(param("floor")).toBeNull();
});

test("with indoor maps a pan off the plan drops its level from the URL", async () => {
  localStorage.setItem("atlas.interiorsOnMap.2", "true");
  await open("/fixture-land?x=-100&y=-150&res=0.5&floor=house.2");
  await expect.element(upstairs(2)).toHaveAttribute("aria-pressed", "true");
  await expect.element(page.getByRole("dialog")).not.toBeInTheDocument();
  await expect.poll(() => map().element().querySelector("canvas")).not.toBeNull();
  map().element().focus({ preventScroll: true });
  await userEvent.keyboard("{ArrowRight}{ArrowRight}");
  await expect.poll(() => param("floor")).toBeNull();
  await expect
    .element(page.getByRole("group", { name: en.interior.levels }))
    .not.toBeInTheDocument();
});

test("with indoor maps a link to a level flies to its plan and shows that level", async () => {
  localStorage.setItem("atlas.interiorsOnMap.2", "true");
  await open("/fixture-land?floor=house.2");
  await expect.element(upstairs(2)).toHaveAttribute("aria-pressed", "true");
  await expect.poll(() => Math.abs(Number(param("x")) + 100)).toBeLessThan(30);
  expect(param("floor")).toBe("house.2");
  await expect.element(page.getByRole("dialog")).not.toBeInTheDocument();
});

test.each([
  [1280, 800, true],
  [1440, 900, false],
  [1536, 864, false],
])(
  "at %s × %s the overview inset gives way to the card only where they would overlap",
  async (width, height, hides) => {
    await page.viewport(width, height);
    await open("/fixture-land?x=100&y=50&res=0.5");
    const back = page.getByRole("link", { name: en.nav.worldMap, exact: true });
    const toggle = page.getByRole("button", { name: en.overview.show });
    const inset = page.getByRole("button", { name: en.overview.centre });
    await expect.element(inset).toBeVisible();

    await field().fill("Fixture Crossing");
    await resultOption("Fixture Crossing").click();
    await expect.element(card()).toBeVisible();
    if (hides) await expect.element(inset).not.toBeInTheDocument();
    else await expect.element(inset).toBeVisible();
    await expect.element(back).toBeVisible();
    await expect.element(toggle).toBeVisible();

    if (hides) {
      await page.viewport(1440, height);
      await expect.element(inset).toBeVisible();
      await expect.element(card()).toBeVisible();
      await page.viewport(width, height);
      await expect.element(inset).not.toBeInTheDocument();
    }
    await page.getByRole("button", { name: en.feature.close }).click();
    await expect.element(inset).toBeVisible();
  },
);

test("below the desktop layout Space scrolls the page and stays off the World Map button", async () => {
  await page.viewport(900, 800);
  allowPageScroll();
  await openApp("/fixture-land?x=-100&y=-150&res=0.5");
  await expect.element(map()).toBeVisible();
  await settled();
  const back = page.getByRole("link", { name: en.nav.worldMap, exact: true });
  await expect.element(back).toBeVisible();
  expect(back.element().hasAttribute("aria-keyshortcuts")).toBe(false);
  blur();
  const before = scrollY;
  await userEvent.keyboard(" ");
  await settled();
  expect(location.pathname).toBe("/fixture-land");
  await expect.poll(() => scrollY).toBeGreaterThan(before);
});

test("the back control goes home, with no key of its own", async () => {
  await page.viewport(1280, 800);
  await open("/fixture-land?x=-100&y=-150&res=0.5");
  const back = page.getByRole("link", { name: en.nav.worldMap, exact: true });
  await expect.element(back).toHaveAttribute("href", "/");
  expect(back.element().hasAttribute("aria-keyshortcuts")).toBe(false);
  expect(back.element().querySelector("kbd")).toBeNull();
  map().element().focus();
  await userEvent.keyboard(" ");
  await settled();
  expect(location.pathname).toBe("/fixture-land");
  await back.click();
  await expect.poll(() => location.pathname).toBe("/");
});

test("+ and - zoom one level from anywhere but a text field, once on the focused map, and so do the buttons", async () => {
  await open("/fixture-land?x=0&y=0&res=1");
  blur();
  await userEvent.keyboard("+");
  await expect.poll(() => param("res")).toBe("0.5");
  await userEvent.keyboard("-");
  await expect.poll(() => param("res")).toBe("1");
  map().element().focus();
  await userEvent.keyboard("+");
  await expect.poll(() => param("res")).toBe("0.5");
  await settled();
  expect(param("res")).toBe("0.5");
  await field().click();
  await userEvent.keyboard("-");
  await settled();
  expect(param("res")).toBe("0.5");
  const zoomOut = page.getByRole("button", { name: en.overview.zoomOut });
  const zoomIn = page.getByRole("button", { name: en.overview.zoomIn });
  await expect.element(zoomOut).toHaveAttribute("aria-keyshortcuts", "-");
  await zoomOut.click();
  await expect.poll(() => param("res")).toBe("1");
  await zoomIn.click();
  await expect.poll(() => param("res")).toBe("0.5");
});

test("N and Shift+N on the focused map step through the pins in its open part, top to bottom", async () => {
  // Between the legend and the open journal at 1920 px all three pins lie open at 1 m per px.
  await page.viewport(1920, 1080);
  await open("/fixture-land?x=50&y=-50&res=1");
  blur();
  await userEvent.keyboard("n");
  expect(param("sel")).toBeNull();
  map().element().focus();
  await expect.element(map()).toHaveFocus();
  await userEvent.keyboard("n");
  await expect.poll(() => param("sel")).toBe(CROSSING);
  await userEvent.keyboard("n");
  await expect.poll(() => param("sel")).toBe(MOUTH);
  await expect
    .element(page.getByRole("status").filter({ hasText: /in view$/ }))
    .toHaveTextContent("Entrance: pin 2 of 3 in view");
  await userEvent.keyboard("{Shift>}n{/Shift}{Shift>}n{/Shift}");
  await expect.poll(() => param("sel")).toBe(DOOR);
  await expect.element(map()).toHaveFocus();
  expect(param("x")).toBe("50");
});

test("Skip to map is the page's first Tab stop and moves the focus to the map", async () => {
  await page.viewport(1280, 800);
  await open("/fixture-land?x=0&y=0&res=1");
  blur();
  await userEvent.keyboard("{Tab}");
  const skip = page.getByRole("button", { name: en.region.skipToMap });
  await expect.element(skip).toHaveFocus();
  await expect.element(skip).toBeVisible();
  await userEvent.keyboard("{Enter}");
  await expect.element(map()).toHaveFocus();
});
