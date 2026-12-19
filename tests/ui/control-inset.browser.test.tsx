/// <reference types="@vitest/browser-playwright" />
import { afterEach, beforeEach, expect, test } from "vitest";
import { cdp, page, userEvent } from "vitest/browser";
import en from "../../src/i18n/locales/en/ui.json" with { type: "json" };
import { prepare } from "../agent/fixture.ts";
import { near, settled } from "../browser.ts";
import { openApp, openView, restoreUrl, viewButton } from "../open-app.ts";
import { Q1 } from "../quests/data.ts";

// Every framed control with a label shares one side inset and one box-to-label gap
// (CONTROL_PAD_X and CONTROL_GAP in src/ui/classes.ts): its 1 px frame and 10 px, and 8 px.
const INSET = 11;
const GAP = 8;

beforeEach(prepare);
afterEach(async () => {
  restoreUrl();
  await cdp().send("Emulation.setTouchEmulationEnabled", { enabled: false });
});

const textBox = (element: Node) => {
  const range = document.createRange();
  range.selectNodeContents(element);
  return range.getBoundingClientRect();
};

// The check box is the 28 px box GameCheckbox reserves; the label is its text.
const expectInsets = (control: Element, label: string) => {
  const outer = control.getBoundingClientRect();
  const check = control.querySelector("span:has(> [role=checkbox])");
  const words = [...control.childNodes].findLast(
    (node) => node.textContent?.trim() !== "" && node !== check,
  );
  if (words === undefined) throw new Error(`${label} has no label`);
  const text =
    words instanceof Element ? textBox(words) : textBox(control.querySelector("span") ?? control);
  const start = check === null ? text.left : check.getBoundingClientRect().left;
  near(start - outer.left, INSET, `${label} start`);
  if (check !== null) near(text.left - check.getBoundingClientRect().right, GAP, `${label} gap`);
  if (control.matches(".justify-center")) {
    near(outer.right - text.right, start - outer.left, `${label} centred`);
    return;
  }
  if (getComputedStyle(control).display.includes("flex") && !control.matches(".grow, .w-full"))
    near(outer.right - text.right, INSET, `${label} end`);
};

const control = (name: string, role: "button" | "checkbox" | "link" = "button") => {
  const element = page.getByRole(role, { name, exact: true }).element();
  return role === "checkbox" ? (element.closest("label") ?? element) : element;
};

test.each([
  [1440, 900, false],
  [390, 844, true],
])(
  "the quest start card's actions share one inset, gap and height at %i × %i",
  async (width, height, touch) => {
    await page.viewport(width, height);
    if (touch)
      await cdp().send("Emulation.setTouchEmulationEnabled", { enabled: true, maxTouchPoints: 1 });
    await openApp(`/fixture-land?x=-100&y=-150&res=0.5&start=${Q1}`);
    const card = page.getByRole("region", { name: en.quests.startCard });
    await expect.element(card.getByText(en.quests.type.secondary)).toBeVisible();
    await settled();
    await document.fonts.ready;
    const open = card.getByRole("button", { name: en.quests.openInJournal }).element();
    const check = card.getByRole("checkbox").element().closest("label")!.getBoundingClientRect();
    const close = control(en.feature.close).getBoundingClientRect();
    near(check.left - card.element().getBoundingClientRect().left, 4, "quest start check inset");
    near(check.top, close.top, "quest start check top");
    near(check.height, 44, "quest start check height");
    near(check.width, 44, "quest start check width");
    expectInsets(open, "Open in journal");
    const guide = card.getByRole("link").element();
    expectInsets(guide, en.guides.fandom);
    for (const action of [open, guide])
      near(action.getBoundingClientRect().height, touch ? 44 : 40, `${action.textContent} height`);
    // Mark as done moved to the header's top left (owner, 2026-12-12), so the two share a line.
    const first = open.getBoundingClientRect();
    const last = guide.getBoundingClientRect();
    near(last.left - first.right, touch ? 4 : 10, "gap before guide");
    near(card.element().getBoundingClientRect().bottom - last.bottom, 16, "room below actions");
  },
);

test("the journal's check row, its switches and an open quest's back button share one inset", async () => {
  await page.viewport(1440, 900);
  await openApp(`/fixture-land?quest=${Q1}`);
  await page.getByRole("tab", { name: en.quests.heading }).click();
  const panel = page.getByRole("region", { name: en.quests.heading });
  await expect.element(panel.getByRole("button", { name: en.quests.back })).toBeVisible();
  await settled();
  await document.fonts.ready;
  expectInsets(panel.getByRole("button", { name: en.quests.back }).element(), "All quests");
  const check = panel
    .getByRole("checkbox")
    .first()
    .element()
    .closest("label")!
    .getBoundingClientRect();
  const copy = control(en.share.quest).getBoundingClientRect();
  near(check.top, copy.top, "quest check top");
  near(check.right, copy.left, "quest check beside Copy link");
  near(check.height, 44, "quest check height");
  near(check.width, 44, "quest check width");
  await panel.getByRole("button", { name: en.quests.back }).click();
  const hide = control(en.quests.hideDone, "checkbox");
  expectInsets(hide, "Hide done");
  for (const segment of panel.getByRole("radio").elements())
    near(parseFloat(getComputedStyle(segment).paddingInlineStart), INSET - 1, "switch padding");
});

test("a dense found box in a journal row sits in the middle of its frame", async () => {
  await page.viewport(1440, 900);
  await openApp("/fixture-land");
  await page.getByRole("tab", { name: en.quests.heading }).click();
  const box = page.getByRole("checkbox", {
    name: en.progress.markQuest.replace("{{name}}", "The Fixture Errand"),
  });
  await expect.element(box).toBeVisible();
  const frame = box.element().closest("label")?.getBoundingClientRect();
  const check = box.element().parentElement?.getBoundingClientRect();
  if (frame === undefined || check === undefined) throw new Error("no found box");
  near(check.left - frame.left, frame.right - check.right, "found box centred");
});

test("the completion card and the View dropdown open on the edges of what opens them", async () => {
  await page.viewport(1440, 900);
  await openApp("/fixture-land");
  await settled();
  await document.fonts.ready;
  const trigger = page.getByRole("button", { name: en.completion.details, exact: true });
  viewButton().element().focus();
  await trigger.hover();
  const card = page.getByRole("dialog", { name: en.completion.details });
  await expect.element(card).toBeVisible();
  await expect.element(viewButton()).toHaveFocus();
  const surface = getComputedStyle(card.element());
  expect(surface.backgroundColor).toBe("rgba(14, 13, 12, 0.85)");
  expect(surface.backdropFilter).toBe("blur(8px)");
  const row = trigger.element().getBoundingClientRect();
  const view = page.getByRole("button", { name: en.filters.viewOptions, exact: true });
  const outer = card.element().getBoundingClientRect();
  // The card spans the top row from the completion line to View, 4 px under it, its text on the
  // caption's inset.
  near(outer.left, row.left, "card start");
  near(outer.right, view.element().getBoundingClientRect().right, "card end");
  near(outer.top - view.element().getBoundingClientRect().bottom, 4, "card gap");
  const caption = textBox(page.getByRole("meter").element().querySelector("span > span")!);
  const title = textBox(card.element().querySelector("h2")!);
  const term = textBox(card.element().querySelector("dt")!);
  near(title.left - outer.left, caption.left - row.left, "card title inset");
  near(term.left - outer.left, caption.left - row.left, "card row inset");
  await userEvent.unhover(trigger);
  await expect.element(card).not.toBeInTheDocument();
  await openView();
  const dropdown = page.getByRole("dialog", { name: en.filters.viewOptions });
  const button = view.element().getBoundingClientRect();
  // View is the tool popover: the map frame over glass, as Settings and Map key (docs/ui.md §6.5).
  expect(dropdown.element().matches(".w3-frame.w3-glass")).toBe(true);
  expect(getComputedStyle(dropdown.element()).backdropFilter).toBe("blur(8px)");
  const frame = getComputedStyle(dropdown.element(), "::before");
  expect(frame.borderColor).toBe("rgb(69, 54, 45)");
  expect(frame.borderWidth).toBe("1px");
  expect(dropdown.element().querySelector(".w3-frame, .w3-glass")).toBeNull();
  // The fixture has no extracted frames. A synthetic border image exercises the same nine-slice path.
  const host = dropdown.element();
  host.style.setProperty("--w3-frame-map", "linear-gradient(gold, gold)");
  host.style.setProperty("--w3-frame-map-slice", "5");
  expect(frame.borderImageSource).toContain("linear-gradient");
  expect(frame.borderImageWidth).toBe("5px");
  const list = dropdown.element().getBoundingClientRect();
  near(list.left, row.left, "dropdown start");
  near(list.right, button.right, "dropdown end");
  near(list.top - button.bottom, 4, "dropdown gap");
  for (const name of [en.filters.groupPins, en.progress.hideFound, en.filters.hideCounts]) {
    const line = page.getByRole("checkbox", { name }).element().closest("label")!;
    near(line.getBoundingClientRect().left - list.left, 8, `${name} start`);
    near(list.right - line.getBoundingClientRect().right, 8, `${name} end`);
  }
});

test("Tab passes the completion card, Enter and Space open it, and View stays open for toggles", async () => {
  await page.viewport(1440, 900);
  await openApp("/fixture-land");
  const trigger = page.getByRole("button", { name: en.completion.details, exact: true });
  const card = page.getByRole("dialog", { name: en.completion.details });
  await expect.element(trigger).toBeVisible();
  page.getByRole("tab", { name: en.filters.heading }).element().focus();
  await userEvent.tab();
  await expect.element(trigger).toHaveFocus();
  await expect.element(card).not.toBeInTheDocument();
  await userEvent.tab();
  await expect.element(viewButton()).toHaveFocus();
  await userEvent.tab({ shift: true });
  await expect.element(trigger).toHaveFocus();
  for (const key of ["{Enter}", " "]) {
    await userEvent.keyboard(key);
    await expect.element(card).toHaveFocus();
    await userEvent.keyboard("{Escape}");
    await expect.element(card).not.toBeInTheDocument();
    await expect.element(trigger).toHaveFocus();
  }
  await userEvent.keyboard("{Enter}");
  await expect.element(card).toHaveFocus();
  await userEvent.tab();
  await expect.element(viewButton()).toHaveFocus();
  await expect.element(card).not.toBeInTheDocument();
  await openView();
  const hideFound = page.getByRole("checkbox", { name: en.progress.hideFound });
  await hideFound.click();
  await expect.element(hideFound).toBeChecked();
  await expect.element(viewButton()).toHaveAttribute("aria-expanded", "true");
  await userEvent.keyboard("{Escape}");
  await expect.element(viewButton()).toHaveAttribute("aria-expanded", "false");
  await expect.element(viewButton()).toHaveFocus();
  await expect.element(hideFound).not.toBeInTheDocument();
});
