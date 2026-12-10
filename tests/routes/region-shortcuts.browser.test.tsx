import { HotkeysProvider } from "@tanstack/react-hotkeys";
import { AtomRegistry } from "effect/reactivity";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { page, userEvent } from "vitest/browser";
import { render } from "vitest-browser-react";
import { App } from "../../src/App.tsx";
import en from "../../src/i18n/locales/en/ui.json" with { type: "json" };
import { createAppRouter } from "../../src/router.tsx";
import { expectHover, fill, layerOf, manifestOf, quiet, recordImages, serve } from "../browser.ts";
import { featureJson, FIXTURE_INTERIORS, PICTURELESS_INTERIORS } from "../builders.ts";
import { Registrations, resetHotkeys } from "../hotkeys.tsx";
import {
  card,
  field,
  levelButton,
  map,
  openApp,
  restoreUrl,
  saveUrl,
  showing,
} from "../open-app.ts";

const MOUTH = "fixture-land/Entrance/fixture_cave_mouth";
// docs/ui.md section 6.3: the panel fill reaches 8 px past the hints, and 32 px stay spare for longer labels.
const HINT_FILL_PX = 8;
const HINT_SPARE_PX = 32;
const DOOR = "fixture-land/Entrance/fixture_house_door";
const manifest = manifestOf("fixture-land", [
  { ...layerOf("regional"), resolutions: [1, 0.5] },
  { ...layerOf("outdoor"), resolutions: [1, 0.5] },
]);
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
  // Indoor maps off: only a floor chosen in the URL is drawn.
  localStorage.setItem("atlas.interiorsOnMap", "false");
  // These tests start from the open journal; a first visit opens it closed (docs/ui.md 6.13).
  localStorage.setItem("atlas.questJournal", "true");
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

// The level picker's buttons, named in words: these fixture buildings have their ground floor at
// stop 1, the door's level or, without a door, the lowest.
const ground = (number: number) => levelButton(fill(en.interior.levelGround, { number }));
const upstairs = (number: number) => levelButton(fill(en.interior.levelAbove, { number }));
const indoorToggle = () => page.getByRole("checkbox", { name: en.interior.onMap });
const blur = (): void => {
  if (document.activeElement instanceof HTMLElement) document.activeElement.blur();
};
const registered = (on: ReadonlyArray<string>): string =>
  [
    "close",
    "filters",
    "floorDown",
    "floorUp",
    "help",
    "markFound",
    "nextPin",
    "previousPin",
    "quests",
    "search",
    "searchPalette",
    "zoomIn",
    "zoomOut",
  ]
    .map((id) => `${id}:${on.includes(id) ? "on" : "off"}`)
    .join(",");
const PAGE_KEYS = ["help", "quests", "search", "searchPalette", "zoomIn", "zoomOut"];
const hints = () => page.getByTestId("shortcut-hints");
const hintKeys = () => [...hints().element().querySelectorAll("kbd")].map((key) => key.textContent);

test("desktop map hints show the available shortcuts at the right edge and above the attribution", async () => {
  await page.viewport(1920, 1080);
  await open("/fixture-land?x=-100&y=-150&res=0.5");
  await expect.element(hints()).toBeVisible();
  await expect.element(hints()).toHaveAttribute("aria-hidden", "true");
  await document.fonts.ready;
  expect(hintKeys()).toEqual(["Ctrl+K", "?", "Q"]);

  const pairs = [
    ["Ctrl+K", en.shortcuts.hints.search],
    ["?", en.shortcuts.hints.help],
    ["Q", en.shortcuts.hints.quests],
  ] as const;
  let previousRight: number | undefined;
  for (const [key, text] of pairs) {
    const cap = hints().getByText(key, { exact: true }).element().closest("kbd");
    const label = cap?.nextElementSibling;
    if (cap === null || label == null) throw new Error(`Missing hint for ${key}`);
    expect(label.textContent).toBe(text);
    if (previousRight !== undefined) {
      expect(Math.abs(cap.getBoundingClientRect().left - previousRight - 15)).toBeLessThanOrEqual(
        1,
      );
    }
    previousRight = label.getBoundingClientRect().right;

    // An empty inline block sits on the text baseline.
    const mark = document.createElement("span");
    mark.style.display = "inline-block";
    label.append(mark);
    const baseline = mark.getBoundingClientRect().top;
    mark.remove();
    expect(Math.abs(baseline - 1040)).toBeLessThanOrEqual(1);
  }
  expect(Math.abs((previousRight ?? 0) - 1788)).toBeLessThanOrEqual(1);
});

test.each([
  [1920, 1080],
  [1024, 768],
])(
  "selected-place hints stay on one line and clear the panels at %s × %s",
  async (width, height) => {
    await page.viewport(width, height);
    await open(`/fixture-land?x=-108&y=-100&res=0.5&sel=${MOUTH}`);
    await expect.element(card()).toBeVisible();
    await expect.element(hints()).toBeVisible();
    await document.fonts.ready;
    await expect
      .element(hints().getByText(en.shortcuts.hints.close, { exact: true }))
      .toBeVisible();

    const bar = hints().element().getBoundingClientRect();
    const notice = page.getByRole("contentinfo");
    await expect.element(notice.getByText(en.about.notice)).toBeVisible();
    expect(notice.element().getBoundingClientRect().top - bar.bottom).toBeGreaterThanOrEqual(4);
    for (const cap of hints().element().querySelectorAll("kbd")) {
      const pair = cap.parentElement;
      if (pair === null) throw new Error("Expected each key cap to have a hint pair");
      const rect = pair.getBoundingClientRect();
      expect(rect.top).toBe(bar.top);
      expect(rect.height).toBe(32);
      expect(
        rect.left - bar.left - HINT_FILL_PX,
        "room for wider hint labels",
      ).toBeGreaterThanOrEqual(HINT_SPARE_PX);
      expect(rect.right).toBeLessThanOrEqual(bar.right);
    }
    for (const panel of [
      card(),
      indoorToggle(),
      field(),
      page.getByRole("region", { name: en.filters.heading }),
      page.getByRole("region", { name: en.quests.heading }),
      page.getByRole("button", { name: en.shortcuts.open }),
      page.getByRole("button", { name: en.quests.heading, exact: true }),
    ]) {
      const rect = panel.element().getBoundingClientRect();
      expect(bar.top, `${panel.element().textContent} bottom`).toBeGreaterThanOrEqual(rect.bottom);
    }
    expect(hintKeys()).toEqual(["Ctrl+K", "Esc", "?", "Q", "M"]);
  },
);

test("map hints disappear below 64 rem", async () => {
  await page.viewport(1024, 800);
  await open("/fixture-land?x=-100&y=-150&res=0.5");
  await expect.element(hints()).toBeVisible();
  await page.viewport(1023, 800);
  await expect.element(hints()).not.toBeVisible();
});

test("map hints leave the search results room on short desktop viewports", async () => {
  await page.viewport(1024, 320);
  await open("/fixture-land?x=-100&y=-150&res=0.5");
  await field().fill("Fixture");
  const results = page.getByRole("listbox", { name: en.search.results });
  await expect.element(results).toBeVisible();
  await expect.element(hints()).toBeVisible();
  expect(hints().element().getBoundingClientRect().top).toBeGreaterThanOrEqual(
    results.element().getBoundingClientRect().bottom,
  );
  await page.viewport(1024, 319);
  await expect.element(hints()).not.toBeVisible();
});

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

test("on a phone F opens and closes the filter panel, and Escape closes the card first, then the panel", async () => {
  await page.viewport(390, 844);
  await mount(`/fixture-land?x=-108&y=-100&res=0.5&sel=${MOUTH}`);
  await expect.element(card()).toBeVisible();
  const button = page.getByRole("button", { name: en.filters.heading });
  await expect.element(button).toHaveAttribute("aria-keyshortcuts", "F");
  await expectHover(button);
  await userEvent.keyboard("f");
  await expect.element(button).toHaveAttribute("aria-expanded", "true");
  expect(button.element().getAttribute("aria-controls")).toBe(
    page.getByRole("region", { name: en.filters.heading }).element().id,
  );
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
  await expect.element(registrations()).toHaveTextContent(registered(["filters", ...PAGE_KEYS]));
});

test("a floor without a picture shows its nearest pictured level, the picker's only choice", async () => {
  await open("/fixture-land?x=150&y=150&res=0.5&floor=attic.2");
  // The map can draw only a level with a picture: the attic's top floor has none.
  await expect.element(ground(1)).toHaveAttribute("aria-pressed", "true");
  await expect.element(upstairs(2)).not.toBeInTheDocument();
  expect(param("floor")).toBe("attic.2");
  blur();
  await expect.element(registrations()).toHaveTextContent(registered(PAGE_KEYS));
  await userEvent.keyboard("[[");
  await quiet();
  expect(param("floor")).toBe("attic.2");
  await expect.element(page.getByRole("dialog")).not.toBeInTheDocument();
});

test("an interior without any picture shows no level picker and takes no floor keys", async () => {
  await open("/fixture-land?x=150&y=200&res=0.5&floor=vault.1");
  await expect
    .element(page.getByRole("group", { name: en.interior.levels }))
    .not.toBeInTheDocument();
  blur();
  await expect.element(registrations()).toHaveTextContent(registered(PAGE_KEYS));
  await userEvent.keyboard("[[");
  await quiet();
  expect(param("floor")).toBe("vault.1");
});

test("[ and ] step the floors from the level picker and keep the selected place", async () => {
  await open(`/fixture-land?x=-100&y=-150&res=0.5&sel=${DOOR}&floor=house.1`);
  await expect.element(ground(1)).toHaveAttribute("aria-pressed", "true");
  ground(1).element().focus();
  await expect.element(ground(1)).toHaveFocus();
  await expect
    .element(registrations())
    .toHaveTextContent(registered(["close", "floorUp", "markFound", ...PAGE_KEYS]));
  const entries = history.length;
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
  expect(history.length).toBe(entries);
  expect(param("sel")).toBe(DOOR);
  await expect.element(card()).toBeVisible();
});

test("? lists every shortcut, and Escape closes only the list", async () => {
  await open(`/fixture-land?x=-108&y=-100&res=0.5&sel=${MOUTH}`);
  await expect.element(hints()).toBeVisible();
  map().element().focus();
  await userEvent.keyboard("?");
  const help = page.getByRole("dialog", { name: en.shortcuts.heading });
  await expect.element(help).toBeVisible();
  await expect.element(hints()).not.toBeInTheDocument();
  await expect.element(help).toHaveFocus();
  await expect.element(help.getByText(en.shortcuts.help, { exact: true })).toBeVisible();
  await expect.element(registrations()).toHaveTextContent(registered([]));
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
  ]);
  await userEvent.keyboard("{Escape}");
  await expect.element(page.getByRole("dialog")).not.toBeInTheDocument();
  await expect.element(hints()).toBeVisible();
  await expect.element(map()).toHaveFocus();
  expect(param("sel")).toBe(MOUTH);
});

test("turning single-key shortcuts off keeps Ctrl+K and Escape, and the controls name only those", async () => {
  await open(`/fixture-land?x=-108&y=-100&res=0.5&sel=${MOUTH}`);
  await expect.poll(hintKeys).toEqual(["Ctrl+K", "Esc", "?", "Q", "M"]);
  const helpButton = page.getByRole("button", { name: en.shortcuts.open });
  expect(helpButton.element().hasAttribute("aria-disabled")).toBe(false);
  expect(helpButton.element().hasAttribute("aria-pressed")).toBe(false);
  await expectHover(helpButton);
  await helpButton.click();
  const box = page.getByRole("checkbox", { name: en.shortcuts.singleKeys });
  await expectHover(box);
  box.element().focus();
  await userEvent.keyboard(" ");
  await expect.element(box).not.toBeChecked();
  expect(localStorage.getItem("atlas.singleKeyShortcuts")).toBe("false");
  const close = page.getByRole("button", { name: en.shortcuts.closeDialog });
  expect(close.element().hasAttribute("aria-disabled")).toBe(false);
  expect(close.element().hasAttribute("aria-pressed")).toBe(false);
  await expectHover(close);
  await close.click();
  await expect.element(page.getByRole("dialog")).not.toBeInTheDocument();
  await expect.element(helpButton).toHaveFocus();
  await expect.poll(hintKeys).toEqual(["Ctrl+K", "Esc"]);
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
  await expect.poll(hintKeys).toEqual(["Ctrl+K"]);
});

test("a stored choice of off is read when the page opens", async () => {
  localStorage.setItem("atlas.singleKeyShortcuts", "false");
  await open("/fixture-land?x=-100&y=-150&res=0.5");
  await expect.element(field()).toHaveAttribute("aria-keyshortcuts", "Control+K");
});

test("each shortcut is registered once, and the controls name their keys", async () => {
  await open(`/fixture-land?x=-108&y=-100&res=0.5&sel=${MOUTH}`);
  await expect
    .element(registrations())
    .toHaveTextContent(registered(["close", "markFound", ...PAGE_KEYS]));
  await expect.element(field()).toHaveAttribute("aria-keyshortcuts", "/ Control+K");
  await expect
    .element(page.getByRole("button", { name: en.shortcuts.open }))
    .toHaveAttribute("aria-keyshortcuts", "?");
});

test("desktop F leaves the phone filters closed when the viewport narrows", async () => {
  await open("/fixture-land?x=-100&y=-150&res=0.5");
  await expect.element(registrations()).toHaveTextContent(registered(PAGE_KEYS));
  await userEvent.keyboard("f");
  await page.viewport(390, 844);
  await expect
    .element(page.getByRole("button", { name: en.filters.heading }))
    .toHaveAttribute("aria-expanded", "false");
});

test.each([320, 360])(
  "the open phone legend fits a %s px viewport without sideways scroll",
  async (width) => {
    await page.viewport(width, 844);
    await openApp("/fixture-land?x=-100&y=-150&res=0.5");
    await expect.element(map()).toBeVisible();
    expect(document.documentElement.scrollWidth).toBe(width);
    await page.getByRole("button", { name: en.filters.heading }).click();
    await expect.element(showing(3, 3)).toBeVisible();
    expect(document.documentElement.scrollWidth).toBe(width);
  },
);

test("deselecting a place with the keyboard returns focus to the map", async () => {
  await open(`/fixture-land?x=-108&y=-100&res=0.5&sel=${MOUTH}`);
  const deselect = card().getByRole("button", { name: en.feature.close });
  await expect.element(deselect).toBeVisible();
  await expectHover(deselect);
  deselect.element().focus();
  await userEvent.keyboard("{Enter}");
  await expect.element(card()).not.toBeInTheDocument();
  await expect.element(map()).toHaveFocus();
});

test("with indoor maps [ and ] step the levels of the plan in view, without a dialog", async () => {
  localStorage.setItem("atlas.interiorsOnMap", "true");
  await open("/fixture-land?x=-100&y=-150&res=0.5");
  await expect.element(ground(1)).toHaveAttribute("aria-pressed", "true");
  blur();
  await expect.element(registrations()).toHaveTextContent(registered(["floorUp", ...PAGE_KEYS]));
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
  localStorage.setItem("atlas.interiorsOnMap", "true");
  await open("/fixture-land?x=-100&y=-150&res=0.5");
  await expect.element(ground(1)).toHaveAttribute("aria-pressed", "true");
  map().element().focus();
  await userEvent.keyboard("?");
  await expect.element(page.getByRole("dialog", { name: en.shortcuts.heading })).toBeVisible();
  await expect.element(registrations()).toHaveTextContent(registered([]));
  await userEvent.keyboard("]");
  await quiet();
  expect(param("floor")).toBeNull();
});

test("with indoor maps a pan off the plan drops its level from the URL", async () => {
  localStorage.setItem("atlas.interiorsOnMap", "true");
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
  localStorage.setItem("atlas.interiorsOnMap", "true");
  await open("/fixture-land?x=100&y=50&res=0.5&floor=house.2");
  await expect.element(upstairs(2)).toHaveAttribute("aria-pressed", "true");
  await expect.poll(() => Math.abs(Number(param("x")) + 100)).toBeLessThan(30);
  expect(param("floor")).toBe("house.2");
  await expect.element(page.getByRole("dialog")).not.toBeInTheDocument();
  await expectHover(ground(1));
  await expectHover(page.getByText(en.interior.onMap, { exact: true }));
});

test.each([
  [1280, 800, true],
  [1440, 900, false],
  [1536, 864, false],
])(
  "at %s × %s the controls stay put and the inset yields only to an overlapping card",
  async (width, height, hides) => {
    await page.viewport(width, height);
    await open("/fixture-land?x=100&y=50&res=0.5");
    const back = page.getByRole("link", { name: en.nav.worldMap, exact: true });
    const toggle = page.getByRole("button", { name: en.overview.show });
    const inset = page.getByRole("button", { name: en.overview.centre });
    await expect.element(inset).toBeVisible();
    const backPosition = back.element().getBoundingClientRect().toJSON();
    const togglePosition = toggle.element().getBoundingClientRect().toJSON();
    const initialInset = inset.element().getBoundingClientRect();
    // docs/ui.md §9.6: the header's top edge lines up with the journal toggle's.
    expect([backPosition.left, backPosition.top, backPosition.width]).toEqual([60, 10, 48]);
    expect(
      page
        .getByRole("button", { name: en.quests.heading, exact: true })
        .element()
        .getBoundingClientRect().top,
    ).toBe(10);

    await field().fill("Fixture Crossing");
    await page.getByRole("option", { name: "Fixture Crossing" }).click();
    await expect.element(card()).toBeVisible();
    const box = card().element().getBoundingClientRect();
    expect(
      box.left < initialInset.right &&
        initialInset.left < box.right &&
        box.top < initialInset.bottom &&
        initialInset.top < box.bottom,
    ).toBe(hides);
    if (hides) await expect.element(inset).not.toBeInTheDocument();
    else await expect.element(inset).toBeVisible();
    expect(back.element().getBoundingClientRect().toJSON()).toEqual(backPosition);
    expect(toggle.element().getBoundingClientRect().toJSON()).toEqual(togglePosition);

    if (hides) {
      await page.viewport(1440, height);
      await expect.element(inset).toBeVisible();
      await expect.element(card()).toBeVisible();
      await page.viewport(width, height);
      await expect.element(inset).not.toBeInTheDocument();
    }
    await page.getByRole("button", { name: en.feature.close }).click();
    await expect.element(inset).toBeVisible();
    expect(back.element().getBoundingClientRect().toJSON()).toEqual(backPosition);
    expect(toggle.element().getBoundingClientRect().toJSON()).toEqual(togglePosition);
  },
);

test.each([1024, 1100, 1223, 1280])(
  "at %s px no control covers the card, and the overview toggle yields where it would",
  async (width) => {
    await page.viewport(width, 768);
    await open("/fixture-land?x=100&y=50&res=0.5");
    const toggle = page.getByRole("button", { name: en.overview.show });
    await expect.element(toggle).toBeVisible();
    await field().fill("Fixture Crossing");
    await page.getByRole("option", { name: "Fixture Crossing" }).click();
    await expect.element(card()).toBeVisible();
    const box = card().element().getBoundingClientRect();
    const covering = [...document.querySelectorAll<HTMLElement>("button, a[href], input")].filter(
      (element) => {
        if (card().element().contains(element)) return false;
        if (!element.checkVisibility({ visibilityProperty: true })) return false;
        const other = element.getBoundingClientRect();
        return (
          other.left < box.right &&
          box.left < other.right &&
          other.top < box.bottom &&
          box.top < other.bottom
        );
      },
    );
    expect(
      covering.map((element) => element.getAttribute("aria-label") ?? element.textContent),
    ).toEqual([]);
    const button = document.querySelector<HTMLElement>(`[aria-label="${en.overview.show}"]`)!;
    const reach = button.getBoundingClientRect();
    const yields = reach.left < box.right && reach.top < box.bottom;
    await expect.poll(() => button.checkVisibility({ visibilityProperty: true })).toBe(!yields);
    await page.getByRole("button", { name: en.feature.close }).click();
    await expect.element(toggle).toBeVisible();
  },
);

test("below the desktop layout Space scrolls the page and stays off the World Map button", async () => {
  await page.viewport(900, 800);
  await mount("/fixture-land?x=-100&y=-150&res=0.5");
  await expect.element(map()).toBeVisible();
  await quiet();
  const back = page.getByRole("link", { name: en.nav.worldMap, exact: true });
  await expect.element(back).toBeVisible();
  expect(back.element().hasAttribute("aria-keyshortcuts")).toBe(false);
  blur();
  const before = scrollY;
  await userEvent.keyboard(" ");
  await quiet();
  expect(location.pathname).toBe("/fixture-land");
  await expect.poll(() => scrollY).toBeGreaterThan(before);
});

test("the back control goes home, first in the header, with no key of its own", async () => {
  await page.viewport(1280, 800);
  await open("/fixture-land?x=-100&y=-150&res=0.5");
  const back = page.getByRole("link", { name: en.nav.worldMap, exact: true });
  await expect.element(back).toHaveAttribute("href", "/");
  expect(back.element().hasAttribute("aria-keyshortcuts")).toBe(false);
  expect(back.element().querySelector("kbd")).toBeNull();
  const menu = page.getByRole("button", {
    name: en.region.switch.replace("{{name}}", "Fixture Land"),
  });
  const backBox = back.element().getBoundingClientRect();
  const menuBox = menu.element().getBoundingClientRect();
  const searchBox = field().element().getBoundingClientRect();
  expect(backBox.left).toBe(searchBox.left);
  expect(menuBox.top).toBe(backBox.top);
  expect(menuBox.left - backBox.right).toBe(4);
  await expectHover(back);
  map().element().focus();
  await userEvent.keyboard(" ");
  await quiet();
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
  await quiet();
  expect(param("res")).toBe("0.5");
  await field().click();
  await userEvent.keyboard("-");
  await quiet();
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
  const crossing = "fixture-land/RoadSign/fixture_crossing";
  const door = "fixture-land/Entrance/fixture_house_door";
  blur();
  await userEvent.keyboard("n");
  expect(param("sel")).toBeNull();
  map().element().focus();
  await expect.poll(() => registrations().element().textContent).toContain("nextPin:on");
  await userEvent.keyboard("n");
  await expect.poll(() => param("sel")).toBe(crossing);
  await userEvent.keyboard("n");
  await expect.poll(() => param("sel")).toBe(MOUTH);
  await expect
    .element(page.getByRole("status").filter({ hasText: /in view$/ }))
    .toHaveTextContent("Entrance: pin 2 of 3 in view");
  await userEvent.keyboard("{Shift>}n{/Shift}{Shift>}n{/Shift}");
  await expect.poll(() => param("sel")).toBe(door);
  await expect.element(map()).toHaveFocus();
  expect(param("x")).toBe("50");
});

test("Skip to map is the page's first Tab stop, shows when focused, and moves the focus to the map", async () => {
  await page.viewport(1280, 800);
  await open("/fixture-land?x=0&y=0&res=1");
  blur();
  await userEvent.keyboard("{Tab}");
  const skip = page.getByRole("button", { name: en.region.skipToMap });
  await expect.element(skip).toHaveFocus();
  expect(skip.element().getBoundingClientRect().width).toBeGreaterThan(40);
  await userEvent.keyboard("{Enter}");
  await expect.element(map()).toHaveFocus();
});
