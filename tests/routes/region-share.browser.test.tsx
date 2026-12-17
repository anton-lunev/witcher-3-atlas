/// <reference types="@vitest/browser-playwright" />
// Copy link (docs/ui.md section 6.27): each view's link, the confirmation, the field the clipboard's
// refusal leaves, and the view a copied link reopens.
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { page, userEvent } from "vitest/browser";
import en from "../../src/i18n/locales/en/ui.json" with { type: "json" };
import { readCamera } from "../../src/map/camera.ts";
import { COPY_TIMING } from "../../src/state/useCopyLink.ts";
import { CATALOG_FILES, CROSSING, DOOR, param, prepare } from "../agent/fixture.ts";
import { holdTimers, settled, serve } from "../browser.ts";
import { card, counted, openApp, restoreUrl } from "../open-app.ts";
import { Q1 } from "../quests/data.ts";
import { expectControlRow, expectHeaderRow } from "../ui/header-geometry.ts";
import { watchRegionMap } from "./atlas.ts";

const SWORD = "9000702";
const MAP = "9000703";

const button = (name: string) => page.getByRole("button", { name, exact: true });
// The page's live regions an assistive technology can reach; a `display: none` one is not listed.
const statuses = () => page.getByRole("status").elements();
const copiedStatus = () => page.getByRole("status").filter({ hasText: en.share.copied });
const startCard = () => page.getByRole("region", { name: en.quests.startCard });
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
  await settled();
};

const SHOWN_MS = COPY_TIMING.shownMs;
beforeEach(async () => {
  await prepare();
  written = [];
  COPY_TIMING.shownMs = 300;
});
afterEach(async () => {
  COPY_TIMING.shownMs = SHOWN_MS;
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
  await expect.element(copiedStatus()).toBeInTheDocument();

  await openRegion(pathOf(url));
  expect(param("sel")).toBe(CROSSING);
  await expect.element(card().getByRole("heading")).toHaveTextContent(title ?? "");
  // A link without a camera frames its pin, and the map writes that camera back.
  await expect.poll(() => param("x")).not.toBeNull();
});

test("an outdoor entrance stays outdoors when copied after Go inside", async () => {
  stubClipboard();
  await openRegion(`/fixture-land?x=-100&y=-150&res=0.5&sel=${DOOR}`);
  await button(en.feature.goInside).click();
  await expect.poll(() => param("floor")).not.toBeNull();
  await button(en.share.place).click();
  await expect.poll(() => written.length).toBe(1);
  const url = lastLink();
  expect(url.searchParams.get("sel")).toBe(DOOR);
  expect([...url.searchParams.keys()]).toEqual(["sel"]);

  await openRegion(pathOf(url));
  expect(param("sel")).toBe(DOOR);
  expect(param("floor")).toBeNull();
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

  // A recipient whose stored tab is Filters keeps it: the tracker names the quest and its
  // objectives, and Show all opens it in the journal (docs/ui.md 6.27).
  localStorage.setItem("atlas.leftTab", '"filters"');
  await openPage(pathOf(url));
  expect(param("quest")).toBe(Q1);
  const tracker = page.getByRole("region", { name: en.quests.tracker });
  await expect.element(tracker.getByText("The Fixture Errand")).toBeVisible();
  await expect
    .element(page.getByRole("tab", { name: en.filters.heading }))
    .toHaveAttribute("aria-selected", "true");
  await button(en.quests.showAll).click();
  await expect
    .element(questPanel().getByRole("heading", { name: "The Fixture Errand" }))
    .toBeVisible();
});

test("a quest-start card copies its start, and the link reopens the card", async () => {
  stubClipboard();
  await openRegion(`/fixture-land?x=-100&y=-150&res=0.5&start=${Q1}`);
  await expect.element(startCard()).toBeVisible();
  await startCard().getByRole("button", { name: en.share.place }).click();
  await expect.poll(() => written.length).toBe(1);
  const url = lastLink();
  expect([...url.searchParams.keys()]).toEqual(["start"]);
  expect(url.searchParams.get("start")).toBe(Q1);

  await openRegion(pathOf(url));
  expect(param("start")).toBe(Q1);
  await expect.element(startCard().getByRole("heading")).toHaveTextContent("The Fixture Errand");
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
  const regionMap = watchRegionMap();
  await openRegion(`/fixture-land?x=-100&y=-150&res=0.5&sel=${CROSSING}&quest=${Q1}`);
  // The URL only takes the camera on moveend, which ends the quest fit.
  const view = regionMap().getView();
  await expect
    .poll(() => {
      const { x, y, res } = readCamera(view);
      return (
        !view.getAnimating() &&
        x !== -100 &&
        param("x") === String(x) &&
        param("y") === String(y) &&
        param("res") === String(res)
      );
    })
    .toBe(true);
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

test("each copy is announced in a live region that was there before, a second one too", async () => {
  stubClipboard();
  await openRegion(`/fixture-land?x=-100&y=-150&res=0.5&sel=${CROSSING}`);
  const before = statuses();
  const dismissal = holdTimers(COPY_TIMING.shownMs);
  await button(en.share.place).click();
  await expect.element(copiedStatus()).toBeInTheDocument();
  // The region that speaks was already in the accessibility tree, empty, before the copy.
  const region = copiedStatus().element();
  expect(before).toContain(region);
  expect(region.checkVisibility()).toBe(true);
  // The visible chip is not read a second time.
  const chip = page.getByText(en.share.copied, { exact: true }).elements();
  expect(chip.filter((each) => each.closest("[aria-hidden=true]") !== null)).toHaveLength(1);
  const first = region.firstElementChild;
  await button(en.share.view).click();
  await expect.poll(() => written.length).toBe(2);
  // A new node in the live region, so a screen reader speaks the same words again.
  await expect
    .poll(() => region.firstElementChild !== first && region.firstElementChild !== null)
    .toBe(true);
  expect(statuses()).toHaveLength(before.length);
  // It leaves on its own, and the empty region stays.
  await expect.poll(dismissal.scheduled).toBe(2);
  dismissal.run();
  await expect.poll(() => region.textContent).toBe("");
  expect(region.isConnected).toBe(true);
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
  expect(copiedStatus().query()).toBeNull();
  await button(en.share.hide).click();
  await expect.element(manualField()).not.toBeInTheDocument();
  expect(document.activeElement).toBe(button(en.share.place).element());
});

test("Escape on Hide link closes the field, not the card, and returns the focus", async () => {
  stubClipboard(true);
  await openRegion(`/fixture-land?x=-100&y=-150&res=0.5&sel=${CROSSING}`);
  await button(en.share.place).click();
  await expect.element(manualField()).toBeVisible();
  manualField()
    .element()
    .dispatchEvent(
      new KeyboardEvent("keydown", { key: "Escape", isComposing: true, bubbles: true }),
    );
  await expect.element(manualField()).toBeVisible();
  button(en.share.hide).element().focus();
  await userEvent.keyboard("{Escape}");
  await expect.element(manualField()).not.toBeInTheDocument();
  await expect.element(card()).toBeVisible();
  expect(document.activeElement).toBe(button(en.share.place).element());
});

test("with no Clipboard API at all, the field shows, and Escape in it returns the focus", async () => {
  const clipboard = Object.getOwnPropertyDescriptor(Navigator.prototype, "clipboard");
  Reflect.deleteProperty(Navigator.prototype, "clipboard");
  try {
    expect("clipboard" in navigator).toBe(false);
    await openRegion(`/fixture-land?x=-100&y=-150&res=0.5&sel=${CROSSING}`);
    await button(en.share.place).click();
    await expect.element(manualField()).toBeVisible();
    await userEvent.keyboard("{Escape}");
    await expect.element(manualField()).not.toBeInTheDocument();
    await expect.element(card()).toBeVisible();
    expect(document.activeElement).toBe(button(en.share.place).element());
  } finally {
    if (clipboard !== undefined) Object.defineProperty(Navigator.prototype, "clipboard", clipboard);
  }
});

// Copy link sits in the header beside the × (docs/ui.md section 6.8, Header controls): both are
// 44 px, on one centre line, touching, with the title centred.
for (const [width, height] of [
  [1440, 900],
  [390, 844],
] as const) {
  for (const [label, search, within] of [
    ["an entrance", `sel=${DOOR}`, card],
    ["a signpost", `sel=${CROSSING}`, card],
    ["a quest start", `start=${Q1}`, startCard],
  ] as const) {
    test(`Copy link sits beside the × in the header at ${width} px, ${label}`, async () => {
      await page.viewport(width, height);
      await openPage(`/fixture-land?x=-100&y=-150&res=0.5&${search}`);
      const control = within().getByRole("button", { name: en.share.place });
      await expect.element(control).toBeVisible();
      const close = within().getByRole("button", { name: en.feature.close });
      const panel = within().element();
      expect(panel.matches(".w3-frame, .w3-glass")).toBe(width >= 1024);
      expect(panel.closest(".w3-frame.w3-glass")).not.toBeNull();
      expect(
        Math.abs(
          close.element().getBoundingClientRect().top - panel.getBoundingClientRect().top - 4,
        ),
      ).toBeLessThanOrEqual(0.5);
      expectHeaderRow(within().getByRole("heading").element(), [
        control.element(),
        close.element(),
      ]);
      // The footer no longer holds it.
      const footer = within().element().querySelector("[data-card-actions]");
      expect(footer?.contains(control.element()) ?? false).toBe(false);
    });
  }

  test(`Copy link sits beside the × in the item and set views at ${width} px`, async () => {
    serve(CATALOG_FILES);
    await page.viewport(width, height);
    const items = encodeURIComponent(JSON.stringify([Number(SWORD), Number(MAP)]));
    for (const [url, name] of [
      [`/fixture-land?item=${SWORD}`, en.share.item],
      [`/fixture-land?x=30&y=30&res=0.25&items=${items}`, en.share.items],
    ] as const) {
      await openPage(url);
      const control = button(name);
      await expect.element(control).toBeVisible();
      // Each header button keeps its tooltip beside it, so the × is the next button.
      const close = control.element().parentElement!.querySelector(":scope > button:last-of-type")!;
      expect(close.getAttribute("aria-label")).toContain(
        en.items.closeLabel.split("{{")[0]!.trim(),
      );
      expectControlRow([control.element(), close]);
      const panel = control.element().closest("section")!.getBoundingClientRect();
      expect(Math.abs(panel.right - close.getBoundingClientRect().right - 4)).toBeLessThanOrEqual(
        0.5,
      );
    }
  });

  test(`Copy link sits at the quest view's top right at ${width} px`, async () => {
    await page.viewport(width, height);
    await openRegion(`/fixture-land?x=-100&y=-150&res=0.5&quest=${Q1}`);
    await button(en.quests.showAll).click();
    const control = button(en.share.quest);
    await expect.element(control).toBeVisible();
    const heading = questPanel().getByRole("heading", { name: "The Fixture Errand" }).element();
    const header = heading.parentElement!.getBoundingClientRect();
    const box = control.element().getBoundingClientRect();
    expectControlRow([control.element()]);
    expect(Math.abs(header.right - box.right - 4)).toBeLessThanOrEqual(0.5);
    expect(Math.abs(box.top - header.top - 4)).toBeLessThanOrEqual(0.5);
    // The title's room ends where the control begins.
    expect(heading.getBoundingClientRect().right).toBeLessThanOrEqual(box.left + 0.5);
  });
}
