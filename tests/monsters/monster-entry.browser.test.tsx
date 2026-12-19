/// <reference types="@vitest/browser-playwright" />
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { cdp, page, userEvent } from "vitest/browser";
import { render } from "vitest-browser-react";
import { App } from "../../src/App.tsx";
import en from "../../src/i18n/locales/en/ui.json" with { type: "json" };
import { createAppRouter } from "../../src/router.tsx";
import { prepare, param } from "../agent/fixture.ts";
import { atRest, fill, serve, settled } from "../browser.ts";
import { openApp, restoreUrl } from "../open-app.ts";
import { FULL_ENTRY_FILES } from "./browser-fixture.ts";
import { Q1 } from "../quests/data.ts";
import { BESTIARY, WOLF } from "./data.ts";

const wolf = "Fixture Wolf";
const entity = "bestiary/fixture-wolf";
const { full, browse } = en.monster;
const dialog = () =>
  page.getByRole("dialog", { name: fill(full.dialog, { name: wolf }), exact: true });
const button = (name: string) => page.getByRole("button", { name, exact: true });
const open = () => button(fill(full.openOf, { name: wolf }));
const preview = fill(full.preview, { name: wolf });
const trigger = () => button(preview);
const fromPreview = () => button(fill(full.openPreview, { name: wolf }));
const row = () => button(fill(browse.choose, { name: wolf }));
const close = () => button(fill(full.close, { name: wolf }));
const tab = () => page.getByRole("tab", { name: browse.tab });
const url = "/fixture-land?entity=" + entity;

beforeEach(async () => {
  await prepare();
  serve(FULL_ENTRY_FILES);
});
afterEach(() => {
  vi.restoreAllMocks();
  restoreUrl();
});

test("a cold entry shows the whole journal, with only unlocked paragraphs, and replaces on close", async () => {
  const { router } = await openApp(url);
  const back = vi.spyOn(router.history, "back");
  await expect.element(dialog().getByText("Wolves hunt in packs.")).toBeVisible();
  await expect.element(dialog().getByRole("heading", { name: wolf, exact: true })).toHaveFocus();
  for (const text of [
    "Beasts",
    "Level 5–7 in the open world",
    "Vitality (2 kinds) and Essence (1 kind)",
    "Regenerates",
    "2 spawn sites",
    "Other Land",
    "Fixture Land",
    "Igni Sign",
    "Aard",
    "Fire",
    "-20%",
    "Force",
    "2.8%–4.2%",
    full.negative,
    full.scaling,
    full.immune,
    "Knock-down and Burning",
    full.carries,
    "Wolf Trophy",
    en.monster.mayDrop,
    "Fixture Sword",
    "Contract: The Fixture Pack",
  ]) {
    await expect.element(dialog().getByText(text, { exact: true })).toBeVisible();
  }
  expect(dialog().getByText("1 spawn site", { exact: true }).elements()).toHaveLength(2);
  const oil = dialog().getByRole("button", {
    name: "Oil bonus from Beast Oil against Fixture Wolf",
  });
  await expect.element(oil).toBeVisible();
  await expect.element(dialog().getByText("They fear fire.")).not.toBeInTheDocument();
  await dialog().getByText("Show spoilers · 2 more paragraphs").click();
  await expect.element(dialog().getByText("They fear fire.")).toBeVisible();
  await close().click();
  await expect.poll(() => param("entity")).toBeNull();
  expect(back).not.toHaveBeenCalled();
});

test("the preview and journal mark full resistance as immune", async () => {
  await openApp("/fixture-land");
  await tab().click();
  const name = browse.unnamed;
  const label = fill(full.preview, { name });
  await button(label).click();
  const card = page.getByRole("dialog", { name: label });
  const value = fill(en.monster.immuneValue, { value: "100%" });
  await expect
    .element(card.getByRole("row", { name: `Poison ${value}`, exact: true }))
    .toBeVisible();
  await button(fill(full.openPreview, { name })).click();
  const journal = page.getByRole("dialog", { name: fill(full.dialog, { name }) });
  await expect
    .element(journal.getByRole("row", { name: `Poison ${value}`, exact: true }))
    .toBeVisible();
});

test("a flying entry omits absent sections and presents the only health type without counts", async () => {
  await openApp("/fixture-land?entity=bestiary/fixturedrowner");
  const other = page.getByRole("dialog", { name: fill(full.dialog, { name: browse.unnamed }) });
  await expect.element(other.getByText("Essence", { exact: true })).toBeVisible();
  await expect.element(other.getByText(full.flies)).toBeVisible();
  await expect.element(other.getByText("Poison, Bleeding, and Burning")).toBeVisible();
  for (const text of [
    full.regenerates,
    en.monster.contracts,
    en.monster.drops,
    en.monster.weaknesses,
    full.negative,
  ])
    expect(other.getByText(text).query()).toBeNull();
});

test("a minimal entry has no empty sections or map action", async () => {
  const file = FULL_ENTRY_FILES[`/${BESTIARY}`];
  const { id, tag, nameStringId, expansion, source } = file.entries[0]!;
  serve({
    ...FULL_ENTRY_FILES,
    [`/${BESTIARY}`]: {
      ...file,
      entries: [
        {
          id,
          tag,
          nameStringId,
          expansion,
          source,
          weaknesses: [],
          descriptions: [],
          drops: [],
          quests: [],
          regions: [],
        },
      ],
    },
  });
  await openApp(url);
  await expect.element(dialog().getByRole("article")).toBeInTheDocument();
  expect(dialog().element().querySelector("section,table,article button")).toBeNull();
});

test("the pointer can cross the information button into the preview and leave it", async () => {
  await openApp("/fixture-land");
  await tab().click();
  await row().hover();
  const card = page.getByRole("dialog", { name: preview });
  await expect.element(card).toBeVisible();
  await settled();
  const line = row().element().getBoundingClientRect();
  const box = card.element().getBoundingClientRect();
  for (let x = line.right - 48; x <= box.left + 5; x += 2) {
    await cdp().send("Input.dispatchMouseEvent", {
      type: "mouseMoved",
      x,
      y: line.top + line.height / 2,
    });
  }
  await expect.element(fromPreview()).toBeVisible();
  await fromPreview().hover();
  await tab().hover();
  await expect.element(card).not.toBeInTheDocument();
});

test("Escape closes an item popover before the journal, which keeps map shortcuts inactive", async () => {
  await openApp(url);
  const item = dialog().getByRole("button", { name: /^Wolf Trophy,/ });
  await expect.element(item).toBeVisible();
  item.element().focus();
  await userEvent.keyboard("{Enter}");
  const tip = page.getByRole("dialog", { name: "Wolf Trophy", exact: true });
  await expect.element(tip).toBeVisible();
  await userEvent.keyboard("{Escape}");
  await expect.element(tip).not.toBeInTheDocument();
  await expect.element(item).toHaveFocus();
  await userEvent.keyboard("?");
  await settled();
  expect(page.getByRole("dialog", { name: en.shortcuts.heading }).query()).toBeNull();
  expect(location.pathname).toBe(`/${entity}`);
  await userEvent.keyboard("{Escape}");
  await expect.poll(() => param("entity")).toBeNull();
});

test("focus previews the row, keyboard opening traps focus and Escape goes back to the row action", async () => {
  const { router } = await openApp("/fixture-land");
  await tab().click();
  await expect.element(row()).toBeVisible();
  page.getByRole("textbox", { name: browse.levelTo }).element().focus();
  await userEvent.keyboard("{Tab}");
  await expect.element(row()).toHaveFocus();
  await expect.element(page.getByRole("dialog", { name: preview })).toBeVisible();
  // The entry's address waits for the published slugs, or for the names they fall back to.
  await expect.element(fromPreview()).toBeEnabled();
  await userEvent.keyboard("{Tab}");
  await expect.element(trigger()).toHaveFocus();
  await userEvent.keyboard("{Tab}");
  await expect.element(fromPreview()).toHaveFocus();
  await userEvent.keyboard("{Enter}");
  await expect.element(dialog()).toBeVisible();
  expect(location.pathname).toBe(`/${entity}`);
  await expect.element(dialog().getByRole("heading", { name: wolf, exact: true })).toHaveFocus();
  await userEvent.keyboard("{Tab}");
  await expect.element(button(full.copy)).toHaveFocus();
  await userEvent.keyboard("{Shift>}{Tab}{/Shift}");
  const contract = dialog().getByRole("button", { name: /Contract: The Fixture Pack/ });
  await expect.element(contract).toHaveFocus();
  await userEvent.keyboard("{Tab}");
  await expect.element(button(full.copy)).toHaveFocus();
  const back = vi.spyOn(router.history, "back");
  // Reached by Tab, Copy link shows its tooltip, which takes the first Escape (docs/ui.md 6.8).
  const tip = page.getByRole("tooltip", { name: full.copy, exact: true });
  await expect.element(tip).toBeVisible();
  await userEvent.keyboard("{Escape}");
  await expect.element(tip).not.toBeInTheDocument();
  await expect.element(button(full.copy)).toHaveFocus();
  await userEvent.keyboard("{Escape}");
  await expect.poll(() => param("entity")).toBeNull();
  expect(back).toHaveBeenCalledOnce();
  await expect.element(trigger()).toHaveFocus();
});

test("a fresh router opens the public entry without the previous visit's selection or Back step", async () => {
  const { router, screen, registry } = await openApp(`/fixture-land?monster=${WOLF}`);
  await open().click();
  await expect.element(dialog()).toBeVisible();
  expect(router.state.location.search.monster).toBe(WOLF);
  await screen.unmount();

  // A reload keeps the browser history, including the state written for this visit.
  const fresh = createAppRouter();
  const back = vi.spyOn(fresh.history, "back");
  await render(<App router={fresh} registry={registry} />);
  await expect.element(dialog()).toBeVisible();
  expect(fresh.state.location.search.monster).toBeUndefined();
  await close().click();
  await expect.poll(() => location.pathname).toBe("/fixture-land");
  expect(param("monster")).toBeNull();
  expect(back).not.toHaveBeenCalled();
});

test("two visits to the same entry keep their own selections on Back and Forward", async () => {
  const { router } = await openApp(`/fixture-land?monster=${WOLF}`);
  await open().click();
  await expect.element(dialog()).toBeVisible();
  router.history.push("/fixture-land");
  await expect.element(dialog()).not.toBeInTheDocument();
  await tab().click();
  await trigger().click();
  await fromPreview().click();
  await expect.element(dialog()).toBeVisible();
  expect(router.state.location.search.monster).toBeUndefined();
  router.history.back();
  await expect.element(dialog()).not.toBeInTheDocument();
  router.history.back();
  await expect.element(dialog()).toBeVisible();
  expect(router.state.location.search.monster).toBe(WOLF);
  router.history.forward();
  await expect.element(dialog()).not.toBeInTheDocument();
  router.history.forward();
  await expect.element(dialog()).toBeVisible();
  expect(router.state.location.search.monster).toBeUndefined();
});

test("the view keeps its selection under the entry, and Copy link reopens only the full entry", async () => {
  const write = vi.spyOn(navigator.clipboard, "writeText").mockResolvedValue(undefined);
  const { router } = await openApp(`/fixture-land?monster=${WOLF}`);
  for (const name of ["Beast Oil", "Fixture Sword"]) {
    const link = page
      .getByRole("button", { name: new RegExp(`^${name},`) })
      .getByText(name, { exact: true });
    await expect.element(link).toBeVisible();
  }
  await open().click();
  await expect.element(dialog()).toBeVisible();
  // The address is the entry's own; closing steps back to the view.
  expect(location.pathname).toBe(`/${entity}`);
  await button(full.copy).click();
  await expect.poll(() => write.mock.calls.length).toBe(1);
  const link = new URL(write.mock.calls[0]![0]);
  expect(link.pathname + link.search).toBe(`/${entity}`);
  await close().click();
  await expect.element(open()).toHaveFocus();
  await expect.element(dialog()).not.toBeInTheDocument();
  expect(param("monster")).toBe(WOLF);
  // Forward reopens the entry over this visit's selection; the copied address opens it alone.
  router.history.forward();
  await expect.element(dialog()).toBeVisible();
  expect(router.state.location.search.monster).toBe(WOLF);
  await close().click();
  await expect.element(open()).toHaveFocus();
  router.history.push(link.pathname + link.search);
  await expect.element(dialog()).toBeVisible();
  expect(router.state.location.search.monster).toBeUndefined();
  await button(fill(full.mapOf, { name: wolf })).click();
  await expect.poll(() => param("monster")).toBe(WOLF);
  expect(param("entity")).toBeNull();
});

test.each([
  ["monster", WOLF, /Show Fixture Wolf on map/],
  ["quest", Q1, /Contract: The Fixture Pack/],
  ["item", "9001150", /Oil bonus from Beast Oil/],
] as const)(
  "Back after a journal %s action returns to the underlying page",
  async (key, value, name) => {
    const { router } = await openApp("/fixture-land");
    await tab().click();
    await trigger().click();
    await fromPreview().click();
    await expect.element(dialog()).toBeVisible();
    await dialog().getByRole("button", { name }).click();
    await expect.poll(() => param(key)).toBe(value);
    expect(param("entity")).toBeNull();
    router.history.back();
    await expect.poll(() => param(key)).toBeNull();
    expect(param("entity")).toBeNull();
    await expect.element(dialog()).not.toBeInTheDocument();
  },
);

test("Escape dismisses the picture and manual copy one layer at a time", async () => {
  vi.spyOn(navigator.clipboard, "writeText").mockRejectedValue(new Error());
  await openApp(`/fixture-land?monster=${WOLF}`);
  await open().click();
  const enlarge = dialog().getByRole("button", { name: /Enlarge picture/ });
  await enlarge.click();
  await expect.element(page.getByRole("img", { name: /Fixture Wolf/ })).toBeVisible();
  await userEvent.keyboard("{Escape}");
  await expect.element(enlarge).toHaveFocus();
  await userEvent.keyboard("q");
  await settled();
  expect(location.pathname).toBe(`/${entity}`);
  await button(full.copy).click();
  await expect.element(page.getByRole("textbox", { name: en.share.manual })).toHaveFocus();
  await userEvent.keyboard("{Escape}");
  await expect.element(button(full.copy)).toHaveFocus();
  expect(location.pathname).toBe(`/${entity}`);
  // Focus back on Copy link by the keyboard shows its tooltip, the next layer Escape closes.
  const tip = page.getByRole("tooltip", { name: full.copy, exact: true });
  await expect.element(tip).toBeVisible();
  await userEvent.keyboard("{Escape}");
  await expect.element(tip).not.toBeInTheDocument();
  await expect.element(button(full.copy)).toHaveFocus();
  await userEvent.keyboard("{Escape}");
  await expect.element(open()).toHaveFocus();
  expect(param("entity")).toBeNull();
  expect(param("monster")).toBe(WOLF);
});

test.each([
  [1440, 900],
  [390, 844],
])(
  "at %i × %i the preview opens from its row and the full entry from it, with its headings",
  async (width, height) => {
    await page.viewport(width, height);
    await openApp("/fixture-land");
    await tab().click();
    if (width < 1024) {
      button(en.layout.handle).element().focus();
      await userEvent.keyboard("{End}");
      await atRest(page.getByRole("dialog", { name: en.layout.panels }).element());
    }
    await expect.element(row()).toBeVisible();
    expect(open().query()).toBeNull();
    if (width >= 1024) await row().hover();
    else {
      await cdp().send("Emulation.setTouchEmulationEnabled", { enabled: true, maxTouchPoints: 1 });
      try {
        const { x, y, width, height } = trigger().element().getBoundingClientRect();
        await cdp().send("Input.dispatchTouchEvent", {
          type: "touchStart",
          touchPoints: [{ x: x + width / 2, y: y + height / 2 }],
        });
        await cdp().send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
      } finally {
        await cdp().send("Emulation.setTouchEmulationEnabled", { enabled: false });
      }
    }
    const card = page.getByRole("dialog", { name: preview });
    await expect.element(card.getByText("Vitality (2 kinds) and Essence (1 kind)")).toBeVisible();
    await expect.element(card.getByText("2 spawn sites")).toBeVisible();
    await expect.element(card.getByText("-20%")).toBeVisible();
    await expect.element(card.getByText("Beast Oil")).toBeVisible();
    const weaknesses = card.element().querySelectorAll("ul li");
    expect([...weaknesses].map((row) => row.textContent)).toEqual([
      "Beast Oil",
      "Igni Sign",
      "Aard",
    ]);
    await card.getByText(full.open, { exact: true }).click();
    await expect.element(dialog().getByText("Wolf Trophy")).toBeVisible();
    const article = dialog().getByRole("article").element();
    const headings = article.querySelectorAll("h2,h3");
    expect(headings).toHaveLength(9);
    for (const h of headings)
      expect(h.tagName).toBe(h.parentElement!.matches("section") ? "H2" : "H3");
    await userEvent.keyboard("{Escape}");
    await expect.element(trigger()).toHaveFocus();
  },
);
