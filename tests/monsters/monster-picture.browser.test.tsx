/// <reference types="@vitest/browser-playwright" />
// The enlarged bestiary picture: as large as the viewport allows, never past its own pixels, and
// closed by Esc, × or Close with focus back on the picture (docs/ui.md section 6.28, Picture).
import { afterEach, expect, test, vi } from "vitest";
import { page, userEvent } from "vitest/browser";
import { render } from "vitest-browser-react";
import { i18nReady } from "../../src/i18n/i18n.ts";
import en from "../../src/i18n/locales/en/ui.json" with { type: "json" };
import "../../src/index.css";
import { MonsterPicture } from "../../src/monsters/MonsterPicture.tsx";
import { fill } from "../browser.ts";

// The real pictures are 654 × 727 px (build 5.0.0.1145604).
const WIDTH = 654;
const HEIGHT = 727;
const SRC = `data:image/svg+xml,${encodeURIComponent(
  `<svg xmlns="http://www.w3.org/2000/svg" width="${WIDTH}" height="${HEIGHT}"><rect width="100%" height="100%" fill="#7a5"/></svg>`,
)}`;
const NAME = "Fixture Wolf";
const trigger = () =>
  page.getByRole("button", { name: fill(en.monster.pictureEnlarge, { name: NAME }) });
const dialog = () => page.getByRole("dialog", { name: NAME });
const large = () => dialog().getByRole("img", { name: fill(en.monster.picture, { name: NAME }) });

afterEach(() => page.viewport(1440, 900));

test("the portrait reserves its final box and waits for decode", async () => {
  await i18nReady;
  let release!: () => void;
  const decoded = new Promise<void>((resolve) => {
    release = resolve;
  });
  const decode = vi.spyOn(HTMLImageElement.prototype, "decode").mockReturnValue(decoded);
  try {
    await render(<MonsterPicture src={SRC} name={NAME} title={NAME} />);
    const image = trigger().element().querySelector("img")!;
    await expect.poll(() => decode.mock.calls.length).toBeGreaterThan(0);
    expect(image.hasAttribute("data-decoding")).toBe(true);
    const height = image.offsetHeight;
    expect(height).toBeGreaterThan(0);
    release();
    await expect.poll(() => image.hasAttribute("data-decoding")).toBe(false);
    expect(image.offsetHeight).toBe(height);
  } finally {
    release();
    decode.mockRestore();
  }
});

const open = async () => {
  await i18nReady;
  await render(<MonsterPicture src={SRC} name={NAME} title={NAME} />);
  await trigger().click();
  await expect.element(large()).toBeVisible();
  await expect.poll(() => (large().element() as HTMLImageElement).naturalWidth).toBe(WIDTH);
};

test.each([
  // Room for every pixel: the picture keeps its own size.
  [1920, 1200, "native"],
  // Too short: the height decides and the picture keeps its shape.
  [1440, 900, "height"],
  // A phone: the width decides and the panel takes the viewport's width.
  [390, 844, "width"],
] as const)("at %i × %i px the enlarged picture fits by %s", async (width, height, fit) => {
  await page.viewport(width, height);
  await open();
  const image = large().element().getBoundingClientRect();
  const panel = dialog().element().getBoundingClientRect();
  const within = (value: number) => expect(value).toBeLessThanOrEqual(0.5);
  // The dialog stays inside the viewport and its 10 px gutters.
  expect(panel.top).toBeGreaterThanOrEqual(9.5);
  expect(panel.left).toBeGreaterThanOrEqual(9.5);
  expect(panel.bottom).toBeLessThanOrEqual(height - 9.5);
  expect(panel.right).toBeLessThanOrEqual(width - 9.5);
  expect(image.width).toBeLessThanOrEqual(WIDTH + 0.5);
  expect(image.height).toBeLessThanOrEqual(HEIGHT + 0.5);
  within(Math.abs(image.width / image.height - WIDTH / HEIGHT) * image.height);
  if (fit === "native") {
    within(Math.abs(image.width - WIDTH));
    within(Math.abs(image.height - HEIGHT));
  } else if (fit === "height") {
    expect(image.height).toBeLessThan(HEIGHT);
    // The picture takes all the height the dialog leaves it: 100dvh − 2 × 10 px − 11 rem.
    within(Math.abs(image.height - (height - 20 - 176)));
  } else {
    // Full width: the panel spans the viewport less its gutters, the picture the panel's inside.
    within(Math.abs(panel.width - (width - 20)));
    expect(image.width).toBeGreaterThan(width - 20 - 2 * 16);
  }
  // Centred in the panel.
  within(Math.abs(image.left - panel.left - (panel.right - image.right)));
});

test("Esc, × and Close each close the picture and give focus back to it", async () => {
  await open();
  await userEvent.keyboard("{Escape}");
  await expect.element(dialog()).not.toBeInTheDocument();
  await expect.element(trigger()).toHaveFocus();
  await trigger().click();
  await dialog()
    .getByRole("button", { name: fill(en.monster.pictureCloseOf, { name: NAME }) })
    .click();
  await expect.element(dialog()).not.toBeInTheDocument();
  await expect.element(trigger()).toHaveFocus();
  await trigger().click();
  await dialog()
    .getByRole("button", { name: fill(en.monster.pictureDone, { name: NAME }) })
    .click();
  await expect.element(dialog()).not.toBeInTheDocument();
  await expect.element(trigger()).toHaveFocus();
});
