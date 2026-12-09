import { Suspense } from "react";
import { afterEach, expect, test } from "vitest";
import { page, userEvent } from "vitest/browser";
import { render } from "vitest-browser-react";
import "../../src/index.css";
import "../../src/i18n/i18n.ts";
import en from "../../src/i18n/locales/en/ui.json" with { type: "json" };
import type { SearchEntry } from "../../src/search/index.ts";
import { SearchBox } from "../../src/ui/SearchBox.tsx";

const ENTRIES: ReadonlyArray<SearchEntry> = [
  { id: "fixture-land/RoadSign/fixture_crossing", text: "Fixture Crossing", kind: "feature" },
  { id: "fixture-land/RoadSign/fixture_mill", text: "Fixture Mill", kind: "feature" },
  { id: "fixture-land/Harbor/old_quay", text: "Old Quay", kind: "feature" },
];
const chosen: Array<string> = [];
afterEach(() => {
  chosen.length = 0;
});
const mount = () =>
  render(
    <Suspense fallback={null}>
      <button>elsewhere</button>
      <SearchBox entries={ENTRIES} onChoose={(entry) => chosen.push(entry.id)} />
    </Suspense>,
  );
const field = () => page.getByRole("combobox", { name: en.search.label });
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
});

test("a misspelt and a half-typed name still find the place", async () => {
  await mount();
  await field().fill("crosing");
  await expect.element(option("Fixture Crossing")).toBeVisible();
  expect(options()).toEqual(["Fixture Crossing"]);
  await field().fill("fixture cro");
  await expect.poll(options).toEqual(["Fixture Crossing"]);
});

test("no match says so, Enter then chooses nothing, and Escape clears the field", async () => {
  await mount();
  await field().fill("zzzz");
  await expect.element(page.getByRole("status")).toHaveTextContent(en.search.noResults);
  await expect.element(page.getByRole("listbox")).not.toBeInTheDocument();
  await userEvent.keyboard("{Enter}");
  expect(chosen).toEqual([]);
  await userEvent.keyboard("{Escape}");
  await expect.element(field()).toHaveValue("");
  await expect.element(page.getByRole("status")).not.toBeInTheDocument();
});

test("the slash key focuses the field from elsewhere and is an ordinary character inside it", async () => {
  await mount();
  await page.getByRole("button", { name: "elsewhere" }).click();
  await userEvent.keyboard("/");
  await expect.element(field()).toHaveFocus();
  await expect.element(field()).toHaveValue("");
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

test("the search box was compiled by React Compiler", () => {
  expect(SearchBox.toString()).toContain("$[");
});
