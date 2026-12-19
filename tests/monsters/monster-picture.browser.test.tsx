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

test("the portrait waits for decode", async () => {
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
    release();
    await expect.poll(() => image.hasAttribute("data-decoding")).toBe(false);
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
