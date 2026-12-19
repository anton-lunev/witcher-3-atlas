/// <reference types="@vitest/browser-playwright" />
// The Filters tab's invitation to link a save and the Your progress dialog's order (docs/ui.md
// sections 6.5 and 6.24).
import { Effect } from "effect";
import { AtomRegistry } from "effect/reactivity";
import { afterEach, beforeEach, expect, onTestFinished, test, vi } from "vitest";
import { page, userEvent } from "vitest/browser";
import en from "../../src/i18n/locales/en/ui.json" with { type: "json" };
import { get } from "idb-keyval";
import { SAVE_FOLDER_KEY } from "../../src/saves/folder.ts";
import { readSaveSource, writeSaveSource } from "../../src/saves/save-store.ts";
import { near, settled } from "../browser.ts";
import { prepare } from "../agent/fixture.ts";
import { counted, openApp, restoreUrl } from "../open-app.ts";
import { FIXTURE_SAVE, writeSave } from "../../tools/fixtures/save.ts";
import {
  folderStub,
  resetSaves,
  saveSource,
  stubbedRegistry,
  type FolderStub,
} from "./folder-stub.ts";

beforeEach(async () => {
  await prepare();
  await resetSaves();
});
afterEach(async () => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  restoreUrl();
  await resetSaves();
});

const invite = () => page.getByRole("group", { name: en.save.invite.title });
const linkSave = () => invite().getByRole("button", { name: en.save.invite.linkLabel });
const chip = () => page.getByRole("group", { name: en.save.statusChip });
const settings = () => page.getByRole("dialog", { name: en.progress.title });
const openSettings = async () => {
  await page.getByRole("button", { name: en.progress.settings }).click();
  await expect.element(settings()).toBeVisible();
};
const open = async (stub: FolderStub) => {
  await openApp("/fixture-land", stubbedRegistry(stub));
  await expect.element(counted()).toBeVisible();
  await settled();
};
const box = (element: Element) => element.getBoundingClientRect();
const folderHandle = () => ({ name: "gamesaves" }) as unknown as FileSystemDirectoryHandle;

test("with no save the invitation shows, and reading it stores nothing", async () => {
  await open(folderStub({ _tag: "Unlinked" }));
  await expect.element(invite()).toBeVisible();
  await expect.element(invite().getByText(en.save.invite.text)).toBeVisible();
  await expect.element(linkSave()).toHaveTextContent(en.save.invite.link);
  await expect.element(chip()).not.toBeInTheDocument();
  expect(Object.keys(localStorage).filter((key) => key.includes("saveInvite"))).toEqual([]);
});

test("it has no dismiss; its Your progress button opens the dialog and Escape returns to it", async () => {
  await open(folderStub({ _tag: "Unlinked" }));
  const buttons = invite().getByRole("button").elements();
  expect(buttons.map((button) => button.getAttribute("aria-label"))).toEqual([
    en.save.invite.linkLabel,
    en.progress.settings,
  ]);
  const progress = invite().getByRole("button", { name: en.progress.settings });
  await expect.element(progress).toHaveAttribute("title", en.progress.settings);
  progress.element().focus();
  await userEvent.keyboard("{Enter}");
  await expect.element(settings()).toBeVisible();
  await userEvent.keyboard("{Escape}");
  await expect.element(settings()).not.toBeInTheDocument();
  await expect.element(progress).toHaveFocus();
});

test("Link save opens the folder picker in the click and hands the folder to the save code", async () => {
  const folder = folderHandle();
  const picker = vi.fn(() => Promise.resolve(folder));
  vi.stubGlobal("showDirectoryPicker", picker);
  const stub = folderStub({ _tag: "Unlinked" });
  await open(stub);
  await linkSave().click();
  expect(picker).toHaveBeenCalledWith({ mode: "read", id: "w3-saves" });
  await expect.poll(() => stub.calls.linkPicked).toEqual([folder]);
  expect(stub.calls.link).toBe(0);
});

test("a dismissed folder picker links nothing", async () => {
  vi.stubGlobal("showDirectoryPicker", () => Promise.reject(new DOMException("", "AbortError")));
  const stub = folderStub({ _tag: "Unlinked" });
  await open(stub);
  await linkSave().click();
  await settled();
  expect(stub.calls.linkPicked).toEqual([]);
  await expect.element(invite()).toBeVisible();
  expect(invite().element().querySelector('[role="status"]')?.textContent).toBe("");
});

test("one picker opens on a double click and a denied pick can be retried", async () => {
  let deny!: (reason: DOMException) => void;
  const pending = new Promise<FileSystemDirectoryHandle>((_, reject) => {
    deny = reject;
  });
  const picker = vi.fn(() => pending);
  vi.stubGlobal("showDirectoryPicker", picker);
  const stub = folderStub({ _tag: "Unlinked" });
  await open(stub);
  await linkSave().dblClick();
  expect(picker).toHaveBeenCalledTimes(1);
  deny(new DOMException("", "NotAllowedError"));
  await expect.element(invite().getByText(en.save.folderDenied)).toBeVisible();
  expect(stub.calls.linkPicked).toEqual([]);
  picker.mockResolvedValue(folderHandle());
  await linkSave().click();
  await expect.poll(() => stub.calls.linkPicked.length).toBe(1);
});

test("a save source hides the invitation behind the chip, and forgetting it brings it back", async () => {
  await Effect.runPromise(writeSaveSource(saveSource()));
  await open(folderStub({ _tag: "Unlinked" }));
  await expect.element(chip()).toBeVisible();
  await expect.element(invite()).not.toBeInTheDocument();
  await openSettings();
  await settings().getByRole("button", { name: en.save.forget }).click();
  await settings().getByRole("button", { name: en.progress.reset }).click();
  const keep = settings().getByRole("button", { name: en.progress.keep });
  await expect.element(keep).toBeVisible();
  await expect.element(settings().getByText(en.save.confirmForget)).not.toBeInTheDocument();
  await keep.click();
  await settings().getByRole("button", { name: en.save.forget }).click();
  await settings().getByRole("button", { name: en.save.forgetConfirmed }).click();
  await userEvent.keyboard("{Escape}");
  await expect.element(invite()).toBeVisible();
  await expect.element(chip()).not.toBeInTheDocument();
});

test("without folder access Link save opens one save file, and the dialog offers only that", async () => {
  vi.stubGlobal("showDirectoryPicker", undefined);
  const stub = folderStub({ _tag: "Unsupported" });
  await open(stub);
  const choose = vi.spyOn(HTMLInputElement.prototype, "click").mockImplementation(() => undefined);
  await linkSave().click();
  expect(choose).toHaveBeenCalled();
  choose.mockRestore();
  const input = invite()
    .element()
    .querySelector<HTMLInputElement>('input[type="file"][accept=".sav"]');
  if (input === null) throw new Error("Missing the invitation's save input");
  await userEvent.upload(input, new File(["save"], "QuickSave_1.sav"));
  await expect.poll(() => stub.calls.imported.map(({ name }) => name)).toEqual(["QuickSave_1.sav"]);
  await expect.element(chip()).toBeVisible();
  await expect.element(invite()).not.toBeInTheDocument();

  await openSettings();
  const dialog = settings();
  await expect.element(dialog.getByText(en.save.noFolderAccess)).toBeVisible();
  await expect.element(dialog.getByRole("button", { name: en.save.import })).toBeVisible();
  await expect.element(dialog.getByRole("button", { name: en.save.link })).not.toBeInTheDocument();
});

test("Your progress puts the save first, then the marks, then Clear all progress and Close", async () => {
  await open(folderStub({ _tag: "Unlinked" }));
  await openSettings();
  const dialog = settings();
  await expect.element(dialog.getByRole("button", { name: en.save.link })).toBeVisible();
  const headings = dialog.getByRole("heading").elements();
  expect(headings.map((each) => each.textContent)).toEqual([
    en.progress.title,
    en.save.section,
    en.progress.marksHeading,
  ]);
  await expect.element(dialog.getByText(en.save.intro)).toBeVisible();
  await expect.element(dialog.getByText(en.save.whereKept)).toBeVisible();
  const buttons = dialog
    .getByRole("button")
    .elements()
    .map((each) => each.textContent);
  expect(buttons).toEqual([
    en.save.link,
    en.save.import,
    en.progress.export,
    en.progress.chooseFile,
    en.progress.reset,
    en.progress.close,
  ]);
  // The dialog is described by what reading a save does.
  const described = document.getElementById(
    dialog.element().getAttribute("aria-describedby") ?? "",
  );
  expect(described?.textContent).toBe(en.save.intro);

  // Merge and Replace wait for a backup file.
  await expect
    .element(dialog.getByRole("button", { name: en.progress.merge }))
    .not.toBeInTheDocument();
  const input = dialog
    .element()
    .querySelector<HTMLInputElement>('input[type="file"][accept=".json,application/json"]');
  if (input === null) throw new Error("Missing the backup input");
  await userEvent.upload(input, new File(["{}"], "backup.json", { type: "application/json" }));
  await expect.element(dialog.getByRole("button", { name: en.progress.merge })).toBeVisible();
  await expect.element(dialog.getByRole("button", { name: en.progress.replace })).toBeVisible();

  // Clear all progress starts the row's other end from Close, in the destructive colour.
  const clear = dialog.getByRole("button", { name: en.progress.reset }).element();
  const close = dialog.getByRole("button", { name: en.progress.closeLabel }).element();
  expect(box(clear).left).toBeLessThan(box(close).left);
  expect(clear.className).toContain("text-w3-loss");
  expect(dialog.getByRole("button", { name: en.save.link }).element().className).toContain(
    "text-w3-accent",
  );
});

for (const width of [1440, 1024]) {
  test(`the invitation spans the top row from Completion to View at ${width} px`, async () => {
    await page.viewport(width, 900);
    await openApp("/fixture-land", stubbedRegistry(folderStub({ _tag: "Unlinked" })));
    // Below 90 rem a first visit starts with the panel closed.
    const tab = page.getByRole("tab", { name: en.filters.heading });
    if (tab.element().getAttribute("aria-selected") !== "true") await tab.click();
    await expect.element(counted()).toBeVisible();
    await settled();
    const view = page.getByRole("button", { name: en.filters.viewOptions, exact: true }).element();
    const completion = page.getByRole("meter", { name: en.completion.region }).element();
    const row = view.parentElement!;
    const shown = invite().element();
    await expect.element(invite()).toBeVisible();
    near(box(shown).left, box(row).left, "start");
    near(box(shown).left, box(completion).left, "start on the completion figure");
    near(box(shown).right, box(view).right, "end on View");
    // Title and a note of two 20 px lines, 8 px above and below, two 1 px edges.
    near(box(shown).height, 82, "invitation height");
    const glyph = shown.querySelector("svg")!;
    near(box(glyph).left + box(glyph).width / 2 - box(shown).left, 22, "glyph column");
    const text = invite().getByText(en.save.invite.text).element();
    const title = invite().getByText(en.save.invite.title).element();
    near(box(text).left, box(title).left, "note starts on the title");
    // Link save and Your progress centre on the text's two lines, the latter 4 px from the end.
    const textMiddle = (box(title).top + box(text).bottom) / 2;
    const button = box(linkSave().element());
    near(button.top + button.height / 2, textMiddle, "Link save across the text");
    near(box(text).right + 8, button.left, "note to Link save");
    const progress = box(invite().getByRole("button", { name: en.progress.settings }).element());
    near(progress.top + progress.height / 2, textMiddle, "Your progress across the text");
    near(progress.left - button.right, 8, "Link save to Your progress");
    near(box(shown).right - progress.right, 5, "Your progress to the end, border included");
    near(progress.width, 40, "Your progress width");
  });
}

test(
  "the real save code links the picked folder and reads its save",
  { timeout: 30_000 },
  async () => {
    const root = await navigator.storage.getDirectory();
    await root.removeEntry("invite-saves", { recursive: true }).catch(() => undefined);
    const folder = await root.getDirectoryHandle("invite-saves", { create: true });
    vi.stubGlobal("showDirectoryPicker", () => Promise.resolve(folder));
    onTestFinished(() => root.removeEntry("invite-saves", { recursive: true }));
    await openApp("/fixture-land", AtomRegistry.make());
    await expect.element(counted()).toBeVisible();
    await linkSave().click();
    await expect.element(invite().getByText(en.save.emptyFolder)).toBeVisible();
    const stored = await get<FileSystemDirectoryHandle>(SAVE_FOLDER_KEY);
    expect(await stored?.isSameEntry(folder)).toBe(true);
    const writable = await (
      await folder.getFileHandle("QuickSave_1.sav", { create: true })
    ).createWritable();
    await writable.write(new Uint8Array(writeSave(FIXTURE_SAVE)));
    await writable.close();
    window.dispatchEvent(new Event("focus"));
    await expect.element(chip(), { timeout: 20_000 }).toBeVisible();
    expect((await Effect.runPromise(readSaveSource))?.label.file).toBe("QuickSave_1.sav");
    await openSettings();
    await settings().getByRole("button", { name: en.save.unlink }).click();
    await expect.element(settings().getByRole("button", { name: en.save.link })).toBeVisible();
    await userEvent.keyboard("{Escape}");
    await expect.element(chip()).toBeVisible();
    await expect.element(invite()).not.toBeInTheDocument();
  },
);
