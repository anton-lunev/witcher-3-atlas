/// <reference types="@vitest/browser-playwright" />
// Copy link (docs/ui.md section 6.27): each view's link, the confirmation, the field the clipboard's
// refusal leaves, and the view a copied link reopens.
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { page, userEvent } from "vitest/browser";
import en from "../../src/i18n/locales/en/ui.json" with { type: "json" };
import { CATALOG_FILES, CROSSING, DOOR, param, prepare } from "../agent/fixture.ts";
import { quiet, serve } from "../browser.ts";
import { card, counted, openApp, restoreUrl } from "../open-app.ts";
import { Q1 } from "../quests/data.ts";

const SWORD = "9000702";
const MAP = "9000703";

const button = (name: string) => page.getByRole("button", { name, exact: true });
const status = () => document.querySelector<HTMLElement>("[role=status]:has(> span.block)");
const manualField = () => page.getByRole("textbox", { name: en.share.manual });
const questPanel = () => page.getByRole("region", { name: en.quests.heading });

let written: Array<string> = [];
const stubClipboard = (refuse = false) =>
  vi.spyOn(navigator.clipboard, "writeText").mockImplementation((text) => {
    if (refuse) return Promise.reject(new DOMException("Refused", "NotAllowedError"));
    written.push(text);
    return Promise.resolve();
  });
// The last link written, as a path the app can open.
const lastLink = () => {
  const url = new URL(written.at(-1) ?? "");
  expect(url.origin).toBe(location.origin);
  return url;
};
const pathOf = (url: URL) => `${url.pathname}${url.search}`;

// One app at a time: a link is opened as a new visit, so the page before it goes first.
let shown: { readonly unmount: () => Promise<void> } | undefined;
const openPage = async (url: string) => {
  await shown?.unmount();
  shown = (await openApp(url)).screen;
};
const openRegion = async (url: string) => {
  await openPage(url);
  await expect.element(counted()).toBeVisible();
  await quiet();
};

beforeEach(async () => {
  await prepare();
  written = [];
});
afterEach(async () => {
  await shown?.unmount();
  shown = undefined;
  vi.restoreAllMocks();
  restoreUrl();
  await page.viewport(1920, 1080);
});

test("a place card copies its selection without the camera, and the link reopens the card", async () => {
  stubClipboard();
  await openRegion(`/fixture-land?x=-100&y=-150&res=0.5&sel=${CROSSING}`);
  const title = card().getByRole("heading").element().textContent;
  await button(en.share.place).click();
  await expect.poll(() => written.length).toBe(1);
  const url = lastLink();
  expect(url.pathname).toBe("/fixture-land");
  expect([...url.searchParams.keys()]).toEqual(["sel"]);
  expect(url.searchParams.get("sel")).toBe(CROSSING);
  await expect.poll(() => status()?.textContent).toBe(en.share.copied);

  await openRegion(pathOf(url));
  expect(param("sel")).toBe(CROSSING);
  await expect.element(card().getByRole("heading")).toHaveTextContent(title ?? "");
  // A link without a camera frames its pin, and the map writes that camera back.
  await expect.poll(() => param("x")).not.toBeNull();
});

test("a selection inside a building carries its floor", async () => {
  stubClipboard();
  await openRegion(`/fixture-land?x=-100&y=-150&res=0.5&sel=${DOOR}`);
  await button(en.feature.goInside).click();
  await expect.poll(() => param("floor")).not.toBeNull();
  const floor = param("floor");
  await button(en.share.place).click();
  await expect.poll(() => written.length).toBe(1);
  const url = lastLink();
  expect(url.searchParams.get("sel")).toBe(DOOR);
  expect(url.searchParams.get("floor")).toBe(floor);

  await openRegion(pathOf(url));
  expect(param("sel")).toBe(DOOR);
  expect(param("floor")).toBe(floor);
  await expect.element(card()).toBeVisible();
});

test("the quest view copies its quest, and the link reopens it", async () => {
  stubClipboard();
  await openRegion(`/fixture-land?x=-100&y=-150&res=0.5&quest=${Q1}`);
  await button(en.quests.showAll).click();
  await button(en.share.quest).click();
  await expect.poll(() => written.length).toBe(1);
  const url = lastLink();
  expect([...url.searchParams.keys()]).toEqual(["quest"]);
  expect(url.searchParams.get("quest")).toBe(Q1);

  await openPage(pathOf(url));
  expect(param("quest")).toBe(Q1);
  // The journal stays the open tab, so the quest shows in it at once.
  await expect
    .element(questPanel().getByRole("heading", { name: "The Fixture Errand" }))
    .toBeVisible();
});

test("the item view copies its item, and the item set its items", async () => {
  serve(CATALOG_FILES);
  stubClipboard();
  await openPage(`/fixture-land?item=${SWORD}`);
  await button(en.share.item).click();
  await expect.poll(() => written.length).toBe(1);
  const one = lastLink();
  expect([...one.searchParams.keys()]).toEqual(["item"]);
  expect(one.searchParams.get("item")).toBe(SWORD);
  await openPage(pathOf(one));
  await expect.element(button(en.share.item)).toBeVisible();
  expect(param("item")).toBe(SWORD);

  const items = encodeURIComponent(JSON.stringify([Number(SWORD), Number(MAP)]));
  await openPage(`/fixture-land?x=30&y=30&res=0.25&items=${items}`);
  await button(en.share.items).click();
  await expect.poll(() => written.length).toBe(2);
  const set = lastLink();
  expect([...set.searchParams.keys()]).toEqual(["items"]);
  expect(JSON.parse(set.searchParams.get("items") ?? "")).toEqual([Number(SWORD), Number(MAP)]);
  await openPage(pathOf(set));
  await expect.element(button(en.share.items)).toBeVisible();
});

test("the map's control copies the view without the selection, at the sender's camera", async () => {
  stubClipboard();
  await openRegion(`/fixture-land?x=-100&y=-150&res=0.5&sel=${CROSSING}&quest=${Q1}`);
  await button(en.share.view).click();
  await expect.poll(() => written.length).toBe(1);
  const url = lastLink();
  expect(url.searchParams.get("sel")).toBeNull();
  expect(url.searchParams.get("quest")).toBe(Q1);
  for (const key of ["x", "y", "res"]) expect(url.searchParams.get(key)).toBe(param(key));

  const camera = { x: param("x"), y: param("y"), res: param("res") };
  await openRegion(pathOf(url));
  expect({ x: param("x"), y: param("y"), res: param("res") }).toEqual(camera);
  await expect.element(card()).not.toBeInTheDocument();
});

test("each copy is announced, a second one too", async () => {
  stubClipboard();
  await openRegion(`/fixture-land?x=-100&y=-150&res=0.5&sel=${CROSSING}`);
  const region = document.querySelectorAll("[role=status]");
  await button(en.share.place).click();
  await expect.poll(() => status()?.textContent).toBe(en.share.copied);
  const first = status()?.firstElementChild;
  await button(en.share.view).click();
  await expect.poll(() => written.length).toBe(2);
  // A new node in the live region, so a screen reader speaks the same words again.
  await expect.poll(() => status()?.firstElementChild !== first).toBe(true);
  expect(document.querySelectorAll("[role=status]").length).toBe(region.length);
  // It leaves on its own.
  await expect.poll(() => status(), { timeout: 4000 }).toBeNull();
});

test("a refused clipboard leaves the link selected in a field, and Hide link returns the focus", async () => {
  stubClipboard(true);
  await openRegion(`/fixture-land?x=-100&y=-150&res=0.5&sel=${CROSSING}`);
  await button(en.share.place).click();
  await expect.element(manualField()).toBeVisible();
  const field = manualField().element();
  if (!(field instanceof HTMLInputElement)) throw new Error("The link field is not an input.");
  const url = new URL(field.value);
  expect(url.origin).toBe(location.origin);
  expect(url.searchParams.get("sel")).toBe(CROSSING);
  expect(document.activeElement).toBe(field);
  expect([field.selectionStart, field.selectionEnd]).toEqual([0, field.value.length]);
  expect(field.readOnly).toBe(true);
  expect(status()).toBeNull();
  await button(en.share.hide).click();
  await expect.element(manualField()).not.toBeInTheDocument();
  expect(document.activeElement).toBe(button(en.share.place).element());
});

test("Escape closes the field and leaves the card open; no clipboard at all leaves the field too", async () => {
  Object.defineProperty(navigator, "clipboard", { value: undefined, configurable: true });
  try {
    await openRegion(`/fixture-land?x=-100&y=-150&res=0.5&sel=${CROSSING}`);
    await button(en.share.place).click();
    await expect.element(manualField()).toBeVisible();
    await userEvent.keyboard("{Escape}");
    await expect.element(manualField()).not.toBeInTheDocument();
    await expect.element(card()).toBeVisible();
  } finally {
    Reflect.deleteProperty(navigator, "clipboard");
  }
});

// The baseline of a control's label: an empty inline block after its text sits on it.
const baseline = (element: Element): number => {
  const walker = document.createTreeWalker(element, NodeFilter.SHOW_TEXT);
  let text = walker.nextNode();
  while (text !== null && (text.textContent ?? "").trim() === "") text = walker.nextNode();
  if (text === null) throw new Error(`${element.outerHTML} has no text.`);
  const probe = document.createElement("span");
  probe.style.display = "inline-block";
  text.parentNode?.insertBefore(probe, text.nextSibling);
  const bottom = probe.getBoundingClientRect().bottom;
  probe.remove();
  return bottom;
};

// Measured to 0.5 px, as the other footers are (docs/ui.md section 6.8): each control of the row
// shares Copy link's top, bottom and text baseline.
for (const [width, height] of [
  [1440, 900],
  [390, 844],
] as const) {
  for (const place of [DOOR, CROSSING]) {
    test(`Copy link lines up with its row in the card's footer at ${width} px, ${place}`, async () => {
      await page.viewport(width, height);
      await openPage(`/fixture-land?x=-100&y=-150&res=0.5&sel=${place}`);
      await expect.element(button(en.share.place)).toBeVisible();
      const copy = button(en.share.place).element();
      const one = copy.getBoundingClientRect();
      const row = [...(copy.parentElement?.children ?? [])].filter((each) => each !== copy);
      expect(row.length).toBeGreaterThanOrEqual(1);
      for (const each of row) {
        const box = each.getBoundingClientRect();
        expect(Math.abs(box.top - one.top), each.textContent ?? "").toBeLessThanOrEqual(0.5);
        expect(Math.abs(box.bottom - one.bottom), each.textContent ?? "").toBeLessThanOrEqual(0.5);
        expect(
          Math.abs(baseline(each) - baseline(copy)),
          each.textContent ?? "",
        ).toBeLessThanOrEqual(0.5);
      }
    });
  }
}
