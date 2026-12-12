import { createAgent } from "@ui-sdk/react/agent";
import MiniSearch from "minisearch";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { page, userEvent } from "vitest/browser";
import { render } from "vitest-browser-react";
import "../../src/index.css";
import "../../src/i18n/i18n.ts";
import en from "../../src/i18n/locales/en/ui.json" with { type: "json" };
import type { SearchTarget } from "../../src/search/index.ts";
import { SearchBox, SearchListSample } from "../../src/ui/SearchBox.tsx";
import { expectHover, fill, requestedUrls, serve } from "../browser.ts";
import { capsOffset } from "./caps.ts";
import { FILES } from "../agent/fixture.ts";
import { featureJson } from "../builders.ts";
import { field } from "../open-app.ts";
import { Schema } from "effect";
import { SearchFile, type StringId } from "../../src/data/schema.ts";
import {
  SEARCH,
  renderAtRegion,
  renderSearch,
  resultOption,
  serveSearch,
  serveSearchFile,
} from "../search-box.tsx";

const PLACES = [
  featureJson("fixture_crossing", "RoadSign", 100, 50, { nameStringId: "9000001" }),
  featureJson("fixture_mill", "RoadSign", 0, 0, { nameStringId: "9100001" }),
  featureJson("old_quay", "Harbor", -100, -100, { nameStringId: "9100002" }),
];
const NAMES = { "9100001": "Fixture Mill", "9100002": "Old Quay" };
const agent = createAgent({ allow: () => true });
const chosen: Array<SearchTarget> = [];
let requests: ReturnType<typeof serveSearch>;
beforeEach(() => {
  requests = serveSearch(PLACES, NAMES);
});
afterEach(() => {
  vi.restoreAllMocks();
  chosen.length = 0;
});
const mount = () => renderSearch(chosen);
const picked = () =>
  chosen.map((target) => (target.kind === "spot" ? target.spot.sel : target.kind));
// Each option's accessible name: the row's name, then what and where it is.
const options = (): Array<string | null> =>
  page
    .getByRole("option")
    .elements()
    .map((option) => option.getAttribute("aria-label"));
const names = () => options().map((label) => label?.split(", ")[0]);
const option = resultOption;

test("typing lists the matching places, best first, with the first one active", async () => {
  await mount();
  await expect.element(field()).toHaveAttribute("aria-expanded", "false");
  await expect.element(field()).toHaveAttribute("placeholder", en.search.placeholder);
  await field().fill("fixture");
  await expect.element(page.getByRole("listbox", { name: en.search.results })).toBeVisible();
  expect(options()).toEqual([
    "Fixture Mill, Signpost · near Fixture Crossing · in Velen",
    "Fixture Crossing, Signpost · near Fixture Mill · in Velen",
  ]);
  await expect.element(page.getByRole("group", { name: en.search.groups.places })).toBeVisible();
  await expect.element(option("Fixture Mill")).toHaveAttribute("aria-selected", "true");
  await expect.element(option("Fixture Crossing")).toHaveAttribute("aria-selected", "false");
  await expect.element(field()).toHaveAttribute("aria-expanded", "true");
  expect(field().element().getAttribute("aria-activedescendant")).toBe(
    option("Fixture Mill").element().id,
  );
  expect(field().element().getAttribute("aria-controls")).toBe(
    page.getByRole("listbox").element().id,
  );
  const millId = option("Fixture Mill").element().id;
  await field().fill("fixture cro");
  await expect.element(option("Fixture Crossing")).toHaveAttribute("aria-selected", "true");
  const crossingId = option("Fixture Crossing").element().id;
  expect(crossingId).not.toBe(millId);
  await expect.element(field()).toHaveAttribute("aria-activedescendant", crossingId);
});

test.each(["inline", "worker"])(
  "%s search looks up only the refined query and highlights the new match",
  async (mode) => {
    if (mode === "worker") {
      const extra = Array.from({ length: 512 }, (_, n) =>
        featureJson(`quay_${n}`, "Harbor", n, 0, { nameStringId: "9100002" }),
      );
      serveSearch([...PLACES, ...extra], NAMES);
    }
    await mount();
    await field().fill("fixture");
    await expect.element(option("Fixture Mill")).toHaveAttribute("aria-selected", "true");
    const lookup = vi.spyOn(MiniSearch.prototype, "search");
    const send = vi.spyOn(Worker.prototype, "postMessage");
    await field().fill("fixture cro");
    await expect.poll(names).toEqual(["Fixture Crossing"]);
    await expect.element(option("Fixture Crossing")).toHaveAttribute("aria-selected", "true");
    expect(lookup.mock.calls.map(([query]) => query)).toEqual(
      mode === "inline" ? ["fixture cro"] : [],
    );
    expect(send.mock.calls.map(([message]) => message)).toEqual(
      mode === "worker" ? [{ action: "search", text: "fixture cro", region: "fixture-land" }] : [],
    );
    await userEvent.keyboard("{Enter}");
    expect(picked()).toEqual(["fixture-land/RoadSign/fixture_crossing"]);
  },
);

test("Down and Up move through the results without leaving them, and Enter chooses", async () => {
  await mount();
  await field().fill("fixture");
  await userEvent.keyboard("{ArrowDown}");
  await expect.element(option("Fixture Crossing")).toHaveAttribute("aria-selected", "true");
  await userEvent.keyboard("{ArrowDown}");
  await expect.element(option("Fixture Crossing")).toHaveAttribute("aria-selected", "true");
  await userEvent.keyboard("{ArrowUp}{ArrowUp}");
  await expect.element(option("Fixture Mill")).toHaveAttribute("aria-selected", "true");
  await userEvent.keyboard("{ArrowDown}{Enter}");
  expect(picked()).toEqual(["fixture-land/RoadSign/fixture_crossing"]);
  await expect.element(page.getByRole("listbox")).not.toBeInTheDocument();
  await expect.element(field()).toHaveValue("Fixture Crossing");
  await expect.element(field()).toHaveFocus();
});

test("a click on a result chooses it", async () => {
  await mount();
  await field().fill("quay");
  await option("Old Quay").click();
  expect(picked()).toEqual(["fixture-land/Harbor/old_quay"]);
  await expect.element(page.getByRole("listbox")).not.toBeInTheDocument();
  await expect.element(field()).toHaveFocus();
});

test.each(["click", "Enter"])(
  "%s chooses a result that exactly matches the field",
  async (action) => {
    await mount();
    await field().fill("Old Quay");
    await expect.element(option("Old Quay")).toHaveAttribute("aria-selected", "true");
    if (action === "click") await option("Old Quay").click();
    else await userEvent.keyboard("{Enter}");
    expect(picked()).toEqual(["fixture-land/Harbor/old_quay"]);
    await expect.element(page.getByRole("listbox")).not.toBeInTheDocument();
  },
);

test.each(["blur", "Escape"])(
  "%s dismisses a highlighted result without choosing it",
  async (action) => {
    await mount();
    await field().fill("Old Quay");
    await expect.element(option("Old Quay")).toHaveAttribute("aria-selected", "true");
    if (action === "blur") field().element().blur();
    else await userEvent.keyboard("{Escape}");
    await expect.element(page.getByRole("listbox")).not.toBeInTheDocument();
    await expect.element(field()).toHaveAttribute("aria-expanded", "false");
    await expect.element(field()).toHaveValue(action === "blur" ? "Old Quay" : "");
    expect(picked()).toEqual([]);
  },
);

test("a misspelt and a half-typed name still find the place", async () => {
  await mount();
  await field().fill("crosing");
  await expect.element(option("Fixture Crossing")).toBeVisible();
  expect(names()).toEqual(["Fixture Crossing"]);
  await field().fill("fixture cro");
  await expect.poll(names).toEqual(["Fixture Crossing"]);
});

test("two results that would read the same are numbered, and each chooses its own pin", async () => {
  serveSearch([
    ...PLACES,
    featureJson("tree_a", "HollowTree", 90, 50),
    featureJson("tree_b", "HollowTree", 110, 50),
  ]);
  await mount();
  await field().fill("hollow");
  await expect
    .poll(options)
    .toEqual([
      "Hollow tree (1), near Fixture Crossing · in Velen",
      "Hollow tree (2), near Fixture Crossing · in Velen",
    ]);
  await option("Hollow tree (2)").click();
  expect(picked()).toEqual(["fixture-land/HollowTree/tree_b"]);
});

test("no match says so, Enter then chooses nothing, and Escape clears the field", async () => {
  // The component also puts an announcer of its own in the page, outside the box.
  const { screen } = await mount();
  const empty = screen.container.querySelector('[role="status"]');
  if (empty === null) throw new Error("the box has no status");
  const status = page.elementLocator(empty);
  await expect.element(status).toBeEmptyDOMElement();
  const statusElement = status.element();
  expect(statusElement.getBoundingClientRect().height).toBe(0);
  await field().fill("zzzz");
  await expect.element(status).toHaveTextContent(en.search.noResults);
  expect(status.element()).toBe(statusElement);
  expect(getComputedStyle(statusElement).color).toBe("rgb(223, 222, 222)");
  const fieldBox = field().element().getBoundingClientRect();
  expect(status.element().getBoundingClientRect().top).toBeGreaterThanOrEqual(fieldBox.bottom);
  await expect.element(page.getByRole("listbox")).not.toBeInTheDocument();
  await userEvent.keyboard("{Enter}");
  expect(picked()).toEqual([]);
  await userEvent.keyboard("{Escape}");
  await expect.element(field()).toHaveValue("");
  await expect.element(status).toBeEmptyDOMElement();
  expect(status.element()).toBe(statusElement);
});

test("Escape reaches the page after the field has been cleared", async () => {
  await mount();
  await field().fill("fixture");
  const onPageKeyDown = vi.fn();
  document.addEventListener("keydown", onPageKeyDown);
  try {
    await userEvent.keyboard("{Escape}");
    await expect.element(field()).toHaveValue("");
    expect(onPageKeyDown).not.toHaveBeenCalled();
    await userEvent.keyboard("{Escape}");
    expect(onPageKeyDown).toHaveBeenCalledOnce();
    await field().fill("fixture");
    await field().fill("");
    onPageKeyDown.mockClear();
    await userEvent.keyboard("{Escape}");
    expect(onPageKeyDown).toHaveBeenCalledOnce();
  } finally {
    document.removeEventListener("keydown", onPageKeyDown);
  }
});

test("the slash key is an ordinary character in the field", async () => {
  await mount();
  await field().click();
  await userEvent.keyboard("a/b");
  await expect.element(field()).toHaveValue("a/b");
});

test("the field keeps its 50 px height and 28 px text (section 6.4)", async () => {
  await mount();
  const style = getComputedStyle(field().element());
  expect([style.height, style.fontSize]).toEqual(["50px", "28px"]);
});

// Where an input's first baseline is laid out: Chromium centres the line box in the content box, and
// the baseline sits as far into the line box as in a block of the same font and line height.
function layoutBaseline(input: HTMLElement): number {
  const style = getComputedStyle(input);
  const probe = document.createElement("div");
  probe.style.cssText = "position: absolute; top: 0";
  for (const property of [
    "fontFamily",
    "fontSize",
    "fontSizeAdjust",
    "fontWeight",
    "lineHeight",
  ] as const) {
    probe.style[property] = style[property];
  }
  probe.append(
    "H",
    Object.assign(document.createElement("span"), { style: "display: inline-block" }),
  );
  document.body.append(probe);
  const line = probe.getBoundingClientRect().height;
  const baseline = probe.lastElementChild?.getBoundingClientRect().top ?? Number.NaN;
  probe.remove();
  const px = (value: string): number => Number.parseFloat(value);
  const content =
    px(style.height) -
    px(style.borderTopWidth) -
    px(style.borderBottomWidth) -
    px(style.paddingTop) -
    px(style.paddingBottom);
  return px(style.borderTopWidth) + px(style.paddingTop) + (content - line) / 2 + baseline;
}

test("the text sits where overlay 34 sets its field: the pen 9 px from each side, the baseline within half a px of 33.75 (section 6.4)", async () => {
  await mount();
  await document.fonts.ready;
  const input = field().element();
  if (!(input instanceof HTMLElement)) throw new Error("the field is not an element");
  const style = getComputedStyle(input);
  const sum = (...values: ReadonlyArray<string>): number =>
    values.reduce((total, value) => total + Number.parseFloat(value), 0);
  expect([
    sum(style.borderLeftWidth, style.paddingLeft),
    sum(style.borderRightWidth, style.paddingRight),
  ]).toEqual([9, 9]);
  expect(layoutBaseline(input)).toBeCloseTo(33.75, 0);
});

test("the search box was compiled by React Compiler", () => {
  expect(SearchBox.toString()).toContain("$[");
});

test("in a list cut short by its page, the option Down makes active scrolls into sight", async () => {
  await page.viewport(1280, 800);
  serveSearch(
    Array.from({ length: 8 }, (_, number) =>
      featureJson(`place_${number}`, "RoadSign", number * 10, 0, {
        nameStringId: `91000${number + 10}`,
      }),
    ),
    Object.fromEntries(
      Array.from({ length: 8 }, (_, number) => [`91000${number + 10}`, `Place ${number}`]),
    ),
  );
  try {
    await renderAtRegion((region) => (
      <div
        ref={(box) => box?.style.setProperty("--search-results-max-height", "80px")}
        style={{ position: "relative", width: 300 }}
      >
        <SearchBox region={region} onChoose={() => undefined} />
      </div>
    ));
    await field().fill("place");
    const list = page.getByRole("listbox", { name: en.search.results });
    await expect.element(list).toBeVisible();
    await userEvent.keyboard("{ArrowDown}{ArrowDown}{ArrowDown}{ArrowDown}{ArrowDown}");
    const active = page.getByRole("option", { selected: true }).element().getBoundingClientRect();
    const box = list.element().getBoundingClientRect();
    expect(box.height).toBeLessThanOrEqual(80);
    expect(active.top).toBeGreaterThanOrEqual(box.top - 1);
    expect(active.bottom).toBeLessThanOrEqual(box.bottom + 1);
  } finally {
    await page.viewport(414, 896);
  }
});

test("in a list that does not scroll, Down moves the active option without scrolling anything", async () => {
  const scroll = vi.spyOn(HTMLElement.prototype, "scrollIntoView");
  try {
    await mount();
    await field().fill("fixture");
    await expect.element(page.getByRole("option").nth(1)).toBeVisible();
    await userEvent.keyboard("{ArrowDown}");
    await expect.element(page.getByRole("option").nth(1)).toHaveAttribute("aria-selected", "true");
    expect(scroll).not.toHaveBeenCalled();
  } finally {
    scroll.mockRestore();
  }
});

test("after a choice, Escape clears the field before reaching the page", async () => {
  await mount();
  await field().fill("quay");
  await expect.element(option("Old Quay")).toBeVisible();
  await userEvent.keyboard("{Enter}");
  await expect.element(field()).toHaveValue("Old Quay");
  const onPageKeyDown = vi.fn();
  document.addEventListener("keydown", onPageKeyDown);
  try {
    await userEvent.keyboard("{Escape}");
    await expect.element(field()).toHaveValue("");
    expect(onPageKeyDown).not.toHaveBeenCalled();
    await userEvent.keyboard("{Escape}");
    expect(onPageKeyDown).toHaveBeenCalledOnce();
  } finally {
    document.removeEventListener("keydown", onPageKeyDown);
  }
});

test("the result list opens right under the field and is as wide as it", async () => {
  for (const [width, height] of [
    [390, 844],
    [1280, 800],
  ] as const) {
    await page.viewport(width, height);
    const { screen } = await mount();
    await field().fill("fixture");
    const list = page.getByRole("listbox", { name: en.search.results });
    await expect.element(list).toBeVisible();
    const frame = field().element().parentElement?.getBoundingClientRect();
    const box = list.element().getBoundingClientRect();
    expect([box.left, box.top, box.width]).toEqual([frame?.left, frame?.bottom, frame?.width]);
    await screen.unmount();
  }
  await page.viewport(414, 896);
});

test("an agent finds the field by its name, searches, and chooses a result by its name", async () => {
  await mount();
  const entries = agent.snapshot().filter((entry) => !entry.offPage);
  expect(entries.map((entry) => [entry.component, entry.label])).toEqual([
    ["autocomplete", en.search.label],
  ]);
  const typed = await agent.act({
    steps: [{ ref: en.search.label, action: "setValue", args: ["fixture"] }],
  });
  expect(typed.ok, typed.error?.message).toBe(true);
  await expect.element(field()).toHaveValue("fixture");
  expect(picked()).toEqual([]);
  // The choice right after the query waits for the index the query began to load.
  const picks = await agent.act({
    steps: [{ ref: en.search.label, action: "setValue", args: ["Fixture Crossing"] }],
  });
  expect(picks.ok, picks.error?.message).toBe(true);
  await expect.poll(picked).toEqual(["fixture-land/RoadSign/fixture_crossing"]);
  await expect.element(field()).toHaveValue("Fixture Crossing");
});

test("an agent picks an unseen option by its full accessible name", async () => {
  await mount();
  const label = "Fixture Crossing, Signpost · near Fixture Mill · in Velen";
  const choice = await agent.act({
    steps: [{ ref: en.search.label, action: "setValue", args: [label] }],
  });
  expect(choice.ok, choice.error?.message).toBe(true);
  await expect.poll(picked).toEqual(["fixture-land/RoadSign/fixture_crossing"]);
  await expect.element(field()).toHaveValue("Fixture Crossing");
});

test("the result count is announced in the page's language once typing pauses", async () => {
  await mount();
  const announced = () =>
    [...document.querySelectorAll("[data-ui-sdk-announcer]")]
      .map((announcer) => announcer.textContent)
      .filter((text) => text !== "");
  await field().fill("fixture");
  await expect
    .poll(announced, { timeout: 2000 })
    .toEqual([en.search.resultCount_other.replace("{{formatted}}", "2")]);
  await field().fill("quay");
  await expect
    .poll(announced, { timeout: 2000 })
    .toEqual([en.search.resultCount_one.replace("{{formatted}}", "1")]);
});

test("the list is on the glass fill at every width, with no other fill under it (section 4.2)", async () => {
  for (const width of [390, 1280]) {
    await page.viewport(width, 800);
    const { screen } = await mount();
    await field().fill("fixture");
    const list = page.getByRole("listbox", { name: en.search.results });
    await expect.element(list).toBeVisible();
    const content = list.element().parentElement;
    expect(content === null ? null : getComputedStyle(content).backgroundColor).toBe(
      "rgba(0, 0, 0, 0)",
    );
    expect(getComputedStyle(list.element()).backdropFilter).toMatch(/blur/u);
    await screen.unmount();
  }
  await page.viewport(414, 896);
});

test("an agent cannot choose an ambiguous name just because a type query hides the other pin", async () => {
  serveSearch(
    [
      featureJson("camp_north", "Bandits", 100, 60, { nameStringId: "9100003" }),
      featureJson("camp_south", "RoadSign", 100, 40, { nameStringId: "9100003" }),
    ],
    { "9100003": "Camp" },
  );
  await mount();
  await field().fill("signpost");
  await expect.poll(names).toEqual(["Camp"]);
  const choice = await agent.act({
    steps: [{ ref: en.search.label, action: "setValue", args: ["Camp"] }],
  });
  expect(choice.ok, choice.error?.message).toBe(true);
  expect(picked()).toEqual([]);
  await expect.poll(names).toEqual(["Camp", "Camp"]);
});

test("an agent chooses one of two places with the same name by its option's name or its id", async () => {
  serveSearch(
    [
      ...PLACES,
      featureJson("camp_north", "Bandits", 100, 60, { nameStringId: "9100003" }),
      featureJson("camp_south", "Bandits", 100, 40, { nameStringId: "9100003" }),
    ],
    { ...NAMES, "9100003": "Bandit Camp" },
  );
  await mount();
  const act = async (text: string) => {
    const result = await agent.act({
      steps: [{ ref: en.search.label, action: "setValue", args: [text] }],
    });
    expect(result.ok, result.error?.message).toBe(true);
  };
  await act("bandit");
  await expect.poll(names).toEqual(["Bandit Camp (1)", "Bandit Camp (2)"]);
  // The bare name is not enough: two rows carry it.
  await act("Bandit Camp");
  expect(picked()).toEqual([]);
  await act("bandit");
  await expect.poll(names).toEqual(["Bandit Camp (1)", "Bandit Camp (2)"]);
  await act(options()[1] ?? "");
  expect(picked()).toEqual(["fixture-land/Bandits/camp_south"]);
  await expect.element(field()).toHaveValue("Bandit Camp (2)");
  await act("bandit");
  await expect.poll(names).toHaveLength(2);
  await act("fixture-land/Bandits/camp_north");
  expect(picked()).toEqual(["fixture-land/Bandits/camp_south", "fixture-land/Bandits/camp_north"]);
});

test("a group shows its first results and a Show all option, and an agent sees every result", async () => {
  serveSearch(
    Array.from({ length: 7 }, (_, number) =>
      featureJson(`place_${number}`, "RoadSign", number * 10, 0, {
        nameStringId: `91000${number + 10}`,
      }),
    ),
    Object.fromEntries(
      Array.from({ length: 7 }, (_, number) => [`91000${number + 10}`, `Place ${number}`]),
    ),
  );
  await mount();
  await field().fill("place");
  const more = option(fill(en.search.more.places, { formatted: 7 }));
  await expect.element(more).toBeVisible();
  expect(names()).toHaveLength(6);
  const style = getComputedStyle(more.element());
  expect([style.paddingTop, style.paddingBottom]).toEqual(["6px", "4px"]);
  await document.fonts.ready;
  expect(Math.abs(capsOffset(more.element())!)).toBeLessThanOrEqual(0.5);
  await more.click();
  await expect.poll(names).toHaveLength(7);
  await expect.element(more).not.toBeInTheDocument();
  await expect.element(field()).toHaveValue("place");
  expect(picked()).toEqual([]);
  // Typing again shows the first results again.
  await field().fill("plac");
  await expect.element(more).toBeVisible();
  // An agent's query lists every result at once.
  await field().fill("");
  const result = await agent.act({
    steps: [{ ref: en.search.label, action: "setValue", args: ["place"] }],
  });
  expect(result.ok, result.error?.message).toBe(true);
  await expect.poll(names).toHaveLength(7);
  await expect.element(more).not.toBeInTheDocument();
});

test("an extract with no search file says the search is not in the build, not that nothing was found", async () => {
  // `serve` derives a search file for an atlas with none, so the atlas is cut after it.
  const spy = serve(FILES);
  const served = spy.getMockImplementation();
  spy.mockImplementation(async (input, init) => {
    const response = await served?.(input, init);
    if (response === undefined || !new Request(input).url.endsWith("/atlas.json")) {
      return response ?? new Response("no", { status: 404 });
    }
    const { search: _, ...atlas } = (await response.json()) as { search?: string };
    return new Response(JSON.stringify(atlas));
  });
  await mount();
  await field().fill("fixture");
  await expect.element(page.getByText(en.search.unavailable)).toBeVisible();
  await expect.element(page.getByText(en.search.noResults)).not.toBeInTheDocument();
});

test("Show all by keyboard puts the highlight on the first row it adds, not back on the top", async () => {
  serveSearch(
    Array.from({ length: 8 }, (_, number) =>
      featureJson(`place_${number}`, "RoadSign", number * 10, 0, {
        nameStringId: `91000${number + 10}`,
      }),
    ),
    Object.fromEntries(
      Array.from({ length: 8 }, (_, number) => [`91000${number + 10}`, `Place ${number}`]),
    ),
  );
  await mount();
  await field().fill("place");
  await expect.element(option(fill(en.search.more.places, { formatted: 8 }))).toBeVisible();
  for (let step = 0; step < 5; step++) await userEvent.keyboard("{ArrowDown}");
  await userEvent.keyboard("{Enter}");
  await expect.poll(names).toHaveLength(8);
  const sixth = page.getByRole("option").nth(5);
  await expect.element(sixth).toHaveAttribute("data-highlighted");
  expect(sixth.element().getAttribute("aria-label")).toContain("Place 5");
  expect(picked()).toEqual([]);
});

test("the announced count is the rows the lists reach, 200 at most per group", async () => {
  const count = 250;
  const ids = Array.from(
    { length: count },
    (_, number) => `91001${String(number).padStart(3, "0")}`,
  );
  serveSearch(
    ids.map((id, number) =>
      featureJson(`place_${number}`, "RoadSign", number, 0, { nameStringId: id }),
    ),
    Object.fromEntries(ids.map((id, number) => [id, `Place ${number}`])),
  );
  await mount();
  const announced = () =>
    [...document.querySelectorAll("[data-ui-sdk-announcer]")]
      .map((announcer) => announcer.textContent)
      .filter((text) => text !== "");
  await field().fill("p");
  await expect
    .poll(announced, { timeout: 2000 })
    .toEqual([en.search.resultCount_other.replace("{{formatted}}", "200")]);
});

test("Show all stops at a limit and says how many it left out", async () => {
  const count = 250;
  const ids = Array.from(
    { length: count },
    (_, number) => `91001${String(number).padStart(3, "0")}`,
  );
  serveSearch(
    ids.map((id, number) =>
      featureJson(`place_${number}`, "RoadSign", number, 0, { nameStringId: id }),
    ),
    Object.fromEntries(ids.map((id, number) => [id, `Place ${number}`])),
  );
  await mount();
  // One letter matches every name.
  await field().fill("p");
  await option(fill(en.search.more.places, { formatted: count })).click();
  const note = fill(en.search.limited, { shown: 200, total: count });
  await expect.element(page.getByRole("option", { name: note })).toBeVisible();
  expect(options()).toHaveLength(201);
  const limit = getComputedStyle(page.getByRole("option", { name: note }).element());
  const result = getComputedStyle(page.getByRole("option").first().element());
  expect([limit.fontSize, limit.color]).toEqual([result.fontSize, result.color]);
  await expect
    .element(page.getByRole("option", { name: note }))
    .toHaveAttribute("aria-disabled", "true");
  expect(picked()).toEqual([]);
});

// Wolfsbane: picked from a herb, found in a chest, sold by two merchants, at known places; mead is
// sold only in Skellige, by a merchant there.
const WOLFSBANE = Schema.decodeSync(SearchFile)({
  regions: ["fixture-land", "skellige"],
  kinds: [],
  spots: [
    {
      _tag: "Merchant",
      region: 0,
      sel: "fixture-land/Herbalist/a",
      pinType: "Herbalist",
      kinds: ["Herbalist"],
      name: "9100101",
      x: 0,
      y: 0,
    },
    {
      _tag: "Merchant",
      region: 0,
      sel: "fixture-land/Herbalist/b",
      pinType: "Herbalist",
      kinds: ["Herbalist"],
      name: "9100102",
      x: 100,
      y: 100,
    },
    {
      _tag: "Herb",
      region: 0,
      sel: "fixture-land/W3Herb/wolfsbane/500/500/0",
      item: "wolfsbane",
      count: 7,
      x: 500,
      y: 500,
    },
    {
      _tag: "Container",
      region: 0,
      sel: "fixture-land/Container/chest",
      kind: "chest",
      x: 90,
      y: 95,
    },
    {
      _tag: "Merchant",
      region: 1,
      sel: "skellige/Innkeeper/c",
      pinType: "Innkeeper",
      kinds: ["Innkeeper"],
      x: 10,
      y: 10,
    },
  ],
  quests: [],
  items: [
    { nameStringId: "9100110", sold: [0, 1], found: [3], picked: [2] },
    { nameStringId: "9100111", sold: [0], found: [], picked: [] },
    { nameStringId: "9100112", sold: [4], found: [], picked: [] },
    // Crafted only, from the wolf pelt as if it were a diagram.
    { nameStringId: "9100113", sold: [], found: [], picked: [], crafted: [1] },
    // Crafted only, from the mead, which only Skellige sells.
    { nameStringId: "9100114", sold: [], found: [], picked: [], crafted: [2] },
  ],
  cards: [],
  random: [],
});
const WOLFSBANE_NAMES = {
  "9100101": "Ada",
  "9100102": "Bert",
  "9100110": "Wolfsbane",
  "9100111": "Wolf pelt",
  "9100112": "Mead",
  "9100113": "Wolf armour",
  "9100114": "Mead horn",
};

test("an item is one row; choosing it opens its sources on the page, with no list of places", async () => {
  serveSearchFile(WOLFSBANE, WOLFSBANE_NAMES);
  const items: Array<StringId> = [];
  await renderSearch(chosen, items);
  await field().fill("wolf");
  const item = option("Wolfsbane");
  await expect
    .element(item)
    .toHaveAccessibleName("Wolfsbane, Picked at 7 spots · Sold by 2 merchants · Found in 1 place");
  expect(names()).toEqual(["Wolf pelt", "Wolf armour", "Wolfsbane"]);
  await expect
    .element(option("Wolf armour"))
    .toHaveAccessibleName("Wolf armour, Crafted from 1 diagram or formula");
  await item.click();
  await expect.poll(() => items).toEqual(["9100110"]);
  await expect.element(page.getByRole("listbox")).not.toBeInTheDocument();
  await expect.element(field()).toHaveValue("Wolfsbane");
  expect(picked()).toEqual([]);
});

test("a Gwent card is one row however many places give it, and choosing it opens its sources", async () => {
  serveSearchFile(
    Schema.decodeSync(SearchFile)({
      ...Schema.encodeSync(SearchFile)(WOLFSBANE),
      cards: [{ nameStringId: "9100120", won: [], sold: [0, 1], found: [3], quests: [] }],
    }),
    { ...WOLFSBANE_NAMES, "9100120": "Werewolf" },
  );
  const items: Array<StringId> = [];
  await renderSearch(chosen, items);
  await field().fill("werewolf");
  await expect.poll(options).toEqual(["Werewolf, Sold by 2 merchants · Found in 1 place"]);
  await option("Werewolf").click();
  await expect.poll(() => items).toEqual(["9100120"]);
  expect(picked()).toEqual([]);
});

test("an item with no source in the page's region opens the region with the most", async () => {
  serveSearchFile(WOLFSBANE, WOLFSBANE_NAMES);
  const items: Array<StringId> = [];
  const { router } = await renderSearch(chosen, items);
  await field().fill("mead");
  await option("Mead").click();
  await expect.poll(() => router.state.location.pathname).toBe("/skellige");
  expect(router.state.location.search).toMatchObject({ item: 9100112 });
  expect(items).toEqual([]);
});

test("an item only a craft gives opens on the page; from the world view, where its diagrams are", async () => {
  serveSearchFile(WOLFSBANE, WOLFSBANE_NAMES);
  const items: Array<StringId> = [];
  const { router, screen } = await renderSearch(chosen, items);
  await field().fill("mead horn");
  await option("Mead horn").click();
  await expect.poll(() => items).toEqual(["9100114"]);
  expect(router.state.location.pathname).toBe("/fixture-land");
  await screen.unmount();
  // The world view has no page region: the diagram's busiest region, else the first.
  const world = await renderAtRegion(() => <SearchBox />);
  await field().fill("mead horn");
  await option("Mead horn").click();
  await expect.poll(() => world.router.state.location.pathname).toBe("/skellige");
  expect(world.router.state.location.search).toMatchObject({ item: 9100114 });
});

test("an agent opens an item's sources by the item's option name", async () => {
  serveSearchFile(WOLFSBANE, WOLFSBANE_NAMES);
  const items: Array<StringId> = [];
  await renderSearch(chosen, items);
  const step = async (value: string) => {
    const result = await agent.act({
      steps: [{ ref: en.search.label, action: "setValue", args: [value] }],
    });
    expect(result.ok, result.error?.message).toBe(true);
  };
  await step("wolf");
  await step("Wolfsbane, Picked at 7 spots · Sold by 2 merchants · Found in 1 place");
  await expect.poll(() => items).toEqual(["9100110"]);
});

test("the index is asked for when the field is first used, never with the page", async () => {
  await mount();
  await expect.element(field()).toBeVisible();
  expect(requestedUrls(requests)).not.toContain(`/${SEARCH}`);
  await field().click();
  await expect.poll(() => requestedUrls(requests)).toContain(`/${SEARCH}`);
});

test("a person who types or pastes a place's id chooses nothing", async () => {
  await mount();
  await field().click();
  await userEvent.keyboard("fixture-land/Harbor/old_quay");
  await expect.element(field()).toHaveValue("fixture-land/Harbor/old_quay");
  await field().fill("");
  await field().fill("fixture-land/RoadSign/fixture_mill");
  await expect.element(field()).toHaveValue("fixture-land/RoadSign/fixture_mill");
  await field().fill("spot:1");
  await expect.element(field()).toHaveValue("spot:1");
  expect(picked()).toEqual([]);
});

test("Escape that ends an input method's composition leaves the field alone", async () => {
  await mount();
  await field().fill("fixture");
  await expect.element(page.getByRole("listbox")).toBeVisible();
  field()
    .element()
    .dispatchEvent(
      new KeyboardEvent("keydown", { key: "Escape", isComposing: true, bubbles: true }),
    );
  await expect.element(field()).toHaveValue("fixture");
  field()
    .element()
    .dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", keyCode: 229, bubbles: true }));
  await expect.element(field()).toHaveValue("fixture");
});

const frame = (element: Element): string => getComputedStyle(element, "::after").visibility;

test("typed with real keys, the query keeps its caret, and only the highlighted row has the frame", async () => {
  await mount();
  await expectHover(field(), { cursor: "text" });
  await field().click();
  await userEvent.keyboard("fixture mll");
  await userEvent.keyboard("{ArrowLeft}{ArrowLeft}i");
  const input = field().element();
  if (!(input instanceof HTMLInputElement)) throw new Error("the field is not an input");
  await expect.element(field()).toHaveValue("fixture mill");
  expect([input.selectionStart, input.selectionEnd]).toEqual([10, 10]);
  await expect.element(option("Fixture Mill")).toHaveAttribute("data-highlighted");
  expect(frame(option("Fixture Mill").element())).toBe("visible");
  await field().fill("fixture");
  await userEvent.keyboard("{ArrowDown}");
  await expect.element(option("Fixture Crossing")).toHaveAttribute("data-highlighted");
  expect(
    [option("Fixture Mill"), option("Fixture Crossing")].map((row) => frame(row.element())),
  ).toEqual(["hidden", "visible"]);
  await expectHover(option("Fixture Mill"));
  await expect.element(option("Fixture Mill")).toHaveAttribute("data-highlighted");
  expect(
    [option("Fixture Mill"), option("Fixture Crossing")].map((row) => frame(row.element())),
  ).toEqual(["visible", "hidden"]);
});

test("the /design list sample is the Autocomplete's own list, inside its box, its row framed", async () => {
  const screen = await render(<SearchListSample text="Fixture Mill" />);
  const list = page.getByRole("listbox", { name: en.search.results });
  await expect.element(list).toBeVisible();
  expect(screen.container.contains(list.element())).toBe(true);
  expect(frame(option("Fixture Mill").element())).toBe("visible");
});
