/// <reference types="@vitest/browser-playwright" />
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { cdp, page, userEvent } from "vitest/browser";
import { render } from "vitest-browser-react";
import { App } from "../../src/App.tsx";
import en from "../../src/i18n/locales/en/ui.json" with { type: "json" };
import { createAppRouter } from "../../src/router.tsx";
import { prepare, param } from "../agent/fixture.ts";
import { atRest, fill, near, serve, settled } from "../browser.ts";
import { openApp, restoreUrl } from "../open-app.ts";
import { capsOffset } from "../ui/caps.ts";
import { FULL_ENTRY_FILES } from "./browser-fixture.ts";
import { Q1 } from "../quests/data.ts";
import { BESTIARY, BESTIARY_STRINGS, bestiaryStringsJson, WOLF } from "./data.ts";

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
  expect(oil.element().getBoundingClientRect().height).toBeGreaterThanOrEqual(24);
  await document.fonts.ready;
  expect(Math.abs(capsOffset(oil.element())!)).toBeLessThanOrEqual(0.5);
  expect(getComputedStyle(oil.element()).color).toBe("rgb(43, 123, 255)");
  for (const link of [
    oil.element(),
    dialog()
      .getByRole("button", { name: /^Beast Oil,/ })
      .getByText("Beast Oil")
      .element(),
    ...["Wolf Trophy", "Fixture Sword"].map((name) =>
      dialog().getByText(name, { exact: true }).element(),
    ),
  ]) {
    const style = getComputedStyle(link);
    expect(style.textDecorationLine).toBe("underline");
    expect(style.textDecorationColor).toBe(getComputedStyle(oil.element()).textDecorationColor);
  }
  const contract = getComputedStyle(
    dialog()
      .getByRole("button", { name: /Contract: The Fixture Pack/ })
      .element(),
  );
  expect(contract.textDecorationLine).toBe("underline");
  expect(contract.color).toBe("rgb(255, 204, 0)");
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
  expect(dialog().getByRole("article").element().getBoundingClientRect().height).toBe(0);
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
  expect(Math.abs(box.left - line.right)).toBeLessThanOrEqual(0.5);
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
  expect(getComputedStyle(dialog().element()).outlineStyle).toBe("none");
  await userEvent.keyboard("{Tab}");
  await expect.element(button(full.copy)).toHaveFocus();
  expect(getComputedStyle(button(full.copy).element()).outlineStyle).toBe("solid");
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
    expect(getComputedStyle(link.element()).textDecorationLine).toBe("underline");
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
  "the preview and full entry fit at %i × %i, including the columns, headings and header",
  async (width, height) => {
    serve({
      ...FULL_ENTRY_FILES,
      [`/${BESTIARY_STRINGS}`]: {
        ...bestiaryStringsJson,
        strings: { ...bestiaryStringsJson.strings, "9001110": "Wolves hunt in packs. ".repeat(30) },
      },
    });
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
    const info = trigger().element().getBoundingClientRect();
    const main = row().element().getBoundingClientRect();
    near(info.width, 44);
    near(info.height, 44);
    near(info.right, main.right);
    near(info.top + info.height / 2, main.top + main.height / 2);
    near(parseFloat(getComputedStyle(row().element()).paddingInlineEnd), info.width);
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
    for (const weakness of weaknesses) {
      const text = document.createRange();
      text.selectNodeContents(weakness.lastChild!);
      const label = text.getBoundingClientRect();
      expect(label.width).toBeGreaterThan(1);
      expect(label.left).toBeGreaterThanOrEqual(weakness.getBoundingClientRect().left);
      expect(getComputedStyle(weakness.lastElementChild ?? weakness).clip).toBe("auto");
    }
    await settled();
    expect(getComputedStyle(card.element()).backdropFilter).toBe("blur(8px)");
    expect(card.element().parentElement?.closest(".w3-glass")).toBeNull();
    const bounds = card.element().getBoundingClientRect();
    expect(bounds.top).toBeGreaterThanOrEqual(0);
    expect(bounds.left).toBeGreaterThanOrEqual(0);
    expect(bounds.right).toBeLessThanOrEqual(width);
    expect(bounds.bottom).toBeLessThanOrEqual(height);
    const checkBlocks = (parent: Element) => {
      const blocks = [...parent.children]
        .map((node) => node.getBoundingClientRect())
        .filter((rect) => rect.height > 0);
      expect(blocks.length).toBeGreaterThan(1);
      for (const [index, block] of blocks.entries()) {
        if (index > 0) near(block.top - blocks[index - 1]!.bottom, 10);
      }
    };
    const previewPanel = card.element();
    checkBlocks(previewPanel);
    near(previewPanel.firstElementChild!.getBoundingClientRect().top - bounds.top, 8);
    near(bounds.bottom - previewPanel.lastElementChild!.getBoundingClientRect().bottom, 8);
    for (const heading of previewPanel.querySelectorAll("h4,h5")) {
      const range = document.createRange();
      range.selectNodeContents(heading);
      near(range.getBoundingClientRect().left, bounds.left + 8);
      near(
        heading.nextElementSibling!.getBoundingClientRect().top -
          heading.getBoundingClientRect().bottom,
        4,
      );
    }
    const [entryAction, mapAction] = [...previewPanel.querySelectorAll("button")].map((node) =>
      node.getBoundingClientRect(),
    );
    near(entryAction!.height, 40);
    near(mapAction!.height, 40);
    near(mapAction!.left - entryAction!.right, 10);
    await card.getByText(full.open, { exact: true }).click();
    await expect.element(dialog().getByText("Wolf Trophy")).toBeVisible();
    await document.fonts.ready;
    const frame = dialog().element().getBoundingClientRect();
    if (width < 1024) {
      near(frame.left, 0);
      near(frame.top, 0);
    }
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
    near(article.getBoundingClientRect().left, frame.left + 8);
    near(article.getBoundingClientRect().top, title.bottom + 8);
    for (const column of article.children) checkBlocks(column);
    const [left, right] = [...article.children].map((node) => node.getBoundingClientRect());
    if (width >= 1024) {
      near(left!.top, right!.top);
      near(left!.right + 10, right!.left);
      near(left!.width * 1.5, right!.width);
    } else {
      near(frame.width, width);
      near(frame.height, height);
      near(left!.left, right!.left);
      near(left!.right, right!.right);
      near(left!.bottom + 10, right!.top);
    }
    expect(article.scrollWidth).toBeLessThanOrEqual(article.clientWidth);
    const headings = article.querySelectorAll("h2,h3");
    expect(headings).toHaveLength(9);
    for (const h of headings) {
      expect(h.tagName).toBe(h.parentElement!.matches("section") ? "H2" : "H3");
      const text = document.createRange();
      text.selectNodeContents(h);
      const column = article.firstElementChild!.contains(h) ? left! : right!;
      near(text.getBoundingClientRect().left, column.left);
      near(h.nextElementSibling!.getBoundingClientRect().top - h.getBoundingClientRect().bottom, 4);
    }
    const body = dialog().element().querySelector<HTMLElement>(".w3-scroll")!;
    near(body.getBoundingClientRect().top, title.bottom);
    const header = dialog().getByRole("heading", { name: wolf }).element().parentElement!;
    expect(header.querySelector(".w3-frame:not([role=tooltip])")).toBeNull();
    expect(getComputedStyle(header).borderBottomWidth).toBe("0px");
    expect(getComputedStyle(dialog().element()).backdropFilter).toBe("none");
    expect(getComputedStyle(header.parentElement!).backgroundColor).toBe("rgb(14, 13, 12)");
    body.scrollTop = 100;
    await settled();
    near(body.scrollTop, 100);
    near(body.getBoundingClientRect().top, title.bottom);
    near(header.getBoundingClientRect().top, title.top);
    const underTitle = document.elementsFromPoint(right!.left + right!.width / 2, title.bottom - 1);
    expect(underTitle.some((node) => body.contains(node))).toBe(false);
    expect(article.getBoundingClientRect().top).toBeLessThan(title.top);
    near(dialog().element().scrollTop, 0);
    await userEvent.keyboard("{Escape}");
    await expect.element(trigger()).toHaveFocus();
  },
);
