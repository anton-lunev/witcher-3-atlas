import { expect } from "vitest";

const HALF_PIXEL = 0.5;
const rect = (element: Element) => element.getBoundingClientRect();

export function headingLines(heading: Element): DOMRectList {
  const range = document.createRange();
  range.selectNodeContents(heading);
  return range.getClientRects();
}

// Header controls measured to 0.5 px (docs/ui.md section 6.8, Header controls): 44 px boxes in one
// row on the last one's centre line, touching.
export function expectControlRow(controls: ReadonlyArray<Element>): void {
  const last = rect(controls.at(-1)!);
  for (const control of controls) {
    const box = rect(control);
    const name = control.getAttribute("aria-label") ?? "";
    expect(Math.abs(box.width - 44), `${name} width`).toBeLessThanOrEqual(HALF_PIXEL);
    expect(Math.abs(box.height - 44), `${name} height`).toBeLessThanOrEqual(HALF_PIXEL);
    expect(
      Math.abs((box.top + box.bottom) / 2 - (last.top + last.bottom) / 2),
      `${name} centre line`,
    ).toBeLessThanOrEqual(HALF_PIXEL);
  }
  controls.slice(1).forEach((control, index) => {
    expect(
      Math.abs(rect(controls[index]!).right - rect(control).left),
      `gap before ${control.getAttribute("aria-label")}`,
    ).toBeLessThanOrEqual(HALF_PIXEL);
  });
}

// A card's title band: the row sits 4 px inside the band's right edge, and the title is centred on
// the band with none of its text under a control.
export function expectHeaderRow(heading: Element, controls: ReadonlyArray<Element>): void {
  expectControlRow(controls);
  const band = rect(heading.parentElement!);
  expect(Math.abs(band.right - rect(controls.at(-1)!).right - 4), "inset").toBeLessThanOrEqual(
    HALF_PIXEL,
  );
  const lines = headingLines(heading);
  expect(lines.length, "title has visible text").toBeGreaterThan(0);
  for (const text of lines) {
    expect(
      Math.abs((text.left + text.right) / 2 - (band.left + band.right) / 2),
      "title line centre",
    ).toBeLessThanOrEqual(HALF_PIXEL);
    expect(text.right, "title line clear of the controls").toBeLessThanOrEqual(
      rect(controls[0]!).left + HALF_PIXEL,
    );
  }
}
