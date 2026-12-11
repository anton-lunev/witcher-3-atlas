/// <reference types="@vitest/browser-playwright" />
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { cdp, page, userEvent } from "vitest/browser";
import en from "../../src/i18n/locales/en/ui.json" with { type: "json" };
import { prepare, param } from "../agent/fixture.ts";
import { atRest, fill, quiet, serve } from "../browser.ts";
import { openApp, restoreUrl } from "../open-app.ts";
import { FULL_ENTRY_FILES } from "./browser-fixture.ts";
import { BESTIARY, WOLF } from "./data.ts";

const wolf = "Fixture Wolf";
const entity = "bestiary/fixture-wolf";
const { full, browse } = en.monster;
const dialog = () => page.getByRole("dialog", { name: wolf, exact: true });
const button = (name: string) => page.getByRole("button", { name, exact: true });
const open = () => button(fill(full.openOf, { name: wolf }));
const preview = fill(full.preview, { name: wolf });
const trigger = () => button(preview);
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
  for (const text of [
    "Beasts",
    "Level 5–7 in the open world",
    "Vitality (2 kinds) and Essence (1 kind)",
    "Regenerates",
    "2 places",
    "Other Land",
    "Fixture Land",
    "Igni Sign",
    "Aard",
    "Fire resistance",
    "-20%",
    "Force",
    "2.8%–4.2%",
    full.negative,
    full.scaling,
    full.immune,
    "Knock-down",
    full.carries,
    "Wolf Trophy",
    en.catalog.may,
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
  expect(getComputedStyle(oil.element()).color).toBe("rgb(43, 123, 255)");
  await expect.element(dialog().getByText("They fear fire.")).not.toBeInTheDocument();
  await dialog().getByText("Show spoilers · 2 more paragraphs").click();
  await expect.element(dialog().getByText("They fear fire.")).toBeVisible();
  await close().click();
  await expect.poll(() => param("entity")).toBeNull();
  expect(back).not.toHaveBeenCalled();
});

test("a flying entry omits absent sections and presents the only health type without counts", async () => {
  await openApp("/fixture-land?entity=bestiary/fixturedrowner");
  const other = page.getByRole("dialog", { name: browse.unnamed });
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

test("focus previews the row, keyboard opening traps focus and Escape goes back to the row action", async () => {
  const { router } = await openApp("/fixture-land");
  await tab().click();
  await expect.element(row()).toBeVisible();
  page.getByRole("textbox", { name: browse.levelTo }).element().focus();
  await userEvent.keyboard("{Tab}");
  await expect.element(row()).toHaveFocus();
  await expect.element(page.getByRole("dialog", { name: preview })).toBeVisible();
  await userEvent.keyboard("{Tab}");
  await expect.element(open()).toHaveFocus();
  await userEvent.keyboard("{Enter}");
  await expect.element(dialog()).toBeVisible();
  expect(param("entity")).toBe(entity);
  await userEvent.keyboard("{Tab}");
  await expect.element(button(full.copy)).toHaveFocus();
  await userEvent.keyboard("{Shift>}{Tab}{/Shift}");
  expect(dialog().element().contains(document.activeElement)).toBe(true);
  const back = vi.spyOn(router.history, "back");
  await userEvent.keyboard("{Escape}");
  await expect.poll(() => param("entity")).toBeNull();
  expect(back).toHaveBeenCalledOnce();
  await expect.element(open()).toHaveFocus();
});

test("the view keeps its selection under the entry, and Copy link reopens only the full entry", async () => {
  const write = vi.spyOn(navigator.clipboard, "writeText").mockResolvedValue(undefined);
  const { router } = await openApp(`/fixture-land?monster=${WOLF}`);
  await open().click();
  await expect.element(dialog()).toBeVisible();
  expect(param("monster")).toBe(WOLF);
  await button(full.copy).click();
  await expect.poll(() => write.mock.calls.length).toBe(1);
  const link = new URL(write.mock.calls[0]![0]);
  expect([...link.searchParams]).toEqual([["entity", entity]]);
  await close().click();
  await expect.element(open()).toHaveFocus();
  expect(param("monster")).toBe(WOLF);
  router.history.push(link.pathname + link.search);
  await expect.element(dialog()).toBeVisible();
  expect(param("monster")).toBeNull();
  await button(fill(full.mapOf, { name: wolf })).click();
  await expect.poll(() => param("monster")).toBe(WOLF);
  expect(param("entity")).toBeNull();
});

test.each([
  [1440, 900],
  [390, 844],
])(
  "the preview and full entry fit at %i × %i, including the columns, headings and header",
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
    await expect.element(card.getByText("2 places")).toBeVisible();
    await expect.element(card.getByText("-20%")).toBeVisible();
    await expect.element(card.getByText("Beast Oil")).toBeInTheDocument();
    await quiet();
    const bounds = card.element().getBoundingClientRect();
    expect(bounds.left).toBeGreaterThanOrEqual(0);
    expect(bounds.right).toBeLessThanOrEqual(width);
    expect(bounds.bottom).toBeLessThanOrEqual(height);
    await card.getByText(full.open, { exact: true }).click();
    await expect.element(dialog().getByText("Wolf Trophy")).toBeVisible();
    await document.fonts.ready;
    const near = (a: number, b: number) => expect(Math.abs(a - b)).toBeLessThanOrEqual(0.5);
    const frame = dialog().element().getBoundingClientRect();
    const title = dialog().getByRole("heading", { name: wolf }).element().getBoundingClientRect();
    const copy = button(full.copy).element().getBoundingClientRect();
    const x = close().element().getBoundingClientRect();
    near(copy.width, 44);
    near(copy.height, 44);
    near(x.width, 44);
    near(x.height, 44);
    near(x.right, frame.right - 4);
    near(x.top, frame.top + 4);
    near(copy.right, x.left);
    near(copy.top, x.top);
    near(title.left + title.width / 2, frame.left + frame.width / 2);
    near(title.top + title.height / 2, copy.top + copy.height / 2);
    const article = dialog().getByRole("article").element();
    const [left, right] = [...article.children].map((node) => node.getBoundingClientRect());
    if (width >= 1024) {
      near(left!.top, right!.top);
      near(left!.right + 32, right!.left);
    } else {
      near(frame.width, width);
      near(frame.height, height);
      near(left!.left, right!.left);
      near(left!.right, right!.right);
      near(left!.bottom + 20, right!.top);
    }
    expect(article.scrollWidth).toBeLessThanOrEqual(article.clientWidth);
    const headings = article.querySelectorAll("h5,h6");
    expect(headings.length).toBeGreaterThanOrEqual(8);
    for (const h of headings)
      near(h.nextElementSibling!.getBoundingClientRect().top - h.getBoundingClientRect().bottom, 4);
    await userEvent.keyboard("{Escape}");
    await expect.element(trigger()).toHaveFocus();
  },
);
