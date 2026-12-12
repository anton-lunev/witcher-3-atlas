import { Effect } from "effect";
import { afterEach, beforeEach, expect, test } from "vitest";
import { page } from "vitest/browser";
import en from "../../src/i18n/locales/en/ui.json" with { type: "json" };
import { writeSaveSource } from "../../src/saves/save-store.ts";
import { prepare } from "../agent/fixture.ts";
import { quiet } from "../browser.ts";
import { counted, openApp, restoreUrl } from "../open-app.ts";
import { folderStub, resetSaves, saveSource, stubbedRegistry } from "./folder-stub.ts";

beforeEach(async () => {
  await prepare();
  await resetSaves();
});
afterEach(async () => {
  restoreUrl();
  await resetSaves();
});

const box = (element: Element) => element.getBoundingClientRect();
const middle = (element: Element) => box(element).top + box(element).height / 2;
const textOf = (element: Element) =>
  [element, ...element.querySelectorAll("span")].find((each) =>
    [...each.childNodes].some((node) => node.nodeType === 3 && node.textContent?.trim()),
  )!;
// The middle of the caps: the baseline, read from an empty inline box, less half the cap height.
const capMiddle = (element: Element) => {
  const marker = document.createElement("span");
  marker.style.cssText = "display:inline-block;width:0;height:0;vertical-align:baseline";
  element.prepend(marker);
  const baseline = box(marker).top;
  marker.remove();
  const cap = parseFloat(getComputedStyle(document.documentElement).getPropertyValue("--w3-cap"));
  return baseline - (cap * parseFloat(getComputedStyle(element).fontSize)) / 2;
};

for (const width of [1920, 1440]) {
  test(`with a save the legend's check rows and status chip keep the rows' columns at ${width} px (section 6.5)`, async () => {
    await Effect.runPromise(
      writeSaveSource(saveSource({ player: { region: "fixture-land", x: 0, y: 0, z: 0, yaw: 0 } })),
    );
    await page.viewport(width, 900);
    await openApp("/fixture-land", stubbedRegistry(folderStub({ _tag: "Unsupported" })));
    await expect.element(counted()).toBeVisible();
    const picker = page.getByRole("combobox", { name: en.save.pickerCompact });
    await expect.element(picker).toBeVisible();
    await quiet();
    // A legend row: the 28 px icon box and the label after it.
    const label = document.querySelector('[data-part="label"]')!;
    const row = label.closest("button")!;
    const icon = label.previousElementSibling!;
    const iconMiddle = box(icon).left + box(icon).width / 2 - box(row).left;
    const labelLeft = box(label).left - box(row).left;
    for (const name of [en.filters.groupPins, en.progress.hideFound, en.save.onlyKnown]) {
      const check = page.getByRole("checkbox", { name }).element();
      const line = check.closest("label")!;
      const text = textOf(line);
      expect(box(check).left + box(check).width / 2 - box(line).left).toBeCloseTo(iconMiddle, 0);
      expect(box(text).left - box(line).left).toBeCloseTo(labelLeft, 0);
      expect(capMiddle(text)).toBeCloseTo(middle(line), 0);
    }
    const chip = page.getByRole("group", { name: en.save.statusChip }).element();
    const symbol = chip.querySelector("svg")!;
    expect(box(symbol).left + box(symbol).width / 2 - box(chip).left).toBeCloseTo(iconMiddle, 0);
    expect(box(picker.element()).height).toBe(35);
    const value = picker.element().querySelector("span")!;
    expect(capMiddle(value)).toBeCloseTo(middle(chip), 0);
    // Guide links stays on one line between Group nearby pins and Hide found.
    const guide = page.getByRole("button", { name: en.guides.settings }).element();
    expect(box(guide).height).toBe(
      box(page.getByRole("checkbox", { name: en.progress.hideFound }).element().closest("label")!)
        .height,
    );
  });
}
