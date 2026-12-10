import { createAgent } from "@ui-sdk/react/agent";
import { Suspense } from "react";
import { afterEach, expect, test, vi } from "vitest";
import { page, userEvent } from "vitest/browser";
import { render } from "vitest-browser-react";
import "../../src/index.css";
import "../../src/i18n/i18n.ts";
import en from "../../src/i18n/locales/en/ui.json" with { type: "json" };
import type { SearchEntry } from "../../src/search/index.ts";
import { SearchBox, SearchListSample } from "../../src/ui/SearchBox.tsx";
import { expectHover } from "../browser.ts";
import { field } from "../open-app.ts";

const ENTRIES: ReadonlyArray<SearchEntry> = [
  { id: "fixture-land/RoadSign/fixture_crossing", text: "Fixture Crossing", kind: "feature" },
  { id: "fixture-land/RoadSign/fixture_mill", text: "Fixture Mill", kind: "feature" },
  { id: "fixture-land/Harbor/old_quay", text: "Old Quay", kind: "feature" },
];
const agent = createAgent({ allow: () => true });
const chosen: Array<string> = [];
afterEach(() => {
  chosen.length = 0;
});
const mount = () =>
  render(
    <Suspense fallback={null}>
      <SearchBox entries={ENTRIES} onChoose={(entry) => chosen.push(entry.id)} />
    </Suspense>,
  );
const options = (): Array<string | null> =>
  page
    .getByRole("option")
    .elements()
    .map((option) => option.textContent);
const option = (name: string) => page.getByRole("option", { name });

test("typing lists the matching places, best first, with the first one active", async () => {
  await mount();
  await expect.element(field()).toHaveAttribute("aria-expanded", "false");
  await expect.element(field()).toHaveAttribute("placeholder", en.search.placeholder);
  await field().fill("fixture");
  await expect.element(page.getByRole("listbox", { name: en.search.results })).toBeVisible();
  expect(options()).toEqual(["Fixture Mill", "Fixture Crossing"]);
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
  expect(chosen).toEqual(["fixture-land/RoadSign/fixture_crossing"]);
  await expect.element(page.getByRole("listbox")).not.toBeInTheDocument();
  await expect.element(field()).toHaveValue("Fixture Crossing");
  await expect.element(field()).toHaveFocus();
});

test("a click on a result chooses it", async () => {
  await mount();
  await field().fill("quay");
  await option("Old Quay").click();
  expect(chosen).toEqual(["fixture-land/Harbor/old_quay"]);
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
    expect(chosen).toEqual(["fixture-land/Harbor/old_quay"]);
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
    expect(chosen).toEqual([]);
  },
);

test("a misspelt and a half-typed name still find the place", async () => {
  await mount();
  await field().fill("crosing");
  await expect.element(option("Fixture Crossing")).toBeVisible();
  expect(options()).toEqual(["Fixture Crossing"]);
  await field().fill("fixture cro");
  await expect.poll(options).toEqual(["Fixture Crossing"]);
});

test("a repeated name keeps its number while typing narrows the results", async () => {
  const trees: ReadonlyArray<SearchEntry> = [
    { id: "fixture-land/Hidden/tree_a", text: "Hollow tree", kind: "feature", aliases: "oak" },
    { id: "fixture-land/Hidden/tree_b", text: "Hollow tree", kind: "feature", aliases: "birch" },
  ];
  await render(<SearchBox entries={trees} onChoose={(entry) => chosen.push(entry.id)} />);
  await field().fill("hollow");
  await expect.poll(options).toEqual(["Hollow tree (1)", "Hollow tree (2)"]);
  await field().fill("hollow birch");
  await expect.poll(options).toEqual(["Hollow tree (2)"]);
  await option("Hollow tree (2)").click();
  expect(chosen).toEqual(["fixture-land/Hidden/tree_b"]);
});

test("no match says so, Enter then chooses nothing, and Escape clears the field", async () => {
  // The component also puts an announcer of its own in the page, outside the box.
  const screen = await mount();
  const empty = screen.container.querySelector('[role="status"]');
  if (empty === null) throw new Error("the box has no status");
  const status = page.elementLocator(empty);
  await expect.element(status).toBeEmptyDOMElement();
  const statusElement = status.element();
  expect(statusElement.getBoundingClientRect().height).toBe(0);
  await field().fill("zzzz");
  await expect.element(status).toHaveTextContent(en.search.noResults);
  expect(status.element()).toBe(statusElement);
  await expect.element(page.getByRole("listbox")).not.toBeInTheDocument();
  await userEvent.keyboard("{Enter}");
  expect(chosen).toEqual([]);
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

test("the field is the game's text input: 50 px high, 28 px text in #cba084 (section 6.4)", async () => {
  await mount();
  const style = getComputedStyle(field().element());
  expect([style.height, style.fontSize, style.color]).toEqual([
    "50px",
    "28px",
    "rgb(203, 160, 132)",
  ]);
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
  try {
    const many = Array.from({ length: 8 }, (_, number) => ({
      id: `fixture-land/RoadSign/place_${number}`,
      text: `Place ${number}`,
      kind: "feature" as const,
    }));
    await render(
      <Suspense fallback={null}>
        <div
          ref={(box) => box?.style.setProperty("--search-results-max-height", "80px")}
          style={{ position: "relative", width: 300 }}
        >
          <SearchBox entries={many} onChoose={() => undefined} />
        </div>
      </Suspense>,
    );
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

test("after a choice, Escape clears the field and reaches the page", async () => {
  await mount();
  await field().fill("quay");
  await userEvent.keyboard("{Enter}");
  await expect.element(field()).toHaveValue("Old Quay");
  const onPageKeyDown = vi.fn();
  document.addEventListener("keydown", onPageKeyDown);
  try {
    await userEvent.keyboard("{Escape}");
    await expect.element(field()).toHaveValue("");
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
    const screen = await mount();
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
  expect(chosen).toEqual([]);
  const picked = await agent.act({
    steps: [{ ref: en.search.label, action: "setValue", args: ["Fixture Crossing"] }],
  });
  expect(picked.ok, picked.error?.message).toBe(true);
  expect(chosen).toEqual(["fixture-land/RoadSign/fixture_crossing"]);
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

test("below 64 rem the list has the page's fill under its rows, and from 64 rem none", async () => {
  for (const [width, fill] of [
    [390, "rgb(0, 0, 0)"],
    [1280, "rgba(0, 0, 0, 0)"],
  ] as const) {
    await page.viewport(width, 800);
    const screen = await mount();
    await field().fill("fixture");
    const list = page.getByRole("listbox", { name: en.search.results });
    await expect.element(list).toBeVisible();
    const content = list.element().parentElement;
    expect(content === null ? null : getComputedStyle(content).backgroundColor).toBe(fill);
    await screen.unmount();
  }
  await page.viewport(414, 896);
});

test("an agent chooses one of two places with the same name by its id", async () => {
  const camps: ReadonlyArray<SearchEntry> = [
    { id: "fixture-land/Bandits/camp_north", text: "Bandit Camp", kind: "feature" },
    { id: "fixture-land/Bandits/camp_south", text: "Bandit Camp", kind: "feature" },
  ];
  await render(
    <Suspense fallback={null}>
      <SearchBox entries={camps} onChoose={(entry) => chosen.push(entry.id)} />
    </Suspense>,
  );
  const typed = await agent.act({
    steps: [{ ref: en.search.label, action: "setValue", args: ["bandit"] }],
  });
  expect(typed.ok, typed.error?.message).toBe(true);
  const picked = await agent.act({
    steps: [
      { ref: en.search.label, action: "setValue", args: ["fixture-land/Bandits/camp_south"] },
    ],
  });
  expect(picked.ok, picked.error?.message).toBe(true);
  expect(chosen).toEqual(["fixture-land/Bandits/camp_south"]);
  await expect.element(field()).toHaveValue("Bandit Camp");
});

test("a person who types or pastes a place's id chooses nothing", async () => {
  await mount();
  await field().click();
  await userEvent.keyboard("fixture-land/Harbor/old_quay");
  await expect.element(field()).toHaveValue("fixture-land/Harbor/old_quay");
  await field().fill("");
  await field().fill("fixture-land/RoadSign/fixture_mill");
  await expect.element(field()).toHaveValue("fixture-land/RoadSign/fixture_mill");
  expect(chosen).toEqual([]);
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
