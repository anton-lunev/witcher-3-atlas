/// <reference types="@vitest/browser-playwright" />
import { afterEach, beforeEach, expect, test } from "vitest";
import { cdp, page, userEvent } from "vitest/browser";
import { loadLocaleFont } from "../../src/fonts.ts";
import i18n from "../../src/i18n/i18n.ts";
import ru from "../../src/i18n/locales/ru/ui.json" with { type: "json" };
import en from "../../src/i18n/locales/en/ui.json" with { type: "json" };
import { capsOffset } from "./caps.ts";
import { CROSSING, prepare, SMITH } from "../agent/fixture.ts";
import { SAVE_FILES } from "../saves/save-fixture.ts";
import { atRest, fill, near, serve, settled } from "../browser.ts";
import { FULL_ENTRY_FILES } from "../monsters/browser-fixture.ts";
import { WOLF } from "../monsters/data.ts";
import { card, field, openApp, restoreUrl } from "../open-app.ts";

// The scale in docs/ui.md §9.6, measured on the real panels to 0.5 px.
const CONTROL = 40;
const INSET = 8;
const TOOLS = 6;
const BLOCK = 10;
const RULE = 4;
const HEADING = 4;
const CONTENT = "h2, h3, p.w3-type-counter, ul";

beforeEach(async () => {
  await prepare();
  serve(FULL_ENTRY_FILES);
});
afterEach(async () => {
  restoreUrl();
  document.documentElement.lang = "en";
  if (i18n.language !== "en") await i18n.changeLanguage("en");
  await cdp().send("Emulation.setTouchEmulationEnabled", { enabled: false });
});

const box = (element: Element) => element.getBoundingClientRect();

const openTab = async (name: string): Promise<HTMLElement> => {
  const tab = page.getByRole("tab", { name });
  await expect.element(tab).toBeVisible();
  if (tab.element().getAttribute("aria-selected") !== "true") await tab.click();
  await expect.element(tab).toHaveAttribute("aria-selected", "true");
  const active = page.getByRole("tabpanel", { name });
  await expect.element(active).toBeVisible();
  // The lazy browsers select their tabs before the tools and lists replace the fallback.
  if (name === i18n.t("items.browse.tab") || name === i18n.t("monster.browse.tab"))
    await expect.element(active.getByRole("searchbox")).toBeVisible();
  const panel = active.element();
  if (!(panel instanceof HTMLElement)) throw new Error(`the ${name} panel is not open`);
  await expect.poll(() => tops(panel, -Infinity).length).toBeGreaterThan(0);
  // Filters keeps one tool, View, above its first group.
  await expect
    .poll(() => toolsOf(panel).length)
    .toBeGreaterThan(name === i18n.t("filters.heading") ? 0 : 1);
  await document.fonts.ready;
  return panel;
};

const tops = (panel: HTMLElement, from: number) =>
  [...panel.querySelectorAll(CONTENT)]
    .map((element) => box(element))
    .filter((bounds) => bounds.height > 0 && bounds.top >= from)
    .map((bounds) => bounds.top);

const inviteOf = (panel: HTMLElement) =>
  [...panel.querySelectorAll("[role=group]")].find((group) =>
    group.textContent.startsWith(en.save.invite.title),
  );

// A panel's tools are the controls above its first heading, count line or list. The completion
// card's trigger lies over the completion figure, and the invitation to link a save is a block of
// its own: neither is a tool.
const toolsOf = (panel: HTMLElement): ReadonlyArray<HTMLElement> => {
  const end = Math.min(Infinity, ...tops(panel, -Infinity));
  const tool = "label:has([role=checkbox]), button, .w3-frame-input, [role=radiogroup]";
  const invite = inviteOf(panel);
  return [...panel.querySelectorAll<HTMLElement>(tool)].filter((element) => {
    const bounds = box(element);
    return (
      bounds.height > 0 &&
      bounds.top < end &&
      element.parentElement?.closest(tool) === null &&
      element.getAttribute("aria-label") !== en.completion.details &&
      !(invite?.contains(element) ?? false)
    );
  });
};

const rowsOf = (controls: ReadonlyArray<HTMLElement>) => {
  const rows = new Map<number, Array<HTMLElement>>();
  for (const control of controls) {
    const top = Math.round(box(control).top);
    rows.set(top, [...(rows.get(top) ?? []), control]);
  }
  return [...rows.entries()]
    .toSorted(([a], [b]) => a - b)
    .map(([, row]) => row.toSorted((a, b) => box(a).left - box(b).left));
};

// A rule in the Filters tab stands 4 px from the blocks on either side, the room around a header.
const ruledBetween = (panel: HTMLElement, bottom: number, top: number) =>
  [...panel.querySelectorAll(".border-b")].some((rule) => {
    const edge = box(rule).bottom;
    return edge > bottom && edge <= top;
  });

const toolsBottom = (panel: HTMLElement) => {
  const invite = inviteOf(panel);
  // The invitation to link a save closes the Filters tab's top block (docs/ui.md 6.5).
  const last = Math.max(
    ...toolsOf(panel).map((tool) => box(tool).bottom),
    invite === undefined ? -Infinity : box(invite).bottom,
  );
  const hint = panel.querySelector("p[id]");
  if (!hint || hint.textContent !== en.monster.browse.knownUnavailable) return last;
  near(box(hint).top - last, TOOLS, "known checkbox to hint");
  return box(hint).bottom;
};

const TABS = [
  en.filters.heading,
  en.quests.heading,
  en.gwent.checklist.heading,
  en.items.browse.tab,
  en.monster.browse.tab,
];

test.each(TABS)(
  "the %s tab's tools are 40 px tall, 8 px in from the panel, 6 px apart with their caps on the middle, and the content one block gap below",
  async (name) => {
    await page.viewport(1440, 900);
    await openApp("/fixture-land");
    const panel = await openTab(name);
    const outer = box(panel);
    const tools = toolsOf(panel);
    const first = tools[0];
    expect(first, name).toBeTruthy();
    near(box(first!).top - outer.top, INSET, `${name} top inset`);
    for (const tool of tools) {
      near(box(tool).height, CONTROL, `${tool.textContent} height`);
      const label = tool.querySelector("input, [role=radio]") ?? tool;
      expect(getComputedStyle(label).fontSize).toBe("20px");
      expect(getComputedStyle(label).textTransform).toBe("none");
      if (tool.matches(".w3-frame-input"))
        near(parseFloat(getComputedStyle(label).paddingInlineStart), INSET, "field padding");
    }
    // In Filters the completion figure, not a tool, starts the top row.
    const starts = name === en.filters.heading ? [tools[0]!.parentElement!, ...tools] : tools;
    near(Math.min(...starts.map((tool) => box(tool).left)) - outer.left, INSET, "left inset");
    near(outer.right - Math.max(...tools.map((tool) => box(tool).right)), INSET, "right inset");
    const rows = rowsOf(tools);
    rows.slice(1).forEach((row, index) => {
      const bottom = Math.max(...(rows[index] ?? []).map((tool) => box(tool).bottom));
      // A level field's caption sits one heading gap above it and starts the row (docs/ui.md 6.25).
      const caption = row[0]?.parentElement?.previousElementSibling;
      const captioned = caption?.matches("span[aria-hidden=true]") === true;
      if (captioned) near(box(row[0]!).top - box(caption!).bottom, HEADING, "caption gap");
      const top = box(captioned ? caption! : (row[0] ?? panel)).top;
      const gap = ruledBetween(panel, bottom, top) ? 2 * RULE + 1 : TOOLS;
      near(top - bottom, gap, `gap above ${row[0]?.textContent}`);
    });
    for (const row of rows) {
      row.slice(1).forEach((tool, index) => {
        const before = box(row[index] ?? tool).right;
        near(box(tool).left - before, TOOLS, `gap before ${tool.textContent}`);
      });
      for (const tool of row) {
        const offset = capsOffset(tool);
        if (offset !== undefined) near(offset, 0, `${tool.textContent} caps from the middle`);
      }
    }
    const last = toolsBottom(panel);
    const next = Math.min(...tops(panel, last));
    if (
      name === en.gwent.checklist.heading ||
      name === en.items.browse.tab ||
      name === en.monster.browse.tab
    ) {
      expect(box(panel.querySelector("p.w3-type-counter")!).top).toBe(next);
      near(next - last, BLOCK, `${name} tools to count`);
    } else {
      near(next - last, ruledBetween(panel, last, next) ? 2 * RULE + 1 : BLOCK, "tools to content");
    }
  },
);

test("count lines share the same inset, type and colour across tabs", async () => {
  await page.viewport(1440, 900);
  await openApp("/fixture-land");
  const looks = new Set<string>();
  for (const name of [en.gwent.checklist.heading, en.items.browse.tab, en.monster.browse.tab]) {
    const panel = await openTab(name);
    const count = panel.querySelector<HTMLElement>("p.w3-type-counter");
    expect(count, name).not.toBeNull();
    if (count === null) continue;
    const style = getComputedStyle(count);
    looks.add(`${style.fontSize} ${style.fontWeight} ${style.color}`);
    near(box(count).left, box(panel).left + INSET, name);
    expect(style.fontSize).toBe("20px");
    expect(style.fontWeight).toBe("400");
  }
  expect([...looks]).toHaveLength(1);
});

const controlsShown = (root: ParentNode) =>
  [...root.querySelectorAll<HTMLElement>(".w3-control.w3-frame, .w3-frame-input")].filter(
    (element) => box(element).height > 0,
  );

const expectControls = (root: ParentNode, surface: string) => {
  const controls = controlsShown(root);
  expect(controls.length, surface).toBeGreaterThan(0);
  for (const control of controls) {
    const label = `${surface}: ${control.textContent}`;
    near(box(control).height, CONTROL, `${label} height`);
    const offset = capsOffset(control);
    if (offset !== undefined) near(offset, 0, `${label} caps from the middle`);
  }
};

test.each([1024, 1536])(
  "the item view aligns with the column and centres its controls at %i px",
  async (width) => {
    await page.viewport(width, 900);
    await openApp("/fixture-land?item=9000704");
    const heading = fill(en.items.heading, { name: "Fixture Coin" });
    await expect.element(page.getByRole("heading", { name: heading })).toBeVisible();
    await settled();
    await document.fonts.ready;
    const view = page.getByRole("region", { name: heading });
    await expect.element(view.getByRole("button", { name: en.items.fit })).toBeVisible();
    near(box(view.element()).left, BLOCK, "item view");
    near(box(view.element()).top, 128, "item view top");
    expectControls(view.element(), "item view");
    for (const node of view.element().querySelectorAll("h2,h3,h4"))
      near(textLeft(node), box(view.element()).left + INSET, node.textContent);
  },
);

test.each([
  [en.progress.settings, en.progress.title],
  [en.shortcuts.open, en.shortcuts.heading],
])("the %s dialog's controls are 40 px tall with their caps on the middle", async (open, title) => {
  await page.viewport(1440, 900);
  await openApp("/fixture-land");
  await page.getByRole("button", { name: open }).click();
  const dialog = page.getByRole("dialog", { name: title });
  await expect.element(dialog).toBeVisible();
  await settled();
  await document.fonts.ready;
  expectControls(dialog.element(), title);
});

const textLeft = (node: Element) => {
  const text = document.createRange();
  text.selectNodeContents(node);
  return text.getBoundingClientRect().left;
};

const sizes = [
  [1440, 900],
  [390, 844],
] as const;

const touch = async () => {
  await page.viewport(390, 844);
  await cdp().send("Emulation.setTouchEmulationEnabled", { enabled: true, maxTouchPoints: 1 });
};

test.each(["en", "ru"])("the item filters stay inside the phone sheet in %s", async (locale) => {
  serve(SAVE_FILES);
  await touch();
  await openApp("/fixture-land");
  const panel = await openTab(en.items.browse.tab);
  await i18n.changeLanguage(locale);
  const labels = locale === "ru" ? ru : en;
  await expect
    .element(page.getByRole("combobox", { name: labels.items.browse.source }))
    .toBeVisible();
  await settled();
  await document.fonts.ready;
  const tools = toolsOf(panel);
  near(
    box(page.getByRole("combobox", { name: labels.items.browse.sort }).element()).height,
    44,
    "sort height",
  );
  expect(tools.length).toBeGreaterThanOrEqual(8);
  for (const choice of panel.querySelectorAll("button[role=combobox]")) {
    const arrow = choice.querySelector("svg")!;
    const ink = arrow.getBBox();
    const centre = new DOMPoint(ink.x + ink.width / 2, ink.y + ink.height / 2).matrixTransform(
      arrow.getScreenCTM()!,
    );
    near(centre.y, box(choice).top + box(choice).height / 2, "choice arrow");
  }
  for (const row of rowsOf(tools)) {
    near(box(row[0]!).left, BLOCK, "left sheet gutter");
    near(innerWidth - box(row.at(-1)!).right, BLOCK, "right sheet gutter");
  }
  expect(panel.scrollWidth).toBe(panel.clientWidth);
  const category = page.getByRole("combobox", { name: labels.items.browse.category });
  category.element().focus();
  await userEvent.keyboard("{Enter}");
  const options = page.getByRole("listbox");
  await expect.element(options).toBeVisible();
  await settled();
  expect(box(options.element()).right).toBeLessThanOrEqual(innerWidth);
  await userEvent.keyboard("{Escape}");
  await expect.element(category).toHaveFocus();
});

test("all six Russian phone tabs fit whole words and take a full touch target", async ({
  onTestFinished,
}) => {
  await touch();
  await openApp(`/fixture-land?sel=${CROSSING}`);
  await expect.element(page.getByRole("tab", { name: en.layout.card })).toBeVisible();
  await i18n.loadLanguages("ru");
  const heading = i18n.getResource("ru", "ui", "filters.heading");
  i18n.addResource("ru", "ui", "filters.heading", "Фильтры фикстуры");
  onTestFinished(() => {
    i18n.addResource("ru", "ui", "filters.heading", heading, { silent: true });
  });
  await i18n.changeLanguage("ru");
  await settled();
  await expect.element(page.getByRole("tab", { name: "Фильтры фикстуры" })).toBeVisible();
  await document.fonts.ready;
  const tabs = page.getByRole("tab").elements();
  expect(tabs).toHaveLength(6);
  for (const tab of tabs) {
    const range = document.createRange();
    range.selectNodeContents(tab.querySelector("span")!);
    expect(range.getClientRects().length, tab.textContent).toBeLessThanOrEqual(
      tab.textContent.split(" ").length,
    );
    expect(box(tab).width, tab.textContent).toBeGreaterThanOrEqual(44);
  }
});

test.each(sizes)(
  "journal headings, marks and objectives are centred at %i × %i",
  async (width, height) => {
    if (width === 390) await touch();
    else await page.viewport(width, height);
    await openApp("/fixture-land");
    const panel = await openTab(width === 390 ? en.layout.quests : en.quests.heading);
    const row = page.getByRole("button", { name: "The Fixture Errand", exact: true });
    await expect.element(row).toBeVisible();
    const heading = panel.querySelector<HTMLElement>("h2 button")!;
    near(box(heading).height, 66, "journal heading height");
    near(capsOffset(heading)!, 0, "journal heading");
    const mark = row.element().closest("li")!.querySelector("label")!;
    const middle = (e: Element) => box(e).top + box(e).height / 2;
    near(middle(mark), middle(row.element()), "quest mark");
    await row.click();
    const objective = page.getByRole("button", { name: "Search the old orchard." });
    await expect.element(objective).toBeVisible();
    near(capsOffset(objective.element())!, 0, "objective");
  },
);

const panelSizes = [
  [360, 800],
  [390, 844],
  [1024, 768],
  [1440, 900],
  [1920, 1080],
] as const;

test.each(panelSizes)(
  "deck and family bands share one height, colour and type at %i × %i",
  async (width, height) => {
    await page.viewport(width, height);
    if (width < 1024)
      await cdp().send("Emulation.setTouchEmulationEnabled", { enabled: true, maxTouchPoints: 1 });
    await openApp("/fixture-land");
    for (const [language, labels] of [
      ["en", en],
      ["ru", ru],
    ] as const) {
      await i18n.changeLanguage(language);
      const panel = await openTab(
        width < 1024 ? labels.gwent.checklist.tab : labels.gwent.checklist.heading,
      );
      const deck = panel.querySelector<HTMLElement>("h3 button")!;
      near(box(deck).height, 44, "deck height");
      const [name, count, arrow] = deck.children;
      for (const label of [name!, count!]) near(capsOffset(deck, label)!, 0, label.textContent);
      expect(arrow).toHaveAttribute("aria-hidden", "true");
      expect(box(arrow!).height).toBeGreaterThan(0);
      expect(deck).toHaveAttribute("aria-expanded", "true");
      const band = getComputedStyle(deck).backgroundColor;
      const chevron = arrow!.querySelector("svg")!;
      expect(getComputedStyle(chevron).rotate).toBe("90deg");
      deck.focus();
      await userEvent.keyboard("{Enter}");
      await expect.element(deck).toHaveAttribute("aria-expanded", "false");
      expect(getComputedStyle(chevron).rotate).toBe("none");
      await userEvent.keyboard("{Enter}");
      await expect.element(deck).toHaveAttribute("aria-expanded", "true");
      const library = await openTab(labels.monster.browse.tab);
      const family = library.querySelector("h3")!;
      near(box(family).height, 44, "family height");
      expect(getComputedStyle(family).backgroundColor).toBe(band);
      expect(getComputedStyle(family).textTransform).toBe("uppercase");
      near(capsOffset(family, family.firstElementChild!)!, 0, "family name");
      near(capsOffset(family, family.lastElementChild!)!, 0, "family count");
    }
  },
);

test.each([1024, 1440, 1920])(
  "the desktop region menu ends at the panel edge at %i px",
  async (width) => {
    await page.viewport(width, 900);
    await openApp("/fixture-land");
    const panel = await openTab(en.filters.heading);
    const menu = page
      .getByRole("button", { name: fill(en.region.switch, { name: "Fixture Land" }) })
      .element();
    const search = field().element().parentElement!;
    for (const language of ["en", "ru"]) {
      await i18n.changeLanguage(language);
      await settled();
      await document.fonts.ready;
      near(box(menu).right, box(panel).right, "region to panel");
      near(box(menu).right, box(search).right, "region to search");
      near(box(menu).right, box(page.getByRole("tablist").element()).right, "region to tabs");
      near(box(menu).right - box(menu.querySelector("svg")!).right, 11, "chevron inset");
    }
  },
);

// Owner, 2026-12-17: the left column sits as far from the left edge as the top row from the top.
test.each([1024, 1440, 1536, 1920])(
  "the desktop left column and top row share the 10 px gutter at %i px",
  async (width) => {
    await page.viewport(width, 900);
    await openApp("/fixture-land");
    const panel = await openTab(en.filters.heading);
    const back = page.getByRole("link", { name: en.nav.worldMap, exact: true }).element();
    const menu = page
      .getByRole("button", { name: fill(en.region.switch, { name: "Fixture Land" }) })
      .element();
    const column = {
      back,
      search: field().element().parentElement!,
      tabs: page.getByRole("tablist").element(),
      panel,
      language: page
        .getByRole("button", { name: fill(en.language.choose, { name: "English" }), exact: true })
        .element(),
    };
    for (const [name, element] of Object.entries(column)) near(box(element).left, BLOCK, name);
    near(box(back).top, BLOCK, "back top");
    near(box(menu).top, BLOCK, "region menu top");
    near(box(menu).left - box(back).right, 4, "back to region menu");
    near(box(panel).width, width < 1536 ? 448 : 512, "panel width");
    near(innerHeight - box(column.language).bottom, BLOCK, "language bottom");
    expect(box(panel).bottom).toBeLessThanOrEqual(box(column.language).top - BLOCK + 0.5);

    for (const [trigger, name] of [
      [menu, en.home.regions],
      [column.language, en.language.heading],
    ] as const) {
      trigger.focus();
      await userEvent.keyboard("{Enter}");
      const popup = page.getByRole("menu", { name });
      await expect.element(popup).toBeVisible();
      await settled();
      near(box(popup.element()).left, BLOCK, name);
      if (trigger === menu) near(box(popup.element()).right, box(panel).right, "region list");
      await userEvent.keyboard("{Escape}");
      await expect.element(trigger).toHaveFocus();
    }
  },
);

test.each([
  [
    "en",
    "The Last Expedition to the Northern Isles of Skellige III",
    "The Sorceress of the Northern Isles of Skellige II",
  ],
  [
    "ru",
    "В поисках сокровищ Северных королевств III",
    "Волшебница из далёких Северных королевств II",
  ],
])(
  "journal and card names keep their suffix on a second line in %s",
  async (locale, quest, cardName) => {
    const path = "/data/strings/en.cccccccccccccccc.json";
    const file = (FULL_ENTRY_FILES as Record<string, unknown>)[path] as { strings: object };
    serve({
      ...FULL_ENTRY_FILES,
      [path]: { ...file, strings: { ...file.strings, "9000400": quest, "9000901": cardName } },
    });
    await page.viewport(1440, 900);
    await openApp("/fixture-land");
    await i18n.changeLanguage(locale);
    const labels = locale === "ru" ? ru : en;
    for (const [tab, title] of [
      [labels.quests.heading, quest],
      [labels.gwent.checklist.heading, cardName],
    ] as const) {
      await openTab(tab);
      for (const [width, height] of panelSizes) {
        await page.viewport(width, height);
        await settled();
        const visible = page.getByText(title, { exact: true });
        await expect.element(visible).toBeVisible();
        const text = visible.element();
        const style = getComputedStyle(text);
        expect(text.closest("[title]")).toHaveAttribute("title", title);
        expect(style.webkitLineClamp).toBe("2");
        const lineHeight = parseFloat(style.lineHeight);
        const lines = Math.round(box(text).height / lineHeight);
        expect(lines).toBeGreaterThanOrEqual(1);
        expect(lines).toBeLessThanOrEqual(2);
        near(box(text).height, lines * lineHeight, `${locale} at ${width}`);
        expect(text.scrollWidth).toBeLessThanOrEqual(text.clientWidth);
        if (width === 1440) {
          expect(lines).toBe(2);
          expect(text.scrollHeight).toBeLessThanOrEqual(text.clientHeight + 1);
        }
        if (width === 360) {
          text.style.maxWidth = "6rem";
          expect(text.scrollHeight).toBeGreaterThan(text.clientHeight);
          near(box(text).height, 2 * lineHeight, "clamped title");
          text.style.removeProperty("max-width");
        }
        if (text.nextElementSibling)
          near(box(text.nextElementSibling).top, box(text).bottom, "metadata follows title");
      }
    }
  },
);

test.each(sizes)(
  "item set labels are centred beside their icons at %i × %i",
  async (width, height) => {
    await page.viewport(width, height);
    await openApp("/fixture-land?items=%5B9000702%2C9000704%5D");
    const coin = page.getByRole("button", {
      name: fill(en.items.set.choose, { name: "Fixture Coin" }),
    });
    await expect.element(coin).toBeVisible();
    await document.fonts.ready;
    near(capsOffset(coin.element())!, 0, "set item");
  },
);

test.each(sizes)("monster headings share one text edge at %i × %i", async (width, height) => {
  await page.viewport(width, height);
  await openApp(`/fixture-land?monster=${WOLF}`);
  const view = page.getByRole("region", {
    name: fill(en.monster.view.heading, { name: "Fixture Wolf" }),
  });
  await expect.element(view.getByRole("heading", { name: en.monster.drops })).toBeVisible();
  await document.fonts.ready;
  const headings = view.element().querySelectorAll("h2,h3,h4,h5,h6");
  const title = view.element().querySelector("h2")!;
  near(box(title.parentElement!.nextElementSibling!).left - box(title).right, BLOCK, "header gap");
  expect(headings.length).toBeGreaterThanOrEqual(7);
  expect(view.getByRole("heading", { name: "Fixture Wolf", exact: true }).element().tagName).toBe(
    "H3",
  );
  expect(view.getByRole("heading", { name: en.monster.drops }).element().tagName).toBe("H4");
  expect(view.element().querySelector("h6")).toBeNull();
  for (const heading of headings) {
    near(textLeft(heading), box(view.element()).left + INSET, heading.textContent);
    if (heading.matches("h3,h4,h5")) {
      near(box(heading.nextElementSibling!).top - box(heading).bottom, RULE, "heading gap");
      expect(getComputedStyle(heading).fontWeight).toBe("400");
    }
  }
  expectControls(view.element(), "monster view");
});

test.each(sizes)(
  "merchant stock starts at the usual place heading at %i × %i",
  async (width, height) => {
    await page.viewport(width, height);
    await openApp(`/fixture-land?sel=${SMITH}`);
    const stock = card().getByRole("heading", { name: en.catalog.stock });
    await expect.element(stock).toBeVisible();
    const usual = card().getByRole("heading", { name: en.catalog.defaultPosition }).element();
    expect([usual.tagName, stock.element().tagName]).toEqual(["H4", "H4"]);
    near(textLeft(stock.element()), textLeft(usual), "stock heading");
    near(
      box(stock.element().nextElementSibling!).top - box(stock.element()).bottom,
      RULE,
      "stock field",
    );
  },
);

test("an open stock group's trigger sticks to the card while its items scroll under it", async () => {
  await page.viewport(1440, 900);
  await openApp(`/fixture-land?sel=${SMITH}`);
  const group = card().getByRole("button", { name: en.catalog.stockGroup.other, exact: true });
  await group.click();
  await expect.element(group).toHaveAttribute("aria-expanded", "true");
  const trigger = group.element();
  const panel = document.getElementById(trigger.getAttribute("aria-controls")!)!;
  const body = trigger.closest<HTMLElement>(".overflow-y-auto")!;
  // A shallow card makes even the fixture's two coins scroll.
  body.style.maxHeight = `${2 * CONTROL}px`;
  await document.fonts.ready;
  near(box(trigger).height, CONTROL, "stock trigger height");
  near(parseFloat(getComputedStyle(trigger).paddingInlineStart), 10, "stock trigger inset");
  near(box(panel.querySelector("li")!).top - box(trigger).bottom, RULE, "stock row gap");
  body.scrollTop += box(trigger).top - box(body).top + CONTROL / 2;
  expect(box(panel).top).toBeLessThan(box(trigger).bottom);
  near(box(trigger).top, box(body).top, "sticky stock trigger");
});

test.each(sizes)(
  "the framed search list opens and ends on complete rows at %i × %i",
  async (width, height) => {
    await page.viewport(width, height);
    await openApp("/fixture-land");
    if (width < 1024) await page.getByRole("button", { name: en.layout.openSearch }).click();
    await field().fill("fixture");
    const list = page.getByRole("listbox", { name: en.search.results });
    await expect.element(list).toBeVisible();
    await document.fonts.ready;
    await settled();
    const popup = list.element();
    const style = getComputedStyle(popup);
    expect(style.borderBottomStyle).toBe("solid");
    near(parseFloat(style.borderBottomWidth), 1, "bottom frame");
    const frame = box(popup);
    near(frame.left, BLOCK, "search results");
    near(frame.width, box(field().element()).width, "field width");
    expect(frame.bottom).toBeLessThanOrEqual(height + 0.5);
    const options = [...popup.querySelectorAll('[role="option"]')];
    const visible = options.filter((row) => box(row).top < frame.bottom - 1);
    expect(visible.length).toBeGreaterThanOrEqual(3);
    near(box(visible.at(-1)!).bottom, frame.bottom - 1, "last visible row");
    expect(popup.scrollHeight).toBeGreaterThan(popup.clientHeight);
    popup.scrollTop = popup.scrollHeight;
    const last = box(options.at(-1)!);
    near(last.bottom, frame.bottom - 1, "last result");
    expect(last.top).toBeGreaterThanOrEqual(frame.top + 1);
  },
);

test("touch fields, selects and check rows in every tab have room for their labels", async () => {
  await touch();
  await openApp("/fixture-land");
  for (const name of [
    en.filters.heading,
    en.layout.quests,
    en.gwent.checklist.tab,
    en.items.browse.tab,
    en.monster.browse.tab,
  ]) {
    const panel = await openTab(name);
    const tools = toolsOf(panel);
    for (const tool of tools) {
      expect(box(tool).height, tool.textContent).toBeGreaterThanOrEqual(43.5);
      expect(tool.scrollWidth, tool.textContent).toBeLessThanOrEqual(tool.clientWidth);
      expect(tool.scrollHeight, tool.textContent).toBeLessThanOrEqual(tool.clientHeight + 2);
      if (tool.querySelector("input") || tool.matches("[role=combobox]"))
        near(box(tool).height, 44, name);
    }
  }
});

for (const [width, height, size] of [
  [1440, 900, 40],
  [1280, 720, 40],
  [390, 844, 44],
  [320, 640, 44],
] as const) {
  test.each(["en", "ru"] as const)(
    `Filters keeps one row of tools over its rule and one row in its footer at ${width} px in %s`,
    async (locale) => {
      await page.viewport(width, height);
      if (size === 44)
        await cdp().send("Emulation.setTouchEmulationEnabled", {
          enabled: true,
          maxTouchPoints: 1,
        });
      await openApp("/fixture-land");
      const panel = await openTab(en.filters.heading);
      if (size === 44) {
        const handle = page.getByRole("button", { name: en.layout.handle });
        await expect.element(handle).toBeVisible();
        handle.element().focus();
        await userEvent.keyboard("{End}");
        await atRest(page.getByRole("dialog", { name: en.layout.panels }).element());
      }
      const labels = locale === "ru" ? ru : en;
      await loadLocaleFont(locale);
      document.documentElement.lang = locale;
      await i18n.changeLanguage(locale);
      const view = page.getByRole("button", { name: labels.filters.viewOptions, exact: true });
      const actions = page.getByRole("button", { name: labels.filters.actions, exact: true });
      await expect.element(view).toBeVisible();
      await settled();
      await document.fonts.ready;
      if (width === 1440) {
        for (const tab of page.getByRole("tab").elements()) {
          const label = tab.querySelector("span")!;
          const range = document.createRange();
          range.selectNodeContents(label);
          expect(range.getClientRects().length, tab.textContent).toBeLessThanOrEqual(
            label.textContent.split(" ").length,
          );
        }
      }
      // The top block: completion and View on one row, the invitation to link a save under it,
      // then the rule, 4 px from either side.
      const top = view.element().parentElement!;
      const block = top.closest(".border-b")!;
      const rule = box(block).bottom - parseFloat(getComputedStyle(block).borderBottomWidth);
      near(box(top).height, size, "top row");
      const invite = page.getByRole("group", { name: labels.save.invite.title }).element();
      near(box(invite).top - box(top).bottom, 6, "top row to invitation");
      near(box(invite).height, size === 44 ? 146.78 : 74, "invitation height");
      near(box(invite).left, box(top).left, "invitation start");
      near(box(invite).right, box(top).right, "invitation end");
      expect(invite.scrollWidth).toBeLessThanOrEqual(invite.clientWidth);
      near(rule - box(invite).bottom, RULE, "invitation to rule");
      near(
        box(panel.querySelector("[data-group] h3")!).top - box(block).bottom,
        RULE,
        "rule to group",
      );
      // The completion row's card trigger lies over the meter, not beside it.
      const topControls = [...top.querySelectorAll(":scope > button, :scope > * > button")].filter(
        (e) => box(e).height > 0 && e.getAttribute("aria-label") !== labels.completion.details,
      );
      expect(topControls).toHaveLength(size === 44 ? 2 : 1);
      // The footer: Your progress, Actions and Guide links share a row 4 px under its rule.
      const row = actions.element().parentElement!;
      const footer = row.parentElement!;
      near(box(row).top - box(footer).top, RULE + 1, "footer rule to row");
      near(box(row).height, size, "footer row");
      const controls = [...row.querySelectorAll("button, label")].filter(
        (e) =>
          box(e).height > 0 &&
          !e.matches("[role=checkbox]") &&
          e.parentElement?.closest("label") == null,
      );
      expect(controls).toHaveLength(3);
      for (const control of [...topControls, ...controls]) {
        near(box(control).height, size, control.textContent);
        if (size === 44) expect(box(control).width, control.textContent).toBeGreaterThanOrEqual(44);
        expect(control.scrollWidth).toBeLessThanOrEqual(control.clientWidth);
        if (control.matches("button")) {
          const style = getComputedStyle(control);
          near(parseFloat(style.paddingInlineStart), 6, control.textContent);
          near(parseFloat(style.paddingInlineEnd), 6, control.textContent);
        }
      }
      await actions.click();
      const reset = locale === "ru" ? "Сбросить фильтры" : "Reset filters";
      for (const name of [labels.filters.showAll, labels.filters.hideAll, reset]) {
        const item = page.getByRole("menuitem", { name, exact: true });
        await expect.element(item).toBeVisible();
        near(box(item.element()).height, size, name);
      }
      // A loaded run can still be moving the sheet after the language switch; measure it at rest.
      await atRest(actions.element());
      const shownAt = box(actions.element()).top;
      await userEvent.keyboard("{Escape}");
      await expect.element(actions).toHaveAttribute("aria-expanded", "false");
      await expect.element(actions).toHaveFocus();
      await atRest(actions.element());
      near(box(actions.element()).top, shownAt, "Escape keeps the sheet where it was");
    },
  );
}

test.each([
  `monster=${WOLF}`,
  "item=9000704",
  `items=${encodeURIComponent(JSON.stringify([9000702, 9000704]))}`,
])("the landscape side panel provides the only frame around %s", async (query) => {
  await page.viewport(844, 390);
  await openApp(`/fixture-land?${query}`);
  const fit = page.getByRole("button", { name: en.items.fit, exact: true });
  await expect.element(fit).toBeVisible();
  const section = fit.element().closest("section")!;
  const aside = section.closest("aside.w3-glass.w3-frame")!;
  expect(section.closest(".w3-frame, .w3-glass")).toBe(aside);
  near(box(section).left - box(aside).left, BLOCK, "side panel inset");
});

// One popup frame for every list; every row is a control's height but the region menu's (owner,
// 2026-12-14, menu row height A).
test.each([
  ["desktop", { region: 48, language: CONTROL, actions: CONTROL, option: CONTROL }],
  ["touch", { region: 48, language: 44, actions: 44, option: 44 }],
] as const)("every list opens in one frame with its own row height on %s", async (mode, rows) => {
  if (mode === "touch") await touch();
  else await page.viewport(1440, 900);
  await openApp("/fixture-land");
  const check = async (
    trigger: ReturnType<typeof page.getByRole>,
    role: string,
    expected: number,
    name: string,
  ) => {
    await expect.element(trigger).toBeVisible();
    (trigger.element() as HTMLElement).focus();
    await userEvent.keyboard("{Enter}");
    const popup = page.getByRole(role === "option" ? "listbox" : "menu");
    await expect.element(popup).toBeVisible();
    await settled();
    const style = getComputedStyle(popup.element());
    expect(style.padding, `${name} popup padding`).toBe("4px");
    if (role !== "menuitemradio") {
      expect(style.overscrollBehaviorX, name).toBe("auto");
      expect(style.overscrollBehaviorY, name).toBe("contain");
    }
    if (role === "option") expect(style.overflowWrap, name).toBe("anywhere");
    const items = [...popup.element().querySelectorAll(`[role="${role}"]`)];
    expect(items.length, name).toBeGreaterThan(0);
    for (const item of items) near(box(item).height, expected, `${name}: ${item.textContent}`);
    await userEvent.keyboard("{Escape}");
    await expect.element(trigger).toHaveAttribute("aria-expanded", "false");
    await expect.element(trigger).toHaveFocus();
  };
  const region = page.getByRole("button", {
    name: fill(en.region.switch, { name: "Fixture Land" }),
  });
  await check(region, "menuitem", rows.region, "region");
  await openTab(en.filters.heading);
  const actions = page.getByRole("button", { name: en.filters.actions, exact: true });
  await check(actions, "menuitem", rows.actions, "actions");
  const language = page.getByRole("button", {
    name: fill(en.language.choose, { name: "English" }),
  });
  await check(language, "menuitemradio", rows.language, "language");
  await openTab(en.items.browse.tab);
  const category = page.getByRole("combobox", { name: en.items.browse.category });
  await check(category, "option", rows.option, "select");
});
